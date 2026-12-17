/** Fictional BE-series transition tests. No network, provider credential, or real holdings. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildD114SecurityIdentity } from '../src/contracts/types.js';
import { SecurityMaster } from '../src/identity/security_master.js';
import type { DhanApiClient } from '../src/providers/dhan/dhan_api_client.js';
import { DhanMarketDataService } from '../src/providers/dhan/dhan_market_data_service.js';
import { DhanInMemoryStateStore } from '../src/providers/dhan/dhan_state_store.js';
import { parseInstrumentMasterCsv } from '../src/providers/dhan/dhan_instrument_master_parser.js';
import { qualifyInstrumentMaster } from '../src/providers/dhan/dhan_instrument_master_qualification.js';
import type { SourceRetrievalEvidence } from '../src/providers/dhan/dhan_instrument_master_source.js';

const isin = 'INE000SYNTH1';
const companyId = 'COMP-SYNTH-A';
const eq = buildD114SecurityIdentity(isin, 'EQ')!;
const be = buildD114SecurityIdentity(isin, 'BE')!;
const date = '2026-12-08T09:25:44.527Z';
const header = 'EXCH_ID,SEGMENT,SECURITY_ID,ISIN,INSTRUMENT,SERIES,SYMBOL_NAME';
const source: SourceRetrievalEvidence = {
  url: 'https://synthetic.invalid/master.csv', retrievedAtUtc: '2026-12-08T00:00:00Z',
  httpStatus: 200, contentType: 'text/csv', contentLength: 0, rawSha256: 'synthetic', byteSize: 0, ok: true,
};

function securityMaster(): SecurityMaster {
  const master = new SecurityMaster();
  master.registerEntity({ companyId, isin, companyName: 'Synthetic', industry: 'T', sector: 'T',
    effectiveFrom: '2026-01-01', listings: [{ exchange: 'NSE', symbol: 'SYNTHA', status: 'ACTIVE', lotSize: 1, tickSize: 0.05 }] });
  return master;
}
function fixture(series: 'EQ' | 'BE', mappedId: string, options: { stateStore?: DhanInMemoryStateStore; serveOld?: boolean } = {}) {
  const master = securityMaster();
  const csv = `${header}\nNSE,E,${mappedId},${isin},EQUITY,${series},SYNTHA\n`;
  const { manifest, registry } = qualifyInstrumentMaster(parseInstrumentMasterCsv(csv), master, source);
  assert.equal(manifest.qualified, 1);
  let calls = 0;
  const recorder = { recordSuccess: () => {}, recordFailure: () => {},
    restoreObservedState: () => ({ restored: true, priorAuthLatched: false }) };
  const client = { getConfig: () => ({ readiness: 'PRE_ACCESS_CREDENTIALS_UNAVAILABLE' }),
    getObservedState: () => ({ authLatched: false, lastFailure: null, lastSuccessAt: null, lastLatencyMs: null,
      lastAuthOutcome: 'UNKNOWN', consecutiveAuthFailures: 0 }), getStateRecorder: () => recorder,
    fetchMarketQuotes: async (instruments: readonly { dhanSecurityId: string; exchangeSegment: string }[]) => {
      calls++;
      const id = instruments[0]!.dhanSecurityId;
      const data = id === '202' || (id === '101' && options.serveOld) ? { [id]: { last_price: 100, ohlc: { open: 99, high: 101, low: 98, close: 100 },
        volume: 100, net_change: 1, last_trade_time: '08/12/2026 14:55:44' } } : {};
      return { ok: true as const, value: { metrics: { latencyMs: 0 }, dto: { status: 'success', data: { NSE_EQ: data } } } };
    },
  } as unknown as DhanApiClient;
  const service = new DhanMarketDataService({ client, instrumentRegistry: registry, securityMaster: master, now: () => new Date(date), stateStore: options.stateStore });
  service.start();
  return { service, calls: () => calls };
}

test('stale EQ mapping can reach a synthetic missing-key response; no price is fabricated', async () => {
  const f = fixture('EQ', '101');
  try {
    const result = await f.service.getQuote({ companyId, securityIdentity: eq, exchangeSegment: 'NSE_EQ' });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.failure.code, 'INSTRUMENT_NOT_IN_RESPONSE');
    assert.equal(f.calls(), 1);
  } finally { f.service.stop(); }
});

test('fresh BE mapping requires exact BE identity; EQ never silently falls back', async () => {
  const f = fixture('BE', '202');
  try {
    const wrongSeries = await f.service.getQuote({ companyId, securityIdentity: eq, exchangeSegment: 'NSE_EQ' });
    assert.equal(wrongSeries.ok, false);
    if (!wrongSeries.ok) assert.equal(wrongSeries.failure.code, 'UNRESOLVED_INSTRUMENT');
    assert.equal(f.calls(), 0);
    const correct = await f.service.getQuote({ companyId, securityIdentity: be, exchangeSegment: 'NSE_EQ' });
    assert.equal(correct.ok, true);
    if (correct.ok) assert.equal(correct.envelope.payload.ltp, 100);
    assert.equal(f.calls(), 1);
    const wrongVenue = await f.service.getQuote({ companyId, securityIdentity: be, exchangeSegment: 'BSE_EQ' });
    assert.equal(wrongVenue.ok, false);
    assert.equal(f.calls(), 1);
  } finally { f.service.stop(); }
});


test('restored EQ cache cannot satisfy a new BE identity', async () => {
  const stateStore = new DhanInMemoryStateStore();
  const old = fixture('EQ', '101', { stateStore, serveOld: true });
  try {
    const oldQuote = await old.service.getQuote({ companyId, securityIdentity: eq, exchangeSegment: 'NSE_EQ' });
    assert.equal(oldQuote.ok, true);
    assert.equal(old.service.persistRetainedState().outcome.status, 'SAVED');
  } finally { old.service.stop(); }
  const updated = fixture('BE', '202', { stateStore });
  try {
    const staleIdentity = await updated.service.getQuote({ companyId, securityIdentity: eq, exchangeSegment: 'NSE_EQ' });
    assert.equal(staleIdentity.ok, false);
    assert.equal(updated.calls(), 0);
    const newQuote = await updated.service.getQuote({ companyId, securityIdentity: be, exchangeSegment: 'NSE_EQ' });
    assert.equal(newQuote.ok, true);
    assert.equal(updated.calls(), 1); // restored EQ entry must not be reused as BE
  } finally { updated.service.stop(); }
});
