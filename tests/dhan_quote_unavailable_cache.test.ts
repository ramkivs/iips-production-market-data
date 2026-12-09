import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import type { CanonicalEnvelope } from '../src/contracts/envelope.js';
import type { MarketQuotePayload } from '../src/contracts/d01_quotes.js';
import { buildD114SecurityIdentity } from '../src/contracts/types.js';
import type { SecurityMaster } from '../src/identity/security_master.js';
import type { DhanApiClient } from '../src/providers/dhan/dhan_api_client.js';
import { DhanDiagnosticRing } from '../src/providers/dhan/dhan_diagnostic_ring.js';
import { DhanInstrumentRegistry } from '../src/providers/dhan/dhan_instrument_map.js';
import { createMarketDataHttpServer } from '../src/providers/dhan/dhan_market_data_http.js';
import { DhanMarketDataService } from '../src/providers/dhan/dhan_market_data_service.js';
import { DhanBoundedCache, type CacheLookup } from '../src/providers/dhan/dhan_operational_controls.js';
import { generateTraceId } from '../src/providers/dhan/dhan_trace.js';
import { parseTradingCalendar, type TradingCalendar } from '../src/quality/trading_calendar.js';

type Envelope = CanonicalEnvelope<MarketQuotePayload>;
const identity = buildD114SecurityIdentity('INE009A01021', 'EQ')!;
const request = { companyId: 'COMP_INFY', exchangeSegment: 'NSE_EQ' as const, securityIdentity: identity };
const trace = () => ({ traceVersion: '1' as const, actionId: generateTraceId() });
const start = Date.parse('2026-11-26T10:00:00.000Z');
const token = 'synthetic-local-test-token-12345';

class RaceCache extends DhanBoundedCache<Envelope> {
  private remaining: number | null = null;
  private replacement: 'UNAVAILABLE' | 'STALE' = 'UNAVAILABLE';
  armGet(n: number, state: 'UNAVAILABLE' | 'STALE' = 'UNAVAILABLE'): void {
    this.remaining = n;
    this.replacement = state;
  }
  override get(key: string, now: string): CacheLookup<Envelope> {
    const result = super.get(key, now);
    if (this.remaining !== null) {
      this.remaining--;
      if (this.remaining === 0) {
        this.remaining = null;
        assert.ok(result.entry, 'race fixture needs a cached entry');
        return { state: this.replacement, entry: result.entry };
      }
    }
    return result;
  }
}

function fixture(calendar?: TradingCalendar) {
  let clock = start;
  let fail = false;
  let tradeTime = '26/11/2026 15:30:00';
  let calls = 0;
  const registry = new DhanInstrumentRegistry();
  registry.registerAll([{ companyId: 'COMP_INFY', exchange: 'NSE' as const, symbol: 'INFY',
    exchangeSegment: 'NSE_EQ' as const, isin: identity.isin, securityId: identity.securityId,
    dhanSecurityId: '1333', mappingProvenance: 'SYNTHETIC_PRE_ACCESS_FIXTURE' as const }]);
  const recorder = { recordSuccess: () => {}, recordFailure: () => {} };
  const client = {
    getConfig: () => ({ readiness: 'PRE_ACCESS_CREDENTIALS_UNAVAILABLE' }),
    getObservedState: () => ({ authLatched: false, lastFailure: null, lastSuccessAt: null, lastLatencyMs: null }),
    getStateRecorder: () => recorder,
    fetchMarketQuotes: async () => {
      calls++;
      if (fail) return { ok: false as const, failure: { code: 'CREDENTIALS_UNAVAILABLE' as const, message: 'synthetic unavailable' } };
      return { ok: true as const, value: { metrics: { latencyMs: 0 }, dto: { status: 'success', data: { NSE_EQ: { '1333': {
        last_price: 100, ohlc: { open: 99, high: 101, low: 98, close: 100 },
        volume: 100, net_change: 1, last_trade_time: tradeTime,
      } } } } } };
    },
  } as unknown as DhanApiClient;
  const cache = new RaceCache(8);
  const ring = new DhanDiagnosticRing(1024);
  const service = new DhanMarketDataService({ client, securityMaster: { getIdentity: () => identity, isEligible: () => true } as unknown as SecurityMaster,
    instrumentRegistry: registry, cache, diagnosticRing: ring, now: () => new Date(clock), tradingCalendar: calendar });
  service.start();
  return { service, cache, ring, setClock: (value: number) => { clock = value; },
    setTradeTime: (value: string) => { tradeTime = value; }, fail: () => { fail = true; }, calls: () => calls };
}

for (const traced of [false, true]) {
  test(`${traced ? 'traced' : 'untraced'}: unavailable cached quote cannot be returned after failed refresh`, async () => {
    const f = fixture();
    assert.equal((await f.service.getQuote(request)).ok, true);
    f.setClock(start + 31 * 60_000); f.fail();
    const ctx = trace();
    const result = await f.service.getQuote(request, traced ? ctx : undefined);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.failure.code, 'CREDENTIALS_UNAVAILABLE');
    assert.equal(f.calls(), 2, 'one initial call and one ordinary refresh; no extra retry');
    if (traced) assert.equal(f.ring.list().some(e => e.actionId === ctx.actionId && e.event === 'CACHE_HIT'), false);
    f.service.stop();
  });
}

test('traced current and allowed stale cache hits retain their correct state and do not fetch', async () => {
  const f = fixture(); assert.equal((await f.service.getQuote(request)).ok, true);
  f.setClock(start + 5 * 60_000);
  const current = await f.service.getQuote(request, trace()); assert.equal(current.ok, true);
  if (current.ok) assert.equal(current.freshness, 'CURRENT');
  f.setClock(start + 20 * 60_000);
  const stale = await f.service.getQuote(request, trace()); assert.equal(stale.ok, true);
  if (stale.ok) assert.equal(stale.freshness, 'STALE');
  assert.equal(f.calls(), 1); f.service.stop();
});

test('trace cache peek/get race fails closed rather than serving an unavailable entry', async () => {
  const f = fixture(); assert.equal((await f.service.getQuote(request)).ok, true);
  f.cache.armGet(1); const ctx = trace();
  const result = await f.service.getQuote(request, ctx);
  assert.equal(result.ok, false); if (!result.ok) assert.equal(result.failure.code, 'STALE_DATA_SUPPRESSED');
  assert.equal(f.calls(), 1, 'no refresh due solely to the race');
  assert.equal(f.ring.list().some(e => e.actionId === ctx.actionId && e.event === 'CACHE_HIT'), false);
  f.service.stop();
});

test('trace cache peek/get race reports the final stale state rather than the old current state', async () => {
  const f = fixture(); assert.equal((await f.service.getQuote(request)).ok, true);
  f.cache.armGet(1, 'STALE');
  const result = await f.service.getQuote(request, trace());
  assert.equal(result.ok, true); if (result.ok) assert.equal(result.freshness, 'STALE');
  assert.equal(f.calls(), 1); f.service.stop();
});

for (const traced of [false, true]) {
  test(`${traced ? 'traced' : 'untraced'}: final cache result becoming unavailable after refresh fails closed`, async () => {
    const f = fixture(); f.cache.armGet(2);
    const result = await f.service.getQuote(request, traced ? trace() : undefined);
    assert.equal(result.ok, false); if (!result.ok) assert.equal(result.failure.code, 'STALE_DATA_SUPPRESSED');
    assert.equal(f.calls(), 1, 'no automatic second fetch after the race'); f.service.stop();
  });
}

test('HTTP traced quote cannot serve an unavailable cache entry after refresh failure', async () => {
  const f = fixture(); assert.equal((await f.service.getQuote(request)).ok, true);
  f.setClock(start + 31 * 60_000); f.fail();
  const server = createMarketDataHttpServer({ service: f.service, token, host: '127.0.0.1', env: {} });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/v1/quotes`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json',
        'X-IIPS-Trace-Version': '1', 'X-IIPS-Action-Id': generateTraceId() },
      body: JSON.stringify({ companyId: request.companyId, securityId: identity.securityId, exchangeSegment: 'NSE_EQ' }),
    });
    assert.notEqual(res.status, 200);
    const body = await res.json() as { error?: { code?: string } };
    assert.equal(body.error?.code, 'CREDENTIALS_UNAVAILABLE'); assert.equal(f.calls(), 2);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); f.service.stop(); }
});

for (const traced of [false, true]) {
  test(`${traced ? 'traced' : 'untraced'}: an unavailable entry can be replaced by an ordinarily refreshed current quote`, async () => {
    const f = fixture();
    try {
      assert.equal((await f.service.getQuote(request)).ok, true);
      f.setClock(start + 31 * 60_000); f.setTradeTime('26/11/2026 16:01:00');
      const result = await f.service.getQuote(request, traced ? trace() : undefined);
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.freshness, 'CURRENT');
        assert.equal(result.envelope.provenance.asOf, new Date(start + 31 * 60_000).toISOString());
      }
      assert.equal(f.calls(), 2);
    } finally { f.service.stop(); }
  });

  for (const condition of ['future', 'missing coverage'] as const) {
    test(`${traced ? 'traced' : 'untraced'}: retained quote is not served when ${condition} makes it unavailable`, async () => {
      const calendar = parseTradingCalendar(JSON.parse(readFileSync('calendars/ipd-equity-2026.v2026-12-03.7.json', 'utf8')));
      const f = fixture(calendar);
      try {
        assert.equal((await f.service.getQuote(request)).ok, true);
        const evaluatedAt = condition === 'future' ? start - 1_000 : Date.parse('2026-12-08T09:25:44.542Z');
        f.setClock(evaluatedAt);
        const [cached] = f.cache.snapshotInLruOrder();
        assert.ok(cached);
        assert.equal(f.cache.peek(cached.key, new Date(evaluatedAt).toISOString()).state, 'UNAVAILABLE');
        f.fail();
        const ctx = trace();
        const result = await f.service.getQuote(request, traced ? ctx : undefined);
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.failure.code, 'CREDENTIALS_UNAVAILABLE');
        assert.equal(f.calls(), 2);
        if (traced) assert.equal(f.ring.list().some(e => e.actionId === ctx.actionId && e.event === 'CACHE_HIT'), false);
      } finally { f.service.stop(); }
    });
  }
}

for (const traced of [false, true]) {
  test(`HTTP ${traced ? 'traced' : 'untraced'} final-cache race fails closed`, async () => {
    const f = fixture(); f.cache.armGet(2);
    const server = createMarketDataHttpServer({ service: f.service, token, host: '127.0.0.1', env: {} });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const res = await fetch(`http://127.0.0.1:${port}/v1/quotes`, {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json',
          ...(traced ? { 'X-IIPS-Trace-Version': '1', 'X-IIPS-Action-Id': generateTraceId() } : {}) },
        body: JSON.stringify({ companyId: request.companyId, securityId: identity.securityId, exchangeSegment: 'NSE_EQ' }),
      });
      assert.notEqual(res.status, 200);
      const body = await res.json() as { error?: { code?: string } };
      assert.equal(body.error?.code, 'STALE_DATA_SUPPRESSED');
      assert.equal(f.calls(), 1);
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); f.service.stop(); }
  });
}
