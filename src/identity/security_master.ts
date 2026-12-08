/**
 * Institutional Investment Platform System (IIPS)
 * Security Master Store & Entity Authority (P04)
 *
 * Governed under: AD-01..AD-18 / AD-CHARTER-2026-01 / AD-W1-AUTH-2026-01
 */

import { IdentityMappingStore, IdentityQuery } from './mapping_store.js';
import type {
  CinGovernanceRecordV1,
  ExchangeListingDateGovernanceV1,
  IndustryClassificationHierarchyV1,
  IrrConsumerSectorMappingV1,
  SpecialIssuerTreatmentV1,
} from '../contracts/d05_security_master.js';
import type { GovernedOverlayRevision } from './d05_w12_overlay.js';
import type { BseListingDateCorrectionRevision } from './d05_w12_listing_date_corrections.js';

export interface ExchangeListing {
  exchange: 'NSE' | 'BSE';
  symbol: string;
  scripCode?: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'DELISTED';
  lotSize: number;
  tickSize: number;
  /**
   * Optional governed per-listing effectiveFrom calendar date (`YYYY-MM-DD`).
   * Populated ONLY from exchange-specific governed evidence; never copied from another exchange.
   */
  effectiveFrom?: string;
  /** Optional listing-date governance provenance and preserved limitations. */
  listingDateGovernance?: ExchangeListingDateGovernanceV1;
}

export interface SecurityMasterEntity {
  companyId: string; // Authoritative engine-compatible ID
  isin: string;
  cin?: string;
  companyName: string;
  industry: string;
  sector: string;
  listings: ExchangeListing[];
  effectiveFrom: string;
  effectiveTo?: string;
  nseSymbol?: string;
  bseSymbol?: string;
  bseScripCode?: string;
  listingStatus?: string;
  lotSize?: number;
  tickSize?: number;
  faceValue?: number;
  currency?: string;
  /** Additive W12 4-tier NSE L1-L4 industry classification hierarchy (IPD_L1_L4_CLASSIFICATION_V1). */
  classification?: IndustryClassificationHierarchyV1;
  /** Additive W12 IRR consumer-sector mapping kept strictly separate from NSE L1-L4 hierarchy. */
  irrSectorMapping?: IrrConsumerSectorMappingV1;
  /** Additive W12 CIN verification provenance and conflict/custody record. */
  cinGovernance?: CinGovernanceRecordV1;
  /** Additive W12 special issuer/listing governance treatment (D5, D6a-c, REL-1, statutory, pre-listing). */
  specialIssuerTreatment?: SpecialIssuerTreatmentV1;
  /** Version identifier when a governed W12 runtime overlay was applied to this entity. */
  w12OverlayVersion?: string;
  [key: string]: unknown;
}

/**
 * Governed corpus revision a SecurityMaster was hydrated from (provenance only).
 *
 * Identifies WHICH governed deposition was resolved (manifest batch, checksum, record count,
 * authorization). It is deliberately silent on record origin (real-market vs. synthetic),
 * data quality and consumer eligibility: deposition authorization does not prove any of
 * those (PA decision 2026-10-19-01, C1/C3).
 */
export interface GovernedSourceRevision {
  batchId: string;
  fileChecksumSha256: string;
  recordCount: number;
  authorizationRef: string;
  operatingMode: string;
}

export class SecurityMaster {
  private entities: Map<string, SecurityMasterEntity> = new Map();
  public readonly mappingStore: IdentityMappingStore = new IdentityMappingStore();
  /** Governed corpus revision, when the master was hydrated from a governed deposition. */
  public readonly sourceRevision?: GovernedSourceRevision;
  /** Additive governed runtime overlay revision applied on top of `sourceRevision`, if any. */
  public readonly overlayRevision?: GovernedOverlayRevision;
  /** Additive governed per-listing date correction revision applied on top of `sourceRevision`, if any. */
  public readonly listingDateCorrectionRevision?: BseListingDateCorrectionRevision;

  constructor(options?: {
    sourceRevision?: GovernedSourceRevision;
    overlayRevision?: GovernedOverlayRevision;
    listingDateCorrectionRevision?: BseListingDateCorrectionRevision;
  }) {
    this.sourceRevision = options?.sourceRevision;
    this.overlayRevision = options?.overlayRevision;
    this.listingDateCorrectionRevision = options?.listingDateCorrectionRevision;
  }

  public registerEntity(entity: SecurityMasterEntity): void {
    this.entities.set(entity.companyId, entity);

    // Auto-index ISIN
    if (entity.isin) {
      this.mappingStore.addMapping({
        companyId: entity.companyId,
        identifierType: 'ISIN',
        identifierValue: entity.isin,
        effectiveFrom: entity.effectiveFrom,
        effectiveTo: entity.effectiveTo,
      });
    }

    // Auto-index CIN
    if (entity.cin) {
      this.mappingStore.addMapping({
        companyId: entity.companyId,
        identifierType: 'CIN',
        identifierValue: entity.cin,
        effectiveFrom: entity.effectiveFrom,
        effectiveTo: entity.effectiveTo,
      });
    }

    // Auto-index Listings (honoring governed per-listing effectiveFrom when supplied)
    for (const listing of entity.listings) {
      const listingEffectiveFrom = listing.effectiveFrom
        ? /^\d{4}-\d{2}-\d{2}$/.test(listing.effectiveFrom)
          ? `${listing.effectiveFrom}T00:00:00.000Z`
          : listing.effectiveFrom
        : entity.effectiveFrom;
      if (listing.exchange === 'NSE') {
        this.mappingStore.addMapping({
          companyId: entity.companyId,
          identifierType: 'NSE_SYMBOL',
          identifierValue: listing.symbol,
          effectiveFrom: listingEffectiveFrom,
          effectiveTo: entity.effectiveTo,
        });
        this.mappingStore.addMapping({
          companyId: entity.companyId,
          identifierType: 'COMPOSITE_TICKER',
          identifierValue: `NSE:${listing.symbol}`,
          effectiveFrom: listingEffectiveFrom,
          effectiveTo: entity.effectiveTo,
        });
      } else if (listing.exchange === 'BSE') {
        this.mappingStore.addMapping({
          companyId: entity.companyId,
          identifierType: 'BSE_SYMBOL',
          identifierValue: listing.symbol,
          effectiveFrom: listingEffectiveFrom,
          effectiveTo: entity.effectiveTo,
        });
        this.mappingStore.addMapping({
          companyId: entity.companyId,
          identifierType: 'COMPOSITE_TICKER',
          identifierValue: `BSE:${listing.symbol}`,
          effectiveFrom: listingEffectiveFrom,
          effectiveTo: entity.effectiveTo,
        });
        if (listing.scripCode) {
          this.mappingStore.addMapping({
            companyId: entity.companyId,
            identifierType: 'COMPOSITE_TICKER',
            identifierValue: `BSE:${listing.scripCode}`,
            effectiveFrom: listingEffectiveFrom,
            effectiveTo: entity.effectiveTo,
          });
        }
      }
    }
  }

  public getEntity(companyId: string): SecurityMasterEntity | undefined {
    return this.entities.get(companyId);
  }

  public listAllCompanyIds(): string[] {
    return Array.from(this.entities.keys());
  }

  public resolveCompanyId(query: IdentityQuery): string {
    return this.mappingStore.resolveCompanyId(query);
  }
}
