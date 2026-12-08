/**
 * W12 Governed CIN Overlay & NSE L1-L4 Classification Remediation Test Suite
 *
 * Verifies all binding invariants under `docs/integration/W12-ODR-GROUP1-2026-12-06.md` (v1.0):
 *  1. Immutability of frozen 2026-11-08 D05 deposit, pa_decisions.json, derived CSV,
 *     SHA-1-pinned d05_listing_corrections.ts, and finalised ODR.
 *  2. Deterministic non-mutating overlay application, byte-exact manifest digests, and
 *     JSON-to-TypeScript parity across all 65 active holdings.
 *  3. INFY (REL-1) preserved CIN L85110KA1981PLC013115, 6 immutable digests, and
 *     conflicting synthetic D05 CIN detection.
 *  4. Special issuer/listing treatments: GRAUWEIL (D6b), RATEGAIN (D6c), GEEKAYWIRE (D6a),
 *     ASKAUTOLTD (D5), BANKBARODA (statutory 1970 Act bank), JPL (pre-listing U-prefix).
 *  5. Five D2a-D2e holdings: verbatim NSE L1-L4 hierarchy + separate IRR mapping (MUFTI
 *     strictly 'Speciality Retail' only; SIYSIL keeps NSE L2 'Textiles').
 *  6. Four D3 Services holdings: verbatim NSE L1-L4 hierarchy + explicit 'UNCLASSIFIED'
 *     IRR sector while remaining eligible.
 *  7. 65/65 primary-source CIN verification metrics, 7 derived CSV deviations caught
 *     (6 wrong/stale CINs + GRAUWEIL exemption placeholder), zero CIN collisions across
 *     2,390 records, and honest local PDF custody gaps (primaryFilingPdfSha256 === null).
 *  8. Fail-closed validators rejecting Basic_Ind_Code in L1/L2/L3, hierarchy mismatches,
 *     "(or ...)" alternative labels, bad CINs, collisions, and unratified IRR sectors.
 *  9. Superseding PA supplement, W04 IPD_IRR_ISSUER_KEY_SUPPLEMENT_V1 round-trip through
 *     exportIrrIdentitySources(), ObjectResolverService C7 passthrough, and browser-safety.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  SECURITY_MASTER_CLASSIFICATION_SCHEMA_VERSION,
  validateIndustryClassificationHierarchyV1,
  validateW12OverlayRecord,
  type IndustryClassificationHierarchyV1,
  type W12GovernedOverlayRecordV1,
} from '../src/contracts/d05_security_master.js';
import { D05_AUTHENTICATED_UNIVERSE_ENTITIES } from '../src/identity/d05_authenticated_universe_data.js';
import {
  applyD05W12Overlay,
  D05_W12_BASE_DEPOSIT_SHA256,
  D05_W12_CONTROLLING_ODR_SHA256,
  D05_W12_OVERLAY_JSON_SHA256,
  D05_W12_OVERLAY_RECORDS,
  D05_W12_OVERLAY_REVISION,
  D05_W12_OVERLAY_VERSION,
  D05_W12_PA_BASE_SHA256,
  getW12OverlayRecordByIsin,
  getW12OverlayRecordBySymbol,
  getW12OverlaySummary,
  REL1_INFOSYS_IMMUTABLE_DIGESTS,
  verifyD05W12OverlayInvariants,
} from '../src/identity/d05_w12_overlay.js';
import {
  getGovernedAuthenticatedSecurityMaster,
  getGovernedAuthenticatedSecurityMasterRaw,
  resetGovernedAuthenticatedSecurityMasterCache,
} from '../src/identity/governed_fixture_master.js';
import {
  buildIrrIdentitySources,
  IRR_IDENTITY_EXPORT_MAPPING_2_VERSION,
  ISSUER_KEY_SUPPLEMENT_SCHEMA,
  SECTOR_MAPPING_SUPPLEMENT_SCHEMA,
  sha256Hex,
} from '../src/identity/irr_identity_source_export.js';
import { ObjectResolverService } from '../src/transports/object_resolver.js';

const ROOT = process.cwd();
const OVERLAY_DIR = resolve(ROOT, 'evidence/integration/w12-governed-overlay-2026-12-06');

function sha256File(relPath: string): string {
  return createHash('sha256').update(readFileSync(resolve(ROOT, relPath))).digest('hex');
}

function gitBlobSha1(relPath: string): string {
  const buf = readFileSync(resolve(ROOT, relPath));
  const header = Buffer.from(`blob ${buf.length}\0`, 'utf8');
  return createHash('sha1').update(header).update(buf).digest('hex');
}

describe('W12 Governed CIN Overlay & L1-L4 Classification Remediation', () => {
  it('W12-01: preserves all immutable baseline deposits, ODR, and SHA-1-pinned files untouched', () => {
    assert.equal(
      sha256File('evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json'),
      'b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4'
    );
    assert.equal(
      sha256File('evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.manifest.json'),
      '7c5b60221102ff4b0646d89e39c9156eca9bcc4db6d7ed5c3b2d341f5e9b0012'
    );
    assert.equal(
      sha256File('evidence/D05-Wave3/deposit-2026-11-08/pa_decisions.json'),
      'a3219f407b29826e4d88619bec243c619e74508747ce367fd23d0e842c04e064'
    );
    assert.equal(
      sha256File('evidence/D05-Wave3/derived/arena_mca_identity_bridged.derived.csv'),
      '9e081614a6f2b0ef131cc611d0cb6db0ee4e09de8aaa558c81f56270fdf8531a'
    );
    assert.equal(
      sha256File('docs/integration/W12-ODR-GROUP1-2026-12-06.md'),
      'aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f'
    );
    // SHA-1 pinned by evidence/integration/w04-p7-registry-regeneration-2026-11-15/*.mjs
    assert.equal(
      gitBlobSha1('src/identity/d05_listing_corrections.ts'),
      '1c6b42483240e59e21fe73f8bb4a5ec26fb75774'
    );

    // Raw immutable in-memory mirror must still carry original 2026-11-08 as-deposited fields
    const rawInfy = D05_AUTHENTICATED_UNIVERSE_ENTITIES.find((e) => e.isin === 'INE009A01021');
    const rawGrauweil = D05_AUTHENTICATED_UNIVERSE_ENTITIES.find((e) => e.isin === 'INE266D01021');
    const rawRategain = D05_AUTHENTICATED_UNIVERSE_ENTITIES.find((e) => e.isin === 'INE0CLI01024');
    const rawBob = D05_AUTHENTICATED_UNIVERSE_ENTITIES.find((e) => e.isin === 'INE028A01039');
    assert.equal(rawInfy?.cin, 'L86033MH2008PLC368891');
    assert.equal(rawGrauweil?.cin, 'EXEMPT-STRUCT-GRAUWEIL');
    assert.equal(rawRategain?.cin, undefined);
    assert.equal(rawBob?.cin, 'L98097MH2016PLC861113');
  });

  it('W12-02: manifest SHA-256 digests, JSON-to-TS parity, determinism, and non-mutation hold', () => {
    const manifest = JSON.parse(readFileSync(resolve(OVERLAY_DIR, 'manifest.json'), 'utf8')) as {
      artifacts: Record<string, { sha256: string; byteLength: number }>;
    };
    const artifactRelPaths: Record<string, string> = {
      'w12_governed_overlay_65.json': 'evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json',
      'w12_irr_issuer_key_supplement_v1.json': 'evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_issuer_key_supplement_v1.json',
      'w12_irr_issuer_key_supplement_odr3_v1.json': 'evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_issuer_key_supplement_odr3_v1.json',
      'w12_irr_sector_mapping_supplement_v1.json': 'evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_sector_mapping_supplement_v1.json',
      'pa_decisions_w12_supplement.json': 'evidence/integration/w12-governed-overlay-2026-12-06/pa_decisions_w12_supplement.json',
      'src/identity/d05_w12_overlay_data.ts': 'src/identity/d05_w12_overlay_data.ts',
    };
    for (const [key, rel] of Object.entries(artifactRelPaths)) {
      const buf = readFileSync(resolve(ROOT, rel));
      const actualSha = createHash('sha256').update(buf).digest('hex');
      assert.equal(actualSha, manifest.artifacts[key].sha256, `SHA-256 mismatch for ${key}`);
      assert.equal(buf.length, manifest.artifacts[key].byteLength, `byteLength mismatch for ${key}`);
    }

    const overlayJson = JSON.parse(
      readFileSync(resolve(OVERLAY_DIR, 'w12_governed_overlay_65.json'), 'utf8')
    ) as { records: W12GovernedOverlayRecordV1[] };
    assert.equal(D05_W12_OVERLAY_RECORDS.length, 65);
    assert.deepEqual(D05_W12_OVERLAY_RECORDS, overlayJson.records);
    assert.equal(D05_W12_OVERLAY_JSON_SHA256, manifest.artifacts['w12_governed_overlay_65.json'].sha256);
    assert.equal(D05_W12_CONTROLLING_ODR_SHA256, 'aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f');
    assert.equal(D05_W12_BASE_DEPOSIT_SHA256, 'b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4');
    assert.equal(D05_W12_PA_BASE_SHA256, 'a3219f407b29826e4d88619bec243c619e74508747ce367fd23d0e842c04e064');

    const run1 = applyD05W12Overlay(D05_AUTHENTICATED_UNIVERSE_ENTITIES);
    const run2 = applyD05W12Overlay(D05_AUTHENTICATED_UNIVERSE_ENTITIES);
    assert.equal(run1.length, 2390);
    assert.deepEqual(run1, run2, 'Overlay application must be deterministic');

    const overlayIsins = new Set(D05_W12_OVERLAY_RECORDS.map((r) => r.isin));
    let untouchedRefs = 0;
    for (let i = 0; i < D05_AUTHENTICATED_UNIVERSE_ENTITIES.length; i += 1) {
      const base = D05_AUTHENTICATED_UNIVERSE_ENTITIES[i];
      if (!overlayIsins.has(base.isin)) {
        assert.strictEqual(run1[i], base, `Non-overlay entity ${base.isin} must remain untouched by reference`);
        untouchedRefs += 1;
      } else {
        assert.notStrictEqual(run1[i], base, `Overlay entity ${base.isin} must be cloned, never mutated in place`);
      }
    }
    assert.equal(untouchedRefs, 2390 - 65);
  });

  it('W12-03: preserves INFY REL-1 accepted CIN L85110KA1981PLC013115, 6 immutable digests, and flags D05 conflict', () => {
    resetGovernedAuthenticatedSecurityMasterCache();
    const sm = getGovernedAuthenticatedSecurityMaster();
    assert.deepEqual(sm.overlayRevision, D05_W12_OVERLAY_REVISION);
    assert.equal(sm.overlayRevision?.overlayVersion, D05_W12_OVERLAY_VERSION);
    assert.equal(sm.overlayRevision?.recordCount, 65);

    const infy = sm.getEntity('EQ_INFY_IN');
    assert.ok(infy);
    assert.equal(infy.cin, 'L85110KA1981PLC013115');
    assert.equal(infy.cinGovernance?.status, 'VERIFIED_REL1_ACCEPTED_AND_PRIMARY_FILING');
    assert.equal(infy.cinGovernance?.priorD05Cin, 'L86033MH2008PLC368891');
    assert.equal(infy.cinGovernance?.d05ConflictDetected, true);
    assert.equal(infy.cinGovernance?.d05ConflictReason, 'CONFLICTING_SYNTHETIC_D05_CIN_VS_REL1');
    assert.equal(infy.specialIssuerTreatment?.code, 'REL1_INFY_ACCEPTED_CIN_PRESERVED');

    // Resolves by verified REL-1 CIN, and does NOT resolve by erroneous synthetic D05 CIN
    assert.equal(
      sm.resolveCompanyId({ identifierType: 'CIN', identifierValue: 'L85110KA1981PLC013115' }),
      'EQ_INFY_IN'
    );
    assert.throws(() =>
      sm.resolveCompanyId({ identifierType: 'CIN', identifierValue: 'L86033MH2008PLC368891' })
    );

    // Raw un-overlaid projection still returns immutable 2026-11-08 record
    const rawSm = getGovernedAuthenticatedSecurityMasterRaw();
    assert.equal(rawSm.overlayRevision, undefined);
    assert.equal(rawSm.getEntity('EQ_INFY_IN')?.cin, 'L86033MH2008PLC368891');

    // All 6 immutable REL-1-INFOSYS-2026-11-06 digests preserved verbatim
    assert.equal(Object.keys(REL1_INFOSYS_IMMUTABLE_DIGESTS).length, 6);
    assert.equal(
      REL1_INFOSYS_IMMUTABLE_DIGESTS['identity/eligible-roster.json'],
      'f38334a45fcee8bc81bd9902afae9deda659ec9373778d4e113c20151b876065'
    );
    assert.equal(
      REL1_INFOSYS_IMMUTABLE_DIGESTS['dataset/issuers.json'],
      'a5c964c83a3c74b482165000fa0f5d4d5aaa6ee186beba4f27d0d581fa82fa34'
    );
  });

  it('W12-04: enforces special issuer & listing treatments (D5, D6a, D6b, D6c, BANKBARODA, JPL)', () => {
    const sm = getGovernedAuthenticatedSecurityMaster();

    // D6b: GRAUWEIL — CIN supersedes EXEMPT-STRUCT-GRAUWEIL; NSE status 'Permitted to trade' distinct from CIN
    const grauweil = sm.getEntity('EQ_GRAUWEIL_IN');
    assert.ok(grauweil);
    assert.equal(grauweil.cin, 'L74999MH1957PLC010975');
    assert.equal(grauweil.cinGovernance?.priorD05Cin, 'EXEMPT-STRUCT-GRAUWEIL');
    assert.equal(grauweil.classification?.nseListingStatusOnQuote, 'Permitted to trade');
    assert.equal(grauweil.classification?.nseListingDateOnQuote, '20-Apr-2026');
    assert.equal(grauweil.specialIssuerTreatment?.code, 'D6B_GRAUWEIL_EXEMPT_SUPERSEDED_PERMITTED_NSE');
    assert.equal(grauweil.specialIssuerTreatment?.bseScripCode, '505710');
    assert.equal(grauweil.specialIssuerTreatment?.supersedesPaFlag, 'mcaExemptionIsins');
    assert.equal(
      sm.resolveCompanyId({ identifierType: 'CIN', identifierValue: 'L74999MH1957PLC010975' }),
      'EQ_GRAUWEIL_IN'
    );
    assert.throws(() =>
      sm.resolveCompanyId({ identifierType: 'CIN', identifierValue: 'EXEMPT-STRUCT-GRAUWEIL' })
    );

    // D6c: RATEGAIN — omitted D05 CIN populated, Power taxonomy remediated to IT
    const rategain = sm.getEntity('EQ_RATEGAIN_IN');
    assert.ok(rategain);
    assert.equal(rategain.cin, 'L72900DL2012PLC244966');
    assert.equal(rategain.cinGovernance?.priorD05Cin, null);
    assert.equal(rategain.cinGovernance?.d05ConflictReason, 'OMITTED_D05_CIN');
    assert.equal(rategain.sector, 'Information Technology');
    assert.equal(rategain.industry, 'Computers - Software & Consulting');
    assert.equal(rategain.classification?.priorD05Sector, 'Power');
    assert.equal(rategain.classification?.l4.code, 'IN080101001');
    assert.equal(rategain.specialIssuerTreatment?.supersedesPaFlag, 'mcaUnlinkedRescindedIsins');

    // D6a: GEEKAYWIRE — NSE-only (UNLISTED-BSE), NOT an eligibility failure
    const geekay = sm.getEntity('EQ_GEEKAYWIRE_IN');
    assert.ok(geekay);
    assert.equal(geekay.cin, 'L63000TG1989PLC010271');
    assert.equal(geekay.specialIssuerTreatment?.code, 'D6A_GEEKAYWIRE_NSE_ONLY_BSE_EXCLUSION');
    assert.equal(geekay.specialIssuerTreatment?.bseScripCode, 'UNLISTED-BSE');
    assert.equal(geekay.specialIssuerTreatment?.bseExclusionRetained, true);
    assert.equal(geekay.specialIssuerTreatment?.isEligibilityFailure, false);
    assert.equal(geekay.irrSectorMapping?.eligibleInRoster, true);

    // D5: ASKAUTOLTD — authoritative NSE EQ, raw broker ':B' preserved as discrepancy
    const ask = sm.getEntity('EQ_ASKAUTOLTD_IN');
    assert.ok(ask);
    assert.equal(ask.cin, 'L34300DL1988PLC030342');
    assert.equal(ask.specialIssuerTreatment?.code, 'D5_ASKAUTOLTD_SERIES_DISCREPANCY');
    assert.equal(ask.specialIssuerTreatment?.authoritativeExchange, 'NSE');
    assert.equal(ask.specialIssuerTreatment?.authoritativeSeries, 'EQ');
    assert.equal(ask.specialIssuerTreatment?.authoritativeListingId, 'IN:NSE:ASKAUTOLTD:EQ:EQUITY');
    assert.equal(ask.specialIssuerTreatment?.preserveRawBrokerSeries, 'B');
    assert.equal(ask.specialIssuerTreatment?.rawBrokerSecurityId, 'ISIN:INE491J01022:B');

    // Statutory nationalised bank: BANKBARODA — NO MCA CIN, synthetic D05 CIN cleared
    const bob = sm.getEntity('EQ_BANKBARODA_IN');
    assert.ok(bob);
    assert.equal(bob.cin, undefined);
    assert.equal(bob.cinGovernance?.status, 'EXEMPT_STATUTORY_BODY_NO_MCA_CIN');
    assert.equal(bob.cinGovernance?.verifiedCin, null);
    assert.equal(bob.cinGovernance?.issuerKeyScheme, 'IN:EQISIN');
    assert.equal(bob.cinGovernance?.priorD05Cin, 'L98097MH2016PLC861113');
    assert.throws(() =>
      sm.resolveCompanyId({ identifierType: 'CIN', identifierValue: 'L98097MH2016PLC861113' })
    );

    // Pre-listing U-prefix: JPL — recorded verbatim, L-prefix NOT inferred
    const jpl = sm.getEntity('EQ_JPL_IN');
    assert.ok(jpl);
    assert.equal(jpl.cin, 'U72900GJ2019PLC110816');
    assert.equal(jpl.cinGovernance?.status, 'VERIFIED_PRIMARY_FILING_PRE_LISTING_U_PREFIX');
    assert.equal(jpl.cinGovernance?.preListingUPrefixPendingMcaUpdate, true);
  });

  it('W12-05: validates all five D2a-D2e holdings verbatim NSE L1-L4 hierarchy and separate IRR sector mapping', () => {
    const expectedD2 = [
      {
        sym: 'SIYSIL',
        isin: 'INE076B01028',
        decision: 'D2a',
        l1: ['IN02', 'Consumer Discretionary'],
        l2: ['IN0203', 'Textiles'],
        l3: ['IN020301', 'Textiles & Apparels'],
        l4: ['IN020301002', 'Other Textile Products'],
        irr: 'Consumer',
      },
      {
        sym: 'MATRIMONY',
        isin: 'INE866R01028',
        decision: 'D2b',
        l1: ['IN02', 'Consumer Discretionary'],
        l2: ['IN0206', 'Consumer Services'],
        l3: ['IN020603', 'Retailing'],
        l4: ['IN020603005', 'Internet & Catalogue Retail'],
        irr: 'Consumer',
      },
      {
        sym: 'MUFTI',
        isin: 'INE220Q01020',
        decision: 'D2c',
        l1: ['IN02', 'Consumer Discretionary'],
        l2: ['IN0206', 'Consumer Services'],
        l3: ['IN020603', 'Retailing'],
        l4: ['IN020603001', 'Speciality Retail'],
        irr: 'Consumer',
      },
      {
        sym: 'VMM',
        isin: 'INE01EA01019',
        decision: 'D2d',
        l1: ['IN02', 'Consumer Discretionary'],
        l2: ['IN0206', 'Consumer Services'],
        l3: ['IN020603', 'Retailing'],
        l4: ['IN020603003', 'Diversified Retail'],
        irr: 'Consumer',
      },
      {
        sym: 'LANDMARK',
        isin: 'INE559R01029',
        decision: 'D2e',
        l1: ['IN02', 'Consumer Discretionary'],
        l2: ['IN0201', 'Automobile and Auto Components'],
        l3: ['IN020101', 'Automobiles'],
        l4: ['IN020101004', 'Auto Dealer'],
        irr: 'Auto',
      },
    ] as const;

    const sm = getGovernedAuthenticatedSecurityMaster();
    for (const exp of expectedD2) {
      const rec = getW12OverlayRecordBySymbol(exp.sym);
      assert.ok(rec, `Missing overlay record for ${exp.sym}`);
      assert.equal(rec.isin, exp.isin);
      assert.equal(rec.classification.ownerDecisionRef, exp.decision);
      assert.deepEqual([rec.classification.l1.code, rec.classification.l1.name], [...exp.l1]);
      assert.deepEqual([rec.classification.l2.code, rec.classification.l2.name], [...exp.l2]);
      assert.deepEqual([rec.classification.l3.code, rec.classification.l3.name], [...exp.l3]);
      assert.deepEqual([rec.classification.l4.code, rec.classification.l4.name], [...exp.l4]);
      assert.equal(rec.irrSectorMapping.status, 'OWNER_APPROVED_MAPPING');
      assert.equal(rec.irrSectorMapping.sector, exp.irr);

      // Runtime entity keeps NSE L2 in `sector` (NOT collapsed to IRR mapping)
      const ent = sm.getEntity(rec.companyId);
      assert.equal(ent?.sector, exp.l2[1]);
      assert.equal(ent?.industry, exp.l4[1]);
      assert.notEqual(ent?.sector, exp.irr, `${exp.sym}: NSE L2 must stay distinct from IRR consumer sector`);
    }

    // MUFTI must carry strictly 'Speciality Retail' — no 'Garments & Apparels' alternative
    const mufti = getW12OverlayRecordBySymbol('MUFTI');
    assert.equal(mufti?.classification.l4.name, 'Speciality Retail');
    assert.ok(!mufti?.classification.l4.name.includes('Garments'));
  });

  it('W12-06: keeps all four D3 Services holdings eligible and explicitly UNCLASSIFIED in IRR mapping', () => {
    const expectedD3 = [
      ['ECOSMOBLTY', 'INE06HJ01020', 'IN090102004', 'Road Transport'],
      ['GATEWAY', 'INE079J01017', 'IN090102002', 'Logistics Solution Provider'],
      ['GPPL', 'INE517F01014', 'IN090103002', 'Port & Port services'],
      ['IGIL', 'INE0Q9301021', 'IN090104004', 'Diversified Commercial Services'],
    ] as const;

    for (const [sym, isin, l4Code, l4Name] of expectedD3) {
      const rec = getW12OverlayRecordByIsin(isin);
      assert.ok(rec);
      assert.equal(rec.nseSymbol, sym);
      assert.equal(rec.classification.l1.name, 'Services');
      assert.equal(rec.classification.l2.name, 'Services');
      assert.equal(rec.classification.l4.code, l4Code);
      assert.equal(rec.classification.l4.name, l4Name);
      assert.equal(rec.classification.ownerDecisionRef, 'D3');
      assert.equal(rec.irrSectorMapping.status, 'OWNER_APPROVED_UNCLASSIFIED');
      assert.equal(rec.irrSectorMapping.sector, 'UNCLASSIFIED');
      assert.equal(rec.irrSectorMapping.eligibleInRoster, true);
    }
  });

  it('W12-07: reports exact 65-holding counts, 7 derived CSV deviations, zero collisions, and honest PDF custody state', () => {
    const inv = verifyD05W12OverlayInvariants(D05_AUTHENTICATED_UNIVERSE_ENTITIES);
    assert.equal(inv.valid, true, inv.errors.join('\n'));

    const summary = getW12OverlaySummary();
    assert.equal(summary.totalRecords, 65);
    assert.equal(summary.verifiedCinCount, 64);
    assert.equal(summary.verifiedLPrefixCount, 63);
    assert.equal(summary.verifiedPreListingUPrefixCount, 1);
    assert.equal(summary.statutoryNoMcaCinCount, 1);
    assert.equal(summary.d05CinConflictsDetected, 65);
    assert.equal(summary.derivedCsvDeviationsCount, 7);
    assert.equal(summary.localCustodiedPdfSha256Count, 0);
    assert.equal(summary.classificationFlatTextRemediatedCount, 61);
    assert.equal(summary.irrOwnerApprovedMappingsCount, 5);
    assert.equal(summary.irrOwnerApprovedUnclassifiedCount, 4);
    assert.equal(summary.irrNotDecidedInGroup1OdrCount, 56);
    assert.equal(summary.specialIssuerTreatmentsCount, 7);

    // Verify all 6 wrong/stale derived CSV CINs + GRAUWEIL placeholder are explicitly flagged
    const mismatchSyms = D05_W12_OVERLAY_RECORDS
      .filter((r) => !r.cinGovernance.derivedCsvCorroboration.matchesVerifiedPrimary)
      .map((r) => r.nseSymbol)
      .sort();
    assert.deepEqual(mismatchSyms, [
      'ARIHANTCAP',
      'ELECON',
      'GATEWAY',
      'GRAUWEIL',
      'JAMNAAUTO',
      'VISHNU',
      'VMM',
    ]);

    // Every single non-D2/non-D3 holding leaves irrSectorMapping.sector === null (zero invented mappings)
    const undecided = D05_W12_OVERLAY_RECORDS.filter(
      (r) => r.irrSectorMapping.status === 'NOT_DECIDED_IN_GROUP1_ODR'
    );
    assert.equal(undecided.length, 56);
    for (const r of undecided) {
      assert.equal(r.irrSectorMapping.sector, null, `${r.nseSymbol} must not carry an unratified IRR sector`);
    }

    // Honest local PDF custody: none falsely claims a fabricated PDF SHA-256
    for (const r of D05_W12_OVERLAY_RECORDS) {
      assert.equal(r.cinGovernance.primaryFilingPdfSha256, null);
    }

    // Comma-punctuation difference preserved on liveQuoteDisplayL4 for PRECWIRE, OSWALPUMPS, SHAKTIPUMP
    assert.equal(getW12OverlayRecordBySymbol('PRECWIRE')?.classification.l4.name, 'Aluminium, Copper & Zinc Products');
    assert.equal(getW12OverlayRecordBySymbol('PRECWIRE')?.classification.liveQuoteDisplayL4, 'Aluminium Copper & Zinc Products');
    assert.equal(getW12OverlayRecordBySymbol('OSWALPUMPS')?.classification.l4.name, 'Compressors, Pumps & Diesel Engines');
    assert.equal(getW12OverlayRecordBySymbol('OSWALPUMPS')?.classification.liveQuoteDisplayL4, 'Compressors Pumps & Diesel Engines');
    assert.equal(getW12OverlayRecordBySymbol('SHAKTIPUMP')?.classification.liveQuoteDisplayL4, 'Compressors Pumps & Diesel Engines');
  });

  it('W12-08: validators fail closed on Basic_Ind_Code in L1/L2/L3, ambiguous labels, bad CINs, collisions, and unratified IRR sectors', () => {
    const validSiysil = getW12OverlayRecordBySymbol('SIYSIL')!;
    assert.equal(validateW12OverlayRecord(validSiysil).isValid, true);

    // Reject Basic_Ind_Code written into L2 (the exact D4 anti-pattern)
    const badL2Code: IndustryClassificationHierarchyV1 = {
      ...validSiysil.classification,
      schemaVersion: SECURITY_MASTER_CLASSIFICATION_SCHEMA_VERSION,
      l2: { code: 'IN020301002', name: 'Textiles' },
    };
    const resL2 = validateIndustryClassificationHierarchyV1(badL2Code);
    assert.equal(resL2.isValid, false);
    assert.ok(resL2.anomalyCodes.includes('BASIC_IND_CODE_IN_NON_L4_TIER'));

    // Reject Basic_Ind_Code written into L1 or L3
    const resL1 = validateIndustryClassificationHierarchyV1({
      ...validSiysil.classification,
      l1: { code: 'IN020301002', name: 'Consumer Discretionary' },
    });
    assert.ok(resL1.anomalyCodes.includes('BASIC_IND_CODE_IN_NON_L4_TIER'));

    const resL3 = validateIndustryClassificationHierarchyV1({
      ...validSiysil.classification,
      l3: { code: 'IN020301002', name: 'Textiles & Apparels' },
    });
    assert.ok(resL3.anomalyCodes.includes('BASIC_IND_CODE_IN_NON_L4_TIER'));

    // Reject parenthetical alternative label (e.g. MUFTI draft ambiguity)
    const resAlt = validateIndustryClassificationHierarchyV1({
      ...validSiysil.classification,
      l4: { code: 'IN020603001', name: 'Speciality Retail (or Garments & Apparels)' },
    });
    assert.equal(resAlt.isValid, false);
    assert.ok(resAlt.anomalyCodes.includes('CLASSIFICATION_AMBIGUITY'));

    // Reject hierarchy prefix mismatch
    const resPrefix = validateIndustryClassificationHierarchyV1({
      ...validSiysil.classification,
      l4: { code: 'IN080101001', name: 'Computers - Software & Consulting' },
    });
    assert.equal(resPrefix.isValid, false);
    assert.ok(resPrefix.anomalyCodes.includes('HIERARCHY_PREFIX_MISMATCH'));

    // Reject malformed CIN
    const resBadCin = validateW12OverlayRecord({
      ...validSiysil,
      cinGovernance: { ...validSiysil.cinGovernance, verifiedCin: 'EXEMPT-STRUCT-FAKE' },
    });
    assert.equal(resBadCin.isValid, false);
    assert.ok(resBadCin.anomalyCodes.includes('INVALID_CIN_FORMAT'));

    // Reject unratified non-null IRR sector on NOT_DECIDED_IN_GROUP1_ODR
    const validAgi = getW12OverlayRecordBySymbol('AGI')!;
    const resUnratified = validateW12OverlayRecord({
      ...validAgi,
      irrSectorMapping: { ...validAgi.irrSectorMapping, sector: 'Industrials' },
    });
    assert.equal(resUnratified.isValid, false);
    assert.ok(resUnratified.anomalyCodes.includes('UNRATIFIED_IRR_SECTOR'));

    // Reject statutory bank carrying a CIN
    const validBob = getW12OverlayRecordBySymbol('BANKBARODA')!;
    const resStatCin = validateW12OverlayRecord({
      ...validBob,
      cinGovernance: { ...validBob.cinGovernance, verifiedCin: 'L98097MH2016PLC861113' },
    });
    assert.equal(resStatCin.isValid, false);
    assert.ok(resStatCin.anomalyCodes.includes('CONFLICTING_STATUTORY_CIN'));

    // Reject duplicate CIN collision in applyD05W12Overlay
    const colliding = [
      validSiysil,
      {
        ...validAgi,
        cinGovernance: { ...validAgi.cinGovernance, verifiedCin: validSiysil.cinGovernance.verifiedCin },
      },
    ];
    assert.throws(() => applyD05W12Overlay(D05_AUTHENTICATED_UNIVERSE_ENTITIES, colliding), /Duplicate verified CIN/);
  });

  it('W12-09: PA supplement, W04 issuer-key supplements round-trip, ObjectResolver C7 passthrough, and browser safety', () => {
    // Superseding PA supplement references immutable base and retires GRAUWEIL + RATEGAIN while retaining GEEKAYWIRE
    const paSupp = JSON.parse(
      readFileSync(resolve(OVERLAY_DIR, 'pa_decisions_w12_supplement.json'), 'utf8')
    ) as {
      basePaDecisions: { sha256: string; mutated: boolean };
      retainedBseExclusionIsins: Array<{ isin: string }>;
      retiredMcaExemptionIsins: Array<{ isin: string; replacementCin: string }>;
      retiredMcaUnlinkedRescindedIsins: Array<{ isin: string; replacementCin: string }>;
      statutoryNoMcaCinIsins: Array<{ isin: string }>;
    };
    assert.equal(paSupp.basePaDecisions.sha256, 'a3219f407b29826e4d88619bec243c619e74508747ce367fd23d0e842c04e064');
    assert.equal(paSupp.basePaDecisions.mutated, false);
    assert.deepEqual(paSupp.retainedBseExclusionIsins.map((x) => x.isin), ['INE669X01032']);
    assert.equal(paSupp.retiredMcaExemptionIsins[0].isin, 'INE266D01021');
    assert.equal(paSupp.retiredMcaExemptionIsins[0].replacementCin, 'L74999MH1957PLC010975');
    assert.equal(paSupp.retiredMcaUnlinkedRescindedIsins[0].isin, 'INE0CLI01024');
    assert.equal(paSupp.retiredMcaUnlinkedRescindedIsins[0].replacementCin, 'L72900DL2012PLC244966');
    assert.deepEqual(paSupp.statutoryNoMcaCinIsins.map((x) => x.isin), ['INE028A01039']);

    // W04 buildIrrIdentitySources() round-trip with BOTH 64-CIN and 3-ODR supplements
    // against the immutable checksum-verified 2026-11-08 D05 deposit
    const supp64Raw = readFileSync(resolve(OVERLAY_DIR, 'w12_irr_issuer_key_supplement_v1.json'));
    const supp3Raw = readFileSync(resolve(OVERLAY_DIR, 'w12_irr_issuer_key_supplement_odr3_v1.json'));
    const suppSectorRaw = readFileSync(resolve(OVERLAY_DIR, 'w12_irr_sector_mapping_supplement_v1.json'));
    const supp64 = JSON.parse(supp64Raw.toString('utf8'));
    const supp3 = JSON.parse(supp3Raw.toString('utf8'));
    const suppSector = JSON.parse(suppSectorRaw.toString('utf8'));
    assert.equal(supp64.schemaVersion, ISSUER_KEY_SUPPLEMENT_SCHEMA);
    assert.equal(supp64.entries.length, 64);
    assert.equal(supp3.entries.length, 3);
    assert.equal(suppSector.schemaVersion, SECTOR_MAPPING_SUPPLEMENT_SCHEMA);
    assert.equal(suppSector.entries.length, 65);
    // Hash-field disambiguation: none of the W12 supplement files embed an ambiguous top-level `sha256`
    // field holding an upstream source hash; upstream digests use explicit named keys while file-byte
    // SHA-256 is recorded externally in manifest.json and computed by callers over raw file bytes.
    for (const [label, doc] of [
      ['w12_irr_issuer_key_supplement_v1.json', supp64],
      ['w12_irr_issuer_key_supplement_odr3_v1.json', supp3],
      ['w12_irr_sector_mapping_supplement_v1.json', suppSector],
    ] as const) {
      assert.equal(Object.prototype.hasOwnProperty.call(doc, 'sha256'), false, `${label} must not embed ambiguous top-level sha256`);
      assert.equal(doc.sourceOverlaySha256, D05_W12_OVERLAY_JSON_SHA256, `${label} sourceOverlaySha256`);
      assert.equal(doc.controllingOdrSha256, D05_W12_CONTROLLING_ODR_SHA256, `${label} controllingOdrSha256`);
    }
    assert.equal(suppSector.rel1EligibleRosterSha256, REL1_INFOSYS_IMMUTABLE_DIGESTS['identity/eligible-roster.json']);
    assert.deepEqual(suppSector.summary, {
      total: 65,
      ownerApprovedMappings: 5,
      rel1AcceptedPreserved: 1,
      explicitlyUnclassified: 4,
      undecidedNull: 55,
      odrGroup1Breakdown: {
        ownerApprovedMappings: 5,
        explicitlyUnclassified: 4,
        notDecidedInGroup1Odr: 56,
        infyRel1PreservedWithinNotDecided: 1,
        remainingNullWithinNotDecided: 55,
      },
    });
    // Strict separation: sector supplement contains zero NSE L1-L4 classification keys
    for (const entry of suppSector.entries) {
      assert.equal('classification' in entry, false);
      assert.equal('l1' in entry, false);
      assert.equal('l2' in entry, false);
      assert.equal('l3' in entry, false);
      assert.equal('l4' in entry, false);
    }

    const sm = getGovernedAuthenticatedSecurityMaster();
    const res64 = buildIrrIdentitySources({
      masterEntities: D05_AUTHENTICATED_UNIVERSE_ENTITIES,
      masterRevision: sm.sourceRevision!,
      issuerKeySupplement: {
        sha256: sha256Hex(supp64Raw),
        schemaVersion: supp64.schemaVersion,
        sourceLabel: supp64.sourceLabel,
        entries: supp64.entries,
      },
      requiredIsins: D05_W12_OVERLAY_RECORDS.map((r) => r.isin),
      acceptedWithheld: 2, // Baseline JISLDVREQS + JISLJALEQS (ISSUER_SHARED_ACROSS_ISINS)
    });
    assert.equal(res64.report.result, 'PASS', JSON.stringify(res64.report.refusals));
    assert.ok(res64.artifacts);
    const roster64 = JSON.parse(res64.artifacts.files['eligible-roster.json']) as {
      issuers: Array<{ issuerId: string; equityIsin: string }>;
    };
    const byIsin = new Map(roster64.issuers.map((i) => [i.equityIsin, i.issuerId]));
    assert.equal(byIsin.get('INE009A01021'), 'IN:CIN:L85110KA1981PLC013115');
    assert.equal(byIsin.get('INE266D01021'), 'IN:CIN:L74999MH1957PLC010975');
    assert.equal(byIsin.get('INE0CLI01024'), 'IN:CIN:L72900DL2012PLC244966');
    assert.equal(byIsin.get('INE0BJO01010'), 'IN:CIN:U72900GJ2019PLC110816');
    // Statutory bank BANKBARODA stays IN:EQISIN
    assert.equal(byIsin.get('INE028A01039'), 'IN:EQISIN:INE028A01039');
    assert.equal(res64.uncoveredRequiredIsins.length, 0);

    const res3 = buildIrrIdentitySources({
      masterEntities: D05_AUTHENTICATED_UNIVERSE_ENTITIES,
      masterRevision: sm.sourceRevision!,
      issuerKeySupplement: {
        sha256: sha256Hex(supp3Raw),
        schemaVersion: supp3.schemaVersion,
        sourceLabel: supp3.sourceLabel,
        entries: supp3.entries,
      },
      acceptedWithheld: 2,
    });
    assert.equal(res3.report.result, 'PASS', JSON.stringify(res3.report.refusals));

    // W04 Mapping-2 65-holding PORTFOLIO_SUBSET round-trip with both governed W12 supplements
    const resM2 = buildIrrIdentitySources({
      masterEntities: D05_AUTHENTICATED_UNIVERSE_ENTITIES,
      masterRevision: sm.sourceRevision!,
      mappingVersion: IRR_IDENTITY_EXPORT_MAPPING_2_VERSION,
      deliveryScope: 'PORTFOLIO_SUBSET',
      scopeIsins: D05_W12_OVERLAY_RECORDS.map((r) => r.isin),
      issuerKeySupplement: {
        sha256: sha256Hex(supp64Raw),
        schemaVersion: supp64.schemaVersion,
        sourceLabel: supp64.sourceLabel,
        entries: supp64.entries,
      },
      sectorMappingSupplement: {
        sha256: sha256Hex(suppSectorRaw),
        schemaVersion: suppSector.schemaVersion,
        vocabulary: suppSector.vocabulary,
        sourceLabel: suppSector.sourceLabel,
        entries: suppSector.entries,
      },
      acceptedWithheld: 2,
    });
    assert.equal(resM2.report.result, 'PASS', JSON.stringify(resM2.report.refusals));
    assert.equal(resM2.report.coverage.issuers.exported, 65);
    assert.equal(resM2.report.coverage.issuers.keyedByCin, 64);
    assert.equal(resM2.report.coverage.issuers.keyedByEquityIsin, 1);
    assert.deepEqual(resM2.report.coverage.sectors, {
      ownerApprovedMappings: 5,
      rel1AcceptedPreserved: 1,
      explicitlyUnclassified: 4,
      undecidedNull: 55,
      bySectorValue: { Auto: 1, Consumer: 4, Technology: 1, UNCLASSIFIED: 4, null: 55 },
      totalIssuers: 65,
      measurableIssuerCount: 6,
      unmeasurableIssuerCount: 59,
    });

    // ObjectResolverService Contract C7 passthrough preserves origin/eligibility semantics
    const resolver = new ObjectResolverService(sm);
    const resolvedSiysil = resolver.resolveObject({ identifierType: 'NSE_SYMBOL', identifierValue: 'SIYSIL' });
    assert.equal(resolvedSiysil.cin, 'L17116MH1978PLC020451');
    assert.equal(resolvedSiysil.sector, 'Textiles');
    assert.equal(resolvedSiysil.industry, 'Other Textile Products');
    assert.equal(resolvedSiysil.classification?.l4.code, 'IN020301002');
    assert.equal(resolvedSiysil.irrSectorMapping?.sector, 'Consumer');
    assert.equal(resolvedSiysil.w12OverlayVersion, D05_W12_OVERLAY_VERSION);
    assert.equal(resolvedSiysil.integrity.recordOrigin.classification, 'UNKNOWN');
    assert.equal(resolvedSiysil.integrity.consumerEligibility, 'NOT_ASSERTED');

    // Browser-safety check: zero `node:` imports inside W12 overlay modules
    for (const rel of [
      'src/contracts/d05_security_master.ts',
      'src/identity/d05_w12_overlay.ts',
      'src/identity/d05_w12_overlay_data.ts',
    ]) {
      const src = readFileSync(resolve(ROOT, rel), 'utf8');
      assert.ok(!src.includes("'node:") && !src.includes('"node:'), `${rel} must remain browser-safe (zero node: imports)`);
    }
  });

  it('W12-10: Order 7 enforces fail-closed specialIssuerTreatment validation and exact W04 Mapping-2 + P7 outputs for all 6 target issuers', () => {
    const clone = (sym: string): W12GovernedOverlayRecordV1 => {
      const rec = getW12OverlayRecordBySymbol(sym);
      assert.ok(rec, `missing overlay record for ${sym}`);
      return JSON.parse(JSON.stringify(rec)) as W12GovernedOverlayRecordV1;
    };

    // Baseline: all 7 specialIssuerTreatment records pass validateW12OverlayRecord
    const withSpecial = D05_W12_OVERLAY_RECORDS.filter((r) => r.specialIssuerTreatment !== undefined);
    assert.equal(withSpecial.length, 7);
    for (const rec of withSpecial) {
      const check = validateW12OverlayRecord(rec);
      assert.equal(check.isValid, true, `${rec.nseSymbol}: ${JSON.stringify(check.errors)}`);
    }

    // Fail-closed mutations on specialIssuerTreatment
    const invalidCases: Array<[string, W12GovernedOverlayRecordV1, string]> = [
      [
        'isEligibilityFailure mutated to true',
        (() => {
          const r = clone('GEEKAYWIRE');
          (r.specialIssuerTreatment as { isEligibilityFailure: unknown }).isEligibilityFailure = true;
          return r;
        })(),
        'INVALID_SPECIAL_TREATMENT',
      ],
      [
        'ASKAUTOLTD drops canonical ISIN: prefix on rawBrokerSecurityId',
        (() => {
          const r = clone('ASKAUTOLTD');
          (r.specialIssuerTreatment as { rawBrokerSecurityId: string }).rawBrokerSecurityId = 'INE491J01022:B';
          return r;
        })(),
        'INVALID_SPECIAL_TREATMENT',
      ],
      [
        'ASKAUTOLTD rewrites authoritativeSeries to B',
        (() => {
          const r = clone('ASKAUTOLTD');
          (r.specialIssuerTreatment as { authoritativeSeries: string }).authoritativeSeries = 'B';
          return r;
        })(),
        'SPECIAL_TREATMENT_LISTING_MISMATCH',
      ],
      [
        'GEEKAYWIRE flips bseExclusionRetained to false',
        (() => {
          const r = clone('GEEKAYWIRE');
          (r.specialIssuerTreatment as { bseExclusionRetained: boolean }).bseExclusionRetained = false;
          return r;
        })(),
        'INVALID_SPECIAL_TREATMENT',
      ],
      [
        'GRAUWEIL nseListingStatus contradicts classification.nseListingStatusOnQuote',
        (() => {
          const r = clone('GRAUWEIL');
          (r.specialIssuerTreatment as { nseListingStatus: string }).nseListingStatus = 'Listed';
          return r;
        })(),
        'SPECIAL_TREATMENT_LISTING_MISMATCH',
      ],
      [
        'RATEGAIN wrong supersedesPaFlag',
        (() => {
          const r = clone('RATEGAIN');
          (r.specialIssuerTreatment as { supersedesPaFlag: string }).supersedesPaFlag = 'mcaExemptionIsins';
          return r;
        })(),
        'INVALID_SPECIAL_TREATMENT',
      ],
      [
        'BANKBARODA assigned synthetic CIN',
        (() => {
          const r = clone('BANKBARODA');
          (r.cinGovernance as { verifiedCin: string | null }).verifiedCin = 'L98097MH2016PLC861113';
          return r;
        })(),
        'CONFLICTING_STATUTORY_CIN',
      ],
      [
        'JPL mutated to inferred L-prefix CIN',
        (() => {
          const r = clone('JPL');
          (r.cinGovernance as { verifiedCin: string | null }).verifiedCin = 'L72900GJ2019PLC110816';
          return r;
        })(),
        'PRE_LISTING_PREFIX_MISMATCH',
      ],
      [
        'malformed authoritativeListingId',
        (() => {
          const r = clone('JPL');
          (r.specialIssuerTreatment as { authoritativeListingId: string }).authoritativeListingId = 'NSE:JPL:EQ';
          return r;
        })(),
        'INVALID_SPECIAL_TREATMENT',
      ],
    ];
    for (const [label, mutated, expectedCode] of invalidCases) {
      const check = validateW12OverlayRecord(mutated);
      assert.equal(check.isValid, false, `${label}: expected invalid`);
      assert.ok(
        check.anomalyCodes.includes(expectedCode),
        `${label}: expected ${expectedCode}, got ${JSON.stringify(check.anomalyCodes)}`
      );
    }

    // End-to-end W04 Mapping-2 + P7 corroboration for all 6 Order 7 issuers (incl. excludedStatutoryIsins & preListingUPrefixIsins)
    const sm = getGovernedAuthenticatedSecurityMaster();
    const suppDir = resolve(ROOT, 'evidence/integration/w12-governed-overlay-2026-12-06');
    const supp64Raw = readFileSync(resolve(suppDir, 'w12_irr_issuer_key_supplement_v1.json'));
    const supp64 = JSON.parse(supp64Raw.toString('utf8'));
    const supp3Raw = readFileSync(resolve(suppDir, 'w12_irr_issuer_key_supplement_odr3_v1.json'));
    const supp3 = JSON.parse(supp3Raw.toString('utf8'));
    const suppSecRaw = readFileSync(resolve(suppDir, 'w12_irr_sector_mapping_supplement_v1.json'));
    const suppSec = JSON.parse(suppSecRaw.toString('utf8'));
    const p7Raw = readFileSync(resolve(ROOT, 'evidence/dhan-p7/qualification-manifest.json'));
    const p7 = JSON.parse(p7Raw.toString('utf8'));
    const isins65 = D05_W12_OVERLAY_RECORDS.map((r) => r.isin);

    const res = buildIrrIdentitySources({
      masterEntities: D05_AUTHENTICATED_UNIVERSE_ENTITIES,
      masterRevision: sm.sourceRevision!,
      mappingVersion: IRR_IDENTITY_EXPORT_MAPPING_2_VERSION,
      deliveryScope: 'PORTFOLIO_SUBSET',
      scopeIsins: isins65,
      p7: { sha256: sha256Hex(p7Raw), generatedAtUtc: p7.generatedAtUtc ?? null, records: p7.records },
      issuerKeySupplement: { ...supp64, sha256: sha256Hex(supp64Raw) },
      sectorMappingSupplement: { ...suppSec, sha256: sha256Hex(suppSecRaw) },
      requiredIsins: isins65,
      acceptedWithheld: 2,
    });
    assert.equal(res.report.result, 'PASS', JSON.stringify(res.report.refusals));
    assert.equal(res.report.p7Corroboration?.qualifiedRecords, 4680);
    assert.equal(res.report.p7Corroboration?.nseSeriesOther, 0);
    assert.equal(res.report.p7Corroboration?.bseScripCodeDiffers, 0);
    assert.equal(res.report.coverage.listings.bse.nseOnlyInScope, 1);
    assert.equal(res.report.coverage.listings.bse.exported, 0);

    const roster = JSON.parse(res.artifacts!.files['eligible-roster.json']!) as {
      issuers: Array<{ equityIsin: string; issuerId: string; cin: string | null; issuerKeyBasis: string; sector: string | null; status: string }>;
      securities: Array<{ isin: string; securityId: string; issuerId: string; status: string }>;
    };
    const lmap = JSON.parse(res.artifacts!.files['listing-map.json']!) as {
      entries: Array<{ listingId: string; securityId: string; issuerId: string; exchange: string; symbol: string; series: string; effectiveFrom: string }>;
    };
    const issuerByIsin = new Map(roster.issuers.map((i) => [i.equityIsin, i]));
    const secByIsin = new Map(roster.securities.map((s) => [s.isin, s]));
    const lstBySec = new Map(lmap.entries.map((l) => [l.securityId, l]));

    const expectedSix = [
      { sym: 'ASKAUTOLTD', isin: 'INE491J01022', issuerId: 'IN:CIN:L34300DL1988PLC030342', cin: 'L34300DL1988PLC030342', basis: 'CIN', effFrom: '2023-11-15' },
      { sym: 'GEEKAYWIRE', isin: 'INE669X01032', issuerId: 'IN:CIN:L63000TG1989PLC010271', cin: 'L63000TG1989PLC010271', basis: 'CIN', effFrom: '2020-03-06' },
      { sym: 'GRAUWEIL', isin: 'INE266D01021', issuerId: 'IN:CIN:L74999MH1957PLC010975', cin: 'L74999MH1957PLC010975', basis: 'CIN', effFrom: '2026-04-20' },
      { sym: 'RATEGAIN', isin: 'INE0CLI01024', issuerId: 'IN:CIN:L72900DL2012PLC244966', cin: 'L72900DL2012PLC244966', basis: 'CIN', effFrom: '2021-12-17' },
      { sym: 'BANKBARODA', isin: 'INE028A01039', issuerId: 'IN:EQISIN:INE028A01039', cin: null, basis: 'EQUITY_ISIN', effFrom: '1997-02-19' },
      { sym: 'JPL', isin: 'INE0BJO01010', issuerId: 'IN:CIN:U72900GJ2019PLC110816', cin: 'U72900GJ2019PLC110816', basis: 'CIN', effFrom: '2026-10-28' },
    ];
    for (const exp of expectedSix) {
      const iss = issuerByIsin.get(exp.isin);
      const sec = secByIsin.get(exp.isin);
      const lst = lstBySec.get(`IN:ISIN:${exp.isin}`);
      assert.ok(iss && sec && lst, `missing emitted record for ${exp.sym}`);
      assert.equal(iss.issuerId, exp.issuerId, exp.sym);
      assert.equal(iss.cin, exp.cin, exp.sym);
      assert.equal(iss.issuerKeyBasis, exp.basis, exp.sym);
      assert.equal(iss.sector, null, exp.sym);
      assert.equal(iss.status, 'ELIGIBLE', exp.sym);
      assert.equal(sec.issuerId, exp.issuerId, exp.sym);
      assert.equal(sec.status, 'ASSESSABLE', exp.sym);
      assert.equal(lst.listingId, `IN:NSE:${exp.sym}:EQ:EQUITY`, exp.sym);
      assert.equal(lst.exchange, 'NSE', exp.sym);
      assert.equal(lst.series, 'EQ', exp.sym);
      assert.equal(lst.effectiveFrom, exp.effFrom, exp.sym);
    }

    // Staged ODR-3 supplement: strictly INFY + GRAUWEIL + RATEGAIN keyed by CIN (3 CIN, 62 EQUITY_ISIN)
    const resOdr3 = buildIrrIdentitySources({
      masterEntities: D05_AUTHENTICATED_UNIVERSE_ENTITIES,
      masterRevision: sm.sourceRevision!,
      mappingVersion: IRR_IDENTITY_EXPORT_MAPPING_2_VERSION,
      deliveryScope: 'PORTFOLIO_SUBSET',
      scopeIsins: isins65,
      p7: { sha256: sha256Hex(p7Raw), generatedAtUtc: p7.generatedAtUtc ?? null, records: p7.records },
      issuerKeySupplement: { ...supp3, sha256: sha256Hex(supp3Raw) },
      sectorMappingSupplement: { ...suppSec, sha256: sha256Hex(suppSecRaw) },
      requiredIsins: isins65,
      acceptedWithheld: 2,
    });
    assert.equal(resOdr3.report.result, 'PASS', JSON.stringify(resOdr3.report.refusals));
    assert.deepEqual(resOdr3.report.coverage.issuers, { exported: 65, keyedByCin: 3, keyedByEquityIsin: 62 });
  });

  it('W12-11: Order 8 listing-variant supplement and published 65-holding handoff match overlay D5 authority and exporter output byte-for-byte', () => {
    const suppDir = resolve(ROOT, 'evidence/integration/w12-governed-overlay-2026-12-06');
    const handoffDir = resolve(ROOT, 'evidence/integration/w12-order8-identity-handoff-2026-12-06');

    // Existing overlay manifest & authority artifacts remain byte-identical
    assert.equal(
      sha256Hex(readFileSync(resolve(suppDir, 'manifest.json'))),
      'e6107b59c761b67bff145c1b15cb03b8ec0524aed85feb859ed3d94050868707'
    );

    const varRaw = readFileSync(resolve(suppDir, 'w12_irr_listing_variant_supplement_v1.json'));
    const varJson = JSON.parse(varRaw.toString('utf8')) as Record<string, unknown>;
    assert.equal(Object.prototype.hasOwnProperty.call(varJson, 'sha256'), false);
    assert.equal(varJson.schemaVersion, 'IPD_IRR_LISTING_VARIANT_SUPPLEMENT_V1');
    assert.equal(varJson.sourceOverlaySha256, D05_W12_OVERLAY_JSON_SHA256);
    assert.equal(varJson.controllingOdrSha256, D05_W12_CONTROLLING_ODR_SHA256);
    assert.equal(varJson.paSupplementSha256, 'b4de7ca2824f954057d2bf556a4faa49cbbc41780b6318bb95653cb2abd55431');

    const ask = getW12OverlayRecordBySymbol('ASKAUTOLTD');
    assert.ok(ask?.specialIssuerTreatment);
    const varEntries = varJson.entries as Array<Record<string, unknown>>;
    assert.equal(varEntries.length, 1);
    assert.equal(varEntries[0]!.isin, ask.isin);
    assert.equal(varEntries[0]!.listingId, ask.specialIssuerTreatment.authoritativeListingId);
    assert.deepEqual(varEntries[0]!.seriesVariants, [ask.specialIssuerTreatment.preserveRawBrokerSeries]);
    assert.deepEqual(varEntries[0]!.rawBrokerSecurityIds, [ask.specialIssuerTreatment.rawBrokerSecurityId]);

    // Regenerate in-memory and assert byte-exact parity against committed Order 8 handoff
    const sm = getGovernedAuthenticatedSecurityMaster();
    const s64Raw = readFileSync(resolve(suppDir, 'w12_irr_issuer_key_supplement_v1.json'));
    const sSecRaw = readFileSync(resolve(suppDir, 'w12_irr_sector_mapping_supplement_v1.json'));
    const p7Raw = readFileSync(resolve(ROOT, 'evidence/dhan-p7/qualification-manifest.json'));
    const p7 = JSON.parse(p7Raw.toString('utf8'));
    const scopeIsins = readFileSync(resolve(handoffDir, 'scope-65-isins.txt'), 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.length > 0);
    assert.equal(scopeIsins.length, 65);

    const regen = buildIrrIdentitySources({
      masterEntities: D05_AUTHENTICATED_UNIVERSE_ENTITIES,
      masterRevision: sm.sourceRevision!,
      mappingVersion: IRR_IDENTITY_EXPORT_MAPPING_2_VERSION,
      deliveryScope: 'PORTFOLIO_SUBSET',
      scopeIsins,
      p7: { sha256: sha256Hex(p7Raw), generatedAtUtc: p7.generatedAtUtc ?? null, records: p7.records },
      issuerKeySupplement: { ...JSON.parse(s64Raw.toString('utf8')), sha256: sha256Hex(s64Raw) },
      sectorMappingSupplement: { ...JSON.parse(sSecRaw.toString('utf8')), sha256: sha256Hex(sSecRaw) },
      listingVariantSupplement: { ...varJson, sha256: sha256Hex(varRaw) },
      requiredIsins: scopeIsins,
      acceptedWithheld: 2,
    });
    assert.equal(regen.report.result, 'PASS', JSON.stringify(regen.report.refusals));

    const handoffManifest = JSON.parse(readFileSync(resolve(handoffDir, 'manifest.json'), 'utf8')) as {
      handoffFiles: Record<string, { sha256: string; byteLength: number }>;
      provisioningReport: { sha256: string; byteLength: number };
    };
    for (const fileName of ['eligible-roster.json', 'listing-map.json', 'corporate-actions.json'] as const) {
      const disk = readFileSync(resolve(handoffDir, 'identity', fileName));
      assert.equal(disk.toString('utf8'), regen.artifacts!.files[fileName], `${fileName} byte parity`);
      const entry = handoffManifest.handoffFiles[`identity/${fileName}`]!;
      assert.equal(sha256Hex(disk), entry.sha256, `${fileName} manifest sha256`);
      assert.equal(disk.length, entry.byteLength, `${fileName} manifest byteLength`);
    }
    const repDisk = readFileSync(resolve(handoffDir, 'provisioning-report.json'));
    assert.equal(sha256Hex(repDisk), handoffManifest.provisioningReport.sha256);
    assert.equal(repDisk.length, handoffManifest.provisioningReport.byteLength);
  });
});
