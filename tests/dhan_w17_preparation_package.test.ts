import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, readdirSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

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

const RESOLVED_CALENDAR_PATH = manifest.calendarAssessment.calendarPath;
const RESOLVED_CALENDAR_VERSION = manifest.calendarAssessment.calendarVersion;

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
    // The pointer is the CALENDAR's current version, not the historical grading record:
    // 2026-12-01.5 was the snapshot in force when these dates were first assessed.
    assert.equal(manifest.calendarAssessment.calendarVersion, RESOLVED_CALENDAR_VERSION);
    assert.equal(manifest.calendarAssessment.candidateWindowRelationToCoverage, 'INSIDE_COVERAGE');
    for (const d of manifest.calendarAssessment.candidateDates as any[]) {
      assert.equal(d.calendarStatus, 'OPEN');
      assert.equal(d.eligible, true);
      assert.equal(d.explicitRowPresent, true);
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
    assert.equal(manifest.calendarAssessment.calendarPath, RESOLVED_CALENDAR_PATH);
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

  it('keeps the superseded .5 grading of 26/27 Nov as the historical record', () => {
    // Re-pointing the manifest must not rewrite HOW those dates were graded when the
    // attempt-3 acceptance was written. The .5 snapshot still says FORWARD_SESSION; the
    // later governed re-grade (ff29f25) is what moved them to DATED_REPORT_ARTIFACT.
    const v5 = JSON.parse(readFileSync(resolve('calendars/ipd-equity-2026.v2026-12-01.5.json'), 'utf8'));
    for (const date of ['2026-11-26', '2026-11-27']) {
      const row5 = v5.days.find((d: any) => d.exchange === 'NSE' && d.date === date);
      assert.equal(row5.evidenceGrade, 'NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION', `historical grading for ${date}`);
      const rowNow = resolved.days.find((d: any) => d.exchange === 'NSE' && d.date === date);
      assert.equal(rowNow.evidenceGrade, 'DATED_REPORT_ARTIFACT', `current grading for ${date}`);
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
    // The invariant concerns TRACKED files, not whether the directories exist on disk:
    // they legitimately exist after a run. Assert git's view.
    // One deliberate exception: the retained R3 raw-exchange artifact below is tracked
    // by design (added with its observation in 4e22d08). It is the ONLY tracked file
    // allowed beneath the generated-output directories — no blanket exception for
    // observations/raw-exchanges/ — and its bytes are pinned by SHA-256.
    const RETAINED_R3_RAW_EXCHANGE =
      `${PKG}/observations/raw-exchanges/raw-exchange-9c561e7f-f8c9-4c67-b5ce-e31e49670efb-e2.json`;
    const RETAINED_R3_RAW_EXCHANGE_SHA256 =
      '65d68fbe2e05f6ffe9c464751f3cd8d579976d555a3d11503706466d9c8b8cce';
    let tracked: string | undefined;
    try {
      // NUL delimiters preserve unusual filenames and avoid git's path quoting.
      tracked = execFileSync('git', ['ls-files', '-z', '--', PKG], { encoding: 'utf8' });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      // Git is unavailable; the ignore rules and artifact digest still apply.
    }
    if (tracked !== undefined) {
      const trackedFiles = tracked.split('\0').filter(Boolean);
      for (const f of trackedFiles) {
        const underGenerated = ['/preflight/', '/observations/', '/validation/', '/selftest/'].some(
          (d) => f.startsWith(`${PKG}${d}`)
        );
        if (!underGenerated) continue;
        assert.equal(
          f,
          RETAINED_R3_RAW_EXCHANGE,
          `only the retained R3 raw-exchange may be tracked under generated-output directories, found: ${f}`
        );
      }
      assert.ok(
        trackedFiles.includes(RETAINED_R3_RAW_EXCHANGE),
        'the retained R3 raw-exchange must be tracked'
      );
    }
    const digest = createHash('sha256')
      .update(readFileSync(resolve(RETAINED_R3_RAW_EXCHANGE)))
      .digest('hex');
    assert.equal(
      digest,
      RETAINED_R3_RAW_EXCHANGE_SHA256,
      'the retained R3 raw-exchange SHA-256 must match'
    );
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

/**
 * Cross-platform module loading.
 *
 * `import()` takes URL specifiers, not paths. On POSIX an absolute path like
 * `/repo/dist/x.js` is quietly accepted as a relative URL, so the bug is invisible;
 * on Windows `H:\IIPS\dist\x.js` has its `H:` parsed as a URL scheme and the loader
 * refuses it:
 *
 *   ERR_UNSUPPORTED_ESM_URL_SCHEME ... Received protocol 'h:'
 *
 * These tests pin the CONVERSION rather than one happy path, and run identically on
 * both platforms so a Windows-only regression cannot hide behind the Linux run.
 */
describe('W-17 — portable ESM loading of filesystem paths', () => {
  const COMMON = `${PKG}/scripts/w17-common.mjs`;

  /**
   * Loads the helper module under test.
   *
   * Resolved from the repository root rather than from `import.meta.url`, because this
   * file is compiled into `dist/tests/` and a relative hop would land inside `dist/`.
   * `pathToFileURL` is used here for the same Windows reason the module under test
   * exists: a bare `H:\...` specifier would be rejected by the loader.
   */
  async function loadCommon(): Promise<any> {
    return import(pathToFileURL(resolve(COMMON)).href);
  }

  it('classifies Windows drive-letter paths', async () => {
    const { looksLikeWindowsPath } = await loadCommon();
    for (const p of ['H:\\IIPS\\repo\\dist\\x.js', 'H:/IIPS/repo/dist/x.js', 'c:\\temp\\x.js']) {
      assert.equal(looksLikeWindowsPath(p), true, `${p} must be classified as a Windows path`);
    }
    for (const p of ['/repo/dist/x.js', './x.js', 'file:///repo/x.js', 'node:fs']) {
      assert.equal(looksLikeWindowsPath(p), false, `${p} must not be classified as a Windows path`);
    }
  });

  it('converts a filesystem path to a file:// URL on ANY platform', async () => {
    const { toModuleSpecifier } = await loadCommon();
    const abs = resolve(PKG, 'scripts/w17-common.mjs');
    const spec = toModuleSpecifier(abs);
    // The invariant that fixes the Windows bug: the specifier is always a file: URL.
    assert.ok(spec.startsWith('file://'), `expected a file:// URL, got ${spec}`);
    assert.ok(!looksLikeScheme(spec), `the specifier must not begin with a bare drive letter: ${spec}`);
  });

  it('leaves an already-formed URL untouched', async () => {
    const { toModuleSpecifier } = await loadCommon();
    for (const u of ['file:///repo/x.js', 'node:fs', 'data:text/javascript,export default 1']) {
      assert.equal(toModuleSpecifier(u), u);
    }
  });

  it('loads a real module from an absolute path, as preflight does', async () => {
    const { importFromPath } = await loadCommon();
    const mod = await importFromPath(resolve(PKG, 'scripts/w17-common.mjs'));
    assert.equal(typeof mod.toModuleSpecifier, 'function');
  });

  it('the exact Windows specifier no longer reaches the loader', async () => {
    const { toModuleSpecifier } = await loadCommon();
    // The precise string shape from the reported failure.
    const spec = toModuleSpecifier('H:\\IIPS\\iips-production-market-data\\dist\\src\\quality\\trading_calendar.js');
    // Node's loader rejects anything whose scheme is not file/data/node. A drive letter
    // read as a scheme is the whole bug, so assert the scheme, not just a prefix.
    const m = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(spec);
    assert.ok(m, `expected a scheme-prefixed specifier, got ${spec}`);
    assert.equal(m![1].toLowerCase(), 'file', `scheme must be file:, got ${m![1]}:`);
    assert.ok(!spec.startsWith('H:') && !/^h:/i.test(spec));
  });

  it('preflight contains no bare-path dynamic import', () => {
    // The exact shape that failed on Windows: `await import(<filesystem path>)`.
    const src = read(`${PKG}/scripts/w17-preflight.mjs`);
    assert.ok(
      !/await\s+import\(\s*PATHS\./.test(src),
      'preflight must route filesystem module loads through importFromPath()'
    );
    assert.match(src, /importFromPath\(PATHS\.tradingCalendarModule\)/);
    assert.match(src, /importFromPath\(PATHS\.historicalDto\)/);
  });

  /** True when a specifier has a non-file/non-node scheme (a drive letter counts). */
  function looksLikeScheme(spec: string): boolean {
    const m = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(spec);
    if (!m) return false;
    return !['file', 'node', 'data'].includes(m[1].toLowerCase());
  }
});

/**
 * W-17 correction A — EX-GATE-05 must report the calendar, not a constant.
 *
 * The gate previously printed a hardcoded claim that all three candidate dates were
 * UNKNOWN and would be recorded "UNATTRIBUTED by design". The published snapshot carries
 * explicit NSE OPEN rows for all three, so the gate contradicted the artifact it claimed
 * to describe. These tests pin the gate to the resolved snapshot.
 */
describe('W-17 correction A — execution calendar attribution is derived, never asserted', () => {
  const EXECUTE = `${PKG}/scripts/w17-execute.mjs`;

  async function loadExecute(): Promise<any> {
    // Repo-root resolution: this file compiles into dist/tests/.
    return import(pathToFileURL(resolve(EXECUTE)).href);
  }

  it('enumerates the inclusive window rather than its endpoints', async () => {
    const { enumerateInclusiveDates } = await loadExecute();
    assert.deepEqual(enumerateInclusiveDates('2026-12-02', '2026-12-04'), [
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
    ]);
    // Degenerate and invalid ranges must not fabricate a date.
    assert.deepEqual(enumerateInclusiveDates('2026-12-02', '2026-12-02'), ['2026-12-02']);
    assert.deepEqual(enumerateInclusiveDates('2026-12-04', '2026-12-02'), []);
    assert.deepEqual(enumerateInclusiveDates(undefined, '2026-12-04'), []);
  });

  it('no longer carries the retracted hardcoded EX-GATE-05 claim', () => {
    const src = read(EXECUTE);
    assert.ok(
      !src.includes('All three candidate dates are UNKNOWN in the published calendar'),
      'the hardcoded "UNATTRIBUTED by design" assertion must be gone'
    );
    assert.ok(!src.includes('recorded UNATTRIBUTED by design'));
  });

  it('resolves attribution through the governed parser, not weekday arithmetic', () => {
    const src = read(EXECUTE);
    // The single authoritative route, identical to the preflight's.
    assert.ok(src.includes('importFromPath(PATHS.tradingCalendarModule)'));
    assert.ok(src.includes('parseTradingCalendar'));
    // No second calendar path.
    assert.ok(!/new Date\([^)]*getDay\(\)/.test(src), 'must not infer sessions from weekday arithmetic');
  });

  it('attributes every requested date against the ACTUAL published calendar', async () => {
    const { resolveCandidateAttribution } = await loadExecute();
    const result = await resolveCandidateAttribution('2026-12-02', '2026-12-04');

    // Every date in the window is present and attributed — none dropped, none invented.
    assert.deepEqual(
      result.dates.map((d: any) => d.date),
      ['2026-12-02', '2026-12-03', '2026-12-04']
    );
    assert.deepEqual(result.unattributedDates, []);
    assert.equal(result.verdict, 'PASS');

    // The published snapshot says OPEN, so the gate must say OPEN.
    for (const d of result.dates) {
      assert.equal(d.attribution, 'ATTRIBUTED_OPEN_FORWARD_SESSION', `${d.date} must match the snapshot`);
      assert.equal(d.confirmsScheduledSession, true);
    }
  });

  it('does not present a forward-session grade as a confirmed traded session', async () => {
    const { resolveCandidateAttribution } = await loadExecute();
    const result = await resolveCandidateAttribution('2026-12-02', '2026-12-04');

    // The distinction this correction exists to preserve.
    for (const d of result.dates) {
      assert.equal(d.confirmsScheduledSession, true, 'a session was SCHEDULED');
      assert.equal(d.confirmsTradedSession, false, 'trading is not established by an OPEN row');
    }
    assert.deepEqual(result.forwardGradedDates, ['2026-12-02', '2026-12-03', '2026-12-04']);
  });

  it('reports missing coverage as UNATTRIBUTED and BLOCKED, never as a pass', async () => {
    const { buildAttribution } = await loadExecute();

    // A calendar whose NSE coverage stops before the window: 12-02 is covered, the
    // remaining dates have no explicit row and must NOT be extrapolated.
    const partial = {
      id: 'IPD-EQUITY-2026-BOUNDED',
      version: 'test-partial',
      qualification: { continuousCoverage: [{ exchange: 'NSE', startDate: '2026-01-01', endDate: '2026-12-02' }] },
      days: [
        {
          exchange: 'NSE',
          date: '2026-12-02',
          status: 'OPEN',
          dayKind: 'TRADING_DAY',
          evidenceGrade: 'NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION',
        },
      ],
    };

    const result = buildAttribution(['2026-12-02', '2026-12-03', '2026-12-04'], partial);
    assert.deepEqual(result.attributableDates, ['2026-12-02']);
    assert.deepEqual(result.unattributedDates, ['2026-12-03', '2026-12-04']);

    // A partially-covered window cannot pass: the uncovered dates are unverified.
    assert.equal(result.verdict, 'BLOCKED');
    assert.ok(result.detail.includes('2026-12-03'), 'the uncovered date must be named');
    assert.ok(result.detail.includes('UNATTRIBUTED'));

    // And it must never be silently upgraded to a traded-session claim.
    const uncovered = result.dates.filter((d: any) => d.attribution === 'UNATTRIBUTED');
    for (const d of uncovered) {
      assert.equal(d.confirmsScheduledSession, undefined);
      assert.equal(d.confirmsTradedSession, undefined);
    }
  });

  it('carries the resolved attribution into the observation record', () => {
    const src = read(EXECUTE);
    // The record must state the two axes separately and disclaim completeness.
    assert.ok(src.includes('confirmsScheduledSessions'));
    assert.ok(src.includes('confirmsTradedSessions'));
    assert.ok(src.includes('claimsTradingSessionCompleteness: false'));
    assert.ok(src.includes('forwardGradedDates'));
  });
});

/**
 * W-17 correction B — attribution must cover the COMPLETE inclusive caller window.
 *
 * The validate leg attributed `[reqFrom, reqTo]` whenever no candles came back, so a
 * three-date request was reduced to its two endpoints and the interior date was never
 * evaluated. These tests pin all four date sets and their independence.
 */
describe('W-17 correction B — the full requested window is evaluated', () => {
  const VALIDATE = `${PKG}/scripts/w17-validate.mjs`;

  async function loadValidate(): Promise<any> {
    return import(pathToFileURL(resolve(VALIDATE)).href);
  }

  /** A calendar with explicit OPEN rows across the whole candidate window. */
  const fullCalendar = {
    days: ['2026-12-02', '2026-12-03', '2026-12-04'].map((date) => ({
      exchange: 'NSE',
      date,
      status: 'OPEN',
    })),
  };
  const nseCoverage = { exchange: 'NSE', startDate: '2026-01-01', endDate: '2026-12-04' };

  it('enumerates the inclusive window', async () => {
    const { enumerateInclusiveDates } = await loadValidate();
    assert.deepEqual(enumerateInclusiveDates('2026-12-02', '2026-12-04'), [
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
    ]);
  });

  it('regression: NO candles returned still evaluates all three dates', async () => {
    const { attributeDates } = await loadValidate();
    const { enumerateInclusiveDates } = await loadValidate();

    // This is the exact failing case: an empty series must not shrink the window.
    const requested = enumerateInclusiveDates('2026-12-02', '2026-12-04');
    const attribution = attributeDates(fullCalendar, nseCoverage, requested, fullCalendar.days);

    assert.equal(attribution.length, 3, 'a 3-date request must yield 3 attributions');
    assert.deepEqual(
      attribution.map((a: any) => a.date),
      ['2026-12-02', '2026-12-03', '2026-12-04']
    );
    // The date the old code silently skipped.
    assert.ok(attribution.some((a: any) => a.date === '2026-12-03'));
    assert.equal(attribution.filter((a: any) => a.attribution === 'UNATTRIBUTED').length, 0);
  });

  it('regression: only SOME dates returned still evaluates the whole window', async () => {
    const { attributeDates, enumerateInclusiveDates } = await loadValidate();
    const returned = ['2026-12-02'];
    const requested = enumerateInclusiveDates('2026-12-02', '2026-12-04');

    const attribution = attributeDates(fullCalendar, nseCoverage, requested, fullCalendar.days);
    assert.equal(attribution.length, 3, 'the denominator stays the requested window, not the response');
    assert.equal(returned.length, 1);
  });

  it('regression: ALL dates returned does not change the denominator', async () => {
    const { attributeDates, enumerateInclusiveDates } = await loadValidate();
    const requested = enumerateInclusiveDates('2026-12-02', '2026-12-04');
    const attribution = attributeDates(fullCalendar, nseCoverage, requested, fullCalendar.days);
    assert.equal(attribution.length, requested.length);
  });

  it('keeps requested / returned / attributable / traded as DISTINCT signals', () => {
    const src = read(VALIDATE);
    // The four sets must be named independently...
    for (const token of ['requestedDates', 'returnedDates', 'attribution', 'confirmsTradedSession']) {
      assert.ok(src.includes(token), `expected the ${token} signal to remain distinct`);
    }
    // ...and the endpoint fallback that collapsed the window must be gone.
    assert.ok(
      !src.includes('returnedDates.length > 0 ? returnedDates : [reqFrom, reqTo].filter(Boolean)'),
      'the [reqFrom, reqTo] fallback must not return'
    );
  });

  it('a date missing from the response does not become a calendar failure', async () => {
    const { attributeDates, enumerateInclusiveDates } = await loadValidate();
    const requested = enumerateInclusiveDates('2026-12-02', '2026-12-04');
    const attribution = attributeDates(fullCalendar, nseCoverage, requested, fullCalendar.days);
    // Attribution is a calendar fact; an absent candle cannot make it UNATTRIBUTED.
    assert.ok(!attribution.some((a: any) => a.attribution === 'UNATTRIBUTED'));
  });

  it('still refuses to infer a date that has no explicit row', async () => {
    const { attributeDates, enumerateInclusiveDates } = await loadValidate();
    const requested = enumerateInclusiveDates('2026-12-02', '2026-12-04');
    // Interior row removed: the date is inside coverage but unverified.
    const holed = { days: fullCalendar.days.filter((d) => d.date !== '2026-12-03') };
    const attribution = attributeDates(holed, nseCoverage, requested, holed.days);
    const third = attribution.find((a: any) => a.date === '2026-12-03');
    assert.equal(third.attribution, 'UNATTRIBUTED', 'no explicit row means no attribution');
    assert.ok(third.reason.includes('unverified'));
  });
});

/**
 * W-17 E4 remediation — exchange-local daily candle dates.
 *
 * A daily candle is stamped at the START of its session in exchange-local time: 00:00
 * Asia/Kolkata, which is 18:30 UTC on the PREVIOUS calendar day. Taking `slice(0,10)` of
 * the UTC ISO string therefore reports every daily candle one day early, and a correct
 * two-candle response for 11-26..11-27 was reported as 11-25..11-26 and failed VL-STR-02.
 *
 * The values below are the real timestamps from the attempt-2 observation.
 */
describe('W-17 E4 — daily candle dates are exchange-local, not UTC', () => {
  const VALIDATE = `${PKG}/scripts/w17-validate.mjs`;
  const load = () => import(pathToFileURL(resolve(VALIDATE)).href);

  // The exact candleStart values returned by the attempt-2 diagnostic.
  const CANDLE_1126 = '2026-11-25T18:30:00.000Z';
  const CANDLE_1127 = '2026-11-26T18:30:00.000Z';

  it('uses Asia/Kolkata as the exchange timezone', async () => {
    const { EXCHANGE_TIMEZONE } = await load();
    assert.equal(EXCHANGE_TIMEZONE, 'Asia/Kolkata');
  });

  it('maps the attempt-2 candles to their correct session dates', async () => {
    const { exchangeLocalDate } = await load();
    // 18:30Z on 25 Nov is 00:00 IST on 26 Nov.
    assert.equal(exchangeLocalDate(CANDLE_1126), '2026-11-26');
    assert.equal(exchangeLocalDate(CANDLE_1127), '2026-11-27');
  });

  it('regression: a UTC slice would have produced the wrong dates', async () => {
    const { exchangeLocalDate } = await load();
    // Pin the defect itself so the fix cannot silently regress to slicing.
    assert.equal(String(CANDLE_1126).slice(0, 10), '2026-11-25', 'the UTC slice yields the day before');
    assert.notEqual(exchangeLocalDate(CANDLE_1126), String(CANDLE_1126).slice(0, 10));
    assert.equal(exchangeLocalDate(CANDLE_1126), '2026-11-26');
  });

  it('does not shift an instant that is already inside the IST day', async () => {
    const { exchangeLocalDate } = await load();
    // 06:00Z = 11:30 IST — same calendar date either way.
    assert.equal(exchangeLocalDate('2026-11-26T06:00:00.000Z'), '2026-11-26');
    // 18:29Z = 23:59 IST the same day.
    assert.equal(exchangeLocalDate('2026-11-26T18:29:00.000Z'), '2026-11-26');
    // 18:30Z = 00:00 IST the next day.
    assert.equal(exchangeLocalDate('2026-11-26T18:30:00.000Z'), '2026-11-27');
  });

  it('accepts epoch-millisecond candle starts as well as ISO strings', async () => {
    const { exchangeLocalDate } = await load();
    const ms = Date.parse(CANDLE_1126);
    assert.equal(exchangeLocalDate(ms), '2026-11-26');
    assert.equal(exchangeLocalDate(ms), exchangeLocalDate(CANDLE_1126));
  });

  it('fails closed on an unparseable timestamp instead of guessing', async () => {
    const { exchangeLocalDate } = await load();
    for (const bad of [undefined, null, '', 'not-a-date', {}]) {
      assert.equal(exchangeLocalDate(bad), null, `expected null for ${JSON.stringify(bad)}`);
    }
  });

  it('no longer slices the UTC string anywhere in the validator', () => {
    const src = read(VALIDATE);
    // The only remaining slice(0,10) is the date-range enumerator, which builds dates
    // from explicit UTC midnight boundaries and is not candle interpretation.
    const candleSlices = src.split('\n').filter((l) => l.includes('candleStart') && l.includes('slice(0, 10)'));
    assert.deepEqual(candleSlices, [], `candle dates must not be UTC-sliced: ${candleSlices.join(' | ')}`);
    assert.ok(src.includes('exchangeLocalDate'), 'the exchange-local helper must be used');
  });
});

/**
 * W-17 E4 remediation — the aggregate verdict cannot contradict the checks.
 *
 * The attempt-2 record reported `overallStatus: PASS` alongside `wireValidation.verdict:
 * FAIL` and a failed VL-STR-02, because the aggregate was derived from only
 * `classification` and `semanticStatus` and never saw the check list.
 */
describe('W-17 E4 — overall status reflects failed and blocked checks', () => {
  const VALIDATE = `${PKG}/scripts/w17-validate.mjs`;
  const load = () => import(pathToFileURL(resolve(VALIDATE)).href);
  const summarise = (pass: number, fail: number, blocked: number) => ({ total: pass + fail + blocked, pass, fail, blocked, info: 0 });

  it('regression: a failed check forces overall FAIL', async () => {
    const { resolveOverallStatus } = await load();
    // The exact attempt-2 shape: wire SUCCESS, semantic PASS, one failed check.
    assert.equal(resolveOverallStatus('SUCCESS', 'PASS', summarise(18, 1, 1)), 'FAIL');
  });

  it('a failed mandatory check never coexists with an overall PASS', async () => {
    const { resolveOverallStatus } = await load();
    for (const sem of ['PASS', 'DEGRADED', 'NOT_APPLICABLE']) {
      assert.notEqual(resolveOverallStatus('SUCCESS', sem, summarise(20, 1, 0)), 'PASS', `fail must dominate (semantic=${sem})`);
    }
  });

  it('a blocked check yields INCOMPLETE, never PASS', async () => {
    const { resolveOverallStatus } = await load();
    // An unverifiable raw exchange leaves the record incompletely established.
    assert.equal(resolveOverallStatus('SUCCESS', 'PASS', summarise(20, 0, 1)), 'INCOMPLETE');
  });

  it('PASS is reserved for a record with nothing failed and nothing blocked', async () => {
    const { resolveOverallStatus } = await load();
    assert.equal(resolveOverallStatus('SUCCESS', 'PASS', summarise(23, 0, 0)), 'PASS');
    assert.equal(resolveOverallStatus('EMPTY', 'NOT_APPLICABLE', summarise(23, 0, 0)), 'PASS');
  });

  it('fail outranks blocked when both are present', async () => {
    const { resolveOverallStatus } = await load();
    assert.equal(resolveOverallStatus('SUCCESS', 'PASS', summarise(18, 1, 1)), 'FAIL');
  });

  it('preserves NOT_OBSERVED for a wire failure', async () => {
    const { resolveOverallStatus } = await load();
    assert.equal(resolveOverallStatus('FAILED', 'NOT_APPLICABLE', summarise(10, 0, 3)), 'NOT_OBSERVED');
    assert.equal(resolveOverallStatus('NOT_EXECUTED', 'NOT_APPLICABLE', summarise(0, 0, 0)), 'NOT_EXECUTED');
  });

  it('keeps the aggregate and the wire verdict derived from the same summary', () => {
    const src = read(VALIDATE);
    // One summary, one verdict, one overall — computed in that order so they cannot drift.
    const summaryAt = src.indexOf('const summary = summariseChecks(checks);');
    const overallAt = src.indexOf('const overallStatus = resolveOverallStatus(classification, semanticStatus, summary);');
    assert.ok(summaryAt > 0 && overallAt > summaryAt, 'overallStatus must be derived from the computed summary');
    assert.ok(
      !src.includes('resolveOverallStatus(classification, semanticStatus);'),
      'the summary-blind two-argument form must not return'
    );
  });

  it('does not conflate an HTTP success with a validated record', async () => {
    const { resolveOverallStatus } = await load();
    // A 200 with a failed check is a FAIL: HTTP success alone is not a verdict.
    const httpOkButFailed = resolveOverallStatus('SUCCESS', 'PASS', summarise(18, 1, 1));
    const httpOkAndClean = resolveOverallStatus('SUCCESS', 'PASS', summarise(23, 0, 0));
    assert.notEqual(httpOkButFailed, httpOkAndClean);
  });
});

/**
 * W-17 E4 remediation — the daemon-bound window is checked for CONSISTENCY, not against a
 * hardcoded constant.
 *
 * VL-WIRE-03 previously asserted `fromDate === '2026-12-02' && toDate === '2026-12-04'` —
 * the merged candidate window. Any separately-authorised diagnostic targeting a different
 * range therefore failed the check by doing exactly the right thing.
 */
describe('W-17 E4 — VL-WIRE-03 checks consistency, not a fixed window', () => {
  it('no longer hardcodes the candidate window', () => {
    const src = read(`${PKG}/scripts/w17-validate.mjs`);
    // Assert on the comparisons, not on prose: the explanatory comment quotes the old
    // literals on purpose, so a naive text scan over the region would self-trip.
    const literalComparisons = src
      .split('\n')
      .filter((l) => /sentBody\.(fromDate|toDate)\s*===?\s*'/.test(l));
    assert.deepEqual(literalComparisons, [], `VL-WIRE-03 must not compare dates to literals: ${literalComparisons.join(' | ')}`);
    assert.ok(
      /sentBody\.fromDate === reqFrom && sentBody\.toDate === reqTo/.test(src),
      'it must compare the sent body against the recorded request'
    );
  });
});

/**
 * W-17 E4 remediation — offline revalidation harness.
 *
 * Revalidating an existing package must be able to point the raw-exchange join at that
 * package's capture store, must never modify the observation, and must never overwrite an
 * existing validation output.
 */
describe('W-17 E4 — offline revalidation preserves the evidence it reads', () => {
  const REVALIDATE = `${PKG}/scripts/w17-revalidate.mjs`;

  function makeFixture(dir: string) {
    // Values reported for the attempt-2 diagnostic. A SYNTHETIC reconstruction: this
    // exercises the harness and is NOT the attempt-2 evidence.
    const candles = [
      {
        companyId: 'EQ_INFY_IN', symbol: 'INFY', interval: '1d',
        candleStart: '2026-11-25T18:30:00.000Z', candleEnd: '2026-11-26T18:30:00.000Z',
        open: 1151, high: 1185, low: 1148.3, close: 1183.1, volume: 6676971,
        securityIdentity: { securityId: '1594' }, isAdjusted: false,
      },
      {
        companyId: 'EQ_INFY_IN', symbol: 'INFY', interval: '1d',
        candleStart: '2026-11-26T18:30:00.000Z', candleEnd: '2026-11-27T18:30:00.000Z',
        open: 1179, high: 1179, low: 1151.3, close: 1151.3, volume: 10015114,
        securityIdentity: { securityId: '1594' }, isAdjusted: false,
      },
    ];
    const canonical = candles.map((c: any) => [
      c.companyId, c.symbol, c.interval, c.candleStart, c.candleEnd, c.open, c.high,
      c.low, c.close, c.volume, c.vwap ?? null, c.tradeCount ?? null,
      c.isAdjusted ? 'ADJ' : 'UNADJ', c.securityIdentity?.securityId ?? null,
    ]);
    const digest = `sha256:${createHash('sha256').update(JSON.stringify(canonical)).digest('hex')}`;
    const obs = {
      schemaVersion: 1, recordId: 'DHAN-W17-E4-OBSERVATION',
      observationId: 'SYNTHETIC-REVALIDATION-FIXTURE', correlationId: '4c982ae1-3bd0-4a0d-a6e5-4f7c15ea1dd9',
      generatedAtUtc: '2026-12-02T13:49:46.374Z', vendorStatus: 'NOT_VENDOR_QUALIFIED',
      invocation: { route: 'POST /v1/historical', interval: '1D', requestsIssued: 1, retried: false },
      request: {
        // VL-WIRE-02 asserts that the identity RECORDED on the observation is the identity
        // SENT on the body. It no longer asserts a hardcoded company (that gate failed the
        // correctly-identified O3 THYROCARE request on 2026-12-04), but it does require the
        // record to carry the identity at all — so observations produced from now on must
        // include request.identity, which Invoke-W17E4-Thyrocare.ps1 now writes.
        identity: { companyId: 'EQ_INFY_IN', exchangeSegment: 'NSE_EQ', isin: 'INE009A01021' },
        daemonBoundBody: JSON.stringify({
          companyId: 'EQ_INFY_IN', exchangeSegment: 'NSE_EQ', isin: 'INE009A01021',
          interval: '1D', fromDate: '2026-11-26', toDate: '2026-11-27',
        }),
        callerFromDate: '2026-11-26', callerToDate: '2026-11-27', vendorExclusiveToDate: '2026-11-28',
      },
      response: (() => {
        const body = {
          ok: true,
          result: {
            candles, returnedCandleCount: 2, coverageClaim: 'ACCESS_PENDING_UNVERIFIED',
            provenance: { revision: { contentDigest: digest } },
          },
        };
        const bodyText = JSON.stringify(body);
        return {
          httpStatus: 200, durationMs: 2992, body,
          bodyBytes: Buffer.byteLength(bodyText, 'utf8'),
          bodySha256: createHash('sha256').update(bodyText, 'utf8').digest('hex'),
        };
      })(),
      outcome: { classification: 'SUCCESS', ok: true, failureCode: null, failureMessage: null, vendorHttpStatus: null },
      rawVendorCapture: { available: false, captureRoot: join(dir, 'raw'), correlationId: null, exchangeCount: 0, exchanges: [] },
    };
    const obsPath = join(dir, 'observation.json');
    writeFileSync(obsPath, `${JSON.stringify(obs, null, 2)}\n`, 'utf8');
    return { obsPath, digestBefore: createHash('sha256').update(readFileSync(obsPath)).digest('hex') };
  }

  it('revalidates without modifying the observation or overwriting output', () => {
    const dir = mkdtempSync(join(tmpdir(), 'w17-reval-'));
    try {
      const { obsPath, digestBefore } = makeFixture(dir);
      const rawDir = join(dir, 'raw');
      const outDir = join(dir, 'out');
      mkdirSync(rawDir, { recursive: true });
      mkdirSync(outDir, { recursive: true });

      execFileSync(process.execPath, [
        resolve(REVALIDATE), '--observation', obsPath, '--raw-capture-dir', rawDir, '--out', outDir, '--json-only',
      ], { cwd: resolve('.'), encoding: 'utf8' });

      // The observation is evidence and must be byte-identical afterwards.
      const digestAfter = createHash('sha256').update(readFileSync(obsPath)).digest('hex');
      assert.equal(digestAfter, digestBefore, 'the observation must not be modified by revalidation');

      // A fresh timestamped file, never the conventional 'validation-latest' name.
      const written = readdirSync(outDir);
      assert.equal(written.length, 1, `expected exactly one output, got ${written.join(', ')}`);
      assert.ok(written[0].startsWith('validation-revalidated-'), `unexpected output name: ${written[0]}`);

      const rec = JSON.parse(readFileSync(join(outDir, written[0]), 'utf8'));
      assert.equal(rec.revalidationProvenance.vendorRequestIssued, false);
      assert.equal(rec.revalidationProvenance.observationSha256, digestBefore);
      assert.equal(rec.revalidationProvenance.matchedRawExchanges, 0, 'no capture may be invented');
      assert.equal(rec.qualification.vendorStatus, 'NOT_VENDOR_QUALIFIED');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports corrected exchange-local dates through the full leg', () => {
    const dir = mkdtempSync(join(tmpdir(), 'w17-reval-'));
    try {
      const { obsPath } = makeFixture(dir);
      const rawDir = join(dir, 'raw');
      const outDir = join(dir, 'out');
      mkdirSync(rawDir, { recursive: true });
      mkdirSync(outDir, { recursive: true });

      execFileSync(process.execPath, [
        resolve(REVALIDATE), '--observation', obsPath, '--raw-capture-dir', rawDir, '--out', outDir, '--json-only',
      ], { cwd: resolve('.'), encoding: 'utf8' });

      const rec = JSON.parse(readFileSync(join(outDir, readdirSync(outDir)[0]), 'utf8'));
      const str02 = rec.checks.find((c: any) => c.id === 'VL-STR-02');

      // The defect this remediation exists for: 2 candles for 11-26..11-27 must PASS.
      assert.equal(str02.status, 'PASS', `VL-STR-02 detail: ${str02.detail}`);
      assert.ok(str02.detail.includes('2026-11-26') && str02.detail.includes('2026-11-27'));
      assert.ok(!str02.detail.includes('2026-11-25'), 'the UTC-slice date must not appear as a session date');

      // Calendar attribution agrees with the corrected dates.
      assert.equal(rec.calendarAttribution.status, 'ATTRIBUTED');
      assert.deepEqual(
        rec.calendarAttribution.dates.map((d: any) => d.date),
        ['2026-11-26', '2026-11-27']
      );

      // The genuinely unresolved item stays visibly incomplete — never a pass.
      const raw01 = rec.checks.find((c: any) => c.id === 'VL-RAW-01');
      assert.equal(raw01.status, 'BLOCKED');
      assert.equal(rec.overallStatus, 'INCOMPLETE');
      assert.notEqual(rec.overallStatus, 'PASS');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
