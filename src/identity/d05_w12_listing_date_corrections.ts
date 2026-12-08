/**
 * Institutional Investment Platform System (IIPS)
 * W12 Additive Runtime BSE Listing-Date Corrections
 * (Primary BSE Notice 20231113-37 + Option 2 Corroborating Statutory Filing Custody)
 *
 * Canonical evidence & governance sources (NOT duplicated here — pinned by SHA-256 and
 * parity-verified in `tests/w12_askautoltd_bse_listing_date.test.ts`):
 *  - `docs/integration/W12-ASKAUTOLTD-BSE-LISTING-DATE-ACCEPTANCE-2026-12-07.md` (v1.1)
 *  - `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/acceptance-record.json` (v1.1)
 *  - `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/20231113-37.html` (EV-0)
 *  - `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/20231113-37-Annexure-I.pdf` (EV-0A)
 *  - `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/20231113-37-Annexure-II.pdf` (EV-0B)
 *  - `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/ASKAUTOLTD_12032024153007_SKM_C226i24031215200.pdf` (EV-1)
 *  - `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/932affa9-64bd-41e6-857d-f161ba4e3026.pdf` (EV-2)
 *
 * Design guarantees:
 *  - ADDITIVE & NON-MUTATING: never mutates the immutable 2026-11-08 D05 deposit,
 *    SHA-1-pinned `src/identity/d05_listing_corrections.ts`, frozen `W12-ODR-GROUP1-2026-12-06.md` v1.0,
 *    or frozen `w12_governed_overlay_65.json` (`3621fead...`).
 *  - DETERMINISTIC & BROWSER-SAFE: pure functions with zero `node:*` imports, clock, or I/O access.
 *  - FAIL-CLOSED: validates every correction via `validateExchangeListingDateGovernanceV1`, verifies
 *    exact ISIN / companyId / BSE scripCode / unique BSE listing row, preserves the FY24 Annual Report
 *    `ASK (544022)` source discrepancy (resolved factually to `ASKAUTOLTD` via Notice 20231113-37 without
 *    aliasing `ASK`), preserves all unresolved limitations, and invents no `series`/`group` fields on `ExchangeListing`.
 */

import {
  SECURITY_MASTER_LISTING_DATE_GOVERNANCE_SCHEMA_VERSION,
  validateExchangeListingDateGovernanceV1,
  type ExchangeListingDateGovernanceV1,
} from '../contracts/d05_security_master.js';
import type { ExchangeListing, SecurityMasterEntity } from './security_master.js';

export const ASKAUTOLTD_BSE_ACCEPTANCE_DOC_ID =
  'W12-ASKAUTOLTD-BSE-LISTING-DATE-ACCEPTANCE-2026-12-07' as const;
export const ASKAUTOLTD_BSE_ACCEPTANCE_DOC_SHA256 =
  'dc0969455c9745d0f08a12e1623344d5af5a280de865700a33d0c325e9a30fa2' as const;
export const ASKAUTOLTD_BSE_ACCEPTANCE_MANIFEST_SHA256 =
  'acb3bea0905da3f89283ce19a793c17b4ca6b2b02b2eb6da948608483f89ec68' as const;
export const ASKAUTOLTD_BSE_NOTICE_20231113_37_HTML_SHA256 =
  'd713f03248af3e3f5534accb887af2d0f627e71a08a7d9d0710110112cabb040' as const;
export const ASKAUTOLTD_BSE_NOTICE_ANNEXURE_I_PDF_SHA256 =
  '6bd5d3afc275e6138846fdfd892af4d654a88c0a265cd37ccdd78a7ced1094e2' as const;
export const ASKAUTOLTD_BSE_NOTICE_ANNEXURE_II_PDF_SHA256 =
  'da98be8615fa115493582abde3c871399a58db8a0c27a10af4ceb8ff8ca180bb' as const;
export const ASKAUTOLTD_BSE_EVIDENCE_Q3_FY24_PDF_SHA256 =
  '96c7aa79b10d95779644b5d8bae683d115b7537295747899563667cf9258f86b' as const;
export const ASKAUTOLTD_BSE_EVIDENCE_AR_FY24_PDF_SHA256 =
  '7b1b0ab16de3f3ae30934a8a64401b98db65d0493d6246db4d9af48a85419cd9' as const;

export const ASKAUTOLTD_BSE_LISTING_DATE_CORRECTION: ExchangeListingDateGovernanceV1 = Object.freeze({
  schemaVersion: SECURITY_MASTER_LISTING_DATE_GOVERNANCE_SCHEMA_VERSION,
  isin: 'INE491J01022',
  companyId: 'EQ_ASKAUTOLTD_IN',
  issuer: 'ASK Automotive Limited',
  cin: 'L34300DL1988PLC030342',
  exchange: 'BSE',
  scripCode: '544022',
  pinnedMasterSecurityId: 'ASKAUTOLTD',
  boltAbbreviatedName: 'ASKAUTOLTD',
  acceptedDate: '2023-11-15',
  corroboratedApprovalDate: '2023-11-13',
  status: 'ACCEPTED_EVIDENCE_ROUTE_ONLY',
  evidenceRoute: 'EXCHANGE_ISSUED_LISTING_NOTICE_PRIMARY_WITH_OPTION_2_CORROBORATION',
  priorEvidenceRoute: 'OPTION_2_ISSUER_STATUTORY_FILINGS',
  nseDateSubstituted: false,
  acceptanceRecordId: ASKAUTOLTD_BSE_ACCEPTANCE_DOC_ID,
  acceptanceRecordVersion: '1.1',
  acceptanceDateUtc: '2026-12-07',
  governanceDocPath: 'docs/integration/W12-ASKAUTOLTD-BSE-LISTING-DATE-ACCEPTANCE-2026-12-07.md',
  governanceDocSha256: ASKAUTOLTD_BSE_ACCEPTANCE_DOC_SHA256,
  acceptanceManifestPath:
    'evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/acceptance-record.json',
  acceptanceManifestSha256: ASKAUTOLTD_BSE_ACCEPTANCE_MANIFEST_SHA256,
  parentFrozenOdrSha256: 'aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f',
  exchangeNoticeRetrieved: true,
  primaryExchangeNoticeNo: '20231113-37',
  primaryExchangeNoticeDate: '2023-11-13',
  primaryExchangeNoticeUrl:
    'https://www.bseindia.com/markets/MarketInfo/DispNewNoticesCirculars.aspx?page=20231113-37',
  primaryExchangeNoticeOperativeSentence:
    "Trading Members of the Exchange are hereby informed that effective from Wednesday, November 15, 2023, the equity shares of ASK Automotive Limited shall be listed and admitted to dealings on the Exchange in the list of 'B ' Group of Securities.",
  historicalGroupOnListingDate: Object.freeze({
    group: 'B ',
    groupTrimmed: 'B',
    verified: true,
    verifiedByEvidenceId: 'EV-0',
    laterMasterSnapshot: Object.freeze({
      groupRaw: 'B ',
      snapshotDateLabel: 'November 2026 (bundle dated 2026-11-07)',
      sourcePath:
        'evidence/D05-Wave3/D05_Wave3_EQ_Source_and_Evidence_Bundle_2026-11-07.zip :: 01_source_material/BSE/BSE_ACTIVE_EQUITY_CLEANED.csv',
      sourceSha256: '66362fc392c820656ebfb0ab960da8d920a643e980bd3895c93418ae6c9a9947',
      row: 4175,
    }),
  }),
  symbolDiscrepancy: Object.freeze({
    pinnedBseMasterSecurityId: 'ASKAUTOLTD',
    bseNoticeBoltScripId: 'ASKAUTOLTD',
    bseNoticeAbbreviatedName: 'ASKAUTOLTD',
    conflictingFilingLabel: 'ASK (544022)',
    filingEvidenceId: 'EV-2',
    filingPdfPage: 71,
    filingPrintedPage: 68,
    resolved: true,
    resolvedForAttribute: 'bseSecurityId',
    resolvedValue: 'ASKAUTOLTD',
    resolvedByEvidenceId: 'EV-0',
    resolvedByNoticeNo: '20231113-37',
    note:
      "The FY 2023-24 Annual Report label 'ASK (544022)' (PDF p. 71 / printed p. 68, item g. Stock Code) " +
      'is preserved explicitly as an issuer-filing source discrepancy, now resolved in favour of primary ' +
      "BSE Listing Notice 20231113-37 (EV-0: Scrip ID and Abbreviated Name on BOLT System = 'ASKAUTOLTD'), " +
      "matching the pinned November 2026 BSE master row 4175. 'ASK' is NOT aliased. " +
      'Cross-repo IRR BSE symbol convention (ASKAUTOLTD vs numeric 544022) remains an unapproved D5-A decision.',
  }),
  acceptedEvidence: Object.freeze([
    Object.freeze({
      id: 'EV-0',
      role: 'PRIMARY_EXCHANGE_NOTICE' as const,
      label: 'BSE Listing & Admission Notice No. 20231113-37 (Listing of Equity Shares of ASK Automotive Limited)',
      filename: '20231113-37.html',
      mediaType: 'text/html' as const,
      noticeNo: '20231113-37',
      custodyPath:
        'evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/20231113-37.html',
      originalExchangeArchiveUrl:
        'https://www.bseindia.com/markets/MarketInfo/DispNewNoticesCirculars.aspx?page=20231113-37',
      origin: 'EXCHANGE_ISSUED_NOTICE' as const,
      sha256: ASKAUTOLTD_BSE_NOTICE_20231113_37_HTML_SHA256,
      byteLength: 68795,
      documentDate: '2023-11-13',
      establishesBseListingDate: true,
      establishesBseGroupB: true,
      establishesBseBoltScripId: true,
    }),
    Object.freeze({
      id: 'EV-0A',
      role: 'PRIMARY_EXCHANGE_NOTICE_ATTACHMENT' as const,
      label: 'BSE Notice 20231113-37 Annexure I — Lock-in Details (19,71,42,600 Equity Shares)',
      filename: '20231113-37-Annexure-I.pdf',
      mediaType: 'application/pdf' as const,
      attachedId: '739997ff-9d7d-42e8-815e-2190024d4bb1',
      custodyPath:
        'evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/20231113-37-Annexure-I.pdf',
      originalExchangeArchiveUrl:
        'https://www.bseindia.com/markets/MarketInfo/DownloadAttach.aspx?id=20231113-37&attachedId=739997ff-9d7d-42e8-815e-2190024d4bb1',
      origin: 'ISSUER_SUBMITTED_NOTICE_ATTACHMENT' as const,
      sha256: ASKAUTOLTD_BSE_NOTICE_ANNEXURE_I_PDF_SHA256,
      byteLength: 194351,
      pageCount: 1,
      documentDate: '2023-11-13',
      supportingPdfPages: Object.freeze([1]),
      establishesBseListingDate: false,
      establishesBseGroupB: false,
      establishesBseBoltScripId: false,
    }),
    Object.freeze({
      id: 'EV-0B',
      role: 'PRIMARY_EXCHANGE_NOTICE_ATTACHMENT' as const,
      label: 'BSE Notice 20231113-37 Annexure II — Post-Issue Shareholding Pattern (Reg. 31(1)(a) as on 10.11.2023)',
      filename: '20231113-37-Annexure-II.pdf',
      mediaType: 'application/pdf' as const,
      attachedId: 'ea7a4b2e-d7aa-4ca9-8b5d-0dbb0f673a9c',
      custodyPath:
        'evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/20231113-37-Annexure-II.pdf',
      originalExchangeArchiveUrl:
        'https://www.bseindia.com/markets/MarketInfo/DownloadAttach.aspx?id=20231113-37&attachedId=ea7a4b2e-d7aa-4ca9-8b5d-0dbb0f673a9c',
      origin: 'ISSUER_SUBMITTED_NOTICE_ATTACHMENT' as const,
      sha256: ASKAUTOLTD_BSE_NOTICE_ANNEXURE_II_PDF_SHA256,
      byteLength: 1079616,
      pageCount: 7,
      documentDate: '2023-11-11',
      supportingPdfPages: Object.freeze([1]),
      establishesBseListingDate: false,
      establishesBseGroupB: false,
      establishesBseBoltScripId: false,
    }),
    Object.freeze({
      id: 'EV-1',
      role: 'CORROBORATING_STATUTORY_FILING' as const,
      label: 'Q3 & 9M FY24 Reviewed Financial Results (SEBI LODR Reg 33 / Reg 30 Board Meeting Outcome)',
      filename: 'ASKAUTOLTD_12032024153007_SKM_C226i24031215200.pdf',
      mediaType: 'application/pdf' as const,
      custodyPath:
        'evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/ASKAUTOLTD_12032024153007_SKM_C226i24031215200.pdf',
      originalExchangeArchiveUrl:
        'https://nsearchives.nseindia.com/corporate/ASKAUTOLTD_12032024153007_SKM_C226i24031215200.pdf',
      origin: 'ISSUER_ORIGINATED_STATUTORY_FILING' as const,
      sha256: ASKAUTOLTD_BSE_EVIDENCE_Q3_FY24_PDF_SHA256,
      byteLength: 2878547,
      pageCount: 9,
      documentDate: '2024-02-05',
      supportingPdfPages: Object.freeze([1, 4, 8]),
      establishesBseListingDate: true,
      establishesBseGroupB: false,
      establishesBseBoltScripId: false,
    }),
    Object.freeze({
      id: 'EV-2',
      role: 'CORROBORATING_STATUTORY_FILING' as const,
      label: 'FY 2023-24 Annual Report & 36th AGM Notice (SEBI LODR Reg 34(1)(a))',
      filename: '932affa9-64bd-41e6-857d-f161ba4e3026.pdf',
      mediaType: 'application/pdf' as const,
      custodyPath:
        'evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/932affa9-64bd-41e6-857d-f161ba4e3026.pdf',
      originalExchangeArchiveUrl:
        'https://www.bseindia.com/xml-data/corpfiling/AttachHis/932affa9-64bd-41e6-857d-f161ba4e3026.pdf',
      origin: 'ISSUER_ORIGINATED_STATUTORY_FILING' as const,
      sha256: ASKAUTOLTD_BSE_EVIDENCE_AR_FY24_PDF_SHA256,
      byteLength: 5780175,
      pageCount: 273,
      documentDate: '2024-07-27',
      supportingPdfPages: Object.freeze([1, 37, 47, 48, 58, 69, 71, 128, 147, 200, 220]),
      establishesBseListingDate: true,
      establishesBseGroupB: false,
      establishesBseBoltScripId: false,
    }),
  ]),
  mandatoryProvenanceLimitations: Object.freeze([
    Object.freeze({
      code: 'INTERIM_BSE_GROUP_HISTORY_UNVERIFIED',
      statement:
        "BSE Notice 20231113-37 establishes admission-day BSE Group 'B ' on 2023-11-15 and the pinned Wave-3 BSE master establishes 'B ' in November 2026 (bundle dated 2026-11-07). Continuous interim daily history (2023-11-16 through 2026-11-06) was not audited to rule out temporary group transitions.",
    }),
    Object.freeze({
      code: 'BSE_NOTICE_DYNAMIC_HTML_FORMAT',
      statement:
        'BSE serves pre-14/03/2026 notice 20231113-37 as an ASP.NET WebForms HTML page (with a 37,016-char __VIEWSTATE field and no embedded cryptographic exchange signature), not a static PDF under /downloads/UploadDocs/Notices/. Future re-downloads may differ in raw bytes if dynamic page state varies; this custody record pins the raw captured bytes by SHA-256 d713f03248af3e3f5534accb887af2d0f627e71a08a7d9d0710110112cabb040.',
    }),
    Object.freeze({
      code: 'BSE_NOTICE_LATER_CORRIGENDA_NOT_EXHAUSTIVELY_AUDITED',
      statement:
        'Same-day notices 20231113-38 through 20231113-58 (plus blank -59/-60 and Diwali Balipratipada holiday 20231114-1) showed no corrigendum to 20231113-37, and targeted web searches surfaced none; however, earlier notices 20231113-2..34 and subsequent dates (20231115-* onward) were not exhaustively enumerated.',
    }),
    Object.freeze({
      code: 'BSE_NOTICE_OMITS_CIN_AND_MINOR_SOURCE_ANOMALIES',
      statement:
        "BSE Notice 20231113-37 does not print MCA CIN (L34300DL1988PLC030342 remains evidenced by EV-1/EV-2 and W12 overlay, separate from the legacy D05 JSON L96396MH1989PLC942269 defect). Notice numbering skips paragraph 'd)', and Annexure I.pdf footnote #i) transposes '44,35,174' vs table row 2 '44,35,714' (table sums to 88,71,416 matching Annexure II.pdf).",
    }),
    Object.freeze({
      code: 'ANNEXURE_PDF_SIGNATURE_CHAIN_NOT_VALIDATED_OFFLINE',
      statement:
        'Annexure I.pdf carries no embedded digital signature. Annexure II.pdf carries 7 incremental Adobe.PPKLite (adbe.pkcs7.detached) signatures by RAJANI SHARMA (all 7 CMS binary digests verified via openssl -noverify; final ByteRange covers all 1,079,616 bytes), and EV-2 carries 1 Adobe.PPKLite signature; however, X.509 trust-store chain and live CRL/OCSP revocation validation were not performed offline.',
    }),
    Object.freeze({
      code: 'FY24_AR_SYMBOL_DISCREPANCY_PRESERVED_IN_FILING',
      statement:
        "The FY 2023-24 Annual Report (EV-2, PDF p. 71 / printed p. 68, item g. Stock Code) prints 'ASK (544022)'. Although factually resolved in favour of BSE Notice 20231113-37 ('ASKAUTOLTD') for BSE Security ID, the source discrepancy is retained verbatim and 'ASK' is not aliased.",
    }),
    Object.freeze({
      code: 'NO_BSE_BHAVCOPY_OR_BSE_MASTER_LISTING_DATE_COLUMN',
      statement:
        'No 2023-11-15 BSE equity bhavcopy and no BSE scrip master carrying a Listing Date column are held locally.',
    }),
  ]),
  doesNotAuthorize: Object.freeze([
    'D5-A: emitting a BSE listing for INE491J01022 in IRR listing-map.json or retiring NSE seriesVariants ["B"]',
    'W04 D4-c: inventing BSE series semantics or extending IRR closed LISTING_SERIES for BSE group "B"',
    'Selecting a canonical cross-repo IRR BSE symbol convention (BOLT Scrip ID ASKAUTOLTD vs numeric scrip code 544022)',
    'Regenerating or installing the 65-holding IRR identity handoff',
  ]),
});

export const W12_BSE_LISTING_DATE_CORRECTIONS: readonly ExchangeListingDateGovernanceV1[] =
  Object.freeze([ASKAUTOLTD_BSE_LISTING_DATE_CORRECTION]);

export interface BseListingDateCorrectionRevision {
  readonly schemaVersion: typeof SECURITY_MASTER_LISTING_DATE_GOVERNANCE_SCHEMA_VERSION;
  readonly revisionId: string;
  readonly appliedAtEffectiveDate: string;
  readonly recordCount: number;
  readonly acceptanceManifestSha256s: readonly string[];
}

export const W12_BSE_LISTING_DATE_CORRECTION_REVISION: BseListingDateCorrectionRevision =
  Object.freeze({
    schemaVersion: SECURITY_MASTER_LISTING_DATE_GOVERNANCE_SCHEMA_VERSION,
    revisionId: 'W12-BSE-LISTING-DATE-CORRECTIONS-2026-12-07-V1.1',
    appliedAtEffectiveDate: '2026-12-07',
    recordCount: W12_BSE_LISTING_DATE_CORRECTIONS.length,
    acceptanceManifestSha256s: Object.freeze([ASKAUTOLTD_BSE_ACCEPTANCE_MANIFEST_SHA256]),
  });

const CORRECTION_BY_ISIN = new Map<string, ExchangeListingDateGovernanceV1>(
  W12_BSE_LISTING_DATE_CORRECTIONS.map((c) => [c.isin, c])
);

export function getW12BseListingDateCorrectionByIsin(
  isin: string
): ExchangeListingDateGovernanceV1 | undefined {
  return CORRECTION_BY_ISIN.get(isin);
}

export interface BseListingDateCorrectionInvariantReport {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

/**
 * Validates BSE listing-date corrections against a SecurityMaster entity array fail-closed.
 */
export function verifyW12BseListingDateCorrections(
  entities: readonly SecurityMasterEntity[],
  corrections: readonly ExchangeListingDateGovernanceV1[] = W12_BSE_LISTING_DATE_CORRECTIONS
): BseListingDateCorrectionInvariantReport {
  const errors: string[] = [];
  const byIsin = new Map<string, SecurityMasterEntity>();
  for (const entity of entities) {
    byIsin.set(entity.isin, entity);
  }

  const seenKeys = new Set<string>();
  for (const correction of corrections) {
    const key = `${correction.isin}:${correction.exchange}:${correction.scripCode}`;
    if (seenKeys.has(key)) {
      errors.push(`Duplicate listing-date correction key: ${key}`);
      continue;
    }
    seenKeys.add(key);

    const check = validateExchangeListingDateGovernanceV1(correction);
    if (!check.isValid) {
      for (const issue of check.errors) {
        errors.push(`${correction.isin} [${issue.code}] ${issue.field}: ${issue.message}`);
      }
    }

    const entity = byIsin.get(correction.isin);
    if (!entity) {
      errors.push(`Correction ISIN ${correction.isin} not found in security master entities`);
      continue;
    }
    if (entity.companyId !== correction.companyId) {
      errors.push(
        `companyId mismatch for ${correction.isin}: entity=${entity.companyId}, correction=${correction.companyId}`
      );
    }
    if (entity.bseScripCode !== undefined && entity.bseScripCode !== correction.scripCode) {
      errors.push(
        `bseScripCode mismatch for ${correction.isin}: entity=${entity.bseScripCode}, correction=${correction.scripCode}`
      );
    }
    const matchedListings = (entity.listings ?? []).filter(
      (l) => l.exchange === correction.exchange && l.scripCode === correction.scripCode
    );
    if (matchedListings.length !== 1) {
      errors.push(
        `Expected exactly 1 ${correction.exchange} listing with scripCode ${correction.scripCode} for ${correction.isin}, found ${matchedListings.length}`
      );
    } else if (matchedListings[0].symbol !== correction.pinnedMasterSecurityId) {
      errors.push(
        `BSE listing symbol mismatch for ${correction.isin}: entity=${matchedListings[0].symbol}, correction=${correction.pinnedMasterSecurityId}`
      );
    }
  }

  return Object.freeze({
    valid: errors.length === 0,
    errors: Object.freeze(errors),
  });
}

/**
 * Pure, non-mutating application of owner-accepted BSE listing-date corrections.
 *
 * Returns a new array preserving input order:
 *  - Unmatched entities are returned unchanged by exact reference.
 *  - Matched entities are shallow-cloned with ONLY the target `BSE` listing row cloned to attach
 *    `effectiveFrom` (`YYYY-MM-DD`) and `listingDateGovernance`.
 *  - `NSE` listings, `entity.effectiveFrom`, `symbol`, `scripCode`, `specialIssuerTreatment`,
 *    and raw base deposits are NEVER mutated or altered.
 *  - No `series` or `group` property is invented on the listing row.
 *
 * Throws fail-closed if any invariant fails.
 */
export function applyW12BseListingDateCorrections(
  entities: readonly SecurityMasterEntity[],
  corrections: readonly ExchangeListingDateGovernanceV1[] = W12_BSE_LISTING_DATE_CORRECTIONS
): SecurityMasterEntity[] {
  const report = verifyW12BseListingDateCorrections(entities, corrections);
  if (!report.valid) {
    throw new Error(
      `W12 BSE listing-date correction invariant failure (${report.errors.length}): ${report.errors.slice(0, 5).join('; ')}`
    );
  }

  const byIsin = new Map<string, ExchangeListingDateGovernanceV1>();
  for (const c of corrections) {
    byIsin.set(c.isin, c);
  }

  return entities.map((entity) => {
    const correction = byIsin.get(entity.isin);
    if (!correction) return entity;

    const updatedListings: ExchangeListing[] = entity.listings.map((listing) => {
      if (listing.exchange === correction.exchange && listing.scripCode === correction.scripCode) {
        return {
          ...listing,
          effectiveFrom: correction.acceptedDate,
          listingDateGovernance: correction,
        };
      }
      return listing;
    });

    return {
      ...entity,
      listings: updatedListings,
    };
  });
}
