# IIPS — W12 Owner Evidence Acceptance Record: `ASKAUTOLTD` BSE Listing & Admission Evidence (`Notice 20231113-37` + Option 2)

## 1. Document Metadata and Status

| Field | Value |
|---|---|
| **Project** | IIPS (Institutional Investment Platform System) |
| **Title** | W12 – Evidence Acceptance & Primary Custody Record for `ASKAUTOLTD` BSE Listing Date, Admission-Day Group, and BOLT Security ID |
| **Workstream ID** | W12 – Eligible Portfolio Roster *(companion evidence-acceptance & custody record; non-mutating to frozen ODR / D05 / handoff)* |
| **Document ID** | `W12-ASKAUTOLTD-BSE-LISTING-DATE-ACCEPTANCE-2026-12-07` |
| **Version** | `1.1` *(supersedes in place `v1.0` SHA-256 `31d4c10a8a1ce93ec11d18111b35ae6522792d339405d0b354ed7a0311fdb30c` / manifest `fdec64d72393b6bd10e1edfaa7df2e1349347f6cc53562a1fe1bf5e7718ae565`)* |
| **Document Status** | **`ACCEPTED — EVIDENCE CUSTODY UPDATED WITH PRIMARY BSE NOTICE 20231113-37 (NO BSE EMISSION OR HANDOFF CHANGE)`** |
| **Initial Acceptance Date (`v1.0`)** | **7 December 2026** (`2026-12-07T05:06:00Z` — Option 2 issuer statutory-filing route accepted by owner; **no re-approval required**) |
| **Custody Update Date (`v1.1`)** | **7 December 2026** (`2026-12-07T06:38:00Z` — raw BSE Notice `20231113-37` HTML + Annexures I & II deposited verbatim) |
| **Decision Authority** | Owner / Sole Principal (`@ramkivs`, sole decision authority for personal single-user IIPS per W04 governance policy) |
| **Approval Channel** | Direct owner instructions in session (Option 2 accepted in `v1.0`; raw BSE Notice `20231113-37` files and local PowerShell SHA-256 hashes supplied in `v1.1`) |
| **Parent Frozen ODR** | `docs/integration/W12-ODR-GROUP1-2026-12-06.md` (`v1.0`, SHA-256 `aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f`) — **BYTE-IDENTICAL / UNCHANGED** |
| **Companion Manifest** | `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/acceptance-record.json` (`v1.1`, `IPD_W12_OWNER_EVIDENCE_ACCEPTANCE_V1`, no top-level `"sha256"`) |
| **Custody Directory** | `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/` *(5 verbatim raw files + `SHA256SUMS.txt`)* |
| **Repository Baseline** | IPD `ramkivs/iips-production-market-data` `main` @ `9f69e7b9b100e139a9b73fdcaf0531fedb540fcb` (branch `arena/27be6d6d-iips-production-market-data`) · IRR `ramkivs/iips-review-recovered` `arena/89059f91-iips-review-recovered` @ `639f4a4f593e371f1f77760f8e999e8918bd7532` *(read-only, untouched)* |
| **Implementation Boundary** | **Evidence custody & synchronized metadata only.** Does not modify frozen ODR v1.0, immutable `2026-11-08` D05 deposits, SHA-1-pinned `d05_listing_corrections.ts`, `w12_governed_overlay_65.json`, `w12_irr_listing_variant_supplement_v1.json`, staged Order 8 identity handoff, `D4-c`, `D5-A`, IRR contracts, NSE `seriesVariants: ["B"]`, `MAPPING-1` outputs, or installed local identity files (`C:\iips-data\investment\identity`). |

---

## 2. Verified Attributes & Evidence-Route Hierarchy

In `v1.0`, the owner accepted **Option 2** (issuer statutory filings `EV-1` and `EV-2`) to establish the BSE listing date `2023-11-15`. In `v1.1`, the original exchange-issued **BSE Notice No. `20231113-37`** (`EV-0`) and its two official attachments (`EV-0A`, `EV-0B`) are preserved verbatim and recorded as the **primary exchange-issued evidence** for listing date, admission-day BSE Group, and BOLT Scrip ID / abbreviated name. `EV-1` and `EV-2` remain preserved verbatim as **corroborating statutory filings** (and primary filings for MCA CIN `L34300DL1988PLC030342`, which BSE notices do not print).

| Field | Verified / Subject Value | Primary Evidence | Corroborating Evidence |
|---|---|---|---|
| **Evidence Route (`v1.1`)** | `EXCHANGE_ISSUED_LISTING_NOTICE_PRIMARY_WITH_OPTION_2_CORROBORATION` *(prior `v1.0`: `OPTION_2_ISSUER_STATUTORY_FILINGS`)* | `EV-0` (`20231113-37.html`) | `EV-0A`, `EV-0B`, `EV-1`, `EV-2` |
| **Issuer** | ASK Automotive Limited *(formerly ASK Automotive Private Limited)* | `EV-0` | `EV-0A`, `EV-0B`, `EV-1`, `EV-2` |
| **CIN** | `L34300DL1988PLC030342` *(not printed in `EV-0`)* | `EV-1`, `EV-2`, W12 overlay | — |
| **ISIN** | `INE491J01022` | `EV-0` | `EV-1`, `EV-2`, BSE master L4175 |
| **BSE Scrip Code** | `544022` | `EV-0` | `EV-1`, `EV-2`, BSE master L4175 |
| **BSE Listing Date** | **`2023-11-15`** (**Wednesday, November 15, 2023**) | `EV-0` *(notice `2023-11-13`)* | `EV-1` pp. 4, 8; `EV-2` pp. 37, 48, 58, 69, 71, 128, 147, 200, 220 |
| **BSE Notice / Approval Date** | **`2023-11-13`** (**Monday, November 13, 2023**) | `EV-0` (`Notice No. 20231113-37`) | `EV-2` p. 37 (printed p. 34) |
| **Admission-Day BSE Group** | **Exact source value `'B '`** *(trailing space verbatim; trimmed `'B'`)* | `EV-0` (`list of 'B ' Group of Securities`) | BSE master L4175 (`'B '`, Nov 2026 snapshot) |
| **BSE BOLT Scrip ID** | **`ASKAUTOLTD`** | `EV-0` (`Scrip ID on BOLT System`) | BSE master L4175 (`ASKAUTOLTD`) |
| **BSE BOLT Abbreviated Name** | **`ASKAUTOLTD`** | `EV-0` (`Abbreviated Name on BOLT System`) | — |
| **Distinct NSE Listing Date *(not substituted)*** | `2023-11-15` (`15-NOV-2023` in NSE `EQUITY_L(1).csv:226`, SHA-256 `da7eb83cf21156cca3a8bcc5b94ea55f825ff7348e02c89abc51658788361fa5`) | *NSE-only — never copied or substituted for BSE* | `nseDateSubstituted: false` |
| **FY24 AR Discrepancy (`ASK (544022)`)** | **Source discrepancy preserved; factually resolved to `ASKAUTOLTD` for BSE Security ID** | `EV-0` (`ASKAUTOLTD`) | Conflicting text `ASK (544022)` retained in `EV-2` p. 71 (printed p. 68); `ASK` is **not** aliased |

---

## 3. Locally Custodied Raw Evidence Files (5 Files in `SHA256SUMS.txt`)

All five raw files reside verbatim inside `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/` and pass `sha256sum -c SHA256SUMS.txt`. All three newly uploaded `20231113-37` files matched the owner's local PowerShell `Get-FileHash -Algorithm SHA256` digests and exact byte lengths **100%**.

| ID | Role | Filename | Format / Type | Bytes | Pages | SHA-256 *(lowercase / uppercase)* | Original Exchange URL / Attachment ID |
|---|---|---|---:|---:|---:|---|---|
| **`EV-0`** | **Primary Exchange Notice** | `20231113-37.html` | UTF-8 XHTML 1.0 Transitional (`text/html`) | `68,795` | n/a | `d713f03248af3e3f5534accb887af2d0f627e71a08a7d9d0710110112cabb040`<br>`D713F03248AF3E3F5534ACCB887AF2D0F627E71A08A7D9D0710110112CABB040` | `https://www.bseindia.com/markets/MarketInfo/DispNewNoticesCirculars.aspx?page=20231113-37` |
| **`EV-0A`** | **Primary Notice Attachment (`Annexure I.pdf`)** | `20231113-37-Annexure-I.pdf` | PDF `1.7`, unencrypted (`application/pdf`) | `194,351` | `1` | `6bd5d3afc275e6138846fdfd892af4d654a88c0a265cd37ccdd78a7ced1094e2`<br>`6BD5D3AFC275E6138846FDFD892AF4D654A88C0A265CD37CCDD78A7CED1094E2` | `https://www.bseindia.com/markets/MarketInfo/DownloadAttach.aspx?id=20231113-37&attachedId=739997ff-9d7d-42e8-815e-2190024d4bb1`<br>`attachedId: 739997ff-9d7d-42e8-815e-2190024d4bb1` |
| **`EV-0B`** | **Primary Notice Attachment (`Annexure II.pdf`)** | `20231113-37-Annexure-II.pdf` | PDF `1.7`, linearized, unencrypted (`application/pdf`) | `1,079,616` | `7` | `da98be8615fa115493582abde3c871399a58db8a0c27a10af4ceb8ff8ca180bb`<br>`DA98BE8615FA115493582ABDE3C871399A58DB8A0C27A10AF4CEB8FF8CA180BB` | `https://www.bseindia.com/markets/MarketInfo/DownloadAttach.aspx?id=20231113-37&attachedId=ea7a4b2e-d7aa-4ca9-8b5d-0dbb0f673a9c`<br>`attachedId: ea7a4b2e-d7aa-4ca9-8b5d-0dbb0f673a9c` |
| **`EV-1`** | **Corroborating Statutory Filing** *(v1.0 Option 2)* | `ASKAUTOLTD_12032024153007_SKM_C226i24031215200.pdf` | PDF `1.6`, scanned + OCR (`application/pdf`) | `2,878,547` | `9` | `96c7aa79b10d95779644b5d8bae683d115b7537295747899563667cf9258f86b`<br>`96C7AA79B10D95779644B5D8BAE683D115B7537295747899563667CF9258F86B` | `https://nsearchives.nseindia.com/corporate/ASKAUTOLTD_12032024153007_SKM_C226i24031215200.pdf` |
| **`EV-2`** | **Corroborating Statutory Filing** *(v1.0 Option 2)* | `932affa9-64bd-41e6-857d-f161ba4e3026.pdf` | PDF `1.7`, digital text (`application/pdf`) | `5,780,175` | `273` | `7b1b0ab16de3f3ae30934a8a64401b98db65d0493d6246db4d9af48a85419cd9`<br>`7B1B0AB16DE3F3AE30934A8A64401B98DB65D0493D6246DB4D9AF48A85419CD9` | `https://www.bseindia.com/xml-data/corpfiling/AttachHis/932affa9-64bd-41e6-857d-f161ba4e3026.pdf` |

*(Ephemeral session upload source: `/tmp/arena-coding-uploads/`, outside the persisted repository root.)*

---

## 4. Primary Exchange Notice `20231113-37` — Verbatim Record & File Validation

### 4.1 Notice Header, Signatory & Verbatim Operative Text (`EV-0`: `20231113-37.html`)

- **Notice No. / Date:** `20231113-37` / `13 Nov 2023` (footer: `Monday, November 13, 2023`)
- **Category / Segment:** `Company related` / `Equity`
- **Subject:** `Listing of Equity Shares of ASK Automotive Limited`
- **Signatory:** `Rupal Khandelwal`, Deputy General Manager
- **Contacts:** Exchange — `Mr. Raghavendra Bhat`, Associate Manager, `(91) 022 2272 8915` · Company — `Rajani Sharma`, Company Secretary and Compliance Officer, `compliance@askbrake.com`, `+91 124 439 6907`
- **Form action / ASP.NET state:** `./DispNewNoticesCirculars.aspx?page=20231113-37` (`__VIEWSTATEGENERATOR = 3FE2EBF5`, `__VIEWSTATE` length `37,016` chars)
- **Embedded attachment anchors (verbatim order in HTML):**
  1. `Annexure II.pdf` → `DownloadAttach.aspx?id=20231113-37&attachedId=ea7a4b2e-d7aa-4ca9-8b5d-0dbb0f673a9c`
  2. `Annexure I.pdf` → `DownloadAttach.aspx?id=20231113-37&attachedId=739997ff-9d7d-42e8-815e-2190024d4bb1`

**Verbatim operative admission sentence (`EV-0`):**
> `Trading Members of the Exchange are hereby informed that effective from Wednesday, November 15, 2023, the equity shares of ASK Automotive Limited shall be listed and admitted to dealings on the Exchange in the list of 'B ' Group of Securities.`

*(Note: the single trailing space inside `'B '` is present verbatim in the raw HTML, followed by trailing non-breaking spaces `&nbsp;`, and matches `BSE_ACTIVE_EQUITY_CLEANED.csv` row `4175` `groupRaw: "B "`.)*

**Key table fields extracted verbatim from `EV-0`:**

| Notice Field | Verbatim Value |
|---|---|
| `Name of the company` | `ASK Automotive Limited` |
| `Registered Office` | `Flat No. 104, 929/1 Naiwala, Faiz Road Karol Bagh, New Delhi 110 005 Delhi, India` |
| `Corporate Office` | `Plot No. 13, 14, Sector 5 IMT Manesar, Gurugram 122 050 Haryana, India` |
| `No. of Securities` | `197,142,600 Equity Shares of Rs.2/- each fully paid up` |
| `Distinctive Number range` | `1 To 197142600` |
| **`Scrip ID on BOLT System`** | **`ASKAUTOLTD`** |
| **`Abbreviated Name on BOLT System`** | **`ASKAUTOLTD`** |
| **`Scrip Code`** | **`544022`** |
| **`ISIN No.`** | **`INE491J01022`** |
| `Market Lot` | `1` |
| `Issue Price for the current Public issue` | `Rs. 282/- per share (Face Value of Rs. 2/- and premium of Rs. 280/-)` |
| `Date of Allotment in the public issue:` | `November 10, 2023` |
| `Pari Pasu` | `Yes` |
| `Financial Year` | `Mar-31` |
| `Lock in detail` / `Shareholding Pattern` | `As per Annexure I` / `As per Annexure II` |
| SPOS Clause `b)` | Special Pre-open Session (SPOS) on `Wednesday, November 15, 2023` (ref BSE Notice `20120216-29` dated February 16, 2012) |
| Registrar (`e)`) | `Link Intime India Private Limited` (`SEBI Registration No: INR000004058`, contact `Shanti Gopalkrishnan`, `askauto.ipo@linkintime.co.in`) |

### 4.2 Attachment PDF Validation (`EV-0A` & `EV-0B`)

- **`EV-0A` — `20231113-37-Annexure-I.pdf` (`194,351` B):** Valid unencrypted `%PDF-1.7` (`1` page, `/Pages /Count 1`, `startxref` offset `193809` pointing to `xref\n0 23`, trailing `%%EOF`, `3/3` `FlateDecode` streams decompressed cleanly). Producer `Microsoft: Print To PDF`, title `Company Lock in.xls`, creation/mod timestamp `2023-11-13T17:22:03+05:30`. Signed text dated `13.11.2023` by CS Rajani Sharma (`A14391`); no embedded digital signature. Establishes lock-in schedule totaling `19,71,42,600` equity shares (`1`–`197142600`). *Minor typo:* footnote `#i)` writes `44,35,174` while table row 2 writes `44,35,714` (`44,35,702 + 44,35,714 = 88,71,416`, matching `EV-0B` public locked-in total).
- **`EV-0B` — `20231113-37-Annexure-II.pdf` (`1,079,616` B):** Valid unencrypted linearized `%PDF-1.7` (`7` pages, `/Pages /Count 7`, `8` `%%EOF` markers corresponding to ISO 32000-1 linearized first-page trailer `startxref 0` + main xref stream at `116` + `6` incremental signature xref streams ending at `1079245`, `62/62` `FlateDecode` streams decompressed cleanly). Producer `iLovePDF`, creation `2023-11-11T15:51:26+05:30`. Carries `7` incremental `/Adobe.PPKLite` (`adbe.pkcs7.detached`) digital signatures by `CN = RAJANI SHARMA` (`2023-11-11T15:51:26+05:30` through `2023-11-11T15:53:12+05:30`, issuer `e-Mudhra Sub CA for Class 3 Individual 2022` / embedded root `CCA India 2022`). All `7/7` signatures pass `openssl cms -verify -binary -noverify` (`CMS Verification successful`); signature #7 `/ByteRange [0, 1048596, 1076940, 2676]` covers all `1,079,616` bytes. *(X.509 CA trust-store and live CRL/OCSP revocation validation were not performed offline.)* Establishes Reg. 31(1)(a) post-issue shareholding pattern as on `10.11.2023` (`197,142,600` total; `167,571,210` promoter `85.00%`; `29,571,390` public `15.00%`; `8,871,416` public locked-in).

---

## 5. Corroborating Statutory Filing Evidence (`EV-1` & `EV-2`, Unchanged from `v1.0`)

- **`EV-1` — `ASKAUTOLTD_12032024153007_SKM_C226i24031215200.pdf` (`PDF 1.6`, 9 pages, scanned + OCR, `2024-02-05`):** Cover letter wet-signed by CS Rajani Sharma (`ACS14391`, p. 1) addressed to BSE (`544022`) and NSE (`ASKAUTOLTD`), footer `CIN: L34300DL1988PLC030342`. Walker Chandiok & Co LLP (`FRN: 001076N/N500013`, Ashish Gera `508685`) Limited Review Reports (`UDIN: 24508685BKEUCQ4356` p. 3, `24508685BKEUCP4732` p. 6). Note 3 on pp. 4 & 8 confirms listing on BSE and NSE on `15 November 2023`. PDF created `2024-03-12T15:20:06+05:30` (`36` days after Board meeting); no embedded cryptographic signature.
- **`EV-2` — `932affa9-64bd-41e6-857d-f161ba4e3026.pdf` (`PDF 1.7`, 273 pages, `2024-07-27`):** Cover letter digitally signed `/Adobe.PPKLite` by `RAJANI SHARMA` (`2024-07-27T12:39:38+05:30`, `/ByteRange [0 82419 115737 5664438]` covering all `5,780,175` bytes; offline X.509 trust/revocation not validated). Statutory Audit UDINs `24508685BKEUEG5396` (p. 116) & `24508685BKEUEH6457` (p. 191); MR-3 UDIN `F005740F000397331` (p. 48). Initial `2024-07-27` Reg 34 filing. Key pages: p. 1 (cover), p. 37 / printed p. 34 (`13 November 2023` approval; `15 November 2023` listing), pp. 47–48 (MR-3), pp. 58 & 69 (CG report), **p. 71 / printed p. 68** (item `g. Stock Code` prints **`ASK (544022)`** — source discrepancy documented below; item `h.` Nov-23 BSE prices), pp. 128, 147, 200, 220 (Notes 1 & 13(x)).

---

## 6. Reference Comparison Against Pinned D05 Evidence *(Unchanged)*

| Pinned Artifact | SHA-256 | Row / Lines | Recorded `ASKAUTOLTD` Values | Comparison vs. `EV-0` (`20231113-37`) |
|---|---|---|---|---|
| `evidence/D05-Wave3/D05_Wave3_EQ_Source_and_Evidence_Bundle_2026-11-07.zip` | `6332b050132a160e89e5906d131e12535ac1105d4b781330fa63f0e0af1d41f4` | Bundle | Wave-3 source bundle (Nov 2026) | — |
| `... :: 01_source_material/BSE/BSE_ACTIVE_EQUITY_CLEANED.csv` | `66362fc392c820656ebfb0ab960da8d920a643e980bd3895c93418ae6c9a9947` | Line `4175` *(orig L4177)* | `544022`, `ASK Automotive Limited`, Security Id `ASKAUTOLTD`, Status `Active`, Group `'B '`, FV `2.00`, ISIN `INE491J01022`, Equity — no listing-date column | **Exact match** (including literal `'B '` trailing space and `ASKAUTOLTD`) |
| `evidence/D05-Wave3/deposit-2026-11-08/arena_bse_identity_bridged.deposit.csv` | `307cf96d3afb2568f4c10091b6bc8c2a5a195ab476fd862c82ede46615530c99` | Line `198` | Exact-ISIN join to BSE scrip code `544022` | **Match** |
| `evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json` | `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4` | Lines `6543–6576` | BSE `symbol: "ASKAUTOLTD"`, `scripCode: "544022"`, `status: "ACTIVE"`; legacy `cin: "L96396MH1989PLC942269"` *(overridden by W12 overlay)* | **Match on BSE identifiers** (`EV-0` omits CIN) |
| `... :: 01_source_material/NSE/EQUITY_L(1).csv` | `da7eb83cf21156cca3a8bcc5b94ea55f825ff7348e02c89abc51658788361fa5` | Line `226` | NSE `EQ`, `DATE OF LISTING = 15-NOV-2023` | Independent NSE date (not substituted) |

---

## 7. Resolution of Prior `v1.0` Limitations & Retained Limitations

### 7.1 Prior `v1.0` Limitations Updated by BSE Notice `20231113-37` (`EV-0`)

| `v1.0` Code | `v1.1` Status | Resolution Basis |
|---|---|---|
| `ISSUER_ORIGINATED_STATUTORY_FILINGS` | **Superseded as sole basis** | Primary exchange-issued BSE Notice `20231113-37` (`EV-0`) is now custodied; `EV-1`/`EV-2` retained as corroborating issuer statutory filings. |
| `BSE_LISTING_NOTICE_NOT_RETRIEVED` | **Resolved** | Raw HTML (`EV-0`) and official PDF attachments (`EV-0A`, `EV-0B`) are preserved verbatim with verified SHA-256 digests. |
| `HISTORICAL_BSE_GROUP_B_UNVERIFIED` | **Resolved for admission day (`2023-11-15`) only** | `EV-0` explicitly records exact source value `'B '` on admission day `2023-11-15`. Interim `2023-11-16`→`2026-11-06` history remains unverified (see below). |
| `BSE_STOCK_CODE_SYMBOL_CONFLICT_PRESERVED` | **Resolved for BSE Security ID; source discrepancy preserved** | `EV-0` establishes BOLT Scrip ID and abbreviated name `ASKAUTOLTD`, matching the Nov 2026 BSE master. The conflicting `ASK (544022)` print in `EV-2` (PDF p. 71 / printed p. 68) is preserved as a documented issuer-filing discrepancy; `ASK` is **not** aliased. |

### 7.2 Retained Limitations NOT Resolved by These Three Files

1. **`INTERIM_BSE_GROUP_HISTORY_UNVERIFIED`:** `EV-0` establishes admission-day group `'B '` (`2023-11-15`) and the pinned Wave-3 BSE master establishes `'B '` in November 2026 (bundle `2026-11-07`). No continuous daily history (`2023-11-16` through `2026-11-06`) was audited to rule out temporary surveillance/group transitions.
2. **`BSE_NOTICE_DYNAMIC_HTML_FORMAT`:** BSE serves pre-`14/03/2026` notice `20231113-37` canonically as an ASP.NET WebForms HTML response (containing a `37,016`-char `__VIEWSTATE` payload and no embedded cryptographic exchange signature), not a static PDF under `/downloads/UploadDocs/Notices/`. Future HTTP fetches may differ in raw bytes if dynamic page state varies; this custody pins `d713f03248af3e3f5534accb887af2d0f627e71a08a7d9d0710110112cabb040`.
3. **`BSE_NOTICE_LATER_CORRIGENDA_NOT_EXHAUSTIVELY_AUDITED`:** Same-day notices `20231113-38` through `20231113-58` (plus blank `-59`/`-60` and holiday `20231114-1`) contain no corrigendum to `20231113-37`, and targeted web searches surfaced none; however, earlier `20231113-2..34` and subsequent dates (`20231115-*` onward) were not exhaustively enumerated.
4. **`BSE_NOTICE_OMITS_CIN_AND_MINOR_SOURCE_ANOMALIES`:** `EV-0` does not print MCA CIN (`L34300DL1988PLC030342` remains evidenced by `EV-1`/`EV-2` and W12 overlay, separate from the legacy D05 JSON `L96396MH1989PLC942269` defect). Paragraph lettering in `EV-0` skips `d)` (`a, b, c, e, f`), and `EV-0A` footnote `#i)` transposes `44,35,174` vs table row 2 `44,35,714`.
5. **`ANNEXURE_PDF_SIGNATURE_CHAIN_NOT_VALIDATED_OFFLINE`:** `EV-0A` has no embedded digital signature. `EV-0B` passes `7/7` `openssl cms -verify -binary -noverify` digest checks (and `EV-2` has an intact full-file `/ByteRange`), but X.509 trust-store chain and live CRL/OCSP revocation validation were not performed offline.
6. **`FY24_AR_SYMBOL_DISCREPANCY_PRESERVED_IN_FILING`:** The conflicting text `ASK (544022)` remains physically present in `EV-2` (FY24 AR PDF p. 71 / printed p. 68) and is retained explicitly as a source discrepancy.
7. **`NO_BSE_BHAVCOPY_OR_BSE_MASTER_LISTING_DATE_COLUMN`:** Neither a `2023-11-15` BSE equity bhavcopy nor a BSE scrip master carrying a `Listing Date` column is held locally.

---

## 8. Unchanged Frozen Artifacts & Remaining Decisions *(NOT Approved Here)*

- **Unchanged frozen artifacts:** `W12-ODR-GROUP1-2026-12-06.md` (`aced990c...`), `d05_security_master_authenticated_universe_2026-11-08.json` (`b555fd28...`), `src/identity/d05_listing_corrections.ts` (git blob SHA-1 `1c6b4248...`), `evidence/integration/w12-governed-overlay-2026-12-06/` (`w12_governed_overlay_65.json` `3621fead...`, `w12_irr_listing_variant_supplement_v1.json` `2845f552...`), staged Order 8 handoff `evidence/integration/w12-order8-identity-handoff-2026-12-06/`, `MAPPING-1` / omitted `MAPPING-2` outputs, remote IRR contracts, and installed local identity store (`C:\iips-data\investment\identity`).
- **Remaining unapproved decisions (before any BSE row emission, retirement of NSE `seriesVariants: ["B"]`, or handoff regeneration):**
  1. **`W04 D4-c` (`IRR_CLOSED_LISTING_SERIES`):** Whether/how to represent BSE group `'B'` against IRR's closed `LISTING_SERIES` (`['EQ','BE','BZ','N1','W1','SM','IT','MT']` in `iips-platform/src/investment/contracts/ids.ts:205`).
  2. **`BSE_SYMBOL_CONVENTION_UNDECIDED`:** Cross-repo canonical BSE listing symbol convention for IRR `listing-map.json` — BOLT Scrip ID (`ASKAUTOLTD`) vs numeric scrip code (`544022`). *(Factually, BSE's BOLT Scrip ID is `ASKAUTOLTD` per `EV-0`, but IRR cross-repo naming policy still requires selection.)*
  3. **`D5-A` (`BSE_LISTING_EMISSION_NOT_AUTHORIZED`):** Whether to emit a governed BSE listing row for `INE491J01022` (e.g., proposed `IN:BSE:ASKAUTOLTD:B:EQUITY`), retire `seriesVariants: ["B"]` on `IN:NSE:ASKAUTOLTD:EQ:EQUITY`, confirm BSE capture scope across the remaining 63 dual-listed holdings in scope-65 for local rev-5, and regenerate/install a new 65-holding identity handoff.
