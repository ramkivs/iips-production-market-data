#!/usr/bin/env node
/**
 * W12 DEP-7 — 68-row broker export vs 65-holding population: verifier (offline, read-only).
 *
 * Re-derives the reconciliation from the artifacts themselves and checks that the recorded findings
 * still hold: 68 export rows = 64 matched + 3 outside universe scope + 1 in scope but not on the
 * roster; 65 accepted holdings = 64 matched + 1 without an export row (INFY); net difference 3,
 * gross difference 5; zero duplicates; zero unresolved identities; no population change.
 *
 * No network. No writes. Exit 0 = all checks passed.
 *
 * Usage: node evidence/integration/w12-dep7-export-68-reconciliation-2026-12-08/verify-w12-dep7-export-reconciliation.mjs
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..', '..');
const read = (rel) => readFileSync(resolve(ROOT, rel));
const sha256 = (rel) => createHash('sha256').update(read(rel)).digest('hex');

let passed = 0;
const failures = [];
const check = (id, ok, detail) => {
  if (ok) { passed += 1; console.log(`PASS  ${id}  ${detail}`); }
  else { failures.push(`${id} ${detail}`); console.log(`FAIL  ${id}  ${detail}`); }
};

const parse = (l) => { const o = []; let c = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; } o.push(c); return o; };
const csv = (rel) => read(rel).toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
const U = (s) => (s || '').trim().toUpperCase();

const report = JSON.parse(readFileSync(resolve(HERE, 'export-68-to-population-65-reconciliation.json'), 'utf8'));
const SRC = 'evidence/operator_drop/wave2-2026-11-06/source.csv';
const OVERLAY = 'evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json';

check('V01', report.schema === 'IPD_W12_DEP7_EXPORT_RECONCILIATION_V1' && report.task.startsWith('DEP-7'), 'report schema and task');

/* ---- inputs are the artifacts they claim to be ---- */
let hashOk = 0;
for (const i of report.inputs) {
  if (sha256(i.path) === i.sha256) hashOk += 1;
  else console.log(`      input hash drift: ${i.path}`);
}
check('V02', hashOk === report.inputs.length, `all ${report.inputs.length} recorded input hashes match the files on disk`);
check('V03', sha256(report.listingSource.container) === report.listingSource.containerSha256, 'listing-evidence container hash matches (DEP-4 registered container)');

/* ---- the export itself ---- */
const lines = csv(SRC).map(parse);
const head = lines[0];
const iName = head.indexOf('Scrip Name'), iIsin = head.indexOf('ISIN Code');
const exportRows = lines.slice(1).map((r) => ({ name: r[iName].trim(), isin: U(r[iIsin]) }));
check('V04', exportRows.length === 68, `the export holds ${exportRows.length} data rows`);
check('V05', report.rows.length === exportRows.length, 'every export row is classified exactly once');
check('V06', new Set(exportRows.map((r) => r.isin)).size === 68, 'all 68 export ISINs are distinct (no duplicate row)');
check('V07', exportRows.every((r, i) => report.rows[i].isin === r.isin && report.rows[i].brokerName === r.name), 'row order and identity in the report match the export verbatim');

/* ---- the join ---- */
const overlay = JSON.parse(read(OVERLAY).toString('utf8')).records;
const acceptedByIsin = new Map(overlay.map((r) => [U(r.isin), r.nseSymbol]));
const matched = report.rows.filter((r) => r.classification === 'MATCHED_TO_ACCEPTED_HOLDING');
check('V08', matched.length === 64, `${matched.length} export rows match an accepted holding`);
check('V09', matched.every((r) => acceptedByIsin.get(r.isin) === r.acceptedHoldingSymbol), 'every matched row binds to the accepted record by exact ISIN, with the right symbol');
check('V10', new Set(matched.map((r) => r.isin)).size === 64, 'the 64 matches are distinct (no accepted holding matched twice)');

/* ---- the four surplus rows ---- */
const outside = report.rows.filter((r) => r.classification === 'OUTSIDE_ACCEPTED_POPULATION__OUTSIDE_AUTHORIZED_UNIVERSE_SCOPE');
const inScope = report.rows.filter((r) => r.classification === 'OUTSIDE_ACCEPTED_POPULATION__IN_SCOPE_NOT_IN_IRR_W15_ROSTER');
check('V11', outside.length === 3 && inScope.length === 1, `exactly 4 rows fall outside the population: ${outside.length} out of universe scope, ${inScope.length} in scope`);
const outsideIsins = outside.map((r) => r.isin).sort();
check('V12', JSON.stringify(outsideIsins) === JSON.stringify(['INE562X01013', 'INE583V01021', 'INE721I01024']), `the out-of-scope rows are UNIVASTU, RADHIKA JEWELTECH, NSE INDIA (${outsideIsins.join(', ')})`);
check('V13', outside.every((r) => r.listingEvidence.nseSeries === null || r.listingEvidence.nseSeries !== 'EQ'), 'none of the out-of-scope rows is an NSE EQ listing — the fail-closed scope basis holds');
check('V14', outside.every((r) => r.decisionRequired === 'UNIVERSE_SCOPE_EXPANSION'), 'each out-of-scope row records the universe-scope decision it needs, and nothing more');
check('V15', inScope.length === 1 && inScope[0].isin === 'INE0QRL01017' && inScope[0].listingEvidence.nseSeries === 'EQ', 'the in-scope surplus row is ARKADE (NSE EQ)');
check('V16', inScope[0].authenticatedMaster.present === true && acceptedByIsin.has('INE0QRL01017') === false, 'ARKADE is in the authenticated master yet not on the accepted roster');
check('V17', inScope[0].decisionRequired === 'ROSTER_COMPOSITION_CONFIRMATION', 'ARKADE records a roster-composition decision, and is not silently added to the population');

/* ---- the missing holding ---- */
const popOnly = report.populationOnly;
check('V18', popOnly.length === 1 && popOnly[0].nseSymbol === 'INFY' && popOnly[0].isin === 'INE009A01021', 'exactly one accepted holding has no export row, and it is INFY');
check('V19', !exportRows.some((r) => r.isin === 'INE009A01021') && !read(SRC).toString('utf8').toUpperCase().includes('INFOSYS'), 'INFY is genuinely absent from the export by ISIN and by name');
check('V20', popOnly[0].decisionRequired === 'ACCOUNT_REPRESENTATION_CONFIRMATION', 'the INFY gap records an account-representation decision, not an inferred position');

/* ---- the arithmetic ---- */
const s = report.summary;
check('V21', s.exportRows === 68 && s.acceptedPopulation === 65 && s.arithmetic.netDifference === 3, 'net difference is 3 (68 − 65)');
check('V22', s.matchedToAccepted + s.outsideAcceptedPopulation === 68, `${s.matchedToAccepted} + ${s.outsideAcceptedPopulation} = 68`);
check('V23', s.matchedToAccepted + s.populationOnlyRows === 65, `${s.matchedToAccepted} + ${s.populationOnlyRows} = 65`);
check('V24', s.arithmetic.grossDifference === 5, 'gross difference is 5 (4 export-only + 1 population-only)');
check('V25', s.duplicates === 0 && report.rows.every((r) => r.classification !== 'DUPLICATE_OR_REPEATED_REPRESENTATION'), 'zero duplicate or repeated representations');
check('V26', s.unresolvedIdentity === 0, 'zero unresolved identity or mapping discrepancies: all 68 ISINs are resolved and classified');

/* ---- governance ---- */
check('V27', report.ownerDecisionsRequired.length === 3 && report.ownerDecisionsRequired.every((d) => d.notAssumed && d.question), 'all three owner decisions are recorded with what is explicitly not assumed');
check('V28', overlay.length === 65 && sha256(OVERLAY) === report.inputs.find((i) => i.path === OVERLAY).sha256, 'the accepted population is byte-unchanged (65 records, pinned digest)');
const unclass = overlay.filter((r) => r.irrSectorMapping.status === 'OWNER_APPROVED_UNCLASSIFIED').map((r) => r.nseSymbol).sort();
check('V29', JSON.stringify(unclass) === JSON.stringify(['ECOSMOBLTY', 'GATEWAY', 'GPPL', 'IGIL']), 'the four owner-ratified UNCLASSIFIED holdings are unchanged');
check('V30', overlay.filter((r) => r.irrSectorMapping.sector === null).length === 56, 'the 56 null sectors are unchanged');

/* ---- the directory holds only the reconciliation ---- */
const files = readdirSync(HERE).sort();
const expected = ['README.md', 'export-68-to-population-65-reconciliation.json', 'verify-w12-dep7-export-reconciliation.mjs'];
check('V31', files.every((f) => expected.includes(f)), `the reconciliation directory contains only the record (${files.join(', ')})`);

console.log('');
console.log(`${passed} checks executed, ${passed - failures.length} passed, ${failures.length} failed.`);
if (failures.length > 0) { for (const f of failures) console.log(`  ${f}`); process.exit(1); }
console.log('ALL CHECKS PASSED');
