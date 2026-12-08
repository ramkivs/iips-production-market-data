# W12 Order / ODR Group 1 — DEP-9 (Option B): The Unmeasurable Sector Population (2026-12-08)

**Task:** W12 Order / ODR Group 1 · **dependency** DEP-9 — sector coverage for holdings with no measurable IRR sector.
**Authorization:** Option B — *holdings without measurable sector assignments must become a first-class,
explicitly reported unmeasurable population* (owner decision, 2026-12-08).
**Repository:** `ramkivs/iips-production-market-data` (IPD) — execution. `ramkivs/iips-review-recovered`
(IRR) — reference only; **no IRR file is modified by this change, and the IRR repository is not accessed
for this reconciliation.**
**Outcome: IMPLEMENTED AND MERGED ON THE IPD SIDE** (PR #274, commit `886a4cb`, merge
`cdbcdb6fc6484c050d17b83416f77b860fb8f7f8`). The export report states the measurability partition and its
denominator as a first-class fact, fail-closed, with `null` and `UNCLASSIFIED` still distinct and no sector
assigned to anything.
**IRR side: IMPLEMENTED AND SUBMITTED in PR #714 — merge NOT verified.** It is not described as merged and
not claimed end-to-end complete; see §6 and §8.2. Dependency state: **SUBMITTED**, not CLOSED.

---

## 1. Scope and authority

DEP-6 pinned how IRR's *ingestion* treats the two governed absence states and is merged (IRR PR #718).
The owner has since authorized **Option B** for DEP-9: rather than expanding the frozen 13-sector
vocabulary — which is Option A and would need its own governance act — a holding that cannot be measured
is admitted as an **explicitly reported unmeasurable population**.

This record documents that amendment as implemented in IPD. It:

- adds no name to the frozen 13-sector vocabulary, and does not add NSE `Services`;
- assigns no sector to any holding, and ratifies no mapping;
- coerces neither `null` into `UNCLASSIFIED`, nor `UNCLASSIFIED` into a canonical sector;
- changes no existing coverage count and no exported identity byte;
- modifies no IRR file, and makes no live request.

## 2. The defect this closes

Before the amendment the sector census in the export report carried four counters —
`ownerApprovedMappings`, `rel1AcceptedPreserved`, `explicitlyUnclassified`, `undecidedNull` — and
`bySectorValue`. Nothing in the report said that the first two are the measurable population and the last
two are the unmeasurable one, and nothing declared a denominator. A consumer had to perform that addition
itself, and a consumer that did not perform it could:

- report coverage over the measurable subset as if it were coverage of the population (a fabricated 100%);
- treat an unmeasurable holding as zero coverage, which is the `S3-D1` / `G-7` / `G-14` silent-zero defect
  DEP-6 exists to prevent, arriving from the reporting side rather than the ingestion side;
- conflate the two absence states, which are different governance objects with different remedies
  (`UNCLASSIFIED` is an owner decision; `null` is the absence of one).

## 3. The amendment (normative)

Two exported functions in `src/identity/irr_identity_source_export.ts` carry the rule, in one place:

```ts
classifySectorMeasurability(basis: SectorMappingBasis): 'MEASURABLE' | 'UNMEASURABLE'
partitionSectorCoverage(counts): { ok: true; partition } | { ok: false; detail }
```

**3.1 The measurability rule.** `OWNER_APPROVED_MAPPING` and `REL1_ACCEPTED_PRESERVED` are
`MEASURABLE`: a ratified canonical sector is present. `OWNER_APPROVED_UNCLASSIFIED` and
`UNDECIDED_NULL` are `UNMEASURABLE`. The rule is a function of the supplement **basis**, never of a
sector string, so no value is ever re-read as a different state.

**3.2 The partition.** `coverage.sectors` gains three fields:

| Field | Meaning |
| --- | --- |
| `totalIssuers` | **The denominator.** Holdings in the exported population — not the master, not the withheld set, not the measurable subset. |
| `measurableIssuerCount` | Holdings carrying a ratified canonical sector = `ownerApprovedMappings + rel1AcceptedPreserved`. |
| `unmeasurableIssuerCount` | The explicitly reported unmeasurable population = `explicitlyUnclassified + undecidedNull`. |

**3.3 The invariant, enforced fail-closed.** `measurableIssuerCount + unmeasurableIssuerCount` must equal
`totalIssuers`, and every part must be a non-negative integer. `partitionSectorCoverage` refuses a census
that does not add up; the builder turns that refusal into `OUTPUT_INVARIANT_VIOLATION`, and a refused run
publishes no artifacts. A partition that does not add up is the defect, not a rounding question, so it is
never reported.

**3.4 The states stay distinct.** Both absence states are unmeasurable; neither is collapsed into the
other or into a sector. They remain separately counted (`explicitlyUnclassified`, `undecidedNull`) and
separately serialized (`"UNCLASSIFIED"` and `null`), exactly as DEP-6 established.

**3.5 Denomination rule.** A coverage share is `measurableIssuerCount / totalIssuers`. It is never computed
against the 2,390-record master, and the unmeasurable population is never dropped from the denominator.
An unmeasurable holding is **not** a zero-coverage holding and must not be read as one.

**3.6 Reporting.** `EXPORT_LIMITATIONS_MAPPING_2` gains one limitation, `SECTOR_COVERAGE_UNMEASURABLE`,
stating the partition, the denominator rule, the two distinct states and the no-coercion rule, so the
population is disclosed in the report itself and not left to be inferred from counters.

**3.7 Compatibility.** The amendment is additive and Mapping-2 only. Mapping-1 reports carry no
`coverage.sectors` block and gain no limitation, so their bytes are unchanged. The report schema stays
`IPD_IRR_IDENTITY_SOURCE_EXPORT_V1` and the mapping versions stay 1 and 2 — the precedent set when
`coverage.sectors` and `coverage.deliveryScope` were added to Mapping-2 runs. **The three exported
identity files are byte-identical to before the change**, which is what keeps IRR's ingestion unchanged:
this amendment adds disclosure to the report, not content to the roster.

## 4. The governed population, measured

Computed from `D05_W12_OVERLAY_RECORDS` and the governed W12 supplements, not from prose:

| Profile | measurable | unmeasurable | of which `UNCLASSIFIED` | of which `null` | total |
| --- | --- | --- | --- | --- | --- |
| ODR Group-1 only (65 holdings) | **5** | **60** | 4 | 56 | 65 |
| With REL-1 INFY preserved (65 holdings) | **6** | **59** | 4 | 55 | 65 |
| Full universe, REL-1 preserved | **6** | **2,382** | 4 | 2,378 | 2,388 |

The measurable five are one `Auto` and four `Consumer`; the REL-1 profile adds INFY as `Technology`.
`Services` remains outside the vocabulary, and the four D3 Services holdings remain `UNCLASSIFIED`.

## 5. Code surface

| File | Change |
| --- | --- |
| `src/identity/irr_identity_source_export.ts` | measurability rule + fail-closed partition helper; three report fields; one Mapping-2 limitation; invariant wired into the builder |
| `tests/w12_dep9_unmeasurable_sector_population.test.ts` | new, 12 tests |
| `tests/irr_identity_source_export.test.ts` | three `deepEqual` sites extended with the new fields; **historical counts untouched** |
| `tests/w12_governed_overlay.test.ts` | one `deepEqual` site extended; **historical counts untouched** |

Not changed: any identity file schema or content; any supplement, overlay or D05 byte; the classification
code; the frozen vocabulary; the IRR repository; any existing coverage calculation.

## 6. Downstream behaviour

**IPD.** The provisioning gate (`evaluateLoaderGate`) compares populations by scalar (`issuers`,
`securities`, `listings`, `corporate actions`) and is unaffected by additive report fields.

**IRR — submitted, not merged.** Because the identity files are byte-identical, IRR ingests exactly what
it ingested before: the roster still carries 5 canonical sectors, 4 `UNCLASSIFIED` and 56 `null` in the
ODR-only profile. The IRR half of Option B — admitting the unmeasurable population into valuation coverage
*with disclosure*, instead of refusing it outright or zero-filling it — is **implemented and submitted in
IRR PR #714**.

That submission is **not merged**, and it is **not verified against IRR's authoritative `main` by this
record**. The IRR repository was not accessed for this reconciliation, so PR #714's content, its CI state
and its end-to-end behaviour are recorded from its submission notice only. They are not established here,
and nothing in this document is to be read as cross-repository acceptance of them.

What *is* established here is the DEP-6 baseline the IRR change builds on: at IRR `main` `d0656b0a` (the
DEP-6 merge), valuation ingestion refused these issuers rather than zero-filling them. That observation
predates PR #714 and is not a statement about PR #714's content.

What the IPD half changes, independently of #714's merge state, is that the refusal can no longer be
mistaken for a coverage statement: the export reports the population and its denominator explicitly, so a
consumer must name the population it is reporting on. That half is merged and verified (§7).

## 7. Verification

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit` | 0 errors |
| New suite | `node --test dist/tests/w12_dep9_unmeasurable_sector_population.test.js` | **12 / 12 pass** |
| Touched suites | `irr_identity_source_export` + `w12_governed_overlay` | **76 / 76 pass** |
| Full suite | `npm test` (build-then-test, guarded runner) | **2,943 tests · 2,923 pass · 0 fail · 20 skipped** |

**Provenance of the base.** The branch was cut from a `main` that predated merged W12/W17 work (`main` had
advanced to `d6f7388`, which had itself added ~504 lines to the same exporter and ~464 to the contracts
module). The branch is therefore merged up to `main` `d6f7388` **before** the gates above, and the change
sits on top of that base: the exporter diff against `main` is `+139 / −4` and nothing else. The pre-change
run on the older branch base was 2,924 / 2,904 / 0 fail / 20 skipped; the post-merge run above is a
different tree and is also failure-free.

Of the 2,943 tests, 12 are this change's new suite. The remaining 2,931 executed unchanged and all passed,
so no existing test moved from pass to fail.

## 8. What remains open

1. **No sector was assigned.** The population is reported, not resolved. Assigning sectors to the
   unmeasurable population is **Option A — DEP-9's vocabulary decision** — and remains unapproved and
   undone; `Services` remains outside the 13.
2. **IRR-side admission with disclosure** (§6) — **implemented and submitted in IRR PR #714; merge not
   verified.** Scope as submitted: valuation ingestion accepts the unmeasurable population as a named
   population, reports it beside the measurable coverage, and neither refuses the run outright nor
   zero-fills. Open on this record: the merge into IRR's authoritative `main`, and independent
   verification of the behaviour against that `main`. Until both are recorded, this item is **SUBMITTED**,
   not closed — the code exists as a proposal, and this record does not claim it is in force.
3. The 55 `null` and 4 `UNCLASSIFIED` holdings remain exactly as governed; nothing about them changed.
   (55 `null` is the REL-1-preserved profile; the ODR-only profile carries 56. Both are counted in §4.)

## 9. Conflicts

None. The amendment fits inside the existing contract: it adds an optional Mapping-2 report block and one
limitation, changes no schema version, no mapping version, no vocabulary and no exported byte. No
governance decision was required to report what was already true, and none was invented.

## 10. Cross-repository status of record

Recorded when this document was reconciled with the merged IPD implementation and the submitted IRR
implementation. Each state below is stated at exactly the strength the evidence supports.

**10.1 IPD DEP-9 implementation — MERGED.** PR **#274**, commit **`886a4cb`**, merge
**`cdbcdb6fc6484c050d17b83416f77b860fb8f7f8`**; gates in §7. Nothing in §3–§7 is a proposal: it is on
`main`.

**10.2 D3 evidence custody — COMPLETE.** The D3 NSE quote-evidence bundle
(`evidence/integration/w12-d3-nse-quote-evidence-2026-12-07/`) is durably custodied through IPD PR **#272**,
merge commit **`78b60b9`**. The bundle's own README conditions durable custody on the bundle being
"committed and CI green"; that condition is satisfied by that merge, so **no statement that D3 evidence
custody remains incomplete stands**.

The correction is recorded here **by reference, not by edit**. The bundle is immutable evidence, its own
README directs that later attestation must *extend* it by reference, and editing it in place would both
alter custody bytes and misstate when they were written. The bundle was therefore not modified, and its
verifier was run unchanged for this reconciliation: **104 checks executed, 104 passed, 0 failed.**

**Retained, not resolved.** D3's **transport provenance remains PARTIAL**. TLS/transport authenticity
cannot be established retrospectively from the captured JSON; `capturedUTC` is self-reported; the content
is not byte-reproducible on refetch; no live NSE request was made for or during the capture or since.
Completion of *custody* is not completion of *transport provenance*, and this record does not claim the
latter.

**10.3 IRR DEP-9 implementation — SUBMITTED, MERGE NOT VERIFIED.** IRR PR **#714** implements the
admission-with-disclosure half described in §6 and §8.2. It was **not** verified against IRR's
authoritative `main` for this record, and the IRR repository was not accessed. It is not merged on the
evidence of this record, and it is not end-to-end complete: the IPD half is merged and verified, the IRR
half is a submitted proposal pending its own merge and independent verification.

**10.4 Option B decision preserved.** This reconciliation changes no decision. The 13-sector vocabulary
remains frozen; `null` and `UNCLASSIFIED` remain distinct and are both reported as unmeasurable; there are
no forced sector assignments and no zero-filling; existing measurable coverage calculations are unchanged;
and **Option A is not a prerequisite** for anything recorded here.
