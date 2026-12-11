import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dhanTradingCalendarDigest } from '../src/providers/dhan/dhan_calendar_digest.js';
import { parseTradingCalendar } from '../src/quality/trading_calendar.js';

// Golden value independently verified against IRR PR #747 at bf306c6e's
// w33TradingCalendarDigest; all data here are synthetic.
const calendar = parseTradingCalendar({
  schemaVersion: 1, id: 'calendar-test', version: 'calendar-test-v1', reviewedBy: 'offline unit test',
  days: [
    { exchange: 'NSE', date: '2026-11-06', status: 'OPEN',
      sessions: [{ opensAt: '2026-11-06T03:45:00.000Z', closesAt: '2026-11-06T10:30:00.000Z' }], source: 'offline fixture only' },
    { exchange: 'BSE', date: '2026-11-06', status: 'CLOSED', sessions: [], source: 'offline fixture only' },
  ],
});

test('W-33 canonical digest matches IRR vector and distinguishes same-version sessions', () => {
  const digest = dhanTradingCalendarDigest(calendar);
  assert.equal(digest, 'sha256:cd450d48cda0772742fc9d5da66d8af6eba242200c4006469184e9e37921fe69');
  assert.equal(dhanTradingCalendarDigest(parseTradingCalendar({ ...calendar, days: [...calendar.days].reverse() })), digest);
  const changed = parseTradingCalendar({ ...calendar, days: calendar.days.map(day => day.exchange === 'NSE'
    ? { ...day, sessions: [{ ...day.sessions[0], closesAt: '2026-11-06T10:00:00.000Z' }] } : day) });
  assert.equal(changed.version, calendar.version);
  assert.notEqual(dhanTradingCalendarDigest(changed), digest);
});
