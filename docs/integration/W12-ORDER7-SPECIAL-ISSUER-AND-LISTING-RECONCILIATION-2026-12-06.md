# W12 Order 7 — IPD Special Issuer & Listing Treatment Reconciliation

- **Workstream:** W12 Order 7 (IPD side)
- **Date:** `2026-12-06`
- **Repository / Branch:** `ramkivs/iips-production-market-data` (`arena/27be6d6d-iips-production-market-data`)
- **Audited IPD Base Commit:** `88d0a2afdf7e34b3126a94796cbe486570c3b8a8` *(Orders 5 & 6; parent `c9610856182cdff50a1d0d0b945947d33f7bfadb`)*
- **Audited IRR Commit (read-only):** `50c50365359080895a03b8cb1adb2e51127ba603` (`ramkivs/iips-review-recovered`, branch `arena/89059f91-iips-review-recovered`)
- **Controlling ODR:** `docs/integration/W12-ODR-GROUP1-2026-12-06.md` (`v1.0`, SHA-256 `aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f`, **immutable**)
- **Mapping-2 Contract:** `docs/integration/W12-W04-MAPPING-2-AND-DELIVERY-SCOPE-CONTRACT-2026-12-06.md`

---

## 1. Executive Reconciliation Summary

Cross-checking all 65 holdings emitted by `buildIrrIdentitySources()` (`IPD-IRR-IDENTITY-EXPORT-MAPPING-2`, `PORTFOLIO_SUBSET`) against IRR's `docs/integration/W12-ELIGIBLE-ROSTER-PROPOSED-2026-12-06.json` (`50c50365359080895a03b8cb1adb2e51127ba603`) shows:

- **Core identity & sector parity:** **`0` / `65` core field diffs** across `issuerId`, `legalName`, `cin`, `equityIsin`, `issuerKeyBasis`, `sector`, `subSegment`, and `foreignIssuer` *(status differs intentionally: IPD W04 emits `ELIGIBLE` for staging/loader compatibility vs IRR proposal `PROPOSED` prior to Order 12 acceptance)*.
- **Issuer keying counts:** `64` `CIN` (`63` `L`-prefix + `1` pre-listing `U`-prefix `JPL`) + `1` `EQUITY_ISIN` (`BANKBARODA`).
- **Sector counts:** `4` `Consumer`, `1` `Auto`, `1` `Technology` (`INFY`, `REL-1`), `4` `UNCLASSIFIED` (`D3`), `55` `null` *(all six Order 7 special issuers carry `sector: null`, `NOT_DECIDED_IN_GROUP1_ODR`)*.
- **Supplement provenance & manifest integrity:** All 6 `artifacts` and 6 `immutableInputs` in `evidence/integration/w12-governed-overlay-2026-12-06/manifest.json` match on-disk bytes (`SHA-256` + `byteLength`). None of the three supplements embed a top-level `"sha256"` field (CLI enforces rejection with exit code `64`).
- **Artifact digest stability preserved:** `w12_governed_overlay_65.json` (`3621fead...`), all three supplements, `pa_decisions_w12_supplement.json` (`b4de7ca2...`), `manifest.json` (`e6107b59...`), and `src/identity/d05_w12_overlay_data.ts` (`3c151be0...`) remain **byte-identical** so IRR `50c50365`'s pinned `OVERLAY_SHA256` (`w12EligibleRosterProposal.test.ts:197`) is not needlessly invalidated.

---

## 2. Supplement Provenance & Manifest Verification

| Artifact (`evidence/integration/w12-governed-overlay-2026-12-06/...` or repo path) | Entries / Records | Bytes | SHA-256 | Embedded Provenance Keys | Manifest Match |
|---|---:|---:|---|---|---|
| `w12_governed_overlay_65.json` | 65 | 251,448 | `3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346` | `controllingOdrSha256: aced990c...` | **EXACT** |
| `w12_irr_issuer_key_supplement_v1.json` | 64 | 21,736 | `8546bd8fd8cd4b916b38eaae4893315cb630b74a683d901bc8bf39af429b70bb` | `sourceOverlaySha256: 3621fead...`, `controllingOdrSha256: aced990c...`, `excludedStatutoryIsins: ["INE028A01039"]`, `preListingUPrefixIsins: ["INE0BJO01010"]` *(no top-level `"sha256"`)* | **EXACT** |
| `w12_irr_issuer_key_supplement_odr3_v1.json` | 3 | 1,400 | `c0c6607ae01fbe88586e3c73033d98f41f6fd47fde85a88f96548e2c29513fd5` | `sourceOverlaySha256: 3621fead...`, `controllingOdrSha256: aced990c...` *(no top-level `"sha256"`)* | **EXACT** |
| `w12_irr_sector_mapping_supplement_v1.json` | 65 | 22,099 | `e01f297433c7c740251a8a20bad0dc14ceeb0e366a8a330fb5cc8c155e714f76` | `sourceOverlaySha256: 3621fead...`, `controllingOdrSha256: aced990c...`, `rel1EligibleRosterSha256: f38334a4...` *(no top-level `"sha256"`)* | **EXACT** |
| `pa_decisions_w12_supplement.json` | — | 2,572 | `b4de7ca2824f954057d2bf556a4faa49cbbc41780b6318bb95653cb2abd55431` | Superseding PA-flag records (`D5`, `D6a`, `D6b`, `D6c`, `BANKBARODA`, `INFY`) | **EXACT** |
| `src/identity/d05_w12_overlay_data.ts` | 65 | 240,604 | `3c151be0572e0d776ead0b68dcfd4f52f0ffd7fcb87acd88dd9f324d09db2555` | Parity module generated alongside overlay JSON | **EXACT** |
| `manifest.json` | 6 artifacts / 6 inputs | 3,757 | `e6107b59c761b67bff145c1b15cb03b8ec0524aed85feb859ed3d94050868707` | Self-consistent index | **EXACT** |

> **Cross-repo provenance lag (IRR `50c50365`):** IRR `50c50365` reconciled against IPD commit `c9610856182cdff50a1d0d0b945947d33f7bfadb` *(prior to `88d0a2af` replacing top-level `"sha256"` with `"sourceOverlaySha256"` and adding the sector supplement)*. Consequently, IRR's W12 docs and proposal still cite legacy digests (`67660058...`, `122d9a13...`, `manifest.json` `95451d45...`) and omit `w12_irr_sector_mapping_supplement_v1.json` (`e01f2974...`). Core `w12_governed_overlay_65.json` (`3621fead...`) and ODR (`aced990c...`) digests already match byte-for-byte.

---

## 3. Issuer-by-Issuer Reconciliation (Six Target Issuers)

| Symbol (ISIN) | ODR Ref | Base D05 CIN / PA Flag | Derived CSV | Governed CIN & Key | Local SHA-256 Custody | Supplements (`64` / `odr3` / `sector`) | NSE `effectiveFrom` & P7 Venues | W04 Exported `listingId` & `issuerId` | IRR `50c50365` Roster & W15 Runtime |
|---|---|---|---|---|---|---|---|---|---|
| **`ASKAUTOLTD`** (`INE491J01022`) | `D5` | `L96396MH1989PLC942269` *(synthetic)* / none | `L34300DL1988PLC030342` *(match)* | `L34300DL1988PLC030342` (`IN:CIN`) | `pdf: null` (BSE filing `2026-11-09` URL) | In `64` / not in `odr3` / `null` | `2023-11-15`; NSE `EQ` (`20152`, `ISIN:INE491J01022:EQ`) & BSE `B` (`544022`, `ISIN:INE491J01022:B`) | `IN:NSE:ASKAUTOLTD:EQ:EQUITY` · `IN:CIN:L34300DL1988PLC030342` | Roster core fields match; **W15 runtime `AMBIGUOUS_LISTING`** (`series: "B"` vs `EQ`) |
| **`GEEKAYWIRE`** (`INE669X01032`) | `D6a` | `L98056MH2000PLC871235` *(synthetic)* / `bseExclusionIsins` *(retained)* | `L63000TG1989PLC010271` *(match)* | `L63000TG1989PLC010271` (`IN:CIN`) | `pdf: null` (NSE Reg 30 `2025-09-15` URL) | In `64` / not in `odr3` / `null` | `2020-03-06`; **NSE-only** `EQ` (`17922`); D05 `bseScripCode: "UNLISTED-BSE"` | `IN:NSE:GEEKAYWIRE:EQ:EQUITY` · `IN:CIN:L63000TG1989PLC010271` | Roster core fields match; W15 runtime `RESOLVED` |
| **`GRAUWEIL`** (`INE266D01021`) | `D6b` | `EXEMPT-STRUCT-GRAUWEIL` / `mcaExemptionIsins` *(retired via PA supp)* | `EXEMPT-STRUCT-GRAUWEIL` *(rejected placeholder)* | `L74999MH1957PLC010975` (`IN:CIN`) | **ODR SHA-256 `aced990c...`** *(owner-supplied; BSE FY26 `2026-05-26` URL; `pdf: null`)* | In `64` / **in `odr3`** / `null` | `2026-04-20` *(NSE `Permitted to trade`)*; NSE `EQ` (`5200`) & primary BSE `B` (`505710`) | `IN:NSE:GRAUWEIL:EQ:EQUITY` · `IN:CIN:L74999MH1957PLC010975` | Roster core fields match; W15 runtime `RESOLVED` *(fails `STALE_REFERENCE` if `asOf < 2026-04-20`)* |
| **`RATEGAIN`** (`INE0CLI01024`) | `D6c` | `null` *(omitted)* / `mcaUnlinkedRescindedIsins` *(retired via PA supp)* | `L72900DL2012PLC244966` *(match)* | `L72900DL2012PLC244966` (`IN:CIN`) | **ODR SHA-256 `aced990c...`** *(owner-confirmed; NSE BRSR `2026-08-24` URL; `pdf: null`)* | In `64` / **in `odr3`** / `null` | `2021-12-17`; NSE `EQ` (`7177`) & BSE `A` (`543417`) | `IN:NSE:RATEGAIN:EQ:EQUITY` · `IN:CIN:L72900DL2012PLC244966` | Roster core fields match; W15 runtime `RESOLVED` |
| **`BANKBARODA`** (`INE028A01039`) | Statutory exemption | `L98097MH2016PLC861113` *(erroneous synthetic; cleared in overlay)* / none | *blank* *(match)* | `null` (**`IN:EQISIN:INE028A01039`**; *Banking Companies Act, 1970*, RBI `BOM.6`) | `pdf: null` (BSE PPM `2022-08-17` URL) | **Excluded** from `64` (`excludedStatutoryIsins`) & `odr3` / `null` | `1997-02-19`; NSE `EQ` (`4668`) & BSE `A` (`532134`) | `IN:NSE:BANKBARODA:EQ:EQUITY` · `IN:EQISIN:INE028A01039` | Roster core fields match; W15 runtime `RESOLVED` |
| **`JPL`** (`INE0BJO01010`) | Pre-listing `U`-prefix | `L94113MH2015PLC700192` *(synthetic)* / none | `U72900GJ2019PLC110816` *(match)* | `U72900GJ2019PLC110816` (`IN:CIN`, `L` **not** inferred) | `pdf: null` (NSE Q2 FY27 post-IPO `2026-10-30` URL) | In `64` (`preListingUPrefixIsins`) / not in `odr3` / `null` | `2026-10-28` *(IPO listing date)*; NSE `EQ` (`766830`) & BSE `A` (`545004`) | `IN:NSE:JPL:EQ:EQUITY` · `IN:CIN:U72900GJ2019PLC110816` | Roster core fields match; W15 runtime `RESOLVED` *(fails `STALE_REFERENCE` if `asOf < 2026-10-28`)* |

*(Note: `INFY` `INE009A01021` `REL-1` preservation `L85110KA1981PLC013115` and its 6 immutable `REL-1-INFOSYS-2026-11-06` digests remain untouched and enforced by `W12-03`.)*

---

## 4. Coordinated Cross-Repo Incompatibilities & Nuances

1. **`ASKAUTOLTD` (`D5`) — Runtime `AMBIGUOUS_LISTING` (`MULTIPLE_SECURITIES_SHARE_LISTING`) [HIGH — blocks 65/65 holding resolution, not W04 source-bundle validation]:**
   - In IRR `evidence/w15-candidate-o1-roster-impact-2026-11-27/resolver-input-65.json` (`holdingIndex: 5`), broker intake supplies `series: "B"` and `securityIdentity: { securityId: "ISIN:INE491J01022:B", isin: "INE491J01022", series: "B", isinAuthority: "NON_AUTHORITATIVE" }` *(BSE group `B`, scrip `544022`)*.
   - In IRR `iips-platform/src/investment/identity/resolver.ts:323–337`, filtering the NSE-`EQ`-only `listing-map.json` by `entry.series === input.series` yields `[]`, failing with `AMBIGUOUS_LISTING` / `MULTIPLE_SECURITIES_SHARE_LISTING` (`assessable: false`) — the sole unresolved row out of 65 (`64 RESOLVED`, `1 AMBIGUOUS_LISTING`).
   - IPD **cannot** emit a `:B` listing under `IIPS_INVESTMENT_IDENTITY_V1`: IRR `contracts/ids.ts:205` restricts `LISTING_SERIES` to `['EQ', 'BE', 'BZ', 'N1', 'W1', 'SM', 'IT', 'MT']` (`sources.ts:532–535` rejects `'B'` with `INVALID_LISTING_SERIES`), and D05 lacks BSE listing dates.
   - **Coordinated fix owner (IRR):** Preserve `ISIN:INE491J01022:B` verbatim in broker lineage per ODR `D5` while applying an explicit, governed `D5` observation-mapping / discrepancy rule to bind against `IN:NSE:ASKAUTOLTD:EQ:EQUITY` without weakening `resolver.ts` for arbitrary series mismatches.
   - **Minor string-prefix discrepancy:** ODR `D5`, IPD overlay/P7/PA-supplement, W15 `resolver-input-65.json`, and IRR `d114Projection.ts:57–69` all use canonical 3-segment **`ISIN:INE491J01022:B`**, whereas IRR `W12-ELIGIBLE-ROSTER-PROPOSED-2026-12-06.json` `symbolSeriesLineage.brokerReportedSecurityId` uses **`INE491J01022:B`** (missing `ISIN:` prefix).

2. **`GRAUWEIL` (`D6b`) — `effectiveFrom: 2026-04-20`, `Permitted to trade`, and Overlay Field Semantics [MEDIUM — date/exchange boundary only]:**
   - `asOf < 2026-04-20` or `exchange: "BSE"` fails `STALE_REFERENCE` (`LISTING_NOT_YET_EFFECTIVE`) or `AMBIGUOUS_LISTING` in IRR `resolver.ts:348–352, 377–393, 400–408`. `asOf >= 2026-04-20` on NSE `EQ` resolves cleanly.
   - IRR `listing-map.json` carries no field distinguishing NSE `Permitted to trade` from full NSE `Listed` (retained in IPD overlay `classification.nseListingStatusOnQuote` and `specialIssuerTreatment.nseListingStatus`).
   - In IPD `w12_governed_overlay_65.json`, `GRAUWEIL.specialIssuerTreatment.authoritativeExchange: "BSE"` records its **primary listing venue** (`505710`, BSE group `B`), whereas `authoritativeSeries: "EQ"` and `authoritativeListingId: "IN:NSE:GRAUWEIL:EQ:EQUITY"` identify the **exported NSE trading listing**. Clarified in `SpecialIssuerTreatmentV1` JSDoc (`src/contracts/d05_security_master.ts`) while keeping `w12_governed_overlay_65.json` SHA-256 `3621fead...` unchanged.

3. **`JPL` — Pre-Listing `U`-Prefix Accepted Today; Future `U`→`L` Transition Requires Lifecycle Plan [LOW today / MEDIUM on future MCA update]:**
   - Both IPD and IRR `ids.ts:127` (`^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$`) accept `U72900GJ2019PLC110816`.
   - When MCA eventually publishes `L72900GJ2019PLC110816`, `issuerId` transitions from `IN:CIN:U72900GJ2019PLC110816` to `IN:CIN:L72900GJ2019PLC110816`. Neither IRR `corporate-actions.json` nor `provision.ts` supports an issuer-key rename/alias: merging old and new rosters fails `ISSUER_KEY_CONFLICT` (`sources.ts:320`), and persisted observations carrying the old `U`-prefix fail `resolver.ts:260–269`. Transition will require coordinated full-directory replacement + historical key migration once an official filing or MCA master publishes the `L`-prefix CIN.
   - `asOf < 2026-10-28` returns `STALE_REFERENCE` (`LISTING_NOT_YET_EFFECTIVE`).
   - Minor metadata note: `JPL.specialIssuerTreatment` omits optional `bseScripCode`; base D05 entity `EQ_JPL_IN` carries `"bseScripCode": "545004"` (`w12_governed_overlay_65.json` kept byte-identical to preserve `3621fead...`).

4. **`BANKBARODA` — Asymmetric `issuer.cin === null` Guard in IRR `resolver.ts:260` [LOW — defense-in-depth]:**
   - Keying `IN:EQISIN:INE028A01039` (`cin: null`, `issuerKeyBasis: "EQUITY_ISIN"`) is accepted by IRR `sources.ts:306–315`.
   - However, `resolver.ts:260` checks `if (input.cin !== null && issuer.cin !== null && input.cin !== issuer.cin)`: if an upstream producer erroneously supplies raw base D05's synthetic CIN `L98097MH2016PLC861113`, IRR does **not** reject it with `ISSUER_KEY_CONFLICT` *(unlike IPD's overlaid `SecurityMaster`, which deletes `cin` and throws on `CIN` lookup of `L98097MH2016PLC861113`)*.

5. **Minor Label & Repository-Wide Incompatibilities:**
   - **`RATEGAIN` vs `GRAUWEIL` tag wording in IRR `50c50365`:** IRR labels `RATEGAIN` `CIN_OWNER_SUPPLIED_2026-12-06` and `GRAUWEIL` `CIN_OWNER_CONFIRMED_2026-12-06` *(reversed relative to ODR `D6b` owner-supplied / `D6c` owner-confirmed wording; CINs and `issuerId`s are identical)*.
   - **Status `PROPOSED` vs `ELIGIBLE`:** IRR `sources.ts:327–331` accepts only `ELIGIBLE | EXCLUDED` (rejects `PROPOSED`). W04 exports `ELIGIBLE` / `ASSESSABLE` for staging only until owner acceptance (Order 12).
   - **Sectors `null` & `UNCLASSIFIED`:** IRR `sources.ts:342` coerces `null` → `'UNCLASSIFIED'` in memory; downstream `sectorValidation.ts` / `lint-roster-sectors.ts` still reject all 59 non-mapped rows (including all 6 Order 7 issuers) until subsequent ODR sector ratification rounds.
   - **Un-overlaid D05 synthetic CIN hazard:** Producers must read `cin` from `getGovernedAuthenticatedSecurityMaster()` (never raw `d05_authenticated_universe_data.ts`), else `62` CIN-keyed holdings plus `GRAUWEIL` (`EXEMPT-STRUCT-GRAUWEIL`) fail `ISSUER_KEY_CONFLICT` in IRR `resolver.ts:260`.

---

## 5. IPD Contract Hardening Implemented in Order 7

1. **`src/contracts/d05_security_master.ts`:**
   - Clarified JSDoc on `SpecialIssuerTreatmentV1` (`authoritativeExchange`, `authoritativeSeries`, `authoritativeListingId`, `bseScripCode`) explaining `GRAUWEIL`'s primary-exchange (`BSE` `505710`) vs exported NSE trading listing (`IN:NSE:GRAUWEIL:EQ:EQUITY`) semantics.
   - Added fail-closed `specialIssuerTreatment` validation inside `validateW12OverlayRecord()` covering `isEligibilityFailure === false`, non-empty `note`, `nseListingStatus` parity with `classification.nseListingStatusOnQuote`, canonical `authoritativeListingId` grammar/symbol/series agreement, and code-specific invariants for all 7 treatment codes (`D5`, `D6a`, `D6b`, `D6c`, `REL-1 INFY`, `BANKBARODA`, `JPL`). Remains browser-safe (zero `node:` imports).
2. **`src/identity/irr_identity_source_export.ts`:**
   - Added optional `excludedStatutoryIsins` and `preListingUPrefixIsins` fields on `IssuerKeySupplementInput` and fail-closed cross-checks in `parseSupplement()`:
     - Refuses (`SUPPLEMENT_ENTRY_INVALID`) if any ISIN declared in `excludedStatutoryIsins` (e.g. `BANKBARODA` `INE028A01039`) is also assigned a CIN in `entries`.
     - Refuses (`SUPPLEMENT_ENTRY_INVALID`) if any ISIN declared in `preListingUPrefixIsins` (e.g. `JPL` `INE0BJO01010`) is missing from `entries` or does not carry a verbatim `U`-prefix CIN.
     - Refuses (`SUPPLEMENT_MALFORMED`) on non-array, invalid, duplicate, or overlapping declarations.
   - Preserves **100% byte-identical** `MAPPING-1` and `MAPPING-2` output files and report schemas.
3. **Focused Tests:** `W12-10` (`tests/w12_governed_overlay.test.ts`) and `IIX-74` (`tests/irr_identity_source_export.test.ts`).
