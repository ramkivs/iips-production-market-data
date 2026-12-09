// Offline thought experiment only. Not imported by the application and not a fix.
// Uses the repository's real evaluator against a purely synthetic calendar. The small
// policy below is intentionally a test-local model; it grants no production authority.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const calendarSource = await readFile('src/quality/trading_calendar.ts', 'utf8');
const dataUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const calendarUrl = dataUrl(stripTypeScriptTypes(calendarSource));
// Load the real new dependency graph too: a data: module cannot resolve relative imports.
// Only type-only imports are removed; no evaluator or policy behavior is stubbed.
let provenanceSource = await readFile('src/contracts/provenance.ts', 'utf8');
const provenanceTypes = "import { QualityState, SourceClassification, VendorTier } from './types.js';";
assert.ok(provenanceSource.includes(provenanceTypes));
provenanceSource = provenanceSource.replace(provenanceTypes, '');
const provenanceUrl = dataUrl(stripTypeScriptTypes(provenanceSource));
let policySource = await readFile('src/quality/quote_risk_policy.ts', 'utf8');
const policyProvenance = "from '../contracts/provenance.js'";
const policyCalendar = "from './trading_calendar.js'";
assert.ok(policySource.includes(policyProvenance) && policySource.includes(policyCalendar));
policySource = policySource.replace(policyProvenance, `from '${provenanceUrl}'`).replace(policyCalendar, `from '${calendarUrl}'`);
const policyUrl = dataUrl(stripTypeScriptTypes(policySource));
let freshnessSource = await readFile('src/quality/freshness_evaluator.ts', 'utf8');
const typesImport = "import { DataDomain, QualityState } from '../contracts/types.js';";
const calendarImport = "from './trading_calendar.js'";
const policyImport = "from './quote_risk_policy.js'";
assert.ok(freshnessSource.includes(typesImport) && freshnessSource.includes(calendarImport) && freshnessSource.includes(policyImport));
freshnessSource = freshnessSource.replace(typesImport, '').replace(calendarImport, `from '${calendarUrl}'`).replace(policyImport, `from '${policyUrl}'`);
const { evaluateFreshness } = await import(dataUrl(stripTypeScriptTypes(freshnessSource)));

const session = {
  kind: 'QUOTE', exchange: 'NSE', calendar: {
    schemaVersion: 1, id: 'synthetic-calendar', version: 'fixture-only', reviewedBy: 'fixture',
    days: [{ exchange: 'NSE', date: '2026-12-08', status: 'OPEN', source: 'synthetic',
      sessions: [{ opensAt: '2026-12-08T03:45:00.000Z', closesAt: '2026-12-08T10:00:00.000Z' }] }],
  },
};
const asOf = '2026-12-08T09:25:45.000Z';
const received = '2026-12-08T09:25:44.527Z';
const toMs = x => Date.parse(x);

// Proposal parameters, NOT production settings. Completion takes an actual injected
// later reading: it never substitutes the vendor timestamp for the local clock.
function start(asOfIso, receivedIso, limitMs = 1000) {
  const a = toMs(asOfIso), r = toMs(receivedIso);
  if (!Number.isFinite(a) || !Number.isFinite(r)) return { state: 'REJECT' };
  const ahead = a - r;
  if (ahead > limitMs) return { state: 'REJECT' };
  return { state: ahead > 0 ? 'DEFER' : 'EVALUATE', asOf: asOfIso, receivedAt: receivedIso };
}
function finish(pending, actualEvaluationIso, context = session) {
  if (!['DEFER', 'EVALUATE'].includes(pending.state)) return { state: 'REJECT' };
  const ev = toMs(actualEvaluationIso), receivedMs = toMs(pending.receivedAt), tradeMs = toMs(pending.asOf);
  if (!Number.isFinite(ev) || ev < receivedMs || ev - receivedMs > 1000 || ev < tradeMs) return { state: 'REJECT' };
  const result = evaluateFreshness(pending.asOf, 'D01_QUOTES', actualEvaluationIso, context);
  return { state: result.suppressExecution ? 'REJECT' : 'VALIDATED',
    asOf: pending.asOf, receivedAt: pending.receivedAt, evaluatedAt: actualEvaluationIso, result };
}

test('incident-like future timestamp is deferred; no made-up evaluation time', () => {
  const p = start(asOf, received); assert.equal(p.state, 'DEFER');
  assert.equal(finish(p, '2026-12-08T09:25:44.999Z').state, 'REJECT');
  const done = finish(p, '2026-12-08T09:25:45.000Z');
  assert.equal(done.state, 'VALIDATED'); assert.equal(done.result.quality, 'GOOD');
  assert.equal(done.asOf, asOf); assert.equal(done.receivedAt, received);
  assert.equal(done.evaluatedAt, '2026-12-08T09:25:45.000Z');
});

test('future lead over one second, invalid times, and nonadvancing or excessive waits reject', () => {
  assert.equal(start('2026-12-08T09:25:45.528Z', received).state, 'REJECT');
  assert.equal(start('not-a-date', received).state, 'REJECT');
  assert.equal(start(asOf, 'not-a-date').state, 'REJECT');
  const p = start(asOf, received);
  assert.equal(finish(p, '2026-12-08T09:25:44.526Z').state, 'REJECT');
  assert.equal(finish(p, '2026-12-08T09:25:45.528Z').state, 'REJECT');
});

test('exact one-second hypothetical cap is a boundary, not an unlimited grace period', () => {
  const p = start('2026-12-08T09:25:45.527Z', received);
  assert.equal(p.state, 'DEFER');
  assert.equal(finish(p, '2026-12-08T09:25:45.527Z').state, 'VALIDATED');
});

test('normal nonfuture quotes go through the unchanged evaluator immediately', () => {
  const p = start('2026-12-08T09:25:44.000Z', received);
  assert.equal(p.state, 'EVALUATE');
  const result = finish(p, received);
  assert.equal(result.state, 'VALIDATED'); assert.equal(result.result.ageSeconds, 0.527);
});

test('missing calendar coverage still rejects after the timestamp is no longer future', () => {
  const context = { ...session, calendar: { ...session.calendar, days: [] } };
  const result = finish(start(asOf, received), '2026-12-08T09:25:45.000Z', context);
  assert.equal(result.state, 'REJECT'); assert.equal(result.result.calendarIssue, 'MISSING_COVERAGE');
});

test('closed day, wrong session and invalid calendar remain rejected', () => {
  const c = session.calendar;
  for (const context of [
    { ...session, calendar: { ...c, days: [{ ...c.days[0], status: 'CLOSED', sessions: [] }] } },
    { ...session, calendar: { ...c, days: [{ ...c.days[0], sessions: [{ opensAt: '2026-12-08T03:45:00.000Z', closesAt: '2026-12-08T09:20:00.000Z' }] }] } },
    { ...session, calendar: { ...c, version: '' } },
  ]) assert.equal(finish(start(asOf, received), '2026-12-08T09:25:45.000Z', context).state, 'REJECT');
});

test('old data is not revived and the existing 15/30-minute policy is unchanged', () => {
  const current = '2026-12-08T09:25:44.527Z';
  const older = '2026-12-08T08:55:44.000Z';
  const result = finish(start(older, current), current);
  assert.equal(result.state, 'REJECT'); assert.equal(result.result.quality, 'UNAVAILABLE');
  assert.equal(result.result.nominalThresholdSeconds, 900);
});

test('one-minute policy is not assumed by the prototype', () => {
  const current = '2026-12-08T09:25:44.527Z';
  const age61s = '2026-12-08T09:24:43.527Z';
  const result = finish(start(age61s, current), current);
  assert.equal(result.result.quality, 'GOOD'); assert.equal(result.result.ageSeconds, 61);
  assert.equal(result.result.nominalThresholdSeconds, 900);
});

test('diagnostic: traced cache-hit fragment does not serve an initially UNAVAILABLE entry', async () => {
  // This only executes the current source fragment with a stub cache. The real
  // service and HTTP regression tests are in tests/dhan_quote_unavailable_cache.test.ts.
  const serviceSource = await readFile('src/providers/dhan/dhan_market_data_service.ts', 'utf8');
  const startMarker = 'const peeked = this.cache.peek(key, this.now().toISOString());';
  const endMarker = '// Fall through to the ordinary refresh if the entry disappeared.';
  const startIndex = serviceSource.indexOf(startMarker), endIndex = serviceSource.indexOf(endMarker, startIndex);
  assert.ok(startIndex >= 0 && endIndex > startIndex);
  const fragment = serviceSource.slice(startIndex, endIndex);
  const source = `export function probe(key: string, actionId: string, workId: string, attemptId: string, operation: string, startMs: number) { let producerActionId: string; const rejectUnavailableCache = () => ({ok:false}); ${fragment}\n} return null; }`;
  const { probe } = await import(dataUrl(stripTypeScriptTypes(source)));
  const entry = { provenance: { asOf: '2026-12-08T08:00:00.000Z' } };
  const unavailable = { state: 'UNAVAILABLE', entry };
  const ctx = { cache: { peek: () => unavailable, get: () => unavailable }, now: () => new Date(received),
    originalProducerByKey: new Map(), recordW24Event: () => {}, refreshStatus: new Map(), quoteCacheHits: 0,
    withTraceProvenance: e => e, releaseWorkForScope: () => {} };
  const result = probe.call(ctx, 'synthetic-key', 'synthetic-action', 'work', 'attempt', 'QUOTE', Date.now());
  assert.equal(result, null, 'the unavailable entry is not returned by the cache-hit fragment');
});
