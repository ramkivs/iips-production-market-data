# W12 `DEP-2` — NSE L1–L4 classification contract and 65-holding taxonomy remediation: **closure**

| Field | Value |
|---|---|
| **Document ID** | `W12-DEP2-CLASSIFICATION-CONTRACT-CLOSURE-2026-12-08` |
| **Date** | `2026-12-08` |
| **Repository** | `ramkivs/iips-production-market-data` (IPD) |
| **Dependency** | ODR Group 1 §8 **`DEP-2`** (`docs/integration/W12-ODR-GROUP1-2026-12-06.md`, frozen `aced990c…`) |
| **Controlling authority** | `W12-ODR-GROUP1-2026-12-06` v1.0 (`aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f`) — **not edited**; this record is an addendum by reference |
| **Record class** | Closure / verification record (DEP-6 / DEP-9 / DEP-1 precedent), not a re-decision |
| **Disposition** | **`CLOSED` — implementation and remediation complete; no residual work inside `DEP-2` scope** |

---

## 1. Original requirement

ODR Group 1 §8 states `DEP-2` as: extend the instrument-master contract and the runtime overlay to carry
independent `L1`–`L4` classification fields **and codes** (`D4`), and remediate the corrupted D05 taxonomy
across the 65 holdings — the ODR diagnosis recorded `51/65` wrong `L2` `sector`, including all 5 `D2` issuers,
all 4 `D3` issuers, `RATEGAIN` and `GRAUWEIL`.

The requirement's substance is that `Basic_Ind_Code` (`IN` + 9 digits) must be carried at `L4` and never
flattened into `L2`, that the four tiers must be independently addressable, and that the 65 holdings must stop
carrying corrupted flat `sector`/`industry` pairs — while the IRR consumer-sector mapping stays strictly
separate from the NSE hierarchy.

## 2. Implementation

| Layer | File | What it provides |
|---|---|---|
| Contract | `src/contracts/d05_security_master.ts` | `SECURITY_MASTER_CLASSIFICATION_SCHEMA_VERSION = 'IPD_L1_L4_CLASSIFICATION_V1'`; `NSE_L1_CODE_REGEX` `/^IN\d{2}$/`, `L2` `/^IN\d{4}$/`, `L3` `/^IN\d{6}$/`, `L4` `/^IN\d{9}$/`; `IndustryClassificationHierarchyV1`; fail-closed `validateIndustryClassificationHierarchy` (rejects a `Basic_Ind_Code` in `l1`/`l2`/`l3`, bad schema version, malformed codes); additive entity fields `classification`, `irrSectorMapping`, `cinGovernance`, `specialIssuerTreatment`, `w12OverlayVersion` |
| Runtime overlay | `src/identity/d05_w12_overlay.ts` (293 lines) | `D05_W12_OVERLAY_REVISION`; deterministic ISIN/symbol lookups; `verifyD05W12OverlayInvariants` (duplicate ISIN, base-membership, `companyId`/`nseSymbol` parity, duplicate verified CIN, overlay↔non-overlay CIN collision); `applyD05W12Overlay` — **pure and non-mutating**, throws fail-closed on any invariant failure; `getW12OverlaySummary` |
| Overlay data | `src/identity/d05_w12_overlay_data.ts` (4,923 lines, 65 records) | `W12-OVERLAY-2026-12-06-V1`; pins the overlay JSON `3621fead…`, ODR `aced990c…`, deposit `b555fd28…`, PA base `a3219f40…`, PA supplement `b4de7ca2…`, derived MCA CSV `9e081614…`, codebook PDF `8ae58cbd…`, and the six REL-1 IMMUTABLE digests |
| Generator | `scripts/build_w12_governed_overlay.py` | Deterministic generator + `--check` byte-identity verifier over the 9 governed overlay artifacts |

### Runtime behaviour (as implemented, not as intended)

- `applyD05W12Overlay` returns a new array in input order: **2,325 of 2,390** entities are returned unchanged
  **by reference**; the **65** overlay entities are cloned.
- For overlay entities: `cin` is set to `verifiedCin` (omitted for the statutory `BANKBARODA` case), legacy flat
  `sector` is set to the NSE **L2 (`Sector`)** name and legacy flat `industry` to the NSE **L4 (`Basic Industry`)**
  name — so pre-existing flat consumers keep working while the additive four-tier record carries the codes.
- `irrSectorMapping` is written **separately** and never substituted into `L1`–`L4`.
- Absence is preserved as absence: **56** holdings carry `sector: null`, **4** carry explicit `UNCLASSIFIED`,
  **5** carry owner-approved mappings. Nothing is zero-filled or inferred.

## 3. Evidence and verification

| Check | Result | Evidence |
|---|---|---|
| Deterministic generator byte-identity | **OK — 9 artifacts match byte-for-byte** | `python3 scripts/build_w12_governed_overlay.py --check` (executed 2026-12-08) |
| Governed overlay suite | **11/11 pass** (`W12-01…W12-11`) | `tests/w12_governed_overlay.test.ts` |
| Classification contract integrity | **12/12 pass** | `tests/d05_security_master_integrity_semantics.test.ts` |
| `DEP-9` unmeasurable population | **12/12 pass** | `tests/w12_dep9_unmeasurable_sector_population.test.ts` |
| Remediation census | **61/65** corrupted flat `sector`/`industry` pairs remediated; **4/65** (`EPACKPEB`, `INFY`, `RAJOOENG`, `SALASAR`) already matched and were upgraded with full codes + provenance | `W12-L1-L4-CLASSIFICATION-REMEDIATION-REPORT-2026-12-06.md` |
| `D2a`–`D2e` verbatim hierarchy + separate IRR mapping | PASS | overlay test `W12-05` |
| `D3` four Services holdings eligible and explicitly `UNCLASSIFIED` | PASS | overlay test `W12-06` |
| Fail-closed validators (`Basic_Ind_Code` in `l1`/`l2`/`l3`, bad CINs, collisions, unratified sectors) | PASS | overlay test `W12-08` |
| JSON→TS parity, determinism, non-mutation, immutable deposits | PASS | overlay tests `W12-01`, `W12-02` |

## 4. Compatibility with the accepted `DEP-9` Option B disposition

`DEP-9` (Option B, owner decision 2026-12-08) requires holdings without a **measurable** IRR sector to be
reported as a named, disclosed unmeasurable population, with `NULL` and `UNCLASSIFIED` kept **distinct**.

`DEP-2` is compatible by construction, and the compatibility is behavioural rather than documentary:

- the overlay never invents an IRR sector — the 56 undecided holdings stay `null`, the 4 ratified holdings stay
  `UNCLASSIFIED`, and Option B does not require a value to be manufactured for either;
- `irrSectorMapping` is carried separately from `L1`–`L4`, so an `UNCLASSIFIED` IRR concept cannot corrupt the NSE
  hierarchy and vice versa;
- the `DEP-9` reporting denominator is computed downstream from these two distinct states, so `DEP-2` supplies
  exactly the distinction Option B depends on;
- no `DEP-2` file was changed by `DEP-9`, and no `DEP-9` file is changed by this closure.

Verified: `tests/w12_dep9_unmeasurable_sector_population.test.ts` (12/12) and overlay test `W12-06` both pass on
the current `main`.

## 5. Known limitations

1. **`DEP-2` does not decide any sector.** 56 holdings remain `null` and 4 remain `UNCLASSIFIED` by Group-1 ODR
   scope; assigning them is a different decision, not a `DEP-2` residual.
2. **The 4 `UNCLASSIFIED` holdings have no measurable IRR sector.** That is the `DEP-9` subject (reporting) and
   remains a vocabulary/governance question; `DEP-2` neither resolves nor blocks it.
3. **The taxonomy codebook is proprietary.** NSE Indices Ltd. July 2023 (`8ae58cbd…`) requires consent for
   commercial use/redistribution; custody is registered in `DEP-4`, not re-licensed here.
4. **`Basic_Ind_Code` provenance is the owner-supplied overlay.** Five codes are carried with provenance to the
   codebook; the contract validates structure and placement, not publisher truth.
5. **`DEP-2` says nothing about CIN correctness.** The synthetic Wave-3 CINs are `DEP-3` (open); the three
   corrected CINs are `DEP-1` (complete).

## 6. What this record explicitly does not claim

- It does **not** close `DEP-3` (62 synthetic CINs), `DEP-4` (custody), `DEP-6` (ingestion handling), `DEP-8`
  (IRR pin) or `DEP-9`.
- It does **not** claim any valuation, coverage or threshold decision — those belong to the separate
  **valuation methodology** strand, which remains undecided.
- It does **not** reopen `D1`–`D7`, does not edit the frozen ODR, and does not mutate the immutable 2026-11-08
  deposit (`b555fd28…`) or any REL-1 artifact.
- It does **not** assert that the 51/65 ODR diagnosis figure and the 61/65 remediation figure are the same
  measure — they are respectively the ODR's original diagnosis and the remediation report's own census, and both
  are quoted to their own sources.

## 7. Final disposition

**`DEP-2` — `CLOSED` (2026-12-08).** The contract carries independent `L1`–`L4` fields and codes with fail-closed
validation; the runtime overlay applies them non-mutatively with pinned digests; the 65-holding taxonomy has been
remediated and is generator-verifiable byte-for-byte; absence and `UNCLASSIFIED` remain distinct and consistent
with the accepted `DEP-9` Option B disposition. No residual work remains inside `DEP-2`'s scope.

**Pinned by:** `tests/w12_dep2_dep5_closure.test.ts`.
