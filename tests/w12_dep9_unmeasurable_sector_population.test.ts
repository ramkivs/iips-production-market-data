/**
 * W12 DEP-9 (Option B) — the unmeasurable sector population as a first-class, reported fact.
 *
 * DEP-6 pinned how IRR's *ingestion* treats the two governed absence states. This suite pins the
 * IPD-side contract DEP-9 Option B authorises: a holding whose sector is not one of the frozen 13
 * `SECTOR_NAMES` is an explicitly reported unmeasurable population with its own denominator, so
 * that measurable and unmeasurable populations cannot be confused downstream and no unmeasurable
 * holding is ever counted as measured, or read as zero.
 *
 * What this suite deliberately does NOT do:
 *  - it assigns no sector to any holding and ratifies no mapping;
 *  - it adds no name to the frozen 13-sector vocabulary (NSE `Services` remains outside it);
 *  - it coerces neither `null` into `UNCLASSIFIED` nor `UNCLASSIFIED` into a canonical sector;
 *  - it changes no existing coverage count. The pre-existing `ownerApprovedMappings`,
 *    `rel1AcceptedPreserved`, `explicitlyUnclassified`, `undecidedNull` and `bySectorValue`
 *    values are asserted here at their historical values, alongside the new partition.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { IRR_CANONICAL_SECTOR_NAMES } from '../src/contracts/d05_security_master.js';
import { D05_AUTHENTICATED_UNIVERSE_ENTITIES } from '../src/identity/d05_authenticated_universe_data.js';
import {
  D05_W12_OVERLAY_RECORDS,
  getW12OverlaySummary,
} from '../src/identity/d05_w12_overlay.js';
import { getGovernedAuthenticatedSecurityMaster } from '../src/identity/governed_fixture_master.js';
import {
  buildIrrIdentitySources,
  classifySectorMeasurability,
  EXPORT_LIMITATIONS,
  EXPORT_LIMITATIONS_MAPPING_2,
  IRR_IDENTITY_EXPORT_MAPPING_2_VERSION,
  IRR_IDENTITY_FILE_NAMES,
  partitionSectorCoverage,
  sha256Hex,
  type SectorMappingBasis,
} from '../src/identity/irr_identity_source_export.js';

const ROOT = process.cwd();
const OVERLAY_DIR = resolve(ROOT, 'evidence/integration/w12-governed-overlay-2026-12-06');
const CANONICAL = new Set<string>(IRR_CANONICAL_SECTOR_NAMES);

interface RosterIssuerFile {
  readonly issuers: ReadonlyArray<{ readonly issuerId: string; readonly sector: string | null }>;
}

function governedMapping2Export() {
  const supp64Raw = readFileSync(resolve(OVERLAY_DIR, 'w12_irr_issuer_key_supplement_v1.json'));
  const suppSectorRaw = readFileSync(resolve(OVERLAY_DIR, 'w12_irr_sector_mapping_supplement_v1.json'));
  const supp64 = JSON.parse(supp64Raw.toString('utf8'));
  const suppSector = JSON.parse(suppSectorRaw.toString('utf8'));
  const sm = getGovernedAuthenticatedSecurityMaster();
  return buildIrrIdentitySources({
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
}

describe('W12 DEP-9 Option B — sector measurability rule', () => {
  it('DER9-1: measurable means a ratified canonical sector; both absence states are unmeasurable', () => {
    assert.equal(classifySectorMeasurability('OWNER_APPROVED_MAPPING'), 'MEASURABLE');
    assert.equal(classifySectorMeasurability('REL1_ACCEPTED_PRESERVED'), 'MEASURABLE');
    assert.equal(classifySectorMeasurability('OWNER_APPROVED_UNCLASSIFIED'), 'UNMEASURABLE');
    assert.equal(classifySectorMeasurability('UNDECIDED_NULL'), 'UNMEASURABLE');
  });

  it('DER9-2: the two unmeasurable states are distinct governance states, not one collapsed state', () => {
    const bases: ReadonlyArray<SectorMappingBasis> = [
      'OWNER_APPROVED_UNCLASSIFIED',
      'UNDECIDED_NULL',
    ];
    // Both are unmeasurable...
    assert.deepEqual(bases.map(classifySectorMeasurability), ['UNMEASURABLE', 'UNMEASURABLE']);
    // ...but they remain two distinct bases, and the census counts them separately.
    const summary = getW12OverlaySummary();
    assert.equal(summary.irrOwnerApprovedUnclassifiedCount, 4);
    assert.equal(summary.irrNotDecidedInGroup1OdrCount, 56);
    assert.notEqual(
      summary.irrOwnerApprovedUnclassifiedCount,
      summary.irrNotDecidedInGroup1OdrCount,
      'a collapsed census would make these equal; they are different populations',
    );
  });

  it('DER9-3: the frozen 13-sector vocabulary is unchanged and does not admit NSE Services', () => {
    assert.equal(IRR_CANONICAL_SECTOR_NAMES.length, 13);
    assert.equal((IRR_CANONICAL_SECTOR_NAMES as readonly string[]).includes('Services'), false);
    assert.deepEqual([...IRR_CANONICAL_SECTOR_NAMES], [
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
    ]);
  });
});

describe('W12 DEP-9 Option B — the partition and its denominator', () => {
  it('DER9-4: a census partitions into measurable + unmeasurable over the exported total', () => {
    const result = partitionSectorCoverage({
      totalIssuers: 65,
      ownerApprovedMappings: 5,
      rel1AcceptedPreserved: 1,
      explicitlyUnclassified: 4,
      undecidedNull: 55,
    });
    assert.equal(result.ok, true);
    assert.deepEqual(result.ok ? result.partition : null, {
      totalIssuers: 65,
      measurableIssuerCount: 6,
      unmeasurableIssuerCount: 59,
    });
  });

  it('DER9-5: a mixed population partitions without any unmeasurable holding reaching the numerator', () => {
    // 1 measurable, 1 explicitly unclassified, 2 undecided: the unmeasurable population is 3 of 4.
    const result = partitionSectorCoverage({
      totalIssuers: 4,
      ownerApprovedMappings: 1,
      rel1AcceptedPreserved: 0,
      explicitlyUnclassified: 1,
      undecidedNull: 2,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.partition.measurableIssuerCount, 1);
    assert.equal(result.partition.unmeasurableIssuerCount, 3);
    assert.equal(result.partition.measurableIssuerCount + result.partition.unmeasurableIssuerCount, 4);
    // The denominator includes the unmeasurable population: a share is 1/4, never 1/1.
    assert.equal(result.partition.measurableIssuerCount / result.partition.totalIssuers, 0.25);
  });

  it('DER9-6: a census that does not add up is refused, not reported', () => {
    const short = partitionSectorCoverage({
      totalIssuers: 65,
      ownerApprovedMappings: 5,
      rel1AcceptedPreserved: 1,
      explicitlyUnclassified: 4,
      undecidedNull: 54,
    });
    assert.equal(short.ok, false);
    assert.match(short.ok ? '' : short.detail, /does not equal the 65 exported holdings/);

    const negative = partitionSectorCoverage({
      totalIssuers: 65,
      ownerApprovedMappings: 5,
      rel1AcceptedPreserved: 1,
      explicitlyUnclassified: -1,
      undecidedNull: 60,
    });
    assert.equal(negative.ok, false);

    const fractional = partitionSectorCoverage({
      totalIssuers: 65,
      ownerApprovedMappings: 5.5,
      rel1AcceptedPreserved: 0,
      explicitlyUnclassified: 4,
      undecidedNull: 55.5,
    });
    assert.equal(fractional.ok, false);
  });
});

describe('W12 DEP-9 Option B — governed 65-holding export reports the unmeasurable population', () => {
  it('DER9-7: the report carries the partition and the historical counts are unchanged', () => {
    const res = governedMapping2Export();
    assert.equal(res.report.result, 'PASS', JSON.stringify(res.report.refusals));
    const sectors = res.report.coverage.sectors!;
    // Pre-existing counts, asserted at their historical values: this change adds, never alters.
    assert.equal(sectors.ownerApprovedMappings, 5);
    assert.equal(sectors.rel1AcceptedPreserved, 1);
    assert.equal(sectors.explicitlyUnclassified, 4);
    assert.equal(sectors.undecidedNull, 55);
    assert.deepEqual(sectors.bySectorValue, {
      Auto: 1,
      Consumer: 4,
      Technology: 1,
      UNCLASSIFIED: 4,
      null: 55,
    });
    // The Option B partition.
    assert.equal(sectors.totalIssuers, 65);
    assert.equal(sectors.measurableIssuerCount, 6);
    assert.equal(sectors.unmeasurableIssuerCount, 59);
    assert.equal(sectors.measurableIssuerCount + sectors.unmeasurableIssuerCount, sectors.totalIssuers);
    assert.equal(sectors.measurableIssuerCount, sectors.ownerApprovedMappings + sectors.rel1AcceptedPreserved);
    assert.equal(sectors.unmeasurableIssuerCount, sectors.explicitlyUnclassified + sectors.undecidedNull);
  });

  it('DER9-8: the partition agrees with the exported roster, recomputed from the artifact itself', () => {
    const res = governedMapping2Export();
    const roster = JSON.parse(res.artifacts!.files[IRR_IDENTITY_FILE_NAMES.roster]) as RosterIssuerFile;
    const measurable = roster.issuers.filter((i) => typeof i.sector === 'string' && CANONICAL.has(i.sector));
    const unclassified = roster.issuers.filter((i) => i.sector === 'UNCLASSIFIED');
    const nullSector = roster.issuers.filter((i) => i.sector === null);

    const sectors = res.report.coverage.sectors!;
    assert.equal(roster.issuers.length, sectors.totalIssuers);
    assert.equal(measurable.length, sectors.measurableIssuerCount);
    assert.equal(unclassified.length, sectors.explicitlyUnclassified);
    assert.equal(nullSector.length, sectors.undecidedNull);
    assert.equal(measurable.length + unclassified.length + nullSector.length, sectors.totalIssuers);
  });

  it('DER9-9: no absence state was coerced — null stays null and UNCLASSIFIED stays UNCLASSIFIED', () => {
    const res = governedMapping2Export();
    const roster = JSON.parse(res.artifacts!.files[IRR_IDENTITY_FILE_NAMES.roster]) as RosterIssuerFile;
    for (const issuer of roster.issuers) {
      // Every exported sector is either a canonical name, the explicit UNCLASSIFIED, or null.
      // Nothing else — in particular no NSE taxonomy value and no invented sector — may appear.
      const ok = issuer.sector === null || issuer.sector === 'UNCLASSIFIED' || CANONICAL.has(issuer.sector);
      assert.equal(ok, true, `${issuer.issuerId} carries ${JSON.stringify(issuer.sector)}`);
    }
    const nulls = roster.issuers.filter((i) => i.sector === null);
    assert.equal(nulls.length, 55, 'the undecided population must still be serialized as null, not UNCLASSIFIED');
    assert.equal(roster.issuers.filter((i) => i.sector === 'UNCLASSIFIED').length, 4);
  });

  it('DER9-10: the unmeasurable population is stated in the report limitations, with its denominator rule', () => {
    const res = governedMapping2Export();
    const limitation = res.report.limitations.find((l) => l.code === 'SECTOR_COVERAGE_UNMEASURABLE');
    assert.ok(limitation, 'the unmeasurable population must be explicitly reported, not left to arithmetic');
    assert.match(limitation!.detail, /totalIssuers is the exported population/);
    assert.match(limitation!.detail, /unmeasurableIssuerCount/);
    assert.match(limitation!.detail, /not a zero-coverage holding/);
    assert.match(limitation!.detail, /UNCLASSIFIED is an owner decision/);
    assert.match(limitation!.detail, /null is the absence of one/);
  });

  it('DER9-11: the unmeasurable population is never read as zero coverage', () => {
    const res = governedMapping2Export();
    const sectors = res.report.coverage.sectors!;
    assert.ok(sectors.unmeasurableIssuerCount > 0, 'the governed population is mostly unmeasurable');
    // Coverage measured over the master, or over the measurable subset alone, is the defect.
    assert.notEqual(sectors.measurableIssuerCount, sectors.totalIssuers);
    assert.ok(sectors.measurableIssuerCount < sectors.totalIssuers);
    // The exported population is the denominator, not the 2,390-record master.
    assert.equal(sectors.totalIssuers, res.report.coverage.issuers.exported);
  });
});

describe('W12 DEP-9 Option B — mapping 1 is untouched', () => {
  it('DER9-12: a mapping-1 report carries no sector block and no new limitation', () => {
    const supp3Raw = readFileSync(resolve(OVERLAY_DIR, 'w12_irr_issuer_key_supplement_odr3_v1.json'));
    const supp3 = JSON.parse(supp3Raw.toString('utf8'));
    const sm = getGovernedAuthenticatedSecurityMaster();
    const res = buildIrrIdentitySources({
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
    assert.equal(res.report.result, 'PASS', JSON.stringify(res.report.refusals));
    assert.equal(res.report.coverage.sectors, undefined);
    assert.equal(res.report.limitations.some((l) => l.code === 'SECTOR_COVERAGE_UNMEASURABLE'), false);
    assert.equal(EXPORT_LIMITATIONS.some((l) => l.code === 'SECTOR_COVERAGE_UNMEASURABLE'), false);
    assert.equal(EXPORT_LIMITATIONS_MAPPING_2.some((l) => l.code === 'SECTOR_COVERAGE_UNMEASURABLE'), true);
  });
});
