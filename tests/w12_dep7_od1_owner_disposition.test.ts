/**
 * W12 `DEP7-OD-1` — owner disposition: universe scope **RATIFIED — retain** (2026-12-08).
 *
 * Pins the ratification record `docs/integration/W12-DEP7-OD1-OWNER-DISPOSITION-2026-12-08.md`:
 * the decision, its evidence digests, the three explicit ISIN exclusions, the preserved universe
 * (2,390), the preserved population (65) and arithmetic (net 3 / gross 5), the fail-closed
 * behaviour, `B-06` OPEN and eligibility `NOT_ASSERTED`, and the future-expansion boundary
 * (possible only via a separate new PA authorization act). It also re-hashes the artifacts the
 * disposition deliberately does **not** touch — the deposit, its manifest, the overlay-65 and the
 * 68-row reconciliation — so that mutation of them fails this suite loudly rather than silently.
 *
 * Representation pins only; the behavioural evidence lives in the DEP-7 reconciliation suite and
 * the governed-overlay suites.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const read = (rel: string): string => readFileSync(resolve(ROOT, rel), 'utf8');
const sha256File = (rel: string): string =>
  createHash('sha256').update(readFileSync(resolve(ROOT, rel))).digest('hex');

const RECORD = 'docs/integration/W12-DEP7-OD1-OWNER-DISPOSITION-2026-12-08.md';
const ADDENDUM_TARGET = 'evidence/cross-repository/IIPS_V3_D05_AUTHENTICATED_UNIVERSE_REPLACEMENT_EXECUTION_2026-11-08.md';
const TRACKER = 'docs/integration/W12-COMPLETION-TRACKER-2026-12-08.md';
const D05 = 'evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json';
const D05_MANIFEST = 'evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.manifest.json';
const OVERLAY = 'evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json';
const RECON = 'evidence/integration/w12-dep7-export-68-reconciliation-2026-12-08/export-68-to-population-65-reconciliation.json';
const DEP7_RECORD = 'docs/integration/W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md';
const B06_GOVERNANCE = 'evidence/cross-repository/IIPS_V3_D05_B06_68ROW_REASSESSMENT_2026-11-08.md';
const B06_ROOTCAUSE = 'evidence/cross-repository/IIPS_V3_D05_B06_ROOT_CAUSE_INVESTIGATION_2026-11-08.md';
const B06_REASSESSMENT_OUTCOMES = 'evidence/integration/ws-a-dhan-68-row/identity-outcomes-reassessment-2026-11-08.json';
const ODR_GROUP1 = 'docs/integration/W12-ODR-GROUP1-2026-12-06.md';

const EXCLUDED = [
  { isin: 'INE721I01024', name: 'National Stock Exchange of India' },
  { isin: 'INE583V01021', name: 'Radhika Jeweltech' },
  { isin: 'INE562X01013', name: 'Univastu' },
] as const;

const PINS: Record<string, string> = {
  [D05]: 'b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4',
  [D05_MANIFEST]: '7c5b60221102ff4b0646d89e39c9156eca9bcc4db6d7ed5c3b2d341f5e9b0012',
  [OVERLAY]: '3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346',
  [RECON]: '4207578f5188a9e7a8c394d99e6526da89a9495a41b5610e57ac831223588fb8',
  [DEP7_RECORD]: 'e47e9b69e29e77ef826ab0087c72fff0da47ce422a753160308e2fb3810cf46a',
  [B06_GOVERNANCE]: 'e249cd82a9d353c4d2334db9a1d5f2396bbd8aca8db07e0d02bd4bd990c3090a',
  [B06_ROOTCAUSE]: '9370900e55c950ab739db8e50ce15b6cc87ef224a214e07cf6da24c8ae3dc11d',
  [B06_REASSESSMENT_OUTCOMES]: 'e99989b9962a686d33df42b43746f9127929ebced9c0a99690a64e6270ae5c2e',
  [ODR_GROUP1]: 'aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f',
};

describe('W12 DEP7-OD-1 — owner disposition (retain) is recorded fail-closed and additively', () => {
  it('DEP7-OD1-01: the disposition record exists and captures the owner decision verbatim', () => {
    const text = read(RECORD);
    assert.match(text, /Ratify the prior PA disposition of 2026-11-08 under §9-C\./);
    assert.match(text, /not a new universe authorization/);
    assert.match(text, /2026-12-08/);
    assert.match(text, /Owner \(`ramkivs`\), explicit decision rendered 2026-12-08/);
    assert.match(text, /RATIFIED — DISPOSITION RENDERED/);
    assert.match(text, /`DEP7-OD-1` is \*\*CLOSED\*\*/);
  });

  it('DEP7-OD1-02: the three exclusions are enumerated by exact ISIN and instrument', () => {
    const text = read(RECORD);
    for (const { isin, name } of EXCLUDED) {
      assert.ok(text.includes(isin), `record names ISIN ${isin}`);
      assert.ok(text.includes(name), `record names ${name}`);
    }
    assert.match(text, /INE0QRL01017/, 'the record names ARKADE only in the boundary (OD-2 domain)');
    assert.match(text, /DEP7-OD-2` \/ `DEP7-OD-3` (remain|are) \*\*OPEN\*\*/);
  });

  it('DEP7-OD1-03: the record preserves fail-closed semantics and names the excluded behaviour', () => {
    const text = read(RECORD);
    for (const pattern of [
      /fail-closed `UNMAPPED_IDENTIFIER`/,
      /no alias/i,
      /eligibility bypass/i,
      /B-06 remains OPEN|B-06\*\* OPEN|\*\*B-06 remains OPEN\*\*/,
      /NOT_ASSERTED/,
      /not a new universe authorization/i,
    ]) {
      assert.match(text, pattern);
    }
  });

  it('DEP7-OD1-04: expansion is expressly conditioned on a separate new act, never on this ratification', () => {
    const text = read(RECORD);
    assert.match(text, /A new, separate PA authorization act/i);
    assert.match(text, /AUTH-\*|new `AD-\*`\/`AUTH-\*`/);
    assert.match(text, /never implied, never automatic, and never available by silence/);
    assert.match(text, /new deposition/i);
    assert.match(text, /owner acceptance act/i);
  });

  it('DEP7-OD1-05: the retained universe, population and arithmetic are pinned verbatim', () => {
    const text = read(RECORD);
    assert.match(text, /2,390/);
    assert.match(text, /65` followed|exactly 65|population/i);
    assert.match(text, /net difference \*\*3\*\*/);
    assert.match(text, /gross difference \*\*5\*\*/);
    assert.match(text, /no three-row drop/i);
  });

  it('DEP7-OD1-06: artifacts the disposition must not touch are byte-identical to their pins', () => {
    for (const [rel, pinned] of Object.entries(PINS)) {
      assert.equal(sha256File(rel), pinned, `${rel} must not move`);
    }
  });

  it('DEP7-OD1-07: the three exclusions are absent from the authorized universe and present in the export', () => {
    const universe = JSON.parse(read(D05)) as Array<{ isin: string }>;
    assert.equal(universe.length, 2390, 'the authorized universe remains exactly 2,390 records');
    const present = new Set(universe.map((r) => r.isin));
    for (const { isin } of EXCLUDED) {
      assert.equal(present.has(isin), false, `${isin} must stay excluded from the 2,390-record universe`);
    }
    const exportIsins = new Set(
      read('evidence/operator_drop/wave2-2026-11-06/source.csv')
        .replace(/^﻿/, '')
        .trim()
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.split(',')[1]?.trim().toUpperCase()),
    );
    for (const { isin } of EXCLUDED) {
      assert.equal(exportIsins.has(isin), true, `${isin} is a held position in the broker export (scope, not eligibility)`);
    }
  });

  it('DEP7-OD1-08: the universe-scope contract record carries only the append-only addendum', () => {
    const text = read(ADDENDUM_TARGET);
    assert.match(text, /APPEND-ONLY ADDENDUM — `DEP7-OD-1` owner disposition/);
    assert.match(text, /2026-12-08/);
    assert.match(text, /ratif/i);
    assert.match(text, /INE721I01024/);
    assert.match(text, /INE583V01021/);
    assert.match(text, /INE562X01013/);
    assert.match(text, /b555fd28/);
  });

  it('DEP7-OD1-09: the IPD completion tracker records OD-1 as CLOSED by dated reference and carries a dated state for OD-2/OD-3', () => {
    const text = read(TRACKER);
    assert.match(text, /\| `DEP7-OD-1` universe scope .* \| \*\*CLOSED 2026-12-08 — RATIFIED \(retain\)\*\*/);
    assert.match(text, /W12-DEP7-OD1-OWNER-DISPOSITION-2026-12-08\.md/);
    // OD-2 was open when this suite was written; it was rendered the same day by a separate owner disposition
    // (Treatment A). OD-3 was rendered the same day by a separate owner disposition (Alternative B). The OD-1
    // row above is what this test governs — the OD-2 and OD-3 rows must simply carry a dated state, never
    // silently revert to undecided.
    assert.match(text, /DEP7-OD-2` ARKADE roster composition \| \*\*(AWAITING OWNER|CLOSED 2026-12-08 — TREATMENT A)/);
    assert.match(text, /DEP7-OD-3` INFY account representation \| \*\*(AWAITING OWNER|CLOSED 2026-12-08 — ALTERNATIVE B)/);
    assert.match(text, /## 7\. Dated addendum — `DEP7-OD-1` disposition rendered \(2026-12-08\)/);
  });

  it('DEP7-OD1-10: non-claims hold — no OD-2/OD-3 decision, no population change, no closure of B-06 or D7', () => {
    const text = read(RECORD);
    assert.match(text, /DEP7-OD-2`.*not decided/);
    assert.match(text, /DEP7-OD-3`.*not decided/);
    assert.match(text, /no claim.*B-06/i);
    assert.match(text, /exactly-once claims against broker bytes blocked/i);
    assert.match(text, /B-06\*\* remains OPEN|B-06 remains OPEN/);
  });

  it('DEP7-OD1-11: the disposition adds no eligibility, alias, exception, or mapping text of its own to the record', () => {
    const text = read(RECORD);
    for (const banned of ['eligible-roster.json', 'w12-order8-identity-handoff', 'services=', 'UNMAPPED_IDENTIFIER: proved']) {
      assert.equal(text.includes(banned), false, `record must not smuggle ${banned}`);
    }
    assert.match(text, /No alias, mapping, exception, eligibility bypass/i);
  });
});
