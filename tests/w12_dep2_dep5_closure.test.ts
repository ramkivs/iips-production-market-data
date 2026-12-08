/**
 * Pin: W12 `DEP-2` and `DEP-5` closures, the recovered Dhan `W-12` preparation, and the strand separation
 * recorded in `W12-COMPLETION-TRACKER-2026-12-08.md`.
 *
 * These are *representation* pins. The behavioural evidence lives in `w12_governed_overlay.test.ts`,
 * `w12_askautoltd_bse_listing_date.test.ts`, `d05_governed_master_integrity.test.ts`,
 * `dhan_w12_preparation.test.ts` and the `DEP-9` suite; this file fails if a closure record, its governing
 * constants, or the strands' separation are altered or silently dropped.
 */
import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

import { SECURITY_MASTER_CLASSIFICATION_SCHEMA_VERSION } from '../src/contracts/d05_security_master.js';
import { D05_AUTHENTICATED_UNIVERSE_ENTITIES } from '../src/identity/d05_authenticated_universe_data.js';
import {
  applyD05W12Overlay,
  D05_W12_OVERLAY_VERSION,
  getW12OverlaySummary,
} from '../src/identity/d05_w12_overlay.js';
import {
  ASKAUTOLTD_BSE_LISTING_DATE_CORRECTION,
  getW12BseListingDateCorrectionByIsin,
} from '../src/identity/d05_w12_listing_date_corrections.js';

const read = (p: string) => readFileSync(resolve(p), 'utf8');
const DEP2 = 'docs/integration/W12-DEP2-CLASSIFICATION-CONTRACT-CLOSURE-2026-12-08.md';
const DEP5 = 'docs/integration/W12-DEP5-ASKAUTOLTD-LISTING-AMBIGUITY-CLOSURE-2026-12-08.md';
const TRACKER = 'docs/integration/W12-COMPLETION-TRACKER-2026-12-08.md';
const DHAN_PREP = 'docs/integration/DHAN-W12-QUOTE-QUALIFICATION-PREPARATION.md';
const DHAN_DISPOSITION = 'docs/integration/DHAN-W12-QUOTE-QUALIFICATION-DISPOSITION-2026-12-08.md';

describe('W12 DEP-2 — classification contract closure', () => {
  it('carries the L1–L4 contract version and the remediated 65-holding population', () => {
    assert.equal(SECURITY_MASTER_CLASSIFICATION_SCHEMA_VERSION, 'IPD_L1_L4_CLASSIFICATION_V1');
    assert.equal(D05_W12_OVERLAY_VERSION, 'W12-OVERLAY-2026-12-06-V1');

    const s = getW12OverlaySummary();
    assert.equal(s.totalRecords, 65, 'the DEP-4 preservation population');
    assert.equal(s.classificationFlatTextRemediatedCount, 61);
    assert.equal(s.irrOwnerApprovedMappingsCount, 5);
    assert.equal(s.irrOwnerApprovedUnclassifiedCount, 4, 'ECOSMOBLTY, GATEWAY, GPPL, IGIL stay UNCLASSIFIED');
    assert.equal(s.irrNotDecidedInGroup1OdrCount, 56, 'the 56 NULL sectors are preserved, not filled');
    assert.equal(s.specialIssuerTreatmentsCount, 7);
    assert.equal(s.localCustodiedPdfSha256Count, 0, 'filing custody is DEP-4, and still 0/65');
  });

  it('applies as a non-mutating overlay of exactly the governed population', () => {
    const base = D05_AUTHENTICATED_UNIVERSE_ENTITIES;
    const before = JSON.stringify(base);
    const applied = applyD05W12Overlay(base);

    assert.equal(applied.length, base.length);
    const cloned = applied.filter((e, i) => e !== base[i]).length;
    assert.equal(cloned, 65, 'only governed holdings are replaced');
    assert.equal(applied.length - cloned, 2325, 'every other entity is passed by reference');
    assert.equal(JSON.stringify(base), before, 'the input master is never mutated');
  });

  it('keeps the closure record explicit about scope and non-claims', () => {
    const doc = read(DEP2);
    assert.match(doc, /\*\*`CLOSED` — implementation and remediation complete; no residual work inside `DEP-2` scope\*\*/);
    assert.match(doc, /## 6\. What this record explicitly does not claim/);
    assert.match(doc, /DEP-3/);
    assert.match(doc, /DEP-9/);
    assert.match(doc, /tests\/w12_dep2_dep5_closure\.test\.ts/);
  });

  it('keeps the generator byte-identical to the committed overlay artifacts', () => {
    const run = spawnSync('python3', ['scripts/build_w12_governed_overlay.py', '--check'], { encoding: 'utf8' });
    assert.equal(run.status, 0, `generator --check failed: ${run.stderr || run.stdout}`);
    assert.match(run.stdout, /9 W12 governed overlay artifacts match deterministic generator output byte-for-byte/);
  });
});

describe('W12 DEP-5 — ASKAUTOLTD listing ambiguity closure', () => {
  it('pins the accepted BSE resolution without substituting the NSE date', () => {
    const c = getW12BseListingDateCorrectionByIsin('INE491J01022');
    assert.ok(c);
    assert.equal(c.exchange, 'BSE');
    assert.equal(c.scripCode, '544022');
    assert.equal(c.acceptedDate, '2023-11-15');
    assert.equal(c.primaryExchangeNoticeNo, '20231113-37');
    assert.equal(c.nseDateSubstituted, false, 'the NSE listing date is never substituted for BSE');
    assert.equal(c.status, 'ACCEPTED_EVIDENCE_ROUTE_ONLY');
    assert.equal(c.acceptanceRecordVersion, '1.1');
    assert.equal(c.pinnedMasterSecurityId, 'ASKAUTOLTD');
    assert.equal(
      c.parentFrozenOdrSha256,
      'aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f',
      'the correction is anchored to the frozen ODR'
    );
  });

  it('records the series-variant treatment that resolves the collision', () => {
    const json = JSON.stringify(ASKAUTOLTD_BSE_LISTING_DATE_CORRECTION);
    assert.match(json, /"B"/, 'BSE broker series "B" is the variant that caused AMBIGUOUS_LISTING');
    const doc = read(DEP5);
    assert.match(doc, /series-namespace collision/);
    assert.match(doc, /\*\*`CLOSED` — ambiguity resolved by governed treatment and witnessed by runtime verification\*\*/);
    assert.match(doc, /## 7\. What this record does not do/);
    assert.match(doc, /do not reopen|not re-litigat|not re-litigated/i);
  });
});

describe('Dhan W-12 — recovered preparation is preserved, reconciled and still open', () => {
  it('preserves the original text verbatim behind the reconciliation header', () => {
    const doc = read(DHAN_PREP);
    assert.match(doc, /RECOVERED AND RECONCILED/);
    assert.match(doc, /## Recovered text \(verbatim, 2026-11-15\/16\)/);
    assert.match(doc, /da55cd67f46f9c74696e92c5769b8a2afc9e5ea6cde23088dcf3539eed2821d7/);
    // The verbatim region must still hash to the original branch document, byte for byte: any edit inside
    // the preserved text (or a loss of the region) fails here.
    const marker = '## Recovered text (verbatim, 2026-11-15/16)';
    const idx = doc.indexOf(marker);
    assert.ok(idx > 0, 'verbatim region marker missing');
    const verbatim = doc.slice(idx + marker.length + 2);
    assert.match(verbatim, /^# W-12 — offline quote-qualification preparation/);
    assert.equal(
      createHash('sha256').update(verbatim).digest('hex'),
      'da55cd67f46f9c74696e92c5769b8a2afc9e5ea6cde23088dcf3539eed2821d7',
      'the preserved text must be byte-identical to the stranded original'
    );
  });

  it('records the disposition as partial supersession with nothing discarded', () => {
    const doc = read(DHAN_DISPOSITION);
    assert.match(doc, /\*\*`PARTIALLY SUPERSEDED — PRESERVED AND RECONCILED\.`\*\*/);
    assert.match(doc, /ec2d675d200b9c313cd3fc3d398735c8e637a1c5/);
    assert.match(doc, /c6d188fd78552c5105e679f16d75e6497d397795/);
    assert.match(doc, /4305d25233b38f82f4ca091a9027c51b96d97209/);
    assert.match(doc, /PR #167/);
    assert.match(doc, /maxAttempts = 3/);
    assert.match(doc, /IIPS_DHAN_QUOTE_MAX_ATTEMPTS/);
    // Honesty guards: the historical leg and M2 stay open, and no live capture is claimed.
    assert.match(doc, /OUTSTANDING — never executed/);
    assert.match(doc, /Not a live capture/);
    assert.match(doc, /Not closure of `W-12`, `M2`, `M3`, or `M4`/);
  });
});

describe('W12 tracker — three strands kept separate', () => {
  it('names the strands distinctly and keeps the Dhan historical leg open', () => {
    const doc = read(TRACKER);
    assert.match(doc, /A — W12 governed identity \/ roster/);
    assert.match(doc, /B — W12 valuation methodology/);
    assert.match(doc, /C — Dhan `W-12`/);
    assert.match(doc, /`DEP-2` L1–L4 contract \+ taxonomy remediation \| \*\*CLOSED 2026-12-08\*\*/);
    assert.match(doc, /`DEP-5` `ASKAUTOLTD` `AMBIGUOUS_LISTING` \| \*\*CLOSED 2026-12-08\*\*/);
    assert.match(doc, /Historical leg — live schema qualification \| \*\*OUTSTANDING \/ BLOCKED\*\*/);
    assert.match(doc, /no part of strand C's historical qualification is complete/);
    // The valuation strand must not be reported as decided.
    assert.match(doc, /`D1` coverage denominator \| \*\*UNDECIDED\*\*/);
    assert.match(doc, /`D3` \/ `θM` coverage threshold \| \*\*NOT ESTABLISHED\*\*/);
  });
});
