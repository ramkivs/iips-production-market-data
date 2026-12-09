#!/usr/bin/env node
/** Offline-only policy experiment. No provider/network access, no production wiring. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Run from repository root, with the current project compiled into this directory.
const compiled = resolve(process.argv[2] ?? 'dist');
const { parseTradingCalendar, istDate } = await import(pathToFileURL(resolve(compiled, 'src/quality/trading_calendar.js')).href);
const { evaluateFreshness, DEFAULT_FRESHNESS_CONFIG } = await import(pathToFileURL(resolve(compiled, 'src/quality/freshness_evaluator.js')).href);
const bytes = readFileSync('evidence/dhan-w17-e4/calendar-proposal-2026-12-07/proposed-equity-calendar.json');
assert.equal(createHash('sha256').update(bytes).digest('hex'), '9f2b20704a5f6f67c9f5eb4ffd028c68a6d04e67a23a41e5ccb940c07004ccf7', 'proposal must be the pinned draft');
const raw = JSON.parse(bytes);
const rank = { GOOD: 0, STALE: 1, UNAVAILABLE: 2 };
const grade = (age, threshold) => age <= threshold ? 'GOOD' : age <= 2 * threshold ? 'STALE' : 'UNAVAILABLE';
const worse = (a, b) => rank[a] >= rank[b] ? a : b;
const result = (quality, age, reason = '') => ({ quality, suppressed: quality === 'UNAVAILABLE', age, reason });
const instant = (day, time) => `${day}T${time}+05:30`;

function compare(exchange, observation, now, input = raw, thresholds = undefined) {
  const calendar = parseTradingCalendar(input);
  const session = evaluateFreshness(observation, 'D01_QUOTES', now, { kind: 'QUOTE', calendar, exchange }, thresholds);
  const base = result(session.quality, Number.isFinite(session.ageSeconds) ? session.ageSeconds : null, session.calendarIssue ?? '');
  // Never apply a looser policy or hide missing/invalid coverage or malformed timestamps.
  if (session.calendarIssue || !session.basis) return { base, wall: base, bounded: base };
  const wallAge = (Date.parse(now) - Date.parse(observation)) / 1000;
  const wall = result(worse(session.quality, grade(wallAge, session.nominalThresholdSeconds)), wallAge);

  // Research-only risk clock, NOT an exchange session calendar: count all time from
  // 09:15 to 16:00 on the draft's ordinary OPEN days Dec 7-31, even if no trade
  // occurs. Keep all other days unchanged. Run the original observation/coverage gate
  // first; the transformed calendar must never make an otherwise invalid quote valid.
  const riskInput = { ...input, days: input.days.map(d =>
    d.status === 'OPEN' && d.date >= '2026-12-07' && d.date <= '2026-12-31'
      ? { ...d, sessions: [{ opensAt: instant(d.date, '09:15:00'), closesAt: instant(d.date, '16:00:00') }] }
      : d) };
  const riskCalendar = parseTradingCalendar(riskInput);
  const clock = evaluateFreshness(observation, 'D01_QUOTES', now, { kind: 'QUOTE', calendar: riskCalendar, exchange }, thresholds);
  assert(!clock.calendarIssue, `risk clock unexpectedly failed ${exchange}: ${clock.calendarIssue}`);
  assert(clock.ageSeconds >= session.ageSeconds, 'candidate must not reduce age');
  const day = istDate(Date.parse(observation));
  const t = Date.parse(observation);
  const cas = day >= '2026-12-07' && day <= '2026-12-31' &&
    t >= Date.parse(instant(day, '15:38:00')) && t <= Date.parse(instant(day, '15:45:00'));
  const bounded = cas
    ? result('UNAVAILABLE', clock.ageSeconds, 'CAS_TIMESTAMP_WITHOUT_SECURITY_EVIDENCE')
    : result(worse(session.quality, clock.quality), clock.ageSeconds);
  return { base, wall, bounded };
}

// Every input is synthetic. Expectations are quality, age in seconds (null = failed gate),
// and an optional failure reason. Default stale concession remains usable.
const rows = [
  ['15m boundary', instant('2026-12-08', '12:00:00'), instant('2026-12-08', '12:15:00'), [['GOOD',900],['GOOD',900],['GOOD',900]]],
  ['15m + 1s', instant('2026-12-08', '12:00:00'), instant('2026-12-08', '12:15:01'), [['STALE',901],['STALE',901],['STALE',901]]],
  ['30m boundary', instant('2026-12-08', '12:00:00'), instant('2026-12-08', '12:30:00'), [['STALE',1800],['STALE',1800],['STALE',1800]]],
  ['30m + 1s', instant('2026-12-08', '12:00:00'), instant('2026-12-08', '12:30:01'), [['UNAVAILABLE',1801],['UNAVAILABLE',1801],['UNAVAILABLE',1801]]],
  ['CTS close to post-close', instant('2026-12-08', '15:30:00'), instant('2026-12-08', '15:50:00'), [['GOOD',420],['STALE',1200],['STALE',1200]]],
  ['15:20 to 15:55', instant('2026-12-08', '15:20:00'), instant('2026-12-08', '15:55:00'), [['STALE',1320],['UNAVAILABLE',2100],['UNAVAILABLE',2100]]],
  ['after day close', instant('2026-12-08', '15:20:00'), instant('2026-12-08', '16:01:00'), [['STALE',1620],['UNAVAILABLE',2460],['UNAVAILABLE',2400]]],
  ['CAS first instant', instant('2026-12-08', '15:38:00'), instant('2026-12-08', '15:38:00'), [['GOOD',0],['GOOD',0],['UNAVAILABLE',0,'CAS_TIMESTAMP_WITHOUT_SECURITY_EVIDENCE']]],
  ['CAS close inclusive', instant('2026-12-08', '15:45:00'), instant('2026-12-08', '15:45:00'), [['GOOD',0],['GOOD',0],['UNAVAILABLE',0,'CAS_TIMESTAMP_WITHOUT_SECURITY_EVIDENCE']]],
  ['CAS quote after close', instant('2026-12-08', '15:40:00'), instant('2026-12-08', '16:30:00'), [['GOOD',900],['UNAVAILABLE',3000],['UNAVAILABLE',1200,'CAS_TIMESTAMP_WITHOUT_SECURITY_EVIDENCE']]],
  ['invalid CAS gap quote', instant('2026-12-08', '15:35:00'), instant('2026-12-08', '15:35:00'), [['UNAVAILABLE',null,'INVALID_OBSERVATION'],['UNAVAILABLE',null,'INVALID_OBSERVATION'],['UNAVAILABLE',null,'INVALID_OBSERVATION']]],
  ['old-envelope crossing', instant('2026-12-04', '15:34:00'), instant('2026-12-07', '09:16:00'), [['GOOD',720],['UNAVAILABLE',236520],['GOOD',720]]],
  ['overnight reopening', instant('2026-12-08', '15:59:00'), instant('2026-12-09', '09:16:00'), [['GOOD',120],['UNAVAILABLE',62220],['GOOD',120]]],
  ['weekend reopening', instant('2026-12-11', '15:59:00'), instant('2026-12-14', '09:16:00'), [['GOOD',120],['UNAVAILABLE',235020],['GOOD',120]]],
  ['Christmas reopening', instant('2026-12-24', '15:59:00'), instant('2026-12-28', '09:16:00'), [['GOOD',120],['UNAVAILABLE',321420],['GOOD',120]]],
  ['holiday observation', instant('2026-12-25', '10:00:00'), instant('2026-12-25', '10:00:00'), [['UNAVAILABLE',null,'INVALID_OBSERVATION'],['UNAVAILABLE',null,'INVALID_OBSERVATION'],['UNAVAILABLE',null,'INVALID_OBSERVATION']]],
  ['future observation', instant('2026-12-08', '10:00:01'), instant('2026-12-08', '10:00:00'), [['UNAVAILABLE',null,'INVALID_OBSERVATION'],['UNAVAILABLE',null,'INVALID_OBSERVATION'],['UNAVAILABLE',null,'INVALID_OBSERVATION']]],
  ['beyond horizon', instant('2026-12-31', '15:59:00'), instant('2027-01-01', '09:16:00'), [['UNAVAILABLE',null,'MISSING_COVERAGE'],['UNAVAILABLE',null,'MISSING_COVERAGE'],['UNAVAILABLE',null,'MISSING_COVERAGE']]],
];
const compact = r => `${r.quality}/${r.age === null ? '-' : r.age}${r.reason ? '/' + r.reason : ''}`;
let checks = 0;
for (const exchange of ['NSE','BSE']) {
  console.log(`\n${exchange} — quality/age-seconds[/reason]`);
  console.log('scenario | existing session | dual wall | bounded-risk + CAS gate');
  for (const [name, observation, now, expected] of rows) {
    const values = Object.values(compare(exchange, observation, now));
    for (let i = 0; i < 3; i++) {
      assert.deepEqual([values[i].quality, values[i].age, values[i].reason], [expected[i][0], expected[i][1], expected[i][2] ?? ''], `${exchange}: ${name}, policy ${i}`);
      assert.equal(values[i].suppressed, values[i].quality === 'UNAVAILABLE'); checks++;
    }
    assert(rank[values[1].quality] >= rank[values[0].quality]);
    assert(rank[values[2].quality] >= rank[values[0].quality]);
    console.log(`${name} | ${values.map(compact).join(' | ')}`);
  }
  const customThresholds = { ...DEFAULT_FRESHNESS_CONFIG, D01_QUOTES: 600 };
  for (const [seconds, expected] of [[601, 'STALE'], [1201, 'UNAVAILABLE']]) {
    const now = new Date(Date.parse(instant('2026-12-08','12:00:00')) + seconds * 1000).toISOString();
    for (const v of Object.values(compare(exchange, instant('2026-12-08','12:00:00'), now, raw, customThresholds))) {
      assert.equal(v.quality, expected); assert.equal(v.age, seconds); checks++;
    }
  }
  for (const change of ['missing', 'unknown']) {
    const input = { ...raw, days: raw.days.flatMap(d => d.exchange === exchange && d.date === '2026-12-26'
      ? change === 'missing' ? [] : [{ ...d, status: 'UNKNOWN', sessions: [] }] : [d]) };
    const values = Object.values(compare(exchange, instant('2026-12-24','15:59:00'), instant('2026-12-28','09:16:00'), input));
    for (const v of values) { assert.equal(v.quality, 'UNAVAILABLE'); assert.equal(v.reason, 'MISSING_COVERAGE'); checks++; }
    console.log(`${change} middle day | ${values.map(compact).join(' | ')}`);
  }
}
console.log(`\nPASS: ${checks} policy/scenario/exchange assertions; all synthetic; no provider or network.`);
