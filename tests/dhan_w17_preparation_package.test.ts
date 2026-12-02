import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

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
// Resolved through the manifest so this test follows any future extension.
const calendar = readJson(manifest.calendarAssessment.calendarPath);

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

  it('records the candidate dates as confirmed eligible after the coverage extension', () => {
    assert.equal(manifest.calendarAssessment.confirmedEligibleDateCount, 3);
    assert.equal(manifest.calendarAssessment.unknownCandidateDateCount, 0);
    assert.equal(manifest.calendarAssessment.coverageEndsOn, '2026-12-04');
    assert.equal(manifest.calendarAssessment.calendarVersion, '2026-12-01.5');
    assert.equal(manifest.calendarAssessment.candidateWindowRelationToCoverage, 'INSIDE_COVERAGE');
    for (const d of manifest.calendarAssessment.candidateDates as any[]) {
      assert.equal(d.calendarStatus, 'OPEN');
      assert.equal(d.eligible, true);
      assert.equal(d.explicitRowPresent, true);
      assert.equal(d.evidenceGrade, 'NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION');
    }
  });

  it('preserves the superseded UNKNOWN assessment rather than rewriting history', () => {
    const prior = manifest.calendarAssessment.supersededAssessment;
    assert.equal(prior.calendarVersion, '2026-11-27.4');
    assert.equal(prior.coverageEndsOn, '2026-11-27');
    assert.equal(prior.relationToCoverage, 'ENTIRELY_OUTSIDE_COVERAGE');
    assert.equal(prior.confirmedEligibleDateCount, 0);
  });

  it('does not let calendar eligibility imply vendor qualification', () => {
    // The whole point of keeping the record honest: attribution resolved, W-17 still open.
    assert.equal(manifest.recordStatus, 'PLANNING_ONLY_NOT_EXECUTED');
    assert.equal(manifest.vendorStatus, 'NOT_VENDOR_QUALIFIED');
    assert.equal(manifest.requestAuthorization.vendorRequestAuthorized, false);
    assert.ok(
      manifest.evidenceClosure.closureBlockers.some((b: string) => /no live window is authorized/i.test(b)),
      'authorization must remain an open blocker'
    );
    assert.ok(
      manifest.evidenceClosure.calendarCoverageResolved.doesNotResolve.includes('vendor wire qualification'),
      'resolution must state what it does not resolve'
    );
  });

  it('remains planning-only and unauthorized', () => {
    assert.equal(manifest.recordStatus, 'PLANNING_ONLY_NOT_EXECUTED');
    assert.equal(manifest.vendorStatus, 'NOT_VENDOR_QUALIFIED');
    assert.equal(manifest.requestAuthorization.vendorRequestAuthorized, false);
  });
});

describe('W-17 preparation — calendar attribution is explicit, never inferred', () => {
  // The manifest must reference the snapshot that actually carries the candidate rows.
  const resolved = JSON.parse(readFileSync(resolve(manifest.calendarAssessment.calendarPath), 'utf8'));
  const nse = resolved.qualification.continuousCoverage.find((c: any) => c.exchange === 'NSE');

  it('the manifest points at the snapshot that covers the candidate window', () => {
    assert.equal(manifest.calendarAssessment.calendarPath, 'calendars/ipd-equity-2026.v2026-12-01.5.json');
    assert.ok(nse.endDate >= '2026-12-04', 'NSE coverage must reach the candidate window end');
  });

  it('every candidate date carries an explicit OPEN row with a source citation', () => {
    for (const date of ['2026-12-02', '2026-12-03', '2026-12-04']) {
      const row = resolved.days.find((d: any) => d.exchange === 'NSE' && d.date === date);
      assert.ok(row, `missing explicit row for ${date}`);
      assert.equal(row.status, 'OPEN');
      assert.equal(row.sessions.length, 2);
      assert.ok(row.source && row.source.length > 0, `${date} must cite evidence`);
      assert.equal(row.evidenceGrade, 'NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION');
    }
  });

  it('attribution does not extend past the recorded coverage end', () => {
    // Coverage deliberately stops at 2026-12-04; no December blanket-open.
    for (const date of ['2026-12-05', '2026-12-07']) {
      assert.equal(resolved.days.find((d: any) => d.exchange === 'NSE' && d.date === date), undefined);
    }
    const christmas = resolved.days.find((d: any) => d.exchange === 'NSE' && d.date === '2026-12-25');
    assert.equal(christmas.status, 'CLOSED');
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
    assert.equal(schema.properties.vendorStatus.const, 'NOT_VENDOR_QUALIFIED');

    // Raw capture used to be modelled as permanently unavailable (`available: {const:false}`).
    // It is now a real, capable field — but capability must never become a qualification
    // claim, so `available` is a plain boolean and the schema still refuses to advertise
    // anything stronger than NOT_VENDOR_QUALIFIED above.
    const capture = schema.properties.rawVendorCapture;
    assert.equal(capture.properties.available.type, 'boolean');
    assert.equal(capture.properties.available.const, undefined);

    // An exchange entry must declare its digest verification, so a capture cannot be
    // reported as evidence without the digests that make it checkable.
    const required = capture.properties.exchanges.items.required;
    assert.ok(required.includes('digestVerification'), 'digest verification must be required per exchange');

    // The correlation id is what joins the raw artifact to the normalized observation.
    assert.equal(schema.properties.correlationId.type, 'string');
    assert.ok(schema.required.includes('rawVendorCapture'));
  });

  it('generated output directories are git-ignored, not committed', () => {
    const ignore = read(`${PKG}/.gitignore`);
    for (const d of ['preflight/', 'observations/', 'validation/', 'selftest/']) {
      assert.ok(ignore.includes(d), `${d} must be ignored`);
    }
    // The invariant is that nothing under them is TRACKED, not that the directories
    // are absent: they legitimately exist on disk after a run. Assert git's view.
    let tracked = '';
    try {
      tracked = execFileSync('git', ['ls-files', PKG], { encoding: 'utf8' });
    } catch {
      tracked = ''; // no git available in this environment; the ignore rules above stand
    }
    for (const d of ['/preflight/', '/observations/', '/validation/', '/selftest/']) {
      assert.equal(
        tracked.includes(`${PKG}${d}`),
        false,
        `no file under ${PKG}${d} may be tracked by git`
      );
    }
  });

  it('no observation artifact is committed', () => {
    const dir = resolve(PKG, 'observations');
    if (existsSync(dir)) {
      assert.deepEqual(readdirSync(dir), [], 'observations/ must be empty in the repository');
    }
  });
});

/**
 * Exit-code contract for the preflight leg.
 *
 * A completed preflight may exit 0 (clean) or 1 (a check failed). Exit 2 means the run
 * threw and its findings were lost. Two persistence failures used to do exactly that -
 * a too-short transport token, and an unwritable --out directory - so they are pinned
 * here as well as in the offline self-test, to keep CI enforcing the contract.
 */
describe('W-17 preflight — a completed run never exits 2', () => {
  const script = `${PKG}/scripts/w17-preflight.mjs`;

  /** Runs preflight offline and returns its exit code plus captured output. */
  function runPreflight(extraEnv: Record<string, string>, outDir: string) {
    try {
      const stdout = execFileSync(
        process.execPath,
        [script, '--no-daemon', '--out', outDir, '--force'],
        {
          encoding: 'utf8',
          stdio: 'pipe',
          env: { ...process.env, ...extraEnv },
        }
      );
      return { code: 0, stdout, stderr: '' };
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      return { code: e.status ?? -1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
    }
  }

  it('a transport token too short to scan does not discard the run', () => {
    const out = mkdtempSync(join(tmpdir(), 'w17-pf-short-'));
    try {
      const r = runPreflight({ IIPS_MARKET_DATA_TRANSPORT_TOKEN: 'abc' }, out);
      assert.ok(
        r.code === 0 || r.code === 1,
        `expected exit 0 or 1, got ${r.code} — a completed run must not exit 2. stderr: ${r.stderr}`
      );
      // The findings must survive; they are echoed even when the artifact is withheld.
      assert.match(r.stdout, /W-17 PREFLIGHT/);
      assert.match(r.stdout, /PF-PERSIST-01/);
      assert.match(r.stdout, /\[FAIL\s*\] PF-PERSIST-01/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('an unwritable --out directory does not discard the run', () => {
    const root = mkdtempSync(join(tmpdir(), 'w17-pf-blocked-'));
    try {
      // A regular FILE where the output directory must go: mkdir cannot succeed.
      const blocker = join(root, 'blocker');
      writeFileSync(blocker, 'x');
      const r = runPreflight({}, join(blocker, 'child'));
      assert.ok(
        r.code === 0 || r.code === 1,
        `expected exit 0 or 1, got ${r.code} — a completed run must not exit 2. stderr: ${r.stderr}`
      );
      assert.match(r.stdout, /PF-PERSIST-01/);
      assert.match(r.stdout, /\[FAIL\s*\] PF-PERSIST-01/);
      // The lost artifact is stated, not implied.
      assert.match(r.stdout, /NOT WRITTEN/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('the failure is never mistaken for a clean run', () => {
    const root = mkdtempSync(join(tmpdir(), 'w17-pf-verdict-'));
    try {
      const blocker = join(root, 'blocker');
      writeFileSync(blocker, 'x');
      const r = runPreflight({}, join(blocker, 'child'));
      // FAIL is present in the summary line, so a reader cannot take the run as green.
      assert.match(r.stdout, /fail=[1-9]/);
      assert.ok(!/→ PASS /.test(r.stdout), 'a lost artifact must not yield a PASS verdict');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
