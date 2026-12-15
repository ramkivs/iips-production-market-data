import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { DhanQuoteScheduler } from '../src/providers/dhan/dhan_quote_scheduler.js';
import { DhanServerHttpsTransport } from '../src/providers/dhan/dhan_server_egress.js';
import { DhanApiClient, DhanTransportTimeoutError, DhanTransportUnavailableError } from '../src/providers/dhan/dhan_api_client.js';
import { withBoundedRetry } from '../src/providers/dhan/dhan_operational_controls.js';
import { dhanFailure } from '../src/providers/dhan/dhan_failures.js';
import { buildD114SecurityIdentity } from '../src/contracts/types.js';
import { DhanInstrumentRegistry } from '../src/providers/dhan/dhan_instrument_map.js';
import { DhanMarketDataService } from '../src/providers/dhan/dhan_market_data_service.js';
import { SecurityMaster } from '../src/identity/security_master.js';
import { resolveDhanProviderConfig } from '../src/providers/dhan/dhan_config.js';

const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

test('FIFO scheduler: monotonic spacing, cancellation, queue bound, clock regression and shutdown', async () => {
  let now = 0, serial = 0;
  const timers = new Map<number, { due: number; fn: () => void }>();
  const setTimer = (fn: () => void, delay: number) => {
    const id = ++serial; timers.set(id, { due: now + delay, fn }); return id as unknown as ReturnType<typeof setTimeout>;
  };
  const clearTimer = (id: ReturnType<typeof setTimeout>) => { timers.delete(id as unknown as number); };
  const advance = (time: number) => {
    now = time;
    for (const [id, timer] of [...timers]) if (timer.due <= now) { timers.delete(id); timer.fn(); }
  };
  const gate = new DhanQuoteScheduler(1100, 2, () => now, setTimer, clearTimer);
  const ac = new AbortController();
  const starts: number[] = [];
  const work = () => { starts.push(now); return Promise.resolve('ok'); };
  assert.equal(await gate.run(new AbortController().signal, work), 'ok');
  const cancelled = gate.run(ac.signal, work);
  const cancellation = assert.rejects(cancelled, DhanTransportTimeoutError);
  const waiting = gate.run(new AbortController().signal, work);
  await assert.rejects(gate.run(new AbortController().signal, work), DhanTransportUnavailableError);
  ac.abort(); await cancellation;
  advance(1099); assert.deepEqual(starts, [0]);
  advance(1100); assert.equal(await waiting, 'ok');
  // A backwards jump must not release the next start early.
  advance(100);
  const following = gate.run(new AbortController().signal, work);
  advance(2199); assert.deepEqual(starts, [0, 1100]);
  advance(2200); await following; assert.deepEqual(starts, [0, 1100, 2200]);
  const closedWait = gate.run(new AbortController().signal, work);
  const rejection = assert.rejects(closedWait, DhanTransportUnavailableError);
  gate.shutdown(); await rejection;
  assert.equal(timers.size, 0);
  await assert.rejects(gate.run(new AbortController().signal, work), DhanTransportUnavailableError);

  // Slow synchronous send setup and a re-entrant caller cannot shorten spacing.
  const reentrantGate = new DhanQuoteScheduler(1100, 2, () => now, setTimer, clearTimer);
  let nested!: Promise<string>;
  const initial = reentrantGate.run(new AbortController().signal, () => {
    nested = reentrantGate.run(new AbortController().signal, work);
    now += 500;
    return Promise.resolve('first');
  });
  await initial;
  advance(3799); assert.deepEqual(starts, [0, 1100, 2200]);
  advance(3800); await nested;
  assert.deepEqual(starts, [0, 1100, 2200, 3800]);
  reentrantGate.shutdown();
});

test('shared real egress boundary paces quote family, auth retry and cancels timed-out work', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const advance = async (ms: number) => { now += ms; t.mock.timers.tick(ms); await flush(); };
  const sent: { path: string; at: number }[] = [];
  let status = 200;
  let body = '{}';
  const fetchImpl: typeof fetch = async (url) => {
    sent.push({ path: new URL(String(url)).pathname, at: now });
    const result = status;
    if (status === 401) status = 429;
    return new Response(body, { status: result });
  };
  const a = new DhanServerHttpsTransport({ env: {}, fetchImpl });
  const b = new DhanServerHttpsTransport({ env: {}, fetchImpl });
  const request = (path: string, signal?: AbortSignal) => ({ method: 'POST' as const,
    url: `https://api.dhan.co/v2${path}`, headers: {}, timeoutMs: 5000, signal });
  const first = a.send(request('/marketfeed/ltp'));
  const second = b.send(request('/marketfeed/ohlc'));
  const third = a.send(request('/marketfeed/quote'));
  const historical = b.send(request('/charts/historical'));
  await Promise.all([first, historical]);
  assert.deepEqual(sent.map(x => x.path), ['/v2/marketfeed/ltp', '/v2/charts/historical']);
  await advance(1099); assert.equal(sent.length, 2);
  await advance(1); await second;
  await advance(1100); await third;
  assert.deepEqual(sent.map(x => x.at), [0, 0, 1100, 2200]);
  const abort = new AbortController();
  const cancelled = b.send(request('/marketfeed/quote', abort.signal));
  const cancelledResult = assert.rejects(cancelled, DhanTransportTimeoutError);
  abort.abort(); await cancelledResult;
  const closing = b.send(request('/marketfeed/quote'));
  const closeResult = assert.rejects(closing, DhanTransportTimeoutError);
  b.close(); await closeResult;

  // Client timeout expires while queued; no late send after the deadline.
  const cfg = resolveDhanProviderConfig({}).config;
  const resolver = { resolve: async () => ({ accessToken: 'synthetic', clientId: 'synthetic' }) };
  const client = new DhanApiClient({ config: { ...cfg, baseUrl: 'https://api.dhan.co/v2', timeoutMs: 500 }, credentialResolver: resolver, transport: a });
  const timed = client.executeJsonPost('/marketfeed/quote', '{}');
  await flush(); await advance(500);
  const timedResult = await timed;
  assert.equal(client.getVendorRequestsTotal(), 0);
  assert.equal(timedResult.ok, false);
  if (!timedResult.ok) assert.equal(timedResult.failure.code, 'TIMEOUT');
  await advance(600); assert.equal(sent.length, 4);

  // The authorized single auth retry passes the same gate; 429 does not retry.
  const retryClient = new DhanApiClient({ config: { ...cfg, baseUrl: 'https://api.dhan.co/v2', timeoutMs: 5000 }, credentialResolver: resolver, transport: a });
  status = 401;
  const result = retryClient.executeJsonPost('/marketfeed/quote', '{}');
  await flush();
  assert.equal(sent.length, 5);
  await advance(1099); assert.equal(sent.length, 5);
  await advance(1); const final = await result;
  assert.equal(sent.length, 6);
  assert.equal(sent[5]!.at - sent[4]!.at, 1100);
  assert.equal(final.ok, false);
  if (!final.ok) assert.equal(final.failure.code, 'RATE_LIMITED');
  await advance(5000); assert.equal(sent.length, 6);

  // A probe shares the same queue and reports that it was not sent if its deadline expires.
  const probeClient = new DhanApiClient({ config: { ...cfg, readiness: 'CREDENTIAL_REFERENCES_CONFIGURED', baseUrl: 'https://api.dhan.co/v2', timeoutMs: 500 }, credentialResolver: resolver, transport: a });
  status = 200;
  await a.send(request('/marketfeed/ltp'));
  const probe = probeClient.probeOnce({ exchangeSegment: 'NSE_EQ', dhanSecurityId: '1' });
  await flush(); await advance(500);
  const probeResult = await probe;
  assert.equal(probeResult.probeAttempted, false);
  assert.equal(probeResult.probeCount, 0);
  assert.equal(probeResult.failureCategory, 'TIMEOUT');
  assert.equal(probeClient.getVendorRequestsTotal(), 0);
  await advance(600); assert.equal(sent.length, 7);

  // Even if both timers become overdue before the event loop resumes, no late dispatch.
  const prior = a.send(request('/marketfeed/quote'));
  await prior;
  const expired = a.send({ ...request('/marketfeed/quote'), timeoutMs: 500 });
  const expiredResult = assert.rejects(expired, DhanTransportTimeoutError);
  await advance(1100); await expiredResult;
  assert.equal(sent.length, 8);

  // Exercise the real service, cache and coalescer above the same paced egress.
  await advance(1100);
  const registry = new DhanInstrumentRegistry();
  registry.register({ companyId: 'SYNTH', isin: 'INE000SYNTH1', securityId: 'ISIN:INE000SYNTH1:EQ',
    exchange: 'NSE', symbol: 'SYNTH', exchangeSegment: 'NSE_EQ', dhanSecurityId: '900001001',
    mappingProvenance: 'SYNTHETIC_PRE_ACCESS_FIXTURE', instrumentType: 'EQUITY', active: true });
  const master = new SecurityMaster();
  master.registerEntity({ companyId: 'SYNTH', isin: 'INE000SYNTH1', companyName: 'Synthetic', industry: 'T', sector: 'T',
    effectiveFrom: '2026-01-01', listings: [{ exchange: 'NSE', symbol: 'SYNTH', status: 'ACTIVE', lotSize: 1, tickSize: 0.05 }] });
  body = JSON.stringify({ status: 'success', data: { NSE_EQ: { '900001001': { last_price: 100,
    ohlc: { open: 99, close: 100, high: 101, low: 98 }, volume: 100, net_change: 1,
    last_trade_time: '25/09/2026 15:29:58' } } } });
  const makeService = () => {
    const api = new DhanApiClient({ config: { ...cfg, baseUrl: 'https://api.dhan.co/v2', timeoutMs: 5000 }, credentialResolver: resolver, transport: a });
    const service = new DhanMarketDataService({ client: api, securityMaster: master, instrumentRegistry: registry, now: () => new Date('2026-09-25T10:00:00.000Z') });
    service.start(); return service;
  };
  const service = makeService();
  const scope = { companyId: 'SYNTH', securityIdentity: buildD114SecurityIdentity('INE000SYNTH1', 'EQ')!, exchangeSegment: 'NSE_EQ' as const };
  const [one, two] = await Promise.all([service.getQuote(scope), service.getQuote(scope)]);
  assert.equal(one.ok, true); assert.equal(two.ok, true);
  assert.equal(sent.length, 9, 'coalesced calls send once');
  const cached = await service.getQuote(scope);
  assert.equal(cached.ok, true); assert.equal(sent.length, 9, 'cache hit does not enter the gate');
  service.stop();
  await advance(1100);
  const limitedService = makeService(); status = 429;
  const limited = await limitedService.getQuote(scope);
  assert.equal(limited.ok, false);
  if (!limited.ok) assert.equal(limited.failure.httpStatus, 429);
  assert.equal(sent.length, 10, 'service propagates the first 429 without retry');
  limitedService.stop();
  const liveProbe = new DhanApiClient({ config: { ...cfg, readiness: 'CREDENTIAL_REFERENCES_CONFIGURED', baseUrl: 'https://api.dhan.co/v2', timeoutMs: 5000 }, credentialResolver: resolver, transport: a });
  const queuedProbe = liveProbe.probeOnce({ exchangeSegment: 'NSE_EQ', dhanSecurityId: '1' });
  await flush(); assert.equal(sent.length, 10);
  await advance(1100);
  const probeResponse = await queuedProbe;
  assert.equal(sent.length, 11); assert.equal(probeResponse.probeAttempted, true);
  assert.equal(probeResponse.failureCategory, 'RATE_LIMITED');
  assert.equal(liveProbe.getVendorRequestsTotal(), 1);
  a.close();
});

test('orchestration retry helper stops immediately on upstream 429', async () => {
  let attempts = 0;
  const result = await withBoundedRetry(async () => {
    attempts++;
    return dhanFailure('RATE_LIMITED', 'synthetic limit', { httpStatus: 429 });
  }, { sleep: async () => { throw new Error('must not sleep'); } });
  assert.equal(attempts, 1);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.failure.httpStatus, 429);
});
