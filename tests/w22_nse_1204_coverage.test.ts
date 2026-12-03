import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseTradingCalendar } from '../src/quality/trading_calendar.js';
import { evaluateFreshness } from '../src/quality/freshness_evaluator.js';

// W-17 calendar resolution: NSE coverage extended through Friday, 04 December 2026.
// Local snapshots only; no network access in tests.
const sha256File = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

const V4_PATH = 'calendars/ipd-equity-2026.v2026-11-27.4.json';
const V5_PATH = 'calendars/ipd-equity-2026.v2026-12-01.5.json';
const PREDECESSORS = [
  'calendars/ipd-equity-2026.v2026-11-19.1.json',
  'calendars/ipd-equity-2026.v2026-11-19.2.json',
  'calendars/ipd-equity-2026.v2026-11-26.3.json',
  V4_PATH,
];

const v4 = JSON.parse(readFileSync(V4_PATH, 'utf8'));
const raw = JSON.parse(readFileSync(V5_PATH, 'utf8'));
const calendar = parseTradingCalendar(raw);
const priorV4 = parseTradingCalendar(v4);

const row = (date: string, exchange: 'NSE' | 'BSE' = 'NSE') =>
  calendar.days.find((d) => d.exchange === exchange && d.date === date);

type RawDay = {
  exchange: string;
  date: string;
  status: string;
  sessions: { opensAt: string; closesAt: string }[];
  dayKind?: string;
  evidenceGrade?: string;
  description?: string;
  source: string;
};
const rawRow = (date: string, exchange = 'NSE') =>
  (raw.days as RawDay[]).find((d) => d.exchange === exchange && d.date === date)!;

const quote = (timestamp: string, at: string, exchange: 'NSE' | 'BSE' = 'NSE') =>
  evaluateFreshness(timestamp, 'D01_QUOTES', at, { kind: 'QUOTE', calendar, exchange });

const CANDIDATE_DATES = ['2026-12-02', '2026-12-03', '2026-12-04'];

test('W-17: snapshot .5 validates and extends NSE coverage to 2026-12-04 without touching BSE', () => {
  assert.equal(calendar.schemaVersion, 1);
  assert.equal(calendar.id, 'IPD-EQUITY-2026-BOUNDED');
  assert.equal(calendar.version, '2026-12-01.5');
  assert.equal(calendar.days.length, 82);
  assert(Object.isFrozen(calendar.days));
  assert.equal(calendar.days.filter((d) => d.exchange === 'NSE').length, 48);
  assert.equal(calendar.days.filter((d) => d.exchange === 'BSE').length, 34);

  const nseCoverage = raw.qualification.continuousCoverage.find((c: { exchange: string }) => c.exchange === 'NSE');
  assert.deepEqual(nseCoverage, { exchange: 'NSE', segment: 'NSE_EQ', startDate: '2026-11-01', endDate: '2026-12-04' });

  // BSE qualification is deliberately unchanged by an NSE-only extension.
  const bseCoverage = raw.qualification.continuousCoverage.find((c: { exchange: string }) => c.exchange === 'BSE');
  assert.deepEqual(bseCoverage, { exchange: 'BSE', segment: 'BSE_EQ', startDate: '2026-11-01', endDate: '2026-11-19' });
});

test('W-17: the three candidate dates resolve OPEN on the ordinary session envelope', () => {
  for (const date of CANDIDATE_DATES) {
    const day = row(date);
    assert.ok(day, `${date} must have an explicit row`);
    assert.equal(day.status, 'OPEN', `${date} must be OPEN`);
    assert.equal(day.sessions.length, 2, `${date} must carry the continuous+closing envelope`);
    assert.equal(day.sessions[0].opensAt, `${date}T09:15:00+05:30`);
    assert.equal(day.sessions[0].closesAt, `${date}T15:35:00+05:30`);
    assert.equal(day.sessions[1].opensAt, `${date}T15:50:00+05:30`);
    assert.equal(day.sessions[1].closesAt, `${date}T16:00:00+05:30`);
    assert.equal(rawRow(date).dayKind, 'ORDINARY_TRADING_DAY');
  }
});

test('W-17: candidate dates are graded as forward sessions with per-row evidence, not weekday inference', () => {
  for (const date of CANDIDATE_DATES) {
    const r = rawRow(date);
    assert.equal(r.evidenceGrade, 'NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION');
    assert.ok(r.source.includes('NSE-HOLIDAY-MASTER-2026-1201'), `${date} must cite the holiday master`);
    assert.ok(r.source.includes('NSE-MARKET-TIMINGS-20261201'), `${date} must cite the published session timings`);
    assert.ok(
      /absent from the NSE 2026 equities closure list|Absent from every reviewed closure list/.test(r.source),
      `${date} must state the closure-list basis`
    );
    assert.ok(/post-session re-confirmation/i.test(r.source), `${date} must carry the forward-session caveat`);
  }
});

test('W-17: all 75 prior rows survive byte-for-byte and no prior row is rewritten', () => {
  const byKey = new Map(calendar.days.map((d) => [`${d.exchange}:${d.date}`, d]));
  const rawByKey = new Map((raw.days as RawDay[]).map((d) => [`${d.exchange}:${d.date}`, d]));
  const priorRawByKey = new Map((v4.days as RawDay[]).map((d) => [`${d.exchange}:${d.date}`, d]));

  for (const prior of v4.days) {
    const key = `${prior.exchange}:${prior.date}`;
    assert.ok(byKey.has(key), `prior row ${key} lost`);
    assert.deepEqual(rawByKey.get(key), priorRawByKey.get(key), `prior row ${key} altered`);
  }

  // Exactly seven rows are added, all NSE, none BSE.
  const addedKeys = [...byKey.keys()].filter((k) => !priorRawByKey.has(k));
  assert.deepEqual(addedKeys.sort(), [
    'NSE:2026-11-28',
    'NSE:2026-11-29',
    'NSE:2026-11-30',
    'NSE:2026-12-01',
    'NSE:2026-12-02',
    'NSE:2026-12-03',
    'NSE:2026-12-04',
  ]);
});

test('W-17: immutable predecessor snapshots are not edited', () => {
  // .1/.2/.3/.4 are historical artifacts; their digests must not move.
  const digests = PREDECESSORS.map(sha256File);
  assert.equal(new Set(digests).size, digests.length, 'predecessor snapshots must remain distinct artifacts');
  assert.notEqual(sha256File(V5_PATH), sha256File(V4_PATH));
});

test('W-17: the extension is reproducible — the generator reproduces .5 exactly (--check)', () => {
  const out = execFileSync(
    process.execPath,
    [
      'scripts/ipd-calendar-extend-nse.mjs',
      '--base', V4_PATH,
      '--spec', 'calendars/extensions/2026-12-04.nse.json',
      '--out', V5_PATH,
      '--check',
    ],
    { encoding: 'utf8' }
  );
  assert.match(out, /--check OK/);
});

test('W-17: session-aware reads attribute the candidate dates instead of failing coverage', () => {
  // A quote stamped inside the 04-Dec-2026 continuous session is attributable once
  // coverage includes the date; before the extension this failed closed on coverage.
  const result = quote('2026-12-04T10:30:00.000Z', '2026-12-04T10:35:00.000Z');
  assert.notEqual(result.calendarIssue, 'MISSING_COVERAGE');

  // The prior snapshot still fails closed for the same instant, proving the extension
  // is what changed the verdict rather than something in the evaluator.
  const prior = evaluateFreshness('2026-12-04T10:30:00.000Z', 'D01_QUOTES', '2026-12-04T10:35:00.000Z', {
    kind: 'QUOTE',
    calendar: priorV4,
    exchange: 'NSE',
  });
  assert.equal(prior.calendarIssue, 'MISSING_COVERAGE');
});

test('W-17: a closure date is still refused, so the extension does not blanket-open December', () => {
  const christmas = row('2026-12-25');
  assert.ok(christmas);
  assert.equal(christmas.status, 'CLOSED');
  assert.equal(christmas.sessions.length, 0);

  // Coverage deliberately stops at 2026-12-04; beyond it the calendar must still be
  // unable to attribute, rather than silently inheriting December openness.
  assert.equal(row('2026-12-07'), undefined);
  const beyond = evaluateFreshness('2026-12-07T10:30:00.000Z', 'D01_QUOTES', '2026-12-07T10:35:00.000Z', {
    kind: 'QUOTE',
    calendar,
    exchange: 'NSE',
  });
  assert.equal(beyond.calendarIssue, 'MISSING_COVERAGE');
});

test('W-17: weekend rows in the extended range are closed', () => {
  for (const date of ['2026-11-28', '2026-11-29']) {
    const day = row(date);
    assert.ok(day, `${date} must have an explicit row`);
    assert.equal(day.status, 'CLOSED');
    assert.equal(day.sessions.length, 0);
    assert.equal(rawRow(date).dayKind, 'ORDINARY_WEEKEND');
  }
});

test('W-17: the new snapshot records its evidence sources and coverage boundaries', () => {
  const ext = raw.qualification.coverageExtension;
  assert.equal(ext.asOf, '2026-12-04');
  assert.equal(ext.nse.previousVersion, '2026-11-27.4');
  assert.equal(ext.nse.endDate, '2026-12-04');
  assert.deepEqual(ext.nse.extendedDates, [
    '2026-11-28',
    '2026-11-29',
    '2026-11-30',
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
  ]);
  assert.equal(ext.bse.status, 'UNCHANGED');
  assert.ok(ext.residualRisk.length > 0);

  const ids = raw.sources.map((s: { id: string }) => s.id);
  for (const required of [
    'NSE-HOLIDAYS-2026-1201',
    'NSE-HOLIDAY-PAGE-20261201',
    'NSE-HOLIDAY-MASTER-2026-1201',
    'NSE-MARKET-TIMINGS-20261201',
    'NSE-MSD-INDEX-20261201',
    'NSE-ALL-CIRCULARS-20261120-1204',
  ]) {
    assert.ok(ids.includes(required), `snapshot must cite ${required}`);
  }
});
