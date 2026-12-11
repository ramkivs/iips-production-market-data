import { createHash } from 'node:crypto';
import type { TradingCalendar } from '../../quality/trading_calendar.js';

/**
 * W-33 content identity, shared with IRR's w33TradingCalendarDigest. Hash compact UTF-8
 * JSON with these exact member orders, days sorted by exchange/date, and sessions in
 * validated order. This is NOT the raw file-byte digest used by quote-risk policies.
 * The caller must supply the validated, detached calendar actually used for evaluation.
 */
export function dhanTradingCalendarDigest(calendar: TradingCalendar): string {
  const normalized = {
    schemaVersion: calendar.schemaVersion,
    id: calendar.id,
    version: calendar.version,
    reviewedBy: calendar.reviewedBy,
    days: [...calendar.days]
      .sort((a, b) => a.exchange.localeCompare(b.exchange) || a.date.localeCompare(b.date))
      .map((day) => ({
        exchange: day.exchange,
        date: day.date,
        status: day.status,
        sessions: day.sessions.map((session) => ({ opensAt: session.opensAt, closesAt: session.closesAt })),
        source: day.source,
      })),
  };
  return `sha256:${createHash('sha256').update(JSON.stringify(normalized), 'utf8').digest('hex')}`;
}
