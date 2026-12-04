import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

/**
 * W-17 E4 O3 — Thyrocare execution readiness.
 *
 * These tests guard the four gaps that were open after PR #253:
 *   1. calendar manifest drift (request-manifest.json pinned to .5)
 *   2. stale target identity (target-identity.json carried an pre-#253 body template)
 *   3. missing parameterised execution script
 *   4. no executable comparison against the frozen expectations
 *
 * They assert ARTIFACTS and CONTRACTS, not the implementation's own output.
 */

const ROOT = resolve(process.cwd());
const readJson = (p: string) => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8'));
const readText = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const MANIFEST = 'evidence/dhan-w17-e4/request-manifest.json';
const IDENTITY = 'evidence/dhan-w17-e4/target-identity.json';
const SCRIPT_DIR = 'evidence/dhan-w17-e4/scripts/thyrocare';
const EXEC = `${SCRIPT_DIR}/Invoke-W17E4-Thyrocare.ps1`;
const COMPARE = `${SCRIPT_DIR}/w17-thyrocare-compare.mjs`;
const FROZEN = 'evidence/dhan-w17-e4/corporate-actions/thyrocare-bonus-2025-11-28-frozen-expectations.json';
const CALENDAR_7 = 'calendars/ipd-equity-2026.v2026-12-03.7.json';

// ── Gap 1: calendar manifest drift ──────────────────────────────────────────────────────────

describe('O3-GAP-1: request manifest points at the current calendar', () => {
  const manifest = readJson(MANIFEST);

  it('calendarPath resolves to the .7 snapshot, which exists', () => {
    assert.equal(manifest.calendarAssessment.calendarPath, CALENDAR_7);
    assert.ok(existsSync(resolve(ROOT, manifest.calendarAssessment.calendarPath)), 'referenced calendar must exist');
  });

  it('calendarVersion matches the path', () => {
    assert.equal(manifest.calendarAssessment.calendarVersion, '2026-12-03.7');
  });

  it('the repoint is recorded with its reason rather than performed silently', () => {
    const rp = manifest.calendarAssessment.calendarRepoint;
    assert.ok(rp, 'calendarRepoint record must exist');
    assert.equal(rp.fromVersion, '2026-12-01.5');
    assert.equal(rp.toVersion, '2026-12-03.7');
    assert.ok(typeof rp.why === 'string' && rp.why.length > 40);
    assert.equal(rp.noPlanningValueAltered !== undefined, true);
  });

  it('no stale .5 pointer remains as the active calendar reference', () => {
    assert.notEqual(manifest.calendarAssessment.calendarPath, 'calendars/ipd-equity-2026.v2026-12-01.5.json');
    assert.notEqual(manifest.calendarAssessment.calendarVersion, '2026-12-01.5');
  });

  it('the .7 calendar actually covers the Thyrocare window', () => {
    const cal = readJson(CALENDAR_7);
    const nse = (cal.days as Array<{ exchange: string; date: string; status: string }>)
      .filter((d) => d.exchange === 'NSE' && d.date >= '2025-11-14' && d.date <= '2025-12-12');
    const open = nse.filter((d) => d.status === 'OPEN');
    assert.equal(open.length, 21, 'the .7 snapshot must carry 21 open sessions in the O3 window');
  });
});

// ── Gap 2: target identity ──────────────────────────────────────────────────────────────────

describe('O3-GAP-2: target identity reflects the corrected contract and keeps both instruments', () => {
  const identity = readJson(IDENTITY);

  it('declares both THYROCARE and INFY_CONTROL', () => {
    assert.ok(identity.targets, 'targets block must exist');
    assert.deepEqual(Object.keys(identity.targets).sort(), ['INFY_CONTROL', 'THYROCARE']);
  });

  it('THYROCARE identity matches the governed registry and the scrip master', () => {
    const t = identity.targets.THYROCARE;
    assert.equal(t.companyId, 'EQ_THYROCARE_IN');
    assert.equal(t.exchangeSegment, 'NSE_EQ');
    assert.equal(t.isin, 'INE594H01019');
    assert.equal(t.dhanSecurityId, '17032');
    assert.equal(t.window.callerFromDate, '2025-11-14');
    assert.equal(t.window.callerToDate, '2025-12-12');
    assert.equal(t.window.vendorExclusiveToDate, '2025-12-13');
    assert.equal(t.window.expectedBars, 21);
  });

  it('INFY_CONTROL identity is preserved and shares the same window', () => {
    const c = identity.targets.INFY_CONTROL;
    assert.equal(c.companyId, 'EQ_INFY_IN');
    assert.equal(c.isin, 'INE009A01021');
    assert.equal(c.dhanSecurityId, '1594');
    assert.equal(c.window.callerFromDate, identity.targets.THYROCARE.window.callerFromDate);
    assert.equal(c.window.callerToDate, identity.targets.THYROCARE.window.callerToDate);
    assert.equal(c.window.vendorExclusiveToDate, identity.targets.THYROCARE.window.vendorExclusiveToDate);
  });

  it('both identities are corroborated by the Dhan scrip master', () => {
    const csv = readText('evidence/dhan-p7/source/api-scrip-master-detailed.csv');
    assert.ok(csv.includes('17032,INE594H01019'), 'NSE scrip 17032 / INE594H01019 must appear in the master');
    assert.ok(csv.includes('1594,INE009A01021'), 'NSE scrip 1594 / INE009A01021 must appear in the master');
  });

  it('the live body template carries expiryCode and no interval', () => {
    const body = identity.wireShape.observedBodyTemplate as string;
    assert.ok(body.includes('"expiryCode":0'), 'template must carry expiryCode');
    assert.ok(!body.includes('"interval"'), 'template must NOT carry interval');
  });

  it('the documented field set is declared exactly', () => {
    assert.deepEqual(
      [...identity.wireShape.documentedFieldSet].sort(),
      ['exchangeSegment', 'expiryCode', 'fromDate', 'instrument', 'securityId', 'toDate']
    );
    assert.ok(identity.wireShape.fieldsDeliberatelyAbsent.interval);
  });

  it('the pre-correction template is retained as a superseded record, not deleted', () => {
    assert.equal(identity.target.companyId, 'EQ_INFY_IN', 'legacy target block preserved for w17-execute/preflight');
    assert.ok(identity.target.supersededBodyTemplate, 'superseded marker must be recorded');
    assert.ok(identity.target.supersededBodyTemplate.whatChanged.includes('expiryCode'));
  });

  it('the request budget is exactly two historical requests', () => {
    assert.equal(identity.requestBudget.historicalRequests, 2);
    assert.equal(identity.requestBudget.thyrocare, 1);
    assert.equal(identity.requestBudget.infyControl, 1);
  });

  it('records that no vendor activity has occurred', () => {
    assert.equal(identity.noVendorActivityByThisRecord.liveRequestPerformed, false);
    assert.equal(identity.noVendorActivityByThisRecord.quotaConsumed, 0);
  });
});

// ── Gap 3: execution script ────────────────────────────────────────────────────────────────

describe('O3-GAP-3: parameterised execution script exists and supports both targets', () => {
  it('the script file exists', () => {
    assert.ok(existsSync(resolve(ROOT, EXEC)), `${EXEC} must exist`);
  });

  const src = existsSync(resolve(ROOT, EXEC)) ? readText(EXEC) : '';

  it('accepts THYROCARE and INFY_CONTROL as the only targets', () => {
    assert.ok(src.includes("ValidateSet('THYROCARE', 'INFY_CONTROL')"), 'ValidateSet must restrict the target vocabulary');
  });

  it('carries the Thyrocare identity and 2025 window', () => {
    assert.ok(src.includes("'EQ_THYROCARE_IN'"));
    assert.ok(src.includes("'INE594H01019'"));
    assert.ok(src.includes("'17032'"));
    assert.ok(src.includes("'2025-11-14'"));
    assert.ok(src.includes("'2025-12-12'"));
    assert.ok(src.includes("'2025-12-13'"), 'vendor-exclusive end must be explicit');
  });

  it('carries the INFY control identity in the same window', () => {
    assert.ok(src.includes("'EQ_INFY_IN'"));
    assert.ok(src.includes("'INE009A01021'"));
    assert.ok(src.includes("'1594'"));
  });

  it('enforces one-shot per package with a marker written before the request', () => {
    assert.ok(src.includes('LIVE_REQUEST_ATTEMPTED.txt'));
    const markerIdx = src.indexOf('marker written');
    const requestIdx = src.indexOf('06-request-sent');
    assert.ok(markerIdx > 0 && requestIdx > markerIdx, 'marker must be written before the request step');
  });

  it('issues exactly one request and never retries', () => {
    assert.ok(src.includes('requestsIssued    = 1'));
    assert.ok(src.includes('retried           = $false'));
  });

  it('refuses non-daily intervals before any transport', () => {
    assert.ok(src.includes("if ($Interval -ne '1D')"));
    assert.ok(src.includes('/charts/intraday'), 'the refusal must name the unimplemented endpoint');
  });

  it('never reads or logs credential material', () => {
    assert.ok(!/access-token/i.test(src), 'script must not touch the vendor access token');
    assert.ok(!/DPAPI|secret/i.test(src));
  });

  it('does not substitute an instrument or window implicitly', () => {
    // The two targets are the only identities present, and the window is frozen in the table.
    const identityHits = src.match(/'EQ_[A-Z_]+_IN'/g) ?? [];
    assert.deepEqual([...new Set(identityHits)].sort(), ["'EQ_INFY_IN'", "'EQ_THYROCARE_IN'"]);
  });
});

// ── Gap 4: comparison procedure ────────────────────────────────────────────────────────────

describe('O3-GAP-4: executable comparison against frozen expectations', () => {
  it('the comparison script exists', () => {
    assert.ok(existsSync(resolve(ROOT, COMPARE)), `${COMPARE} must exist`);
  });

  const src = existsSync(resolve(ROOT, COMPARE)) ? readText(COMPARE) : '';

  it('reads the frozen expectations rather than restating the factor', () => {
    assert.ok(src.includes('thyrocare-bonus-2025-11-28-frozen-expectations.json'));
    assert.ok(src.includes('d04Factor'));
  });

  it('keeps the bonus ratio separate from the D04 factor', () => {
    // The earlier error in this work item was conflating 1/factor with the unadjusted centre.
    assert.ok(src.includes('SHARE_RATIO = 3'), 'the bonus share ratio must be its own constant');
    assert.ok(src.includes('rawCentre = 1 / shareRatio'));
  });

  it('classifies both raw and adjusted shapes, and refuses to guess otherwise', () => {
    assert.ok(src.includes('VENDOR_SERVES_RAW'));
    assert.ok(src.includes('VENDOR_SERVES_ADJUSTED'));
    assert.ok(src.includes('INDETERMINATE'));
  });

  it('reports missing, duplicate and unexpected bars', () => {
    assert.ok(src.includes('missing'));
    assert.ok(src.includes('duplicates'));
    assert.ok(src.includes('unexpected'));
  });

  it('never upgrades the disposition on a successful comparison', () => {
    assert.ok(src.includes("disposition: 'NOT_VENDOR_QUALIFIED'"));
  });

  it('has a passing selftest', async () => {
    const { execFileSync } = await import('node:child_process');
    const out = execFileSync(process.execPath, [resolve(ROOT, COMPARE), '--selftest'], { encoding: 'utf8' });
    assert.ok(out.includes('[selftest] PASS'), `selftest did not pass: ${out}`);
  });
});

// ── The corrected contract must remain intact ──────────────────────────────────────────────

describe('O3 contract invariants: the 11012c2 correction is preserved', () => {
  const dto = readText('src/providers/dhan/dhan_historical_dto.ts');

  it('the daily body still carries expiryCode', () => {
    assert.ok(dto.includes('expiryCode: DHAN_HISTORICAL_EQUITY_EXPIRY_CODE'));
    assert.ok(dto.includes('DHAN_HISTORICAL_EQUITY_EXPIRY_CODE = 0'));
  });

  it('the daily body still omits interval', () => {
    assert.ok(!/^\s*interval:\s*params\.interval,$/m.test(dto), 'builder must not emit interval');
  });

  it('non-daily intervals are still rejected before transport', () => {
    assert.ok(dto.includes("if (request.interval !== '1D')"));
    assert.ok(dto.includes('/charts/intraday'));
  });

  it('the frozen expectations are unmodified', () => {
    const sha = createHash('sha256').update(readFileSync(resolve(ROOT, FROZEN))).digest('hex');
    assert.equal(sha, 'c03acf3c8b6d629713cb1b27e14e923b23f2d7888e2f2f165135be77c62e3221');
  });
});
