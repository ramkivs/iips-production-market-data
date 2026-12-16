import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { buildD114SecurityIdentity } from '../src/contracts/types.js';
import type { SecurityMaster } from '../src/identity/security_master.js';
import type { DhanApiClient } from '../src/providers/dhan/dhan_api_client.js';
import { DhanInstrumentRegistry } from '../src/providers/dhan/dhan_instrument_map.js';
import { createMarketDataHttpServer, MarketDataTransportClient } from '../src/providers/dhan/dhan_market_data_http.js';
import { DhanInMemoryStateStore } from '../src/providers/dhan/dhan_state_store.js';
import { validateEnvelopeStructure } from '../src/contracts/envelope.js';
import { DhanMarketDataService } from '../src/providers/dhan/dhan_market_data_service.js';
import { deferredQuoteEvaluation, deferredQuoteEvaluationTime, defaultDhanQuoteTiming } from '../src/providers/dhan/dhan_quote_timing.js';
import { parseTradingCalendar, type TradingCalendar } from '../src/quality/trading_calendar.js';
import { generateTraceId } from '../src/providers/dhan/dhan_trace.js';

// All market data and calendars are synthetic; no Dhan transport is constructed.
const received = Date.parse('2026-12-08T09:25:44.527Z');
const trade = '08/12/2026 14:55:45';
const asOf = '2026-12-08T09:25:45.000Z';
const identity = buildD114SecurityIdentity('INE009A01021', 'EQ')!;
const request = { companyId: 'COMP_INFY', exchangeSegment: 'NSE_EQ' as const, securityIdentity: identity };
const trace = () => ({ traceVersion: '1' as const, actionId: generateTraceId() });
const calendar = (days: TradingCalendar['days']) => parseTradingCalendar({ schemaVersion: 1, id: 'synthetic', version: 'fixture', reviewedBy: 'fixture', days });
const openDay = { exchange: 'NSE' as const, date: '2026-12-08', status: 'OPEN' as const, source: 'synthetic',
  sessions: [{ opensAt: '2026-12-08T03:45:00Z', closesAt: '2026-12-08T10:00:00Z' }] };
const goodCalendar = calendar([openDay]);

function fixture(opts: { cal?: TradingCalendar | null; trade?: string; onFetch?: (f: Controls) => void;
  sleep?: (ms: number, f: Controls) => Promise<void>; stateStore?: DhanInMemoryStateStore; startWall?: number; } = {}) {
  let wall = opts.startWall ?? received, mono = 10_000, calls = 0;
  const sleeps: number[] = [];
  const controls = { advance: (wallMs: number, monoMs = wallMs) => { wall += wallMs; mono += monoMs; }, calls: () => calls, sleeps };
  const registry = new DhanInstrumentRegistry();
  registry.registerAll([{ companyId: request.companyId, exchange: 'NSE', symbol: 'INFY', exchangeSegment: 'NSE_EQ',
    isin: identity.isin, securityId: identity.securityId, dhanSecurityId: '1333', mappingProvenance: 'SYNTHETIC_PRE_ACCESS_FIXTURE' }]);
  const recorder = { recordSuccess: () => {}, recordFailure: () => {},
    restoreObservedState: () => ({ restored: true, priorAuthLatched: false }) };
  const client = { getConfig: () => ({ readiness: 'PRE_ACCESS_CREDENTIALS_UNAVAILABLE' }),
    getObservedState: () => ({ authLatched: false, lastFailure: null, lastSuccessAt: null, lastLatencyMs: null,
      lastAuthOutcome: 'UNKNOWN', consecutiveAuthFailures: 0 }),
    getStateRecorder: () => recorder,
    fetchMarketQuotes: async () => { calls++; opts.onFetch?.(controls); return { ok: true as const,
      value: { metrics: { latencyMs: 0 }, dto: { status: 'success', data: { NSE_EQ: { '1333': {
        last_price: 100, ohlc: { open: 99, high: 101, low: 98, close: 100 }, volume: 100, net_change: 1,
        last_trade_time: opts.trade ?? trade,
      } } } } } }; },
  } as unknown as DhanApiClient;
  const service = new DhanMarketDataService({ client, instrumentRegistry: registry,
    securityMaster: { getIdentity: () => identity, isEligible: () => true } as unknown as SecurityMaster,
    tradingCalendar: opts.cal === null ? undefined : opts.cal ?? goodCalendar, now: () => new Date(wall),
    stateStore: opts.stateStore,
    quoteTiming: { monotonicNow: () => mono, sleep: async ms => {
      sleeps.push(ms);
      if (opts.sleep) await opts.sleep(ms, controls); else controls.advance(ms);
    } },
  });
  service.start();
  return { service, ...controls };
}
type Controls = { advance: (wallMs: number, monoMs?: number) => void; calls: () => number; sleeps: number[] };

for (const traced of [false, true]) {
  test(`${traced ? 'traced' : 'untraced'} service accepts incident-like quote only after actual clock catches up`, async () => {
    const f = fixture();
    try {
      const result = await f.service.getQuote(request, traced ? trace() : undefined);
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.freshness, 'CURRENT');
        assert.equal(result.envelope.provenance.asOf, asOf);
        assert.equal(result.envelope.provenance.receivedAt, new Date(received).toISOString());
        assert.equal(result.envelope.provenance.evaluatedAt, asOf);
      }
      assert.deepEqual(f.sleeps, [473]); assert.equal(f.calls(), 1);
      const hit = await f.service.getQuote(request, traced ? trace() : undefined);
      assert.equal(hit.ok, true); assert.equal(f.calls(), 1);
    } finally { f.service.stop(); }
  });
}

test('post-fetch cache classification uses the real later clock even without deferral', async () => {
  const f = fixture({ onFetch: c => c.advance(600) });
  try {
    const result = await f.service.getQuote(request);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.envelope.provenance.receivedAt, '2026-12-08T09:25:45.127Z');
    assert.equal(f.calls(), 1); assert.deepEqual(f.sleeps, []);
  } finally { f.service.stop(); }
});

test('non-future quotes follow unchanged immediate path', async () => {
  const f = fixture({ trade: '08/12/2026 14:55:44' });
  try { const result = await f.service.getQuote(request); assert.equal(result.ok, true); assert.deepEqual(f.sleeps, []); }
  finally { f.service.stop(); }
});

test('future lead greater than one second is rejected without waiting or extra requests', async () => {
  const f = fixture({ trade: '08/12/2026 14:55:46' });
  try { const result = await f.service.getQuote(request); assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.failure.code, 'STALE_DATA_SUPPRESSED');
    assert.equal(f.calls(), 1); assert.deepEqual(f.sleeps, []); }
  finally { f.service.stop(); }
});

test('early wake waits the remainder of the SAME response, without another quote', async () => {
  let n = 0;
  const f = fixture({ sleep: async (ms, c) => { n++; c.advance(n === 1 ? ms - 1 : ms); } });
  try {
    const result = await f.service.getQuote(request);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.envelope.provenance.asOf, asOf);
      assert.equal(result.envelope.provenance.receivedAt, new Date(received).toISOString());
      assert.equal(result.envelope.provenance.evaluatedAt, asOf);
    }
    assert.deepEqual(f.sleeps, [473, 1]);
    assert.equal(f.calls(), 1);
  } finally { f.service.stop(); }
});

test('failed future wait exposes a safe reason through the service', async () => {
  const f = fixture({ trade: '08/12/2026 14:55:46' });
  try {
    const result = await f.service.getQuote(request);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.failure.code, 'STALE_DATA_SUPPRESSED');
      assert.match(result.failure.message, /FUTURE_OBSERVATION/);
      assert.match(result.failure.message, /FUTURE_LEAD_EXCEEDS_LIMIT/);
      assert.doesNotMatch(result.failure.message, /1333|COMP_INFY|08\/12\/2026/);
    }
    assert.equal(f.calls(), 1);
  } finally { f.service.stop(); }
});

test('a repeatedly early or frozen timer cannot loop indefinitely', async () => {
  let wall = received, mono = 0;
  const slow = await deferredQuoteEvaluation(asOf, new Date(received).toISOString(), 0,
    () => new Date(wall), { monotonicNow: () => mono, sleep: async () => { wall += 1; mono += 1; } });
  assert.equal(slow.evaluatedAt, null);
  assert.equal(slow.reason, 'WAIT_ATTEMPT_LIMIT');
  wall = received; mono = 0;
  const frozen = await deferredQuoteEvaluation(asOf, new Date(received).toISOString(), 0,
    () => new Date(wall), { monotonicNow: () => mono, sleep: async () => {} });
  assert.equal(frozen.reason, 'CLOCK_NO_PROGRESS');
});

for (const [label, sleep, reason] of [
  ['wall clock runs backward', async (ms: number, f: Controls) => f.advance(-10, ms), 'CLOCK_REGRESSED'],
  ['wall clock jumps forward', async (ms: number, f: Controls) => f.advance(ms + 100, ms), 'CLOCK_DISAGREEMENT'],
  ['monotonic clock runs backward', async (ms: number, f: Controls) => f.advance(ms, -1), 'CLOCK_REGRESSED'],
  ['scheduler is delayed past the bound', async (ms: number, f: Controls) => f.advance(1001), 'WAIT_LIMIT_EXCEEDED'],
  ['timer fails', async () => { throw new Error('synthetic timer failure'); }, 'WAIT_FAILED'],
] as const) {
  test(`${label}: fail closed without retry`, async () => {
    const f = fixture({ sleep });
    try { const result = await f.service.getQuote(request); assert.equal(result.ok, false);
      if (!result.ok) { assert.equal(result.failure.code, 'STALE_DATA_SUPPRESSED'); assert.match(result.failure.message, new RegExp(reason)); }
      assert.equal(f.calls(), 1); assert.deepEqual(f.sleeps, [473]); }
    finally { f.service.stop(); }
  });
}

for (const [label, cal, issue] of [
  ['missing coverage', calendar([]), 'MISSING_COVERAGE'],
  ['closed session', calendar([{ exchange: 'NSE', date: '2026-12-08', status: 'CLOSED', source: 'synthetic', sessions: [] }]), 'INVALID_OBSERVATION'],
  ['outside session', calendar([{ ...openDay, sessions: [{ opensAt: '2026-12-08T03:45:00Z', closesAt: '2026-12-08T09:25:44Z' }] }]), 'INVALID_OBSERVATION'],
] as const) {
  test(`${label} still fails after the wait`, async () => {
    const f = fixture({ cal });
    try { const result = await f.service.getQuote(request); assert.equal(result.ok, false);
      if (!result.ok) { assert.equal(result.failure.code, 'STALE_DATA_SUPPRESSED'); assert.match(result.failure.message, new RegExp(issue));
        if (label === 'outside session') assert.match(result.failure.message, /OUTSIDE_SESSION/);
        if (label === 'closed session') assert.match(result.failure.message, /CLOSED_SESSION_DAY/); }
      assert.equal(f.calls(), 1); assert.deepEqual(f.sleeps, [473]); }
    finally { f.service.stop(); }
  });
}

test('legacy no-calendar mode is unchanged and does not introduce a wait', async () => {
  const f = fixture({ cal: null });
  try { const result = await f.service.getQuote(request); assert.equal(result.ok, true); assert.deepEqual(f.sleeps, []); }
  finally { f.service.stop(); }
});

test('duplicate concurrent requests share one response and one wait', async () => {
  let release!: () => void; let entered!: () => void;
  const gate = new Promise<void>(r => { release = r; });
  const started = new Promise<void>(r => { entered = r; });
  const f = fixture({ sleep: async (ms, c) => { entered(); await gate; c.advance(ms); } });
  try {
    const first = f.service.getQuote(request); await started;
    const second = f.service.getQuote(request); release();
    const results = await Promise.all([first, second]);
    assert.ok(results.every(r => r.ok)); assert.equal(f.calls(), 1); assert.deepEqual(f.sleeps, [473]);
  } finally { release(); f.service.stop(); }
});

for (const traced of [false, true]) {
  test(`HTTP ${traced ? 'traced' : 'untraced'} returns the deferred quote and original receipt`, async () => {
    const f = fixture();
    const server = createMarketDataHttpServer({ service: f.service, token: 'synthetic-local-test-token-12345', host: '127.0.0.1', env: {} });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/quotes`, {
        method: 'POST', headers: { authorization: 'Bearer synthetic-local-test-token-12345', 'content-type': 'application/json',
          ...(traced ? { 'X-IIPS-Trace-Version': '1', 'X-IIPS-Action-Id': generateTraceId() } : {}) },
        body: JSON.stringify({ companyId: request.companyId, securityId: identity.securityId, exchangeSegment: 'NSE_EQ' }),
      });
      assert.equal(res.status, 200);
      const body = await res.json() as { envelope: { provenance: { asOf: string; receivedAt: string; evaluatedAt: string } } };
      assert.equal(body.envelope.provenance.asOf, asOf);
      assert.equal(body.envelope.provenance.receivedAt, new Date(received).toISOString());
      assert.equal(body.envelope.provenance.evaluatedAt, asOf); assert.equal(f.calls(), 1);
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); f.service.stop(); }
  });
}

test('real scheduler accepts only after the clock catches up, otherwise fails closed', async () => {
  const receipt = new Date(); const startMono = performance.now();
  const future = new Date(receipt.getTime() + 40).toISOString();
  let observedWall = receipt.getTime(), observedMono = startMono;
  const result = await deferredQuoteEvaluationTime(future, receipt.toISOString(), startMono,
    () => { const d = new Date(); observedWall = d.getTime(); return d; },
    { sleep: defaultDhanQuoteTiming.sleep, monotonicNow: () => { observedMono = performance.now(); return observedMono; } });
  if (result !== null) {
    assert.ok(Date.parse(result) >= Date.parse(future));
  } else {
    // Node timers can wake early, or a loaded runner can cross the one-second
    // deadline. Both must reject; do not make this test assume scheduler precision.
    const wallElapsed = observedWall - receipt.getTime(), monoElapsed = observedMono - startMono;
    assert.ok(observedWall < Date.parse(future) || wallElapsed < 0 || monoElapsed < 0 ||
      wallElapsed > 1_000 || monoElapsed > 1_000 || Math.abs(wallElapsed - monoElapsed) > 50);
  }
});

test('exact one-second future lead is eligible, while longer leads are not', async () => {
  const f = fixture({ trade: '08/12/2026 14:55:46', onFetch: c => c.advance(473) });
  try {
    const result = await f.service.getQuote(request);
    assert.equal(result.ok, true); assert.deepEqual(f.sleeps, [1000]); assert.equal(f.calls(), 1);
    if (result.ok) {
      assert.equal(result.envelope.provenance.receivedAt, '2026-12-08T09:25:45.000Z');
      assert.equal(result.envelope.provenance.evaluatedAt, '2026-12-08T09:25:46.000Z');
    }
  } finally { f.service.stop(); }
});

test('invalid clock and nonadvancing clock reject without fabricating evaluation time', async () => {
  const badClock = await deferredQuoteEvaluationTime(asOf, new Date(received).toISOString(), 0,
    () => new Date(NaN), { monotonicNow: () => 0, sleep: async () => {} });
  assert.equal(badClock, null);
  const frozen = await deferredQuoteEvaluationTime(asOf, new Date(received).toISOString(), 0,
    () => new Date(received), { monotonicNow: () => 0, sleep: async () => {} });
  assert.equal(frozen, null);
  const invalidMono = await deferredQuoteEvaluationTime(asOf, new Date(received).toISOString(), NaN,
    () => new Date(received), { monotonicNow: () => 0, sleep: async () => { throw new Error('must not sleep'); } });
  assert.equal(invalidMono, null);
});

test('already old data remains suppressed without delay or additional request', async () => {
  const f = fixture({ trade: '08/12/2026 14:20:00' });
  try { const result = await f.service.getQuote(request); assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.failure.code, 'STALE_DATA_SUPPRESSED');
    assert.deepEqual(f.sleeps, []); assert.equal(f.calls(), 1); }
  finally { f.service.stop(); }
});

test('malformed payload remains rejected before any wait', async () => {
  const f = fixture({ trade: 'not a timestamp' });
  try { const result = await f.service.getQuote(request); assert.equal(result.ok, false);
    assert.equal(f.calls(), 1); assert.deepEqual(f.sleeps, []); }
  finally { f.service.stop(); }
});

test('HTTP timeout abandons orphaned work; a later caller starts new work', async () => {
  let release!: () => void; let entered!: () => void;
  const gate = new Promise<void>(r => { release = r; });
  const started = new Promise<void>(r => { entered = r; });
  const f = fixture({ sleep: async (ms, c) => { entered(); await gate; c.advance(ms); } });
  const server = createMarketDataHttpServer({ service: f.service, token: 'synthetic-local-test-token-12345',
    host: '127.0.0.1', env: {}, requestTimeoutMs: 20 });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/quotes`, {
      method: 'POST', headers: { authorization: 'Bearer synthetic-local-test-token-12345', 'content-type': 'application/json' },
      body: JSON.stringify({ companyId: request.companyId, securityId: identity.securityId, exchangeSegment: 'NSE_EQ' }),
    });
    await started;
    const res = await response;
    assert.equal(res.status, 504); assert.equal(f.calls(), 1);
    release();
    const completed = await f.service.getQuote(request);
    assert.equal(completed.ok, true); assert.equal(f.calls(), 2);
  } finally { release(); await new Promise<void>(resolve => server.close(() => resolve())); f.service.stop(); }
});

test('deferred provenance survives freshness projection and persisted-cache restore', async () => {
  const store = new DhanInMemoryStateStore();
  const f = fixture({ stateStore: store });
  try {
    const result = await f.service.getQuote(request);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(validateEnvelopeStructure(result.envelope).isValid, true);
    const status = f.service.getFreshness({ domain: 'D01_QUOTES', ...request });
    assert.equal(status.verdict, 'GOOD'); assert.equal(status.asOf, asOf);
    assert.equal(status.receivedAt, new Date(received).toISOString());
    assert.equal(status.observationEvaluatedAt, asOf);
    assert.equal(f.service.persistRetainedState().outcome.status, 'SAVED');
  } finally { f.service.stop(); }
  const restored = fixture({ stateStore: store, startWall: Date.parse(asOf) });
  try {
    const result = await restored.service.getQuote(request);
    assert.equal(result.ok, true); assert.equal(restored.calls(), 0);
    if (result.ok) {
      assert.equal(result.envelope.provenance.receivedAt, new Date(received).toISOString());
      assert.equal(result.envelope.provenance.asOf, asOf);
    }
  } finally { restored.service.stop(); }
});

test('loopback transport consumer accepts deferred provenance without rewriting it', async () => {
  const f = fixture();
  const server = createMarketDataHttpServer({ service: f.service, token: 'synthetic-local-test-token-12345', host: '127.0.0.1', env: {} });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const client = new MarketDataTransportClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      'synthetic-local-test-token-12345', { env: {} });
    const result = await client.getQuote(request);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.envelope.provenance.asOf, asOf);
      assert.equal(result.envelope.provenance.receivedAt, new Date(received).toISOString());
      assert.equal(result.envelope.provenance.evaluatedAt, asOf);
    }
    assert.equal(f.calls(), 1);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); f.service.stop(); }
});

test('loopback consumer receives future-timing reason without an extra request', async () => {
  const f = fixture({ trade: '08/12/2026 14:55:46' });
  const server = createMarketDataHttpServer({ service: f.service, token: 'synthetic-local-test-token-12345', host: '127.0.0.1', env: {} });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const client = new MarketDataTransportClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      'synthetic-local-test-token-12345', { env: {} });
    const result = await client.getQuote(request);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.failure.code, 'STALE_DATA_SUPPRESSED');
      assert.match(result.failure.message, /FUTURE_OBSERVATION/);
      assert.match(result.failure.message, /FUTURE_LEAD_EXCEEDS_LIMIT/);
    }
    assert.equal(f.calls(), 1);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); f.service.stop(); }
});

test('several early wakes, exact boundary, invalid clock and later regression', async () => {
  let wall = received, mono = 0, calls = 0;
  const result = await deferredQuoteEvaluation(asOf, new Date(received).toISOString(), 0,
    () => new Date(wall), { monotonicNow: () => mono, sleep: async ms => {
      calls++; const advance = calls < 3 ? Math.floor(ms / 2) : ms;
      wall += advance; mono += advance;
    } });
  assert.equal(result.evaluatedAt, asOf); assert.equal(calls, 3);
  wall = received; mono = 0;
  const boundary = await deferredQuoteEvaluation(new Date(received + 1000).toISOString(), new Date(received).toISOString(), 0,
    () => new Date(wall), { monotonicNow: () => mono, sleep: async ms => { wall += ms; mono += ms; } });
  assert.equal(boundary.evaluatedAt, new Date(received + 1000).toISOString());
  const invalid = await deferredQuoteEvaluation(asOf, new Date(received).toISOString(), 0,
    () => new Date(NaN), { monotonicNow: () => 0, sleep: async () => {} });
  assert.equal(invalid.reason, 'CLOCK_INVALID');
  wall = received; mono = 0; calls = 0;
  const regressed = await deferredQuoteEvaluation(asOf, new Date(received).toISOString(), 0,
    () => new Date(wall), { monotonicNow: () => mono, sleep: async () => {
      calls++; if (calls === 1) { wall += 100; mono += 100; } else { wall--; mono++; }
    } });
  assert.equal(regressed.reason, 'CLOCK_REGRESSED');
});


test('clock is rechecked even if normalization reaches the future timestamp without sleeping', async () => {
  let reads = 0;
  const outcome = await deferredQuoteEvaluation(asOf, new Date(received).toISOString(), 0,
    () => new Date(received + (++reads === 1 ? 500 : 499)),
    { monotonicNow: () => 500, sleep: async () => { throw new Error('unexpected sleep'); } });
  assert.equal(outcome.reason, 'CLOCK_REGRESSED');
  assert.equal(reads, 2);
});
