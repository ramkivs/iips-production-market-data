# W12 — W04 Export Mapping-2, Supplement Hash-Field Remediation, and Delivery-Scope Contract

| Field | Value |
|---|---|
| **Document ID** | `W12-W04-MAPPING-2-AND-DELIVERY-SCOPE-CONTRACT-2026-12-06` |
| **Date** | `2026-12-06` |
| **Repository** | `ramkivs/iips-production-market-data` (`IPD`) |
| **Workstream** | W12 Orders 5 & 6 (IPD-side W04 exporter & contract updates) |
| **Controlling ODR** | `docs/integration/W12-ODR-GROUP1-2026-12-06.md` (`v1.0`, SHA-256 `aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f`) — **IMMUTABLE** |
| **Overlay Base** | `evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json` (`3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346`) — **UNCHANGED** |
| **Immutable D05 Base** | `evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json` (`2,390` records, SHA-256 `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4`) — **NOT MUTATED** |
| **IRR Target Contract** | `IIPS_INVESTMENT_IDENTITY_V1` (verified against `ramkivs/iips-review-recovered` `arena/89059f91-iips-review-recovered` @ `67d775a2fce01c7ac608c9b5b503a969c7539194`) |
| **Status** | Active IPD contract specification — **does NOT generate, ratify, or install a three-file identity handoff** (those remain separate downstream W12 Orders 8–13) |

---

## 1. Additive Mapping Version: `IPD-IRR-IDENTITY-EXPORT-MAPPING-2`

`IPD-IRR-IDENTITY-EXPORT-MAPPING-1` remains the default when `mappingVersion` is omitted, producing **byte-identical** `eligible-roster.json`, `listing-map.json`, `corporate-actions.json`, and `IPD_IRR_IDENTITY_SOURCE_EXPORT_V1` reports (`sector: "UNCLASSIFIED"`, all `2,388` exportable NSE `EQ` records, `EXPORT_LIMITATIONS`).

`IPD-IRR-IDENTITY-EXPORT-MAPPING-2` is strictly **additive** and opt-in (`mappingVersion: "IPD-IRR-IDENTITY-EXPORT-MAPPING-2"` / CLI `--mapping-version IPD-IRR-IDENTITY-EXPORT-MAPPING-2`). Supplying `sectorMappingSupplement`, `deliveryScope: "PORTFOLIO_SUBSET"`, or `scopeIsins` under `MAPPING-1` is **refused fail-closed** (`MAPPING_2_REQUIRED`).

### Schema Purity & Taxonomy Separation
- Produced `eligible-roster.json` remains pure **`IIPS_INVESTMENT_IDENTITY_V1`** with the exact 10 canonical issuer fields (`issuerId`, `legalName`, `cin`, `equityIsin`, `issuerKeyBasis`, `sector`, `subSegment`, `status`, `statusReason`, `foreignIssuer`).
- **Strict decoupling from NSE L1–L4 classification:** `IPD_L1_L4_CLASSIFICATION_V1` (NSE Indices Macro-Economic Sector / Sector / Industry / Basic Industry) and P04 flat `sector`/`industry` are **never** emitted into `eligible-roster.json` and **never** auto-mapped into IRR's closed 13-value `SECTOR_NAMES` vocabulary (`IRR_CANONICAL_SECTOR_NAMES`). For example, `SIYSIL` retains NSE L2 `Textiles` (`IN0203`) in IPD's security master while emitting consumer IRR `sector: "Consumer"` only via the governed supplement (`D2a`).
- Standing limitation `SECTOR_UNCLASSIFIED` is replaced in Mapping 2 (`EXPORT_LIMITATIONS_MAPPING_2`) with **`SECTOR_MAPPING_PARTIAL`**, documenting that only governed supplement decisions emit canonical sectors or explicit `"UNCLASSIFIED"`, while undecided issuers emit JSON `null`.

---

## 2. Governed Sector-Mapping Supplement (`IPD_IRR_SECTOR_MAPPING_SUPPLEMENT_V1`)

Generated deterministically by `scripts/build_w12_governed_overlay.py` to:
- `evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_sector_mapping_supplement_v1.json` (22,099 bytes, SHA-256 `e01f297433c7c740251a8a20bad0dc14ceeb0e366a8a330fb5cc8c155e714f76`)

### Allowed `basis` Values & Fail-Closed Validation
| `basis` | Allowed `sector` value | Purpose |
|---|---|---|
| `OWNER_APPROVED_MAPPING` | Exact case-sensitive member of 13 `IRR_CANONICAL_SECTOR_NAMES` | Owner-ratified consumer mapping (`W12-ODR-GROUP1-2026-12-06` `D2a`–`D2e`) |
| `REL1_ACCEPTED_PRESERVED` | Exact case-sensitive member of 13 `IRR_CANONICAL_SECTOR_NAMES` | Prior accepted real-issuer bundle preservation (`REL-1-INFOSYS-2026-11-06`) |
| `OWNER_APPROVED_UNCLASSIFIED` | `"UNCLASSIFIED"` only | Owner-ratified explicit `UNCLASSIFIED` (`D3` Services; issuer stays `ELIGIBLE`) |
| `UNDECIDED_NULL` | `null` only | Undecided in Group-1 ODR; distinct from explicit `"UNCLASSIFIED"` |

Any off-vocabulary string, lowercase variant (e.g. `"consumer"`), NSE tier label (e.g. `"Textiles"`, `"Consumer Discretionary"`), wrong `basis`/`sector` pairing, missing `sourceRef`, duplicate ISIN, or ISIN outside the selected export set refuses the entire run (`SECTOR_SUPPLEMENT_MALFORMED`, `SECTOR_SUPPLEMENT_ENTRY_INVALID`, `SECTOR_SUPPLEMENT_DUPLICATE_ISIN`, or `SECTOR_SUPPLEMENT_ISIN_NOT_EXPORTED`).

### 65-Holding Breakdown (and Explicit `INFY` Reconciliation)
Under Group-1 ODR (`W12-ODR-GROUP1-2026-12-06` v1.0) **alone**, the 65 active holdings split as **`5` approved + `4` explicit `UNCLASSIFIED` + `56` `NOT_DECIDED_IN_GROUP1_ODR` = `65`**. Because **`INFY` (`INE009A01021`)** resides inside those 56 Group-1-undecided holdings while carrying an accepted prior `REL-1` sector (**`"Technology"`**, immutable `evidence/real-issuer/REL-1-INFOSYS-2026-11-06/identity/eligible-roster.json`, SHA-256 `f38334a45fcee8bc81bd9902afae9deda659ec9373778d4e113c20151b876065`), the canonical W12 supplement reports **both** views unambiguously:

| Category | Basis | Holdings (`count`) | Emitted `eligible-roster.json` `sector` |
|---|---|---:|---|
| **ODR `D2a`–`D2d` approved** | `OWNER_APPROVED_MAPPING` | `4` (`SIYSIL`, `MATRIMONY`, `MUFTI`, `VMM`) | `"Consumer"` |
| **ODR `D2e` approved** | `OWNER_APPROVED_MAPPING` | `1` (`LANDMARK`) | `"Auto"` |
| **ODR `D3` explicit unclassified** | `OWNER_APPROVED_UNCLASSIFIED` | `4` (`ECOSMOBLTY`, `GATEWAY`, `GPPL`, `IGIL`) | `"UNCLASSIFIED"` (`status: "ELIGIBLE"`) |
| **Prior `REL-1` accepted (within 56 ODR-undecided)** | `REL1_ACCEPTED_PRESERVED` | `1` (`INFY`, `INE009A01021`) | `"Technology"` |
| **Remaining ODR-undecided (within 56 ODR-undecided)** | `UNDECIDED_NULL` | `55` active holdings | `null` |
| **Total active portfolio holdings** | — | **`65`** (`5 + 4 + 56` ODR; `5 + 1 + 4 + 55` emitted) | `4 Consumer`, `1 Auto`, `1 Technology`, `4 UNCLASSIFIED`, `55 null` |

Non-portfolio D05 issuers (`2,323` records in `FULL_UNIVERSE` mode) have no entry in `w12_irr_sector_mapping_supplement_v1.json` and therefore emit **`sector: null`** under Mapping 2 (`2,323 + 55 = 2,378` `null` rows total).

### Verified IRR Consumer Semantics (`67d775a2`)
- **Raw JSON (`eligible-roster.json` & `identity/provision.ts:438,563`):** `mergeIdentitySourceSets` preserves raw fields without coercion, and `differingFields` treats `null` vs `"UNCLASSIFIED"` as distinct — so all four states survive serialization and merge conflict detection cleanly.
- **Runtime Identity Loader (`identity/sources.ts:156-159,342`):** `readString(record, 'sector') ?? 'UNCLASSIFIED'` accepts JSON `null` with **zero validation errors** and defaults it in memory to `'UNCLASSIFIED'` (`55 null + 4 explicit "UNCLASSIFIED" = 59` in-memory `UNCLASSIFIED` for the 65-holding subset).
- **Roster Sector Ingestion Guard (`sectorValidation.ts` & `lint-roster-sectors.ts`):** Accepts `"Consumer"`, `"Auto"`, `"Technology"` as valid `SECTOR_NAMES`; explicitly rejects `"UNCLASSIFIED"` (`NOT_IN_VOCABULARY`) and `null` (`NULL`) until governed sector decisions exist for the remaining 55 holdings.

---

## 3. Supplement Hash-Field Remediation

Previously, both W12 issuer-key supplement files embedded a top-level `"sha256"` key holding an **upstream input digest** (`w12_governed_overlay_65.json` or `W12-ODR-GROUP1-2026-12-06.md`), which could be misread as each file's own byte hash (a JSON file cannot contain its own SHA-256).

- **Fix applied in `scripts/build_w12_governed_overlay.py`:** Removed top-level `"sha256"` from both issuer-key supplements and omitted it from the new sector-mapping supplement. Replaced with explicit upstream keys:
  - `sourceOverlaySha256`: `3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346` (`w12_governed_overlay_65.json`)
  - `controllingOdrSha256`: `aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f` (`W12-ODR-GROUP1-2026-12-06.md`)
  - `rel1EligibleRosterSha256` *(sector supplement only)*: `f38334a45fcee8bc81bd9902afae9deda659ec9373778d4e113c20151b876065`
- **File-byte SHA-256 digests** are recorded externally in `evidence/integration/w12-governed-overlay-2026-12-06/manifest.json` (`e6107b59c761b67bff145c1b15cb03b8ec0524aed85feb859ed3d94050868707`) and computed over raw file bytes by `scripts/provision-irr-identity-sources.mjs`.
- **Fail-closed CLI guard:** `scripts/provision-irr-identity-sources.mjs` now refuses (exit `64`) any `--issuer-key-supplement` or `--sector-mapping-supplement` file containing an ambiguous top-level `"sha256"` property.

| Artifact | Prior SHA-256 (`c9610856`) | New SHA-256 | Bytes |
|---|---|---|---:|
| `w12_irr_issuer_key_supplement_v1.json` | `6766005812b71a0437893e0afc916bb7f79349e9252b2ed6800370cf98fe8351` | `8546bd8fd8cd4b916b38eaae4893315cb630b74a683d901bc8bf39af429b70bb` | `21,736` |
| `w12_irr_issuer_key_supplement_odr3_v1.json` | `122d9a13c8c7799819e4aa08294c2e5f7635da76e29d259dbd5244e3e2727fcb` | `c0c6607ae01fbe88586e3c73033d98f41f6fd47fde85a88f96548e2c29513fd5` | `1,400` |
| `w12_irr_sector_mapping_supplement_v1.json` | *(new)* | `e01f297433c7c740251a8a20bad0dc14ceeb0e366a8a330fb5cc8c155e714f76` | `22,099` |
| `manifest.json` | `95451d45867a1a74c22a474c7bd0caabbba099517b537c675e6d06902a0987ea` | `e6107b59c761b67bff145c1b15cb03b8ec0524aed85feb859ed3d94050868707` | `3,757` |

*(Unchanged byte-for-byte: `w12_governed_overlay_65.json`, `pa_decisions_w12_supplement.json`, `src/identity/d05_w12_overlay_data.ts`, `docs/integration/W12-L1-L4-CLASSIFICATION-REMEDIATION-REPORT-2026-12-06.md`, `docs/integration/W12-ODR-GROUP1-2026-12-06.md`.)*

---

## 4. Delivery-Scope Reconciliation (`FULL_UNIVERSE` vs `PORTFOLIO_SUBSET`)

Mapping 2 defines two explicit, deterministic delivery modes. In **both** modes, the entire immutable `2,390`-record D05 master is checksum-verified (`b555fd28...`) and classified first so cross-record duplicate/shared-issuer withholding (`JISLDVREQS`, `JISLJALEQS`) runs over the complete corpus before any subset projection.

| Mode | Issuers Exported | Issuer Keying (with 64-CIN supp.) | Sectors Exported (with W12 sector supp.) | IID Q-2 `200`-Cap Limitation | Overlap with Existing IRR Real-Issuer Bundles (`INFY`, `ECLERX`, `ZENSARTECH`, `MARICO`, `KEC`) | Intended Use |
|---|---:|---|---|---|---|---|
| **`FULL_UNIVERSE`** *(default)* | `2,388` (`2` withheld) | `64` `IN:CIN:` + `2,324` `IN:EQISIN:` | `4 Consumer`, `1 Auto`, `1 Technology`, `4 UNCLASSIFIED`, `2,378 null` | **Yes** (`ROSTER_LARGER_THAN_IID_DESIGN_DEFAULT`) | All `5` ISINs overlap (`INFY`, `ECLERX`, `ZENSARTECH`, `MARICO`, `KEC`) | Complete NSE CM series-`EQ` identity universe export |
| **`PORTFOLIO_SUBSET`** *(65 active holdings)* | `65` (`2,323` excluded by scope; `2` withheld) | `64` `IN:CIN:` + `1` `IN:EQISIN:` (`BANKBARODA`) | `4 Consumer`, `1 Auto`, `1 Technology`, `4 UNCLASSIFIED`, `55 null` | **No** (`65 <= 200`) | **Only `INFY`** (`INE009A01021`), matching `REL-1` verbatim (`IN:CIN:L85110KA1981PLC013115`, `Infosys Limited`, `Technology`) | Targeted W12 65-holding active portfolio handoff |

### Merge / Installation Interaction with IRR `provision-identity`
- IRR `mergeIdentitySourceSets` (`provision.ts:567-650`) refuses even **identical** duplicate records across multiple `--source` directories (`DUPLICATE_ISSUER_RECORD` / `DUPLICATE_SECURITY_RECORD` / `DUPLICATE_LISTING_RECORD`).
- Therefore, **`PORTFOLIO_SUBSET` (65 holdings) is the recommended primary W12 portfolio handoff** for Order 8, cleanly disjoint from non-held `WI5` (`ECLERX`), `WI6A` (`ZENSARTECH`), `WI7` (`MARICO`), and `WI8` (`KEC`), while reproducing `REL-1` `INFY` field-for-field. Exact merge vs replace-all selection remains in Order 11 after Order 9 comparison and Order 10 IRR preflight.
- Host-local privacy: `scopeIsins` values are **never** written into the export report; only `count` and `listSha256` (embedded inside both `report.inputs.deliveryScope` and `rosterLabel`) are persisted.
- Approval binding (`IPD_IRR_IDENTITY_APPROVAL_V2`): `irr_identity_approval.ts` accepts both `MAPPING-1` and `MAPPING-2` while strictly requiring `record.subject.generation.mappingVersion === staged.report.mappingVersion` and binding `rosterLabel` (which encodes `mappingVersion`, `deliveryScope`, `scopeListSha256`, `issuerKeySupplementSha256`, and `sectorMappingSupplementSha256`) without altering `GENERATION_KEYS`.

---

## 5. NSE / BSE Listing Coverage Reconciliation

| Scope | NSE `inMaster` | NSE `inScope` | NSE `exported` (`EQ`) | BSE `inMaster` | BSE `inScope` | NSE-only `inScope` | BSE `exported` | P7 Qualified BSE Groups |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `FULL_UNIVERSE` (`2,388`) | `2,390` | `2,388` | **`2,388`** | `2,290` | `2,288` | `100` | **`0`** | `B`: `1,590`, `A`: `700` *(across 2,290 D05 rows)* |
| `PORTFOLIO_SUBSET` (`65`) | `2,390` | `65` | **`65`** | `2,290` | `64` | **`1`** (`GEEKAYWIRE`, `D6a`) | **`0`** | `B`: `36`, `A`: `28` |

### Decision: BSE Listings Intentionally Not Exported (`exported: 0`)
BSE listings remain excluded in Mapping 2 (`BSE_LISTINGS_NOT_EXPORTED` retained verbatim) for **two verified structural blockers**:
1. **No BSE listing date in D05 `2026-11-08`:** D05 carries only the NSE `effectiveFrom` timestamp (e.g., `GRAUWEIL` `2026-04-20` NSE permitted-to-trade date, not its historical BSE `505710` listing date). IRR `sources.ts` requires a valid `effectiveFrom` calendar date per listing (`EFFECTIVE_FROM_MISSING`); copying NSE's date onto a BSE listing would fabricate exchange history.
2. **Closed `LISTING_SERIES` grammar in IRR (`contracts/ids.ts:205`):** IRR allows only `['EQ', 'BE', 'BZ', 'N1', 'W1', 'SM', 'IT', 'MT']`. Every dual-listed D05 BSE equity carries BSE group **`A`** or **`B`** (`0` in IRR's allowed list). Emitting `IN:BSE:<sym>:A:EQUITY` or `IN:BSE:<sym>:B:EQUITY` fails IRR validation with `INVALID_LISTING_SERIES`, and rewriting BSE groups to `EQ` would fabricate a non-existent BSE series.
3. **`GEEKAYWIRE` (`INE669X01032`, `D6a`):** NSE-only (`UNLISTED-BSE`); absence of a BSE listing is accurate and is not an eligibility failure.

**Preconditions for any future `MAPPING-3` BSE emission:** (a) an authoritative BSE listing master supplying per-ISIN BSE `listingDate`, `scripCode`, `group`, and `status`; and (b) an IRR contract decision extending `LISTING_SERIES` (or defining an explicit governed BSE group-to-series representation).

*(Note: `ASKAUTOLTD` raw broker `:B` vs authoritative NSE `EQ` discrepancy and all six special-issuer treatments are reconciled in `docs/integration/W12-ORDER7-SPECIAL-ISSUER-AND-LISTING-RECONCILIATION-2026-12-06.md` under W12 Order 7.)*

---

## 6. Reference CLI Invocation for Order 8

```bash
# Stage 65-holding W12 PORTFOLIO_SUBSET under Mapping 2 with governed listing-variant supplement
# (review/staging only; installs nothing)
node scripts/provision-irr-identity-sources.mjs generate \
  --staging evidence/integration/w12-order8-identity-handoff-2026-12-06 \
  --mapping-version IPD-IRR-IDENTITY-EXPORT-MAPPING-2 \
  --delivery-scope PORTFOLIO_SUBSET \
  --scope-isins evidence/integration/w12-order8-identity-handoff-2026-12-06/scope-65-isins.txt \
  --p7 evidence/dhan-p7/qualification-manifest.json \
  --issuer-key-supplement evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_issuer_key_supplement_v1.json \
  --sector-mapping-supplement evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_sector_mapping_supplement_v1.json \
  --listing-variant-supplement evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_listing_variant_supplement_v1.json \
  --required-isins evidence/integration/w12-order8-identity-handoff-2026-12-06/scope-65-isins.txt \
  --accept-withheld 2
```

---

## 7. Addendum — Additive Listing-Variant Supplement (`IPD_IRR_LISTING_VARIANT_SUPPLEMENT_V1`, Order 8)

To satisfy IRR's `ListingMapEntry.seriesVariants` contract (IRR `941f7289` / `639f4a4f`) without altering `MAPPING-1`, existing `MAPPING-2` behavior when omitted, or any existing authority artifact:

- **Schema:** `IPD_IRR_LISTING_VARIANT_SUPPLEMENT_V1` (CLI flag `--listing-variant-supplement`, rejected under `MAPPING-1` with `MAPPING_2_REQUIRED`, embedded top-level `"sha256"` rejected with exit `64`).
- **Published artifact:** `evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_listing_variant_supplement_v1.json` (generated deterministically from unmodified `w12_governed_overlay_65.json`, `pa_decisions_w12_supplement.json`, and `W12-ODR-GROUP1-2026-12-06.md` via `scripts/build_w12_listing_variant_supplement.py`).
- **Emitted behavior:** Emits `seriesVariants: ["B"]` and appends canonical broker lineage `ISIN:INE491J01022:B`, `W12-ODR-GROUP1-2026-12-06 D5`, and discrepancy `BROKER_SERIES_B_VS_GOVERNED_EQ` to `sourceRef` (retained verbatim by IRR `sources.ts:629`) exclusively on `IN:NSE:ASKAUTOLTD:EQ:EQUITY`. The other 64 listings remain untouched.
- **Provenance binding:** When supplied, appends `; listing-variant supplement sha256 <hex>` to `rosterLabel` and records `inputs.listingVariantSupplement` and `coverage.listings.nse.withSeriesVariants` in `provisioning-report.json`. When omitted, `MAPPING-2` outputs and reports remain **byte-identical**.
- **Published Order 8 handoff:** `evidence/integration/w12-order8-identity-handoff-2026-12-06/identity/` (staged only; IRR validation/preflight/install not run).
