# W12 DEP-4 — source custody registration (2026-12-08)

Registration of authoritative source artifacts already held in durable IPD custody, plus the exact
per-holding filing-evidence gap for the accepted 65-holding W12 population.

**This directory registers custody. It acquires nothing.** No artifact was downloaded, re-created,
transformed or substituted, and no hash is inferred. A SHA-256 confirms post-acquisition integrity, not
publisher authenticity.

| File | What it is |
| --- | --- |
| `source-custody-manifest.json` | The registration: six source artifacts, their member SHA-256 recomputed from the container, each verified against the container's own `SHA256SUMS.txt`, plus the one artifact the container's manifest declares but does not contain. |
| `holdings-primary-filing-inventory.json` | All 65 holdings with the exact document that would satisfy each, derived field-for-field from the governed overlay. |
| `verify-w12-dep4-source-custody.mjs` | Offline read-only verifier. Recomputes every hash and re-checks every claim: `node evidence/integration/w12-dep4-source-custody-2026-12-08/verify-w12-dep4-source-custody.mjs` → 25 checks, exit 0. |

## The custody container

`evidence/D05-Wave3/D05_Wave3_EQ_Source_and_Evidence_Bundle_2026-11-07.zip`
sha256 `6332b050132a160e89e5906d131e12535ac1105d4b781330fa63f0e0af1d41f4`, 12,571,249 bytes.

That digest equals `inputs.bundle_zip_sha256` in `evidence/D05-Wave3/derived/manifest.json`, so the
committed container is the artifact the derived files were built from — the registration does not
introduce a second, untraceable copy.

## Registered (present, hashed, verified against the container manifest)

| Artifact | SHA-256 | Covers |
| --- | --- | --- |
| `01_source_material/NSE/EQUITY_L(1).csv` | `da7eb83cf211…61fa5` | 65/65 holdings; symbol→ISIN agrees 65/65 |
| `01_source_material/BSE/BSE_ACTIVE_EQUITY_CLEANED.csv` | `66362fc392c8…a9947` | 64/65 (GEEKAYWIRE excluded by the ODR) |
| `01_source_material/BSE/BSE_ACTIVE_EQUITY_original.csv` | `e767a067935d…91136` | 64/65, unmodified original |
| `01_source_material/Depository/ISIN_DETAILS_05-Nov-2026.csv` | `27a85abe0f5e…12d6ce` | 65/65 |
| `01_source_material/Taxonomy_Reference/NSE_Indices_Industry_Classification_2023-07.pdf` | `8ae58cbd10d7…5f8b` | L1–L4 codebook reference (assigns no holding) |
| `01_source_material/Reference_Tools/D05_Source_Acquisition_Tools.zip` | `834e917bb9ad…e443` | acquisition tooling, not evidence |

## Declared but absent

`01_source_material/MCA/company_master_data_2026-11-07.zip`, declared in the container's `SHA256SUMS.txt`
as `d3853a0dc66a218836a5ee5bc7a3ac397f1c4a0963f44a880b9fccf9e92e440c` and **not present** — the archive has
no `01_source_material/MCA/` directory at all. This is the MCA V3 bulk company master, the CIN authority for
the master and the prerequisite for DEP-3's remaining 62 synthetic Wave-3 CINs. It must be obtained under
licence and registered through `scripts/acquisition/Acquire-D05-Sources.ps1`; it cannot be reconstructed from
`arena_mca_identity_bridged.csv`, which is a bridge, not a source.

## Per-holding filing evidence: 0 of 65, before and after

Every one of the 65 holdings declares its primary filing (source, type, date, URL) in the governed overlay.
None of those documents is in this repository — the repository holds four PDFs in total, all belonging to the
`w12-askautoltd-bse-listing-date-2026-12-07` evidence set and none of them a registered primary filing — and
`primaryFilingPdfSha256` is `null` for all 65. This task did **not** change that number, and deliberately did
not guess it.

## Governance limits carried with this registration

- The NSE Indices July 2023 codebook carries a proprietary notice requiring consent for commercial
  use/redistribution. It is registered as reference material already in custody; no redistribution decision
  is made or implied here.
- The MCA bulk extract is licensed; its absence from the bundle is a licensing/custody position, not an
  oversight to be papered over.
- Hashes here establish integrity, not publisher authenticity or export date.
- No sector assignment, classification value, vocabulary entry, valuation method or IRR file is touched by
  this registration.
