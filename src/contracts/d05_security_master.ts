/**
 * Institutional Investment Platform System (IIPS)
 * Domain D05: Instrument / Security Master Canonical Contract
 *
 * Governed under: AD-01..AD-18 / AD-CHARTER-2026-01 / AD-W1-AUTH-2026-01
 */

import { ValidationResult, ValidationIssue } from './types.js';

export type ListingStatus = 'ACTIVE' | 'SUSPENDED' | 'DELISTED';

export interface ExchangeListingPayload {
  exchange: 'NSE' | 'BSE';
  symbol: string;
  scripCode?: string;
  status: ListingStatus;
  lotSize: number;
  tickSize: number;
}

export interface InstrumentMasterPayload {
  companyId: string;
  isin: string;
  cin?: string;
  nseSymbol?: string;
  bseSymbol?: string;
  bseScripCode?: string;
  companyName: string;
  industry: string;
  sector: string;
  listingStatus: ListingStatus;
  lotSize: number;
  tickSize: number;
  faceValue: number;
  currency: 'INR' | 'USD';
  effectiveFrom: string; // ISO-8601 UTC date
  effectiveTo?: string;   // ISO-8601 UTC date or undefined for active
  listings?: ExchangeListingPayload[];
}

export function validateInstrumentMaster(payload: InstrumentMasterPayload): ValidationResult {
  const errors: ValidationIssue[] = [];
  const anomalyCodes: string[] = [];

  if (!payload.companyId) {
    errors.push({ field: 'companyId', code: 'MISSING_MANDATORY_FIELD', message: 'companyId is required', severity: 'CRITICAL' });
    anomalyCodes.push('MISSING_MANDATORY_FIELD');
  }

  // ISIN format check: 12 alphanumeric characters (standard ISO 6166)
  const isinRegex = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
  if (!payload.isin || !isinRegex.test(payload.isin)) {
    errors.push({ field: 'isin', code: 'STRUCTURAL_MALFORMATION', message: `Invalid ISIN format: ${payload.isin}`, severity: 'CRITICAL' });
    anomalyCodes.push('STRUCTURAL_MALFORMATION');
  }

  const hasDirectSymbol = Boolean(payload.nseSymbol || payload.bseSymbol);
  const hasListingSymbol = Boolean(payload.listings && payload.listings.some((l) => l.symbol && (l.exchange === 'NSE' || l.exchange === 'BSE')));

  if (!hasDirectSymbol && !hasListingSymbol) {
    errors.push({ field: 'symbols', code: 'IDENTITY_AMBIGUITY', message: 'At least one exchange symbol (NSE or BSE) must be provided directly or in listings', severity: 'CRITICAL' });
    anomalyCodes.push('IDENTITY_AMBIGUITY');
  }

  if (payload.lotSize <= 0 || !Number.isInteger(payload.lotSize)) {
    errors.push({ field: 'lotSize', code: 'OUT_OF_RANGE_VALUE', message: 'lotSize must be a positive integer', severity: 'CRITICAL' });
    anomalyCodes.push('OUT_OF_RANGE_VALUE');
  }

  if (payload.tickSize <= 0) {
    errors.push({ field: 'tickSize', code: 'OUT_OF_RANGE_VALUE', message: 'tickSize must be positive', severity: 'CRITICAL' });
    anomalyCodes.push('OUT_OF_RANGE_VALUE');
  }

  const isValid = errors.length === 0;
  return {
    isValid,
    quality: isValid ? 'GOOD' : 'UNAVAILABLE',
    errors,
    anomalyCodes,
  };
}

/* ------------------------------------------------------------------ *
 * W12 Versioned Contracts (ODR Group 1, 2026-12-06)
 *
 * Additive, backward-compatible extensions to the D05 Security Master
 * contract that preserve full NSE Indices 4-tier L1–L4 hierarchy
 * without flattening `Basic_Ind_Code` into Sector (L2), separate
 * IRR consumer-sector mappings from exchange taxonomy, and carry
 * explicit CIN verification provenance plus special issuer treatments.
 * ------------------------------------------------------------------ */

export const SECURITY_MASTER_CLASSIFICATION_SCHEMA_VERSION = 'IPD_L1_L4_CLASSIFICATION_V1' as const;
export const SECURITY_MASTER_W12_OVERLAY_SCHEMA_VERSION = 'IPD_W12_GOVERNED_OVERLAY_V1' as const;
export const NSE_TAXONOMY_SOURCE = 'NSE Indices Industry Classification Structure' as const;
export const NSE_TAXONOMY_VERSION = 'July 2023' as const;
export const NSE_TAXONOMY_CODEBOOK_SHA256 =
  '8ae58cbd10d7dd5184d76cfec6486f91c019026c8de329432b69c54ff7235f8b' as const;

export const MCA_CIN_REGEX = /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
export const NSE_L1_CODE_REGEX = /^IN\d{2}$/;
export const NSE_L2_CODE_REGEX = /^IN\d{4}$/;
export const NSE_L3_CODE_REGEX = /^IN\d{6}$/;
export const NSE_L4_CODE_REGEX = /^IN\d{9}$/;
const ALTERNATIVE_LABEL_REGEX = /\(\s*or\b/i;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/** Mirrors IRR's closed 13-sector vocabulary (`operatingMetrics.ts`, `SECTOR_NAMES`). */
export const IRR_CANONICAL_SECTOR_NAMES = Object.freeze([
  'Banking',
  'Insurance',
  'Capital Markets',
  'Healthcare',
  'Hospitality',
  'Energy',
  'Utilities',
  'Consumer',
  'Industrials',
  'Technology',
  'Telecom',
  'Auto',
  'Materials',
] as const);

export type IrrCanonicalSectorName = (typeof IRR_CANONICAL_SECTOR_NAMES)[number];
export type IrrRosterSectorValue = IrrCanonicalSectorName | 'UNCLASSIFIED';

export interface IndustryClassificationTier {
  readonly code: string;
  readonly name: string;
}

export type ClassificationVerificationStatus =
  | 'VERIFIED_OWNER_CONFIRMED_AND_NSE'
  | 'VERIFIED_NSE_LIVE_AND_CODEBOOK'
  | 'UNRESOLVED';

/**
 * Full 4-tier NSE Indices Industry Classification hierarchy (L1–L4).
 *
 * Hierarchy invariants:
 *  - `l1.code` (`MES_Code`): `IN` + 2 digits (e.g. `IN02`)
 *  - `l2.code` (`Sect_Code`): `IN` + 4 digits, prefixed by `l1.code` (e.g. `IN0203`)
 *  - `l3.code` (`Ind_Code`): `IN` + 6 digits, prefixed by `l2.code` (e.g. `IN020301`)
 *  - `l4.code` (`Basic_Ind_Code`): `IN` + 9 digits, prefixed by `l3.code` (e.g. `IN020301002`)
 *
 * `Basic_Ind_Code` is strictly confined to `l4.code` and MUST NEVER be written into `l2`.
 */
export interface IndustryClassificationHierarchyV1 {
  readonly schemaVersion: typeof SECURITY_MASTER_CLASSIFICATION_SCHEMA_VERSION;
  readonly taxonomySource: string;
  readonly taxonomyVersion: string;
  readonly taxonomyCodebookSha256: string;
  readonly proprietaryNotice: string;
  readonly effectiveDate: string; // NSE quote attribution date (YYYY-MM-DD)
  readonly verifiedAt: string;    // Verification run date (YYYY-MM-DD)
  readonly l1: IndustryClassificationTier; // Macro-Economic Sector
  readonly l2: IndustryClassificationTier; // Sector
  readonly l3: IndustryClassificationTier; // Industry
  readonly l4: IndustryClassificationTier; // Basic Industry
  readonly liveQuoteDisplayL4?: string;    // Only when live NSE quote punctuation differs from Jul 2023 codebook
  readonly nseListingStatusOnQuote: 'Listed' | 'Permitted to trade';
  readonly nseListingDateOnQuote: string;  // Verbatim NSE date string (e.g. '20-Apr-2026')
  readonly sourceUrl: string;
  readonly status: ClassificationVerificationStatus;
  readonly ownerDecisionRef?: string;
  readonly priorD05Sector: string;
  readonly priorD05Industry: string;
  readonly remediationRequired: boolean;
  readonly remediationNote: string;
}

export type IrrConsumerSectorMappingStatus =
  | 'OWNER_APPROVED_MAPPING'
  | 'OWNER_APPROVED_UNCLASSIFIED'
  | 'NOT_DECIDED_IN_GROUP1_ODR';

/**
 * IRR consumer-sector mapping metadata, stored strictly separate from the NSE L1–L4 hierarchy.
 *
 * Only Group-1 ODR decisions D2a–D2e (`OWNER_APPROVED_MAPPING`) and D3 (`OWNER_APPROVED_UNCLASSIFIED`)
 * carry a ratified IRR consumer-sector value. Other holdings leave `sector: null` so IPD never
 * silently invents or ratifies a consumer-side mapping rule.
 */
export interface IrrConsumerSectorMappingV1 {
  readonly vocabulary: 'IRR_SECTOR_NAMES_V1';
  readonly status: IrrConsumerSectorMappingStatus;
  readonly sector: IrrRosterSectorValue | null;
  readonly eligibleInRoster: boolean;
  readonly ownerDecisionRef?: string;
  readonly ruleNote: string;
}

export type CinVerificationStatus =
  | 'VERIFIED_REL1_ACCEPTED_AND_PRIMARY_FILING'
  | 'VERIFIED_OWNER_SUPPLIED_AND_PRIMARY_FILING'
  | 'VERIFIED_OWNER_CONFIRMED_AND_PRIMARY_FILING'
  | 'VERIFIED_PRIMARY_FILING_AWAITING_LOCAL_CUSTODY'
  | 'VERIFIED_PRIMARY_FILING_PRE_LISTING_U_PREFIX'
  | 'EXEMPT_STATUTORY_BODY_NO_MCA_CIN';

export type LocalEvidenceCustodyState =
  | 'CUSTODIED_LOCAL_SHA256'
  | 'ODR_LOCAL_SHA256_PDF_NOT_CUSTODIED'
  | 'AWAITING_LOCAL_PDF_CUSTODY';

export interface DerivedCsvCorroboration {
  readonly filePath: string;
  readonly fileSha256: string;
  readonly derivedCin: string | null;
  readonly matchesVerifiedPrimary: boolean;
  readonly note: string;
}

export interface CinGovernanceRecordV1 {
  readonly status: CinVerificationStatus;
  readonly verifiedCin: string | null;
  readonly issuerKeyScheme: 'IN:CIN' | 'IN:EQISIN';
  readonly priorD05Cin: string | null;
  readonly d05ConflictDetected: boolean;
  readonly d05ConflictReason: string | null;
  readonly priorHistoricalCin?: string;
  readonly recentTransitionNote?: string;
  readonly preListingUPrefixPendingMcaUpdate: boolean;
  readonly statutoryAuthorityNote?: string;
  readonly primaryFilingSource: 'BSE_CORPORATE_FILING' | 'NSE_CORPORATE_FILING' | 'BSE_BOND_PPM';
  readonly primaryFilingType: string;
  readonly primaryFilingDate: string; // YYYY-MM-DD
  readonly primaryFilingUrl: string;
  readonly corroboratingSourceRefs?: readonly string[];
  readonly effectiveDate: string; // YYYY-MM-DD
  readonly verifiedAt: string;    // YYYY-MM-DD
  readonly localEvidenceCustody: LocalEvidenceCustodyState;
  readonly localCustodiedArtifactSha256: string | null;
  readonly localCustodiedArtifactRef: string | null;
  readonly primaryFilingPdfSha256: string | null; // null until raw PDF bytes are custodied locally
  readonly derivedCsvCorroboration: DerivedCsvCorroboration;
  readonly ownerDecisionRef?: string;
  readonly evidenceGap: string | null;
}

export interface SpecialIssuerTreatmentV1 {
  readonly code:
    | 'D5_ASKAUTOLTD_SERIES_DISCREPANCY'
    | 'D6A_GEEKAYWIRE_NSE_ONLY_BSE_EXCLUSION'
    | 'D6B_GRAUWEIL_EXEMPT_SUPERSEDED_PERMITTED_NSE'
    | 'D6C_RATEGAIN_OMITTED_CIN_RESCINDED_SUPERSEDED'
    | 'REL1_INFY_ACCEPTED_CIN_PRESERVED'
    | 'STATUTORY_BANK_NO_MCA_CIN'
    | 'PRE_LISTING_U_PREFIX_PENDING_MCA_UPDATE';
  readonly ownerDecisionRef?: string;
  /**
   * Primary listing exchange for the security. For `GRAUWEIL` (`D6b`), this is `'BSE'`
   * (primary listing scrip `505710`, BSE group `B`) because NSE status is `'Permitted to trade'`
   * (admitted `2026-04-20`), while `authoritativeSeries` (`'EQ'`) and `authoritativeListingId`
   * (`'IN:NSE:GRAUWEIL:EQ:EQUITY'`) identify the exported NSE trading listing under W04 Mapping 2.
   */
  readonly authoritativeExchange: 'NSE' | 'BSE';
  /** Trading series on the exported governed NSE listing (not a BSE group code such as `A`/`B`). */
  readonly authoritativeSeries: string;
  /** Canonical IRR `listingId` emitted by W04 (`IN:NSE:<symbol>:EQ:EQUITY`). */
  readonly authoritativeListingId?: string;
  readonly preserveRawBrokerSeries?: string;
  readonly rawBrokerSecurityId?: string;
  readonly nseListingStatus: 'Listed' | 'Permitted to trade';
  /** Optional BSE scrip code (`'UNLISTED-BSE'` when NSE-only). Base D05 entity carries the full master code (e.g. `JPL`: `'545004'`). */
  readonly bseScripCode?: string;
  readonly bseExclusionRetained: boolean;
  readonly supersedesPaFlag?: 'mcaExemptionIsins' | 'mcaUnlinkedRescindedIsins';
  readonly isEligibilityFailure: false;
  readonly note: string;
}

export interface W12GovernedOverlayRecordV1 {
  readonly isin: string;
  readonly companyId: string;
  readonly nseSymbol: string;
  readonly companyName: string;
  readonly cinGovernance: CinGovernanceRecordV1;
  readonly classification: IndustryClassificationHierarchyV1;
  readonly irrSectorMapping: IrrConsumerSectorMappingV1;
  readonly specialIssuerTreatment?: SpecialIssuerTreatmentV1;
}

export function isStructurallyValidMcaCin(value: unknown): value is string {
  return typeof value === 'string' && MCA_CIN_REGEX.test(value);
}

/**
 * Validates an L1–L4 `IndustryClassificationHierarchyV1` record fail-closed.
 * Rejects any attempt to place a `Basic_Ind_Code` (`IN\d{9}`) into `l1`, `l2`, or `l3`,
 * rejects prefix discontinuities, rejects empty/ambiguous `"(or ...)"` labels, and
 * validates ISO dates plus codebook SHA-256 format.
 */
export function validateIndustryClassificationHierarchyV1(
  record: IndustryClassificationHierarchyV1
): ValidationResult {
  const errors: ValidationIssue[] = [];
  const anomalyCodes: string[] = [];

  const fail = (field: string, code: string, message: string): void => {
    errors.push({ field, code, message, severity: 'CRITICAL' });
    if (!anomalyCodes.includes(code)) anomalyCodes.push(code);
  };

  if (record.schemaVersion !== SECURITY_MASTER_CLASSIFICATION_SCHEMA_VERSION) {
    fail(
      'schemaVersion',
      'UNSUPPORTED_SCHEMA_VERSION',
      `Expected schemaVersion ${SECURITY_MASTER_CLASSIFICATION_SCHEMA_VERSION}, got ${String(record.schemaVersion)}`
    );
  }
  if (!record.taxonomySource?.trim()) {
    fail('taxonomySource', 'MISSING_MANDATORY_FIELD', 'taxonomySource is required');
  }
  if (!record.taxonomyVersion?.trim()) {
    fail('taxonomyVersion', 'MISSING_MANDATORY_FIELD', 'taxonomyVersion is required');
  }
  if (!/^[0-9a-f]{64}$/.test(record.taxonomyCodebookSha256 ?? '')) {
    fail('taxonomyCodebookSha256', 'STRUCTURAL_MALFORMATION', 'taxonomyCodebookSha256 must be a 64-hex SHA-256');
  }
  if (!ISO_DATE_REGEX.test(record.effectiveDate ?? '')) {
    fail('effectiveDate', 'STRUCTURAL_MALFORMATION', `effectiveDate must be YYYY-MM-DD, got ${record.effectiveDate}`);
  }
  if (!ISO_DATE_REGEX.test(record.verifiedAt ?? '')) {
    fail('verifiedAt', 'STRUCTURAL_MALFORMATION', `verifiedAt must be YYYY-MM-DD, got ${record.verifiedAt}`);
  }

  const checkTierName = (field: string, name: string): void => {
    if (typeof name !== 'string' || !name.trim() || name !== name.trim()) {
      fail(field, 'MISSING_MANDATORY_FIELD', `${field} must be a non-empty trimmed string`);
      return;
    }
    if (ALTERNATIVE_LABEL_REGEX.test(name)) {
      fail(field, 'CLASSIFICATION_AMBIGUITY', `${field} must carry a single verified label without "(or ...)" alternatives: ${name}`);
    }
    if (NSE_L4_CODE_REGEX.test(name)) {
      fail(field, 'BASIC_IND_CODE_MISPLACED', `${field} must not hold a Basic_Ind_Code: ${name}`);
    }
  };

  // Detect Basic_Ind_Code flattened into higher tiers with an explicit error code.
  for (const [tierName, tier] of [
    ['l1', record.l1],
    ['l2', record.l2],
    ['l3', record.l3],
  ] as const) {
    if (tier && NSE_L4_CODE_REGEX.test(tier.code ?? '')) {
      fail(
        `${tierName}.code`,
        'BASIC_IND_CODE_IN_NON_L4_TIER',
        `Basic_Ind_Code ${tier.code} is forbidden in ${tierName}.code; it must be stored exclusively in l4.code`
      );
    }
  }

  if (!record.l1 || !NSE_L1_CODE_REGEX.test(record.l1.code ?? '')) {
    fail('l1.code', 'STRUCTURAL_MALFORMATION', `Invalid L1 MES_Code: ${record.l1?.code}`);
  }
  if (!record.l2 || !NSE_L2_CODE_REGEX.test(record.l2.code ?? '')) {
    fail('l2.code', 'STRUCTURAL_MALFORMATION', `Invalid L2 Sect_Code: ${record.l2?.code}`);
  } else if (record.l1?.code && !record.l2.code.startsWith(record.l1.code)) {
    fail('l2.code', 'HIERARCHY_PREFIX_MISMATCH', `L2 code ${record.l2.code} does not start with L1 code ${record.l1.code}`);
  }
  if (!record.l3 || !NSE_L3_CODE_REGEX.test(record.l3.code ?? '')) {
    fail('l3.code', 'STRUCTURAL_MALFORMATION', `Invalid L3 Ind_Code: ${record.l3?.code}`);
  } else if (record.l2?.code && !record.l3.code.startsWith(record.l2.code)) {
    fail('l3.code', 'HIERARCHY_PREFIX_MISMATCH', `L3 code ${record.l3.code} does not start with L2 code ${record.l2.code}`);
  }
  if (!record.l4 || !NSE_L4_CODE_REGEX.test(record.l4.code ?? '')) {
    fail('l4.code', 'STRUCTURAL_MALFORMATION', `Invalid L4 Basic_Ind_Code: ${record.l4?.code}`);
  } else if (record.l3?.code && !record.l4.code.startsWith(record.l3.code)) {
    fail('l4.code', 'HIERARCHY_PREFIX_MISMATCH', `L4 code ${record.l4.code} does not start with L3 code ${record.l3.code}`);
  }

  if (record.l1) checkTierName('l1.name', record.l1.name);
  if (record.l2) checkTierName('l2.name', record.l2.name);
  if (record.l3) checkTierName('l3.name', record.l3.name);
  if (record.l4) checkTierName('l4.name', record.l4.name);

  if (!record.sourceUrl || !record.sourceUrl.startsWith('https://')) {
    fail('sourceUrl', 'MISSING_PROVENANCE', 'sourceUrl must be an https:// primary source URL');
  }

  const isValid = errors.length === 0;
  return {
    isValid,
    quality: isValid ? 'GOOD' : 'UNAVAILABLE',
    errors,
    anomalyCodes,
  };
}

/**
 * Validates a full `W12GovernedOverlayRecordV1` (ISIN, CIN governance, L1–L4 hierarchy,
 * and separate IRR consumer-sector mapping).
 */
export function validateW12OverlayRecord(record: W12GovernedOverlayRecordV1): ValidationResult {
  const errors: ValidationIssue[] = [];
  const anomalyCodes: string[] = [];

  const fail = (field: string, code: string, message: string): void => {
    errors.push({ field, code, message, severity: 'CRITICAL' });
    if (!anomalyCodes.includes(code)) anomalyCodes.push(code);
  };

  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(record.isin ?? '')) {
    fail('isin', 'STRUCTURAL_MALFORMATION', `Invalid ISIN: ${record.isin}`);
  }
  if (!record.companyId?.trim()) {
    fail('companyId', 'MISSING_MANDATORY_FIELD', 'companyId is required');
  }

  const cg = record.cinGovernance;
  if (cg.status === 'EXEMPT_STATUTORY_BODY_NO_MCA_CIN') {
    if (cg.verifiedCin !== null) {
      fail('cinGovernance.verifiedCin', 'CONFLICTING_STATUTORY_CIN', 'Statutory body exempt from MCA CIN must have verifiedCin: null');
    }
    if (cg.issuerKeyScheme !== 'IN:EQISIN') {
      fail('cinGovernance.issuerKeyScheme', 'INVALID_ISSUER_KEY_SCHEME', 'Statutory body without MCA CIN must use IN:EQISIN');
    }
  } else {
    if (!isStructurallyValidMcaCin(cg.verifiedCin)) {
      fail('cinGovernance.verifiedCin', 'INVALID_CIN_FORMAT', `Invalid MCA CIN format: ${String(cg.verifiedCin)}`);
    }
    if (cg.issuerKeyScheme !== 'IN:CIN') {
      fail('cinGovernance.issuerKeyScheme', 'INVALID_ISSUER_KEY_SCHEME', 'Verified CIN record must declare issuerKeyScheme IN:CIN');
    }
    if (cg.status === 'VERIFIED_PRIMARY_FILING_PRE_LISTING_U_PREFIX' && !cg.verifiedCin?.startsWith('U')) {
      fail('cinGovernance.verifiedCin', 'PRE_LISTING_PREFIX_MISMATCH', 'Pre-listing U-prefix status requires U-prefix CIN');
    }
  }
  if (!cg.primaryFilingUrl?.startsWith('https://')) {
    fail('cinGovernance.primaryFilingUrl', 'MISSING_PROVENANCE', 'primaryFilingUrl must be an https:// URL');
  }
  if (!ISO_DATE_REGEX.test(cg.primaryFilingDate ?? '')) {
    fail('cinGovernance.primaryFilingDate', 'STRUCTURAL_MALFORMATION', `Invalid primaryFilingDate: ${cg.primaryFilingDate}`);
  }
  if (!ISO_DATE_REGEX.test(cg.effectiveDate ?? '')) {
    fail('cinGovernance.effectiveDate', 'STRUCTURAL_MALFORMATION', `Invalid effectiveDate: ${cg.effectiveDate}`);
  }
  if (!ISO_DATE_REGEX.test(cg.verifiedAt ?? '')) {
    fail('cinGovernance.verifiedAt', 'STRUCTURAL_MALFORMATION', `Invalid verifiedAt: ${cg.verifiedAt}`);
  }
  if (cg.localCustodiedArtifactSha256 !== null && !/^[0-9a-f]{64}$/.test(cg.localCustodiedArtifactSha256)) {
    fail('cinGovernance.localCustodiedArtifactSha256', 'STRUCTURAL_MALFORMATION', 'localCustodiedArtifactSha256 must be 64-hex SHA-256 or null');
  }
  if (cg.primaryFilingPdfSha256 !== null && !/^[0-9a-f]{64}$/.test(cg.primaryFilingPdfSha256)) {
    fail('cinGovernance.primaryFilingPdfSha256', 'STRUCTURAL_MALFORMATION', 'primaryFilingPdfSha256 must be 64-hex SHA-256 or null');
  }

  const clsCheck = validateIndustryClassificationHierarchyV1(record.classification);
  for (const err of clsCheck.errors) {
    fail(`classification.${err.field}`, err.code, err.message);
  }

  const irr = record.irrSectorMapping;
  if (irr.vocabulary !== 'IRR_SECTOR_NAMES_V1') {
    fail('irrSectorMapping.vocabulary', 'UNSUPPORTED_VOCABULARY', `Unexpected IRR vocabulary: ${String(irr.vocabulary)}`);
  }
  if (irr.status === 'OWNER_APPROVED_MAPPING') {
    if (irr.sector === null || irr.sector === 'UNCLASSIFIED' || !(IRR_CANONICAL_SECTOR_NAMES as readonly string[]).includes(irr.sector)) {
      fail('irrSectorMapping.sector', 'INVALID_IRR_SECTOR', `Approved IRR mapping must be one of the 13 canonical SECTOR_NAMES, got ${String(irr.sector)}`);
    }
  } else if (irr.status === 'OWNER_APPROVED_UNCLASSIFIED') {
    if (irr.sector !== 'UNCLASSIFIED') {
      fail('irrSectorMapping.sector', 'INVALID_IRR_SECTOR', `OWNER_APPROVED_UNCLASSIFIED must carry sector "UNCLASSIFIED", got ${String(irr.sector)}`);
    }
  } else if (irr.status === 'NOT_DECIDED_IN_GROUP1_ODR') {
    if (irr.sector !== null) {
      fail('irrSectorMapping.sector', 'UNRATIFIED_IRR_SECTOR', `NOT_DECIDED_IN_GROUP1_ODR must carry sector: null, got ${String(irr.sector)}`);
    }
  }

  const special = record.specialIssuerTreatment;
  if (special !== undefined) {
    if (special.isEligibilityFailure !== false) {
      fail('specialIssuerTreatment.isEligibilityFailure', 'INVALID_SPECIAL_TREATMENT', 'Special issuer treatment must declare isEligibilityFailure: false');
    }
    if (typeof special.note !== 'string' || special.note.trim().length === 0) {
      fail('specialIssuerTreatment.note', 'INVALID_SPECIAL_TREATMENT', 'Special issuer treatment requires a non-empty note');
    }
    if (special.nseListingStatus !== record.classification.nseListingStatusOnQuote) {
      fail(
        'specialIssuerTreatment.nseListingStatus',
        'SPECIAL_TREATMENT_LISTING_MISMATCH',
        `nseListingStatus (${special.nseListingStatus}) disagrees with classification.nseListingStatusOnQuote (${record.classification.nseListingStatusOnQuote})`
      );
    }
    if (special.authoritativeListingId !== undefined) {
      const m = /^IN:(NSE|BSE):([A-Z0-9&-]{1,32}):([A-Z0-9]{1,4}):EQUITY$/.exec(special.authoritativeListingId);
      if (m === null) {
        fail(
          'specialIssuerTreatment.authoritativeListingId',
          'INVALID_SPECIAL_TREATMENT',
          `Invalid canonical authoritativeListingId: ${special.authoritativeListingId}`
        );
      } else if (m[1] === 'NSE' && m[2] !== record.nseSymbol) {
        fail(
          'specialIssuerTreatment.authoritativeListingId',
          'SPECIAL_TREATMENT_LISTING_MISMATCH',
          `authoritativeListingId symbol (${m[2]}) disagrees with nseSymbol (${record.nseSymbol})`
        );
      } else if (m[3] !== special.authoritativeSeries) {
        fail(
          'specialIssuerTreatment.authoritativeSeries',
          'SPECIAL_TREATMENT_LISTING_MISMATCH',
          `authoritativeSeries (${special.authoritativeSeries}) disagrees with authoritativeListingId series (${m[3]})`
        );
      }
    }
    switch (special.code) {
      case 'D5_ASKAUTOLTD_SERIES_DISCREPANCY':
        if (
          special.ownerDecisionRef !== 'D5' ||
          special.authoritativeExchange !== 'NSE' ||
          special.authoritativeSeries !== 'EQ' ||
          special.authoritativeListingId !== 'IN:NSE:ASKAUTOLTD:EQ:EQUITY' ||
          special.preserveRawBrokerSeries !== 'B' ||
          special.rawBrokerSecurityId !== `ISIN:${record.isin}:B` ||
          special.bseExclusionRetained !== false
        ) {
          fail(
            'specialIssuerTreatment',
            'INVALID_SPECIAL_TREATMENT',
            'D5_ASKAUTOLTD_SERIES_DISCREPANCY must preserve NSE EQ authoritative listing and raw ISIN:<isin>:B lineage'
          );
        }
        break;
      case 'D6A_GEEKAYWIRE_NSE_ONLY_BSE_EXCLUSION':
        if (
          special.ownerDecisionRef !== 'D6a' ||
          special.authoritativeExchange !== 'NSE' ||
          special.authoritativeSeries !== 'EQ' ||
          special.bseScripCode !== 'UNLISTED-BSE' ||
          special.bseExclusionRetained !== true
        ) {
          fail(
            'specialIssuerTreatment',
            'INVALID_SPECIAL_TREATMENT',
            'D6A_GEEKAYWIRE_NSE_ONLY_BSE_EXCLUSION must retain NSE EQ with bseScripCode UNLISTED-BSE and bseExclusionRetained: true'
          );
        }
        break;
      case 'D6B_GRAUWEIL_EXEMPT_SUPERSEDED_PERMITTED_NSE':
        if (
          special.ownerDecisionRef !== 'D6b' ||
          special.nseListingStatus !== 'Permitted to trade' ||
          special.supersedesPaFlag !== 'mcaExemptionIsins' ||
          special.bseScripCode !== '505710' ||
          cg.verifiedCin === null
        ) {
          fail(
            'specialIssuerTreatment',
            'INVALID_SPECIAL_TREATMENT',
            'D6B_GRAUWEIL_EXEMPT_SUPERSEDED_PERMITTED_NSE must declare Permitted to trade, bseScripCode 505710, supersedesPaFlag mcaExemptionIsins, and a verified CIN'
          );
        }
        break;
      case 'D6C_RATEGAIN_OMITTED_CIN_RESCINDED_SUPERSEDED':
        if (
          special.ownerDecisionRef !== 'D6c' ||
          special.supersedesPaFlag !== 'mcaUnlinkedRescindedIsins' ||
          special.bseScripCode !== '543417' ||
          cg.verifiedCin === null
        ) {
          fail(
            'specialIssuerTreatment',
            'INVALID_SPECIAL_TREATMENT',
            'D6C_RATEGAIN_OMITTED_CIN_RESCINDED_SUPERSEDED must declare bseScripCode 543417, supersedesPaFlag mcaUnlinkedRescindedIsins, and a verified CIN'
          );
        }
        break;
      case 'REL1_INFY_ACCEPTED_CIN_PRESERVED':
        if (cg.status !== 'VERIFIED_REL1_ACCEPTED_AND_PRIMARY_FILING' || cg.verifiedCin === null) {
          fail(
            'specialIssuerTreatment',
            'INVALID_SPECIAL_TREATMENT',
            'REL1_INFY_ACCEPTED_CIN_PRESERVED requires VERIFIED_REL1_ACCEPTED_AND_PRIMARY_FILING with verifiedCin'
          );
        }
        break;
      case 'STATUTORY_BANK_NO_MCA_CIN':
        if (
          cg.status !== 'EXEMPT_STATUTORY_BODY_NO_MCA_CIN' ||
          cg.verifiedCin !== null ||
          cg.issuerKeyScheme !== 'IN:EQISIN'
        ) {
          fail(
            'specialIssuerTreatment',
            'INVALID_SPECIAL_TREATMENT',
            'STATUTORY_BANK_NO_MCA_CIN requires EXEMPT_STATUTORY_BODY_NO_MCA_CIN, verifiedCin: null, and IN:EQISIN'
          );
        }
        break;
      case 'PRE_LISTING_U_PREFIX_PENDING_MCA_UPDATE':
        if (
          cg.status !== 'VERIFIED_PRIMARY_FILING_PRE_LISTING_U_PREFIX' ||
          cg.preListingUPrefixPendingMcaUpdate !== true ||
          !cg.verifiedCin?.startsWith('U')
        ) {
          fail(
            'specialIssuerTreatment',
            'INVALID_SPECIAL_TREATMENT',
            'PRE_LISTING_U_PREFIX_PENDING_MCA_UPDATE requires VERIFIED_PRIMARY_FILING_PRE_LISTING_U_PREFIX, preListingUPrefixPendingMcaUpdate: true, and U-prefix CIN'
          );
        }
        break;
    }
  }

  const isValid = errors.length === 0;
  return {
    isValid,
    quality: isValid ? 'GOOD' : 'UNAVAILABLE',
    errors,
    anomalyCodes,
  };
}
