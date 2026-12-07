/**
 * W12 ASK Automotive Limited (ASKAUTOLTD / BSE 544022 / INE491J01022)
 * Primary BSE Listing Notice (`20231113-37`) + Option 2 Evidence Custody Test Suite
 *
 * Verifies:
 *  1. Immutability of frozen baseline deposits, ODR v1.0, SHA-1-pinned `d05_listing_corrections.ts`,
 *     frozen W12 overlay v1 artifacts, and staged Order 8 65-holding identity handoff.
 *  2. Exact SHA-256, byte-length, and file-type/PDF validity verification of all 5 raw custodied
 *     evidence files (`EV-0` HTML notice, `EV-0A` Annexure I PDF, `EV-0B` Annexure II PDF,
 *     `EV-1` Q3 FY24 Results PDF, `EV-2` FY24 Annual Report PDF), `SHA256SUMS.txt`,
 *     `acceptance-record.json` (v1.1), and governance Markdown record (v1.1).
 *  3. Exact parity between runtime `ASKAUTOLTD_BSE_LISTING_DATE_CORRECTION` and the single
 *     canonical on-disk `acceptance-record.json` (zero duplicate evidence/governance records).
 *  4. Runtime `SecurityMaster` & `ObjectResolverService` C7 projection: BSE listing carries
 *     `effectiveFrom: '2023-11-15'` and full `listingDateGovernance` (`'B '` admission-day group,
 *     BOLT Scrip ID `ASKAUTOLTD`, preserved FY24 AR discrepancy resolved factually via `EV-0`),
 *     while keeping NSE `seriesVariants` / `D5` untouched, not inventing BSE `series`/`group`
 *     properties on `ExchangeListing`, and not silently aliasing `ASK`.
 *  5. Independent per-listing effective-dated resolution in `SecurityMaster.registerEntity()`.
 *  6. Fail-closed validator & applicator refusal matrix across both primary-notice and Option-2-only routes.
 *  7. W04 Mapping-2 `buildIrrIdentitySources()` & CLI `--bse-listing-date-evidence` consumption:
 *     refused under Mapping-1, byte-identical when omitted, records audit provenance & 3 remaining
 *     blockers when supplied while keeping `bse.exported === 0` and all 3 identity files byte-identical.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  MANDATORY_BSE_EXCHANGE_NOTICE_RETAINED_LIMITATION_CODES,
  SECURITY_MASTER_LISTING_DATE_GOVERNANCE_SCHEMA_VERSION,
  validateExchangeListingDateGovernanceV1,
  type ExchangeListingDateGovernanceV1,
} from '../src/contracts/d05_security_master.js';
import { D05_AUTHENTICATED_UNIVERSE_ENTITIES } from '../src/identity/d05_authenticated_universe_data.js';
import {
  applyW12BseListingDateCorrections,
  ASKAUTOLTD_BSE_ACCEPTANCE_DOC_ID,
  ASKAUTOLTD_BSE_ACCEPTANCE_DOC_SHA256,
  ASKAUTOLTD_BSE_ACCEPTANCE_MANIFEST_SHA256,
  ASKAUTOLTD_BSE_EVIDENCE_AR_FY24_PDF_SHA256,
  ASKAUTOLTD_BSE_EVIDENCE_Q3_FY24_PDF_SHA256,
  ASKAUTOLTD_BSE_LISTING_DATE_CORRECTION,
  ASKAUTOLTD_BSE_NOTICE_20231113_37_HTML_SHA256,
  ASKAUTOLTD_BSE_NOTICE_ANNEXURE_I_PDF_SHA256,
  ASKAUTOLTD_BSE_NOTICE_ANNEXURE_II_PDF_SHA256,
  getW12BseListingDateCorrectionByIsin,
  W12_BSE_LISTING_DATE_CORRECTION_REVISION,
} from '../src/identity/d05_w12_listing_date_corrections.js';
import {
  D05_AUTHENTICATED_UNIVERSE_SOURCE_REVISION,
  getGovernedAuthenticatedSecurityMaster,
  getGovernedAuthenticatedSecurityMasterRaw,
  resetGovernedAuthenticatedSecurityMasterCache,
} from '../src/identity/governed_fixture_master.js';
import {
  BSE_LISTING_DATE_EVIDENCE_SCHEMA,
  buildIrrIdentitySources,
  IRR_IDENTITY_EXPORT_MAPPING_2_VERSION,
  IRR_IDENTITY_EXPORT_MAPPING_VERSION,
  sha256Hex,
} from '../src/identity/irr_identity_source_export.js';
import { SecurityMaster } from '../src/identity/security_master.js';
import { ObjectResolverService } from '../src/transports/object_resolver.js';

const ROOT = process.cwd();
const EVIDENCE_DIR = resolve(ROOT, 'evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07');
const OVERLAY_DIR = resolve(ROOT, 'evidence/integration/w12-governed-overlay-2026-12-06');
const HANDOFF_DIR = resolve(ROOT, 'evidence/integration/w12-order8-identity-handoff-2026-12-06');

function sha256File(relPath: string): string {
  return createHash('sha256').update(readFileSync(resolve(ROOT, relPath))).digest('hex');
}

function gitBlobSha1(relPath: string): string {
  const buf = readFileSync(resolve(ROOT, relPath));
  return createHash('sha1')
    .update(Buffer.from(`blob ${buf.length}\0`, 'utf8'))
    .update(buf)
    .digest('hex');
}

function cloneCorrection(): ExchangeListingDateGovernanceV1 {
  return JSON.parse(JSON.stringify(ASKAUTOLTD_BSE_LISTING_DATE_CORRECTION)) as ExchangeListingDateGovernanceV1;
}

describe('W12 ASKAUTOLTD BSE Notice 20231113-37 + Option 2 Evidence Custody (2023-11-15)', () => {
  it('ASK-BSE-01: keeps frozen ODR v1.0, D05 deposit, overlay v1, SHA-1-pinned corrections, and Order 8 handoff byte-identical', () => {
    assert.equal(
      sha256File('docs/integration/W12-ODR-GROUP1-2026-12-06.md'),
      'aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f',
    );
    assert.equal(
      sha256File('evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json'),
      'b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4',
    );
    assert.equal(
      gitBlobSha1('src/identity/d05_listing_corrections.ts'),
      '1c6b42483240e59e21fe73f8bb4a5ec26fb75774',
    );
    assert.equal(
      sha256File('evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json'),
      '3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346',
    );
    assert.equal(
      sha256File('evidence/integration/w12-governed-overlay-2026-12-06/manifest.json'),
      'e6107b59c761b67bff145c1b15cb03b8ec0524aed85feb859ed3d94050868707',
    );
    assert.equal(
      sha256File('evidence/integration/w12-governed-overlay-2026-12-06/pa_decisions_w12_supplement.json'),
      'b4de7ca2824f954057d2bf556a4faa49cbbc41780b6318bb95653cb2abd55431',
    );
    assert.equal(
      sha256File('evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_listing_variant_supplement_v1.json'),
      '2845f552dce8e3289fada463434cf73dc3f681038896e599b874f7da91c2d6a3',
    );
    assert.equal(
      sha256File('src/identity/d05_w12_overlay_data.ts'),
      '3c151be0572e0d776ead0b68dcfd4f52f0ffd7fcb87acd88dd9f324d09db2555',
    );
    // Staged Order 8 handoff remains untouched (not regenerated)
    assert.equal(
      sha256File('evidence/integration/w12-order8-identity-handoff-2026-12-06/identity/eligible-roster.json'),
      '2274784bece6045a9b9ad943f09a616b0782c527dbae25afd578768ff21a136b',
    );
    assert.equal(
      sha256File('evidence/integration/w12-order8-identity-handoff-2026-12-06/identity/listing-map.json'),
      '5bf86195bf3a17c230857e0af7e24a7d9db3078abaf07024bff5e3f53fa65cc2',
    );
    assert.equal(
      sha256File('evidence/integration/w12-order8-identity-handoff-2026-12-06/identity/corporate-actions.json'),
      'd6bc14d1b676260bb0f1c2280e62956d3f6a7e07b9b9265a73b49f821185ffcd',
    );
    assert.equal(
      sha256File('evidence/integration/w12-order8-identity-handoff-2026-12-06/provisioning-report.json'),
      'e01e963cb65c3ed7e7d47bb31a210538bb83e2c1972de9f1c3879bc3e9a069d0',
    );
  });

  it('ASK-BSE-02: verifies all 5 on-disk custody hashes, raw file headers, and exact parity with canonical acceptance-record.json v1.1', () => {
    assert.equal(
      sha256File('docs/integration/W12-ASKAUTOLTD-BSE-LISTING-DATE-ACCEPTANCE-2026-12-07.md'),
      ASKAUTOLTD_BSE_ACCEPTANCE_DOC_SHA256,
    );
    const manifestRaw = readFileSync(resolve(EVIDENCE_DIR, 'acceptance-record.json'));
    assert.equal(sha256Hex(manifestRaw), ASKAUTOLTD_BSE_ACCEPTANCE_MANIFEST_SHA256);

    const rec = JSON.parse(manifestRaw.toString('utf8')) as {
      schemaVersion: string;
      documentId: string;
      version: string;
      status: string;
      acceptedOption: string;
      priorAcceptedOption: string;
      acceptanceDateUtc: string;
      governanceDocPath: string;
      parentFrozenOdr: { sha256: string; mutated: boolean };
      subject: {
        issuer: string;
        cin: string;
        isin: string;
        bseScripCode: string;
        bseSecurityId: string;
        bseAbbreviatedNameOnBolt: string;
        bseAdmissionDayGroupRaw: string;
        bseSecurityIdDiscrepancyPreserved: {
          pinnedBseMasterSecurityId: string;
          bseNoticeBoltScripId: string;
          bseNoticeAbbreviatedName: string;
          annualReportFy24BseStockCodeLabel: string;
          annualReportPdfPage: number;
          annualReportPrintedPage: number;
          resolved: boolean;
          resolvedForAttribute: string;
          resolvedValue: string;
          resolvedByEvidenceId: string;
          resolvedByNoticeNo: string;
        };
      };
      acceptedDecision: {
        acceptedDate: string;
        corroboratedBseApprovalDate: string;
        admissionDayBseGroupRaw: string;
        admissionDayBseGroupTrimmed: string;
        admissionDayBseGroupVerified: boolean;
        nseDateSubstituted: boolean;
      };
      primaryExchangeNotice: {
        noticeNo: string;
        noticeDate: string;
        sourceUrl: string;
        sha256: string;
        byteLength: number;
        verbatimOperativeSentence: string;
      };
      acceptedEvidence: Array<{
        id: string;
        label: string;
        filename: string;
        mediaType: string;
        custodyPath: string;
        originalExchangeArchiveUrl: string;
        origin: string;
        sha256: string;
        byteLength: number;
        pageCount?: number;
        documentDate?: string;
        coverLetterDate?: string;
        supportingPdfPages?: Array<{ pdfPage: number }>;
        establishesBseGroupB: boolean;
      }>;
      pinnedD05Reference: {
        bseCleanedCsvSha256: string;
        bseCleanedCsvRow: number;
        recordedFields: { groupRaw: string };
      };
      mandatoryProvenanceLimitations: Array<{ code: string; statement: string }>;
    };
    assert.equal(Object.prototype.hasOwnProperty.call(rec, 'sha256'), false);
    assert.equal(rec.schemaVersion, BSE_LISTING_DATE_EVIDENCE_SCHEMA);
    assert.equal(rec.documentId, ASKAUTOLTD_BSE_ACCEPTANCE_DOC_ID);
    assert.equal(rec.version, '1.1');
    assert.equal(rec.parentFrozenOdr.mutated, false);

    // Verify all 5 custodied files in SHA256SUMS.txt
    const checksumLines = readFileSync(resolve(EVIDENCE_DIR, 'SHA256SUMS.txt'), 'utf8')
      .trim()
      .split(/\r?\n/);
    assert.equal(checksumLines.length, 5);
    for (const line of checksumLines) {
      const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
      assert.ok(match, `malformed SHA256SUMS line: ${line}`);
      const bytes = readFileSync(resolve(EVIDENCE_DIR, match[2]!));
      assert.equal(sha256Hex(bytes), match[1], `digest mismatch for ${match[2]}`);
      if (match[2]!.endsWith('.pdf')) {
        assert.equal(bytes.subarray(0, 5).toString('ascii'), '%PDF-', `PDF header for ${match[2]}`);
        assert.ok(bytes.subarray(bytes.length - 64).toString('latin1').includes('%%EOF'), `PDF EOF for ${match[2]}`);
      } else if (match[2]!.endsWith('.html')) {
        const htmlText = bytes.toString('utf8');
        assert.ok(htmlText.includes("list of 'B ' Group of Securities"));
        assert.ok(htmlText.includes('20231113-37'));
        assert.ok(htmlText.includes('ASKAUTOLTD'));
        assert.ok(htmlText.includes('544022'));
        assert.ok(htmlText.includes('INE491J01022'));
      }
    }

    const c = ASKAUTOLTD_BSE_LISTING_DATE_CORRECTION;
    assert.equal(validateExchangeListingDateGovernanceV1(c).isValid, true);
    assert.equal(c.schemaVersion, SECURITY_MASTER_LISTING_DATE_GOVERNANCE_SCHEMA_VERSION);
    assert.equal(c.isin, rec.subject.isin);
    assert.equal(c.issuer, rec.subject.issuer);
    assert.equal(c.cin, rec.subject.cin);
    assert.equal(c.scripCode, rec.subject.bseScripCode);
    assert.equal(c.pinnedMasterSecurityId, rec.subject.bseSecurityId);
    assert.equal(c.boltAbbreviatedName, rec.subject.bseAbbreviatedNameOnBolt);
    assert.equal(c.acceptedDate, rec.acceptedDecision.acceptedDate);
    assert.equal(c.corroboratedApprovalDate, rec.acceptedDecision.corroboratedBseApprovalDate);
    assert.equal(c.nseDateSubstituted, false);
    assert.equal(c.exchangeNoticeRetrieved, true);
    assert.equal(c.primaryExchangeNoticeNo, rec.primaryExchangeNotice.noticeNo);
    assert.equal(c.primaryExchangeNoticeDate, rec.primaryExchangeNotice.noticeDate);
    assert.equal(c.primaryExchangeNoticeUrl, rec.primaryExchangeNotice.sourceUrl);
    assert.equal(c.primaryExchangeNoticeOperativeSentence, rec.primaryExchangeNotice.verbatimOperativeSentence);
    assert.equal(c.acceptanceDateUtc, rec.acceptanceDateUtc);
    assert.equal(c.governanceDocPath, rec.governanceDocPath);
    assert.equal(c.parentFrozenOdrSha256, rec.parentFrozenOdr.sha256);
    assert.equal(c.status, rec.status);
    assert.equal(c.evidenceRoute, rec.acceptedOption);

    // Preserved discrepancy resolved in favour of BSE Notice 20231113-37 for BSE Security ID
    const d = rec.subject.bseSecurityIdDiscrepancyPreserved;
    assert.equal(c.symbolDiscrepancy?.pinnedBseMasterSecurityId, d.pinnedBseMasterSecurityId);
    assert.equal(c.symbolDiscrepancy?.bseNoticeBoltScripId, 'ASKAUTOLTD');
    assert.equal(c.symbolDiscrepancy?.bseNoticeAbbreviatedName, 'ASKAUTOLTD');
    assert.equal(c.symbolDiscrepancy?.conflictingFilingLabel, d.annualReportFy24BseStockCodeLabel);
    assert.equal(c.symbolDiscrepancy?.filingPdfPage, d.annualReportPdfPage);
    assert.equal(c.symbolDiscrepancy?.filingPrintedPage, d.annualReportPrintedPage);
    assert.equal(c.symbolDiscrepancy?.resolved, true);
    assert.equal(d.resolved, true);
    assert.equal(c.symbolDiscrepancy?.resolvedByEvidenceId, 'EV-0');
    assert.equal(c.symbolDiscrepancy?.resolvedByNoticeNo, '20231113-37');
    assert.equal(c.symbolDiscrepancy?.resolvedValue, 'ASKAUTOLTD');

    // Exact admission-day group 'B ' (trailing space verbatim) + Nov 2026 snapshot parity
    assert.equal(c.historicalGroupOnListingDate.group, 'B ');
    assert.equal(c.historicalGroupOnListingDate.groupTrimmed, 'B');
    assert.equal(c.historicalGroupOnListingDate.verified, true);
    assert.equal(c.historicalGroupOnListingDate.verifiedByEvidenceId, 'EV-0');
    assert.equal(rec.acceptedDecision.admissionDayBseGroupRaw, 'B ');
    assert.equal(
      c.historicalGroupOnListingDate.laterMasterSnapshot.groupRaw,
      rec.pinnedD05Reference.recordedFields.groupRaw,
    );
    assert.equal(
      c.historicalGroupOnListingDate.laterMasterSnapshot.sourceSha256,
      rec.pinnedD05Reference.bseCleanedCsvSha256,
    );
    assert.equal(
      c.historicalGroupOnListingDate.laterMasterSnapshot.row,
      rec.pinnedD05Reference.bseCleanedCsvRow,
    );

    // Exact 5 evidence items parity + on-disk byte/hash match
    assert.equal(c.acceptedEvidence.length, 5);
    assert.equal(c.acceptedEvidence[0]!.sha256, ASKAUTOLTD_BSE_NOTICE_20231113_37_HTML_SHA256);
    assert.equal(c.acceptedEvidence[1]!.sha256, ASKAUTOLTD_BSE_NOTICE_ANNEXURE_I_PDF_SHA256);
    assert.equal(c.acceptedEvidence[2]!.sha256, ASKAUTOLTD_BSE_NOTICE_ANNEXURE_II_PDF_SHA256);
    assert.equal(c.acceptedEvidence[3]!.sha256, ASKAUTOLTD_BSE_EVIDENCE_Q3_FY24_PDF_SHA256);
    assert.equal(c.acceptedEvidence[4]!.sha256, ASKAUTOLTD_BSE_EVIDENCE_AR_FY24_PDF_SHA256);
    for (let i = 0; i < 5; i += 1) {
      const tsEv = c.acceptedEvidence[i]!;
      const jsonEv = rec.acceptedEvidence[i]!;
      assert.equal(tsEv.id, jsonEv.id);
      assert.equal(tsEv.label, jsonEv.label);
      assert.equal(tsEv.filename, jsonEv.filename);
      assert.equal(tsEv.custodyPath, jsonEv.custodyPath);
      assert.equal(tsEv.originalExchangeArchiveUrl, jsonEv.originalExchangeArchiveUrl);
      assert.equal(tsEv.origin, jsonEv.origin);
      assert.equal(tsEv.sha256, jsonEv.sha256);
      assert.equal(tsEv.byteLength, jsonEv.byteLength);
      assert.equal(tsEv.pageCount, jsonEv.pageCount);
      assert.equal(tsEv.documentDate, jsonEv.documentDate ?? jsonEv.coverLetterDate);
      if (jsonEv.supportingPdfPages !== undefined) {
        assert.deepEqual(
          tsEv.supportingPdfPages,
          jsonEv.supportingPdfPages.map((p) => p.pdfPage),
        );
      }
      assert.equal(tsEv.establishesBseGroupB, jsonEv.establishesBseGroupB);
      const diskBuf = readFileSync(resolve(ROOT, tsEv.custodyPath));
      assert.equal(diskBuf.length, tsEv.byteLength);
      assert.equal(sha256Hex(diskBuf), tsEv.sha256);
    }

    // Exact 7 retained limitation statements verbatim
    assert.deepEqual(c.mandatoryProvenanceLimitations, rec.mandatoryProvenanceLimitations);
    assert.equal(getW12BseListingDateCorrectionByIsin('INE491J01022'), c);
  });

  it('ASK-BSE-03: runtime SecurityMaster & ObjectResolverService expose BSE 2023-11-15 with Notice 20231113-37 provenance without mutating raw master or NSE listing', () => {
    resetGovernedAuthenticatedSecurityMasterCache();
    const sm = getGovernedAuthenticatedSecurityMaster();
    assert.deepEqual(sm.listingDateCorrectionRevision, W12_BSE_LISTING_DATE_CORRECTION_REVISION);

    const ask = sm.getEntity('EQ_ASKAUTOLTD_IN');
    assert.ok(ask);
    const nse = ask.listings.find((l) => l.exchange === 'NSE');
    const bse = ask.listings.find((l) => l.exchange === 'BSE');
    assert.ok(nse && bse);

    // NSE listing & D5 treatment untouched (seriesVariants not retired)
    assert.equal(nse.effectiveFrom, undefined);
    assert.equal(nse.listingDateGovernance, undefined);
    assert.equal(ask.specialIssuerTreatment?.code, 'D5_ASKAUTOLTD_SERIES_DISCREPANCY');
    assert.equal(ask.specialIssuerTreatment?.authoritativeExchange, 'NSE');
    assert.equal(ask.specialIssuerTreatment?.authoritativeSeries, 'EQ');
    assert.equal(ask.specialIssuerTreatment?.preserveRawBrokerSeries, 'B');
    assert.equal(ask.specialIssuerTreatment?.rawBrokerSecurityId, 'ISIN:INE491J01022:B');

    // BSE listing carries accepted 2023-11-15 date + provenance + NO invented series/group keys on ExchangeListing
    assert.equal(bse.symbol, 'ASKAUTOLTD');
    assert.equal(bse.scripCode, '544022');
    assert.equal(bse.effectiveFrom, '2023-11-15');
    assert.deepEqual(bse.listingDateGovernance, ASKAUTOLTD_BSE_LISTING_DATE_CORRECTION);
    assert.equal('series' in bse, false);
    assert.equal('group' in bse, false);

    // Effective-dated BSE resolution: resolves on/after 2023-11-15, fails closed before; ASK is NOT aliased
    assert.equal(
      sm.resolveCompanyId({ identifierType: 'BSE_SYMBOL', identifierValue: 'ASKAUTOLTD', asOf: '2023-11-15T00:00:00.000Z' }),
      'EQ_ASKAUTOLTD_IN',
    );
    assert.equal(
      sm.resolveCompanyId({ identifierType: 'COMPOSITE_TICKER', identifierValue: 'BSE:544022', asOf: '2023-11-15T00:00:00.000Z' }),
      'EQ_ASKAUTOLTD_IN',
    );
    assert.throws(() =>
      sm.resolveCompanyId({ identifierType: 'BSE_SYMBOL', identifierValue: 'ASKAUTOLTD', asOf: '2023-11-14T23:59:59.999Z' }),
    );
    assert.throws(() =>
      sm.resolveCompanyId({ identifierType: 'COMPOSITE_TICKER', identifierValue: 'BSE:544022', asOf: '2023-11-14T23:59:59.999Z' }),
    );
    assert.throws(() =>
      sm.resolveCompanyId({ identifierType: 'BSE_SYMBOL', identifierValue: 'ASK', asOf: '2026-12-06T00:00:00.000Z' }),
    );

    // All other 2,389 entities untouched by reference in applyW12BseListingDateCorrections
    const applied = applyW12BseListingDateCorrections(D05_AUTHENTICATED_UNIVERSE_ENTITIES);
    assert.equal(applied.length, 2390);
    let unchangedRefs = 0;
    for (let i = 0; i < D05_AUTHENTICATED_UNIVERSE_ENTITIES.length; i += 1) {
      const raw = D05_AUTHENTICATED_UNIVERSE_ENTITIES[i]!;
      if (raw.isin === 'INE491J01022') {
        assert.notStrictEqual(applied[i], raw);
        assert.equal(raw.listings.find((l) => l.exchange === 'BSE')?.effectiveFrom, undefined);
        assert.equal(raw.listings.find((l) => l.exchange === 'BSE')?.listingDateGovernance, undefined);
      } else {
        assert.strictEqual(applied[i], raw);
        unchangedRefs += 1;
      }
    }
    assert.equal(unchangedRefs, 2389);

    // Raw un-overlaid projection omits revision & per-listing date
    const rawSm = getGovernedAuthenticatedSecurityMasterRaw();
    assert.equal(rawSm.listingDateCorrectionRevision, undefined);
    assert.equal(
      rawSm.getEntity('EQ_ASKAUTOLTD_IN')?.listings.find((l) => l.exchange === 'BSE')?.effectiveFrom,
      undefined,
    );

    // ObjectResolverService Contract C7 passthrough keeps listingsEffectiveDated: false
    const resolver = new ObjectResolverService(sm);
    const resolvedAsk = resolver.resolveObject({ identifierType: 'ISIN', identifierValue: 'INE491J01022' });
    const resolvedBse = resolvedAsk.listings.find((l) => l.exchange === 'BSE');
    const resolvedNse = resolvedAsk.listings.find((l) => l.exchange === 'NSE');
    assert.equal(resolvedBse?.effectiveFrom, '2023-11-15');
    assert.equal(resolvedBse?.listingDateGovernance?.primaryExchangeNoticeNo, '20231113-37');
    assert.equal(resolvedBse?.listingDateGovernance?.historicalGroupOnListingDate.group, 'B ');
    assert.equal(resolvedBse?.listingDateGovernance?.symbolDiscrepancy?.conflictingFilingLabel, 'ASK (544022)');
    assert.equal(resolvedBse?.listingDateGovernance?.symbolDiscrepancy?.resolved, true);
    assert.equal(resolvedBse?.listingDateGovernance?.symbolDiscrepancy?.resolvedByEvidenceId, 'EV-0');
    assert.equal(resolvedNse?.effectiveFrom, undefined);
    assert.equal('effectiveFrom' in resolvedNse!, false);
    assert.equal(resolvedAsk.integrity.temporal.listingsEffectiveDated, false);
    assert.equal(resolvedAsk.integrity.recordOrigin.classification, 'UNKNOWN');
    assert.equal(resolvedAsk.integrity.consumerEligibility, 'NOT_ASSERTED');

    // Uncorrected entity listings have no spurious keys
    const resolvedInfy = resolver.resolveObject({ identifierType: 'NSE_SYMBOL', identifierValue: 'INFY' });
    for (const l of resolvedInfy.listings) {
      assert.equal('effectiveFrom' in l, false);
      assert.equal('listingDateGovernance' in l, false);
    }

    // Browser-safety: zero node:* imports in d05_w12_listing_date_corrections.ts
    const srcText = readFileSync(resolve(ROOT, 'src/identity/d05_w12_listing_date_corrections.ts'), 'utf8');
    assert.equal(/from\s+['"]node:/.test(srcText), false);
  });

  it('ASK-BSE-04: SecurityMaster.registerEntity honors per-listing effectiveFrom independently of entity-level NSE effectiveFrom', () => {
    const customSm = new SecurityMaster();
    customSm.registerEntity({
      companyId: 'EQ_TEST_DUAL_IN',
      isin: 'INE000A01001',
      companyName: 'Test Dual Listed Ltd',
      industry: 'Test',
      sector: 'Test',
      effectiveFrom: '2026-04-20T00:00:00.000Z',
      listings: [
        { exchange: 'NSE', symbol: 'TESTDUAL', status: 'ACTIVE', lotSize: 1, tickSize: 0.05 },
        { exchange: 'BSE', symbol: 'TESTDUAL', scripCode: '500999', status: 'ACTIVE', lotSize: 1, tickSize: 0.05, effectiveFrom: '1995-01-10' },
      ],
    });
    assert.equal(
      customSm.resolveCompanyId({ identifierType: 'COMPOSITE_TICKER', identifierValue: 'BSE:500999', asOf: '2020-06-01T00:00:00.000Z' }),
      'EQ_TEST_DUAL_IN',
    );
    assert.throws(() =>
      customSm.resolveCompanyId({ identifierType: 'NSE_SYMBOL', identifierValue: 'TESTDUAL', asOf: '2020-06-01T00:00:00.000Z' }),
    );
    assert.throws(() =>
      customSm.resolveCompanyId({ identifierType: 'COMPOSITE_TICKER', identifierValue: 'BSE:500999', asOf: '1995-01-09T23:59:59.999Z' }),
    );
  });

  it('ASK-BSE-05: validator and applicator fail closed on NSE substitution, bad dates, missing notice, invalid Group B basis, unbacked conflict resolution, or missing limitations', () => {
    const badCases: Array<[string, () => ExchangeListingDateGovernanceV1, string]> = [
      [
        'NSE date substitution forbidden',
        () => ({ ...cloneCorrection(), nseDateSubstituted: true as unknown as false }),
        'NSE_DATE_SUBSTITUTION_FORBIDDEN',
      ],
      [
        'invalid calendar date rollover',
        () => ({ ...cloneCorrection(), acceptedDate: '2023-02-30' }),
        'INVALID_LISTING_DATE',
      ],
      [
        'primary notice route with exchangeNoticeRetrieved=false',
        () => ({ ...cloneCorrection(), exchangeNoticeRetrieved: false }),
        'PRIMARY_NOTICE_REQUIRED',
      ],
      [
        'Option-2-only route with exchangeNoticeRetrieved=true',
        () => ({ ...cloneCorrection(), evidenceRoute: 'OPTION_2_ISSUER_STATUTORY_FILINGS' }),
        'OPTION2_NOTICE_CONTRADICTION',
      ],
      [
        'issuer filing claiming establishesBseGroupB=true',
        () => {
          const c = cloneCorrection();
          (c.acceptedEvidence[3] as { establishesBseGroupB: boolean }).establishesBseGroupB = true;
          return c;
        },
        'GROUP_VERIFICATION_CONTRADICTION',
      ],
      [
        'unverified historical group claiming B ',
        () => {
          const c = cloneCorrection();
          (c.historicalGroupOnListingDate as { verified: boolean }).verified = false;
          return c;
        },
        'UNVERIFIED_HISTORICAL_GROUP_CLAIMED',
      ],
      [
        'symbol discrepancy resolved pointing to issuer filing instead of exchange notice',
        () => {
          const c = cloneCorrection();
          (c.symbolDiscrepancy as { resolvedByEvidenceId: string }).resolvedByEvidenceId = 'EV-2';
          return c;
        },
        'SYMBOL_DISCREPANCY_SILENTLY_RESOLVED',
      ],
      [
        'missing retained limitation code',
        () => {
          const c = cloneCorrection();
          (c as unknown as { mandatoryProvenanceLimitations: unknown[] }).mandatoryProvenanceLimitations =
            c.mandatoryProvenanceLimitations.filter((l) => l.code !== 'INTERIM_BSE_GROUP_HISTORY_UNVERIFIED');
          return c;
        },
        'MISSING_MANDATORY_LIMITATION',
      ],
      [
        'malformed evidence sha256',
        () => {
          const c = cloneCorrection();
          (c.acceptedEvidence[0] as { sha256: string }).sha256 = 'BADHEX';
          return c;
        },
        'STRUCTURAL_MALFORMATION',
      ],
    ];

    for (const [label, build, expectedCode] of badCases) {
      const check = validateExchangeListingDateGovernanceV1(build());
      assert.equal(check.isValid, false, `${label}: expected invalid`);
      assert.ok(
        check.anomalyCodes.includes(expectedCode),
        `${label}: expected ${expectedCode}, got ${JSON.stringify(check.anomalyCodes)}`,
      );
      assert.throws(() => applyW12BseListingDateCorrections(D05_AUTHENTICATED_UNIVERSE_ENTITIES, [build()]), label);
    }

    // Wrong scripCode against master fails closed
    assert.throws(() =>
      applyW12BseListingDateCorrections(D05_AUTHENTICATED_UNIVERSE_ENTITIES, [
        { ...cloneCorrection(), scripCode: '500194' },
      ]),
    );
    // Duplicate correction fails closed
    assert.throws(() =>
      applyW12BseListingDateCorrections(D05_AUTHENTICATED_UNIVERSE_ENTITIES, [
        cloneCorrection(),
        cloneCorrection(),
      ]),
    );
  });

  it('ASK-BSE-06: W04 Mapping-2 consumes canonical acceptance-record.json v1.1 fail-closed, clears admission-day Group B blocker only, and preserves BSE exported=0 + byte-identical identity files', () => {
    const accRaw = readFileSync(resolve(EVIDENCE_DIR, 'acceptance-record.json'));
    const accSha = sha256Hex(accRaw);
    const accJson = JSON.parse(accRaw.toString('utf8')) as Record<string, unknown>;
    const accInput = { ...accJson, sha256: accSha };

    const s64Raw = readFileSync(resolve(OVERLAY_DIR, 'w12_irr_issuer_key_supplement_v1.json'));
    const sSecRaw = readFileSync(resolve(OVERLAY_DIR, 'w12_irr_sector_mapping_supplement_v1.json'));
    const sVarRaw = readFileSync(resolve(OVERLAY_DIR, 'w12_irr_listing_variant_supplement_v1.json'));
    const p7Raw = readFileSync(resolve(ROOT, 'evidence/dhan-p7/qualification-manifest.json'));
    const p7 = JSON.parse(p7Raw.toString('utf8'));
    const scopeIsins = readFileSync(resolve(HANDOFF_DIR, 'scope-65-isins.txt'), 'utf8')
      .split(/\r?\n/)
      .filter(Boolean);

    // 1. Mapping-1 refuses bseListingDateEvidence with MAPPING_2_REQUIRED
    const m1 = buildIrrIdentitySources({
      masterEntities: D05_AUTHENTICATED_UNIVERSE_ENTITIES,
      masterRevision: D05_AUTHENTICATED_UNIVERSE_SOURCE_REVISION,
      mappingVersion: IRR_IDENTITY_EXPORT_MAPPING_VERSION,
      bseListingDateEvidence: [accInput],
      acceptedWithheld: 2,
    });
    assert.equal(m1.report.result, 'REFUSED');
    assert.ok(m1.report.refusals.some((r) => r.code === 'MAPPING_2_REQUIRED'));

    // 2. Mapping-2 WITH bseListingDateEvidence v1.1 passes, records provenance & 3 remaining blockers, keeps bse.exported=0 & identity files byte-identical
    const baseOpts = {
      masterEntities: D05_AUTHENTICATED_UNIVERSE_ENTITIES,
      masterRevision: D05_AUTHENTICATED_UNIVERSE_SOURCE_REVISION,
      mappingVersion: IRR_IDENTITY_EXPORT_MAPPING_2_VERSION,
      deliveryScope: 'PORTFOLIO_SUBSET' as const,
      scopeIsins,
      p7: { sha256: sha256Hex(p7Raw), generatedAtUtc: p7.generatedAtUtc ?? null, records: p7.records },
      issuerKeySupplement: { ...JSON.parse(s64Raw.toString('utf8')), sha256: sha256Hex(s64Raw) },
      sectorMappingSupplement: { ...JSON.parse(sSecRaw.toString('utf8')), sha256: sha256Hex(sSecRaw) },
      listingVariantSupplement: { ...JSON.parse(sVarRaw.toString('utf8')), sha256: sha256Hex(sVarRaw) },
      requiredIsins: scopeIsins,
      acceptedWithheld: 2,
    };
    const withoutEv = buildIrrIdentitySources(baseOpts);
    assert.equal(withoutEv.report.result, 'PASS');
    assert.equal(withoutEv.report.inputs.bseListingDateEvidence, undefined);
    assert.equal(withoutEv.report.coverage.listings.bse.withAcceptedListingDate, undefined);

    const withEv = buildIrrIdentitySources({ ...baseOpts, bseListingDateEvidence: [accInput] });
    assert.equal(withEv.report.result, 'PASS', JSON.stringify(withEv.report.refusals));
    assert.equal(withEv.report.coverage.listings.bse.exported, 0);
    assert.equal(withEv.report.coverage.listings.bse.withAcceptedListingDate, 1);
    assert.ok(withEv.report.limitations.some((l) => l.code === 'BSE_LISTINGS_NOT_EXPORTED'));

    const evSummary = withEv.report.inputs.bseListingDateEvidence;
    assert.ok(evSummary && evSummary.supplied === true && evSummary.count === 1);
    const evRec = evSummary.records[0]!;
    assert.equal(evRec.documentId, ASKAUTOLTD_BSE_ACCEPTANCE_DOC_ID);
    assert.equal(evRec.sha256, accSha);
    assert.equal(evRec.isin, 'INE491J01022');
    assert.equal(evRec.bseScripCode, '544022');
    assert.equal(evRec.cin, 'L34300DL1988PLC030342');
    assert.equal(evRec.acceptedDate, '2023-11-15');
    assert.equal(evRec.primaryExchangeNoticeNo, '20231113-37');
    assert.equal(evRec.admissionDayBseGroupRaw, 'B ');
    assert.deepEqual(
      evRec.evidencePdfSha256s,
      [
        ASKAUTOLTD_BSE_NOTICE_20231113_37_HTML_SHA256,
        ASKAUTOLTD_BSE_NOTICE_ANNEXURE_I_PDF_SHA256,
        ASKAUTOLTD_BSE_NOTICE_ANNEXURE_II_PDF_SHA256,
        ASKAUTOLTD_BSE_EVIDENCE_Q3_FY24_PDF_SHA256,
        ASKAUTOLTD_BSE_EVIDENCE_AR_FY24_PDF_SHA256,
      ].sort(),
    );
    assert.deepEqual(
      evRec.preservedLimitationCodes,
      [...MANDATORY_BSE_EXCHANGE_NOTICE_RETAINED_LIMITATION_CODES].sort(),
    );
    assert.equal(evRec.symbolDiscrepancyResolved, true);
    assert.equal(evRec.historicalGroupBVerified, true);
    assert.equal(evRec.exchangeNoticeRetrieved, true);
    assert.deepEqual(evRec.bseEmissionBlockedBy, [
      'IRR_CLOSED_LISTING_SERIES',
      'BSE_SYMBOL_CONVENTION_UNDECIDED',
      'BSE_LISTING_EMISSION_NOT_AUTHORIZED',
    ]);

    // Emitted identity files stay byte-identical to omitted run and staged Order 8 handoff (NSE seriesVariants ['B'] retained)
    for (const fileName of ['eligible-roster.json', 'listing-map.json', 'corporate-actions.json'] as const) {
      assert.equal(withEv.artifacts!.files[fileName], withoutEv.artifacts!.files[fileName], fileName);
      assert.equal(
        withEv.artifacts!.files[fileName],
        readFileSync(resolve(HANDOFF_DIR, 'identity', fileName), 'utf8'),
        `Order 8 parity for ${fileName}`,
      );
    }

    // 3. Fail-closed refusal matrix
    const cloneAcc = () => JSON.parse(JSON.stringify(accInput)) as Record<string, unknown>;
    const refusedCases: Array<[string, unknown, string]> = [
      ['empty array', [], 'BSE_LISTING_DATE_EVIDENCE_MALFORMED'],
      ['wrong schemaVersion', [{ ...cloneAcc(), schemaVersion: 'OTHER' }], 'BSE_LISTING_DATE_EVIDENCE_MALFORMED'],
      ['bad sha256', [{ ...cloneAcc(), sha256: 'bad' }], 'BSE_LISTING_DATE_EVIDENCE_MALFORMED'],
      [
        'NSE date substitution',
        [
          (() => {
            const x = cloneAcc();
            (x.acceptedDecision as Record<string, unknown>).nseDateSubstituted = true;
            return x;
          })(),
        ],
        'BSE_LISTING_DATE_EVIDENCE_INVALID',
      ],
      [
        'invalid calendar date',
        [
          (() => {
            const x = cloneAcc();
            (x.acceptedDecision as Record<string, unknown>).acceptedDate = '2023-02-29';
            return x;
          })(),
        ],
        'BSE_LISTING_DATE_EVIDENCE_INVALID',
      ],
      [
        'resolved symbol discrepancy pointing to non-notice EV-2',
        [
          (() => {
            const x = cloneAcc();
            ((x.subject as Record<string, unknown>).bseSecurityIdDiscrepancyPreserved as Record<string, unknown>).resolvedByEvidenceId = 'EV-2';
            return x;
          })(),
        ],
        'BSE_LISTING_DATE_EVIDENCE_INVALID',
      ],
      [
        'Option-2-only forbids resolved=true symbol discrepancy',
        [
          (() => {
            const x = cloneAcc();
            x.acceptedOption = 'OPTION_2_ISSUER_STATUTORY_FILINGS';
            return x;
          })(),
        ],
        'BSE_LISTING_DATE_EVIDENCE_INVALID',
      ],
      [
        'missing retained limitation code',
        [
          (() => {
            const x = cloneAcc();
            x.mandatoryProvenanceLimitations = (x.mandatoryProvenanceLimitations as Array<{ code: string }>).filter(
              (l) => l.code !== 'INTERIM_BSE_GROUP_HISTORY_UNVERIFIED',
            );
            return x;
          })(),
        ],
        'BSE_LISTING_DATE_EVIDENCE_INVALID',
      ],
      ['duplicate ISIN', [cloneAcc(), cloneAcc()], 'BSE_LISTING_DATE_EVIDENCE_DUPLICATE_ISIN'],
      [
        'ISIN outside selected scope',
        [
          (() => {
            const x = cloneAcc();
            (x.subject as Record<string, unknown>).isin = 'INE009A01021';
            (x.subject as Record<string, unknown>).bseScripCode = '500209';
            (x.subject as Record<string, unknown>).cin = 'L85110KA1981PLC013115';
            return x;
          })(),
        ],
        'BSE_LISTING_DATE_EVIDENCE_ISIN_NOT_EXPORTED',
      ],
      [
        'NSE-only ISIN GEEKAYWIRE rejected',
        [
          (() => {
            const x = cloneAcc();
            (x.subject as Record<string, unknown>).isin = 'INE669X01032';
            (x.subject as Record<string, unknown>).bseScripCode = '544022';
            (x.subject as Record<string, unknown>).cin = 'L63000TG1989PLC010271';
            return x;
          })(),
        ],
        'BSE_LISTING_DATE_EVIDENCE_MASTER_MISMATCH',
      ],
      [
        'wrong BSE scripCode rejected',
        [
          (() => {
            const x = cloneAcc();
            (x.subject as Record<string, unknown>).bseScripCode = '500194';
            return x;
          })(),
        ],
        'BSE_LISTING_DATE_EVIDENCE_MASTER_MISMATCH',
      ],
      [
        'CIN mismatch vs issuerKeySupplement rejected',
        [
          (() => {
            const x = cloneAcc();
            (x.subject as Record<string, unknown>).cin = 'L85110KA1981PLC013115';
            return x;
          })(),
        ],
        'BSE_LISTING_DATE_EVIDENCE_MASTER_MISMATCH',
      ],
    ];

    for (const [label, evPayload, expectedCode] of refusedCases) {
      const scope = label.includes('GEEKAYWIRE') ? ['INE669X01032'] : ['INE491J01022'];
      const res = buildIrrIdentitySources({
        masterEntities: D05_AUTHENTICATED_UNIVERSE_ENTITIES,
        masterRevision: D05_AUTHENTICATED_UNIVERSE_SOURCE_REVISION,
        mappingVersion: IRR_IDENTITY_EXPORT_MAPPING_2_VERSION,
        deliveryScope: 'PORTFOLIO_SUBSET',
        scopeIsins: scope,
        ...(label.includes('issuerKeySupplement')
          ? {
              issuerKeySupplement: {
                sha256: 'a'.repeat(64),
                schemaVersion: 'IPD_IRR_ISSUER_KEY_SUPPLEMENT_V1',
                sourceLabel: 'test',
                entries: [{ isin: 'INE491J01022', cin: 'L34300DL1988PLC030342', sourceRef: 'test' }],
              },
            }
          : {}),
        bseListingDateEvidence: evPayload as never,
        acceptedWithheld: 2,
      });
      assert.equal(res.report.result, 'REFUSED', label);
      assert.ok(
        res.report.refusals.some((r) => r.code === expectedCode),
        `${label}: expected ${expectedCode}, got ${JSON.stringify(res.report.refusals)}`,
      );
    }
  });

  it('ASK-BSE-07: CLI provision-irr-identity-sources.mjs accepts --bse-listing-date-evidence v1.1 into temp staging and refuses embedded top-level sha256', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'iips-ask-bse-'));
    try {
      const staging = join(tmp, 'staging');
      const run = spawnSync(
        process.execPath,
        [
          resolve(ROOT, 'scripts/provision-irr-identity-sources.mjs'),
          'generate',
          '--staging',
          staging,
          '--mapping-version',
          'IPD-IRR-IDENTITY-EXPORT-MAPPING-2',
          '--delivery-scope',
          'PORTFOLIO_SUBSET',
          '--scope-isins',
          resolve(HANDOFF_DIR, 'scope-65-isins.txt'),
          '--p7',
          resolve(ROOT, 'evidence/dhan-p7/qualification-manifest.json'),
          '--issuer-key-supplement',
          resolve(OVERLAY_DIR, 'w12_irr_issuer_key_supplement_v1.json'),
          '--sector-mapping-supplement',
          resolve(OVERLAY_DIR, 'w12_irr_sector_mapping_supplement_v1.json'),
          '--listing-variant-supplement',
          resolve(OVERLAY_DIR, 'w12_irr_listing_variant_supplement_v1.json'),
          '--bse-listing-date-evidence',
          resolve(EVIDENCE_DIR, 'acceptance-record.json'),
          '--required-isins',
          resolve(HANDOFF_DIR, 'scope-65-isins.txt'),
          '--accept-withheld',
          '2',
        ],
        { cwd: ROOT, encoding: 'utf8' },
      );
      assert.equal(run.status, 0, `stderr=${run.stderr}\nstdout=${run.stdout}`);
      assert.ok(run.stdout.includes('BSE listing-date evidence: 1 accepted record(s) (BSE emission remains 0)'));

      const rep = JSON.parse(readFileSync(join(staging, 'provisioning-report.json'), 'utf8')) as {
        inputs: {
          bseListingDateEvidence?: {
            supplied: boolean;
            count: number;
            records: Array<{
              sha256: string;
              acceptedDate: string;
              primaryExchangeNoticeNo?: string;
              admissionDayBseGroupRaw?: string;
              exchangeNoticeRetrieved: boolean;
              historicalGroupBVerified: boolean;
              symbolDiscrepancyResolved: boolean;
              bseEmissionBlockedBy: string[];
            }>;
          };
        };
        coverage: { listings: { bse: { exported: number; withAcceptedListingDate?: number } } };
      };
      assert.equal(rep.inputs.bseListingDateEvidence?.supplied, true);
      assert.equal(rep.inputs.bseListingDateEvidence?.count, 1);
      const r0 = rep.inputs.bseListingDateEvidence?.records[0];
      assert.equal(r0?.sha256, ASKAUTOLTD_BSE_ACCEPTANCE_MANIFEST_SHA256);
      assert.equal(r0?.acceptedDate, '2023-11-15');
      assert.equal(r0?.primaryExchangeNoticeNo, '20231113-37');
      assert.equal(r0?.admissionDayBseGroupRaw, 'B ');
      assert.equal(r0?.exchangeNoticeRetrieved, true);
      assert.equal(r0?.historicalGroupBVerified, true);
      assert.equal(r0?.symbolDiscrepancyResolved, true);
      assert.deepEqual(r0?.bseEmissionBlockedBy, [
        'IRR_CLOSED_LISTING_SERIES',
        'BSE_SYMBOL_CONVENTION_UNDECIDED',
        'BSE_LISTING_EMISSION_NOT_AUTHORIZED',
      ]);
      assert.equal(rep.coverage.listings.bse.exported, 0);
      assert.equal(rep.coverage.listings.bse.withAcceptedListingDate, 1);

      // Refuses ambiguous embedded top-level sha256 (exit 64)
      const badJsonPath = join(tmp, 'bad-embedded-sha.json');
      const rawObj = JSON.parse(readFileSync(resolve(EVIDENCE_DIR, 'acceptance-record.json'), 'utf8')) as Record<string, unknown>;
      writeFileSync(badJsonPath, JSON.stringify({ sha256: '0'.repeat(64), ...rawObj }), 'utf8');
      const badRun = spawnSync(
        process.execPath,
        [
          resolve(ROOT, 'scripts/provision-irr-identity-sources.mjs'),
          'generate',
          '--staging',
          join(tmp, 'staging-bad'),
          '--mapping-version',
          'IPD-IRR-IDENTITY-EXPORT-MAPPING-2',
          '--bse-listing-date-evidence',
          badJsonPath,
          '--no-p7',
          '--accept-withheld',
          '2',
        ],
        { cwd: ROOT, encoding: 'utf8' },
      );
      assert.equal(badRun.status, 64, `expected exit 64, got ${badRun.status}: ${badRun.stderr}`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
