/**
 * Institutional Investment Platform System (IIPS)
 * W12 Governed CIN & NSE L1-L4 Industry Classification Overlay Engine
 *
 * Controlling ODR: `docs/integration/W12-ODR-GROUP1-2026-12-06.md` (v1.0, 2026-12-06)
 *
 * Design guarantees:
 *  - ADDITIVE & NON-MUTATING: never mutates the immutable 2026-11-08 D05 deposit,
 *    `d05_authenticated_universe_data.ts`, SHA-1-pinned `d05_listing_corrections.ts`,
 *    historical `pa_decisions.json`, or `REL-1-INFOSYS-2026-11-06`.
 *  - DETERMINISTIC: pure function of inputs with no wall-clock, environment, or I/O access.
 *  - FAIL-CLOSED: rejects malformed records, Basic_Ind_Code placed outside L4, duplicate ISINs,
 *    duplicate CINs across the entire 2,390-entity master, or unknown target ISINs.
 *  - BROWSER-SAFE: ZERO `node:*` imports so `./portfolio-ui` and browser bundles stay clean.
 *  - CONCEPT SEPARATION: NSE L1-L4 hierarchy (`classification`) is stored strictly separate
 *    from IRR consumer-sector mappings (`irrSectorMapping`).
 */

import {
  SECURITY_MASTER_W12_OVERLAY_SCHEMA_VERSION,
  validateW12OverlayRecord,
  type W12GovernedOverlayRecordV1,
} from '../contracts/d05_security_master.js';
import {
  D05_W12_BASE_DEPOSIT_SHA256,
  D05_W12_CODEBOOK_PDF_SHA256,
  D05_W12_CONTROLLING_ODR_ID,
  D05_W12_CONTROLLING_ODR_SHA256,
  D05_W12_DERIVED_MCA_CSV_SHA256,
  D05_W12_OVERLAY_JSON_SHA256,
  D05_W12_OVERLAY_RECORDS,
  D05_W12_OVERLAY_VERSION,
  D05_W12_PA_BASE_SHA256,
  D05_W12_PA_SUPPLEMENT_SHA256,
  REL1_INFOSYS_IMMUTABLE_DIGESTS,
} from './d05_w12_overlay_data.js';
import type { SecurityMasterEntity } from './security_master.js';

export {
  D05_W12_BASE_DEPOSIT_SHA256,
  D05_W12_CODEBOOK_PDF_SHA256,
  D05_W12_CONTROLLING_ODR_ID,
  D05_W12_CONTROLLING_ODR_SHA256,
  D05_W12_DERIVED_MCA_CSV_SHA256,
  D05_W12_OVERLAY_JSON_SHA256,
  D05_W12_OVERLAY_RECORDS,
  D05_W12_OVERLAY_VERSION,
  D05_W12_PA_BASE_SHA256,
  D05_W12_PA_SUPPLEMENT_SHA256,
  REL1_INFOSYS_IMMUTABLE_DIGESTS,
};

export interface GovernedOverlayRevision {
  readonly schemaVersion: typeof SECURITY_MASTER_W12_OVERLAY_SCHEMA_VERSION;
  readonly overlayVersion: string;
  readonly overlayJsonSha256: string;
  readonly controllingOdrId: string;
  readonly controllingOdrSha256: string;
  readonly baseDepositSha256: string;
  readonly basePaDecisionsSha256: string;
  readonly paSupplementSha256: string;
  readonly taxonomyCodebookSha256: string;
  readonly recordCount: number;
  readonly appliedAtEffectiveDate: string;
}

export const D05_W12_OVERLAY_REVISION: GovernedOverlayRevision = Object.freeze({
  schemaVersion: SECURITY_MASTER_W12_OVERLAY_SCHEMA_VERSION,
  overlayVersion: D05_W12_OVERLAY_VERSION,
  overlayJsonSha256: D05_W12_OVERLAY_JSON_SHA256,
  controllingOdrId: D05_W12_CONTROLLING_ODR_ID,
  controllingOdrSha256: D05_W12_CONTROLLING_ODR_SHA256,
  baseDepositSha256: D05_W12_BASE_DEPOSIT_SHA256,
  basePaDecisionsSha256: D05_W12_PA_BASE_SHA256,
  paSupplementSha256: D05_W12_PA_SUPPLEMENT_SHA256,
  taxonomyCodebookSha256: D05_W12_CODEBOOK_PDF_SHA256,
  recordCount: D05_W12_OVERLAY_RECORDS.length,
  appliedAtEffectiveDate: '2026-12-06',
});

export interface W12OverlaySummary {
  readonly overlayVersion: string;
  readonly totalRecords: number;
  readonly verifiedCinCount: number;
  readonly verifiedLPrefixCount: number;
  readonly verifiedPreListingUPrefixCount: number;
  readonly statutoryNoMcaCinCount: number;
  readonly d05CinConflictsDetected: number;
  readonly derivedCsvDeviationsCount: number;
  readonly localCustodiedPdfSha256Count: number;
  readonly classificationFlatTextRemediatedCount: number;
  readonly irrOwnerApprovedMappingsCount: number;
  readonly irrOwnerApprovedUnclassifiedCount: number;
  readonly irrNotDecidedInGroup1OdrCount: number;
  readonly specialIssuerTreatmentsCount: number;
}

const OVERLAY_BY_ISIN = new Map<string, W12GovernedOverlayRecordV1>(
  D05_W12_OVERLAY_RECORDS.map((record) => [record.isin, record])
);

const OVERLAY_BY_SYMBOL = new Map<string, W12GovernedOverlayRecordV1>(
  D05_W12_OVERLAY_RECORDS.map((record) => [record.nseSymbol, record])
);

export function getW12OverlayRecordByIsin(isin: string): W12GovernedOverlayRecordV1 | undefined {
  return OVERLAY_BY_ISIN.get(isin);
}

export function getW12OverlayRecordBySymbol(symbol: string): W12GovernedOverlayRecordV1 | undefined {
  return OVERLAY_BY_SYMBOL.get(symbol);
}

export interface W12OverlayInvariantReport {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

/**
 * Validates an overlay record set against an immutable base universe fail-closed:
 *  - Every overlay record passes `validateW12OverlayRecord` (including strict L4-only `Basic_Ind_Code`).
 *  - No duplicate ISINs or duplicate CINs inside the overlay.
 *  - Every overlay ISIN matches an entity in `baseEntities` with identical `companyId` and `nseSymbol`.
 *  - No verified overlay CIN collides with any non-overlay entity's `cin` in `baseEntities`.
 */
export function verifyD05W12OverlayInvariants(
  baseEntities: readonly SecurityMasterEntity[],
  overlayRecords: readonly W12GovernedOverlayRecordV1[] = D05_W12_OVERLAY_RECORDS
): W12OverlayInvariantReport {
  const errors: string[] = [];
  const baseByIsin = new Map<string, SecurityMasterEntity>();
  for (const entity of baseEntities) {
    baseByIsin.set(entity.isin, entity);
  }

  const seenIsins = new Set<string>();
  const seenCins = new Map<string, string>();

  for (const record of overlayRecords) {
    if (seenIsins.has(record.isin)) {
      errors.push(`Duplicate overlay ISIN: ${record.isin}`);
      continue;
    }
    seenIsins.add(record.isin);

    const check = validateW12OverlayRecord(record);
    if (!check.isValid) {
      for (const issue of check.errors) {
        errors.push(`${record.nseSymbol} (${record.isin}) [${issue.code}] ${issue.field}: ${issue.message}`);
      }
    }

    const base = baseByIsin.get(record.isin);
    if (!base) {
      errors.push(`Overlay ISIN ${record.isin} (${record.nseSymbol}) not found in base D05 universe`);
    } else {
      if (base.companyId !== record.companyId) {
        errors.push(`companyId mismatch for ${record.isin}: base=${base.companyId}, overlay=${record.companyId}`);
      }
      if (base.nseSymbol !== record.nseSymbol) {
        errors.push(`nseSymbol mismatch for ${record.isin}: base=${String(base.nseSymbol)}, overlay=${record.nseSymbol}`);
      }
    }

    const cin = record.cinGovernance.verifiedCin;
    if (cin !== null) {
      const priorIsin = seenCins.get(cin);
      if (priorIsin) {
        errors.push(`Duplicate verified CIN ${cin} assigned to both ${priorIsin} and ${record.isin}`);
      } else {
        seenCins.set(cin, record.isin);
      }
    }
  }

  for (const entity of baseEntities) {
    if (seenIsins.has(entity.isin)) continue;
    if (entity.cin && seenCins.has(entity.cin)) {
      errors.push(
        `Verified overlay CIN ${entity.cin} (${seenCins.get(entity.cin)}) collides with non-overlay base entity ${entity.companyId} (${entity.isin})`
      );
    }
  }

  return Object.freeze({
    valid: errors.length === 0,
    errors: Object.freeze(errors),
  });
}

/**
 * Pure, non-mutating overlay application.
 *
 * Returns a new array of `SecurityMasterEntity` objects in the exact input order:
 *  - Non-overlay entities (`2,325` of `2,390`) are returned unchanged (by reference).
 *  - Overlay entities (`65` of `2,390`) are cloned with:
 *      - `cin` set to `verifiedCin` (or omitted/`undefined` for statutory bank `BANKBARODA`)
 *      - legacy flat `sector` set to NSE **L2 (`Sector`)** name
 *      - legacy flat `industry` set to NSE **L4 (`Basic Industry`)** name
 *      - full additive `classification` (`IPD_L1_L4_CLASSIFICATION_V1`), separate
 *        `irrSectorMapping` (`IRR_SECTOR_NAMES_V1`), `cinGovernance`, optional
 *        `specialIssuerTreatment`, and `w12OverlayVersion`
 *
 * Throws fail-closed if any overlay invariant fails.
 */
export function applyD05W12Overlay(
  baseEntities: readonly SecurityMasterEntity[],
  overlayRecords: readonly W12GovernedOverlayRecordV1[] = D05_W12_OVERLAY_RECORDS
): SecurityMasterEntity[] {
  const report = verifyD05W12OverlayInvariants(baseEntities, overlayRecords);
  if (!report.valid) {
    throw new Error(`W12 governed overlay invariant failure (${report.errors.length}): ${report.errors.slice(0, 5).join('; ')}`);
  }

  const byIsin = new Map<string, W12GovernedOverlayRecordV1>(
    overlayRecords.map((r) => [r.isin, r])
  );

  return baseEntities.map((entity) => {
    const rec = byIsin.get(entity.isin);
    if (!rec) return entity;

    const updated: SecurityMasterEntity = {
      ...entity,
      sector: rec.classification.l2.name,
      industry: rec.classification.l4.name,
      classification: rec.classification,
      irrSectorMapping: rec.irrSectorMapping,
      cinGovernance: rec.cinGovernance,
      w12OverlayVersion: D05_W12_OVERLAY_VERSION,
      ...(rec.specialIssuerTreatment ? { specialIssuerTreatment: rec.specialIssuerTreatment } : {}),
    };

    if (rec.cinGovernance.verifiedCin === null) {
      delete updated.cin;
    } else {
      updated.cin = rec.cinGovernance.verifiedCin;
    }

    return updated;
  });
}

export function getW12OverlaySummary(
  overlayRecords: readonly W12GovernedOverlayRecordV1[] = D05_W12_OVERLAY_RECORDS
): W12OverlaySummary {
  let verifiedL = 0;
  let verifiedU = 0;
  let noCin = 0;
  let d05Conflicts = 0;
  let derivedDeviations = 0;
  let localPdfCount = 0;
  let flatRemediated = 0;
  let irrApproved = 0;
  let irrUnclassified = 0;
  let irrUndecided = 0;
  let specialCount = 0;

  for (const r of overlayRecords) {
    const cin = r.cinGovernance.verifiedCin;
    if (cin === null) noCin += 1;
    else if (cin.startsWith('L')) verifiedL += 1;
    else if (cin.startsWith('U')) verifiedU += 1;

    if (r.cinGovernance.d05ConflictDetected) d05Conflicts += 1;
    if (!r.cinGovernance.derivedCsvCorroboration.matchesVerifiedPrimary) derivedDeviations += 1;
    if (r.cinGovernance.primaryFilingPdfSha256 !== null) localPdfCount += 1;
    if (r.classification.remediationRequired) flatRemediated += 1;

    if (r.irrSectorMapping.status === 'OWNER_APPROVED_MAPPING') irrApproved += 1;
    else if (r.irrSectorMapping.status === 'OWNER_APPROVED_UNCLASSIFIED') irrUnclassified += 1;
    else irrUndecided += 1;

    if (r.specialIssuerTreatment) specialCount += 1;
  }

  return Object.freeze({
    overlayVersion: D05_W12_OVERLAY_VERSION,
    totalRecords: overlayRecords.length,
    verifiedCinCount: verifiedL + verifiedU,
    verifiedLPrefixCount: verifiedL,
    verifiedPreListingUPrefixCount: verifiedU,
    statutoryNoMcaCinCount: noCin,
    d05CinConflictsDetected: d05Conflicts,
    derivedCsvDeviationsCount: derivedDeviations,
    localCustodiedPdfSha256Count: localPdfCount,
    classificationFlatTextRemediatedCount: flatRemediated,
    irrOwnerApprovedMappingsCount: irrApproved,
    irrOwnerApprovedUnclassifiedCount: irrUnclassified,
    irrNotDecidedInGroup1OdrCount: irrUndecided,
    specialIssuerTreatmentsCount: specialCount,
  });
}
