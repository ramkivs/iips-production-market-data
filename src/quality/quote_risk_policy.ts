/** Explicit, offline quote-risk snapshot. This is not an exchange trading schedule. */
import { computeSha256 } from '../contracts/provenance.js';
import { explicitInstant, istDate, parseTradingCalendar, validCalendarDate, type EquityExchange, type TradingCalendar } from './trading_calendar.js';

export interface QuoteRiskInterval { readonly opensAt: string; readonly closesAt: string }
export interface QuoteRiskDay {
  readonly exchange: EquityExchange;
  readonly date: string;
  readonly status: 'OPEN' | 'CLOSED' | 'UNKNOWN';
  readonly riskIntervals: readonly QuoteRiskInterval[];
  /** Inclusive endpoints, unlike the half-open risk clock. */
  readonly blockedObservations: readonly QuoteRiskInterval[];
}
export interface QuoteRiskPolicy {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly version: string;
  readonly calendarSha256: string;
  readonly days: readonly QuoteRiskDay[];
}
const bindings = new WeakMap<QuoteRiskPolicy, TradingCalendar>();
// Compare every validated, evaluator-relevant field, ignoring unvalidated advisory extras.
function sameCalendar(a: TradingCalendar, b: TradingCalendar): boolean {
  const project = (c: TradingCalendar) => ({ schemaVersion: c.schemaVersion, id: c.id, version: c.version, reviewedBy: c.reviewedBy,
    days: c.days.map(d => ({ exchange: d.exchange, date: d.date, status: d.status, source: d.source,
      sessions: d.sessions.map(i => ({ opensAt: i.opensAt, closesAt: i.closesAt })) }))
      .sort((x,y) => `${x.exchange}:${x.date}`.localeCompare(`${y.exchange}:${y.date}`)) });
  return JSON.stringify(project(a)) === JSON.stringify(project(b));
}

/** Validate against the exact supplied calendar bytes; detach and freeze all accepted fields. */
export function parseQuoteRiskPolicy(raw: unknown, calendarBytes: Uint8Array, expectedCalendar: TradingCalendar): QuoteRiskPolicy {
  if (!(calendarBytes instanceof Uint8Array)) throw new Error('INVALID_QUOTE_RISK_POLICY');
  const bytes = Uint8Array.from(calendarBytes);
  let calendar: TradingCalendar;
  try { calendar = parseTradingCalendar(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))); } catch { throw new Error('INVALID_QUOTE_RISK_CALENDAR'); }
  if (!sameCalendar(calendar, parseTradingCalendar(expectedCalendar))) throw new Error('QUOTE_RISK_CALENDAR_MISMATCH');
  const p = raw as QuoteRiskPolicy;
  if (!p || p.schemaVersion !== 1 || typeof p.id !== 'string' || !p.id.trim() || typeof p.version !== 'string' || !p.version.trim() ||
      typeof p.calendarSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(p.calendarSha256) ||
      p.calendarSha256 !== computeSha256(bytes) || !Array.isArray(p.days)) throw new Error('INVALID_QUOTE_RISK_POLICY');
  const calendarDays = new Map(calendar.days.map(d => [`${d.exchange}:${d.date}`, d]));
  const seen = new Set<string>();
  const days: QuoteRiskDay[] = [];
  for (const d of p.days) {
    if (!d || !['NSE', 'BSE'].includes(d.exchange) || !validCalendarDate(d.date) || !['OPEN', 'CLOSED', 'UNKNOWN'].includes(d.status) || !Array.isArray(d.riskIntervals) || !Array.isArray(d.blockedObservations)) throw new Error('INVALID_QUOTE_RISK_DAY');
    const key = `${d.exchange}:${d.date}`, c = calendarDays.get(key);
    if (seen.has(key) || !c || (d.status !== 'UNKNOWN' && d.status !== c.status)) throw new Error('INVALID_QUOTE_RISK_DAY');
    seen.add(key);
    if (d.status === 'OPEN' ? d.riskIntervals.length === 0 || d.blockedObservations.length === 0 : d.riskIntervals.length !== 0 || d.blockedObservations.length !== 0) throw new Error('INVALID_QUOTE_RISK_INTERVALS');
    const intervals = (items: readonly QuoteRiskInterval[], inclusive: boolean): readonly QuoteRiskInterval[] => {
      let prev = -Infinity;
      return Object.freeze(items.map(i => {
        if (!i || !explicitInstant(i.opensAt) || !explicitInstant(i.closesAt)) throw new Error('INVALID_QUOTE_RISK_INTERVAL');
        const open = Date.parse(i.opensAt), close = Date.parse(i.closesAt);
        if (open >= close || (inclusive ? open <= prev : open < prev) || istDate(open) !== d.date || istDate(close) !== d.date) throw new Error('INVALID_QUOTE_RISK_INTERVAL');
        prev = close;
        return Object.freeze({ opensAt: i.opensAt, closesAt: i.closesAt });
      }));
    };
    const riskIntervals = intervals(d.riskIntervals, false), blockedObservations = intervals(d.blockedObservations, true);
    // Each original interval must be contained in the union, allowing touching risk intervals.
    for (const session of d.status === 'OPEN' ? c.sessions : []) {
      let covered = Date.parse(session.opensAt);
      const end = Date.parse(session.closesAt);
      for (const r of riskIntervals) {
        const a = Date.parse(r.opensAt), b = Date.parse(r.closesAt);
        if (a > covered) break;
        if (b > covered) covered = b;
        if (covered >= end) break;
      }
      if (covered < end) throw new Error('QUOTE_RISK_NOT_SUPERSET');
    }
    days.push(Object.freeze({ exchange: d.exchange, date: d.date, status: d.status, riskIntervals, blockedObservations }));
  }
  const result: QuoteRiskPolicy = Object.freeze({ schemaVersion: 1, id: p.id, version: p.version, calendarSha256: p.calendarSha256, days: Object.freeze(days) });
  bindings.set(result, calendar);
  return result;
}

/** Only snapshots returned by the validator, used with their exact calendar, are accepted. */
export function isBoundQuoteRiskPolicy(policy: QuoteRiskPolicy, calendar: TradingCalendar): boolean {
  const bound = policy && bindings.get(policy);
  try { return !!bound && sameCalendar(bound, parseTradingCalendar(calendar)); } catch { return false; }
}
