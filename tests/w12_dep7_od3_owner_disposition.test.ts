/**
 * Pin: W12 `DEP7-OD-3` owner disposition — Alternative B (INFY is held in another account, outside the Dhan
 * demat account represented by the 2026-11-06 export; INFY is retained in the accepted 65-holding population
 * with this account representation recorded), and the boundary conditions the decision promised to keep.
 *
 * The point of this suite is that the decision is an owner *attestation*, not a data change: it asserts that
 * the attestation is recorded with its boundaries intact, that nothing it governs moved, and that both dated
 * observations (the export's absence of INFY, the stored revision-4/5 row labelled DHAN) are preserved
 * side by side without a reconciling narrative being invented.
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

const INFY_ISIN = 'INE009A01021';
const DISPOSITION = 'docs/integration/W12-DEP7-OD3-OWNER-DISPOSITION-2026-12-08.md';
const TRACKER = 'docs/integration/W12-COMPLETION-TRACKER-2026-12-08.md';
const RECON_JSON =
  'evidence/integration/w12-dep7-export-68-reconciliation-2026-12-08/export-68-to-population-65-reconciliation.json';
const EXPORT_CSV = 'evidence/operator_drop/wave2-2026-11-06/source.csv';
const WEB_UI_CSV = 'evidence/integration/ws-a-dhan-68-row/dhan-web-ui-summary-68-reconstructed.csv';
const ROWS_JSON = 'evidence/integration/ws-a-dhan-68-row/rows.json';

type ReconRow = {
  exportRowIndex: number;
  brokerName: string;
  isin: string;
  classification: string;
  acceptedHoldingSymbol: string | null;
  acceptedHoldingCompanyName: string | null;
  decisionRequired: string | null;
};

describe('DEP7-OD-3 — Alternative B: INFY is retained in the accepted 65-holding population', () => {
  it('keeps the population at 65 with INFY present exactly once', () => {
    assert.equal(D05_W12_OVERLAY_RECORDS.length, 65);
    assert.equal(getW12OverlaySummary().totalRecords, 65);
    const matches = D05_W12_OVERLAY_RECORDS.filter((r) => r.isin === INFY_ISIN);
    assert.equal(matches.length, 1, 'INFY stays in the governed population exactly once');
    assert.equal(matches[0].companyId, 'EQ_INFY_IN');
    assert.equal(matches[0].nseSymbol, 'INFY');
    assert.equal(matches[0].cinGovernance.verifiedCin, 'L85110KA1981PLC013115', 'REL-1 CIN preserved');
    assert.equal(matches[0].cinGovernance.status, 'VERIFIED_REL1_ACCEPTED_AND_PRIMARY_FILING');
    const isins = new Set(D05_W12_OVERLAY_RECORDS.map((r) => r.isin));
    assert.equal(isins.size, 65, 'no duplicate ISIN was introduced by the decision');
  });

  it('keeps INFY inside the authorized universe, unchanged', () => {
    assert.equal(D05_AUTHENTICATED_UNIVERSE_ENTITIES.length, 2390, 'the universe is preserved at 2,390');
    const infy = D05_AUTHENTICATED_UNIVERSE_ENTITIES.filter((e) => e.isin === INFY_ISIN);
    assert.equal(infy.length, 1, 'the security is retained in the universe exactly once');
    assert.equal(infy[0].companyId, 'EQ_INFY_IN');
    assert.equal(infy[0].cin, 'L86033MH2008PLC368891', 'the deposit is preserved verbatim, flagged CIN included');
    assert.equal(infy[0].nseSymbol, 'INFY');
    assert.equal(infy[0].bseScripCode, '500209');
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
    assert.equal(
      sha256('evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.manifest.json'),
      '7c5b60221102ff4b0646d89e39c9156eca9bcc4db6d7ed5c3b2d341f5e9b0012'
    );
    assert.equal(sha256(RECON_JSON), '4207578f5188a9e7a8c394d99e6526da89a9495a41b5610e57ac831223588fb8');
    assert.equal(
      sha256('docs/integration/W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md'),
      'e47e9b69e29e77ef826ab0087c72fff0da47ce422a753160308e2fb3810cf46a'
    );
    assert.equal(sha256(EXPORT_CSV), '2dc1d1fba6e183cfa657652d0dab98daac570df6e3ef3adbbc8f2a397fcabd0d');
    assert.equal(sha256(WEB_UI_CSV), 'c44e3cdb06e2d49f88c46d61867444f8a301cdf71a068b0e3aa1d748e6d52f31');
    assert.equal(sha256(ROWS_JSON), 'bfd0496e080fdd2c01f1033cf9adf2e33a218c589b9154bb5ae9ff5532a8c4d0');
    assert.equal(
      sha256('docs/integration/W12-ODR-GROUP1-2026-12-06.md'),
      'aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f',
      'the frozen ODR is untouched'
    );
    assert.equal(
      sha256('docs/integration/W12-DEP7-OD1-OWNER-DISPOSITION-2026-12-08.md'),
      '5fd6f36bd0c7bcf3412ff1ca88e9a26e440616b9f3c1b9f2deda0af08ce756a8',
      'the OD-1 record is untouched'
    );
    assert.equal(
      sha256('docs/integration/W12-DEP7-OD2-OWNER-DISPOSITION-2026-12-08.md'),
      '090562e7f9a4e8cb78091e1943a45c9c8595ff3e40d4f0637aeab7228e805a7f',
      'the OD-2 record is untouched'
    );
    assert.equal(
      sha256('evidence/cross-repository/IIPS_V3_D05_B06_68ROW_REASSESSMENT_2026-11-08.md'),
      'e249cd82a9d353c4d2334db9a1d5f2396bbd8aca8db07e0d02bd4bd990c3090a',
      'the B-06 reassessment is untouched'
    );
    assert.equal(
      sha256('evidence/cross-repository/IIPS_V3_D05_B06_ROOT_CAUSE_INVESTIGATION_2026-11-08.md'),
      '9370900e55c950ab739db8e50ce15b6cc87ef224a214e07cf6da24c8ae3dc11d',
      'the B-06 root cause is untouched'
    );
    assert.equal(
      sha256('evidence/integration/ws-a-dhan-68-row/identity-outcomes-reassessment-2026-11-08.json'),
      'e99989b9962a686d33df42b43746f9127929ebced9c0a99690a64e6270ae5c2e',
      'the §9-A outcomes are untouched'
    );
  });
});

describe('DEP7-OD-3 — the two observations are preserved side by side', () => {
  it('keeps the broker export with zero INFY occurrences', () => {
    const lines = read(EXPORT_CSV).split('\n');
    assert.equal(lines.filter((l) => l.includes(INFY_ISIN)).length, 0, 'the export stays as it was on 2026-11-06');
    assert.equal(lines.filter((l) => /\bINFY\b/i.test(l)).length, 0, 'no Infosys row by name either');
    assert.equal(lines.filter((l) => l.includes('INE009A')).length, 0);
    assert.equal(lines[0], 'Scrip Name,ISIN Code,Quantity,Avg. Buy Rate,Buy Value,LTP,Current Value,P&L,P&L%');
    assert.equal(lines.filter((l) => l.trim().length > 0).length, 69, 'header + 68 export rows');
  });

  it('keeps the web-UI surface and the observed-row decomposition with zero INFY occurrences', () => {
    assert.equal(read(WEB_UI_CSV).includes(INFY_ISIN), false);
    assert.equal(/infosys/i.test(read(WEB_UI_CSV)), false);
    assert.equal(read(ROWS_JSON).includes(INFY_ISIN), false);
    assert.equal(/infosys/i.test(read(ROWS_JSON)), false);
  });

  it('keeps the reconciliation row and its classification verbatim', () => {
    const d = JSON.parse(read(RECON_JSON)) as {
      rows: ReconRow[];
      populationOnly: Array<{
        nseSymbol: string;
        isin: string;
        companyName: string;
        classification: string;
        decisionRequired: string;
      }>;
    };
    assert.equal(
      d.rows.filter((r) => r.isin === INFY_ISIN).length,
      0,
      'the export side carries no INFY row — the decision does not add one'
    );
    assert.equal(d.populationOnly.length, 1);
    assert.equal(d.populationOnly[0].isin, INFY_ISIN);
    assert.equal(d.populationOnly[0].nseSymbol, 'INFY');
    assert.equal(d.populationOnly[0].companyName, 'Infosys Limited');
    assert.equal(d.populationOnly[0].classification, 'ACCEPTED_HOLDING_WITHOUT_EXPORT_ROW');
    assert.equal(d.populationOnly[0].decisionRequired, 'ACCOUNT_REPRESENTATION_CONFIRMATION');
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
      populationOnly: Array<{ isin: string; decisionRequired: string }>;
      ownerDecisionsRequired: Array<{ id: string }>;
    };
    assert.equal(d.summary.exportRows, 68);
    assert.equal(d.summary.matchedToAccepted, 64);
    assert.equal(d.summary.outsideAcceptedPopulation, 4);
    assert.equal(d.summary.outsideAuthorizedUniverseScope, 3);
    assert.equal(d.summary.inScopeNotInRoster, 1);
    assert.equal(d.summary.acceptedPopulation, 65);
    assert.equal(d.summary.populationOnlyRows, 1, 'INFY remains the one holding without an export row');
    assert.equal(d.summary.arithmetic.netDifference, 3);
    assert.equal(d.summary.arithmetic.grossDifference, 5);
    assert.deepEqual(d.populationOnly.map((p) => p.isin), [INFY_ISIN]);
    assert.deepEqual(d.populationOnly.map((p) => p.decisionRequired), ['ACCOUNT_REPRESENTATION_CONFIRMATION']);
    // The reconciliation is an artifact of record: it still poses all three decisions, including this one.
    assert.deepEqual(
      d.ownerDecisionsRequired.map((o) => o.id),
      ['DEP7-OD-1', 'DEP7-OD-2', 'DEP7-OD-3']
    );
  });
});

describe('DEP7-OD-3 — the disposition says what it does and does not do', () => {
  it('records Alternative B verbatim and closes OD-3', () => {
    const doc = read(DISPOSITION);
    assert.match(doc, /ALTERNATIVE B/);
    assert.match(
      doc,
      /Alternative B — INFY \(`INE009A01021`, `EQ_INFY_IN`\) is held in another account, outside the Dhan demat account represented by the 2026-11-06 export\. Retain INFY in the accepted 65-holding population with this account representation recorded\./
    );
    assert.match(doc, /is CLOSED by this record/);
    assert.match(doc, /`DEP7-OD-3` is CLOSED/);
  });

  it('is an owner attestation, not independently verified broker evidence', () => {
    const doc = read(DISPOSITION);
    assert.match(doc, /owner attestation/i);
    assert.match(doc, /not independently verified broker evidence/i);
    assert.match(doc, /No such artifact exists in either repository/);
    assert.match(doc, /unidentified by design/);
    // The record must not carry fabricated account markers.
    for (const banned of [/IFSC\s*[:#]?\s*[A-Z0-9]{6,}/i, /A\/c\s*(no\.?|number)?\s*[:#]/i, /account\s*number\s*[:#]/i, /demat\s*(a\/c|account)\s*(no\.?|number|id)\s*[:#]/i]) {
      assert.equal(banned.test(doc), false, `record must not smuggle an account identifier (${String(banned)})`);
    }
  });

  it('preserves the export evidence and the stored portfolio evidence as separate observations', () => {
    const doc = read(DISPOSITION);
    assert.match(doc, /2026-11-06/);
    assert.match(doc, /2026-11-26T04:43:41/);
    assert.match(doc, /revision \*\*4\*\*|revision-4/);
    assert.match(doc, /revision \*\*5\*\*|revision-5|revision 5/);
    assert.match(doc, /5c53e6ba/);
    assert.match(doc, /021fd139b0c8b4a28a861a532e666e66087c1beb41d6704a32174c32e8b2a464/);
    assert.match(doc, /a849c2b7ed29783f5f8f041ff758f7c6ce3cd1ac3bc4074cf3440d0b331d2744/);
    assert.match(doc, /10,964/);
    assert.match(doc, /1053\.86/);
    assert.match(doc, /not reconciled into a narrative/i);
    assert.match(doc, /does \*\*not\*\* establish/);
  });

  it('does not infer a purchase, sale, transfer or account-change history', () => {
    const doc = read(DISPOSITION);
    assert.match(doc, /account-change history/i);
    assert.match(doc, /\*\*unproven\*\*/i);
    assert.match(doc, /No sale, disposal, transfer, purchase/);
    assert.match(doc, /off-market movement|off-market/i);
  });

  it('keeps every boundary the decision promised', () => {
    const doc = read(DISPOSITION);
    assert.match(doc, /\*\*`B-06` remains OPEN\*\*/);
    assert.match(doc, /eligibility remains `NOT_ASSERTED`/);
    assert.match(doc, /`D7` remains|`D7` stays|contract `D7` remains/);
    assert.match(doc, /`DEP7-OD-1`\*\*.*not reopened/s);
    assert.match(doc, /`DEP7-OD-2`\*\*.*not reopened/s);
    assert.match(doc, /65 holdings/);
    assert.match(doc, /2,390/);
    assert.match(doc, /3621fead/);
    assert.match(doc, /L85110KA1981PLC013115/);
    assert.match(doc, /## 10\. Non-goals and non-claims/);
    assert.match(doc, /## 11\. Known limitations/);
    // The revision-4/5 captures are unpublished; the record must say so rather than imply they were opened.
    assert.match(doc, /not published/);
  });

  it('keeps D7 open pending dated account evidence and the exactly-once broker-byte gate', () => {
    const doc = read(DISPOSITION);
    assert.match(doc, /exactly-once broker-byte/);
    assert.match(doc, /dated account artifact/i);
    assert.match(doc, /does \*\*not\*\* render the \*\*verification\*\* decision|representation\*\* decision/);
  });

  it('is registered in the tracker without disturbing the other decisions', () => {
    const tracker = read(TRACKER);
    assert.match(
      tracker,
      /`DEP7-OD-3` INFY account representation \| \*\*CLOSED 2026-12-08 — ALTERNATIVE B \(account representation confirmed by owner attestation\)\*\*/
    );
    assert.match(tracker, /## 9\. Dated addendum — `DEP7-OD-3` disposition rendered \(2026-12-08\)/);
    assert.match(tracker, /`DEP7-OD-1` universe scope .* \*\*CLOSED 2026-12-08 — RATIFIED \(retain\)\*\*/s);
    assert.match(tracker, /`DEP7-OD-2` ARKADE roster composition \| \*\*CLOSED 2026-12-08 — TREATMENT A \(retain 65\)\*\*/);
    assert.match(tracker, /## 7\. Dated addendum — `DEP7-OD-1` disposition rendered \(2026-12-08\)/);
    assert.match(tracker, /## 8\. Dated addendum — `DEP7-OD-2` disposition rendered \(2026-12-08\)/);
    assert.match(tracker, /`tests\/w12_dep7_od3_owner_disposition\.test\.ts`/);
    assert.match(tracker, /unidentified by design/);
    assert.match(tracker, /`B-06` \*\*OPEN\*\*/);
    assert.match(tracker, /eligibility \*\*`NOT_ASSERTED`\*\*/);
  });
});
