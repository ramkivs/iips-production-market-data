import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * DHAN W-17 / E4 — preparation package conformance.
 *
 * Strictly offline. Asserts the invariants the package claims: the merged candidate
 * window is honoured, calendar attribution cannot be inflated, the scripts exist and
 * carry their safety gates, and no synthetic output is committed as evidence.
 *
 * This is NOT a vendor qualification and makes no observation.
 */

const PKG = 'evidence/dhan-w17-e4';
const read = (p: string): string => readFileSync(resolve(p), 'utf8');
const readJson = (p: string): any => JSON.parse(read(p));

const manifest = readJson(`${PKG}/request-manifest.json`);
const target = readJson(`${PKG}/target-identity.json`);
const calendar = readJson('calendars/ipd-equity-2026.v2026-11-27.4.json');

describe('W-17 preparation — candidate window integrity', () => {
  it('preserves the merged caller-inclusive window', () => {
    const w = manifest.candidateWindow;
    assert.equal(w.callerFromDate, '2026-12-02');
    assert.equal(w.callerToDate, '2026-12-04');
    assert.deepEqual(w.callerDates, ['2026-12-02', '2026-12-03', '2026-12-04']);
  });

  it('preserves the vendor-exclusive bound and its one-day derivation', () => {
    const w = manifest.candidateWindow;
    assert.equal(w.vendorExclusiveToDate, '2026-12-05');
    const next = new Date(Date.parse(`${w.callerToDate}T00:00:00.000Z`) + 86_400_000);
    assert.equal(next.toISOString().slice(0, 10), w.vendorExclusiveToDate);
  });

  it('states zero confirmed eligible dates for the candidate window', () => {
    assert.equal(manifest.calendarAssessment.confirmedEligibleDateCount, 0);
    assert.equal(manifest.calendarAssessment.unknownCandidateDateCount, 3);
    assert.equal(manifest.calendarAssessment.coverageEndsOn, '2026-11-27');
    for (const d of manifest.calendarAssessment.candidateDates as any[]) {
      assert.equal(d.calendarStatus, 'UNKNOWN');
      assert.equal(d.eligible, false);
    }
  });

  it('remains planning-only and unauthorized', () => {
    assert.equal(manifest.recordStatus, 'PLANNING_ONLY_NOT_EXECUTED');
    assert.equal(manifest.vendorStatus, 'NOT_VENDOR_QUALIFIED');
    assert.equal(manifest.requestAuthorization.vendorRequestAuthorized, false);
  });
});

describe('W-17 preparation — calendar cannot inflate attribution', () => {
  const nse = calendar.qualification.continuousCoverage.find((c: any) => c.exchange === 'NSE');

  it('calendar coverage ends before the candidate window', () => {
    assert.ok(nse);
    assert.ok('2026-12-02' > nse.endDate, 'candidate window must lie outside NSE coverage');
  });

  it('no explicit calendar row exists for any candidate date', () => {
    for (const date of ['2026-12-02', '2026-12-03', '2026-12-04']) {
      const row = calendar.days.find((d: any) => d.exchange === 'NSE' && d.date === date);
      assert.equal(row, undefined, `unexpected explicit row for ${date}`);
    }
  });
});

describe('W-17 preparation — target identity', () => {
  it('declares the Infosys NSE_EQ listing explicitly', () => {
    assert.equal(target.target.companyId, 'EQ_INFY_IN');
    assert.equal(target.target.exchangeSegment, 'NSE_EQ');
    assert.equal(target.target.isin, 'INE009A01021');
    assert.equal(target.target.dhanSecurityId, '1594');
  });

  it('records that the segment is mandatory for a dual-listed company', () => {
    assert.equal(target.segmentIsMandatory.required, true);
    assert.equal(target.segmentIsMandatory.otherListing.selected, false);
  });

  it('agrees with the governed P7 registry', () => {
    const p7 = readJson('evidence/dhan-p7/qualification-manifest.json');
    const row = p7.records.find(
      (r: any) => r.companyId === 'EQ_INFY_IN' && r.mapping?.exchangeSegment === 'NSE_EQ'
    );
    assert.ok(row, 'NSE_EQ Infosys mapping missing from P7');
    assert.equal(String(row.dhanSecurityId), target.target.dhanSecurityId);
    assert.equal(row.isin, target.target.isin);
  });
});

describe('W-17 preparation — scripts exist and carry their safety gates', () => {
  const scripts = ['w17-common.mjs', 'w17-preflight.mjs', 'w17-execute.mjs', 'w17-validate.mjs', 'w17-selftest.mjs'];

  for (const s of scripts) {
    it(`${s} is present`, () => {
      assert.ok(existsSync(resolve(PKG, 'scripts', s)), `missing ${s}`);
    });
  }

  it('the execute leg defaults to a dry run and requires --execute', () => {
    const src = read(`${PKG}/scripts/w17-execute.mjs`);
    assert.match(src, /const EXECUTE = args\.has\('execute'\)/);
    assert.match(src, /if \(!EXECUTE\) \{/, 'must short-circuit before the network call');
  });

  it('the execute leg issues at most one request and never retries', () => {
    const src = read(`${PKG}/scripts/w17-execute.mjs`);
    assert.match(src, /retried: false/);
    // Exactly one fetch call in the request path.
    const fetches = src.match(/await fetch\(/g) ?? [];
    assert.equal(fetches.length, 1, 'exactly one outbound request call is permitted');
  });

  it('the preflight leg makes no vendor request', () => {
    const src = read(`${PKG}/scripts/w17-preflight.mjs`);
    assert.match(src, /vendorRequestPerformed: false/);
    // Its only fetch is the loopback health probe.
    const fetchTargets = [...src.matchAll(/fetch\(`\$\{([^`]+)\}/g)].map((m) => m[1]);
    for (const t of fetchTargets) assert.match(t, /base/, 'preflight may only fetch the daemon base URL');
  });

  it('the validator separates wire validation from calendar attribution', () => {
    const src = read(`${PKG}/scripts/w17-validate.mjs`);
    assert.match(src, /claimsTradingSessionCompleteness: false/);
    assert.match(src, /UNATTRIBUTED/);
  });

  it('every artifact write is guarded against secret material', () => {
    const common = read(`${PKG}/scripts/w17-common.mjs`);
    assert.match(common, /assertNoSecretMaterial/);
    assert.match(common, /SECRET LEAK BLOCKED/);
  });
});

describe('W-17 preparation — repository hygiene', () => {
  it('capture-template.json is absent, as the merged record requires', () => {
    assert.equal(existsSync(resolve(PKG, 'capture-template.json')), false);
  });

  it('the envelope schema lives under schemas/, not as a capture template', () => {
    const schema = readJson(`${PKG}/schemas/w17-observation-envelope.schema.json`);
    assert.equal(schema.properties.rawVendorCapture.properties.available.const, false);
    assert.equal(schema.properties.vendorStatus.const, 'NOT_VENDOR_QUALIFIED');
  });

  it('generated output directories are git-ignored, not committed', () => {
    const ignore = read(`${PKG}/.gitignore`);
    for (const d of ['preflight/', 'observations/', 'validation/', 'selftest/']) {
      assert.ok(ignore.includes(d), `${d} must be ignored`);
      assert.equal(existsSync(resolve(PKG, d)), false, `${d} must not be committed`);
    }
  });

  it('no observation artifact is committed', () => {
    const dir = resolve(PKG, 'observations');
    if (existsSync(dir)) {
      assert.deepEqual(readdirSync(dir), [], 'observations/ must be empty in the repository');
    }
  });
});
