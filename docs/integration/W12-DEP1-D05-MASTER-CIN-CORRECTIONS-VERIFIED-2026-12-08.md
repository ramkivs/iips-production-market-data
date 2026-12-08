# W12 DEP-1 — D05 master CIN corrections (INFY / RATEGAIN / GRAUWEIL): application verified and recorded

**Status: corrections APPLIED AND VERIFIED at the authoritative runtime master projection; the 2026-11-08 authenticated-universe deposition remains byte-for-byte immutable by standing governance. No bytes were mutated in this record.**
**Date:** 2026-12-08 · **Repository:** `ramkivs/iips-production-market-data` · **Base:** `main` @ `5196d55` (PR #277 merge) · **Mode:** read-only verification + record; no source/test/validation changes; no deposit re-pin.
**Class of this record:** closure/verification record (DEP-6 / DEP-9 precedent), not a re-decision. The controlling acceptance is the ODR.

---

## 1. Authority and acceptance basis (not re-decided here)

| Item | Reference |
|---|---|
| Controlling owner-decision record | `docs/integration/W12-ODR-GROUP1-2026-12-06.md` v1.0 — **RATIFIED — CONTROLLING RECORD** (sha256 `aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f`) |
| Accepted corrections | **D1 / REL-1** `INFY` → `L85110KA1981PLC013115` · **D6b** `GRAUWEIL` → `L74999MH1957PLC010975` (retires `EXEMPT-STRUCT-GRAUWEIL`, `mcaExemptionIsins`) · **D6c** `RATEGAIN` → `L72900DL2012PLC244966` (populates omitted CIN, retires `mcaUnlinkedRescindedIsins`) |
| Deposition act (frozen base) | `AUTH-D05-REPLACEMENT-AUTHENTICATED-UNIVERSE-ACT-2026-11-08-001`, `BATCH-D05-REPLACEMENT-AUTHENTICATED-UNIVERSE-2026-11-08-001` |
| Applying mechanism (ODR DEP-1 wording) | *"via governed overlay/supplement … without mutating immutable `2026-11-08` deposit bytes (`b555fd28…`)"* — see ODR §8, DEP-1 / DEP-7 |
| Applying artifacts | `src/identity/d05_w12_overlay_data.ts` (auto-generated; JSON↔TS parity asserted by test) ← `evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json` (sha256 `3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346`, `W12-OVERLAY-2026-12-06-V1`); superseding PA record `evidence/integration/w12-governed-overlay-2026-12-06/pa_decisions_w12_supplement.json` (sha256 `b4de7ca2824f954057d2bf556a4faa49cbbc41780b6318bb95653cb2abd55431`; base `pa_decisions.json` retained immutable, `a3219f40…`); application code `applyD05W12Overlay` in `src/identity/d05_w12_overlay.ts` |
| Runtime authority | `getGovernedAuthenticatedSecurityMaster()` (`src/identity/governed_fixture_master.ts`) = deposit ⊕ W12 overlay ⊕ BSE listing-date corrections, fail-closed; `getGovernedAuthenticatedSecurityMasterRaw()` is audit-only and keeps the as-deposited values by design |

## 2. The exact master fields and the exact three records

Field: top-level **`cin`** on three entities of the 2,390-record authenticated universe. No other pre-existing deposit field on these records is changed by this correction (probe, §5).

| Record | ISIN | Field | Before (as-deposited `b555fd28…`) | After (runtime projection, the applying layer) | Provenance class |
|---|---|---|---|---|---|
| `EQ_INFY_IN` (Infosys Limited) | `INE009A01021` | `cin` | `L86033MH2008PLC368891` (synthetic Wave-3 MH CIN; conflict preserved as `priorD05Cin`) | **`L85110KA1981PLC013115`** | REL-1 accepted + primary filing corroborated (BSE 45th AGM Notice, 2026-05-28); ODR D1 |
| `EQ_RATEGAIN_IN` (Rategain Travel Technologies Limited) | `INE0CLI01024` | `cin` | **absent** (omitted; `mcaUnlinkedRescindedIsins`) | **`L72900DL2012PLC244966`** | Owner-confirmed 2026-12-06 + primary filing (NSE BRSR FY2025-26, 2026-08-24); ODR D6c |
| `EQ_GRAUWEIL_IN` (Grauer & Weil India Limited) | `INE266D01021` | `cin` | `EXEMPT-STRUCT-GRAUWEIL` (structural exemption placeholder; `mcaExemptionIsins`) | **`L74999MH1957PLC010975`** | Owner-supplied 2026-12-06 + primary filing (BSE FY2025-26 audited results, 2026-05-26); ODR D6b |

Overlay-added (additive, never mutates): `classification` (`IPD_L1_L4_CLASSIFICATION_V1`), `irrSectorMapping`, `cinGovernance` (status, `priorD05Cin`, `d05ConflictDetected/Reason`, filing evidence), `w12OverlayVersion`, `specialIssuerTreatment` — on exactly the 65 overlay entities, no more.

**Pre-existing accepted overlay behavior carried with these records (not authored in this record; preserved verbatim):**
- `EQ_RATEGAIN_IN`: flat `sector`/`industry` `Power` / `Power Generation` → `Information Technology` / `Computers - Software & Consulting` (ODR D6c taxonomy remediation; `classification.priorD05Sector` retains the prior).
- `EQ_GRAUWEIL_IN`: flat `sector`/`industry` `Capital Goods` / `Industrial Products` → `Chemicals` / `Commodity Chemicals` (taxonomy remediation recorded in the same W12 overlay series).
- `EQ_INFY_IN`: flat `sector`/`industry` unchanged (`Information Technology` / `Computers - Software & Consulting`); **`cin` is the ONLY pre-existing field changed** (§5 probe).
- All other 2,387 entities: reference-identical (asserted by `W12-02` non-mutation test).
- REL-1 `EQ_INFY_IN` identity, 6 immutable REL-1 digests, BSE listing map/corporate actions, and the IRR Order-12 handoff bytes (`2274784b…`, `5bf86195…`, `d6bc14d1…`, receipt `e5c81b47…`) are untouched; BANKBARODA statutory exemption remains (no MCA CIN; `IN:EQISIN:INE028A01039`).

## 3. Immutability boundary — what was deliberately NOT done

- **The 2026-11-08 authenticated-universe deposition is unchanged**: `evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json` sha256 `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4` (re-verified 2026-12-08), equal to the manifest pin; `d05_security_master_authenticated_universe_2026-11-08.manifest.json`, the embedded as-deposited mirror `src/identity/d05_authenticated_universe_data.ts` (raw records byte-preserved; `W12-02` asserts `rawInfy.cin === 'L86033MH2008PLC368891'`, `rawRategain.cin === undefined`, `rawGrauweil.cin === 'EXEMPT-STRUCT-GRAUWEIL'`), the legacy wave-1 broad universe (`7f53540b…`), frozen `pa_decisions.json` (`a3219f40…`) and the frozen `derived/arena_mca_identity_bridged.derived.csv` are all untouched.
- No manifest re-pin, no act re-authorization, no regeneration of the overlay; `d05_listing_corrections.ts` SHA-1 pin (`1c6b42483240e59e21fe73f8bb4a5ec26fb75774`) intact.
- No sector/vocabulary change (`Services` still absent from `SECTOR_NAMES`; Option A unapproved), no classification decision, no IRR-side edit, no tracker edit, no installation/provisioning.

Any request to fold these three CINs into the as-deposited bytes would be a **new act** (new checksum, manifest, revision, cross-repo re-pin — invalidating Order-12 acceptance, D6 installation, the IRR receipt and §16.402–16.405 citations) and is explicitly **not** what the ODR or this record authorizes.

## 4. How the corrections reach every consumer (existing mechanism, re-verified)

`registerEntity()` receives the post-overlay entities, so the `cin → companyId` mapping store sees the corrected values: `L85110KA1981PLC013115` → `EQ_INFY_IN` (synthetic `L86033MH2008PLC368891` **no longer resolves**), `L72900DL2012PLC244966` → `EQ_RATEGAIN_IN`, `L74999MH1957PLC010975` → `EQ_GRAUWEIL_IN` (`EXEMPT-STRUCT-GRAUWEIL` **no longer resolves**). Consumers routing through `getGovernedAuthenticatedSecurityMaster()` (shell SM-05, object resolver, portfolio-ui, IRR export mapping IPD-IRR-IDENTITY-EXPORT-MAPPING-2) observe the corrected values; the raw audit projection alone shows as-deposited values.

## 5. Validation (2026-12-08, this repository, base `5196d55`)

Deep before/after probe (as-deposited vs runtime projection), exact output:

```
EQ_INFY_IN
  raw (as-deposited) cin   : "L86033MH2008PLC368891"
  runtime-projection cin   : "L85110KA1981PLC013115"
  changed pre-existing keys: ["cin"]
  keys added by overlay    : ["classification","irrSectorMapping","cinGovernance","w12OverlayVersion","specialIssuerTreatment"]
  sector (raw -> proj)     : "Information Technology" -> "Information Technology"
EQ_RATEGAIN_IN
  raw (as-deposited) cin   : null
  runtime-projection cin   : "L72900DL2012PLC244966"
  changed pre-existing keys: ["industry","sector"]   (accepted D6c taxonomy remediation, carried)
  keys added by overlay    : ["classification","irrSectorMapping","cinGovernance","w12OverlayVersion","specialIssuerTreatment","cin"]
EQ_GRAUWEIL_IN
  raw (as-deposited) cin   : "EXEMPT-STRUCT-GRAUWEIL"
  runtime-projection cin   : "L74999MH1957PLC010975"
  changed pre-existing keys: ["cin","industry","sector"] (accepted overlay remediation, carried)
  keys added by overlay    : ["classification","irrSectorMapping","cinGovernance","w12OverlayVersion","specialIssuerTreatment"]
deposit json sha256        : b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4
entities outside the 3 accepted CIN corrections: 2387
```

Focused identity/master suites (compiled `dist/`, `node --test`):

| Suite | Result |
|---|---|
| `w12_governed_overlay.test.js` (11 tests — incl. W12-02 parity/determinism/non-mutation & deposit SHA pin `b555fd28…`, W12-03 INFY/REL-1, W12-04 D6b/D6c, export↔overlay W12-11) | **11/11 pass** |
| `d05_security_master_integrity_semantics.test.js` (SMI — corpus byte-identical to deposition) | pass |
| `d05_browser_runtime_hydration.test.js` (HYDRATION-01 deposition SHA; 2,390 hydration) | pass |
| `shell_security_master_surface.test.js` (SM-05 renders `L85110KA1981PLC013115`) | pass |
| `w12_askautoltd_bse_listing_date.test.js` | pass |
| `d05_aiil_identity_reconciliation.test.js` | pass |
| **Subtotal (this selection)** | **54/54 pass, 0 fail** |

Full suite: `npm test` (guarded runner, compiled tests; **2,945 tests executed**) reported **1 failure**: `CAP-02 B-1R public entry and manifest conformance` — **environmental, unrelated to D05/CIN**: this sandbox installed with `--ignore-scripts`, so the `dist/package/*` package artifacts (`prepare` script) were absent; `npm run build:portfolio-ui-package && npm run build:pit-package && npm run build:dhan-package` then `node --test dist/tests/cap02_pit_d114_package.test.js` → **26/26 pass**. No failure touches D05 CIN, the overlay, identity, or classification.

`tsc` clean (`npm run build:tsc`, exit 0; build-identity `commit=5196d55… dirty=false`). Frontend gates not re-run locally (sandbox install constraint); project CI is the gate-of-record — unchanged by this docs-only record.

## 6. What this record asserts — and what it does not

**Asserts:** the three previously accepted D05 master CIN corrections (ODR D1/D6b/D6c) are in effect at the applying layer of the authoritative master; the as-deposited corpus is byte-identical to its governed deposition; 0 unintended changes (probe §5; `2387` other entities untouched; raw mirrors preserved).

**Does NOT assert / does not do:** no acceptance of any other W12 decision; DEP-1's ODR dependency text is **not** rewritten (this record references it); no new `PA` authority; no re-issue of the overlay; `primaryFilingPdfSha256` remains `null` for the 65 (65/65 local PDF custody gap — open, DEP-4); RATEGAIN/GRAUWEIL classification questions are unchanged (classification remains as pinned by the overlay; DEP-2 now closed — see §7; DEP-3 open); IRR consumption pins remain valid because `b555fd28…` is unchanged.

## 7. Remaining W12 dependencies (status re-verified 2026-12-08 against the merged records; IPD-owned unless noted)

**Closed since the base record (verified 2026-12-08 against merged, authoritative records):**

- **DEP-2 — COMPLETE (IPD PR #269).** IPD PR #269 (merged 2026-12-07T17:40:53Z; merge commit `ade54a3e5fae883103362b3bbcd49df27a8b9610`; title *"W12 Order-8: Mapping-2, governed supplements, 65-holding identity handoff & IRR preflight"*) merged the W12 governed overlay publication commit `c9610856…` (18-file verified W12 governed overlay + ODR v1.0), the extended instrument-master contract `src/contracts/d05_security_master.ts` (carrying `IPD_L1_L4_CLASSIFICATION_V1` — independent L1–L4 classification fields + codes, decision `D4`), the overlay data (`d05_w12_overlay_data.ts`; 65/65 records with remediated D05 taxonomy across the 65 incl. RATEGAIN and GRAUWEIL), the supplements and the handoff tooling. The overlay suites in this repository pin the contract schema, codebook invariants, byte parity and non-mutation. This closes DEP-2 as recorded; it does not re-open the DEP-1 deposit-immutability boundary.
- **DEP-9 — COMPLETE across both repositories (IPD PR #276; IRR PR #714).** IPD PR #276 (merged 2026-12-08T09:14:33Z; merge commit `2acc77571c79585e0b83b643136d290940ec31cb`; title *"docs(w12): DEP-9 COMPLETE across both repositories — verified IRR merge (#714 / fef7fc8e)"*) records the IRR half as `IMPLEMENTED AND MERGED` at IRR `fef7fc8e2d332e460455e595aad7c11486a8026a` (IRR PR #714, merged 2026-12-08T08:49:44Z; verified against IRR's authoritative `main` — compare `fef7fc8e...main` → identical); post-merge CI green (typecheck/tests/build success; Windows runner success); DEP-9 suite 19/19; DEP-6 pins 10/10; read-path 43/43; roster lint 19/0. Scope is exactly the **Option B** record: the unmeasurable sector population is admitted and reported with an **explicit denominator** (never zero-filled), `NULL` and `UNCLASSIFIED` are kept distinct and disclosed, measurable coverage semantics are unchanged, and the 13-sector vocabulary remains frozen (`Services` absent). **Option A (vocabulary expansion) was not approved and is not a prerequisite of Option B; no vocabulary change was made.** This DEP-9 completion does not decide valuation D1–D3 and does not reclassify any holding.
- **The four `D3` holdings — owner-ratified `UNCLASSIFIED`; the original classification decision is made.** ECOSMOBLTY (`EQ_ECOSMOBLTY_IN`), GATEWAY (`EQ_GATEWAY_IN`), GPPL (`EQ_GPPL_IN`) and IGIL (`EQ_IGIL_IN`) were explicitly ratified `UNCLASSIFIED` per the controlling ODR Group 1 (RATIFIED — CONTROLLING RECORD) §3/§4, owner decision 2026-12-06; they are first-class identity citizens, never removed, and remain in the 65-holding denominator. The captured NSE L1–L4 chains (IN09 `Services` …, codebook-consistent) are master evidence preserved separately and never collapsed into the IRR sector; IPD PR #272 (`78b60b9`, merged 2026-12-08T04:42:24Z) recorded the classification content as CONFIRMED custody-wise (12 raw bodies byte-identical, verifier 104/104, integrity PASS, identity PASS, **transport provenance PARTIAL**) and changed no classification value. DEP-6 ingestion handling and the DEP-9 Option B reporting path are merged. Their status is **decided**: they stand `UNCLASSIFIED`, remain unmeasurable and disclosed; no reclassification act has been proposed or authorized, and Option A is not approved.

**Still outstanding (status verified 2026-12-08 in both repositories):**

1. **W12 classification governance — the 55 `null`-sector rows (separate matter from the four ratified `UNCLASSIFIED`).** The governed classification process for the 55 rows (sector supplement `e01f2974…` is a census, not an assignment source) remains unratified; the owner act is outstanding; these rows remain disclosed as unmeasurable; W12 coverage re-measurement and any sector-based engine use remain blocked for them — **open**.
2. **DEP-3** — 62 remaining synthetic Wave-3 `L#####MH####PLC######` CINs in the D05 master outside the 65 overlay entities (incl. `ZENSARTECH`; `BANKBARODA` carries no MCA CIN; `U*`-prefix set); separate primary-filing/MCA scope; derived CSV not blindly promotable — **open** (no merged record or custody artifact found in this repository).
3. **DEP-4** — local custody/SHA-256 registration of the CIN + taxonomy evidence artifacts (MCA V3 `company_master_data` still not custodied; `primaryFilingPdfSha256: null` for all 65) — **open**.
4. **DEP-8** — IRR frontend IPD pin: `frontend/package.json` still carries `github:ramkivs/iips-production-market-data#0071980f8d35406ea6388edd413bde597fd65dde` (verified 2026-12-08; unchanged and now further behind IPD `main` `5196d55`) — **open**, IRR-side.
5. **W12 valuation D1–D3 / θM** — remain **UNDECIDED** (IRR tracker §§16.343–16.405; W05/W06 actuals pending B02 host access; W20 gate BLOCKED / NOT ACCEPTED) — **open**.
6. **D7** (integration contract §5 — broker-export 68-row vs rev-4 65-holding delta; owner to reconcile the artifact of record) — **open**; no closure record found in either repository.
7. **Symbol-path permissive-fallback** owner decision (W12 Order-7/8 residual; the legacy silent same-symbol fallback retained deliberately and test-pinned) — owner act recommended before runtime go-live — **open**, IRR-side.
8. **PA supplement custody** — base `pa_decisions.json` stays frozen; `pa_decisions_w12_supplement.json` stands (retains GEEKAYWIRE exclusion; retires GRAUWEIL `mcaExemptionIsins` and RATEGAIN `mcaUnlinkedRescindedIsins`; preserves BANKBARODA + INFY REL-1; sha256 `b4de7ca2824f954057d2bf556a4faa49cbbc41780b6318bb95653cb2abd55431`); any further re-issue requires its own authorization — **retained**.
