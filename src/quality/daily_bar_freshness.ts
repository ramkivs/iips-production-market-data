/**
 * Institutional Investment Platform System (IIPS)
 * D02 daily-bar freshness: completed-bar semantics (W-17 E4 / C9, C10)
 *
 * Governed under: AD-12, D-4.3, D-4.4
 *
 * WHY THIS MODULE EXISTS
 * ----------------------
 * `evaluateFreshness` applies ONE arithmetic to every D02 observation:
 *
 *     ageSeconds = completedTradingDays * 86_400
 *     GOOD <= 24h ; STALE <= 48h ; UNAVAILABLE above that
 *
 * That is correct for "how old is the newest data I hold", and it is why a historical
 * window always reports UNAVAILABLE: the last bar of a request that ENDED three trading
 * days ago is, by construction, three completed trading days old. `UNAVAILABLE` there is
 * a tautology, not a finding. It answers a question nobody asked ("is this old candle
 * recent?") and never answers the question that matters for a completed daily bar
 * ("should this bar exist yet, and do I have every bar that should exist?").
 *
 * For long-term equity analysis the operative questions are:
 *   C9  Is the bar for each completed trading day PRESENT, and is it present in time
 *       relative to when the exchange actually published it? A bar's correctness does
 *       not decay with age — a 2019 close is not "staler" than a 2024 close.
 *   C10 Is the series COMPLETE (no missing session, no duplicate, no unexpected date)
 *       and is each bar's provenance established?
 *
 * This module answers those two questions from evidence IPD already holds: the
 * validated candles and the governed trading calendar. It reads no clock of its own
 * (the evaluation instant is injected) and it performs no provider call.
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 * --------------------------------
 * - It never upgrades `coverageClaim`. A complete series over a bounded window whose
 *   calendar is fully covered is reported as complete FOR THAT WINDOW; the platform-wide
 *   claim stays whatever the adapter declared.
 * - It never invents a publication instant. Dhan's historical payload declares no
 *   provider response timestamp, so publication timing is derived from the EXCHANGE
 *   session close plus a bounded, operator-configured publication delay — and the
 *   derivation is reported alongside the verdict so it cannot be mistaken for a declared
 *   fact.
 */

import type { OHLCVCandle } from '../contracts/d02_ohlcv.js';
import { istDate, type TradingCalendar } from '../quality/trading_calendar.js';

/**
 * How long after a session close the vendor is allowed to keep the day's bar absent
 * before its absence is a defect rather than a publication delay.
 *
 * NSE publishes the end-of-day bhavcopy in the evening; Dhan mirrors it after that.
 * Six trading-hours-equivalent (six wall-clock hours from the 15:30/16:00 close) covers
 * a normal evening publication cycle with margin. It is CONFIGURABLE because it is an
 * operational assumption, not a measured constant — no live observation has yet timed
 * the vendor's EOD publication, so this number is a DECLARED tolerance and is reported
 * as such in every verdict.
 */
export const DEFAULT_DAILY_PUBLICATION_TOLERANCE_SECONDS = 6 * 60 * 60;

export type DailyBarPresence =
  /** The calendar says the exchange traded, and a validated bar exists for the date. */
  | 'PRESENT'
  /** The calendar says the exchange traded, but no bar was returned. */
  | 'ABSENT'
  /** A bar exists for a date the calendar says the exchange was closed. */
  | 'UNEXPECTED'
  /** The calendar cannot resolve the date, so presence is unknown rather than guessed. */
  | 'UNRESOLVED';

export type DailySessionFinding = {
  readonly date: string;
  readonly presence: DailyBarPresence;
  /** Whether the calendar covered this date at all. */
  readonly calendarCovered: boolean;
  /** The calendar's status for the date, when covered. */
  readonly calendarStatus: 'OPEN' | 'CLOSED' | 'UNKNOWN' | null;
  /** Set when presence is ABSENT and the date is explained by the calendar. */
  readonly absenceExplained?: 'WEEKEND_OR_HOLIDAY';
  /** Set when a bar exists but is not explained by the calendar. */
  readonly anomaly?: 'BAR_ON_NON_TRADING_DAY' | 'BAR_OUTSIDE_REQUESTED_RANGE';
};

export interface DailySeriesAssessment {
  readonly requestedFromDate: string;
  readonly requestedToDate: string;
  /** Calendar version the assessment was conducted against. */
  readonly calendarVersion: string | null;
  readonly exchange: 'NSE' | 'BSE';
  /**
   * Whether every requested calendar date was resolvable. `false` means completeness is
   * NOT assessable and must not be reported as complete.
   */
  readonly calendarCoversWindow: boolean;
  /** Completed NSE/BSE sessions inside the requested window per the calendar. */
  readonly expectedSessionCount: number;
  readonly returnedCandleCount: number;
  readonly missingDates: readonly string[];
  readonly duplicateDates: readonly string[];
  readonly unexpectedDates: readonly string[];
  readonly unresolvedDates: readonly string[];
  /** Bars whose timestamp is not a valid IST session start (e.g. not a date boundary). */
  readonly malformedTimestamps: readonly string[];
  /**
   * True ONLY when the calendar covers the whole window, every expected session has
   * exactly one bar, and no bar falls on an unexpected date. Never inferred from counts.
   */
  readonly complete: boolean;
  readonly findings: readonly DailySessionFinding[];
  /**
   * A bounded statement a consumer may rely on. Never a platform-wide coverage claim.
   */
  readonly basis:
    | 'COMPLETE_FOR_REQUESTED_WINDOW'
    | 'INCOMPLETE_MISSING_SESSIONS'
    | 'INCOMPLETE_UNEXPECTED_BARS'
    | 'INCOMPLETE_DUPLICATE_BARS'
    | 'NOT_ASSESSABLE_CALENDAR_COVERAGE'
    | 'NOT_ASSESSABLE_TIMESTAMPS';
}

/** Enumerates every calendar date in an inclusive range, by UTC calendar arithmetic. */
function eachDate(fromDate: string, toDate: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${toDate}T00:00:00.000Z`);
  for (let ms = Date.parse(`${fromDate}T00:00:00.000Z`); ms <= end; ms += 86_400_000) {
    out.push(new Date(ms).toISOString().slice(0, 10));
  }
  return out;
}

/**
 * Assesses a returned daily series against the governed calendar.
 *
 * The calendar is the sole authority on which dates are trading sessions. A date the
 * calendar does not cover is reported UNRESOLVED — never assumed to be a session and
 * never assumed to be a holiday. That distinction is what stops a calendar gap from
 * silently becoming a "missing bar" defect or, worse, a silently ignored hole.
 */
export function assessDailySeries(params: {
  candles: readonly OHLCVCandle[];
  fromDate: string;
  toDate: string;
  calendar: TradingCalendar;
  exchange: 'NSE' | 'BSE';
}): DailySeriesAssessment {
  const { candles, fromDate, toDate, calendar, exchange } = params;

  const days = new Map(
    calendar.days.filter(d => d.exchange === exchange).map(d => [d.date, d])
  );

  // Index bars by their IST session date. A duplicate is a second bar for the same date.
  const byDate = new Map<string, OHLCVCandle[]>();
  const malformedTimestamps: string[] = [];
  for (const candle of candles) {
    const ms = Date.parse(candle.candleStart);
    if (!Number.isFinite(ms)) {
      malformedTimestamps.push(candle.candleStart);
      continue;
    }
    const date = istDate(ms);
    const list = byDate.get(date);
    if (list) list.push(candle);
    else byDate.set(date, [candle]);
  }

  const windowDates = eachDate(fromDate, toDate);
  const findings: DailySessionFinding[] = [];
  const missingDates: string[] = [];
  const duplicateDates: string[] = [];
  const unexpectedDates: string[] = [];
  const unresolvedDates: string[] = [];

  for (const date of windowDates) {
    const day = days.get(date);
    const bars = byDate.get(date);
    if (bars && bars.length > 1) duplicateDates.push(date);

    if (!day || day.status === 'UNKNOWN') {
      unresolvedDates.push(date);
      findings.push({
        date,
        presence: 'UNRESOLVED',
        calendarCovered: false,
        calendarStatus: day?.status ?? null,
        ...(bars ? { anomaly: 'BAR_OUTSIDE_REQUESTED_RANGE' as const } : {}),
      });
      continue;
    }

    if (day.status === 'CLOSED') {
      if (bars) {
        // A bar on a date the calendar says the exchange was shut is a real anomaly, not
        // a rounding difference. It is surfaced, never silently dropped.
        unexpectedDates.push(date);
        findings.push({
          date, presence: 'UNEXPECTED', calendarCovered: true, calendarStatus: 'CLOSED',
          anomaly: 'BAR_ON_NON_TRADING_DAY',
        });
      } else {
        findings.push({
          date, presence: 'PRESENT', calendarCovered: true, calendarStatus: 'CLOSED',
          absenceExplained: 'WEEKEND_OR_HOLIDAY',
        });
      }
      continue;
    }

    // OPEN session date.
    if (bars) {
      findings.push({ date, presence: 'PRESENT', calendarCovered: true, calendarStatus: 'OPEN' });
    } else {
      missingDates.push(date);
      findings.push({ date, presence: 'ABSENT', calendarCovered: true, calendarStatus: 'OPEN' });
    }
  }

  // Bars outside the requested window are reported too: a vendor that returns extra
  // dates is telling you something about its own range handling.
  for (const [date, bars] of byDate) {
    if (date < fromDate || date > toDate) {
      unexpectedDates.push(date);
      findings.push({
        date, presence: 'UNEXPECTED', calendarCovered: days.has(date), calendarStatus: days.get(date)?.status ?? null,
        anomaly: 'BAR_OUTSIDE_REQUESTED_RANGE',
      });
    }
    void bars;
  }

  const expectedSessionCount = windowDates.filter(d => days.get(d)?.status === 'OPEN').length;
  const calendarCoversWindow = unresolvedDates.length === 0 && windowDates.length > 0;

  let basis: DailySeriesAssessment['basis'];
  if (malformedTimestamps.length > 0) basis = 'NOT_ASSESSABLE_TIMESTAMPS';
  else if (!calendarCoversWindow) basis = 'NOT_ASSESSABLE_CALENDAR_COVERAGE';
  else if (duplicateDates.length > 0) basis = 'INCOMPLETE_DUPLICATE_BARS';
  else if (missingDates.length > 0) basis = 'INCOMPLETE_MISSING_SESSIONS';
  else if (unexpectedDates.length > 0) basis = 'INCOMPLETE_UNEXPECTED_BARS';
  else basis = 'COMPLETE_FOR_REQUESTED_WINDOW';

  return {
    requestedFromDate: fromDate,
    requestedToDate: toDate,
    calendarVersion: calendar.version,
    exchange,
    calendarCoversWindow,
    expectedSessionCount,
    returnedCandleCount: candles.length,
    missingDates,
    duplicateDates,
    unexpectedDates,
    unresolvedDates,
    malformedTimestamps,
    complete: basis === 'COMPLETE_FOR_REQUESTED_WINDOW',
    findings,
    basis,
  };
}

export type DailyBarPublicationState =
  /** The bar exists and the exchange session for that date has closed. */
  | 'PUBLISHED'
  /** The session closed less than the tolerance ago; absence is not yet a defect. */
  | 'PENDING_PUBLICATION_WINDOW'
  /** The session closed more than the tolerance ago and no bar exists. */
  | 'OVERDUE_ABSENT'
  /** The date has not yet closed at the evaluation instant. */
  | 'SESSION_NOT_CLOSED'
  /** The calendar does not cover the date. */
  | 'UNRESOLVED';

export interface DailyBarFreshnessVerdict {
  readonly date: string;
  readonly state: DailyBarPublicationState;
  /**
   * Seconds since the exchange session closed, at the evaluation instant. `null` when the
   * session has not closed or the date is unresolved — a negative age is never reported.
   */
  readonly secondsSinceSessionClose: number | null;
  /** The declared tolerance this verdict was computed against. */
  readonly publicationToleranceSeconds: number;
  /**
   * How the publication deadline was derived. Always an IPD assumption over the
   * exchange's own session close, NEVER a vendor-declared publication instant.
   */
  readonly derivation: 'EXCHANGE_SESSION_CLOSE_PLUS_DECLARED_TOLERANCE';
  /** True only when Dhan declared a provider response timestamp (it does not). */
  readonly vendorPublicationInstantDeclared: false;
}

/**
 * Decides whether a daily bar SHOULD exist yet, given when the exchange closed.
 *
 * This is the replacement for "is this candle less than 24 hours old", which for a
 * completed daily bar is not a freshness question at all. Age is measured from the
 * SESSION CLOSE, not from the bar's own period start, because a bar is published after
 * its session ends: measuring from the period start would report a bar as one full day
 * old the instant the session closed.
 */
export function assessDailyBarPublication(params: {
  date: string;
  barPresent: boolean;
  evaluationTime: string;
  calendar: TradingCalendar;
  exchange: 'NSE' | 'BSE';
  publicationToleranceSeconds?: number;
}): DailyBarFreshnessVerdict {
  const tolerance = params.publicationToleranceSeconds ?? DEFAULT_DAILY_PUBLICATION_TOLERANCE_SECONDS;
  const day = params.calendar.days.find(d => d.exchange === params.exchange && d.date === params.date);
  const base = {
    date: params.date,
    publicationToleranceSeconds: tolerance,
    derivation: 'EXCHANGE_SESSION_CLOSE_PLUS_DECLARED_TOLERANCE' as const,
    vendorPublicationInstantDeclared: false as const,
  };

  if (!day || day.status === 'UNKNOWN') {
    return { ...base, state: 'UNRESOLVED', secondsSinceSessionClose: null };
  }
  if (day.status === 'CLOSED') {
    // A non-trading day can never have a bar; date is explained, not "missing".
    return { ...base, state: 'PUBLISHED', secondsSinceSessionClose: null };
  }

  const evalMs = Date.parse(params.evaluationTime);
  if (!Number.isFinite(evalMs)) {
    return { ...base, state: 'UNRESOLVED', secondsSinceSessionClose: null };
  }
  const closeMs = Date.parse(day.sessions[day.sessions.length - 1]!.closesAt);
  if (evalMs < closeMs) {
    return { ...base, state: 'SESSION_NOT_CLOSED', secondsSinceSessionClose: null };
  }

  const elapsed = (evalMs - closeMs) / 1000;
  if (params.barPresent) return { ...base, state: 'PUBLISHED', secondsSinceSessionClose: elapsed };
  return {
    ...base,
    state: elapsed <= tolerance ? 'PENDING_PUBLICATION_WINDOW' : 'OVERDUE_ABSENT',
    secondsSinceSessionClose: elapsed,
  };
}

export type LatestCompletedSessionOutcome =
  /** The newest completed session's bar is present. */
  | 'LATEST_BAR_PRESENT'
  /** The newest completed session closed recently; its bar is not due yet. */
  | 'LATEST_BAR_PENDING'
  /** The newest completed session's bar is overdue. */
  | 'LATEST_BAR_OVERDUE'
  /** The calendar cannot resolve which session was the latest completed one. */
  | 'LATEST_SESSION_UNRESOLVED';

export interface LatestCompletedSessionCheck {
  readonly asOfDate: string;
  /** The most recent date the calendar says the exchange traded, at or before asOfDate. */
  readonly latestCompletedSessionDate: string | null;
  readonly barPresent: boolean;
  readonly outcome: LatestCompletedSessionOutcome;
  readonly calendarVersion: string | null;
}

/**
 * Verifies that the newest COMPLETED trading session's bar is held.
 *
 * "Latest completed session" is derived from the calendar, never from the newest bar
 * returned — otherwise a vendor that silently stops one day short would define its own
 * success criterion. The search walks backwards over CALENDAR DATES, not trading days, so
 * a weekend or holiday between the evaluation date and the last session cannot skip a
 * session.
 */
export function verifyLatestCompletedSession(params: {
  candles: readonly OHLCVCandle[];
  evaluationTime: string;
  calendar: TradingCalendar;
  exchange: 'NSE' | 'BSE';
  publicationToleranceSeconds?: number;
}): LatestCompletedSessionCheck {
  const evalMs = Date.parse(params.evaluationTime);
  const asOfDate = Number.isFinite(evalMs) ? istDate(evalMs) : '';

  const days = params.calendar.days
    .filter(d => d.exchange === params.exchange)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const held = new Set(
    params.candles
      .map(c => Date.parse(c.candleStart))
      .filter(ms => Number.isFinite(ms))
      .map(ms => istDate(ms))
  );

  // The latest session is the newest OPEN day whose session has actually closed.
  let latest: { date: string; closedAt: string } | null = null;
  for (const day of days) {
    if (day.status !== 'OPEN' || day.sessions.length === 0) continue;
    if (Number.isFinite(evalMs) && day.date > asOfDate) continue;
    const closedAt = day.sessions[day.sessions.length - 1]!.closesAt;
    if (Number.isFinite(Date.parse(closedAt)) && Date.parse(closedAt) <= evalMs) {
      latest = { date: day.date, closedAt };
      break;
    }
  }

  if (!latest) {
    return {
      asOfDate,
      latestCompletedSessionDate: null,
      barPresent: false,
      outcome: 'LATEST_SESSION_UNRESOLVED',
      calendarVersion: params.calendar.version,
    };
  }

  const barPresent = held.has(latest.date);
  const tolerance = params.publicationToleranceSeconds ?? DEFAULT_DAILY_PUBLICATION_TOLERANCE_SECONDS;
  const elapsed = (evalMs - Date.parse(latest.closedAt)) / 1000;

  const outcome: LatestCompletedSessionOutcome = barPresent
    ? 'LATEST_BAR_PRESENT'
    : elapsed <= tolerance
      ? 'LATEST_BAR_PENDING'
      : 'LATEST_BAR_OVERDUE';

  return {
    asOfDate,
    latestCompletedSessionDate: latest.date,
    barPresent,
    outcome,
    calendarVersion: params.calendar.version,
  };
}
