/**
 * W-17 E4 — acceptance record and manifest cross-reference integrity.
 *
 * WHY THIS FILE EXISTS
 *
 * `request-manifest.json` is a PLANNING record and must stay one. After historical Attempt 3
 * executed against a DIFFERENT window, the temptation is to "fix" the manifest by overwriting
 * `candidateWindow` with the November dates. That would be wrong three ways:
 *
 *   1. it would falsify a planning record that was correct for its own tool;
 *   2. it would break `EX-GATE-04` (w17-execute.mjs), which reads the manifest and hard-asserts
 *      the December window;
 *   3. it would contradict the tests above that pin `PLANNING_ONLY_NOT_EXECUTED`.
 *
 * The correct treatment is an ADDITIVE cross-reference: the manifest keeps describing the plan,
 * the acceptance record describes the execution, and each points at the other. These tests pin
 * that arrangement so a later tidy-up cannot quietly collapse the two.
 */

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { parseTradingCalendar } from '../src/quality/trading_calendar.js';

const PKG = 'evidence/dhan-w17-e4';
const readJson = (p: string) => JSON.parse(readFileSync(resolve(p), 'utf8'));

const manifest = readJson(`${PKG}/request-manifest.json`);
const acceptance = readJson(`${PKG}/attempt3-acceptance-2026-12-03.json`);

const CORRELATION_ID = 'bfb4b69c-098d-4da5-9878-525a01a4edc8';
const OBSERVATION_SHA256 = '06b1b96f63d01b6d1b2bc9d635c5fa66677359a5cd1766e916d5749a39ea2e59';

describe('W-17 E4 — request manifest stays a planning record', () => {
  it('keeps its planned December window; attempt 3 did not rewrite it', () => {
    assert.equal(manifest.candidateWindow.callerFromDate, '2026-12-02');
    assert.equal(manifest.candidateWindow.callerToDate, '2026-12-04');
    assert.equal(manifest.candidateWindow.vendorExclusiveToDate, '2026-12-05');
  });

  it('still declares itself unexecuted, because execution lives in another record', () => {
    assert.equal(manifest.recordStatus, 'PLANNING_ONLY_NOT_EXECUTED');
    assert.equal(manifest.vendorStatus, 'NOT_VENDOR_QUALIFIED');
    assert.equal(manifest.requestAuthorization.vendorRequestAuthorized, false);
  });

  it('carries an additive cross-reference declaring that no planning value was altered', () => {
    const xref = manifest.crossReference;
    assert.ok(xref, 'crossReference must exist so the two windows are not conflated');
    assert.equal(xref.kind, 'ATTEMPT3_EXECUTION_RECORDED_ELSEWHERE');
    assert.equal(xref.noPlanningValueAltered, true);
  });
});

describe('W-17 E4 — attempt 3 cross-reference fidelity', () => {
  it('records the November window, which differs from the manifest by design', () => {
    const w = manifest.crossReference.attempt3.window;
    assert.equal(w.companyId, 'EQ_INFY_IN');
    assert.equal(w.exchangeSegment, 'NSE_EQ');
    assert.equal(w.isin, 'INE009A01021');
    assert.equal(w.securityId, '1594');
    assert.equal(w.interval, '1D');
    assert.equal(w.callerFromDate, '2026-11-26');
    assert.equal(w.callerToDate, '2026-11-27');
    assert.equal(w.vendorExclusiveToDate, '2026-11-28');
    assert.equal(manifest.crossReference.attempt3.windowDiffersFromThisManifest, true);
  });

  it('agrees with the acceptance record on identity and correlation id', () => {
    const w = manifest.crossReference.attempt3.window;
    const a = acceptance.attempt3.authorisedRequest;
    for (const k of ['companyId', 'exchangeSegment', 'isin', 'securityId', 'interval', 'callerFromDate', 'callerToDate', 'vendorExclusiveToDate']) {
      assert.equal(w[k], a[k], `cross-reference and acceptance record disagree on ${k}`);
    }
    assert.equal(manifest.crossReference.attempt3.correlationId, acceptance.attempt3.correlationId);
    assert.equal(acceptance.attempt3.correlationId, CORRELATION_ID);
  });

  it('names the attempt-3 tool and its one-shot marker', () => {
    const a3 = manifest.crossReference.attempt3;
    assert.match(a3.tool, /attempt3\/Invoke-W17E4-Attempt3\.ps1$/);
    assert.match(a3.oneShotMarker, /LIVE_REQUEST_ATTEMPTED\.txt$/);
    assert.equal(a3.markerConsumed, true);
    assert.equal(a3.secondRequestPermitted, false);
  });
});

describe('W-17 E4 — acceptance disposition does not overclaim', () => {
  it('keeps qualification withheld even with C11 met', () => {
    assert.equal(acceptance.qualification, 'NOT_VENDOR_QUALIFIED');
    assert.equal(acceptance.disposition.qualification, 'NOT_VENDOR_QUALIFIED');
    assert.equal(acceptance.disposition.promotion, 'WITHHELD');
    assert.equal(manifest.crossReference.attempt3.qualification, 'NOT_VENDOR_QUALIFIED');
  });

  it('closes VL-RAW-01 and now meets traded-session confirmation', () => {
    assert.equal(acceptance.vlRaw01.decision, 'CLOSED');
    const c11 = acceptance.criterionAssessment.find((c: any) => c.id === 'C11');
    assert.equal(c11.status, 'MET', 'both dates are confirmed against official NSE files');
    // C12 vendor qualification is still NOT met - confirming the data does not qualify the vendor.
    const c12 = acceptance.criterionAssessment.find((c: any) => c.id === 'C12');
    assert.equal(c12.status, 'NOT_MET');
  });

  it('counts all three qualification conditions met, yet still withholds qualification', () => {
    // All three of the RECORDED conditions are now met. Qualification is withheld anyway,
    // because those three conditions were never the whole story: interval coverage beyond 1D
    // is unobserved and providerResponseTimestamp is never declared. This is the distinction
    // between "the three boxes are ticked" and "the vendor is qualified".
    const conds = acceptance.criterionAssessment.find((c: any) => c.id === 'C12').qualificationConditions;
    assert.equal(conds.length, 3);
    assert.equal(conds.filter((c: any) => c.met).length, 3);
    const c12 = acceptance.criterionAssessment.find((c: any) => c.id === 'C12');
    assert.equal(c12.status, 'NOT_MET');
    assert.equal(acceptance.qualification, 'NOT_VENDOR_QUALIFIED');
    assert.equal(acceptance.disposition.promotion, 'WITHHELD');
  });

  it('treats dailyFreshness UNAVAILABLE as expected behaviour, never as a qualification', () => {
    const df = acceptance.dailyFreshness;
    assert.equal(df.notASuccessfulFreshnessQualification, true);
    for (const r of df.records) {
      assert.equal(r.quality, 'UNAVAILABLE');
      assert.equal(r.suppressExecution, true);
      // ageSeconds is completedTradingDays * 86400 — arithmetic, not a measurement
      assert.equal(r.ageSeconds, r.completedTradingDays * 86400);
    }
    const c9 = acceptance.criterionAssessment.find((c: any) => c.id === 'C9');
    assert.equal(c9.classification, 'EXPECTED_BEHAVIOUR_NOT_A_DEFECT');
    // 2026-12-03: the original C9 asks a question that has one fixed answer for completed
    // daily data, so it is superseded rather than left permanently red.
    assert.equal(c9.status, 'CRITERION_SUPERSEDED');
    assert.match(c9.supersededBy, /C9-REVISED/);
    const revised = acceptance.criterionAssessment.find((c: any) => c.id === 'C9-REVISED');
    assert.ok(revised, 'the replacement criterion must be recorded, not just the retirement');
    assert.equal(revised.status, 'IMPLEMENTED_AND_TESTED_OFFLINE');
    assert.match(revised.declaredAssumption, /DECLARED, not measured/);
  });

  it('C10 is met for the corroborated window and honest about what is not met', () => {
    const c10 = acceptance.criterionAssessment.find((c: any) => c.id === 'C10');
    assert.equal(c10.status, 'PARTIALLY_MET');
    assert.deepEqual(c10.metFor, ['2026-11-26', '2026-11-27']);
    assert.ok(c10.notMetFor.length > 0);
    // Adjustment is the material gap for long-term investing and must be named.
    assert.ok(c10.notMetFor.some((g: string) => /adjustment/i.test(g)));
    assert.match(c10.result, /COMPLETE_FOR_REQUESTED_WINDOW/);
  });

  it('does not claim the attempt-3 artifacts are committed to the repository', () => {
    const arts = acceptance.attempt3.artifacts;
    assert.match(arts.location, /EXECUTION_HOST_ONLY/);
    assert.equal(arts.observation.sha256, OBSERVATION_SHA256);
    assert.equal(arts.rawCapture.sha256, null, 'no digest may be invented for the capture');
    assert.equal(arts.validation.sha256, null, 'no digest may be invented for the validation');
  });

  it('asserts historical evidence was not modified', () => {
    assert.equal(acceptance.evidenceIntegrity.historicalEvidenceModified, false);
    assert.equal(acceptance.evidenceIntegrity.priorCapturesReassociated, false);
    assert.equal(acceptance.evidenceIntegrity.evidenceRecord20261202DeletedOrRewritten, false);
  });
});

describe('W-17 E4 — calendar grading of the attempt-3 window is unchanged', () => {
  const calendar = parseTradingCalendar(readJson(manifest.calendarAssessment.calendarPath));
  // The runtime calendar type does not surface grading metadata, so read the raw snapshot
  // for evidenceGrade / qualification while still using the parser for its own view.
  const rawCalendar = readJson(manifest.calendarAssessment.calendarPath);

  it('still grades 2026-11-26 and 2026-11-27 as open, and never traded', () => {
    for (const date of ['2026-11-26', '2026-11-27']) {
      const row = (rawCalendar.days as any[]).find((d) => d.exchange === 'NSE' && d.date === date);
      assert.ok(row, `no NSE row for ${date}`);
      assert.equal(row.status, 'OPEN');
      // Grade must be one of the two calendar-derived grades. It may NOT be, or become,
      // anything sourced from a vendor candle — that is the invariant this test protects.
      // The exact grade moved FORWARD_SESSION -> DATED_REPORT_ARTIFACT in the governed
      // re-grade ff29f25; see the historical-record test below.
      assert.ok(
        ['NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION', 'DATED_REPORT_ARTIFACT'].includes(row.evidenceGrade),
        `${date} must not be re-graded on the strength of a vendor candle (got ${row.evidenceGrade})`
      );
    }
  });

  it('keeps the attempt-3 grading in the snapshot that was in force then (.5)', () => {
    // The acceptance record describes what the .5 snapshot said. Re-pointing the manifest
    // to the current snapshot must not retroactively rewrite that acceptance.
    const v5 = readJson('calendars/ipd-equity-2026.v2026-12-01.5.json');
    for (const date of ['2026-11-26', '2026-11-27']) {
      const row = (v5.days as any[]).find((d) => d.exchange === 'NSE' && d.date === date);
      assert.equal(row.evidenceGrade, 'NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION');
    }
  });

  it('covers the window continuously so the freshness walk can resolve', () => {
    const nse = (rawCalendar.qualification as any)?.continuousCoverage?.find((c: any) => c.exchange === 'NSE');
    assert.ok(nse, 'NSE continuous coverage block missing');
    assert.equal(nse.startDate, '2026-11-01');
    assert.equal(nse.endDate, '2026-12-04');
  });

  it('declares the version the daemon reported, distinguishing .5 from .3', () => {
    // attempt 3's dailyFreshness records reported calendarVersion 2026-12-01.5. That is a
    // historical fact about what the daemon said, so it is asserted directly rather than by
    // equality with the manifest's CURRENT pointer (which has since moved on).
    assert.equal(acceptance.dailyFreshness.calendarVersion, '2026-12-01.5');
    const v3 = parseTradingCalendar(readJson('calendars/ipd-equity-2026.v2026-11-26.3.json'));
    const v5 = parseTradingCalendar(readJson('calendars/ipd-equity-2026.v2026-12-01.5.json'));
    assert.notEqual(v3.version, v5.version, 'the two snapshots must be distinguishable');
    // And the current pointer is a later snapshot than the one the daemon reported.
    assert.notEqual(calendar.version, acceptance.dailyFreshness.calendarVersion);
  });
});
