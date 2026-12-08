#!/usr/bin/env node
/**
 * W12 DEP-4 — source-custody verifier (offline, read-only).
 *
 * Proves the registration in this directory against the bytes that are actually in the repository:
 *   - the custody container's own digest and size,
 *   - every registered member's SHA-256, recomputed from the archive and cross-checked against the
 *     bundle's own SHA256SUMS.txt,
 *   - that the one artifact the bundle's manifest declares but does not contain is still absent,
 *   - that the 65-holding filing inventory still agrees with the governed overlay field for field,
 *   - that no filing-PDF digest was invented (all 65 remain null).
 *
 * No network. No writes. Reads tracked files only. Exit 0 = all checks passed.
 *
 * Usage: node evidence/integration/w12-dep4-source-custody-2026-12-08/verify-w12-dep4-source-custody.mjs
 */
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..', '..');
const read = (rel) => readFileSync(resolve(ROOT, rel));
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

let passed = 0;
const failures = [];
const check = (id, ok, detail) => {
  if (ok) {
    passed += 1;
    console.log(`PASS  ${id}  ${detail}`);
  } else {
    failures.push(`${id} ${detail}`);
    console.log(`FAIL  ${id}  ${detail}`);
  }
};

const manifest = JSON.parse(readFileSync(resolve(HERE, 'source-custody-manifest.json'), 'utf8'));
const inventory = JSON.parse(readFileSync(resolve(HERE, 'holdings-primary-filing-inventory.json'), 'utf8'));
const OVERLAY = 'evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json';
const overlay = JSON.parse(read(OVERLAY).toString('utf8')).records;

check('V01', manifest.schema === 'IPD_W12_DEP4_SOURCE_CUSTODY_V1' && manifest.task.startsWith('DEP-4'), 'manifest schema and task');
check('V02', inventory.schema === 'IPD_W12_DEP4_HOLDINGS_FILING_INVENTORY_V1', 'inventory schema');

/* ---- the custody container ---- */
const bundleRel = manifest.custodyContainer.path;
const bundleAbs = resolve(ROOT, bundleRel);
const bundleBytes = readFileSync(bundleAbs);
check('V03', sha256(bundleBytes) === manifest.custodyContainer.sha256, `container digest matches the registration (${manifest.custodyContainer.sha256.slice(0, 12)}…)`);
check('V04', statSync(bundleAbs).size === manifest.custodyContainer.bytes, `container size matches (${manifest.custodyContainer.bytes} bytes)`);

const member = (p) => execFileSync('unzip', ['-p', bundleAbs, p], { maxBuffer: 1 << 30 });
const listing = execFileSync('unzip', ['-Z1', bundleAbs], { maxBuffer: 1 << 28 }).toString('utf8').split('\n').filter(Boolean);

const sumsText = member('SHA256SUMS.txt').toString('utf8');
const declared = new Map();
for (const line of sumsText.split('\n').filter(Boolean)) {
  const m = line.match(/^([0-9a-f]{64})\s{2}(.+)$/);
  if (m) declared.set(m[2].trim(), m[1]);
}
check('V05', declared.size === manifest.custodyContainer.internalManifestEntries, `bundle manifest declares ${declared.size} entries, registration records ${manifest.custodyContainer.internalManifestEntries}`);

/* ---- every registered member ---- */
for (const [i, a] of manifest.artifacts.entries()) {
  const id = `V06.${i + 1}`;
  let bytes;
  try {
    bytes = member(a.internalPath);
  } catch {
    check(id, false, `${a.internalPath} cannot be read from the container`);
    continue;
  }
  const computed = sha256(bytes);
  const declaredSha = declared.get(a.internalPath) ?? null;
  check(
    id,
    computed === a.sha256 && bytes.length === a.bytes && declaredSha === computed && a.verifiedAgainstInternalManifest === true,
    `${a.internalPath} — recomputed ${computed.slice(0, 12)}…, registered ${a.sha256.slice(0, 12)}…, bundle manifest ${String(declaredSha).slice(0, 12)}…`,
  );
}

/* ---- the declared-but-absent artifact ---- */
const absentEntry = manifest.absent[0];
check('V07', manifest.absent.length === 1 && absentEntry.category === 'MCA_COMPANY_MASTER', 'exactly one artifact is recorded as absent, and it is the MCA bulk master');
check('V08', absentEntry.manifestDeclaredSha256 === declared.get(absentEntry.internalPath), 'the absent artifact carries the digest the bundle manifest declares for it');
check('V09', !listing.some((p) => p.includes('company_master_data')) && !listing.some((p) => p.startsWith('01_source_material/MCA/')), 'the MCA artifact is still absent from the archive (no member matches)');

/* ---- the per-holding inventory ---- */
check('V10', overlay.length === 65 && inventory.holdings.length === 65, `inventory covers ${inventory.holdings.length} holdings and the overlay declares ${overlay.length}`);
check('V11', new Set(inventory.holdings.map((h) => h.isin)).size === 65 && new Set(inventory.holdings.map((h) => h.nseSymbol)).size === 65, 'every holding is distinct by ISIN and by symbol');

const bySymbol = new Map(overlay.map((r) => [r.nseSymbol, r]));
let mismatched = 0;
for (const h of inventory.holdings) {
  const r = bySymbol.get(h.nseSymbol);
  const same =
    r !== undefined &&
    r.isin === h.isin &&
    r.cinGovernance.primaryFilingSource === h.primaryFilingSource &&
    r.cinGovernance.primaryFilingType === h.primaryFilingType &&
    r.cinGovernance.primaryFilingDate === h.primaryFilingDate &&
    r.cinGovernance.primaryFilingUrl === h.primaryFilingUrl &&
    r.cinGovernance.localEvidenceCustody === h.localEvidenceCustody;
  if (!same) mismatched += 1;
}
check('V12', mismatched === 0, `inventory agrees with the governed overlay field for field (${mismatched} mismatches)`);
check('V13', inventory.sourceOfTruthSha256 === sha256(read(OVERLAY)), 'inventory pins the overlay it was derived from');

const declaredUrls = inventory.holdings.filter((h) => typeof h.primaryFilingUrl === 'string' && h.primaryFilingUrl.length > 0).length;
check('V14', declaredUrls === 65, `every holding declares the document that would satisfy it (${declaredUrls}/65)`);
check('V15', inventory.holdings.every((h) => h.primaryFilingPdfSha256 === null), 'no filing-PDF digest is recorded for any holding — none was acquired, and none was inferred');
check('V16', inventory.before.primaryFilingPdfSha256NonNull === 0 && inventory.after.primaryFilingPdfSha256NonNull === 0, 'before/after filing-PDF custody is 0 of 65, unchanged by this registration');
check('V17', inventory.holdings.every((h) => h.custodyStatus === 'EXPECTED_NOT_CUSTODIED'), 'every holding is recorded as expected-but-not-custodied, none as satisfied');

const sourceSum = Object.values(inventory.summary.byFilingSource).reduce((a, b) => a + b, 0);
const custodySum = Object.values(inventory.summary.byDeclaredLocalCustodyState).reduce((a, b) => a + b, 0);
check('V18', sourceSum === 65 && custodySum === 65, `inventory summaries partition the 65 (sources ${sourceSum}, custody states ${custodySum})`);

/* ---- no stray evidence was added ---- */
const here = readdirSync(HERE).sort();
const expected = ['README.md', 'holdings-primary-filing-inventory.json', 'source-custody-manifest.json', 'verify-w12-dep4-source-custody.mjs'];
check('V19', here.every((f) => expected.includes(f)), `the custody directory contains only the registration (${here.join(', ')})`);
check('V20', !here.some((f) => f.toLowerCase().endsWith('.pdf')), 'no filing PDF was placed in the custody directory');

console.log('');
console.log(`${passed} checks executed, ${passed - failures.length} passed, ${failures.length} failed.`);
if (failures.length > 0) {
  for (const f of failures) console.log(`  ${f}`);
  process.exit(1);
}
console.log('ALL CHECKS PASSED');
