# W12 — DEP-4 evidence custody: source registration and the 65-holding filing gap

**Task:** DEP-4 — acquire, hash-register and custody the authoritative source evidence for the accepted
65-holding W12 population, and record exactly what is missing where nothing may be invented.
**Repository:** `ramkivs/iips-production-market-data` (IPD only; IRR inspected read-only, untouched).
**Base commit:** `680c33a3d28a413035932850339cd26feb1a4b68` (PR #278 merge, `origin/main`).
**Date:** 2026-12-08. **Scope:** IPD only. No sector assignment, classification value, vocabulary entry,
valuation method or IRR file is touched.

## 1. Authority and contract

The controlling row is DEP-4 in `docs/integration/W12-ODR-GROUP1-2026-12-06.md` (frozen, digest-pinned
`aced990c…`; amended by reference only, never edited): IPD/Ops acquire and SHA-256-register custody files for
the authoritative taxonomy source and CIN evidence through `scripts/acquisition/Acquire-D05-Sources.ps1`,
noting the NSE Indices July 2023 proprietary disclaimer.

That script defines the contract this record honours. Its own text requires an operator drop for BSE equity,
the MCA company master, the taxonomy CSV and per-ISIN tick files; it records a hash as **post-acquisition
integrity, not publisher authenticity**; and it explicitly does not authenticate, validate schemas, or
authorise deposition. Nothing here widens that contract: registration below records integrity of bytes
already in IPD custody, and asserts nothing about authenticity or licence.

## 2. What was inspected

| Source | Finding |
| --- | --- |
| Authoritative `main` | `680c33a`, tree clean, nothing uncommitted at start. |
| W12 ODR (Group 1) | DEP-4 row as above; five other dependency rows unchanged by this task. |
| Order-12 acceptance evidence | `evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json` — the 65-record population, per-holding `cinGovernance`. |
| D05 master / Wave-3 deposit | `evidence/D05-Wave3/` — three archives, `deposit-2026-11-08/`, `derived/`. |
| Existing DEP records | DEP-1 (merged, `0ebbfb08…`), DEP-3, DEP-6, DEP-9, D3 bundle. No prior DEP-4 record existed. |

## 3. The population

65 holdings. `primaryFilingUrl` is documented for **65 of 65**; `primaryFilingPdfSha256` is non-null for
**0 of 65**. Declared custody states: `AWAITING_LOCAL_PDF_CUSTODY` 62,
`ODR_LOCAL_SHA256_PDF_NOT_CUSTODIED` 2, `CUSTODIED_LOCAL_SHA256` **1** — INFY, whose custodied artifact is the
IRR REL-1 `eligible-roster.json` (`f38334a4…`), not a filing PDF.

Filing sources: BSE corporate filing 51, NSE corporate filing 13, BSE bond PPM 1; 49 distinct filing
types (dominant: BSE BRSR FY2025-26 ×12, BSE corporate filing ×4).

The repository holds **four PDFs in total**, all in
`evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/`; **none** is a registered primary filing for
any of the 65.

## 4. Registered: source artifacts already in custody

The Wave-3 bundle `evidence/D05-Wave3/D05_Wave3_EQ_Source_and_Evidence_Bundle_2026-11-07.zip`
(sha256 `6332b050132a160e89e5906d131e12535ac1105d4b781330fa63f0e0af1d41f4`, 12,571,249 bytes) carries the
source material. Its digest equals `inputs.bundle_zip_sha256` in `evidence/D05-Wave3/derived/manifest.json`, so
the committed container is the artifact the derived files were built from.

Each member's SHA-256 was recomputed from the archive and verified against the bundle's own `SHA256SUMS.txt`
(18 entries declared, 17 present, 1 absent):

| Artifact (inside the container) | Bytes | SHA-256 | Coverage of the 65 |
| --- | --- | --- | --- |
| `01_source_material/NSE/EQUITY_L(1).csv` | 185,778 | `da7eb83cf21156cca3a8bcc5b94ea55f825ff7348e02c89abc51658788361fa5` | 65/65 by ISIN; symbol→ISIN agrees 65/65, 0 disagreements |
| `01_source_material/BSE/BSE_ACTIVE_EQUITY_CLEANED.csv` | 527,049 | `66362fc392c820656ebfb0ab960da8d920a643e980bd3895c93418ae6c9a9947` | 64/65 (GEEKAYWIRE `INE669X01032` absent by the ODR BSE exclusion — explained, not a gap) |
| `01_source_material/BSE/BSE_ACTIVE_EQUITY_original.csv` | 552,931 | `e767a067935dd32f540ecc2855bc20bbdc90b2d911d70c4a1c54e489f6591136` | 64/65, unmodified original bytes |
| `01_source_material/Depository/ISIN_DETAILS_05-Nov-2026.csv` | 41,374,158 | `27a85abe0f5e355ae7734f3fec6f8f86559e872df9b2ebc4f0724fbdfbacd6ce` | 65/65 |
| `01_source_material/Taxonomy_Reference/NSE_Indices_Industry_Classification_2023-07.pdf` | 452,220 | `8ae58cbd10d7dd5184d76cfec6486f91c019026c8de329432b69c54ff7235f8b` | L1–L4 codebook reference; assigns no holding |
| `01_source_material/Reference_Tools/D05_Source_Acquisition_Tools.zip` | — | `834e917bb9ad15352849158842111d0f05f80e7a86f301f3208d614bd278e443` | acquisition tooling, not evidence |

Two of these are the exact inputs the derived pipeline consumed: `da7eb83c…` equals
`inputs.nse_equity_l_sha256` and `66362fc3…` equals `inputs.bse_active_equity_cleaned_sha256` in
`evidence/D05-Wave3/derived/manifest.json`. Continuity from source to derived is therefore pinned, not assumed.

**Effect on the 65:** identity evidence — ISIN existence, NSE symbol↔ISIN binding, BSE scrip↔ISIN binding and
issuer naming — is now registered and independently corroborated three ways for 64 holdings and two ways for
GEEKAYWIRE. This is *identity* evidence. It is not primary-filing evidence, and it does not authenticate any
CIN.

## 5. Declared but absent: the MCA bulk company master

`01_source_material/MCA/company_master_data_2026-11-07.zip` is declared in the container's own
`SHA256SUMS.txt` as
`d3853a0dc66a218836a5ee5bc7a3ac397f1c4a0963f44a880b9fccf9e92e440c` and is **not in the archive** — the
container has no `01_source_material/MCA/` directory at all, across all 19 members. The gap is a property of
the bundle as deposited, not an extraction artifact of this task.

This is the CIN authority for the master and the outstanding prerequisite for DEP-3's remaining 62 synthetic
Wave-3 CINs. It **must not** be reconstructed from `arena_mca_identity_bridged.csv`: that file is a bridge, and
DEP-1/§7 already established that a bridge is not a source. It is also licensed material, so its absence is a
licensing-and-custody position rather than an oversight.

Outstanding requirement: obtain the licensed MCA V3 bulk company master (current as of the act date) and
register it through `Acquire-D05-Sources.ps1`, producing `06-MANIFEST/source_manifest.{csv,json}`. The
expected digest `d3853a0d…` gives the acquirer a verifiable target if the 2026-11-07 export is the one
deposited; if a fresher export is used, its digest supersedes that target and both must be recorded.

## 6. Per-holding primary filing evidence: 0 of 65, before and after

`evidence/integration/w12-dep4-source-custody-2026-12-08/holdings-primary-filing-inventory.json` records, for
every holding, the exact document that would satisfy DEP-4 — source, type, date, URL — copied field for field
from the governed overlay, with `primaryFilingPdfSha256: null` and `custodyStatus: EXPECTED_NOT_CUSTODIED`, and
the intended custody location `evidence/integration/w12-dep4-holdings-filings-2026-12-08/<SYMBOL>.pdf`.

**Before: 0 of 65. After: 0 of 65.** The number is unchanged because no filing was acquired, downloaded or
fabricated, and no hash was inferred for any holding. Recording a URL is not custody; the URL is the
requirement, not the evidence.

Why these were not fetched in this task: the filings are exchange-hosted documents (51 BSE, 13 NSE, 1 BSE bond
PPM), and bulk retrieval is a governance decision — it is the operator-drop path the acquisition script
requires, subject to exchange terms and rate expectations. Treating a live fetch as an authorised acquisition
would exceed this task's authority. The correct next action is an authorised operator drop, not a scrape.

## 7. Governance and owner dependencies

1. **MCA bulk extract** — licensed; must be obtained under entitlement (Section 5). Blocking class:
   `LICENSED_SOURCE_NOT_CUSTODIED`.
2. **NSE Indices July 2023 codebook** — carries a proprietary notice requiring consent for commercial use and
   redistribution. It is registered as reference material already in custody; no redistribution decision is
   made or implied by this record.
3. **Exchange filing retrieval authorisation** — an owner/ops decision on scope, rate and terms before any
   bulk acquisition of the 65 primary filings.
4. **Integrity versus authenticity** — the boundary drawn by `Acquire-D05-Sources.ps1` is carried forward
   unchanged: a registered SHA-256 proves the bytes did not change after acquisition. It does not
   authenticate the publisher, prove an export date, or establish licence terms, and nothing here claims
   otherwise.

## 8. What this record deliberately does not do

- It does not manufacture evidence, and it does not infer a single document hash: all 65 filing digests remain
  `null`, and the one absent artifact's digest is quoted from the bundle's own manifest, not computed from
  bytes nobody holds.
- It does not re-download, re-create or transform any artifact; no new evidence bytes were added to the
  repository by this task.
- It does not touch sector assignment, classification vocabulary, valuation methodology or IRR.

## 9. Preserved invariants (asserted by test)

| Invariant | Value | Test |
| --- | --- | --- |
| 2026-11-08 authenticated-universe deposition immutable | `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4` | DEP4-09 |
| Owner-ratified `UNCLASSIFIED` holdings | 4 — ECOSMOBLTY, GATEWAY, GPPL, IGIL | DEP4-10 |
| `sector: null` holdings | 56, unchanged, no zero-filling | DEP4-10 |
| Measurable mappings | 5 (`OWNER_APPROVED_MAPPING`), unchanged | DEP4-10 |
| Frozen vocabulary | 13 sectors, `Services` still excluded | DEP4-11 |
| Custody container | `6332b050…` unchanged, no second copy introduced | DEP4-01 |

The three accepted CIN corrections and the immutable deposits are untouched: no file under
`evidence/operator_drop/`, `evidence/D05-Wave3/deposit-2026-11-08/`, or the D3 bundle is modified.

## 10. Verification

| Gate | Result |
| --- | --- |
| `node evidence/integration/w12-dep4-source-custody-2026-12-08/verify-w12-dep4-source-custody.mjs` | 25 checks, 25 passed, 0 failed |
| `npm run build:tsc` | clean (`dirty=true` reflects the uncommitted evidence files, expected mid-task) |
| `npm test` | 2,956 executed, 2,936 passed, 0 failed, 20 skipped, exit 0 (`test-guard` OK) |
| DEP-4 cases | 11/11 pass (DEP4-01 … DEP4-11) |

Artifact digests:

| File | SHA-256 |
| --- | --- |
| `source-custody-manifest.json` | `fa2c766c8855a929af2523b9835d8a4fb7a5ac77f5d3d8e1027a15c053b25886` |
| `holdings-primary-filing-inventory.json` | `b8cab1acb08226a6238a2f4b4c5d2b9587d242a748892ace7f0b35458ef0e27c` |

## 11. Remaining DEP-4 work, and the next W12 step

Remaining DEP-4:

1. Obtain and register the licensed MCA V3 bulk master (Section 5) — the prerequisite for DEP-3's 62
   synthetic CINs.
2. Obtain owner/ops authorisation for bulk retrieval of the 65 primary filings, then execute an operator drop
   and register each PDF's SHA-256 into this inventory, flipping `custodyStatus` and populating
   `primaryFilingPdfSha256` per holding as bytes are actually acquired.
3. Only after (2), re-run the custody verifier with `primaryFilingPdfSha256` no longer null and reconcile
   against the overlay's `localEvidenceCustody` states.

Next W12 roadmap step: **DEP-3** — retire the 62 synthetic Wave-3 CINs once the MCA master arrives; DEP-4
registration cannot substitute for it, and its blocking class is unchanged.

---

**Registration directory:** `evidence/integration/w12-dep4-source-custody-2026-12-08/` —
`source-custody-manifest.json`, `holdings-primary-filing-inventory.json`,
`verify-w12-dep4-source-custody.mjs`, `README.md`.
**Pinned by:** `tests/w12_dep4_source_custody.test.ts` (DEP4-01 … DEP4-11).
