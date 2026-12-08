/**
 * Pin: W12 `DEP7-OD-2` owner disposition — Treatment A (retain the 65-holding population; `ARKADE` is not the
 * 66th holding), and the boundary conditions the decision promised to keep.
 *
 * The point of this suite is that the decision is a *recording* act, not a data change. It therefore asserts
 * three things at once: the decision is stated in the record, nothing it governs moved, and the earlier
 * observations (the 30-share broker export, the later capture basis without `ARKADE`) are both still intact.
 */
import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

import { D05_AUTHENTICATED_UNIVERSE_ENTITIES } from '../src/identity/d05_authenticated_universe_data.js';
import { D05_W12_OVERLAY_RECORDS, getW12OverlaySummary } from '../src/identity/d05_w12_overlay.js';

const read = (p: string) => readFileSync(resolve(p), 'utf8');
const sha256 = (p: string) => createHash('sha256').update(readFileSync(resolve(p))).digest('hex');

const ARKADE_ISIN = 'INE0QRL01017';
const DISPOSITION = 'docs/integration/W12-DEP7-OD2-OWNER-DISPOSITION-2026-12-08.md';
const TRACKER = 'docs/integration/W12-COMPLETION-TRACKER-2026-12-08.md';
const RECON_JSON =
  'evidence/integration/w12-dep7-export-68-reconciliation-2026-12-08/export-68-to-population-65-reconciliation.json';
const EXPORT_CSV = 'evidence/operator_drop/wave2-2026-11-06/source.csv';

type ReconRow = {
  exportRowIndex: number;
  brokerName: string;
  isin: string;
  quantityAsExported: string;
  classification: string;
  acceptedHoldingSymbol: string | null;
  decisionRequired: string | null;
};

describe('DEP7-OD-2 — Treatment A: the population is retained at 65', () => {
  it('does not admit ARKADE as a 66th holding', () => {
    assert.equal(D05_W12_OVERLAY_RECORDS.length, 65);
    assert.equal(getW12OverlaySummary().totalRecords, 65);
    assert.equal(
      D05_W12_OVERLAY_RECORDS.some((r) => r.isin === ARKADE_ISIN),
      false,
      'ARKADE must not appear in the governed population'
    );
    const isins = new Set(D05_W12_OVERLAY_RECORDS.map((r) => r.isin));
    assert.equal(isins.size, 65, 'no duplicate ISIN was introduced by the decision');
  });

  it('keeps ARKADE inside the authorized universe, not in the population', () => {
    assert.equal(D05_AUTHENTICATED_UNIVERSE_ENTITIES.length, 2390, 'the universe is preserved at 2,390');
    const arkade = D05_AUTHENTICATED_UNIVERSE_ENTITIES.filter((e) => e.isin === ARKADE_ISIN);
    assert.equal(arkade.length, 1, 'the security is retained in the universe exactly once');
    assert.equal(arkade[0].companyId, 'EQ_ARKADE_IN');
    assert.equal(arkade[0].cin, 'L84073MH1994PLC633213');
    assert.equal(arkade[0].nseSymbol, 'ARKADE');
  });

  it('leaves every upstream artifact byte-identical', () => {
    assert.equal(
      sha256('evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json'),
      '3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346'
    );
    assert.equal(
      sha256('evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json'),
      'b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4'
    );
    assert.equal(sha256(RECON_JSON), '4207578f5188a9e7a8c394d99e6526da89a9495a41b5610e57ac831223588fb8');
    assert.equal(
      sha256('docs/integration/W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md'),
      'e47e9b69e29e77ef826ab0087c72fff0da47ce422a753160308e2fb3810cf46a'
    );
    assert.equal(sha256(EXPORT_CSV), '2dc1d1fba6e183cfa657652d0dab98daac570df6e3ef3adbbc8f2a397fcabd0d');
    assert.equal(
      sha256('docs/integration/W12-ODR-GROUP1-2026-12-06.md'),
      'aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f',
      'the frozen ODR is untouched'
    );
  });
});

describe('DEP7-OD-2 — the two observations are preserved side by side', () => {
  it('keeps the November broker-export evidence including the 30 shares', () => {
    const lines = read(EXPORT_CSV).split('\n');
    const row = lines.find((l) => l.includes(ARKADE_ISIN));
    assert.ok(row, 'the export row must still exist — the decision does not delete evidence');
    const cells = row!.split(',');
    assert.equal(cells[0], 'Arkade Developers');
    assert.equal(cells[2], '30', '30 shares, as reported on 2026-11-06');
    assert.equal(lines.indexOf(row!) + 1, 26, 'physical line 26 of source.csv');
  });

  it('keeps the reconciliation row and its classification verbatim', () => {
    const d = JSON.parse(read(RECON_JSON)) as { rows: ReconRow[]; summary: Record<string, unknown> };
    const arkade = d.rows.filter((r) => r.isin === ARKADE_ISIN);
    assert.equal(arkade.length, 1);
    assert.equal(arkade[0].exportRowIndex, 25);
    assert.equal(arkade[0].quantityAsExported, '30');
    assert.equal(arkade[0].classification, 'OUTSIDE_ACCEPTED_POPULATION__IN_SCOPE_NOT_IN_IRR_W15_ROSTER');
    assert.equal(arkade[0].acceptedHoldingSymbol, null, 'the decision does not bind ARKADE to a holding');
    assert.equal(arkade[0].decisionRequired, 'ROSTER_COMPOSITION_CONFIRMATION');
  });

  it('leaves the reconciliation arithmetic exactly as recorded', () => {
    const d = JSON.parse(read(RECON_JSON)) as {
      summary: {
        exportRows: number;
        matchedToAccepted: number;
        outsideAcceptedPopulation: number;
        outsideAuthorizedUniverseScope: number;
        inScopeNotInRoster: number;
        acceptedPopulation: number;
        populationOnlyRows: number;
        arithmetic: { grossDifference: number; netDifference: number };
      };
      populationOnly: Array<{ isin: string }>;
      ownerDecisionsRequired: Array<{ id: string }>;
    };
    assert.equal(d.summary.exportRows, 68);
    assert.equal(d.summary.matchedToAccepted, 64);
    assert.equal(d.summary.outsideAcceptedPopulation, 4);
    assert.equal(d.summary.outsideAuthorizedUniverseScope, 3);
    assert.equal(d.summary.inScopeNotInRoster, 1, 'ARKADE remains the one in-scope off-roster row');
    assert.equal(d.summary.acceptedPopulation, 65);
    assert.equal(d.summary.populationOnlyRows, 1, 'INFY remains the one holding without an export row');
    assert.equal(d.summary.arithmetic.netDifference, 3);
    assert.equal(d.summary.arithmetic.grossDifference, 5);
    assert.deepEqual(d.populationOnly.map((p) => p.isin), ['INE009A01021']);
    // OD-3 must still be an open question in the artifact of record: this decision does not touch it.
    assert.deepEqual(
      d.ownerDecisionsRequired.map((o) => o.id),
      ['DEP7-OD-1', 'DEP7-OD-2', 'DEP7-OD-3']
    );
  });
});

describe('DEP7-OD-2 — the disposition says what it does and does not do', () => {
  it('records Treatment A and the refusal to add a 66th holding', () => {
    const doc = read(DISPOSITION);
    assert.match(doc, /TREATMENT A — retain the existing 65-holding population/);
    assert.match(doc, /Treatment A — Retain the existing 65-holding population\. ARKADE is not to be added as the 66th holding\./);
    assert.match(doc, /is CLOSED by this record/);
    assert.match(doc, /`DEP7-OD-3` remains \*\*OPEN and untouched\*\*/);
  });

  it('separates the 30-share export from the later capture and refuses to infer a sale', () => {
    const doc = read(DISPOSITION);
    assert.match(doc, /2026-11-06/);
    assert.match(doc, /30 shares/);
    assert.match(doc, /2026-11-26T04:43:41Z/);
    assert.match(doc, /revision \*\*4\*\*|revision-4/);
    assert.match(doc, /90a864c8e51de22eeb25edd28c635eea0a0db30e22a7fa820237d7d29b118eb0/);
    assert.match(doc, /zero `ARKADE` occurrences/);
    assert.match(doc, /does \*\*not\*\* assert/);
    assert.match(doc, /sold/);
    assert.match(doc, /The precise historical reason for the difference is \*\*unproven\*\*/);
    assert.match(doc, /this record does \*\*not\*\* assert/);
  });

  it('keeps every boundary the decision promised', () => {
    const doc = read(DISPOSITION);
    assert.match(doc, /\*\*`B-06` remains OPEN\*\*/);
    assert.match(doc, /eligibility remains `NOT_ASSERTED`/);
    assert.match(doc, /no new universe authorization/);
    assert.match(doc, /`DEP7-OD-1`\*\* — closed by ratification .*not reopened/s);
    assert.match(doc, /`DEP7-OD-3`\*\* \(`INFY` account representation\) — \*\*undecided, untouched\*\*/);
    assert.match(doc, /## 10\. Non-goals and non-claims/);
    assert.match(doc, /## 11\. Known limitations/);
    // The capture is unpublished; the record must say so rather than imply it was opened.
    assert.match(doc, /revision-4 capture of 2026-11-26 is not published/);
  });

  it('is registered in the tracker without disturbing the other decisions', () => {
    const tracker = read(TRACKER);
    assert.match(
      tracker,
      /`DEP7-OD-2` ARKADE roster composition \| \*\*CLOSED 2026-12-08 — TREATMENT A \(retain 65\)\*\*/
    );
    assert.match(tracker, /## 8\. Dated addendum — `DEP7-OD-2` disposition rendered \(2026-12-08\)/);
    assert.match(tracker, /`DEP7-OD-1` universe scope .* \*\*CLOSED 2026-12-08 — RATIFIED \(retain\)\*\*/s);
    // OD-3 was rendered the same day by a separate owner disposition (Alternative B); the row must carry a
    // dated state, never silently revert to undecided. The OD-2 row and §8 addendum above are unaffected.
    assert.match(tracker, /`DEP7-OD-3` INFY account representation \| \*\*(AWAITING OWNER|CLOSED 2026-12-08 — ALTERNATIVE B)/);
    assert.match(tracker, /`tests\/w12_dep7_od2_owner_disposition\.test\.ts`/);
  });
});
