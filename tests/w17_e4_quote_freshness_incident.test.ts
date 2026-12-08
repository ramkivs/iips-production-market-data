import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateFreshness } from '../src/quality/freshness_evaluator.js';
import { parseTradingCalendar } from '../src/quality/trading_calendar.js';

// Offline reproduction of the relevant source behavior; this is not the running
// Windows daemon or independently recovered transport evidence.
const calendar = parseTradingCalendar(JSON.parse(readFileSync('calendars/ipd-equity-2026.v2026-12-03.7.json', 'utf8')));
const context = { kind: 'QUOTE' as const, calendar, exchange: 'NSE' as const };

test('a reported-like quote instant 458 ms in the future is an invalid observation', () => {
  const result = evaluateFreshness('2026-12-08T09:25:45.000Z', 'D01_QUOTES', '2026-12-08T09:25:44.542Z', context);
  assert.equal(result.calendarIssue, 'INVALID_OBSERVATION');
  assert.equal(result.ageSeconds, Infinity);
  assert.equal(result.suppressExecution, true);
});

test('the repository .7 calendar separately fails closed on missing 8 December coverage', () => {
  const result = evaluateFreshness('2026-12-08T09:25:40.000Z', 'D01_QUOTES', '2026-12-08T09:25:44.542Z', context);
  assert.equal(result.calendarIssue, 'MISSING_COVERAGE');
  assert.equal(result.ageSeconds, Infinity);
  assert.equal(result.suppressExecution, true);
});
