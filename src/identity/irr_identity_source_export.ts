/**
 * Institutional Investment Platform System (IIPS)
 * W04 — export of the governed P04 security master into IRR identity sources.
 *
 * IRR's identity endpoint reads three operator-provisioned files from
 * `<IIPS_DATA_DIR>/investment/identity/` (schema `IIPS_INVESTMENT_IDENTITY_V1`):
 * `eligible-roster.json`, `listing-map.json` and `corporate-actions.json`. No repository produced
 * them. This module derives them from the governed P04 security master, the only governed
 * security master the two repositories hold. IRR stays the owner of the schema, the loader and the
 * resolver: the files written here are a candidate, and the gate is IRR's own loader, run on the
 * staged files before anything is installed (`scripts/provision-irr-identity-sources.mjs`).
 *
 * AUTHORITY. This module does not widen the authority of P04. `docs/p01/P01_IDENTITY_AND_LINEAGE.md`
 * ID-4 states that P04 is not authorized as product-wide authoritative identity, and the deposited
 * master is a one-time `OFFLINE_BOOTSTRAP` deposition. Installing the export as IRR's eligible
 * roster is an operator decision; IRR records the roster as `OPERATOR_SUPPLIED`. Every report
 * states this as limitation `SOURCE_AUTHORITY_CONDITIONAL`.
 *
 * MAPPING `IPD-IRR-IDENTITY-EXPORT-MAPPING-1` — only fields the P04 deposition binds to the
 * exchange listing master are exported:
 *
 *   P04 `isin`                         → security `IN:ISIN:<isin>`, issuer `equityIsin`
 *   P04 `companyName`                  → issuer `legalName` (display only; IRR never matches names)
 *   P04 NSE listing `symbol`           → listing `IN:NSE:<symbol>:EQ:EQUITY`
 *   P04 universe (NSE CM, series EQ)   → listing `series` EQ, `instrumentType` EQUITY. P04 has no
 *                                        series field: series EQ is the selection rule of the
 *                                        deposited universe, known per batch (see
 *                                        `SERIES_EQ_UNIVERSE_BATCHES`); any other batch is refused
 *   P04 `effectiveFrom`                → listing `effectiveFrom` (NSE date of listing, date part)
 *   P04 `listingStatus` ACTIVE         → issuer `ELIGIBLE`, security `ASSESSABLE`, open window
 *
 * NOT exported, each for a stated reason (see `EXPORT_LIMITATIONS`):
 *
 *   P04 `cin`            recorded by the deposition as not independently verified; issuers are
 *                        keyed `IN:EQISIN:<isin>` unless an issuer-key supplement supplies a CIN
 *   P04 `sector`/`industry`  a different vocabulary with a disclosed classification limitation;
 *                        issuers are exported `UNCLASSIFIED`
 *   BSE listings         P04 carries neither a BSE listing date nor a series IRR can represent
 *   corporate actions    no approved source exists; the table is exported empty
 *
 * FAIL-CLOSED RULES
 *   - A master record with missing or conflicting identity data is WITHHELD: it is never
 *     exported, and it is listed with its reasons.
 *   - Nothing is exported unless the number of withheld records equals the number the caller
 *     explicitly acknowledged, and the same holds for required ISINs that are not covered.
 *   - An input that fails its integrity check (count, checksum, malformed or conflicting
 *     supplement) refuses the whole run.
 *
 * DETERMINISM
 *   Pure function of its inputs. No clock, no environment, no file access. Records are ordered by
 *   identifier in code-unit order and serialised with a fixed key order, so identical inputs give
 *   byte-identical files.
 *
 * Node-only (uses `node:crypto`). Deliberately not re-exported from `src/identity/index.ts`, which
 * is imported by browser bundles.
 */
import { createHash } from 'node:crypto';

import {
  IRR_CANONICAL_SECTOR_NAMES,
  MANDATORY_BSE_EXCHANGE_NOTICE_RETAINED_LIMITATION_CODES,
  MANDATORY_BSE_LISTING_DATE_OPTION2_LIMITATION_CODES,
  W12_OWNER_EVIDENCE_ACCEPTANCE_SCHEMA_VERSION,
  isValidIsoCalendarDate,
  type IrrCanonicalSectorName,
} from '../contracts/d05_security_master.js';
import type { GovernedSourceRevision, SecurityMasterEntity } from './security_master.js';

export const IRR_IDENTITY_SCHEMA = 'IIPS_INVESTMENT_IDENTITY_V1' as const;
export const IRR_IDENTITY_EXPORT_REPORT_SCHEMA = 'IPD_IRR_IDENTITY_SOURCE_EXPORT_V1' as const;
export const IRR_IDENTITY_EXPORT_MAPPING_VERSION = 'IPD-IRR-IDENTITY-EXPORT-MAPPING-1' as const;
export const IRR_IDENTITY_EXPORT_MAPPING_2_VERSION = 'IPD-IRR-IDENTITY-EXPORT-MAPPING-2' as const;
export const SUPPORTED_IRR_IDENTITY_EXPORT_MAPPING_VERSIONS = Object.freeze([
  IRR_IDENTITY_EXPORT_MAPPING_VERSION,
  IRR_IDENTITY_EXPORT_MAPPING_2_VERSION,
] as const);
export type IrrIdentityExportMappingVersion = (typeof SUPPORTED_IRR_IDENTITY_EXPORT_MAPPING_VERSIONS)[number];

export const ISSUER_KEY_SUPPLEMENT_SCHEMA = 'IPD_IRR_ISSUER_KEY_SUPPLEMENT_V1' as const;
export const SECTOR_MAPPING_SUPPLEMENT_SCHEMA = 'IPD_IRR_SECTOR_MAPPING_SUPPLEMENT_V1' as const;
export const LISTING_VARIANT_SUPPLEMENT_SCHEMA = 'IPD_IRR_LISTING_VARIANT_SUPPLEMENT_V1' as const;
export const BSE_LISTING_DATE_EVIDENCE_SCHEMA = W12_OWNER_EVIDENCE_ACCEPTANCE_SCHEMA_VERSION;

export const BSE_EMISSION_BLOCKER_CODES = Object.freeze([
  'IRR_CLOSED_LISTING_SERIES',
  'HISTORICAL_BSE_GROUP_B_UNVERIFIED',
  'BSE_SYMBOL_CONVENTION_UNDECIDED',
  'BSE_LISTING_EMISSION_NOT_AUTHORIZED',
] as const);
export type BseEmissionBlockerCode = (typeof BSE_EMISSION_BLOCKER_CODES)[number];

export type IrrIdentityDeliveryScope = 'FULL_UNIVERSE' | 'PORTFOLIO_SUBSET';

export type SectorMappingBasis =
  | 'OWNER_APPROVED_MAPPING'
  | 'REL1_ACCEPTED_PRESERVED'
  | 'OWNER_APPROVED_UNCLASSIFIED'
  | 'UNDECIDED_NULL';

export type IrrExportedSector = IrrCanonicalSectorName | 'UNCLASSIFIED' | null;

const CANONICAL_IRR_SECTOR_SET: ReadonlySet<string> = new Set(IRR_CANONICAL_SECTOR_NAMES);

/* ------------------------------------------------------------------------------------------ *
 * DEP-9 (Option B) — sector measurability.
 *
 * A holding whose sector is not a member of the frozen 13-sector `SECTOR_NAMES` vocabulary
 * cannot be measured by IRR's sector operating-metric engines. Before this amendment such a
 * holding was only *implied* to be unmeasurable: a consumer had to add `explicitlyUnclassified`
 * and `undecidedNull` itself, and had to add `ownerApprovedMappings` and `rel1AcceptedPreserved`
 * itself, with nothing in the report saying that those two sums are a partition of the exported
 * population. Option B promotes that population to a first-class, explicitly reported fact with
 * its own denominator, so the measurable and unmeasurable populations cannot be confused and no
 * unmeasurable holding can be counted as measured (or silently read as zero) downstream.
 *
 * The two unmeasurable states remain DISTINCT. `UNCLASSIFIED` is an owner decision
 * (`OWNER_APPROVED_UNCLASSIFIED`); `null` is the absence of one (`UNDECIDED_NULL`). They are
 * classified together for measurement purposes and counted separately — never collapsed, and
 * never coerced into a canonical sector or into each other. The values written to the identity
 * files are unchanged by this amendment.
 * ------------------------------------------------------------------------------------------ */

/** Whether a holding's sector can be measured by the 13-sector engines. */
export type SectorMeasurability = 'MEASURABLE' | 'UNMEASURABLE';

/**
 * The single rule. Measurable means a ratified canonical sector is present; the two absence
 * states are both unmeasurable and stay distinguishable to the caller because the basis is not
 * collapsed to a boolean anywhere it is reported.
 */
export function classifySectorMeasurability(basis: SectorMappingBasis): SectorMeasurability {
  switch (basis) {
    case 'OWNER_APPROVED_MAPPING':
    case 'REL1_ACCEPTED_PRESERVED':
      return 'MEASURABLE';
    case 'OWNER_APPROVED_UNCLASSIFIED':
    case 'UNDECIDED_NULL':
      return 'UNMEASURABLE';
  }
}

/** The explicit partition of an exported population by sector measurability. */
export interface SectorCoveragePartitionV1 {
  /** Denominator: holdings in the exported population. Never the master, never the unmeasured. */
  readonly totalIssuers: number;
  /** Numerator: holdings carrying a ratified canonical sector. */
  readonly measurableIssuerCount: number;
  /** The explicitly reported unmeasurable population (`UNCLASSIFIED` + `null`). */
  readonly unmeasurableIssuerCount: number;
}

export type SectorCoveragePartitionResult =
  | { readonly ok: true; readonly partition: SectorCoveragePartitionV1 }
  | { readonly ok: false; readonly detail: string };

/**
 * Partitions a sector census. Fail-closed: a census whose parts do not sum to its total is
 * refused rather than reported, because a partition that does not add up is exactly the defect
 * Option B exists to prevent (a holding counted twice, or not counted at all).
 */
export function partitionSectorCoverage(counts: {
  readonly totalIssuers: number;
  readonly ownerApprovedMappings: number;
  readonly rel1AcceptedPreserved: number;
  readonly explicitlyUnclassified: number;
  readonly undecidedNull: number;
}): SectorCoveragePartitionResult {
  const parts = [
    ['totalIssuers', counts.totalIssuers],
    ['ownerApprovedMappings', counts.ownerApprovedMappings],
    ['rel1AcceptedPreserved', counts.rel1AcceptedPreserved],
    ['explicitlyUnclassified', counts.explicitlyUnclassified],
    ['undecidedNull', counts.undecidedNull],
  ] as const;
  for (const [name, value] of parts) {
    if (!Number.isSafeInteger(value) || value < 0) {
      return { ok: false, detail: `${name} is not a non-negative integer (${String(value)})` };
    }
  }
  const measurableIssuerCount = counts.ownerApprovedMappings + counts.rel1AcceptedPreserved;
  const unmeasurableIssuerCount = counts.explicitlyUnclassified + counts.undecidedNull;
  if (measurableIssuerCount + unmeasurableIssuerCount !== counts.totalIssuers) {
    return {
      ok: false,
      detail: `measurable ${measurableIssuerCount} + unmeasurable ${unmeasurableIssuerCount} does not equal the ${counts.totalIssuers} exported holdings`,
    };
  }
  return {
    ok: true,
    partition: Object.freeze({ totalIssuers: counts.totalIssuers, measurableIssuerCount, unmeasurableIssuerCount }),
  };
}

export const IRR_IDENTITY_FILE_NAMES = Object.freeze({
  roster: 'eligible-roster.json',
  listingMap: 'listing-map.json',
  corporateActions: 'corporate-actions.json',
} as const);

export type IrrIdentityFileName = (typeof IRR_IDENTITY_FILE_NAMES)[keyof typeof IRR_IDENTITY_FILE_NAMES];

/* ------------------------------------------------------------------------------------------ *
 * Identifier rules. These mirror IRR `iips-platform/src/investment/contracts/ids.ts` so that a
 * record IRR would refuse is withheld here with a reason instead of rejecting the whole set
 * later. They are a pre-check only: IRR's loader remains the gate.
 * ------------------------------------------------------------------------------------------ */

const ISIN_PATTERN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const CIN_PATTERN = /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
const LISTING_SYMBOL_PATTERN = /^[A-Z0-9&\-]{1,32}$/;
const NSE_EQ_LISTING_ID_PATTERN = /^IN:NSE:([A-Z0-9&\-]{1,32}):EQ:EQUITY$/;
const BROKER_SERIES_VARIANT_PATTERN = /^[A-Z0-9]{1,4}$/;
const D114_SECURITY_ID_PATTERN = /^ISIN:([A-Z]{2}[A-Z0-9]{9}[0-9]):([A-Z0-9]{1,4})$/;
const DISCREPANCY_CODE_PATTERN = /^[A-Z0-9_]{3,80}$/;
const MASTER_INSTANT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T00:00:00\.000Z$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/** ISO 6166 check: 12 characters, Luhn check digit over the expanded body. */
export function isValidIsin(value: unknown): value is string {
  if (typeof value !== 'string' || !ISIN_PATTERN.test(value)) return false;
  let digits = '';
  for (const ch of value.slice(0, 11)) {
    digits += ch >= '0' && ch <= '9' ? ch : String(ch.charCodeAt(0) - 55);
  }
  let sum = 0;
  let double = true;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = digits.charCodeAt(index) - 48;
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    double = !double;
    sum += digit;
  }
  return (10 - (sum % 10)) % 10 === Number(value[11]);
}

/** MCA company identification number, structure only. A CIN has no check digit. */
export function isStructurallyValidCin(value: unknown): value is string {
  return typeof value === 'string' && CIN_PATTERN.test(value);
}

/** The four-character issuer code of an Indian ISIN (`IN` + type + issuer code + ...). */
function indianIsinIssuerCode(isin: string): string {
  return isin.slice(3, 7);
}

function calendarDateOf(instant: unknown): string | null {
  if (typeof instant !== 'string') return null;
  const match = MASTER_INSTANT_PATTERN.exec(instant);
  if (match === null) return null;
  const [, year, month, day] = match as unknown as [string, string, string, string];
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const valid =
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day);
  return valid ? `${year}-${month}-${day}` : null;
}

export function sha256Hex(text: string | Uint8Array): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Code-unit ordering. `localeCompare` is locale-dependent and would make the output host-dependent. */
function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The checksum the P04 deposition manifest pins: SHA-256 of the record array serialised with a
 * two-space indent (`scripts/build_d05_authenticated_universe.py`). Recomputed here so an export
 * is bound to the records actually loaded, not to the label they carry.
 */
export function computeSecurityMasterChecksum(entities: ReadonlyArray<SecurityMasterEntity>): string {
  return sha256Hex(JSON.stringify(entities, null, 2));
}

/* ------------------------------------------------------------------------------------------ *
 * Inputs
 * ------------------------------------------------------------------------------------------ */

/** One record of the P7 qualification manifest (`evidence/dhan-p7/qualification-manifest.json`). */
export interface P7QualificationRecord {
  readonly disposition?: unknown;
  readonly exchange?: unknown;
  readonly isin?: unknown;
  readonly series?: unknown;
  readonly companyId?: unknown;
  readonly dhanSecurityId?: unknown;
}

/**
 * P7 is vendor evidence that IPD itself labels `NON_AUTHORITATIVE`. It supplies no exported field.
 * It is used to corroborate the series and to detect a conflict.
 */
export interface P7CorroborationInput {
  /** SHA-256 of the manifest file bytes, computed by the caller. */
  readonly sha256: string;
  readonly generatedAtUtc: string | null;
  readonly records: ReadonlyArray<P7QualificationRecord>;
}

export interface IssuerKeySupplementEntry {
  readonly isin?: unknown;
  readonly cin?: unknown;
  readonly sourceRef?: unknown;
}

/**
 * Optional, operator-supplied CINs from an authoritative registry source. An issuer named here is
 * keyed `IN:CIN:<cin>` instead of `IN:EQISIN:<isin>`. Every entry must name its source.
 */
export interface IssuerKeySupplementInput {
  /** SHA-256 of the supplement file bytes, computed by the caller (not an embedded document field). */
  readonly sha256: string;
  readonly schemaVersion?: unknown;
  readonly sourceLabel?: unknown;
  readonly entries?: unknown;
  /** Optional list of statutory-exempt ISINs (e.g. `BANKBARODA`) that must NOT carry a CIN in `entries`. */
  readonly excludedStatutoryIsins?: unknown;
  /** Optional list of pre-listing `U`-prefix ISINs (e.g. `JPL`) that must carry a `U`-prefix CIN in `entries`. */
  readonly preListingUPrefixIsins?: unknown;
}

export interface SectorMappingSupplementEntry {
  readonly isin?: unknown;
  readonly basis?: unknown;
  readonly sector?: unknown;
  readonly sourceRef?: unknown;
  readonly odrGroup1Status?: unknown;
  readonly ownerDecisionRef?: unknown;
}

/**
 * Optional, governed IRR consumer-sector supplement (`IPD-IRR-IDENTITY-EXPORT-MAPPING-2` only).
 * Strictly separated from NSE Indices L1–L4 classification (`IPD_L1_L4_CLASSIFICATION_V1`) and
 * P04 flat `sector`/`industry`. Every non-null canonical sector must be an exact member of the 13
 * IRR `SECTOR_NAMES`. Undecided entries carry `sector: null`, preserving distinction from explicit
 * `OWNER_APPROVED_UNCLASSIFIED` (`sector: 'UNCLASSIFIED'`).
 */
export interface SectorMappingSupplementInput {
  /** SHA-256 of the supplement file bytes, computed by the caller (not an embedded document field). */
  readonly sha256: string;
  readonly schemaVersion?: unknown;
  readonly vocabulary?: unknown;
  readonly sourceLabel?: unknown;
  readonly entries?: unknown;
}

export interface ListingVariantSupplementEntry {
  readonly isin?: unknown;
  readonly listingId?: unknown;
  readonly seriesVariants?: unknown;
  /** Canonical D114 broker-reported `ISIN:<isin>:<variant>` security IDs matching every declared variant. */
  readonly rawBrokerSecurityIds?: unknown;
  readonly ownerDecisionRef?: unknown;
  readonly discrepancyCode?: unknown;
  readonly sourceRef?: unknown;
}

/**
 * Optional, owner-authorized broker-observation series-variant supplement
 * (`IPD-IRR-IDENTITY-EXPORT-MAPPING-2` only). Declares outside-vocabulary broker series
 * variants (e.g. `["B"]` for `ASKAUTOLTD` NSE `EQ` under ODR `D5`) and preserves canonical
 * `ISIN:<isin>:<variant>` broker lineage verbatim inside each listing entry's `sourceRef`
 * (which the IRR loader retains unchanged). Never inferred; omitted listings stay untouched.
 */
export interface ListingVariantSupplementInput {
  /** SHA-256 of the supplement file bytes, computed by the caller (not an embedded document field). */
  readonly sha256: string;
  readonly schemaVersion?: unknown;
  readonly sourceLabel?: unknown;
  readonly entries?: unknown;
}

/**
 * Optional, owner-accepted BSE listing-date evidence record (`IPD-IRR-IDENTITY-EXPORT-MAPPING-2`
 * only), consuming the canonical `IPD_W12_OWNER_EVIDENCE_ACCEPTANCE_V1` artifact directly without
 * duplicating governance or evidence files. Validated fail-closed and recorded in export report
 * provenance (`inputs.bseListingDateEvidence`, `coverage.listings.bse.withAcceptedListingDate`).
 * Does NOT emit BSE listings (`bse.exported` remains `0`) and does NOT retire NSE `seriesVariants`.
 */
export interface BseListingDateEvidenceInput {
  /** SHA-256 of the acceptance-record JSON file bytes, computed by the caller. */
  readonly sha256: string;
  readonly schemaVersion?: unknown;
  readonly documentId?: unknown;
  readonly status?: unknown;
  readonly acceptedOption?: unknown;
  readonly subject?: unknown;
  readonly acceptedDecision?: unknown;
  readonly acceptedEvidence?: unknown;
  readonly mandatoryProvenanceLimitations?: unknown;
}

export interface IrrIdentityExportInput {
  readonly masterEntities: ReadonlyArray<SecurityMasterEntity>;
  readonly masterRevision: Readonly<GovernedSourceRevision>;
  /**
   * Export mapping version. Defaults to `IPD-IRR-IDENTITY-EXPORT-MAPPING-1` for byte-identical
   * backwards compatibility. `IPD-IRR-IDENTITY-EXPORT-MAPPING-2` enables governed IRR sector
   * mapping supplements, owner-authorized broker listing-variant supplements, distinct
   * `UNCLASSIFIED` vs `null` sector export, and `PORTFOLIO_SUBSET` delivery scoping.
   */
  readonly mappingVersion?: IrrIdentityExportMappingVersion;
  readonly p7?: P7CorroborationInput | null;
  readonly issuerKeySupplement?: IssuerKeySupplementInput | null;
  /** Governed IRR consumer-sector supplement. Allowed only with `IPD-IRR-IDENTITY-EXPORT-MAPPING-2`. */
  readonly sectorMappingSupplement?: SectorMappingSupplementInput | null;
  /** Governed listing broker-series-variant supplement. Allowed only with `IPD-IRR-IDENTITY-EXPORT-MAPPING-2`. */
  readonly listingVariantSupplement?: ListingVariantSupplementInput | null;
  /**
   * Optional owner-accepted BSE listing-date evidence records (`IPD_W12_OWNER_EVIDENCE_ACCEPTANCE_V1`).
   * Allowed only with `IPD-IRR-IDENTITY-EXPORT-MAPPING-2`. Records provenance and preserved
   * limitations in `provisioning-report.json` while keeping BSE emission at `0` and emitted
   * identity files byte-identical.
   */
  readonly bseListingDateEvidence?: ReadonlyArray<BseListingDateEvidenceInput> | null;
  /**
   * Delivery scope (`IPD-IRR-IDENTITY-EXPORT-MAPPING-2` only when `'PORTFOLIO_SUBSET'`).
   * - `'FULL_UNIVERSE'` (default): exports all exportable D05 active NSE series-EQ records (2,388).
   * - `'PORTFOLIO_SUBSET'`: exports only the validated ISINs named in `scopeIsins` (e.g. 65 active holdings).
   */
  readonly deliveryScope?: IrrIdentityDeliveryScope;
  /**
   * Exact ISINs to export when `deliveryScope === 'PORTFOLIO_SUBSET'`. Host-local: the report
   * carries only the count and SHA-256 of the sorted list, never the ISIN values.
   */
  readonly scopeIsins?: ReadonlyArray<string> | null;
  /**
   * ISINs the roster is required to cover (for example the ISINs of a portfolio). Host-local: the
   * report carries counts and a digest only, never the values.
   */
  readonly requiredIsins?: ReadonlyArray<string> | null;
  /** Exact number of withheld master records the operator has reviewed and accepts. Default 0. */
  readonly acceptedWithheld?: number;
  /** Exact number of uncovered required ISINs the operator has reviewed and accepts. Default 0. */
  readonly acceptedUncovered?: number;
}

/* ------------------------------------------------------------------------------------------ *
 * Outputs
 * ------------------------------------------------------------------------------------------ */

export type WithheldReason =
  | 'ISIN_INVALID'
  | 'ISIN_NOT_INDIAN'
  | 'ISIN_DUPLICATE'
  | 'ISSUER_SHARED_ACROSS_ISINS'
  | 'ENTITY_NOT_ACTIVE'
  | 'LEGAL_NAME_MISSING'
  | 'NSE_LISTING_MISSING'
  | 'NSE_LISTING_INCONSISTENT'
  | 'NSE_LISTING_NOT_ACTIVE'
  | 'NSE_SYMBOL_NOT_REPRESENTABLE'
  | 'NSE_SYMBOL_DUPLICATE'
  | 'LISTING_DATE_INVALID'
  | 'P7_NSE_SERIES_CONFLICT';

export const WITHHELD_REASON_TEXT: Readonly<Record<WithheldReason, string>> = Object.freeze({
  ISIN_INVALID: 'The ISIN is not a 12-character ISIN with a valid check digit.',
  ISIN_NOT_INDIAN: 'The ISIN does not carry the IN country prefix.',
  ISIN_DUPLICATE: 'More than one master record carries this ISIN.',
  ISSUER_SHARED_ACROSS_ISINS:
    'More than one master ISIN carries this issuer code, so one legal entity has several equity securities and the master has no issuer-level key to bind them.',
  ENTITY_NOT_ACTIVE: 'The master record is not ACTIVE or carries an end date.',
  LEGAL_NAME_MISSING: 'The master record has no company name.',
  NSE_LISTING_MISSING: 'The master record has no NSE listing or no NSE symbol.',
  NSE_LISTING_INCONSISTENT: 'The NSE symbol and the NSE listing rows of the master record disagree.',
  NSE_LISTING_NOT_ACTIVE: 'The NSE listing of the master record is not ACTIVE.',
  NSE_SYMBOL_NOT_REPRESENTABLE: 'The NSE symbol is outside the symbol grammar of an IRR listing identifier.',
  NSE_SYMBOL_DUPLICATE: 'More than one master record carries this NSE symbol.',
  LISTING_DATE_INVALID: 'The listing date is not a valid calendar date at midnight UTC.',
  P7_NSE_SERIES_CONFLICT: 'The P7 vendor master records an NSE series other than EQ for this ISIN.',
});

export interface WithheldRecord {
  readonly isin: string;
  readonly nseSymbol: string | null;
  readonly reasons: ReadonlyArray<WithheldReason>;
}

export type RefusalCode =
  | 'MASTER_EMPTY'
  | 'MASTER_UNIVERSE_BASIS_UNKNOWN'
  | 'MASTER_RECORD_COUNT_MISMATCH'
  | 'MASTER_CHECKSUM_MISMATCH'
  | 'MAPPING_VERSION_UNSUPPORTED'
  | 'MAPPING_2_REQUIRED'
  | 'DELIVERY_SCOPE_INVALID'
  | 'P7_MANIFEST_MALFORMED'
  | 'SUPPLEMENT_MALFORMED'
  | 'SUPPLEMENT_ENTRY_INVALID'
  | 'SUPPLEMENT_DUPLICATE_ISIN'
  | 'SUPPLEMENT_CIN_CLAIMED_TWICE'
  | 'SUPPLEMENT_ISIN_NOT_EXPORTED'
  | 'SECTOR_SUPPLEMENT_MALFORMED'
  | 'SECTOR_SUPPLEMENT_ENTRY_INVALID'
  | 'SECTOR_SUPPLEMENT_DUPLICATE_ISIN'
  | 'SECTOR_SUPPLEMENT_ISIN_NOT_EXPORTED'
  | 'LISTING_VARIANT_SUPPLEMENT_MALFORMED'
  | 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID'
  | 'LISTING_VARIANT_SUPPLEMENT_DUPLICATE_ISIN'
  | 'LISTING_VARIANT_SUPPLEMENT_ISIN_NOT_EXPORTED'
  | 'LISTING_VARIANT_SUPPLEMENT_LISTING_MISMATCH'
  | 'BSE_LISTING_DATE_EVIDENCE_MALFORMED'
  | 'BSE_LISTING_DATE_EVIDENCE_INVALID'
  | 'BSE_LISTING_DATE_EVIDENCE_DUPLICATE_ISIN'
  | 'BSE_LISTING_DATE_EVIDENCE_ISIN_NOT_EXPORTED'
  | 'BSE_LISTING_DATE_EVIDENCE_MASTER_MISMATCH'
  | 'REQUIRED_ISIN_INVALID'
  | 'ACKNOWLEDGEMENT_INVALID'
  | 'OUTPUT_INVARIANT_VIOLATION';

export interface Refusal {
  readonly code: RefusalCode;
  readonly detail: string;
}

export type IncompleteCode = 'WITHHELD_NOT_ACKNOWLEDGED' | 'REQUIRED_ISINS_NOT_COVERED';

export interface Incomplete {
  readonly code: IncompleteCode;
  readonly detail: string;
}

export interface ExportLimitation {
  readonly code:
    | 'CIN_NOT_EXPORTED'
    | 'SECTOR_UNCLASSIFIED'
    | 'SECTOR_MAPPING_PARTIAL'
    | 'SECTOR_COVERAGE_UNMEASURABLE'
    | 'BSE_LISTINGS_NOT_EXPORTED'
    | 'CORPORATE_ACTIONS_EMPTY'
    | 'NO_SYMBOL_HISTORY'
    | 'ELIGIBLE_MEANS_ACTIVE_NSE_LISTING'
    | 'SERIES_FROM_UNIVERSE_DEFINITION'
    | 'SOURCE_AUTHORITY_CONDITIONAL';
  readonly detail: string;
  readonly missingDataset: string | null;
  readonly requiredFields: ReadonlyArray<string>;
}

/** Standing limitations of mapping 1. They hold for every run and are stated in every report. */
export const EXPORT_LIMITATIONS: ReadonlyArray<ExportLimitation> = Object.freeze([
  Object.freeze({
    code: 'CIN_NOT_EXPORTED' as const,
    detail:
      'The P04 deposition records its CIN field as carried from a published bridge file and not independently verified. A CIN has no check digit, and IRR treats the roster as the confirmation of a CIN, so an unverified CIN is not exported. Issuers are keyed IN:EQISIN:<isin> with cin null, unless an issuer-key supplement supplies the CIN.',
    missingDataset: 'Registry-verified CIN per equity ISIN (MCA company master joined to the exchange listing master).',
    requiredFields: Object.freeze(['isin', 'cin', 'sourceRef']),
  }),
  Object.freeze({
    code: 'SECTOR_UNCLASSIFIED' as const,
    detail:
      'The P04 sector and industry come from a taxonomy file with a disclosed systematic-classification limitation and use a vocabulary IRR does not use. Every issuer is exported with sector UNCLASSIFIED, the value the IRR loader itself assigns when no sector is supplied, and subSegment null.',
    missingDataset: 'Governed sector classification per issuer in the sector vocabulary of the IRR assessment engines.',
    requiredFields: Object.freeze(['isin', 'sector', 'subSegment', 'sourceRef']),
  }),
  Object.freeze({
    code: 'BSE_LISTINGS_NOT_EXPORTED' as const,
    detail:
      'P04 carries a BSE scrip code for dual-listed securities but no BSE listing date, and the BSE group is not a series the IRR listing identifier can represent. No BSE listing is exported. An observation that names BSE is therefore not resolved to a listing.',
    missingDataset: 'BSE listing master for the exported ISINs, and an IRR decision on how a BSE group maps to a listing series.',
    requiredFields: Object.freeze(['isin', 'scripCode', 'group', 'listingDate', 'status']),
  }),
  Object.freeze({
    code: 'CORPORATE_ACTIONS_EMPTY' as const,
    detail:
      'Neither repository holds an approved corporate-action dataset. corporate-actions.json is exported with an empty actions array. Empty means that no action is recorded. It does not mean that none occurred.',
    missingDataset: 'Exchange corporate-action register for the exported ISINs.',
    requiredFields: Object.freeze([
      'actionId',
      'type',
      'effectiveDate',
      'isin',
      'adjustmentFactor',
      'factorBasis',
      'successors',
      'sourceRef',
    ]),
  }),
  Object.freeze({
    code: 'NO_SYMBOL_HISTORY' as const,
    detail:
      'Each listing carries the symbol and series current in the master, with the NSE date of listing of the security as effectiveFrom. P04 has no symbol history. For a date before the master was deposited, a listing can therefore carry a symbol that was not yet in use, and a former symbol is not in the map.',
    missingDataset: 'NSE symbol-change history for the exported ISINs.',
    requiredFields: Object.freeze(['isin', 'symbol', 'series', 'effectiveFrom', 'effectiveTo', 'sourceRef']),
  }),
  Object.freeze({
    code: 'ELIGIBLE_MEANS_ACTIVE_NSE_LISTING' as const,
    detail:
      'Issuer status ELIGIBLE and security status ASSESSABLE are derived from one fact: the security is an ACTIVE NSE capital-market listing in series EQ in the P04 master. They are not an IPD eligibility or data-quality assertion.',
    missingDataset: null,
    requiredFields: Object.freeze([]),
  }),
  Object.freeze({
    code: 'SERIES_FROM_UNIVERSE_DEFINITION' as const,
    detail:
      'P04 has no series field. Every listing is exported in series EQ because the deposited universe is, by its manifest, the NSE capital-market list filtered to series EQ as of the deposition date. The series is a property of that selection, not a per-record observation, and it is as old as the deposition: a security moved to another series since then is still exported as EQ. The P7 vendor master is used to detect a contradiction, for the ISINs it covers only.',
    missingDataset: 'Current NSE listing master with the series of each ISIN, re-deposited under a governed act.',
    requiredFields: Object.freeze(['isin', 'symbol', 'series', 'asOf']),
  }),
  Object.freeze({
    code: 'SOURCE_AUTHORITY_CONDITIONAL' as const,
    detail:
      'The source is a one-time OFFLINE_BOOTSTRAP deposition of the P04 security master. P01 rule ID-4 states that P04 is not authorized as product-wide authoritative identity and that making it so requires a new ADR. This export does not change that. Using it as the IRR eligible roster is an operator decision, and IRR records the roster as OPERATOR_SUPPLIED.',
    missingDataset: null,
    requiredFields: Object.freeze([]),
  }),
]);

/**
 * Standing limitations of mapping 2 (`IPD-IRR-IDENTITY-EXPORT-MAPPING-2`).
 * Replaces blanket `SECTOR_UNCLASSIFIED` with `SECTOR_MAPPING_PARTIAL`: P04 flat taxonomy and
 * NSE Indices L1–L4 classification remain decoupled from IRR `SECTOR_NAMES`; only explicitly
 * governed supplement decisions (`OWNER_APPROVED_MAPPING`, `REL1_ACCEPTED_PRESERVED`, and
 * `OWNER_APPROVED_UNCLASSIFIED`) carry non-null `sector` values, while undecided issuers are
 * serialized as `sector: null`.
 */
export const EXPORT_LIMITATIONS_MAPPING_2: ReadonlyArray<ExportLimitation> = Object.freeze([
  ...EXPORT_LIMITATIONS.map((item) =>
    item.code === 'SECTOR_UNCLASSIFIED'
      ? Object.freeze({
          code: 'SECTOR_MAPPING_PARTIAL' as const,
          detail:
            'P04 flat sector/industry and NSE Indices L1-L4 classification are kept strictly separate from IRR SECTOR_NAMES and are never auto-mapped. Only issuers covered by a governed IPD_IRR_SECTOR_MAPPING_SUPPLEMENT_V1 decision emit a canonical IRR sector or explicit UNCLASSIFIED; undecided issuers are serialized as sector: null (which IRR identity sources.ts loads with an in-memory UNCLASSIFIED default while preserving null vs UNCLASSIFIED in raw JSON and rejecting both at sector-ingestion guards).',
          missingDataset:
            'Ratified IRR consumer-sector mappings (in the 13-sector SECTOR_NAMES vocabulary) for undecided issuers with sector: null.',
          requiredFields: Object.freeze(['isin', 'basis', 'sector', 'sourceRef']),
        })
      : item,
  ),
  Object.freeze({
    code: 'SECTOR_COVERAGE_UNMEASURABLE' as const,
    detail:
      'A holding whose sector is not one of the 13 IRR SECTOR_NAMES cannot be measured by the sector operating-metric engines, so the export reports it as an explicit unmeasurable population with its own denominator: coverage.sectors.totalIssuers is the exported population, measurableIssuerCount is the part carrying a ratified canonical sector, and unmeasurableIssuerCount is the part that does not, and the two counts sum to the denominator. The unmeasurable population is reported, never omitted from the denominator and never counted as measured: an unmeasurable holding is not a zero-coverage holding and must not be read as one. Its two states stay distinct, because they are different governance objects with different remedies: UNCLASSIFIED is an owner decision (OWNER_APPROVED_UNCLASSIFIED) and null is the absence of one (UNDECIDED_NULL), and neither is coerced into a canonical sector or into the other. This changes no exported sector value and no existing coverage count; it adds the partition to the report only.',
    missingDataset:
      'Ratified IRR consumer-sector mappings in the 13-sector SECTOR_NAMES vocabulary for the unmeasurable population. Assigning them is the DEP-9 vocabulary decision and is not made by this export.',
    requiredFields: Object.freeze(['isin', 'basis', 'sector', 'sourceRef']),
  }),
]);

/**
 * Depositions whose universe is established to be the NSE capital-market list filtered to series
 * EQ. The basis is the tracked corpus manifest of each batch (`selectedTier`, `universeSource`).
 * P04 records carry no series, so a batch that is not listed here has no known series and is
 * refused: adding one is a mapping decision that must cite the manifest.
 */
export const SERIES_EQ_UNIVERSE_BATCHES: Readonly<Record<string, { readonly manifest: string; readonly selectedTier: string; readonly universeAsOf: string }>> =
  Object.freeze({
    'BATCH-D05-REPLACEMENT-AUTHENTICATED-UNIVERSE-2026-11-08-001': Object.freeze({
      manifest: 'evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.manifest.json',
      selectedTier: 'TIER_2_ACTIVE_NSE_CM',
      universeAsOf: '2026-11-08',
    }),
  });

export interface IrrRosterIssuer {
  readonly issuerId: string;
  readonly legalName: string;
  readonly cin: string | null;
  readonly equityIsin: string;
  readonly issuerKeyBasis: 'CIN' | 'EQUITY_ISIN';
  readonly sector: IrrExportedSector;
  readonly subSegment: null;
  readonly status: 'ELIGIBLE';
  readonly statusReason: null;
  readonly foreignIssuer: false;
}

export interface IrrRosterSecurity {
  readonly securityId: string;
  readonly issuerId: string;
  readonly isin: string;
  readonly instrumentType: 'EQUITY';
  readonly status: 'ASSESSABLE';
  readonly statusReason: null;
}

export interface IrrListingEntry {
  readonly listingId: string;
  readonly securityId: string;
  readonly issuerId: string;
  readonly exchange: 'NSE';
  readonly symbol: string;
  readonly series: 'EQ';
  readonly instrumentType: 'EQUITY';
  readonly effectiveFrom: string;
  readonly effectiveTo: null;
  readonly sourceRef: string;
  /** Optional owner-declared broker-observation series variants (`ListingMapEntry.seriesVariants`). Omitted when none declared. */
  readonly seriesVariants?: ReadonlyArray<string>;
}

export interface IrrIdentityArtifacts {
  /** File name → exact file text (UTF-8, LF line endings, trailing newline). */
  readonly files: Readonly<Record<IrrIdentityFileName, string>>;
}

export interface FileDigest {
  readonly sha256: string;
  readonly bytes: number;
}

export interface IrrIdentityExportReport {
  readonly schemaVersion: typeof IRR_IDENTITY_EXPORT_REPORT_SCHEMA;
  readonly mappingVersion: IrrIdentityExportMappingVersion;
  readonly result: 'PASS' | 'INCOMPLETE' | 'REFUSED';
  readonly identityFilesProduced: boolean;
  readonly refusals: ReadonlyArray<Refusal>;
  readonly incomplete: ReadonlyArray<Incomplete>;
  readonly inputs: {
    readonly p04SecurityMaster: {
      readonly batchId: string;
      readonly authorizationRef: string;
      readonly operatingMode: string;
      readonly declaredRecordCount: number;
      readonly observedRecordCount: number;
      readonly declaredChecksumSha256: string;
      readonly observedChecksumSha256: string;
      readonly checksumVerified: boolean;
    };
    readonly p7QualificationManifest:
      | { readonly supplied: false }
      | {
          readonly supplied: true;
          readonly role: 'CORROBORATION_ONLY';
          readonly sha256: string;
          readonly generatedAtUtc: string | null;
          readonly qualifiedRecords: number;
        };
    readonly issuerKeySupplement:
      | { readonly supplied: false }
      | { readonly supplied: true; readonly sha256: string; readonly sourceLabel: string | null; readonly entries: number };
    /** Present on `IPD-IRR-IDENTITY-EXPORT-MAPPING-2` runs only (omitted on Mapping 1 for byte compatibility). */
    readonly sectorMappingSupplement?:
      | { readonly supplied: false }
      | { readonly supplied: true; readonly sha256: string; readonly sourceLabel: string | null; readonly entries: number };
    /** Present on `IPD-IRR-IDENTITY-EXPORT-MAPPING-2` runs when a listing-variant supplement is supplied (omitted otherwise for byte compatibility). */
    readonly listingVariantSupplement?: {
      readonly supplied: true;
      readonly sha256: string;
      readonly sourceLabel: string | null;
      readonly entries: number;
    };
    /** Present on `IPD-IRR-IDENTITY-EXPORT-MAPPING-2` runs when BSE listing-date acceptance evidence is supplied (omitted otherwise for byte compatibility). */
    readonly bseListingDateEvidence?: {
      readonly supplied: true;
      readonly count: number;
      readonly records: ReadonlyArray<{
        readonly documentId: string;
        readonly sha256: string;
        readonly isin: string;
        readonly bseScripCode: string;
        readonly cin: string;
        readonly acceptedDate: string;
        readonly acceptedOption: string;
        readonly primaryExchangeNoticeNo?: string;
        readonly admissionDayBseGroupRaw?: string;
        readonly evidencePdfSha256s: ReadonlyArray<string>;
        readonly preservedLimitationCodes: ReadonlyArray<string>;
        readonly symbolDiscrepancyResolved: boolean;
        readonly historicalGroupBVerified: boolean;
        readonly exchangeNoticeRetrieved: boolean;
        readonly bseEmissionBlockedBy: ReadonlyArray<BseEmissionBlockerCode>;
      }>;
    };
    /** Present on `IPD-IRR-IDENTITY-EXPORT-MAPPING-2` runs only (omitted on Mapping 1 for byte compatibility). */
    readonly deliveryScope?:
      | { readonly mode: 'FULL_UNIVERSE' }
      | { readonly mode: 'PORTFOLIO_SUBSET'; readonly count: number; readonly listSha256: string };
    readonly corporateActions: { readonly supplied: false; readonly reason: 'NO_APPROVED_SOURCE' };
    readonly requiredIsins:
      | { readonly supplied: false }
      | { readonly supplied: true; readonly count: number; readonly listSha256: string };
  };
  readonly acknowledgements: { readonly acceptedWithheld: number; readonly acceptedUncovered: number };
  readonly coverage: {
    readonly master: {
      readonly records: number;
      readonly exported: number;
      readonly withheld: number;
      readonly withheldByReason: Readonly<Record<string, number>>;
    };
    /** Present on `IPD-IRR-IDENTITY-EXPORT-MAPPING-2` runs only. */
    readonly deliveryScope?: {
      readonly mode: IrrIdentityDeliveryScope;
      readonly exportableInMaster: number;
      readonly exported: number;
      readonly excludedByScope: number;
    };
    readonly issuers: { readonly exported: number; readonly keyedByCin: number; readonly keyedByEquityIsin: number };
    /** Present on `IPD-IRR-IDENTITY-EXPORT-MAPPING-2` runs only. */
    readonly sectors?: {
      readonly ownerApprovedMappings: number;
      readonly rel1AcceptedPreserved: number;
      readonly explicitlyUnclassified: number;
      readonly undecidedNull: number;
      readonly bySectorValue: Readonly<Record<string, number>>;
      /**
       * DEP-9 (Option B) denominators. `measurableIssuerCount + unmeasurableIssuerCount` equals
       * `totalIssuers`, which is the exported population, not the master and not the withheld set.
       * A coverage share is the measurable count over this denominator; it is never computed
       * against the master, and the unmeasurable population is never omitted from the denominator.
       */
      readonly totalIssuers: number;
      readonly measurableIssuerCount: number;
      readonly unmeasurableIssuerCount: number;
    };
    readonly securities: { readonly exported: number };
    readonly listings: {
      readonly nse: {
        readonly inMaster: number;
        readonly exported: number;
        readonly inScope?: number;
        /** Present on Mapping-2 runs when a listing-variant supplement is supplied. */
        readonly withSeriesVariants?: number;
      };
      readonly bse: {
        readonly inMaster: number;
        readonly exported: 0;
        readonly inScope?: number;
        readonly nseOnlyInScope?: number;
        /** Present on Mapping-2 runs when BSE listing-date acceptance evidence is supplied. */
        readonly withAcceptedListingDate?: number;
      };
    };
    readonly corporateActions: { readonly exported: 0 };
    readonly masterFieldsNotExported: {
      readonly cinPresent: number;
      readonly cinStructurallyValid: number;
      readonly cinDistinct: number;
      readonly sectorPresent: number;
    };
    readonly requiredIsins: { readonly requested: number; readonly covered: number; readonly uncovered: number } | null;
  };
  readonly p7Corroboration: {
    readonly qualifiedRecords: number;
    readonly distinctIsins: number;
    readonly isinsInMaster: number;
    readonly isinsNotInMaster: number;
    readonly nseSeriesEq: number;
    readonly nseSeriesOther: number;
    readonly bseScripCodeAgrees: number;
    readonly bseScripCodeDiffers: number;
    /** P7 was built against an earlier master. A different company id is recorded; it is not an exported field. */
    readonly companyIdDiffers: number;
  } | null;
  readonly withheld: ReadonlyArray<WithheldRecord>;
  readonly limitations: ReadonlyArray<ExportLimitation>;
  readonly outputs: {
    readonly rosterLabel: string;
    readonly files: Readonly<Record<IrrIdentityFileName, FileDigest>>;
  } | null;
}

export interface IrrIdentityExportResult {
  readonly report: IrrIdentityExportReport;
  /** Present only when `report.result === 'PASS'`. */
  readonly artifacts: IrrIdentityArtifacts | null;
  /**
   * Required ISINs that are not in the exported roster. Returned to the caller for host-local
   * display only. Never part of the report.
   */
  readonly uncoveredRequiredIsins: ReadonlyArray<string>;
}

/* ------------------------------------------------------------------------------------------ *
 * Classification of master records
 * ------------------------------------------------------------------------------------------ */

interface Candidate {
  readonly entity: SecurityMasterEntity;
  readonly isin: string;
  readonly nseSymbol: string | null;
  readonly listingDate: string | null;
  readonly reasons: Set<WithheldReason>;
}

function asTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function classifyMaster(
  entities: ReadonlyArray<SecurityMasterEntity>,
  p7NseSeriesByIsin: ReadonlyMap<string, ReadonlySet<string>>,
): Candidate[] {
  const candidates: Candidate[] = entities.map((entity) => {
    const reasons = new Set<WithheldReason>();
    const isin = typeof entity.isin === 'string' ? entity.isin : '';

    if (!isValidIsin(isin)) reasons.add('ISIN_INVALID');
    else if (!isin.startsWith('IN')) reasons.add('ISIN_NOT_INDIAN');

    if (entity.listingStatus !== 'ACTIVE' || entity.effectiveTo !== undefined) reasons.add('ENTITY_NOT_ACTIVE');
    if (asTrimmedString(entity.companyName) === null) reasons.add('LEGAL_NAME_MISSING');

    const listings = Array.isArray(entity.listings) ? entity.listings : [];
    const nseRows = listings.filter((listing) => listing.exchange === 'NSE');
    const declaredSymbol = typeof entity.nseSymbol === 'string' ? entity.nseSymbol : null;
    let nseSymbol: string | null = null;
    if (nseRows.length === 0 || declaredSymbol === null || declaredSymbol.length === 0) {
      reasons.add('NSE_LISTING_MISSING');
    } else if (nseRows.length !== 1 || nseRows[0]!.symbol !== declaredSymbol) {
      reasons.add('NSE_LISTING_INCONSISTENT');
    } else {
      nseSymbol = declaredSymbol;
      if (nseRows[0]!.status !== 'ACTIVE') reasons.add('NSE_LISTING_NOT_ACTIVE');
      // The symbol is exported exactly as the master carries it. A symbol that would have to be
      // trimmed or upper-cased to fit the grammar is withheld, not repaired.
      if (!LISTING_SYMBOL_PATTERN.test(declaredSymbol)) reasons.add('NSE_SYMBOL_NOT_REPRESENTABLE');
    }

    const listingDate = calendarDateOf(entity.effectiveFrom);
    if (listingDate === null) reasons.add('LISTING_DATE_INVALID');

    const p7Series = p7NseSeriesByIsin.get(isin);
    if (p7Series !== undefined && [...p7Series].some((series) => series !== 'EQ')) {
      reasons.add('P7_NSE_SERIES_CONFLICT');
    }

    return { entity, isin, nseSymbol, listingDate, reasons };
  });

  // Conflicts across records. Every record that takes part in a conflict is withheld: choosing one
  // side would be an identity decision the master does not support.
  const groupBy = (keyOf: (candidate: Candidate) => string | null): Map<string, Candidate[]> => {
    const groups = new Map<string, Candidate[]>();
    for (const candidate of candidates) {
      const key = keyOf(candidate);
      if (key === null) continue;
      const bucket = groups.get(key);
      if (bucket === undefined) groups.set(key, [candidate]);
      else bucket.push(candidate);
    }
    return groups;
  };
  const flag = (groups: Map<string, Candidate[]>, reason: WithheldReason): void => {
    for (const bucket of groups.values()) {
      if (bucket.length > 1) for (const candidate of bucket) candidate.reasons.add(reason);
    }
  };

  flag(groupBy((candidate) => (candidate.isin.length > 0 ? candidate.isin : null)), 'ISIN_DUPLICATE');
  flag(groupBy((candidate) => candidate.nseSymbol), 'NSE_SYMBOL_DUPLICATE');

  // One issuer code on several distinct ISINs: the same legal entity with more than one equity
  // security (for example ordinary shares and differential-voting-rights shares).
  const issuerGroups = new Map<string, Set<string>>();
  for (const candidate of candidates) {
    if (!isValidIsin(candidate.isin) || !candidate.isin.startsWith('IN')) continue;
    const code = indianIsinIssuerCode(candidate.isin);
    const isins = issuerGroups.get(code) ?? new Set<string>();
    isins.add(candidate.isin);
    issuerGroups.set(code, isins);
  }
  for (const candidate of candidates) {
    if (!isValidIsin(candidate.isin) || !candidate.isin.startsWith('IN')) continue;
    if ((issuerGroups.get(indianIsinIssuerCode(candidate.isin))?.size ?? 0) > 1) {
      candidate.reasons.add('ISSUER_SHARED_ACROSS_ISINS');
    }
  }

  return candidates;
}

/* ------------------------------------------------------------------------------------------ *
 * Supplement
 * ------------------------------------------------------------------------------------------ */

interface ParsedSupplement {
  readonly cinByIsin: ReadonlyMap<string, string>;
  readonly sourceLabel: string | null;
  readonly entries: number;
}

function parseSupplement(input: IssuerKeySupplementInput, refusals: Refusal[]): ParsedSupplement | null {
  if (input.schemaVersion !== ISSUER_KEY_SUPPLEMENT_SCHEMA || !Array.isArray(input.entries)) {
    refusals.push({
      code: 'SUPPLEMENT_MALFORMED',
      detail: `the issuer-key supplement must declare schemaVersion ${ISSUER_KEY_SUPPLEMENT_SCHEMA} and an entries array`,
    });
    return null;
  }
  if (!SHA256_PATTERN.test(input.sha256)) {
    refusals.push({ code: 'SUPPLEMENT_MALFORMED', detail: 'the issuer-key supplement digest is not a SHA-256 value' });
    return null;
  }
  const cinByIsin = new Map<string, string>();
  const isinByCin = new Map<string, string>();
  let failed = false;
  (input.entries as ReadonlyArray<IssuerKeySupplementEntry | null>).forEach((entry, index) => {
    const isin = entry === null || typeof entry !== 'object' ? null : entry.isin;
    const cin = entry === null || typeof entry !== 'object' ? null : entry.cin;
    const sourceRef = entry === null || typeof entry !== 'object' ? null : asTrimmedString(entry.sourceRef);
    if (!isValidIsin(isin) || !isStructurallyValidCin(cin) || sourceRef === null) {
      refusals.push({
        code: 'SUPPLEMENT_ENTRY_INVALID',
        detail: `supplement entry ${index} needs a valid isin, a structurally valid cin and a non-empty sourceRef`,
      });
      failed = true;
      return;
    }
    if (cinByIsin.has(isin)) {
      refusals.push({ code: 'SUPPLEMENT_DUPLICATE_ISIN', detail: `supplement entry ${index} repeats an ISIN` });
      failed = true;
      return;
    }
    if (isinByCin.has(cin)) {
      refusals.push({
        code: 'SUPPLEMENT_CIN_CLAIMED_TWICE',
        detail: `supplement entry ${index} assigns a CIN that another entry already assigns to a different ISIN`,
      });
      failed = true;
      return;
    }
    cinByIsin.set(isin, cin);
    isinByCin.set(cin, isin);
  });

  const excludedStatutory = new Set<string>();
  if (input.excludedStatutoryIsins !== undefined) {
    if (!Array.isArray(input.excludedStatutoryIsins)) {
      refusals.push({
        code: 'SUPPLEMENT_MALFORMED',
        detail: 'excludedStatutoryIsins must be an array of valid ISINs when declared',
      });
      failed = true;
    } else {
      for (const rawIsin of input.excludedStatutoryIsins) {
        if (!isValidIsin(rawIsin) || excludedStatutory.has(rawIsin)) {
          refusals.push({
            code: 'SUPPLEMENT_MALFORMED',
            detail: 'excludedStatutoryIsins contains an invalid or duplicate ISIN',
          });
          failed = true;
          continue;
        }
        excludedStatutory.add(rawIsin);
        if (cinByIsin.has(rawIsin)) {
          refusals.push({
            code: 'SUPPLEMENT_ENTRY_INVALID',
            detail: `ISIN ${rawIsin} is declared in excludedStatutoryIsins and must not be assigned an MCA CIN`,
          });
          failed = true;
        }
      }
    }
  }

  const preListingUPrefix = new Set<string>();
  if (input.preListingUPrefixIsins !== undefined) {
    if (!Array.isArray(input.preListingUPrefixIsins)) {
      refusals.push({
        code: 'SUPPLEMENT_MALFORMED',
        detail: 'preListingUPrefixIsins must be an array of valid ISINs when declared',
      });
      failed = true;
    } else {
      for (const rawIsin of input.preListingUPrefixIsins) {
        if (!isValidIsin(rawIsin) || preListingUPrefix.has(rawIsin)) {
          refusals.push({
            code: 'SUPPLEMENT_MALFORMED',
            detail: 'preListingUPrefixIsins contains an invalid or duplicate ISIN',
          });
          failed = true;
          continue;
        }
        preListingUPrefix.add(rawIsin);
        if (excludedStatutory.has(rawIsin)) {
          refusals.push({
            code: 'SUPPLEMENT_MALFORMED',
            detail: `ISIN ${rawIsin} cannot appear in both excludedStatutoryIsins and preListingUPrefixIsins`,
          });
          failed = true;
          continue;
        }
        const assignedCin = cinByIsin.get(rawIsin);
        if (assignedCin === undefined || !assignedCin.startsWith('U')) {
          refusals.push({
            code: 'SUPPLEMENT_ENTRY_INVALID',
            detail: `ISIN ${rawIsin} is declared in preListingUPrefixIsins and must carry a verbatim U-prefix CIN in entries`,
          });
          failed = true;
        }
      }
    }
  }

  if (failed) return null;
  return { cinByIsin, sourceLabel: asTrimmedString(input.sourceLabel), entries: cinByIsin.size };
}

interface ParsedSectorEntry {
  readonly basis: SectorMappingBasis;
  readonly sector: IrrExportedSector;
}

interface ParsedSectorSupplement {
  readonly byIsin: ReadonlyMap<string, ParsedSectorEntry>;
  readonly sourceLabel: string | null;
  readonly entries: number;
}

function isCanonicalIrrSector(value: unknown): value is IrrCanonicalSectorName {
  return typeof value === 'string' && CANONICAL_IRR_SECTOR_SET.has(value);
}

function parseSectorMappingSupplement(
  input: SectorMappingSupplementInput,
  refusals: Refusal[],
): ParsedSectorSupplement | null {
  if (input.schemaVersion !== SECTOR_MAPPING_SUPPLEMENT_SCHEMA || !Array.isArray(input.entries)) {
    refusals.push({
      code: 'SECTOR_SUPPLEMENT_MALFORMED',
      detail: `the sector-mapping supplement must declare schemaVersion ${SECTOR_MAPPING_SUPPLEMENT_SCHEMA} and an entries array`,
    });
    return null;
  }
  if (input.vocabulary !== undefined && input.vocabulary !== 'IRR_SECTOR_NAMES_V1') {
    refusals.push({
      code: 'SECTOR_SUPPLEMENT_MALFORMED',
      detail: 'the sector-mapping supplement vocabulary must be IRR_SECTOR_NAMES_V1 when stated',
    });
    return null;
  }
  if (!SHA256_PATTERN.test(input.sha256)) {
    refusals.push({
      code: 'SECTOR_SUPPLEMENT_MALFORMED',
      detail: 'the sector-mapping supplement digest is not a SHA-256 value',
    });
    return null;
  }
  const byIsin = new Map<string, ParsedSectorEntry>();
  let failed = false;
  (input.entries as ReadonlyArray<SectorMappingSupplementEntry | null>).forEach((entry, index) => {
    const isin = entry === null || typeof entry !== 'object' ? null : entry.isin;
    const basis = entry === null || typeof entry !== 'object' ? null : entry.basis;
    const sector = entry === null || typeof entry !== 'object' ? undefined : entry.sector;
    const sourceRef = entry === null || typeof entry !== 'object' ? null : asTrimmedString(entry.sourceRef);

    if (!isValidIsin(isin) || sourceRef === null) {
      refusals.push({
        code: 'SECTOR_SUPPLEMENT_ENTRY_INVALID',
        detail: `sector-mapping entry ${index} needs a valid isin and a non-empty sourceRef`,
      });
      failed = true;
      return;
    }
    if (byIsin.has(isin)) {
      refusals.push({
        code: 'SECTOR_SUPPLEMENT_DUPLICATE_ISIN',
        detail: `sector-mapping entry ${index} repeats an ISIN`,
      });
      failed = true;
      return;
    }

    if (basis === 'OWNER_APPROVED_MAPPING' || basis === 'REL1_ACCEPTED_PRESERVED') {
      if (!isCanonicalIrrSector(sector)) {
        refusals.push({
          code: 'SECTOR_SUPPLEMENT_ENTRY_INVALID',
          detail: `sector-mapping entry ${index} with basis ${basis} must assign an exact canonical IRR SECTOR_NAMES value`,
        });
        failed = true;
        return;
      }
      byIsin.set(isin, { basis, sector });
    } else if (basis === 'OWNER_APPROVED_UNCLASSIFIED') {
      if (sector !== 'UNCLASSIFIED') {
        refusals.push({
          code: 'SECTOR_SUPPLEMENT_ENTRY_INVALID',
          detail: `sector-mapping entry ${index} with basis OWNER_APPROVED_UNCLASSIFIED must set sector to "UNCLASSIFIED"`,
        });
        failed = true;
        return;
      }
      byIsin.set(isin, { basis, sector: 'UNCLASSIFIED' });
    } else if (basis === 'UNDECIDED_NULL') {
      if (sector !== null) {
        refusals.push({
          code: 'SECTOR_SUPPLEMENT_ENTRY_INVALID',
          detail: `sector-mapping entry ${index} with basis UNDECIDED_NULL must set sector to null`,
        });
        failed = true;
        return;
      }
      byIsin.set(isin, { basis, sector: null });
    } else {
      refusals.push({
        code: 'SECTOR_SUPPLEMENT_ENTRY_INVALID',
        detail: `sector-mapping entry ${index} has an unsupported basis`,
      });
      failed = true;
    }
  });
  if (failed) return null;
  return { byIsin, sourceLabel: asTrimmedString(input.sourceLabel), entries: byIsin.size };
}

interface ParsedListingVariantEntry {
  readonly listingId: string;
  readonly seriesVariants: ReadonlyArray<string>;
  readonly rawBrokerSecurityIds: ReadonlyArray<string>;
  readonly ownerDecisionRef: string;
  readonly discrepancyCode: string | null;
  readonly sourceRef: string;
}

interface ParsedListingVariantSupplement {
  readonly byIsin: ReadonlyMap<string, ParsedListingVariantEntry>;
  readonly sourceLabel: string | null;
  readonly entries: number;
}

function parseListingVariantSupplement(
  input: ListingVariantSupplementInput,
  refusals: Refusal[],
): ParsedListingVariantSupplement | null {
  if (input.schemaVersion !== LISTING_VARIANT_SUPPLEMENT_SCHEMA || !Array.isArray(input.entries)) {
    refusals.push({
      code: 'LISTING_VARIANT_SUPPLEMENT_MALFORMED',
      detail: `the listing-variant supplement must declare schemaVersion ${LISTING_VARIANT_SUPPLEMENT_SCHEMA} and an entries array`,
    });
    return null;
  }
  if (!SHA256_PATTERN.test(input.sha256)) {
    refusals.push({
      code: 'LISTING_VARIANT_SUPPLEMENT_MALFORMED',
      detail: 'the listing-variant supplement digest is not a SHA-256 value',
    });
    return null;
  }

  const byIsin = new Map<string, ParsedListingVariantEntry>();
  let failed = false;
  (input.entries as ReadonlyArray<ListingVariantSupplementEntry | null>).forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      refusals.push({
        code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
        detail: `listing-variant entry ${index} must be a JSON object`,
      });
      failed = true;
      return;
    }
    const isin = entry.isin;
    const listingId = typeof entry.listingId === 'string' && entry.listingId === entry.listingId.trim() ? entry.listingId : null;
    const ownerDecisionRef = asTrimmedString(entry.ownerDecisionRef);
    const sourceRef = asTrimmedString(entry.sourceRef);
    if (!isValidIsin(isin) || listingId === null || !NSE_EQ_LISTING_ID_PATTERN.test(listingId) || ownerDecisionRef === null || sourceRef === null) {
      refusals.push({
        code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
        detail: `listing-variant entry ${index} needs a valid isin, canonical NSE EQ listingId, ownerDecisionRef, and non-empty sourceRef`,
      });
      failed = true;
      return;
    }
    if (byIsin.has(isin)) {
      refusals.push({
        code: 'LISTING_VARIANT_SUPPLEMENT_DUPLICATE_ISIN',
        detail: `listing-variant entry ${index} repeats an ISIN`,
      });
      failed = true;
      return;
    }
    let discrepancyCode: string | null = null;
    if (entry.discrepancyCode !== undefined && entry.discrepancyCode !== null) {
      if (typeof entry.discrepancyCode !== 'string' || !DISCREPANCY_CODE_PATTERN.test(entry.discrepancyCode)) {
        refusals.push({
          code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
          detail: `listing-variant entry ${index} discrepancyCode must be an uppercase token when supplied`,
        });
        failed = true;
        return;
      }
      discrepancyCode = entry.discrepancyCode;
    }

    if (!Array.isArray(entry.seriesVariants) || entry.seriesVariants.length === 0) {
      refusals.push({
        code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
        detail: `listing-variant entry ${index} seriesVariants must be a non-empty array of uppercase 1-4 character codes`,
      });
      failed = true;
      return;
    }
    const variants: string[] = [];
    const seenVariants = new Set<string>();
    for (const member of entry.seriesVariants) {
      if (typeof member !== 'string' || member !== member.trim().toUpperCase() || !BROKER_SERIES_VARIANT_PATTERN.test(member)) {
        refusals.push({
          code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
          detail: `listing-variant entry ${index} contains invalid seriesVariant "${String(member)}" (must be trimmed uppercase 1-4 alphanumeric characters)`,
        });
        failed = true;
        return;
      }
      if (member === 'EQ') {
        refusals.push({
          code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
          detail: `listing-variant entry ${index} declares seriesVariant "EQ", which equals the listing's own governed series`,
        });
        failed = true;
        return;
      }
      if (seenVariants.has(member)) {
        refusals.push({
          code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
          detail: `listing-variant entry ${index} repeats seriesVariant "${member}"`,
        });
        failed = true;
        return;
      }
      seenVariants.add(member);
      variants.push(member);
    }

    if (!Array.isArray(entry.rawBrokerSecurityIds) || entry.rawBrokerSecurityIds.length === 0) {
      refusals.push({
        code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
        detail: `listing-variant entry ${index} rawBrokerSecurityIds must be a non-empty array of canonical ISIN:<isin>:<variant> identifiers`,
      });
      failed = true;
      return;
    }
    const rawIds: string[] = [];
    const seenRawIds = new Set<string>();
    const coveredVariants = new Set<string>();
    for (const rawId of entry.rawBrokerSecurityIds) {
      if (typeof rawId !== 'string') {
        refusals.push({
          code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
          detail: `listing-variant entry ${index} rawBrokerSecurityIds members must be strings`,
        });
        failed = true;
        return;
      }
      const match = D114_SECURITY_ID_PATTERN.exec(rawId);
      if (match === null || match[1] !== isin || !seenVariants.has(match[2]!) || seenRawIds.has(rawId)) {
        refusals.push({
          code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
          detail: `listing-variant entry ${index} rawBrokerSecurityId "${rawId}" must be a unique canonical ISIN:${isin}:<variant> matching seriesVariants`,
        });
        failed = true;
        return;
      }
      seenRawIds.add(rawId);
      coveredVariants.add(match[2]!);
      rawIds.push(rawId);
    }
    for (const v of variants) {
      if (!coveredVariants.has(v)) {
        refusals.push({
          code: 'LISTING_VARIANT_SUPPLEMENT_ENTRY_INVALID',
          detail: `listing-variant entry ${index} is missing canonical broker lineage ISIN:${isin}:${v} in rawBrokerSecurityIds`,
        });
        failed = true;
        return;
      }
    }

    byIsin.set(isin, {
      listingId,
      seriesVariants: variants,
      rawBrokerSecurityIds: rawIds,
      ownerDecisionRef,
      discrepancyCode,
      sourceRef,
    });
  });

  if (failed) return null;
  return { byIsin, sourceLabel: asTrimmedString(input.sourceLabel), entries: byIsin.size };
}

interface ParsedBseListingDateEvidenceRecord {
  readonly documentId: string;
  readonly sha256: string;
  readonly isin: string;
  readonly bseScripCode: string;
  readonly cin: string;
  readonly acceptedDate: string;
  readonly acceptedOption: string;
  readonly primaryExchangeNoticeNo?: string;
  readonly admissionDayBseGroupRaw?: string;
  readonly evidencePdfSha256s: ReadonlyArray<string>;
  readonly preservedLimitationCodes: ReadonlyArray<string>;
  readonly symbolDiscrepancyResolved: boolean;
  readonly historicalGroupBVerified: boolean;
  readonly exchangeNoticeRetrieved: boolean;
  readonly bseEmissionBlockedBy: ReadonlyArray<BseEmissionBlockerCode>;
}

const BSE_SCRIP_CODE_PATTERN = /^\d{6}$/;

function asObjectRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseBseListingDateEvidence(
  inputs: ReadonlyArray<BseListingDateEvidenceInput>,
  refusals: Refusal[],
): ReadonlyArray<ParsedBseListingDateEvidenceRecord> | null {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    refusals.push({
      code: 'BSE_LISTING_DATE_EVIDENCE_MALFORMED',
      detail: 'bseListingDateEvidence must be a non-empty array when supplied',
    });
    return null;
  }

  let failed = false;
  const seenIsins = new Set<string>();
  const parsed: ParsedBseListingDateEvidenceRecord[] = [];

  inputs.forEach((raw, index) => {
    const rec = asObjectRecord(raw);
    if (rec === null) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_MALFORMED',
        detail: `bseListingDateEvidence[${index}] must be an object`,
      });
      failed = true;
      return;
    }
    if (typeof rec.sha256 !== 'string' || !SHA256_PATTERN.test(rec.sha256)) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_MALFORMED',
        detail: `bseListingDateEvidence[${index}] must carry a 64-character lowercase hex file sha256`,
      });
      failed = true;
      return;
    }
    if (rec.schemaVersion !== BSE_LISTING_DATE_EVIDENCE_SCHEMA) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_MALFORMED',
        detail: `bseListingDateEvidence[${index}] schemaVersion must be ${BSE_LISTING_DATE_EVIDENCE_SCHEMA}`,
      });
      failed = true;
      return;
    }
    const documentId = asTrimmedString(rec.documentId);
    if (documentId === null) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_MALFORMED',
        detail: `bseListingDateEvidence[${index}] requires a non-empty documentId`,
      });
      failed = true;
      return;
    }
    if (rec.status !== 'ACCEPTED_EVIDENCE_ROUTE_ONLY') {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] status must be ACCEPTED_EVIDENCE_ROUTE_ONLY`,
      });
      failed = true;
      return;
    }
    const isOption2Only = rec.acceptedOption === 'OPTION_2_ISSUER_STATUTORY_FILINGS';
    const isPrimaryNoticeRoute =
      rec.acceptedOption === 'EXCHANGE_ISSUED_LISTING_NOTICE_PRIMARY_WITH_OPTION_2_CORROBORATION';
    if (!isOption2Only && !isPrimaryNoticeRoute) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] acceptedOption must be OPTION_2_ISSUER_STATUTORY_FILINGS or EXCHANGE_ISSUED_LISTING_NOTICE_PRIMARY_WITH_OPTION_2_CORROBORATION`,
      });
      failed = true;
      return;
    }

    const subject = asObjectRecord(rec.subject);
    const decision = asObjectRecord(rec.acceptedDecision);
    if (subject === null || decision === null) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_MALFORMED',
        detail: `bseListingDateEvidence[${index}] requires subject and acceptedDecision objects`,
      });
      failed = true;
      return;
    }

    const isin = subject.isin;
    if (!isValidIsin(isin) || !isin.startsWith('IN')) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] subject.isin is invalid`,
      });
      failed = true;
      return;
    }
    if (seenIsins.has(isin)) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_DUPLICATE_ISIN',
        detail: `bseListingDateEvidence contains duplicate record for ISIN ${isin}`,
      });
      failed = true;
      return;
    }
    seenIsins.add(isin);

    const bseScripCode = subject.bseScripCode;
    if (typeof bseScripCode !== 'string' || !BSE_SCRIP_CODE_PATTERN.test(bseScripCode)) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] subject.bseScripCode must be a 6-digit BSE code`,
      });
      failed = true;
      return;
    }
    const cin = subject.cin;
    if (!isStructurallyValidCin(cin)) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] subject.cin is not a valid MCA CIN`,
      });
      failed = true;
      return;
    }

    const disc = asObjectRecord(subject.bseSecurityIdDiscrepancyPreserved);
    const pinnedSecId = disc === null ? null : asTrimmedString(disc.pinnedBseMasterSecurityId);
    if (
      disc === null ||
      pinnedSecId === null ||
      asTrimmedString(disc.annualReportFy24BseStockCodeLabel) === null ||
      typeof disc.resolved !== 'boolean'
    ) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] must explicitly preserve BSE stock-code discrepancy record`,
      });
      failed = true;
      return;
    }
    if (isOption2Only && disc.resolved !== false) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] must explicitly preserve unresolved BSE stock-code discrepancy (resolved: false) under Option-2-only`,
      });
      failed = true;
      return;
    }

    if (decision.attribute !== 'bseListingDate') {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] acceptedDecision.attribute must be bseListingDate`,
      });
      failed = true;
      return;
    }
    if (!isValidIsoCalendarDate(decision.acceptedDate)) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] acceptedDecision.acceptedDate must be a valid YYYY-MM-DD calendar date`,
      });
      failed = true;
      return;
    }
    if (decision.nseDateSubstituted !== false) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] acceptedDecision.nseDateSubstituted must be false`,
      });
      failed = true;
      return;
    }

    let primaryExchangeNoticeNo: string | undefined;
    let admissionDayBseGroupRaw: string | undefined;
    if (isPrimaryNoticeRoute) {
      const notice = asObjectRecord(rec.primaryExchangeNotice);
      const noticeNo = notice === null ? null : asTrimmedString(notice.noticeNo);
      const rawGroup = typeof decision.admissionDayBseGroupRaw === 'string' && decision.admissionDayBseGroupRaw.trim().length > 0
        ? decision.admissionDayBseGroupRaw
        : null;
      if (
        notice === null ||
        noticeNo === null ||
        typeof notice.sha256 !== 'string' ||
        !SHA256_PATTERN.test(notice.sha256) ||
        decision.admissionDayBseGroupVerified !== true ||
        rawGroup === null
      ) {
        refusals.push({
          code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
          detail: `bseListingDateEvidence[${index}] primary notice route requires primaryExchangeNotice (noticeNo, sha256) and verified admissionDayBseGroupRaw`,
        });
        failed = true;
        return;
      }
      primaryExchangeNoticeNo = noticeNo;
      admissionDayBseGroupRaw = rawGroup;
    }

    if (!Array.isArray(rec.acceptedEvidence) || rec.acceptedEvidence.length === 0) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] acceptedEvidence must be a non-empty array`,
      });
      failed = true;
      return;
    }
    const evidenceHashes: string[] = [];
    const exchangeNoticeIds = new Set<string>();
    let anyEstablishesGroup = false;
    for (let evIdx = 0; evIdx < rec.acceptedEvidence.length; evIdx += 1) {
      const ev = asObjectRecord(rec.acceptedEvidence[evIdx]);
      const evId = ev === null ? null : asTrimmedString(ev.id);
      if (
        ev === null ||
        evId === null ||
        asTrimmedString(ev.filename) === null ||
        asTrimmedString(ev.custodyPath) === null ||
        typeof ev.sha256 !== 'string' ||
        !SHA256_PATTERN.test(ev.sha256) ||
        typeof ev.byteLength !== 'number' ||
        !Number.isInteger(ev.byteLength) ||
        ev.byteLength <= 0 ||
        typeof ev.establishesBseGroupB !== 'boolean'
      ) {
        refusals.push({
          code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
          detail: `bseListingDateEvidence[${index}].acceptedEvidence[${evIdx}] is malformed`,
        });
        failed = true;
        return;
      }
      if (isOption2Only && ev.establishesBseGroupB !== false) {
        refusals.push({
          code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
          detail: `bseListingDateEvidence[${index}].acceptedEvidence[${evIdx}] contradicts unverified Group B under Option-2-only`,
        });
        failed = true;
        return;
      }
      if (ev.origin === 'EXCHANGE_ISSUED_NOTICE') {
        exchangeNoticeIds.add(evId);
      } else if (ev.establishesBseGroupB) {
        refusals.push({
          code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
          detail: `bseListingDateEvidence[${index}].acceptedEvidence[${evIdx}] only EXCHANGE_ISSUED_NOTICE may establish BSE Group B`,
        });
        failed = true;
        return;
      }
      if (ev.establishesBseGroupB) anyEstablishesGroup = true;
      evidenceHashes.push(ev.sha256);
    }
    if (isPrimaryNoticeRoute && (exchangeNoticeIds.size === 0 || !anyEstablishesGroup)) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] primary notice route requires an EXCHANGE_ISSUED_NOTICE item establishing BSE Group B`,
      });
      failed = true;
      return;
    }
    if (
      isPrimaryNoticeRoute &&
      disc.resolved === true &&
      (typeof disc.resolvedByEvidenceId !== 'string' ||
        !exchangeNoticeIds.has(disc.resolvedByEvidenceId) ||
        disc.resolvedValue !== pinnedSecId)
    ) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] discrepancy resolution must reference a custodied EXCHANGE_ISSUED_NOTICE item and match pinnedBseMasterSecurityId`,
      });
      failed = true;
      return;
    }

    if (!Array.isArray(rec.mandatoryProvenanceLimitations)) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
        detail: `bseListingDateEvidence[${index}] mandatoryProvenanceLimitations must be an array`,
      });
      failed = true;
      return;
    }
    const limCodes: string[] = [];
    const seenCodes = new Set<string>();
    for (let limIdx = 0; limIdx < rec.mandatoryProvenanceLimitations.length; limIdx += 1) {
      const lim = asObjectRecord(rec.mandatoryProvenanceLimitations[limIdx]);
      const code = lim === null ? null : asTrimmedString(lim.code);
      const statement = lim === null ? null : asTrimmedString(lim.statement);
      if (code === null || statement === null || seenCodes.has(code)) {
        refusals.push({
          code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
          detail: `bseListingDateEvidence[${index}].mandatoryProvenanceLimitations[${limIdx}] must carry a unique code and non-empty statement`,
        });
        failed = true;
        return;
      }
      seenCodes.add(code);
      limCodes.push(code);
    }
    const requiredLimCodes = isPrimaryNoticeRoute
      ? MANDATORY_BSE_EXCHANGE_NOTICE_RETAINED_LIMITATION_CODES
      : MANDATORY_BSE_LISTING_DATE_OPTION2_LIMITATION_CODES;
    for (const requiredCode of requiredLimCodes) {
      if (!seenCodes.has(requiredCode)) {
        refusals.push({
          code: 'BSE_LISTING_DATE_EVIDENCE_INVALID',
          detail: `bseListingDateEvidence[${index}] is missing mandatory provenance limitation code ${requiredCode}`,
        });
        failed = true;
        return;
      }
    }

    const blockers: BseEmissionBlockerCode[] = isPrimaryNoticeRoute
      ? BSE_EMISSION_BLOCKER_CODES.filter((c) => c !== 'HISTORICAL_BSE_GROUP_B_UNVERIFIED')
      : [...BSE_EMISSION_BLOCKER_CODES];

    parsed.push({
      documentId,
      sha256: rec.sha256,
      isin,
      bseScripCode,
      cin,
      acceptedDate: decision.acceptedDate,
      acceptedOption: rec.acceptedOption as string,
      ...(primaryExchangeNoticeNo !== undefined ? { primaryExchangeNoticeNo } : {}),
      ...(admissionDayBseGroupRaw !== undefined ? { admissionDayBseGroupRaw } : {}),
      evidencePdfSha256s: evidenceHashes.sort(byCodeUnit),
      preservedLimitationCodes: limCodes.sort(byCodeUnit),
      symbolDiscrepancyResolved: disc.resolved,
      historicalGroupBVerified: anyEstablishesGroup,
      exchangeNoticeRetrieved: isPrimaryNoticeRoute,
      bseEmissionBlockedBy: blockers,
    });
  });

  if (failed) return null;
  parsed.sort((a, b) => byCodeUnit(a.isin, b.isin) || byCodeUnit(a.documentId, b.documentId));
  return parsed;
}

/* ------------------------------------------------------------------------------------------ *
 * Serialisation
 * ------------------------------------------------------------------------------------------ */

function serialise(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function digestOfText(text: string): FileDigest {
  const bytes = Buffer.from(text, 'utf8');
  return { sha256: sha256Hex(bytes), bytes: bytes.length };
}

export interface RosterLabelOptions {
  readonly mappingVersion?: IrrIdentityExportMappingVersion;
  readonly sectorSupplementSha256?: string | null;
  readonly listingVariantSupplementSha256?: string | null;
  readonly deliveryScope?: IrrIdentityDeliveryScope;
  readonly scopeCount?: number;
  readonly scopeListSha256?: string | null;
}

export function rosterLabelFor(
  revision: Readonly<GovernedSourceRevision>,
  supplementSha256: string | null,
  options?: RosterLabelOptions,
): string {
  const mappingVersion = options?.mappingVersion ?? IRR_IDENTITY_EXPORT_MAPPING_VERSION;
  const supplement = supplementSha256 === null ? 'none' : `sha256 ${supplementSha256}`;
  if (mappingVersion === IRR_IDENTITY_EXPORT_MAPPING_VERSION) {
    return (
      `IPD P04 security master export, NSE CM series EQ; batch ${revision.batchId}; ` +
      `master sha256 ${revision.fileChecksumSha256}; mapping ${IRR_IDENTITY_EXPORT_MAPPING_VERSION}; ` +
      `issuer-key supplement ${supplement}`
    );
  }
  const scopePart =
    options?.deliveryScope === 'PORTFOLIO_SUBSET'
      ? `PORTFOLIO_SUBSET(${options.scopeCount ?? 0}, list sha256 ${options.scopeListSha256 ?? 'none'})`
      : 'FULL_UNIVERSE';
  const sectorPart =
    options?.sectorSupplementSha256 === null || options?.sectorSupplementSha256 === undefined
      ? 'none'
      : `sha256 ${options.sectorSupplementSha256}`;
  const variantPart =
    options?.listingVariantSupplementSha256 === null || options?.listingVariantSupplementSha256 === undefined
      ? ''
      : `; listing-variant supplement sha256 ${options.listingVariantSupplementSha256}`;
  return (
    `IPD P04 security master export, NSE CM series EQ; batch ${revision.batchId}; ` +
    `master sha256 ${revision.fileChecksumSha256}; mapping ${mappingVersion}; ` +
    `scope ${scopePart}; issuer-key supplement ${supplement}; sector-mapping supplement ${sectorPart}${variantPart}`
  );
}

export function listingSourceRefFor(revision: Readonly<GovernedSourceRevision>): string {
  return (
    `IPD P04 ${revision.batchId}: NSE CM listing master, series EQ. ` +
    'Symbol as carried by the master; effectiveFrom is the NSE date of listing; no symbol history.'
  );
}

export function listingVariantSourceRefFor(
  revision: Readonly<GovernedSourceRevision>,
  variant: {
    readonly seriesVariants: ReadonlyArray<string>;
    readonly rawBrokerSecurityIds: ReadonlyArray<string>;
    readonly ownerDecisionRef: string;
    readonly discrepancyCode: string | null;
    readonly sourceRef: string;
  },
): string {
  const base = listingSourceRefFor(revision);
  const discrepancyPart = variant.discrepancyCode === null ? '' : `; discrepancy ${variant.discrepancyCode}`;
  return (
    `${base} Declared broker seriesVariants [${variant.seriesVariants.join(',')}] per ${variant.ownerDecisionRef}; ` +
    `broker lineage ${variant.rawBrokerSecurityIds.join(',')}${discrepancyPart} (${variant.sourceRef}).`
  );
}

/* ------------------------------------------------------------------------------------------ *
 * Independent check of the produced files
 * ------------------------------------------------------------------------------------------ */

/**
 * Check the three file texts against the structural rules of the IRR identity schema. It works on
 * the serialised text, not on the objects the generator built, so a serialisation defect is caught.
 * IRR's loader is still the gate; this refuses an export IRR would certainly refuse.
 */
export function checkIrrIdentityFiles(files: Readonly<Record<IrrIdentityFileName, string>>): string[] {
  const problems: string[] = [];
  const parse = (name: IrrIdentityFileName): Record<string, unknown> | null => {
    const text = files[name];
    if (typeof text !== 'string' || !text.endsWith('\n') || text.includes('\r')) {
      problems.push(`${name}: text must use LF line endings and end with a newline`);
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        problems.push(`${name}: root is not an object`);
        return null;
      }
      return parsed as Record<string, unknown>;
    } catch {
      problems.push(`${name}: not valid JSON`);
      return null;
    }
  };

  const roster = parse(IRR_IDENTITY_FILE_NAMES.roster);
  const listingMap = parse(IRR_IDENTITY_FILE_NAMES.listingMap);
  const corporateActions = parse(IRR_IDENTITY_FILE_NAMES.corporateActions);
  if (roster === null || listingMap === null || corporateActions === null) return problems;

  for (const [name, root] of [
    [IRR_IDENTITY_FILE_NAMES.roster, roster],
    [IRR_IDENTITY_FILE_NAMES.listingMap, listingMap],
    [IRR_IDENTITY_FILE_NAMES.corporateActions, corporateActions],
  ] as const) {
    if (root.schemaVersion !== IRR_IDENTITY_SCHEMA) problems.push(`${name}: schemaVersion is not ${IRR_IDENTITY_SCHEMA}`);
  }

  const label = roster.rosterLabel;
  if (typeof label !== 'string' || label.length === 0) problems.push('roster: rosterLabel is required');
  // IRR classifies a roster whose label contains this word as a fixture.
  else if (/synthetic/i.test(label)) problems.push('roster: rosterLabel must not describe the roster as synthetic');

  const issuers = Array.isArray(roster.issuers) ? (roster.issuers as Record<string, unknown>[]) : null;
  const securities = Array.isArray(roster.securities) ? (roster.securities as Record<string, unknown>[]) : null;
  const entries = Array.isArray(listingMap.entries) ? (listingMap.entries as Record<string, unknown>[]) : null;
  const actions = Array.isArray(corporateActions.actions) ? corporateActions.actions : null;
  if (issuers === null) problems.push('roster: issuers must be an array');
  if (securities === null) problems.push('roster: securities must be an array');
  if (entries === null) problems.push('listing map: entries must be an array');
  if (actions === null) problems.push('corporate actions: actions must be an array');
  if (issuers === null || securities === null || entries === null || actions === null) return problems;
  if (issuers.length === 0) problems.push('roster: no issuer');

  const issuerIds = new Set<string>();
  const claimedCins = new Set<string>();
  const claimedEquityIsins = new Set<string>();
  const equityIsinByIssuer = new Map<string, string>();
  let previous = '';
  for (const issuer of issuers) {
    const issuerId = String(issuer.issuerId);
    if (issuerId <= previous) problems.push(`roster: issuers are not strictly ordered at ${issuerId}`);
    previous = issuerId;
    if (issuerIds.has(issuerId)) problems.push(`roster: duplicate issuer ${issuerId}`);
    issuerIds.add(issuerId);
    const equityIsin = issuer.equityIsin;
    if (!isValidIsin(equityIsin)) {
      problems.push(`roster: issuer ${issuerId} has no valid equityIsin`);
      continue;
    }
    if (claimedEquityIsins.has(equityIsin)) problems.push(`roster: equity ISIN of ${issuerId} is claimed twice`);
    claimedEquityIsins.add(equityIsin);
    equityIsinByIssuer.set(issuerId, equityIsin);
    if (issuer.issuerKeyBasis === 'CIN') {
      if (!isStructurallyValidCin(issuer.cin) || issuerId !== `IN:CIN:${issuer.cin}`) {
        problems.push(`roster: issuer ${issuerId} is keyed by CIN but its cin does not match`);
      } else if (claimedCins.has(issuer.cin)) {
        problems.push(`roster: CIN of ${issuerId} is claimed twice`);
      } else {
        claimedCins.add(issuer.cin);
      }
    } else if (issuer.issuerKeyBasis === 'EQUITY_ISIN') {
      if (issuer.cin !== null || issuerId !== `IN:EQISIN:${equityIsin}`) {
        problems.push(`roster: issuer ${issuerId} is keyed by equity ISIN but its fields do not match`);
      }
    } else {
      problems.push(`roster: issuer ${issuerId} has an unknown issuerKeyBasis`);
    }
    if (typeof issuer.legalName !== 'string' || issuer.legalName.length === 0) {
      problems.push(`roster: issuer ${issuerId} has no legalName`);
    }
    const sector = issuer.sector;
    const isMapping1Label =
      typeof label === 'string' && label.includes(`mapping ${IRR_IDENTITY_EXPORT_MAPPING_VERSION};`);
    if (isMapping1Label) {
      if (sector !== 'UNCLASSIFIED') {
        problems.push(`roster: issuer ${issuerId} sector must be UNCLASSIFIED under ${IRR_IDENTITY_EXPORT_MAPPING_VERSION}`);
      }
    } else if (sector !== null && sector !== 'UNCLASSIFIED' && !isCanonicalIrrSector(sector)) {
      problems.push(`roster: issuer ${issuerId} has invalid IRR sector value`);
    }
    if (issuer.status !== 'ELIGIBLE' || issuer.foreignIssuer !== false) {
      problems.push(`roster: issuer ${issuerId} is not exported as an eligible Indian issuer`);
    }
  }

  const securityIssuer = new Map<string, string>();
  const securityIsins = new Set<string>();
  previous = '';
  for (const security of securities) {
    const securityId = String(security.securityId);
    if (securityId <= previous) problems.push(`roster: securities are not strictly ordered at ${securityId}`);
    previous = securityId;
    const isin = security.isin;
    if (!isValidIsin(isin) || securityId !== `IN:ISIN:${isin}`) {
      problems.push(`roster: security ${securityId} is not IN:ISIN:<valid isin>`);
      continue;
    }
    if (securityIsins.has(isin)) problems.push(`roster: duplicate security ${securityId}`);
    securityIsins.add(isin);
    const issuerId = String(security.issuerId);
    if (!issuerIds.has(issuerId)) problems.push(`roster: security ${securityId} names an issuer that is not in the roster`);
    if (security.instrumentType !== 'EQUITY' || security.status !== 'ASSESSABLE') {
      problems.push(`roster: security ${securityId} is not exported as assessable equity`);
    }
    securityIssuer.set(securityId, issuerId);
  }
  for (const [issuerId, equityIsin] of equityIsinByIssuer) {
    if (securityIssuer.get(`IN:ISIN:${equityIsin}`) !== issuerId) {
      problems.push(`roster: issuer ${issuerId} declares an equity ISIN it does not own as a security`);
    }
  }

  const listingIds = new Set<string>();
  const listedSecurities = new Set<string>();
  previous = '';
  for (const entry of entries) {
    const listingId = String(entry.listingId);
    if (listingId <= previous) problems.push(`listing map: entries are not strictly ordered at ${listingId}`);
    previous = listingId;
    if (listingIds.has(listingId)) problems.push(`listing map: duplicate listing ${listingId}`);
    listingIds.add(listingId);
    const symbol = String(entry.symbol);
    if (
      entry.exchange !== 'NSE' ||
      entry.series !== 'EQ' ||
      entry.instrumentType !== 'EQUITY' ||
      !LISTING_SYMBOL_PATTERN.test(symbol) ||
      listingId !== `IN:NSE:${symbol}:EQ:EQUITY`
    ) {
      problems.push(`listing map: ${listingId} is not a canonical NSE EQ equity listing identifier`);
    }
    const securityId = String(entry.securityId);
    const issuerId = securityIssuer.get(securityId);
    if (issuerId === undefined) problems.push(`listing map: ${listingId} names a security that is not in the roster`);
    else if (entry.issuerId !== issuerId) problems.push(`listing map: ${listingId} names a different issuer than its security`);
    listedSecurities.add(securityId);
    if (typeof entry.effectiveFrom !== 'string' || calendarDateOf(`${entry.effectiveFrom}T00:00:00.000Z`) === null) {
      problems.push(`listing map: ${listingId} has no valid effectiveFrom`);
    }
    if (entry.effectiveTo !== null) problems.push(`listing map: ${listingId} must have an open window`);
    if (typeof entry.sourceRef !== 'string' || entry.sourceRef.length === 0) {
      problems.push(`listing map: ${listingId} has no sourceRef`);
    }
    if (entry.seriesVariants !== undefined) {
      if (!Array.isArray(entry.seriesVariants) || entry.seriesVariants.length === 0) {
        problems.push(`listing map: ${listingId} seriesVariants must be a non-empty array when present`);
      } else {
        const seen = new Set<string>();
        const securityIsin = securityId.startsWith('IN:ISIN:') ? securityId.slice('IN:ISIN:'.length) : '';
        for (const member of entry.seriesVariants) {
          if (typeof member !== 'string' || member !== member.trim().toUpperCase() || !BROKER_SERIES_VARIANT_PATTERN.test(member)) {
            problems.push(`listing map: ${listingId} contains invalid seriesVariant "${String(member)}"`);
          } else if (member === entry.series) {
            problems.push(`listing map: ${listingId} seriesVariant "${member}" equals own series`);
          } else if (seen.has(member)) {
            problems.push(`listing map: ${listingId} repeats seriesVariant "${member}"`);
          } else {
            seen.add(member);
            if (typeof entry.sourceRef !== 'string' || !entry.sourceRef.includes(`ISIN:${securityIsin}:${member}`)) {
              problems.push(`listing map: ${listingId} sourceRef must retain canonical broker lineage ISIN:${securityIsin}:${member}`);
            }
          }
        }
      }
    }
  }
  for (const securityId of securityIssuer.keys()) {
    if (!listedSecurities.has(securityId)) problems.push(`listing map: security ${securityId} has no listing`);
  }
  if (actions.length !== 0) problems.push('corporate actions: mapping 1 exports an empty table');

  return problems;
}

/* ------------------------------------------------------------------------------------------ *
 * The export
 * ------------------------------------------------------------------------------------------ */

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function buildIrrIdentitySources(input: IrrIdentityExportInput): IrrIdentityExportResult {
  const refusals: Refusal[] = [];
  const incomplete: Incomplete[] = [];
  const { masterEntities, masterRevision } = input;
  const acceptedWithheld = input.acceptedWithheld ?? 0;
  const acceptedUncovered = input.acceptedUncovered ?? 0;

  const requestedMapping = input.mappingVersion ?? IRR_IDENTITY_EXPORT_MAPPING_VERSION;
  const mappingSupported = (SUPPORTED_IRR_IDENTITY_EXPORT_MAPPING_VERSIONS as readonly string[]).includes(requestedMapping);
  const mappingVersion: IrrIdentityExportMappingVersion = mappingSupported
    ? requestedMapping
    : IRR_IDENTITY_EXPORT_MAPPING_VERSION;
  const isMapping2 = mappingSupported && mappingVersion === IRR_IDENTITY_EXPORT_MAPPING_2_VERSION;
  if (!mappingSupported) {
    refusals.push({
      code: 'MAPPING_VERSION_UNSUPPORTED',
      detail: `unsupported mappingVersion "${String(requestedMapping)}"; supported: ${SUPPORTED_IRR_IDENTITY_EXPORT_MAPPING_VERSIONS.join(', ')}`,
    });
  }

  const deliveryScope: IrrIdentityDeliveryScope = input.deliveryScope ?? 'FULL_UNIVERSE';
  const hasSectorSupplement = input.sectorMappingSupplement !== undefined && input.sectorMappingSupplement !== null;
  const hasListingVariantSupplement = input.listingVariantSupplement !== undefined && input.listingVariantSupplement !== null;
  const hasBseListingDateEvidence = input.bseListingDateEvidence !== undefined && input.bseListingDateEvidence !== null;
  const hasScopeIsins = input.scopeIsins !== undefined && input.scopeIsins !== null;
  if (mappingSupported && !isMapping2) {
    if (hasSectorSupplement) {
      refusals.push({
        code: 'MAPPING_2_REQUIRED',
        detail: `sectorMappingSupplement requires mappingVersion ${IRR_IDENTITY_EXPORT_MAPPING_2_VERSION}`,
      });
    }
    if (hasListingVariantSupplement) {
      refusals.push({
        code: 'MAPPING_2_REQUIRED',
        detail: `listingVariantSupplement requires mappingVersion ${IRR_IDENTITY_EXPORT_MAPPING_2_VERSION}`,
      });
    }
    if (hasBseListingDateEvidence) {
      refusals.push({
        code: 'MAPPING_2_REQUIRED',
        detail: `bseListingDateEvidence requires mappingVersion ${IRR_IDENTITY_EXPORT_MAPPING_2_VERSION}`,
      });
    }
    if (deliveryScope !== 'FULL_UNIVERSE' || hasScopeIsins) {
      refusals.push({
        code: 'MAPPING_2_REQUIRED',
        detail: `deliveryScope filtering requires mappingVersion ${IRR_IDENTITY_EXPORT_MAPPING_2_VERSION}`,
      });
    }
  }
  if (deliveryScope !== 'FULL_UNIVERSE' && deliveryScope !== 'PORTFOLIO_SUBSET') {
    refusals.push({
      code: 'DELIVERY_SCOPE_INVALID',
      detail: `unsupported deliveryScope "${String(deliveryScope)}"; expected FULL_UNIVERSE or PORTFOLIO_SUBSET`,
    });
  }

  if (!isNonNegativeInteger(acceptedWithheld) || !isNonNegativeInteger(acceptedUncovered)) {
    refusals.push({ code: 'ACKNOWLEDGEMENT_INVALID', detail: 'accepted counts must be non-negative integers' });
  }

  /* ---- input integrity ---- */
  const observedChecksum = computeSecurityMasterChecksum(masterEntities);
  const checksumVerified = observedChecksum === masterRevision.fileChecksumSha256;
  if (masterEntities.length === 0) {
    refusals.push({ code: 'MASTER_EMPTY', detail: 'the security master has no record' });
  }
  if (!Object.prototype.hasOwnProperty.call(SERIES_EQ_UNIVERSE_BATCHES, masterRevision.batchId)) {
    refusals.push({
      code: 'MASTER_UNIVERSE_BASIS_UNKNOWN',
      detail: 'the batch is not one whose universe is established as NSE series EQ; P04 records carry no series, so no listing series can be stated',
    });
  }
  if (masterEntities.length !== masterRevision.recordCount) {
    refusals.push({
      code: 'MASTER_RECORD_COUNT_MISMATCH',
      detail: `the revision declares ${masterRevision.recordCount} records; ${masterEntities.length} were supplied`,
    });
  }
  if (!checksumVerified) {
    refusals.push({
      code: 'MASTER_CHECKSUM_MISMATCH',
      detail: 'the supplied records do not hash to the checksum the revision declares',
    });
  }

  /* ---- P7 corroboration ---- */
  const p7NseSeriesByIsin = new Map<string, Set<string>>();
  let p7Corroboration: IrrIdentityExportReport['p7Corroboration'] = null;
  let p7Input: IrrIdentityExportReport['inputs']['p7QualificationManifest'] = { supplied: false };
  if (input.p7 !== undefined && input.p7 !== null) {
    const p7 = input.p7;
    if (!Array.isArray(p7.records) || !SHA256_PATTERN.test(p7.sha256)) {
      refusals.push({ code: 'P7_MANIFEST_MALFORMED', detail: 'the P7 manifest needs a records array and a SHA-256 digest' });
    } else {
      const masterByIsin = new Map<string, SecurityMasterEntity>();
      for (const entity of masterEntities) if (!masterByIsin.has(entity.isin)) masterByIsin.set(entity.isin, entity);
      const qualified = p7.records.filter((record) => record !== null && typeof record === 'object' && record.disposition === 'QUALIFIED');
      const distinct = new Set<string>();
      const inMaster = new Set<string>();
      const notInMaster = new Set<string>();
      let nseSeriesEq = 0;
      let nseSeriesOther = 0;
      let bseAgrees = 0;
      let bseDiffers = 0;
      const companyDiffers = new Set<string>();
      let malformed = false;
      for (const record of qualified) {
        const isin = record.isin;
        const exchange = record.exchange;
        const series = record.series;
        if (typeof isin !== 'string' || (exchange !== 'NSE' && exchange !== 'BSE') || typeof series !== 'string') {
          malformed = true;
          continue;
        }
        distinct.add(isin);
        const entity = masterByIsin.get(isin);
        if (entity === undefined) {
          notInMaster.add(isin);
          continue;
        }
        inMaster.add(isin);
        if (typeof record.companyId === 'string' && record.companyId !== entity.companyId) companyDiffers.add(isin);
        if (exchange === 'NSE') {
          const seen = p7NseSeriesByIsin.get(isin) ?? new Set<string>();
          seen.add(series);
          p7NseSeriesByIsin.set(isin, seen);
          if (series === 'EQ') nseSeriesEq += 1;
          else nseSeriesOther += 1;
        } else if (String(record.dhanSecurityId) === entity.bseScripCode) {
          bseAgrees += 1;
        } else {
          bseDiffers += 1;
        }
      }
      if (malformed) {
        refusals.push({ code: 'P7_MANIFEST_MALFORMED', detail: 'a qualified P7 record lacks an ISIN, an exchange or a series' });
      }
      p7Corroboration = {
        qualifiedRecords: qualified.length,
        distinctIsins: distinct.size,
        isinsInMaster: inMaster.size,
        isinsNotInMaster: notInMaster.size,
        nseSeriesEq,
        nseSeriesOther,
        bseScripCodeAgrees: bseAgrees,
        bseScripCodeDiffers: bseDiffers,
        companyIdDiffers: companyDiffers.size,
      };
      p7Input = {
        supplied: true,
        role: 'CORROBORATION_ONLY',
        sha256: p7.sha256,
        generatedAtUtc: p7.generatedAtUtc,
        qualifiedRecords: qualified.length,
      };
    }
  }

  /* ---- supplement ---- */
  let supplement: ParsedSupplement | null = null;
  let supplementInput: IrrIdentityExportReport['inputs']['issuerKeySupplement'] = { supplied: false };
  if (input.issuerKeySupplement !== undefined && input.issuerKeySupplement !== null) {
    supplement = parseSupplement(input.issuerKeySupplement, refusals);
    if (supplement !== null) {
      supplementInput = {
        supplied: true,
        sha256: input.issuerKeySupplement.sha256,
        sourceLabel: supplement.sourceLabel,
        entries: supplement.entries,
      };
    }
  }

  /* ---- sector-mapping supplement (Mapping 2 only) ---- */
  let sectorSupplement: ParsedSectorSupplement | null = null;
  let sectorSupplementInput: NonNullable<IrrIdentityExportReport['inputs']['sectorMappingSupplement']> = { supplied: false };
  if (isMapping2 && hasSectorSupplement) {
    sectorSupplement = parseSectorMappingSupplement(input.sectorMappingSupplement!, refusals);
    if (sectorSupplement !== null) {
      sectorSupplementInput = {
        supplied: true,
        sha256: input.sectorMappingSupplement!.sha256,
        sourceLabel: sectorSupplement.sourceLabel,
        entries: sectorSupplement.entries,
      };
    }
  }

  /* ---- listing-variant supplement (Mapping 2 only; omitted from report when not supplied) ---- */
  let listingVariantSupplement: ParsedListingVariantSupplement | null = null;
  let listingVariantSupplementInput: IrrIdentityExportReport['inputs']['listingVariantSupplement'];
  if (isMapping2 && hasListingVariantSupplement) {
    listingVariantSupplement = parseListingVariantSupplement(input.listingVariantSupplement!, refusals);
    if (listingVariantSupplement !== null) {
      listingVariantSupplementInput = {
        supplied: true,
        sha256: input.listingVariantSupplement!.sha256,
        sourceLabel: listingVariantSupplement.sourceLabel,
        entries: listingVariantSupplement.entries,
      };
    }
  }

  /* ---- BSE listing-date acceptance evidence (Mapping 2 only; omitted from report when not supplied) ---- */
  let bseListingDateEvidence: ReadonlyArray<ParsedBseListingDateEvidenceRecord> | null = null;
  let bseListingDateEvidenceInput: IrrIdentityExportReport['inputs']['bseListingDateEvidence'];
  if (isMapping2 && hasBseListingDateEvidence) {
    bseListingDateEvidence = parseBseListingDateEvidence(input.bseListingDateEvidence!, refusals);
    if (bseListingDateEvidence !== null) {
      bseListingDateEvidenceInput = {
        supplied: true,
        count: bseListingDateEvidence.length,
        records: bseListingDateEvidence,
      };
    }
  }

  /* ---- classification (always over the entire P04 master before any scope projection) ---- */
  const candidates = classifyMaster(masterEntities, p7NseSeriesByIsin);
  const exportable = candidates.filter((candidate) => candidate.reasons.size === 0);
  const withheld: WithheldRecord[] = candidates
    .filter((candidate) => candidate.reasons.size > 0)
    .map((candidate) => ({
      isin: candidate.isin,
      nseSymbol: typeof candidate.entity.nseSymbol === 'string' ? candidate.entity.nseSymbol : null,
      reasons: [...candidate.reasons].sort(byCodeUnit),
    }))
    .sort((a, b) => byCodeUnit(a.isin, b.isin) || byCodeUnit(a.nseSymbol ?? '', b.nseSymbol ?? ''));
  const withheldByReason: Record<string, number> = {};
  for (const record of withheld) {
    for (const reason of record.reasons) withheldByReason[reason] = (withheldByReason[reason] ?? 0) + 1;
  }
  const sortedWithheldByReason = Object.fromEntries(
    Object.entries(withheldByReason).sort(([a], [b]) => byCodeUnit(a, b)),
  );

  /* ---- delivery scope projection (Mapping 2 only) ---- */
  const exportableIsins = new Set(exportable.map((candidate) => candidate.isin));
  let selected = exportable;
  let scopeListSha256: string | null = null;
  let scopeCount = 0;
  let deliveryScopeInput: NonNullable<IrrIdentityExportReport['inputs']['deliveryScope']> = { mode: 'FULL_UNIVERSE' };
  if (isMapping2) {
    if (deliveryScope === 'FULL_UNIVERSE') {
      if (hasScopeIsins) {
        refusals.push({
          code: 'DELIVERY_SCOPE_INVALID',
          detail: 'scopeIsins may only be supplied when deliveryScope is PORTFOLIO_SUBSET',
        });
      }
    } else if (deliveryScope === 'PORTFOLIO_SUBSET') {
      if (!Array.isArray(input.scopeIsins) || input.scopeIsins.length === 0) {
        refusals.push({
          code: 'DELIVERY_SCOPE_INVALID',
          detail: 'deliveryScope PORTFOLIO_SUBSET requires a non-empty scopeIsins array',
        });
      } else {
        const invalidScope = input.scopeIsins.filter((isin) => !isValidIsin(isin));
        const seenScope = new Set<string>();
        let duplicateScope = 0;
        for (const isin of input.scopeIsins) {
          if (typeof isin === 'string' && seenScope.has(isin)) duplicateScope += 1;
          else if (typeof isin === 'string') seenScope.add(isin);
        }
        if (invalidScope.length > 0) {
          refusals.push({
            code: 'DELIVERY_SCOPE_INVALID',
            detail: `${invalidScope.length} scopeIsins value${invalidScope.length === 1 ? ' is' : 's are'} not a valid ISIN`,
          });
        }
        if (duplicateScope > 0) {
          refusals.push({
            code: 'DELIVERY_SCOPE_INVALID',
            detail: `scopeIsins contains ${duplicateScope} duplicate ISIN entr${duplicateScope === 1 ? 'y' : 'ies'}`,
          });
        }
        const sortedScope = [...seenScope].filter((isin) => isValidIsin(isin)).sort(byCodeUnit);
        const notExportable = sortedScope.filter((isin) => !exportableIsins.has(isin));
        if (notExportable.length > 0) {
          refusals.push({
            code: 'DELIVERY_SCOPE_INVALID',
            detail: `${notExportable.length} scopeIsins entr${notExportable.length === 1 ? 'y is' : 'ies are'} not exportable master records`,
          });
        }
        if (invalidScope.length === 0 && duplicateScope === 0 && notExportable.length === 0) {
          const scopeSet = new Set(sortedScope);
          selected = exportable.filter((candidate) => scopeSet.has(candidate.isin));
          scopeCount = sortedScope.length;
          scopeListSha256 = sha256Hex(`${sortedScope.join('\n')}\n`);
          deliveryScopeInput = { mode: 'PORTFOLIO_SUBSET', count: scopeCount, listSha256: scopeListSha256 };
        }
      }
    }
  }
  const selectedIsins = new Set(selected.map((candidate) => candidate.isin));

  if (supplement !== null) {
    const stray = [...supplement.cinByIsin.keys()].filter((isin) => !selectedIsins.has(isin));
    if (stray.length > 0) {
      refusals.push({
        code: 'SUPPLEMENT_ISIN_NOT_EXPORTED',
        detail: `${stray.length} supplement entr${stray.length === 1 ? 'y names' : 'ies name'} an ISIN that is not an exported master record`,
      });
    }
  }

  if (sectorSupplement !== null) {
    const straySector = [...sectorSupplement.byIsin.keys()].filter((isin) => !selectedIsins.has(isin));
    if (straySector.length > 0) {
      refusals.push({
        code: 'SECTOR_SUPPLEMENT_ISIN_NOT_EXPORTED',
        detail: `${straySector.length} sector-mapping entr${straySector.length === 1 ? 'y names' : 'ies name'} an ISIN that is not an exported master record`,
      });
    }
  }

  if (listingVariantSupplement !== null) {
    const selectedByIsin = new Map(selected.map((candidate) => [candidate.isin, candidate]));
    const strayVariants: string[] = [];
    for (const [isin, variantEntry] of listingVariantSupplement.byIsin.entries()) {
      const candidate = selectedByIsin.get(isin);
      if (candidate === undefined) {
        strayVariants.push(isin);
        continue;
      }
      const expectedListingId = `IN:NSE:${candidate.nseSymbol!}:EQ:EQUITY`;
      if (variantEntry.listingId !== expectedListingId) {
        refusals.push({
          code: 'LISTING_VARIANT_SUPPLEMENT_LISTING_MISMATCH',
          detail: `listing-variant entry for ${isin} declares listingId ${variantEntry.listingId}, expected ${expectedListingId}`,
        });
      }
    }
    if (strayVariants.length > 0) {
      refusals.push({
        code: 'LISTING_VARIANT_SUPPLEMENT_ISIN_NOT_EXPORTED',
        detail: `${strayVariants.length} listing-variant entr${strayVariants.length === 1 ? 'y names' : 'ies name'} an ISIN that is not an exported master record`,
      });
    }
  }

  if (bseListingDateEvidence !== null) {
    const selectedByIsin = new Map(selected.map((candidate) => [candidate.isin, candidate]));
    const strayBseEvidence: string[] = [];
    for (const evRec of bseListingDateEvidence) {
      const candidate = selectedByIsin.get(evRec.isin);
      if (candidate === undefined) {
        strayBseEvidence.push(evRec.isin);
        continue;
      }
      const bseListings = (candidate.entity.listings ?? []).filter((l) => l.exchange === 'BSE');
      if (bseListings.length !== 1 || bseListings[0]!.scripCode !== evRec.bseScripCode) {
        refusals.push({
          code: 'BSE_LISTING_DATE_EVIDENCE_MASTER_MISMATCH',
          detail: `bseListingDateEvidence for ${evRec.isin} expects BSE scripCode ${evRec.bseScripCode}, which does not uniquely match the master record`,
        });
      }
      if (supplement !== null) {
        const suppCin = supplement.cinByIsin.get(evRec.isin);
        if (suppCin !== undefined && suppCin !== evRec.cin) {
          refusals.push({
            code: 'BSE_LISTING_DATE_EVIDENCE_MASTER_MISMATCH',
            detail: `bseListingDateEvidence CIN ${evRec.cin} for ${evRec.isin} disagrees with issuerKeySupplement CIN ${suppCin}`,
          });
        }
      }
    }
    if (strayBseEvidence.length > 0) {
      refusals.push({
        code: 'BSE_LISTING_DATE_EVIDENCE_ISIN_NOT_EXPORTED',
        detail: `${strayBseEvidence.length} BSE listing-date evidence record${strayBseEvidence.length === 1 ? ' names' : 's name'} an ISIN that is not an exported master record`,
      });
    }
  }

  /* ---- required ISIN coverage ---- */
  let requiredCoverage: IrrIdentityExportReport['coverage']['requiredIsins'] = null;
  let requiredInput: IrrIdentityExportReport['inputs']['requiredIsins'] = { supplied: false };
  let uncoveredRequiredIsins: string[] = [];
  if (input.requiredIsins !== undefined && input.requiredIsins !== null) {
    const invalid = input.requiredIsins.filter((isin) => !isValidIsin(isin));
    if (invalid.length > 0) {
      refusals.push({
        code: 'REQUIRED_ISIN_INVALID',
        detail: `${invalid.length} required ISIN value${invalid.length === 1 ? ' is' : 's are'} not a valid ISIN`,
      });
    }
    const required = [...new Set(input.requiredIsins.filter((isin) => isValidIsin(isin)))].sort(byCodeUnit);
    uncoveredRequiredIsins = required.filter((isin) => !selectedIsins.has(isin));
    requiredCoverage = {
      requested: required.length,
      covered: required.length - uncoveredRequiredIsins.length,
      uncovered: uncoveredRequiredIsins.length,
    };
    requiredInput = { supplied: true, count: required.length, listSha256: sha256Hex(`${required.join('\n')}\n`) };
  }

  /* ---- fail-closed completeness ---- */
  if (withheld.length !== acceptedWithheld) {
    incomplete.push({
      code: 'WITHHELD_NOT_ACKNOWLEDGED',
      detail: `${withheld.length} master record${withheld.length === 1 ? ' is' : 's are'} withheld; ${acceptedWithheld} ${acceptedWithheld === 1 ? 'was' : 'were'} acknowledged`,
    });
  }
  if (requiredCoverage !== null && requiredCoverage.uncovered !== acceptedUncovered) {
    incomplete.push({
      code: 'REQUIRED_ISINS_NOT_COVERED',
      detail: `${requiredCoverage.uncovered} required ISIN${requiredCoverage.uncovered === 1 ? ' is' : 's are'} not covered; ${acceptedUncovered} ${acceptedUncovered === 1 ? 'was' : 'were'} acknowledged`,
    });
  }

  /* ---- build the files ---- */
  let artifacts: IrrIdentityArtifacts | null = null;
  let outputs: IrrIdentityExportReport['outputs'] = null;
  let keyedByCin = 0;
  let ownerApprovedMappings = 0;
  let rel1AcceptedPreserved = 0;
  let explicitlyUnclassified = 0;
  let undecidedNull = 0;
  let sectorCoverage: SectorCoveragePartitionV1 | null = null;
  let listingsWithSeriesVariants = 0;
  const sectorValueCounts: Record<string, number> = {};
  if (refusals.length === 0 && incomplete.length === 0) {
    const rosterLabel = isMapping2
      ? rosterLabelFor(masterRevision, supplement === null ? null : input.issuerKeySupplement!.sha256, {
          mappingVersion,
          sectorSupplementSha256: sectorSupplement === null ? null : input.sectorMappingSupplement!.sha256,
          listingVariantSupplementSha256:
            listingVariantSupplement === null ? null : input.listingVariantSupplement!.sha256,
          deliveryScope,
          scopeCount,
          scopeListSha256,
        })
      : rosterLabelFor(masterRevision, supplement === null ? null : input.issuerKeySupplement!.sha256);
    const sourceRef = listingSourceRefFor(masterRevision);
    const issuers: IrrRosterIssuer[] = [];
    const securities: IrrRosterSecurity[] = [];
    const entries: IrrListingEntry[] = [];
    for (const candidate of selected) {
      const isin = candidate.isin;
      const cin = supplement?.cinByIsin.get(isin) ?? null;
      const issuerId = cin === null ? `IN:EQISIN:${isin}` : `IN:CIN:${cin}`;
      if (cin !== null) keyedByCin += 1;
      const securityId = `IN:ISIN:${isin}`;

      let sector: IrrExportedSector = 'UNCLASSIFIED';
      if (isMapping2) {
        const mapped = sectorSupplement?.byIsin.get(isin);
        if (mapped === undefined || mapped.basis === 'UNDECIDED_NULL') {
          sector = null;
          undecidedNull += 1;
        } else if (mapped.basis === 'OWNER_APPROVED_MAPPING') {
          sector = mapped.sector;
          ownerApprovedMappings += 1;
        } else if (mapped.basis === 'REL1_ACCEPTED_PRESERVED') {
          sector = mapped.sector;
          rel1AcceptedPreserved += 1;
        } else {
          sector = 'UNCLASSIFIED';
          explicitlyUnclassified += 1;
        }
        const bucket = sector === null ? 'null' : sector;
        sectorValueCounts[bucket] = (sectorValueCounts[bucket] ?? 0) + 1;
      }

      issuers.push({
        issuerId,
        legalName: (candidate.entity.companyName as string).trim(),
        cin,
        equityIsin: isin,
        issuerKeyBasis: cin === null ? 'EQUITY_ISIN' : 'CIN',
        sector,
        subSegment: null,
        status: 'ELIGIBLE',
        statusReason: null,
        foreignIssuer: false,
      });
      securities.push({ securityId, issuerId, isin, instrumentType: 'EQUITY', status: 'ASSESSABLE', statusReason: null });
      const variant = listingVariantSupplement?.byIsin.get(isin);
      if (variant !== undefined) listingsWithSeriesVariants += 1;
      entries.push({
        listingId: `IN:NSE:${candidate.nseSymbol!}:EQ:EQUITY`,
        securityId,
        issuerId,
        exchange: 'NSE',
        symbol: candidate.nseSymbol!,
        series: 'EQ',
        instrumentType: 'EQUITY',
        effectiveFrom: candidate.listingDate!,
        effectiveTo: null,
        sourceRef: variant === undefined ? sourceRef : listingVariantSourceRefFor(masterRevision, variant),
        ...(variant === undefined ? {} : { seriesVariants: [...variant.seriesVariants] }),
      });
    }
    issuers.sort((a, b) => byCodeUnit(a.issuerId, b.issuerId));
    securities.sort((a, b) => byCodeUnit(a.securityId, b.securityId));
    entries.sort((a, b) => byCodeUnit(a.listingId, b.listingId));

    /*
     * DEP-9 (Option B): the measurability partition is computed from the same counters the loop
     * just produced, and a census that does not partition the exported population refuses the
     * run instead of publishing a denominator that does not add up.
     */
    if (isMapping2) {
      const partition = partitionSectorCoverage({
        totalIssuers: selected.length,
        ownerApprovedMappings,
        rel1AcceptedPreserved,
        explicitlyUnclassified,
        undecidedNull,
      });
      if (partition.ok) {
        sectorCoverage = partition.partition;
      } else {
        refusals.push({
          code: 'OUTPUT_INVARIANT_VIOLATION',
          detail: `sector coverage partition is not a partition: ${partition.detail}`,
        });
      }
    }

    const files: Record<IrrIdentityFileName, string> = {
      [IRR_IDENTITY_FILE_NAMES.roster]: serialise({ schemaVersion: IRR_IDENTITY_SCHEMA, rosterLabel, issuers, securities }),
      [IRR_IDENTITY_FILE_NAMES.listingMap]: serialise({ schemaVersion: IRR_IDENTITY_SCHEMA, entries }),
      [IRR_IDENTITY_FILE_NAMES.corporateActions]: serialise({ schemaVersion: IRR_IDENTITY_SCHEMA, actions: [] }),
    };
    const problems = checkIrrIdentityFiles(files);
    if (problems.length > 0) {
      refusals.push({
        code: 'OUTPUT_INVARIANT_VIOLATION',
        detail: `${problems.length} problem${problems.length === 1 ? '' : 's'}; first: ${problems[0]!}`,
      });
    } else if (!isMapping2 || sectorCoverage !== null) {
      artifacts = { files };
      outputs = {
        rosterLabel,
        files: {
          [IRR_IDENTITY_FILE_NAMES.roster]: digestOfText(files[IRR_IDENTITY_FILE_NAMES.roster]),
          [IRR_IDENTITY_FILE_NAMES.listingMap]: digestOfText(files[IRR_IDENTITY_FILE_NAMES.listingMap]),
          [IRR_IDENTITY_FILE_NAMES.corporateActions]: digestOfText(files[IRR_IDENTITY_FILE_NAMES.corporateActions]),
        },
      };
    }
  }

  const produced = artifacts !== null;
  const exportedCount = produced ? selected.length : 0;
  const cinValues = masterEntities.map((entity) => entity.cin).filter((cin): cin is string => typeof cin === 'string' && cin.length > 0);
  const nseInMaster = masterEntities.filter((entity) => (entity.listings ?? []).some((listing) => listing.exchange === 'NSE')).length;
  const bseInMaster = masterEntities.filter((entity) => (entity.listings ?? []).some((listing) => listing.exchange === 'BSE')).length;
  const bseInScope = selected.filter((candidate) => (candidate.entity.listings ?? []).some((listing) => listing.exchange === 'BSE')).length;
  const sortedSectorValueCounts = Object.fromEntries(
    Object.entries(sectorValueCounts).sort(([a], [b]) => byCodeUnit(a, b)),
  );
  const report: IrrIdentityExportReport = {
    schemaVersion: IRR_IDENTITY_EXPORT_REPORT_SCHEMA,
    mappingVersion,
    result: refusals.length > 0 ? 'REFUSED' : incomplete.length > 0 ? 'INCOMPLETE' : 'PASS',
    identityFilesProduced: produced,
    refusals,
    incomplete,
    inputs: {
      p04SecurityMaster: {
        batchId: masterRevision.batchId,
        authorizationRef: masterRevision.authorizationRef,
        operatingMode: masterRevision.operatingMode,
        declaredRecordCount: masterRevision.recordCount,
        observedRecordCount: masterEntities.length,
        declaredChecksumSha256: masterRevision.fileChecksumSha256,
        observedChecksumSha256: observedChecksum,
        checksumVerified,
      },
      p7QualificationManifest: p7Input,
      issuerKeySupplement: supplementInput,
      ...(isMapping2
        ? {
            sectorMappingSupplement: sectorSupplementInput,
            ...(listingVariantSupplementInput === undefined ? {} : { listingVariantSupplement: listingVariantSupplementInput }),
            ...(bseListingDateEvidenceInput === undefined ? {} : { bseListingDateEvidence: bseListingDateEvidenceInput }),
            deliveryScope: deliveryScopeInput,
          }
        : {}),
      corporateActions: { supplied: false, reason: 'NO_APPROVED_SOURCE' },
      requiredIsins: requiredInput,
    },
    acknowledgements: { acceptedWithheld, acceptedUncovered },
    coverage: {
      master: {
        records: masterEntities.length,
        exported: exportedCount,
        withheld: withheld.length,
        withheldByReason: sortedWithheldByReason,
      },
      ...(isMapping2
        ? {
            deliveryScope: {
              mode: deliveryScope,
              exportableInMaster: exportable.length,
              exported: exportedCount,
              excludedByScope: produced ? exportable.length - selected.length : 0,
            },
          }
        : {}),
      issuers: {
        exported: exportedCount,
        keyedByCin: produced ? keyedByCin : 0,
        keyedByEquityIsin: produced ? selected.length - keyedByCin : 0,
      },
      ...(isMapping2
        ? {
            sectors: {
              ownerApprovedMappings: produced ? ownerApprovedMappings : 0,
              rel1AcceptedPreserved: produced ? rel1AcceptedPreserved : 0,
              explicitlyUnclassified: produced ? explicitlyUnclassified : 0,
              undecidedNull: produced ? undecidedNull : 0,
              bySectorValue: produced ? sortedSectorValueCounts : {},
              totalIssuers: produced && sectorCoverage !== null ? sectorCoverage.totalIssuers : 0,
              measurableIssuerCount: produced && sectorCoverage !== null ? sectorCoverage.measurableIssuerCount : 0,
              unmeasurableIssuerCount: produced && sectorCoverage !== null ? sectorCoverage.unmeasurableIssuerCount : 0,
            },
          }
        : {}),
      securities: { exported: exportedCount },
      listings: {
        nse: isMapping2
          ? {
              inMaster: nseInMaster,
              inScope: selected.length,
              exported: exportedCount,
              ...(listingVariantSupplementInput === undefined
                ? {}
                : { withSeriesVariants: produced ? listingsWithSeriesVariants : 0 }),
            }
          : { inMaster: nseInMaster, exported: exportedCount },
        bse: isMapping2
          ? {
              inMaster: bseInMaster,
              inScope: bseInScope,
              nseOnlyInScope: selected.length - bseInScope,
              exported: 0,
              ...(bseListingDateEvidenceInput === undefined
                ? {}
                : { withAcceptedListingDate: produced ? bseListingDateEvidenceInput.count : 0 }),
            }
          : { inMaster: bseInMaster, exported: 0 },
      },
      corporateActions: { exported: 0 },
      masterFieldsNotExported: {
        cinPresent: cinValues.length,
        cinStructurallyValid: cinValues.filter((cin) => isStructurallyValidCin(cin)).length,
        cinDistinct: new Set(cinValues).size,
        sectorPresent: masterEntities.filter((entity) => asTrimmedString(entity.sector) !== null).length,
      },
      requiredIsins: requiredCoverage,
    },
    p7Corroboration,
    withheld,
    limitations: isMapping2 ? EXPORT_LIMITATIONS_MAPPING_2 : EXPORT_LIMITATIONS,
    outputs,
  };

  return { report, artifacts, uncoveredRequiredIsins };
}

/** The report as file text. Deterministic: it carries no clock value. */
export function serialiseExportReport(report: IrrIdentityExportReport): string {
  return serialise(report);
}
