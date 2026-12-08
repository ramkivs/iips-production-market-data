/**
 * Dhan `W-12` — offline quote-qualification preparation (recovered 2026-12-08).
 *
 * PROVENANCE: recovered from branch `arena/9015787b-iips-production-market-data` (closed PR #167, never
 * merged). The fixture is recovered byte-identical (blob 4305d252…); this test is the **reconciled** form of
 * the original (blob c6d188fd…, sha256 c38a5a06…). Two original assertions are deliberately not carried over
 * because they no longer describe `main`:
 *
 *   1. the quote path no longer enforces "at most one provider fetch" — `withBoundedRetry` is used with a
 *      code-constant `maxAttempts = 3`, and `DhanMarketDataServiceOptions` no longer exposes `retry`;
 *   2. the historical `UNAVAILABLE` verdict is a *function of the 900-second D01 threshold*, which this test
 *      now exercises on both sides (default and W-25 override) rather than asserting as a fixed property.
 *
 * Offline-only: no Dhan request is made, and no raw vendor response is represented.
 */
import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import { buildD114SecurityIdentity } from '../src/contracts/types.js';
import { validateMarketQuotePayload, type MarketQuotePayload } from '../src/contracts/d01_quotes.js';
import { getGovernedBroadSecurityMaster } from '../src/identity/governed_fixture_master.js';
import { evaluateFreshness, DEFAULT_FRESHNESS_CONFIG } from '../src/quality/freshness_evaluator.js';
import { DhanApiClient } from '../src/providers/dhan/dhan_api_client.js';
import { DhanServerHttpsTransport } from '../src/providers/dhan/dhan_server_egress.js';
import { loadGovernedP7InstrumentRegistry } from '../src/providers/dhan/dhan_local_daemon.js';
import { DhanMarketDataService } from '../src/providers/dhan/dhan_market_data_service.js';
import { createMarketDataHttpServer } from '../src/providers/dhan/dhan_market_data_http.js';
import { withBoundedRetry } from '../src/providers/dhan/dhan_operational_controls.js';
import { dhanFailure, dhanOk } from '../src/providers/dhan/dhan_failures.js';

const identity = buildD114SecurityIdentity('INE002A01018', 'EQ')!;
const request = { companyId: 'EQ_RELIANCE_IN', securityIdentity: identity, exchangeSegment: 'NSE_EQ' as const };
const quote = { last_price: 1339.7, ohlc: { open: 1336.6, high: 1350.7, low: 1324, close: 1339.7 }, volume: 13756247, net_change: 10, last_trade_time: '13/11/2026 15:59:51' };
const syntheticBody = JSON.stringify({ status: 'success', data: { NSE_EQ: { '2885': quote } } });
const FIXTURE = 'tests/fixtures/dhan_w12_owner_reported_canonical_subset.json';
const RECOVERY_DOC = 'docs/integration/DHAN-W12-QUOTE-QUALIFICATION-PREPARATION.md';

describe('Dhan W-12 offline preparation (recovered)', () => {
  it('preserves the owner-reported canonical subset without inventing missing fields', () => {
    const f = JSON.parse(readFileSync(resolve(FIXTURE), 'utf8'));
    assert.match(f.notice, /not a captured vendor DTO/);
    assert.deepEqual(f.identity, { companyId: 'EQ_RELIANCE_IN', securityId: 'ISIN:INE002A01018:EQ', exchangeSegment: 'NSE_EQ', dhanSecurityId: '2885' });
    const p = f.observedCanonicalFields;
    assert.deepEqual(p, { ltp: 1339.7, open: 1336.6, high: 1350.7, low: 1324, close: 1339.7, previousClose: 1339.7, volume: 13756247, vwap: 1338.09 });
    assert.ok(p.ltp > 0 && p.open > 0 && p.high > 0 && p.low > 0 && p.high >= p.low);
    assert.ok(p.ltp >= p.low && p.ltp <= p.high && p.open >= p.low && p.open <= p.high);
    assert.ok(Number.isInteger(p.volume) && p.volume >= 0 && p.vwap > 0);
    // The supplied subset omits mandatory symbol and other fields: do not manufacture them or claim the
    // full canonical envelope was validated.
    const incomplete = validateMarketQuotePayload({ ...p, companyId: f.identity.companyId, exchange: 'NSE', currency: 'INR' } as MarketQuotePayload);
    assert.equal(incomplete.isValid, false);
    assert.ok(incomplete.errors.some((e) => e.field === 'symbol'));
    assert.equal(f.asOf, '2026-11-13T10:29:51.000Z');
    assert.equal(f.receivedAt, '2026-11-15T13:35:10.151Z');
  });

  it('reproduces the historical UNAVAILABLE verdict under the 900-second D01 default, and not under an override', () => {
    const f = JSON.parse(readFileSync(resolve(FIXTURE), 'utf8'));

    // Default (compiled) threshold: D01_QUOTES = 900 s. Age 183,919.151 s > 2 × 900 s ⇒ UNAVAILABLE.
    assert.equal(DEFAULT_FRESHNESS_CONFIG.D01_QUOTES, 900);
    const byDefault = evaluateFreshness(f.asOf, 'D01_QUOTES', f.receivedAt);
    assert.equal(byDefault.ageSeconds, 183919.151);
    assert.equal(byDefault.nominalThresholdSeconds, 900);
    assert.equal(byDefault.quality, 'UNAVAILABLE');
    assert.equal(byDefault.suppressExecution, true);
    assert.equal(f.outcome.freshness, 'UNAVAILABLE');
    assert.equal(f.outcome.qualityState, 'UNAVAILABLE');

    // W-25 override: the same age is GOOD under a 7-day D01 threshold. The verdict is configuration-
    // dependent, so the historical value must never be restated as an immutable property of the snapshot.
    const raised = evaluateFreshness(f.asOf, 'D01_QUOTES', f.receivedAt, undefined, {
      ...DEFAULT_FRESHNESS_CONFIG,
      D01_QUOTES: 7 * 24 * 60 * 60,
    });
    assert.equal(raised.ageSeconds, 183919.151);
    assert.equal(raised.nominalThresholdSeconds, 604800);
    assert.equal(raised.quality, 'GOOD');
  });

  it('records the recovery provenance and keeps qualification explicitly open', () => {
    const doc = readFileSync(resolve(RECOVERY_DOC), 'utf8');
    assert.match(doc, /RECOVERED AND RECONCILED/);
    assert.match(doc, /PR \*\*#167\*\*.*closed without merging/s);
    assert.match(doc, /da55cd67f46f9c74696e92c5769b8a2afc9e5ea6cde23088dcf3539eed2821d7/);
    assert.match(doc, /SUPERSEDED/);
    assert.match(doc, /W-12` live payload qualification and M2 remain OPEN|W-12 and M2 are not declared complete/);
  });
});

describe('Dhan W-12 — retry behaviour on main is bounded, not single-attempt', () => {
  const noSleep = { sleep: async () => {}, rng: () => 0, baseDelayMs: 1 };

  it('retries a transient failure up to the default bound of three total attempts', async () => {
    let calls = 0;
    const result = await withBoundedRetry(async () => {
      calls += 1;
      return dhanFailure('TIMEOUT', 'synthetic transient');
    }, noSleep);
    assert.equal(result.ok, false);
    assert.equal(calls, 3, 'default maxAttempts is three total attempts');
  });

  it('does not retry a permanent failure', async () => {
    let calls = 0;
    const result = await withBoundedRetry(async () => {
      calls += 1;
      return dhanFailure('AUTHENTICATION_FAILURE', 'synthetic permanent', { httpStatus: 401 });
    }, noSleep);
    assert.equal(result.ok, false);
    assert.equal(calls, 1);
  });

  it('honours an explicit attempt bound and stops retrying once it succeeds', async () => {
    let calls = 0;
    const bounded = await withBoundedRetry(async () => {
      calls += 1;
      return dhanFailure('HTTP_ERROR', 'synthetic 503', { httpStatus: 503 });
    }, { ...noSleep, maxAttempts: 2 });
    assert.equal(bounded.ok, false);
    assert.equal(calls, 2);

    let flaky = 0;
    const recovered = await withBoundedRetry(async () => {
      flaky += 1;
      return flaky === 1 ? dhanFailure('TRANSPORT_FAILURE', 'synthetic') : dhanOk('ok');
    }, noSleep);
    assert.equal(recovered.ok, true);
    assert.equal(flaky, 2);
  });
});

describe('Dhan W-12 — authenticated HTTP boundary (offline mocks)', () => {
  it('makes one vendor egress on success and none on an unauthorized local request', async () => {
    let fetches = 0;
    let credentials = 0;
    const fakeFetch: typeof fetch = async (_url, init) => {
      fetches += 1;
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.method, 'POST');
      assert.equal(init?.body, '{"NSE_EQ":[2885]}');
      return new Response(syntheticBody, { status: 200 });
    };
    const client = new DhanApiClient({
      config: { baseUrl: 'https://synthetic.invalid/v2', timeoutMs: 1000, readiness: 'PRE_ACCESS_CREDENTIALS_UNAVAILABLE' } as never,
      credentialResolver: { resolve: async () => { credentials += 1; return { accessToken: 'synthetic-token', clientId: 'synthetic-client' }; } },
      transport: new DhanServerHttpsTransport({ allowedBaseUrl: 'https://synthetic.invalid/v2', env: {}, fetchImpl: fakeFetch }),
    });
    const service = new DhanMarketDataService({
      client,
      instrumentRegistry: loadGovernedP7InstrumentRegistry(resolve('evidence/dhan-p7/qualification-manifest.json')),
      securityMaster: getGovernedBroadSecurityMaster(),
      // The mocked quote's trade time is 15:59:51 IST on 2026-11-13 (10:29:51Z). The clock is set just
      // after it so this test exercises the HTTP boundary rather than the (separately tested) staleness
      // suppression that the fixture's 2026-11-15 receivedAt correctly triggers.
      now: () => new Date('2026-11-13T10:35:00.000Z'),
    });
    service.start();
    const server = createMarketDataHttpServer({ service, token: 'synthetic-transport', env: {}, requestTimeoutMs: 1500 });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/quotes`;
      const payload = JSON.stringify({ companyId: request.companyId, securityId: identity.securityId, exchangeSegment: request.exchangeSegment });

      const unauth = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: payload });
      assert.equal(unauth.status, 401);
      assert.equal(fetches, 0, 'an unauthorized local request never reaches the vendor');

      const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer synthetic-transport' }, body: payload });
      const body = (await response.json()) as { ok?: boolean };
      assert.equal(response.status, 200);
      assert.equal(body.ok, true);
      assert.equal(credentials, 1);
      assert.equal(fetches, 1, 'a successful quote is one vendor egress');
    } finally {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
      service.stop();
    }
  });
});
