/**
 * W12 DEP-7 — 68-row broker export vs the accepted 65-holding population.
 *
 * Pins the reconciliation in `evidence/integration/w12-dep7-export-68-reconciliation-2026-12-08/`:
 * 68 = 64 matched + 3 outside universe scope + 1 in scope but not on the roster; 65 = 64 + INFY;
 * net 3, gross 5; zero duplicates and zero unresolved identities. It also re-derives the join from the
 * export and the overlay, so the recorded findings cannot drift from the artifacts.
 *
 * And it guards that reconciling the export changed nothing: the accepted population, the four
 * owner-ratified `UNCLASSIFIED` holdings, the 56 `null` sectors, the frozen 13-sector vocabulary and the
 * DEP-4 custody registration are all untouched.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { IRR_CANONICAL_SECTOR_NAMES } from '../src/contracts/d05_security_master.js';

const ROOT = process.cwd();
const DIR = resolve(ROOT, 'evidence/integration/w12-dep7-export-68-reconciliation-2026-12-08');
const SRC = 'evidence/operator_drop/wave2-2026-11-06/source.csv';
const OVERLAY = 'evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json';
const D05 = 'evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json';

const parse = (l: string): string[] => {
  const o: string[] = [];
  let c = '';
  let q = false;
  for (let i = 0; i < l.length; i += 1) {
    const ch = l[i];
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch;
  }
  o.push(c);
  return o;
};
const sha256File = (rel: string) => createHash('sha256').update(readFileSync(resolve(ROOT, rel))).digest('hex');

const report = JSON.parse(readFileSync(resolve(DIR, 'export-68-to-population-65-reconciliation.json'), 'utf8'));
const overlay = JSON.parse(readFileSync(resolve(ROOT, OVERLAY), 'utf8')).records as Array<{
  nseSymbol: string;
  isin: string;
  irrSectorMapping: { status: string; sector: string | null };
}>;
const d05 = JSON.parse(readFileSync(resolve(ROOT, D05), 'utf8'));
const d05Records: Array<{ isin: string; nseSymbol: string }> = Array.isArray(d05) ? d05 : d05.records;

const csvLines = readFileSync(resolve(ROOT, SRC), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
const head = parse(csvLines[0]);
const iName = head.indexOf('Scrip Name');
const iIsin = head.indexOf('ISIN Code');
const exportRows = csvLines.slice(1).map((l) => {
  const r = parse(l);
  return { name: r[iName].trim(), isin: r[iIsin].trim().toUpperCase() };
});

describe('W12 DEP-7 — the export and the population', () => {
  it('DEP7-01: the export holds 68 rows with 68 distinct ISINs and 68 distinct names', () => {
    assert.equal(exportRows.length, 68);
    assert.equal(new Set(exportRows.map((r) => r.isin)).size, 68);
    assert.equal(new Set(exportRows.map((r) => r.name.toUpperCase())).size, 68);
    assert.equal(report.rows.length, 68);
    for (const [i, r] of exportRows.entries()) {
      assert.equal(report.rows[i].isin, r.isin, `row ${i + 1} ISIN verbatim`);
      assert.equal(report.rows[i].brokerName, r.name, `row ${i + 1} name verbatim`);
    }
  });

  it('DEP7-02: 64 rows bind to accepted holdings by exact ISIN, with no holding matched twice', () => {
    const byIsin = new Map(overlay.map((r) => [r.isin.toUpperCase(), r.nseSymbol]));
    const matched = report.rows.filter((r: { classification: string }) => r.classification === 'MATCHED_TO_ACCEPTED_HOLDING');
    assert.equal(matched.length, 64);
    assert.equal(new Set(matched.map((r: { isin: string }) => r.isin)).size, 64);
    for (const r of matched) assert.equal(byIsin.get(r.isin), r.acceptedHoldingSymbol, `${r.brokerName} → ${r.acceptedHoldingSymbol}`);
  });

  it('DEP7-03: exactly four rows fall outside the population, and they are the four the evidence identifies', () => {
    const outside = report.rows.filter((r: { classification: string }) => r.classification.startsWith('OUTSIDE_ACCEPTED_POPULATION'));
    assert.equal(outside.length, 4);
    assert.deepEqual(
      outside.map((r: { isin: string }) => r.isin).sort(),
      ['INE0QRL01017', 'INE562X01013', 'INE583V01021', 'INE721I01024'],
    );
    const scope = outside.filter((r: { classification: string }) => r.classification.endsWith('OUTSIDE_AUTHORIZED_UNIVERSE_SCOPE'));
    const roster = outside.filter((r: { classification: string }) => r.classification.endsWith('NOT_IN_IRR_W15_ROSTER'));
    assert.equal(scope.length, 3);
    assert.equal(roster.length, 1);
    assert.equal(roster[0].isin, 'INE0QRL01017');
    // none of the out-of-scope rows is an NSE EQ listing — the fail-closed scope basis
    for (const r of scope) assert.notEqual(r.listingEvidence.nseSeries, 'EQ', `${r.brokerName} must not be NSE EQ`);
  });

  it('DEP7-04: ARKADE is fully identified and in the master, yet not on the roster', () => {
    const arkade = report.rows.find((r: { isin: string }) => r.isin === 'INE0QRL01017');
    assert.equal(arkade.classification, 'OUTSIDE_ACCEPTED_POPULATION__IN_SCOPE_NOT_IN_IRR_W15_ROSTER');
    assert.equal(arkade.listingEvidence.nseSeries, 'EQ');
    assert.equal(arkade.authenticatedMaster.present, true);
    assert.equal(arkade.decisionRequired, 'ROSTER_COMPOSITION_CONFIRMATION');
    // and the master really does carry it
    assert.ok(d05Records.some((r) => r.isin.toUpperCase() === 'INE0QRL01017' && r.nseSymbol === 'ARKADE'));
    // while the accepted population really does not
    assert.equal(overlay.some((r) => r.isin.toUpperCase() === 'INE0QRL01017'), false);
  });

  it('DEP7-05: INFY is the one accepted holding without an export row, absent by ISIN and by name', () => {
    assert.equal(report.populationOnly.length, 1);
    const infy = report.populationOnly[0];
    assert.equal(infy.nseSymbol, 'INFY');
    assert.equal(infy.isin, 'INE009A01021');
    assert.equal(infy.decisionRequired, 'ACCOUNT_REPRESENTATION_CONFIRMATION');
    assert.equal(exportRows.some((r) => r.isin === 'INE009A01021'), false);
    assert.equal(readFileSync(resolve(ROOT, SRC), 'utf8').toUpperCase().includes('INFOSYS'), false);
    assert.ok(overlay.some((r) => r.nseSymbol === 'INFY' && r.isin === 'INE009A01021'));
  });

  it('DEP7-06: the arithmetic is exact — 68 = 64 + 4, 65 = 64 + 1, net 3, gross 5', () => {
    const s = report.summary;
    assert.equal(s.matchedToAccepted, 64);
    assert.equal(s.outsideAcceptedPopulation, 4);
    assert.equal(s.populationOnlyRows, 1);
    assert.equal(s.matchedToAccepted + s.outsideAcceptedPopulation, 68);
    assert.equal(s.matchedToAccepted + s.populationOnlyRows, 65);
    assert.equal(s.arithmetic.netDifference, 3);
    assert.equal(s.arithmetic.grossDifference, 5);
    assert.equal(s.duplicates, 0);
    assert.equal(s.unresolvedIdentity, 0);
  });

  it('DEP7-07: every recorded input hash still matches the artifact on disk', () => {
    for (const i of report.inputs) assert.equal(sha256File(i.path), i.sha256, `${i.path} unchanged`);
    assert.equal(sha256File(SRC), '2dc1d1fba6e183cfa657652d0dab98daac570df6e3ef3adbbc8f2a397fcabd0d');
    assert.equal(sha256File(OVERLAY), '3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346');
  });

  it('DEP7-08: the three owner decisions are recorded and nothing is assumed', () => {
    assert.equal(report.ownerDecisionsRequired.length, 3);
    assert.deepEqual(report.ownerDecisionsRequired.map((d: { id: string }) => d.id), ['DEP7-OD-1', 'DEP7-OD-2', 'DEP7-OD-3']);
    for (const d of report.ownerDecisionsRequired) {
      assert.ok(d.question.length > 20, `${d.id} states the question`);
      assert.ok(d.notAssumed.length > 10, `${d.id} states what is not assumed`);
    }
  });

  it('DEP7-09: the reconciliation directory holds only the record', () => {
    assert.deepEqual(readdirSync(DIR).sort(), [
      'README.md',
      'export-68-to-population-65-reconciliation.json',
      'verify-w12-dep7-export-reconciliation.mjs',
    ]);
  });
});

describe('W12 DEP-7 — what reconciling must not move', () => {
  it('DEP7-10: the accepted population is unchanged at 65, with the four UNCLASSIFIED holdings and 56 null sectors', () => {
    assert.equal(overlay.length, 65);
    const unclassified = overlay.filter((r) => r.irrSectorMapping.status === 'OWNER_APPROVED_UNCLASSIFIED').map((r) => r.nseSymbol).sort();
    assert.deepEqual(unclassified, ['ECOSMOBLTY', 'GATEWAY', 'GPPL', 'IGIL']);
    assert.equal(overlay.filter((r) => r.irrSectorMapping.sector === null).length, 56);
    assert.equal(overlay.filter((r) => r.irrSectorMapping.status === 'OWNER_APPROVED_MAPPING').length, 5);
  });

  it('DEP7-11: the immutable D05 deposition and the frozen vocabulary are untouched', () => {
    assert.equal(sha256File(D05), 'b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4');
    assert.equal(IRR_CANONICAL_SECTOR_NAMES.length, 13);
    assert.equal((IRR_CANONICAL_SECTOR_NAMES as readonly string[]).includes('Services'), false);
  });

  it('DEP7-12: the DEP-4 custody registration is intact', () => {
    assert.equal(
      sha256File('evidence/integration/w12-dep4-source-custody-2026-12-08/source-custody-manifest.json'),
      'fa2c766c8855a929af2523b9835d8a4fb7a5ac77f5d3d8e1027a15c053b25886',
    );
    assert.equal(
      sha256File('evidence/integration/w12-dep4-source-custody-2026-12-08/holdings-primary-filing-inventory.json'),
      'b8cab1acb08226a6238a2f4b4c5d2b9587d242a748892ace7f0b35458ef0e27c',
    );
  });
});
