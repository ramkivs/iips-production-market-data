import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseTradingCalendar, type EquityExchange } from '../src/quality/trading_calendar.js';
import { evaluateFreshness } from '../src/quality/freshness_evaluator.js';

// Synthetic observations and the offline, unactivated proposal only. No provider or network.
const baseBytes = readFileSync('calendars/ipd-equity-2026.v2026-12-03.7.json');
const base = JSON.parse(baseBytes.toString('utf8'));
const raw = JSON.parse(readFileSync('evidence/dhan-w17-e4/calendar-proposal-2026-12-07/proposed-equity-calendar.json', 'utf8'));
const calendar = parseTradingCalendar(raw);
const exchanges = ['NSE', 'BSE'] as const;
const row = (exchange: EquityExchange, date: string) => calendar.days.find(d => d.exchange === exchange && d.date === date);
const quote = (exchange: EquityExchange, timestamp: string, at: string, c = calendar) =>
  evaluateFreshness(timestamp, 'D01_QUOTES', at, { kind: 'QUOTE', exchange, calendar: c });
const daily = (exchange: EquityExchange, timestamp: string, observationDate: string, at: string) =>
  evaluateFreshness(timestamp, 'D02_OHLCV', at, { kind: 'DAILY_CLOSE', exchange, calendar, observationDate, completed: true });
const ist = (date: string, time: string) => `${date}T${time}+05:30`;

test('draft parses, preserves every original row and pins the original snapshot', () => {
  assert.equal(createHash('sha256').update(baseBytes).digest('hex'), 'f8e214e48a39d5ddb366b16bacab3bb0f81ab57e67ea287b19ce846e443abb56');
  assert.equal(raw.version, '2026-12-07.8-PROPOSAL-NOT-ACTIVATED');
  assert.equal(raw.qualification.proposalStatus, 'DRAFT_NOT_ACTIVATED; metadata is advisory and is not an activation guard');
  assert.equal(calendar.days.length, base.days.length + 66);
  for (const d of base.days) assert.deepEqual(row(d.exchange, d.date), d, `${d.exchange}:${d.date}`);
  assert.deepEqual(raw.qualification.continuousCoverage.map((c: { exchange: string; endDate: string }) => [c.exchange, c.endDate]), [['NSE', '2026-12-31'], ['BSE', '2026-12-31']]);
});

test('every date for both exchanges is explicit from November 1 through December 31', () => {
  const counts: Record<string, number> = { NSE: 0, BSE: 0 };
  for (let ms = Date.parse('2026-11-01'); ms <= Date.parse('2026-12-31'); ms += 86_400_000) {
    const date = new Date(ms).toISOString().slice(0, 10);
    for (const exchange of exchanges) {
      const day = row(exchange, date); assert(day, `${exchange}:${date}`); counts[exchange]++;
      const isWeekend = [0, 6].includes(new Date(ms).getUTCDay());
      const isHoliday = ['2026-11-10', '2026-11-24', '2026-12-25'].includes(date);
      assert.equal(day.status, date === '2026-11-08' ? 'OPEN' : isWeekend || isHoliday ? 'CLOSED' : 'OPEN', `${exchange}:${date}`);
    }
  }
  assert.deepEqual(counts, { NSE: 61, BSE: 61 });
  assert(row('NSE', '2026-12-05')!.source.includes('NSE-CMTR-77754'));
  for (const exchange of exchanges) {
    assert.equal(row(exchange, '2026-12-05')!.status, 'CLOSED');
    assert.equal(quote(exchange, ist('2026-12-05', '12:00:00'), ist('2026-12-05', '12:01:00')).calendarIssue, 'INVALID_OBSERVATION');
    assert.equal(row(exchange, '2026-12-25')!.status, 'CLOSED');
    assert.equal(row(exchange, '2026-11-24')!.status, 'CLOSED');
  }
});

test('revised session and boundary semantics apply independently to both venues', () => {
  for (const exchange of exchanges) {
    const d = '2026-12-08';
    assert.deepEqual(row(exchange, d)!.sessions, [
      { opensAt: ist(d, '09:15:00'), closesAt: ist(d, '15:30:00') },
      { opensAt: ist(d, '15:38:00'), closesAt: ist(d, '15:45:00') },
      { opensAt: ist(d, '15:50:00'), closesAt: ist(d, '16:00:00') },
    ]);
    // Observations at ends are inclusive, but sessionState uses half-open intervals.
    for (const [time, state] of [['15:30:00', 'CLOSED'], ['15:38:00', 'OPEN'], ['15:45:00', 'CLOSED'], ['15:50:00', 'OPEN'], ['16:00:00', 'CLOSED']] as const) {
      const result = quote(exchange, ist(d, time), ist(d, time));
      assert.equal(result.quality, 'GOOD', `${exchange} ${time}`); assert.equal(result.sessionState, state);
    }
    for (const time of ['09:14:59', '15:30:01', '15:37:59', '15:45:01', '15:49:59', '16:00:01'])
      assert.equal(quote(exchange, ist(d, time), ist(d, time)).calendarIssue, 'INVALID_OBSERVATION', `${exchange} ${time}`);
    const crossed = quote(exchange, ist(d, '15:29:00'), ist(d, '15:51:00'));
    assert.equal(crossed.ageSeconds, 540); assert.equal(crossed.quality, 'GOOD');
    assert.equal(quote(exchange, ist(d, '09:15:00'), ist(d, '09:30:00')).quality, 'GOOD');
    assert.equal(quote(exchange, ist(d, '09:15:00'), ist(d, '09:30:01')).quality, 'STALE');
    assert.equal(quote(exchange, ist(d, '09:15:00'), ist(d, '09:45:01')).quality, 'UNAVAILABLE');
  }
});

test('holiday and weekend do not age quotes or count completed daily sessions', () => {
  for (const exchange of exchanges) {
    const timestamp = ist('2026-12-24', '15:59:00');
    assert.equal(quote(exchange, timestamp, ist('2026-12-27', '12:00:00')).ageSeconds, 60);
    assert.equal(quote(exchange, timestamp, ist('2026-12-28', '09:16:00')).ageSeconds, 120);
    const observed = ist('2026-12-24', '09:15:00');
    assert.equal(daily(exchange, observed, '2026-12-24', ist('2026-12-28', '15:59:59')).completedTradingDays, 0);
    assert.equal(daily(exchange, observed, '2026-12-24', ist('2026-12-28', '16:00:00')).completedTradingDays, 1);
  }
});

test('missing or unknown intermediate days and beyond-horizon requests fail closed', () => {
  for (const exchange of exchanges) {
    const timestamp = ist('2026-12-24', '15:59:00');
    for (const replacement of ['missing', 'unknown'] as const) {
      const altered = { ...raw, days: raw.days.flatMap((d: { exchange: string; date: string }) => {
        if (d.exchange !== exchange || d.date !== '2026-12-26') return [d];
        return replacement === 'missing' ? [] : [{ ...d, status: 'UNKNOWN', sessions: [] }];
      }) };
      const r = quote(exchange, timestamp, ist('2026-12-28', '09:16:00'), parseTradingCalendar(altered));
      assert.equal(r.calendarIssue, 'MISSING_COVERAGE'); assert.equal(r.suppressExecution, true);
    }
    const r = quote(exchange, ist('2026-12-31', '15:59:00'), ist('2027-01-01', '09:16:00'));
    assert.equal(r.calendarIssue, 'MISSING_COVERAGE'); assert.equal(r.suppressExecution, true);
    assert.equal(daily(exchange, ist('2026-12-31', '09:15:00'), '2026-12-31', ist('2027-01-01', '12:00:00')).calendarIssue, 'MISSING_COVERAGE');
  }
});
