import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DhanApiClient } from '../src/providers/dhan/dhan_api_client.js';
import { DhanServerHttpsTransport } from '../src/providers/dhan/dhan_server_egress.js';
import { DhanMarketDataService } from '../src/providers/dhan/dhan_market_data_service.js';
import { DhanInstrumentRegistry } from '../src/providers/dhan/dhan_instrument_map.js';
import { SecurityMaster } from '../src/identity/security_master.js';
import { createMarketDataHttpServer } from '../src/providers/dhan/dhan_market_data_http.js';
import { resolveDhanProviderConfig } from '../src/providers/dhan/dhan_config.js';

const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const eventLoop = () => new Promise<void>(resolve => setImmediate(resolve));

test('HTTP coalesced disconnect and caller deadline stop further quote sends', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const advance = async (ms: number) => { now += ms; t.mock.timers.tick(ms); await flush(); await eventLoop(); };
  const sent: number[] = [];
  let firstSend!: () => void;
  const sentFirst = new Promise<void>(resolve => { firstSend = resolve; });
  const transport = new DhanServerHttpsTransport({ env: {}, fetchImpl: async () => {
    sent.push(now); firstSend(); return new Response('{}', { status: 500 });
  } });
  const config = resolveDhanProviderConfig({}).config;
  const client = new DhanApiClient({ config: { ...config, baseUrl: 'https://api.dhan.co/v2', timeoutMs: 5000 }, transport,
    credentialResolver: { resolve: async () => ({ clientId: 'synthetic', accessToken: 'synthetic' }) } });
  const registry = new DhanInstrumentRegistry();
  registry.register({ companyId: 'SYNTH', isin: 'INE000SYNTH1', securityId: 'ISIN:INE000SYNTH1:EQ', exchange: 'NSE',
    symbol: 'SYNTH', exchangeSegment: 'NSE_EQ', dhanSecurityId: '900001001', mappingProvenance: 'SYNTHETIC_PRE_ACCESS_FIXTURE', instrumentType: 'EQUITY', active: true });
  const master = new SecurityMaster();
  master.registerEntity({ companyId: 'SYNTH', isin: 'INE000SYNTH1', companyName: 'Synthetic', industry: 'T', sector: 'T',
    effectiveFrom: '2026-01-01', listings: [{ exchange: 'NSE', symbol: 'SYNTH', status: 'ACTIVE', lotSize: 1, tickSize: 0.05 }] });
  const service = new DhanMarketDataService({ client, securityMaster: master, instrumentRegistry: registry, now: () => new Date('2026-09-25T10:00:00Z') });
  service.start();
  let callCount = 0;
  let both!: () => void, firstClosed!: () => void, secondClosed!: () => void;
  const bothCalls = new Promise<void>(r => { both = r; });
  const firstAbort = new Promise<void>(r => { firstClosed = r; });
  const secondAbort = new Promise<void>(r => { secondClosed = r; });
  const original = service.getQuote.bind(service);
  service.getQuote = (q, trace, signal) => {
    callCount++;
    const n = callCount;
    signal?.addEventListener('abort', () => { if (n === 1) firstClosed(); else if (n === 2) secondClosed(); });
    if (n === 2) both();
    return original(q, trace, signal);
  };
  const server = createMarketDataHttpServer({ service, token: 'synthetic-transport-token', env: {} });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const body = JSON.stringify({ companyId: 'SYNTH', securityId: 'ISIN:INE000SYNTH1:EQ', exchangeSegment: 'NSE_EQ' });
  function call(deadline?: number) {
    const req = httpRequest({ host: '127.0.0.1', port, path: '/v1/quotes', method: 'POST',
      headers: { authorization: 'Bearer synthetic-transport-token', 'content-type': 'application/json',
        ...(deadline !== undefined ? { 'x-ipd-deadline-ms': String(deadline) } : {}) } });
    req.on('error', () => {}); req.end(body); return req;
  }
  try {
    const a = call(); const b = call();
    await bothCalls; await sentFirst; await flush();
    assert.equal(sent.length, 1, 'coalesced requests share the first send');
    a.destroy(); await firstAbort; await flush();
    await advance(150); await advance(950);
    assert.equal(sent.length, 2, 'remaining caller keeps shared retry alive');
    b.destroy(); await secondAbort; await flush();
    await advance(5000);
    assert.equal(sent.length, 2, 'no send after final interested caller disconnects');

    // An explicit caller deadline is checked synchronously at egress even if
    // the fake event loop advances past it before running any timeout callback.
    const c = call(Date.now() + 250);
    const response = new Promise<number>(resolve => c.on('response', res => { res.resume(); res.on('end', () => resolve(res.statusCode!)); }));
    while (sent.length < 3) await eventLoop();
    await flush();
    now += 1200; // monotonic time advances while timeout callbacks are still pending
    t.mock.timers.tick(150);
    await flush(); await eventLoop();
    assert.equal(sent.length, 3, 'expired deadline is checked before overdue retry');
    t.mock.timers.tick(100);
    await flush();
    const status = await response;
    assert.ok(status === 502 || status === 504);
    await advance(5000);
    assert.equal(sent.length, 3, 'caller deadline prevents later queued retry');
  } finally {
    transport.close(); service.stop(); server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('cancelled waiters release coalescer and concurrency permits without retry', async () => {
  const { DhanConcurrencyLimiter, DhanRequestCoalescer, withBoundedRetry } = await import('../src/providers/dhan/dhan_operational_controls.js');
  const limiter = new DhanConcurrencyLimiter(1, 1);
  assert.equal(await limiter.acquire(), true);
  const cancelled = new AbortController();
  const waiting = limiter.acquire(cancelled.signal);
  cancelled.abort(); assert.equal(await waiting, false);
  limiter.release();
  assert.equal(limiter.currentInFlight, 0);
  assert.equal(await limiter.acquire(), true); limiter.release();
  assert.equal(limiter.currentInFlight, 0);

  const coalescer = new DhanRequestCoalescer();
  const caller = new AbortController();
  let workSignal!: AbortSignal;
  const result = coalescer.run('synthetic', async signal => {
    workSignal = signal;
    return new Promise<string>(() => {});
  }, caller.signal);
  await flush();
  const rejected = assert.rejects(result, /QUOTE_OPERATION_CANCELLED/);
  caller.abort(); await rejected;
  assert.equal(workSignal.aborted, true);
  assert.equal(coalescer.pendingCount, 0);

  const operation = new AbortController();
  let attempts = 0;
  const retry = withBoundedRetry(async () => {
    attempts++;
    return new Promise<never>(() => {});
  }, { signal: operation.signal });
  await flush(); operation.abort();
  const outcome = await retry;
  assert.equal(outcome.ok, false); assert.equal(attempts, 1);
});

test('cancellation during credential reread blocks the auth retry', async () => {
  const config = resolveDhanProviderConfig({}).config;
  let reads = 0, sends = 0;
  let entered!: () => void, release!: () => void;
  const reread = new Promise<void>(r => { entered = r; });
  const gate = new Promise<void>(r => { release = r; });
  const client = new DhanApiClient({ config: { ...config, timeoutMs: 5000 },
    credentialResolver: { resolve: async () => {
      if (++reads === 2) { entered(); await gate; }
      return { clientId: 'synthetic', accessToken: 'synthetic' };
    } },
    transport: { send: async () => { sends++; return { status: 401, bodyText: '{}' }; } },
  });
  const controller = new AbortController();
  const pending = client.executeJsonPost('/marketfeed/quote', '{}', { signal: controller.signal });
  await reread; controller.abort(); release();
  const outcome = await pending;
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.equal(outcome.failure.code, 'TIMEOUT');
  assert.equal(sends, 1);
});

test('IPD transport client propagates its quote deadline without vendor identifiers', async () => {
  const { MarketDataTransportClient } = await import('../src/providers/dhan/dhan_market_data_http.js');
  const { buildD114SecurityIdentity } = await import('../src/contracts/types.js');
  let header: string | undefined;
  const before = Date.now();
  const local = new MarketDataTransportClient('http://127.0.0.1:12345', 'synthetic-transport-token', {
    timeoutMs: 10_000, env: {}, fetchImpl: async (_url, init) => {
      header = (init?.headers as Record<string, string>)['x-ipd-deadline-ms'];
      return new Response(JSON.stringify({ code: 'RATE_LIMITED', message: 'synthetic' }), { status: 429 });
    },
  });
  await local.getQuote({ companyId: 'SYNTH', securityIdentity: buildD114SecurityIdentity('INE000SYNTH1', 'EQ')!, exchangeSegment: 'NSE_EQ' });
  assert.ok(header && /^\d+$/.test(header));
  assert.ok(Number(header) >= before + 10_000 && Number(header) <= Date.now() + 10_000);
});
