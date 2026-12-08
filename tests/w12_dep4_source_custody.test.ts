/**
 * W12 DEP-4 — source custody registration, and the decisions it must not disturb.
 *
 * Pins the registration in `evidence/integration/w12-dep4-source-custody-2026-12-08/`:
 *   - the custody container's digest and the six registered source artifacts,
 *   - the one artifact the container's manifest declares but does not contain (the MCA bulk master),
 *   - the 65-holding filing inventory, and that no filing digest is fabricated.
 *
 * And guards what DEP-4 is not allowed to move: the immutable 2026-11-08 deposition, the three accepted
 * CIN corrections, the four owner-ratified `UNCLASSIFIED` holdings, the 55 `null` sectors, and the frozen
 * 13-sector vocabulary.
 *
 * The deep byte-level verification (recomputing each archive member) lives in the offline verifier beside
 * the registration; this suite pins the same facts without requiring an unzip tool in CI.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { IRR_CANONICAL_SECTOR_NAMES } from '../src/contracts/d05_security_master.js';

const ROOT = process.cwd();
const DIR = resolve(ROOT, 'evidence/integration/w12-dep4-source-custody-2026-12-08');
const CONTAINER = 'evidence/D05-Wave3/D05_Wave3_EQ_Source_and_Evidence_Bundle_2026-11-07.zip';
const OVERLAY = 'evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json';
const DEPOSIT = 'evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json';

const manifest = JSON.parse(readFileSync(resolve(DIR, 'source-custody-manifest.json'), 'utf8'));
const inventory = JSON.parse(readFileSync(resolve(DIR, 'holdings-primary-filing-inventory.json'), 'utf8'));
const overlay = JSON.parse(readFileSync(resolve(ROOT, OVERLAY), 'utf8')).records as Array<{
  nseSymbol: string;
  isin: string;
  irrSectorMapping: { status: string; sector: string | null };
  cinGovernance: Record<string, unknown>;
}>;

const sha256File = (rel: string) => createHash('sha256').update(readFileSync(resolve(ROOT, rel))).digest('hex');

describe('W12 DEP-4 — registered source custody', () => {
  it('DEP4-01: the custody container is the artifact the derived files were built from', () => {
    assert.equal(sha256File(CONTAINER), manifest.custodyContainer.sha256);
    assert.equal(manifest.custodyContainer.sha256, '6332b050132a160e89e5906d131e12535ac1105d4b781330fa63f0e0af1d41f4');
    const derived = JSON.parse(readFileSync(resolve(ROOT, 'evidence/D05-Wave3/derived/manifest.json'), 'utf8'));
    assert.equal(derived.inputs.bundle_zip_sha256, manifest.custodyContainer.sha256);
  });

  it('DEP4-02: six source artifacts are registered, each verified against the bundle manifest', () => {
    assert.equal(manifest.artifacts.length, 6);
    for (const a of manifest.artifacts) {
      assert.match(a.sha256, /^[0-9a-f]{64}$/, `${a.category} sha`);
      assert.equal(a.verifiedAgainstInternalManifest, true, `${a.category} verified`);
      assert.equal(a.manifestDeclaredSha256, a.sha256, `${a.category} matches the bundle's own manifest`);
      assert.ok(a.bytes > 0, `${a.category} bytes`);
      assert.equal(a.custodyLocation, `${CONTAINER} :: ${a.internalPath}`);
    }
  });

  it('DEP4-03: the authoritative source hashes are the ones the derived pipeline consumed', () => {
    const derived = JSON.parse(readFileSync(resolve(ROOT, 'evidence/D05-Wave3/derived/manifest.json'), 'utf8'));
    const byPath = new Map(manifest.artifacts.map((a: { internalPath: string; sha256: string }) => [a.internalPath, a.sha256]));
    assert.equal(byPath.get('01_source_material/NSE/EQUITY_L(1).csv'), derived.inputs.nse_equity_l_sha256);
    assert.equal(
      byPath.get('01_source_material/BSE/BSE_ACTIVE_EQUITY_CLEANED.csv'),
      derived.inputs.bse_active_equity_cleaned_sha256,
    );
  });

  it('DEP4-04: the MCA bulk master is declared by the bundle manifest and is genuinely absent', () => {
    assert.equal(manifest.absent.length, 1);
    const absent = manifest.absent[0];
    assert.equal(absent.category, 'MCA_COMPANY_MASTER');
    assert.equal(absent.internalPath, '01_source_material/MCA/company_master_data_2026-11-07.zip');
    assert.equal(absent.manifestDeclaredSha256, 'd3853a0dc66a218836a5ee5bc7a3ac397f1c4a0963f44a880b9fccf9e92e440c');
    assert.equal(absent.status, 'ABSENT_FROM_BUNDLE');
    assert.equal(absent.blockingClass, 'LICENSED_SOURCE_NOT_CUSTODIED');
    // The bundle carries no MCA directory at all — the gap is not an extraction artifact of this task.
    assert.equal(existsSync(resolve(ROOT, 'evidence/D05-Wave3/01_source_material/MCA')), false);
  });
});

describe('W12 DEP-4 — the 65-holding filing inventory', () => {
  it('DEP4-05: every holding is inventoried once, distinct by ISIN and symbol', () => {
    assert.equal(inventory.holdings.length, 65);
    assert.equal(new Set(inventory.holdings.map((h: { isin: string }) => h.isin)).size, 65);
    assert.equal(new Set(inventory.holdings.map((h: { nseSymbol: string }) => h.nseSymbol)).size, 65);
    assert.equal(inventory.holdings.length, overlay.length);
  });

  it('DEP4-06: the inventory agrees with the governed overlay field for field', () => {
    const bySymbol = new Map(overlay.map((r) => [r.nseSymbol, r]));
    for (const h of inventory.holdings as Array<Record<string, string | null>>) {
      const r = bySymbol.get(h.nseSymbol as string);
      assert.ok(r, `${h.nseSymbol} present in the overlay`);
      const g = r!.cinGovernance as Record<string, unknown>;
      assert.equal(h.isin, r!.isin, `${h.nseSymbol} isin`);
      for (const field of ['primaryFilingSource', 'primaryFilingType', 'primaryFilingDate', 'primaryFilingUrl', 'localEvidenceCustody', 'primaryFilingPdfSha256']) {
        assert.equal(h[field], g[field], `${h.nseSymbol}.${field}`);
      }
    }
    assert.equal(inventory.sourceOfTruthSha256, sha256File(OVERLAY));
  });

  it('DEP4-07: no filing digest was fabricated — 0 of 65 before and after', () => {
    assert.equal(inventory.before.primaryFilingPdfSha256NonNull, 0);
    assert.equal(inventory.after.primaryFilingPdfSha256NonNull, 0);
    for (const h of inventory.holdings as Array<Record<string, string | null>>) {
      assert.equal(h.primaryFilingPdfSha256, null, `${h.nseSymbol} must not carry an inferred filing hash`);
      assert.equal(h.custodyStatus, 'EXPECTED_NOT_CUSTODIED');
      assert.match(String(h.primaryFilingUrl), /^https:\/\//, `${h.nseSymbol} declares its expected document`);
    }
    // The overlay itself still reports zero custodied filing PDFs.
    for (const r of overlay) assert.equal((r.cinGovernance as Record<string, unknown>).primaryFilingPdfSha256, null);
  });

  it('DEP4-08: the registration directory holds no evidence bytes and no PDF', () => {
    const files = readdirSync(DIR).sort();
    assert.deepEqual(files, [
      'README.md',
      'holdings-primary-filing-inventory.json',
      'source-custody-manifest.json',
      'verify-w12-dep4-source-custody.mjs',
    ]);
  });
});

describe('W12 DEP-4 — what the registration must not move', () => {
  it('DEP4-09: the 2026-11-08 authenticated-universe deposition is byte-immutable', () => {
    assert.equal(sha256File(DEPOSIT), 'b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4');
  });

  it('DEP4-10: the classification census is unchanged — 5 measurable, 4 UNCLASSIFIED, 56 null', () => {
    const status = (s: string) => overlay.filter((r) => r.irrSectorMapping.status === s).length;
    assert.equal(status('OWNER_APPROVED_MAPPING'), 5);
    assert.equal(status('OWNER_APPROVED_UNCLASSIFIED'), 4);
    assert.equal(status('NOT_DECIDED_IN_GROUP1_ODR'), 56);
    const unclassified = overlay
      .filter((r) => r.irrSectorMapping.status === 'OWNER_APPROVED_UNCLASSIFIED')
      .map((r) => r.nseSymbol)
      .sort();
    assert.deepEqual(unclassified, ['ECOSMOBLTY', 'GATEWAY', 'GPPL', 'IGIL']);
    for (const r of overlay.filter((x) => x.irrSectorMapping.status === 'NOT_DECIDED_IN_GROUP1_ODR')) {
      assert.equal(r.irrSectorMapping.sector, null, `${r.nseSymbol} stays null`);
    }
  });

  it('DEP4-11: the 13-sector vocabulary is still frozen and still excludes Services', () => {
    assert.equal(IRR_CANONICAL_SECTOR_NAMES.length, 13);
    assert.equal((IRR_CANONICAL_SECTOR_NAMES as readonly string[]).includes('Services'), false);
  });
});
