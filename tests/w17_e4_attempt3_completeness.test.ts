/**
 * W-17 E4 — C9/C10 through the adapter, using the ACTUAL Attempt 3 wire response.
 *
 * The body below is the exact normalized payload of the governed 1D observation
 * (capture `raw-exchange-bfb4b69c-…-e2`, correlationId
 * `bfb4b69c-098d-4da5-9878-525a01a4edc8`, bodyBytes 166, observed 2026-12-03T09:18:51.053Z).
 * It is reproduced here as a fixture because the raw capture lives on the Windows host and
 * is deliberately not committed. Values are verbatim, including the exponential volume
 * notation the verifier had to parse.
 *
 * What these tests establish: the adapter now emits a completeness assessment and a
 * publication verdict derived from that real payload and the governed calendar — and it
 * does so WITHOUT changing the older `dailyFreshness` output, which still reports
 * UNAVAILABLE for the arithmetic reason documented in C9.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  normalizeDhanHistoricalToCandles,
} from '../src/providers/dhan/dhan_historical_adapter.js';
import type { DhanHistoricalResponseDto } from '../src/providers/dhan/dhan_historical_dto.js';
import type { DhanInstrumentMapping } from '../src/providers/dhan/dhan_instrument_map.js';
import { parseTradingCalendar } from '../src/quality/trading_calendar.js';

const calendar = parseTradingCalendar(
  JSON.parse(readFileSync('calendars/ipd-equity-2026.v2026-12-03.6.json', 'utf8'))
);

/** Attempt 3 identity: INFY, NSE_EQ, Dhan security id 1594, ISIN INE009A01021. */
const INFY: DhanInstrumentMapping = {
  companyId: 'INFY',
  isin: 'INE009A01021',
  securityId: 'ISIN:INE009A01021:EQ',
  exchange: 'NSE',
  symbol: 'INFY',
  exchangeSegment: 'NSE_EQ',
  dhanSecurityId: '1594',
  // Resolved from the Dhan instrument master (source/api-scrip-master.csv: NSE+EQ+INFY -> 1594).
  mappingProvenance: 'DHAN_INSTRUMENT_MASTER',
  instrumentType: 'EQUITY',
  active: true,
};

/**
 * Attempt 3 response, verbatim. Two daily candles: 26-Nov-2026 and 27-Nov-2026.
 * Epoch 1.7956314E9 = 2026-11-25T18:30:00Z = 26-Nov 00:00 IST.
 * Epoch 1.7957178E9 = 2026-11-26T18:30:00Z = 27-Nov 00:00 IST.
 */
const ATTEMPT3_DTO: DhanHistoricalResponseDto = {
  open: [1151.0, 1179.0],
  high: [1185.0, 1179.0],
  low: [1148.3, 1151.3],
  close: [1183.0, 1151.3],
  volume: [16676971, 10015114],
  timestamp: [1795631400, 1795717800],
};

/** The governed observation instant. */
const OBSERVED_AT = '2026-12-03T09:18:51.053Z';

function run(overrides: Partial<Parameters<typeof normalizeDhanHistoricalToCandles>[0]> = {}) {
  const r = normalizeDhanHistoricalToCandles({
    tradingCalendar: calendar,
    evaluationTime: OBSERVED_AT,
    dto: ATTEMPT3_DTO,
    mapping: INFY,
    interval: '1D',
    fromDate: '2026-11-26',
    toDate: '2026-11-27',
    retrievalTimestamp: OBSERVED_AT,
    ...overrides,
  });
  assert.ok(r.ok, JSON.stringify(r));
  return r.value;
}

describe('W-17 E4 C10 — completeness of the REAL Attempt 3 window', () => {
  it('reaches COMPLETE_FOR_REQUESTED_WINDOW over 26/27-Nov-2026', () => {
    const v = run();
    assert.ok(v.dailyCompleteness);
    assert.equal(v.dailyCompleteness.complete, true);
    assert.equal(v.dailyCompleteness.basis, 'COMPLETE_FOR_REQUESTED_WINDOW');
    assert.equal(v.dailyCompleteness.expectedSessionCount, 2);
    assert.equal(v.dailyCompleteness.returnedCandleCount, 2);
    assert.deepEqual(v.dailyCompleteness.missingDates, []);
    assert.deepEqual(v.dailyCompleteness.unexpectedDates, []);
    assert.deepEqual(v.dailyCompleteness.duplicateDates, []);
    assert.equal(v.dailyCompleteness.calendarVersion, '2026-12-03.6');
  });

  it('still refuses to upgrade the platform coverage claim', () => {
    // Completeness for this window is NOT a platform-wide coverage claim.
    const v = run();
    assert.equal(v.coverageClaim, 'ACCESS_PENDING_UNVERIFIED');
    assert.equal(v.provenance?.coverageClaim, 'ACCESS_PENDING_UNVERIFIED');
  });

  it('keeps the arithmetic UNAVAILABLE freshness untouched — C9 explains it, it does not fix it', () => {
    const v = run();
    assert.ok(v.dailyFreshness);
    assert.equal(v.dailyFreshness.length, 2);
    for (const f of v.dailyFreshness) {
      assert.equal(f.quality, 'UNAVAILABLE');
      assert.equal(f.suppressExecution, true);
      assert.equal(f.basis, 'COMPLETED_TRADING_DAYS');
      // Exactly completedTradingDays * 86400: the tautology C9 documents.
      assert.equal(f.ageSeconds, (f.completedTradingDays ?? 0) * 86_400);
    }
  });

  it('answers the question that matters instead: was each bar due, and did it arrive', () => {
    const v = run();
    assert.ok(v.dailyPublication);
    assert.equal(v.dailyPublication.length, 2);
    for (const p of v.dailyPublication) {
      assert.equal(p.state, 'PUBLISHED', 'the session closed long before the observation');
      assert.ok((p.secondsSinceSessionClose ?? 0) > 0);
      assert.equal(p.vendorPublicationInstantDeclared, false);
    }
  });

  it('reports which session was the latest COMPLETED one, independent of the request', () => {
    const v = run();
    assert.ok(v.latestCompletedSession);
    // At 14:48 IST on 3-Dec the 3-Dec session has not closed (16:00 IST), so the latest
    // completed session is 2-Dec — which this two-day request does NOT contain.
    assert.equal(v.latestCompletedSession.latestCompletedSessionDate, '2026-12-02');
    assert.equal(v.latestCompletedSession.barPresent, false);
    assert.equal(v.latestCompletedSession.outcome, 'LATEST_BAR_OVERDUE');
  });

  it('does NOT report the old window as stale data, only the new session as overdue', () => {
    const v = run();
    // The distinction that makes C9 answerable: old bars are correct, not stale.
    assert.equal(v.dailyPublication!.every(p => p.state === 'PUBLISHED'), true);
    assert.equal(v.latestCompletedSession!.outcome, 'LATEST_BAR_OVERDUE');
  });

  it('flags a missing middle session when the vendor drops a bar', () => {
    const v = run({
      dto: {
        open: [1151.0], high: [1185.0], low: [1148.3], close: [1183.0],
        volume: [16676971], timestamp: [1795631400],
      },
    });
    assert.equal(v.dailyCompleteness!.complete, false);
    assert.equal(v.dailyCompleteness!.basis, 'INCOMPLETE_MISSING_SESSIONS');
    assert.deepEqual(v.dailyCompleteness!.missingDates, ['2026-11-27']);
    assert.equal(v.returnedCandleCount, 1);
  });

  it('emits no completeness assertion when no calendar is configured', () => {
    const r = normalizeDhanHistoricalToCandles({
      dto: ATTEMPT3_DTO, mapping: INFY, interval: '1D',
      fromDate: '2026-11-26', toDate: '2026-11-27',
    });
    assert.ok(r.ok);
    assert.equal(r.value.dailyCompleteness, undefined);
    assert.equal(r.value.latestCompletedSession, undefined);
    assert.equal(r.value.dailyPublication, undefined);
    assert.equal(r.value.dailyFreshness, undefined);
  });

  it('emits no completeness assertion for a non-daily interval', () => {
    const r = normalizeDhanHistoricalToCandles({
      tradingCalendar: calendar,
      dto: { open: [100], high: [101], low: [99], close: [100.5], volume: [10], timestamp: [1795631400] },
      mapping: INFY, interval: '5m',
      fromDate: '2026-11-26', toDate: '2026-11-27',
    });
    assert.ok(r.ok);
    assert.equal(r.value.dailyCompleteness, undefined, 'session semantics are not defined for 5m');
  });
});
