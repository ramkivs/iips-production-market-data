/**
 * W-17 E4 — C9/C10 daily-bar freshness and completeness (governed calendar)
 *
 * Anchored to the REAL governed calendar (2026-12-03.6) and the REAL Attempt 3 identity.
 * No synthetic calendar is used for the session-boundary cases: the whole point of C9 is
 * that the exchange's own close times decide when a bar is due.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  DEFAULT_DAILY_PUBLICATION_TOLERANCE_SECONDS,
  assessDailyBarPublication,
  assessDailySeries,
  verifyLatestCompletedSession,
} from '../src/quality/daily_bar_freshness.js';
import { parseTradingCalendar } from '../src/quality/trading_calendar.js';
import type { OHLCVCandle } from '../src/contracts/d02_ohlcv.js';

const CALENDAR_PATH = 'calendars/ipd-equity-2026.v2026-12-03.6.json';
const calendar = parseTradingCalendar(JSON.parse(readFileSync(CALENDAR_PATH, 'utf8')));

let seq = 0;
/** A valid canonical daily candle for an IST trading date. */
function bar(date: string, close = 100): OHLCVCandle {
  return {
    companyId: 'INFY',
    symbol: 'INFY',
    interval: '1d',
    candleStart: `${date}T00:00:00.000Z`,
    candleEnd: `${date}T23:59:59.999Z`,
    open: close, high: close, low: close, close, volume: 1000 + seq++,
    isAdjusted: false,
  };
}

describe('W-17 E4 C10 — daily series completeness is measured against the calendar', () => {
  it('reports a complete series over the corroborated 26/27-Nov window', () => {
    const a = assessDailySeries({
      candles: [bar('2026-11-26'), bar('2026-11-27')],
      fromDate: '2026-11-26', toDate: '2026-11-27', calendar, exchange: 'NSE',
    });
    assert.equal(a.complete, true);
    assert.equal(a.basis, 'COMPLETE_FOR_REQUESTED_WINDOW');
    assert.equal(a.expectedSessionCount, 2);
    assert.equal(a.returnedCandleCount, 2);
    assert.deepEqual(a.missingDates, []);
    assert.deepEqual(a.unexpectedDates, []);
    assert.equal(a.calendarVersion, '2026-12-03.6');
  });

  it('does not count a weekend as a missing session', () => {
    // 28/29-Nov-2026 is a weekend: the calendar says CLOSED, so nothing is missing.
    const a = assessDailySeries({
      candles: [bar('2026-11-26'), bar('2026-11-27')],
      fromDate: '2026-11-26', toDate: '2026-11-29', calendar, exchange: 'NSE',
    });
    assert.equal(a.complete, true, 'a window may legitimately end on a weekend');
    assert.equal(a.expectedSessionCount, 2);
    const weekend = a.findings.filter(f => f.absenceExplained === 'WEEKEND_OR_HOLIDAY');
    assert.deepEqual(weekend.map(f => f.date), ['2026-11-28', '2026-11-29']);
  });

  it('detects a missing trading session and names the date', () => {
    const a = assessDailySeries({
      candles: [bar('2026-11-26')],
      fromDate: '2026-11-26', toDate: '2026-11-27', calendar, exchange: 'NSE',
    });
    assert.equal(a.complete, false);
    assert.equal(a.basis, 'INCOMPLETE_MISSING_SESSIONS');
    assert.deepEqual(a.missingDates, ['2026-11-27']);
  });

  it('detects a bar on a day the exchange was shut, rather than ignoring it', () => {
    const a = assessDailySeries({
      candles: [bar('2026-11-26'), bar('2026-11-27'), bar('2026-11-28')],
      fromDate: '2026-11-26', toDate: '2026-11-28', calendar, exchange: 'NSE',
    });
    assert.equal(a.complete, false);
    assert.equal(a.basis, 'INCOMPLETE_UNEXPECTED_BARS');
    assert.deepEqual(a.unexpectedDates, ['2026-11-28']);
    assert.equal(a.findings.find(f => f.date === '2026-11-28')?.anomaly, 'BAR_ON_NON_TRADING_DAY');
  });

  it('detects duplicate bars for one session', () => {
    const a = assessDailySeries({
      candles: [bar('2026-11-26'), bar('2026-11-26'), bar('2026-11-27')],
      fromDate: '2026-11-26', toDate: '2026-11-27', calendar, exchange: 'NSE',
    });
    assert.equal(a.complete, false);
    assert.equal(a.basis, 'INCOMPLETE_DUPLICATE_BARS');
    assert.deepEqual(a.duplicateDates, ['2026-11-26']);
  });

  it('detects a bar outside the requested range as an anomaly, not as extra coverage', () => {
    const a = assessDailySeries({
      candles: [bar('2026-11-25'), bar('2026-11-26'), bar('2026-11-27')],
      fromDate: '2026-11-26', toDate: '2026-11-27', calendar, exchange: 'NSE',
    });
    assert.equal(a.complete, false);
    assert.deepEqual(a.unexpectedDates, ['2026-11-25']);
    assert.equal(a.findings.find(f => f.date === '2026-11-25')?.anomaly, 'BAR_OUTSIDE_REQUESTED_RANGE');
  });

  it('refuses to call a window complete when the calendar does not cover it', () => {
    // 2027 is outside the governed calendar's coverage.
    const a = assessDailySeries({
      candles: [bar('2027-01-04')],
      fromDate: '2027-01-04', toDate: '2027-01-05', calendar, exchange: 'NSE',
    });
    assert.equal(a.calendarCoversWindow, false);
    assert.equal(a.complete, false, 'unknown coverage must never be reported as complete');
    assert.equal(a.basis, 'NOT_ASSESSABLE_CALENDAR_COVERAGE');
    assert.deepEqual(a.unresolvedDates, ['2027-01-04', '2027-01-05']);
  });

  it('never infers a missing bar from an unresolved date', () => {
    const a = assessDailySeries({
      candles: [bar('2026-11-26')],
      fromDate: '2026-11-26', toDate: '2027-01-05', calendar, exchange: 'NSE',
    });
    assert.equal(a.complete, false);
    assert.equal(a.missingDates.includes('2027-01-05'), false, 'unresolved is not missing');
    assert.ok(a.unresolvedDates.includes('2027-01-05'));
  });

  it('assesses NSE and BSE independently', () => {
    // BSE coverage in .6 ends 2026-11-19, so a late-November BSE window is NOT assessable
    // even though the same window is fully covered for NSE.
    const nse = assessDailySeries({
      candles: [bar('2026-11-26')], fromDate: '2026-11-26', toDate: '2026-11-26',
      calendar, exchange: 'NSE',
    });
    const bse = assessDailySeries({
      candles: [bar('2026-11-26')], fromDate: '2026-11-26', toDate: '2026-11-26',
      calendar, exchange: 'BSE',
    });
    assert.equal(nse.complete, true);
    assert.equal(bse.complete, false);
    assert.equal(bse.basis, 'NOT_ASSESSABLE_CALENDAR_COVERAGE');
  });

  it('reports an empty series as fully missing rather than as an empty success', () => {
    const a = assessDailySeries({
      candles: [], fromDate: '2026-11-26', toDate: '2026-11-27', calendar, exchange: 'NSE',
    });
    assert.equal(a.complete, false);
    assert.equal(a.returnedCandleCount, 0);
    assert.deepEqual(a.missingDates, ['2026-11-26', '2026-11-27']);
  });
});

describe('W-17 E4 C9 — a completed daily bar is due at its session close, not 24h after its start', () => {
  const tolerance = DEFAULT_DAILY_PUBLICATION_TOLERANCE_SECONDS;

  it('declares its publication tolerance rather than presenting it as a vendor fact', () => {
    const v = assessDailyBarPublication({
      date: '2026-11-26', barPresent: true, evaluationTime: '2026-12-03T09:18:51.000Z',
      calendar, exchange: 'NSE',
    });
    assert.equal(v.publicationToleranceSeconds, tolerance);
    assert.equal(v.derivation, 'EXCHANGE_SESSION_CLOSE_PLUS_DECLARED_TOLERANCE');
    assert.equal(v.vendorPublicationInstantDeclared, false, 'Dhan declares no publication instant');
  });

  it('treats a bar present minutes after the close as PUBLISHED, not as 24h stale', () => {
    // 26-Nov closes 16:00 IST = 10:30Z. 30 minutes later the bar is already due.
    const v = assessDailyBarPublication({
      date: '2026-11-26', barPresent: true, evaluationTime: '2026-11-26T11:00:00.000Z',
      calendar, exchange: 'NSE',
    });
    assert.equal(v.state, 'PUBLISHED');
    assert.equal(v.secondsSinceSessionClose, 1800);
  });

  it('allows a publication window when the bar is briefly absent after the close', () => {
    const v = assessDailyBarPublication({
      date: '2026-11-26', barPresent: false, evaluationTime: '2026-11-26T12:00:00.000Z',
      calendar, exchange: 'NSE',
    });
    assert.equal(v.state, 'PENDING_PUBLICATION_WINDOW');
  });

  it('calls a bar OVERDUE once the declared tolerance has passed', () => {
    const v = assessDailyBarPublication({
      date: '2026-11-26', barPresent: false, evaluationTime: '2026-11-26T17:00:00.000Z',
      calendar, exchange: 'NSE',
    });
    assert.equal(v.state, 'OVERDUE_ABSENT');
    assert.ok((v.secondsSinceSessionClose ?? 0) > tolerance);
  });

  it('never calls a session closed before its close instant', () => {
    const v = assessDailyBarPublication({
      date: '2026-11-26', barPresent: false, evaluationTime: '2026-11-26T09:00:00.000Z',
      calendar, exchange: 'NSE',
    });
    assert.equal(v.state, 'SESSION_NOT_CLOSED');
    assert.equal(v.secondsSinceSessionClose, null, 'a negative age is never reported');
  });

  it('explains a weekend as a non-session rather than a missing bar', () => {
    const v = assessDailyBarPublication({
      date: '2026-11-28', barPresent: false, evaluationTime: '2026-12-03T09:00:00.000Z',
      calendar, exchange: 'NSE',
    });
    assert.equal(v.state, 'PUBLISHED');
    assert.equal(v.secondsSinceSessionClose, null);
  });

  it('reports UNRESOLVED when the calendar has no row for the date', () => {
    const v = assessDailyBarPublication({
      date: '2027-01-04', barPresent: false, evaluationTime: '2027-01-05T09:00:00.000Z',
      calendar, exchange: 'NSE',
    });
    assert.equal(v.state, 'UNRESOLVED');
  });
});

describe('W-17 E4 C9 — verifying the latest COMPLETED session from the calendar', () => {
  it('finds the latest completed session from the calendar, not from the newest bar', () => {
    // Evaluation on 3-Dec-2026 (a session that has not closed at 09:18Z? it has: 16:00 IST
    // = 10:30Z, so at 09:18Z the 3-Dec session is still open).
    const c = verifyLatestCompletedSession({
      candles: [bar('2026-11-26'), bar('2026-11-27')],
      evaluationTime: '2026-12-03T09:18:51.000Z', calendar, exchange: 'NSE',
    });
    assert.equal(c.latestCompletedSessionDate, '2026-12-02', 'the 3-Dec session had not closed yet');
    assert.equal(c.barPresent, false);
    assert.equal(c.outcome, 'LATEST_BAR_OVERDUE');
    assert.equal(c.asOfDate, '2026-12-03');
  });

  it('reports LATEST_BAR_PRESENT when the newest completed session is held', () => {
    const c = verifyLatestCompletedSession({
      candles: [bar('2026-12-01'), bar('2026-12-02')],
      evaluationTime: '2026-12-03T09:18:51.000Z', calendar, exchange: 'NSE',
    });
    assert.equal(c.latestCompletedSessionDate, '2026-12-02');
    assert.equal(c.outcome, 'LATEST_BAR_PRESENT');
  });

  it('rolls back over a weekend to the last real session', () => {
    // 29-Nov-2026 is a Sunday; the last session on/before 30-Nov 09:00Z is 27-Nov only if
    // 30-Nov is also not yet closed. 30-Nov is a Monday OPEN session closing 10:30Z.
    const c = verifyLatestCompletedSession({
      candles: [bar('2026-11-27')],
      evaluationTime: '2026-11-30T05:00:00.000Z', calendar, exchange: 'NSE',
    });
    assert.equal(c.latestCompletedSessionDate, '2026-11-27');
  });

  it('grants a pending window rather than crying overdue right after the close', () => {
    const c = verifyLatestCompletedSession({
      candles: [],
      evaluationTime: '2026-11-26T11:00:00.000Z', calendar, exchange: 'NSE',
    });
    assert.equal(c.latestCompletedSessionDate, '2026-11-26');
    assert.equal(c.outcome, 'LATEST_BAR_PENDING');
  });

  it('rolls back to the previous session when the current one is still open', () => {
    // 08:30 IST on 26-Nov: the 26-Nov session has not closed, so the latest COMPLETED
    // session is 25-Nov. It must not be reported as "unresolved" - a real prior session
    // exists and the calendar knows it.
    const c = verifyLatestCompletedSession({
      candles: [bar('2026-11-25')],
      evaluationTime: '2026-11-26T03:00:00.000Z', calendar, exchange: 'NSE',
    });
    assert.equal(c.latestCompletedSessionDate, '2026-11-25');
    assert.equal(c.outcome, 'LATEST_BAR_PRESENT');
  });

  it('returns UNRESOLVED rather than guessing when no session has ever completed', () => {
    // At the very start of calendar coverage no session has closed yet and there is no
    // earlier covered date, so the outcome is unknown - never latched to the newest bar.
    const c = verifyLatestCompletedSession({
      candles: [], evaluationTime: '2026-11-01T00:00:00.000Z', calendar, exchange: 'NSE',
    });
    assert.equal(c.outcome, 'LATEST_SESSION_UNRESOLVED');
    assert.equal(c.latestCompletedSessionDate, null);
  });

  it('does not let a returned bar define which session was expected', () => {
    // A vendor returning only an OLD bar must not make the check pass.
    const c = verifyLatestCompletedSession({
      candles: [bar('2026-11-01')],
      evaluationTime: '2026-12-03T09:18:51.000Z', calendar, exchange: 'NSE',
    });
    assert.equal(c.latestCompletedSessionDate, '2026-12-02', 'derived from the calendar');
    assert.equal(c.outcome, 'LATEST_BAR_OVERDUE');
  });
});
