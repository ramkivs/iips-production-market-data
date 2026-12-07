# W12 — 65-Holding NSE L1–L4 Classification Remediation Report

| Field | Value |
|---|---|
| **Overlay Version** | `W12-OVERLAY-2026-12-06-V1` |
| **Contract Schema** | `IPD_L1_L4_CLASSIFICATION_V1` (in `src/contracts/d05_security_master.ts`) |
| **Taxonomy Source / Version** | NSE Indices Ltd. Industry Classification Structure (`July 2023`, local zip member SHA-256 `8ae58cbd10d7dd5184d76cfec6486f91c019026c8de329432b69c54ff7235f8b`) |
| **Live Exchange Quote Attribution** | `https://www.nseindia.com/get-quotes/equity?symbol=<SYMBOL>` (`04-Dec-2026 16:00:00 IST`, fetched `2026-12-06 UTC`) |
| **Controlling ODR** | `docs/integration/W12-ODR-GROUP1-2026-12-06.md` (`v1.0`, SHA-256 `aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f`) |
| **Immutable D05 Base** | `evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json` (SHA-256 `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4`) — **NOT MUTATED** |

> **Proprietary Source Notice:** NSE Indices Ltd. Industry Classification Structure (July 2023) is proprietary to NSE Indices Limited; prior consent is required for commercial use or redistribution.

## 1. Executive Summary & Hierarchy Invariants

- **Concept separation enforced:** Exchange classification (`classification.l1`–`l4`) is stored strictly separately from IRR's 13-sector consumer vocabulary (`irrSectorMapping`). `Basic_Ind_Code` (`IN#########`, 11 chars) lives **exclusively** in `classification.l4.code` — validator `validateIndustryClassificationHierarchyV1()` rejects any attempt to write an `IN\d{9}` code into `l1`, `l2`, or `l3`.
- **Legacy flat field compatibility:** On overlay-hydrated `SecurityMasterEntity` objects, `entity.sector` is set to **NSE L2 (`Sector`)** and `entity.industry` is set to **NSE L4 (`Basic Industry`)**, matching D05's baseline convention while exposing full `entity.classification` (`l1`–`l4` with codes & provenance).
- **Flat D05 text remediation count:** **`61` / 65** holdings had corrupted/wrong D05 `sector`/`industry` pairs remediated (e.g. `SIYSIL` was `Auto Components / Auto Components & Parts`, `RATEGAIN` was `Power / Power Generation`, `BANKBARODA` was `Capital Goods / Industrial Products`, `EMSLIMITED` was moved to `Utilities / Waste Management`). Only **`4` / 65** holdings (`EPACKPEB`, `INFY`, `RAJOOENG`, `SALASAR`) already carried matching L2/L4 flat strings in D05 and were upgraded with full L1–L4 codes and provenance.
- **Unique L4 Basic Industries across 65 holdings:** **`44`** distinct `Basic_Ind_Code` categories.
- **Live NSE quote comma normalization noted (3 holdings):** `OSWALPUMPS` & `SHAKTIPUMP` display `Compressors Pumps & Diesel Engines` on live NSE quotes vs codebook `Compressors, Pumps & Diesel Engines` (`IN070205017`); `PRECWIRE` displays `Aluminium Copper & Zinc Products` vs codebook `Aluminium, Copper & Zinc Products` (`IN070205014`). Both the exact July 2023 codebook name (`l4.name`) and the verbatim live quote string (`liveQuoteDisplayL4`) are preserved.
- **IRR Consumer-Sector Mapping Scope (no unratified mappings invented):**
  - **`5` `OWNER_APPROVED_MAPPING` (ODR `D2a`–`D2e`):** `SIYSIL` → `Consumer`, `MATRIMONY` → `Consumer`, `MUFTI` → `Consumer` (`Speciality Retail` ONLY), `VMM` → `Consumer`, `LANDMARK` → `Auto`.
  - **`4` `OWNER_APPROVED_UNCLASSIFIED` (ODR `D3` Services):** `ECOSMOBLTY`, `GATEWAY`, `GPPL`, `IGIL` → explicitly `UNCLASSIFIED` (remain eligible in roster).
  - **`56` `NOT_DECIDED_IN_GROUP1_ODR`:** `irrSectorMapping.sector` is explicitly `null` (consumer-side mapping rule belongs in IRR `DEP-6` and is NOT fabricated here).

### Distribution by NSE L1 Macro-Economic Sector

| L1 Macro-Economic Sector | Holdings |
|---|---:|
| Industrials | 23 |
| Consumer Discretionary | 9 |
| Commodities | 8 |
| Financial Services | 7 |
| Services | 4 |
| Healthcare | 3 |
| Information Technology | 3 |
| Utilities | 3 |
| Energy | 2 |
| Fast Moving Consumer Goods | 2 |
| Telecommunication | 1 |

## 2. Special Decision Summaries (`D2`, `D3`, `D5`, `D6`)

- **`D2a` `SIYSIL` (`INE076B01028`):** `IN02` Consumer Discretionary → `IN0203` **Textiles** → `IN020301` Textiles & Apparels → `IN020301002` **Other Textile Products** | Separate IRR: **`Consumer`**.
- **`D2b` `MATRIMONY` (`INE866R01028`):** `IN02` Consumer Discretionary → `IN0206` **Consumer Services** → `IN020603` Retailing → `IN020603005` **Internet & Catalogue Retail** | Separate IRR: **`Consumer`**.
- **`D2c` `MUFTI` (`INE220Q01020`):** `IN02` Consumer Discretionary → `IN0206` **Consumer Services** → `IN020603` Retailing → `IN020603001` **Speciality Retail** *(only — no alternative label)* | Separate IRR: **`Consumer`**.
- **`D2d` `VMM` (`INE01EA01019`):** `IN02` Consumer Discretionary → `IN0206` **Consumer Services** → `IN020603` Retailing → `IN020603003` **Diversified Retail** | Separate IRR: **`Consumer`**.
- **`D2e` `LANDMARK` (`INE559R01029`):** `IN02` Consumer Discretionary → `IN0201` **Automobile and Auto Components** → `IN020101` Automobiles → `IN020101004` **Auto Dealer** | Separate IRR: **`Auto`**.
- **`D3` Services (`4` holdings — explicit IRR `UNCLASSIFIED`, eligible):** `ECOSMOBLTY` (`IN090102004` Road Transport), `GATEWAY` (`IN090102002` Logistics Solution Provider), `GPPL` (`IN090103002` Port & Port services), `IGIL` (`IN090104004` Diversified Commercial Services).
- **`D5` `ASKAUTOLTD` (`INE491J01022`):** Authoritative listing **NSE `EQ`** (`IN:NSE:ASKAUTOLTD:EQ:EQUITY`); raw broker `:B` (`ISIN:INE491J01022:B`) preserved in discrepancy metadata.
- **`D6a` `GEEKAYWIRE` (`INE669X01032`):** NSE-only (`UNLISTED-BSE`); `bseExclusionIsins` retained via superseding PA supplement; NOT an eligibility failure.
- **`D6b` `GRAUWEIL` (`INE266D01021`):** Live NSE status **`Permitted to trade`** (since `20-Apr-2026`), primary listing BSE `505710`; distinct from CIN `L74999MH1957PLC010975`.

## 3. Full 65-Holding L1–L4 Classification Matrix

| # | Symbol | ISIN | Prior D05 `sector / industry` | Changed? | L1 (`MES_Code`) | L2 (`Sect_Code`) | L3 (`Ind_Code`) | L4 (`Basic_Ind_Code`) | Separate IRR Sector | Decision |
|---:|---|---|---|---|---|---|---|---|---|---|
| 1 | `AGI` | `INE415A01038` | Auto Components / Auto Components & Parts | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Products (`IN070205`) | Packaging (`IN070205008`) | *`null` (pending IRR)* | — |
| 2 | `AJAXENGG` | `INE274Y01021` | Chemicals / Chemicals & Petrochemicals | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Agricultural, Commercial & Construction Vehicles (`IN070202`) | Construction Vehicles (`IN070202003`) | *`null` (pending IRR)* | — |
| 3 | `ARIHANTCAP` | `INE420B01036` | Capital Goods / Industrial Products | YES | Financial Services (`IN05`) | Financial Services (`IN0501`) | Capital Markets (`IN050103`) | Stockbroking & Allied (`IN050103006`) | *`null` (pending IRR)* | — |
| 4 | `ARROWGREEN` | `INE570D01018` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Products (`IN070205`) | Packaging (`IN070205008`) | *`null` (pending IRR)* | — |
| 5 | `ASHOKA` | `INE442H01029` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Construction (`IN0701`) | Construction (`IN070101`) | Civil Construction (`IN070101001`) | *`null` (pending IRR)* | — |
| 6 | `ASKAUTOLTD` | `INE491J01022` | Capital Goods / Industrial Products | YES | Consumer Discretionary (`IN02`) | Automobile and Auto Components (`IN0201`) | Auto Components (`IN020102`) | Auto Components & Equipments (`IN020102001`) | *`null` (pending IRR)* | — |
| 7 | `BANKBARODA` | `INE028A01039` | Capital Goods / Industrial Products | YES | Financial Services (`IN05`) | Financial Services (`IN0501`) | Banks (`IN050102`) | Public Sector Bank (`IN050102001`) | *`null` (pending IRR)* | — |
| 8 | `BHARATCOAL` | `INE05XR01022` | Capital Goods / Industrial Products | YES | Energy (`IN03`) | Oil, Gas & Consumable Fuels (`IN0301`) | Consumable Fuels (`IN030104`) | Coal (`IN030104001`) | *`null` (pending IRR)* | — |
| 9 | `BLUEJET` | `INE0KBH01020` | Financial Services / Non Banking Financial Company (NBFC) | YES | Healthcare (`IN06`) | Healthcare (`IN0601`) | Pharmaceuticals & Biotechnology (`IN060101`) | Pharmaceuticals (`IN060101001`) | *`null` (pending IRR)* | — |
| 10 | `CRAMC` | `INE218I01013` | Capital Goods / Industrial Products | YES | Financial Services (`IN05`) | Financial Services (`IN0501`) | Capital Markets (`IN050103`) | Asset Management Company (`IN050103001`) | *`null` (pending IRR)* | — |
| 11 | `DAMCAPITAL` | `INE284H01025` | Agricultural Food & Products / Packaged Foods | YES | Financial Services (`IN05`) | Financial Services (`IN0501`) | Capital Markets (`IN050103`) | Stockbroking & Allied (`IN050103006`) | *`null` (pending IRR)* | — |
| 12 | `ECOSMOBLTY` | `INE06HJ01020` | Capital Goods / Industrial Products | YES | Services (`IN09`) | Services (`IN0901`) | Transport Services (`IN090102`) | Road Transport (`IN090102004`) | **`UNCLASSIFIED`** | `D3` |
| 13 | `ELECON` | `INE205B01031` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Electrical Equipment (`IN070203`) | Heavy Electrical Equipment (`IN070203001`) | *`null` (pending IRR)* | — |
| 14 | `EMAMILTD` | `INE548C01032` | Capital Goods / Industrial Products | YES | Fast Moving Consumer Goods (`IN04`) | Fast Moving Consumer Goods (`IN0401`) | Personal Products (`IN040105`) | Personal Care (`IN040105001`) | *`null` (pending IRR)* | — |
| 15 | `EMSLIMITED` | `INE0OV601013` | Chemicals / Chemicals & Petrochemicals | YES | Utilities (`IN11`) | Utilities (`IN1102`) | Other Utilities (`IN110201`) | Waste Management (`IN110201002`) | *`null` (pending IRR)* | — |
| 16 | `ENGINERSIN` | `INE510A01028` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Construction (`IN0701`) | Construction (`IN070101`) | Civil Construction (`IN070101001`) | *`null` (pending IRR)* | — |
| 17 | `EPACKPEB` | `INE0MLS01022` | Capital Goods / Industrial Products | No *(codes added)* | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Manufacturing (`IN070204`) | Industrial Products (`IN070204008`) | *`null` (pending IRR)* | — |
| 18 | `FCL` | `INE045J01034` | Chemicals / Chemicals & Petrochemicals | YES | Commodities (`IN01`) | Chemicals (`IN0101`) | Chemicals & Petrochemicals (`IN010101`) | Specialty Chemicals (`IN010101002`) | *`null` (pending IRR)* | — |
| 19 | `GATEWAY` | `INE079J01017` | Capital Goods / Industrial Products | YES | Services (`IN09`) | Services (`IN0901`) | Transport Services (`IN090102`) | Logistics Solution Provider (`IN090102002`) | **`UNCLASSIFIED`** | `D3` |
| 20 | `GEEKAYWIRE` | `INE669X01032` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Products (`IN070205`) | Iron & Steel Products (`IN070205015`) | *`null` (pending IRR)* | — |
| 21 | `GENUSPOWER` | `INE955D01029` | Healthcare / Pharmaceuticals | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Electrical Equipment (`IN070203`) | Other Electrical Equipment (`IN070203002`) | *`null` (pending IRR)* | — |
| 22 | `GHCL` | `INE539A01019` | Textiles, Apparel & Luxury Goods / Apparel & Retail | YES | Commodities (`IN01`) | Chemicals (`IN0101`) | Chemicals & Petrochemicals (`IN010101`) | Commodity Chemicals (`IN010101001`) | *`null` (pending IRR)* | — |
| 23 | `GMRP&UI` | `INE0CU601026` | Information Technology / Computers - Software & Consulting | YES | Utilities (`IN11`) | Power (`IN1101`) | Power (`IN110101`) | Power Generation (`IN110101004`) | *`null` (pending IRR)* | — |
| 24 | `GPPL` | `INE517F01014` | Information Technology / Computers - Software & Consulting | YES | Services (`IN09`) | Services (`IN0901`) | Transport Infrastructure (`IN090103`) | Port & Port services (`IN090103002`) | **`UNCLASSIFIED`** | `D3` |
| 25 | `GRAUWEIL` | `INE266D01021` | Capital Goods / Industrial Products | YES | Commodities (`IN01`) | Chemicals (`IN0101`) | Chemicals & Petrochemicals (`IN010101`) | Commodity Chemicals (`IN010101001`) | *`null` (pending IRR)* | — |
| 26 | `HSCL` | `INE019C01026` | Capital Goods / Industrial Products | YES | Commodities (`IN01`) | Chemicals (`IN0101`) | Chemicals & Petrochemicals (`IN010101`) | Carbon Black (`IN010101003`) | *`null` (pending IRR)* | — |
| 27 | `IDFCFIRSTB` | `INE092T01019` | Capital Goods / Industrial Products | YES | Financial Services (`IN05`) | Financial Services (`IN0501`) | Banks (`IN050102`) | Private Sector Bank (`IN050102002`) | *`null` (pending IRR)* | — |
| 28 | `IGIL` | `INE0Q9301021` | Agricultural Food & Products / Packaged Foods | YES | Services (`IN09`) | Services (`IN0901`) | Commercial Services & Supplies (`IN090104`) | Diversified Commercial Services (`IN090104004`) | **`UNCLASSIFIED`** | `D3` |
| 29 | `IIFLCAPS` | `INE489L01022` | Capital Goods / Industrial Products | YES | Financial Services (`IN05`) | Financial Services (`IN0501`) | Capital Markets (`IN050103`) | Stockbroking & Allied (`IN050103006`) | *`null` (pending IRR)* | — |
| 30 | `INDRAMEDCO` | `INE681B01017` | Capital Goods / Industrial Products | YES | Healthcare (`IN06`) | Healthcare (`IN0601`) | Healthcare Services (`IN060103`) | Hospital (`IN060103001`) | *`null` (pending IRR)* | — |
| 31 | `INFY` | `INE009A01021` | Information Technology / Computers - Software & Consulting | No *(codes added)* | Information Technology (`IN08`) | Information Technology (`IN0801`) | IT - Software (`IN080101`) | Computers - Software & Consulting (`IN080101001`) | *`null` (pending IRR)* | — |
| 32 | `INTLCONV` | `INE575C01027` | Healthcare / Pharmaceuticals | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Manufacturing (`IN070204`) | Industrial Products (`IN070204008`) | *`null` (pending IRR)* | — |
| 33 | `JAIBALAJI` | `INE091G01026` | Capital Goods / Industrial Products | YES | Commodities (`IN01`) | Metals & Mining (`IN0103`) | Ferrous Metals (`IN010301`) | Iron & Steel (`IN010301004`) | *`null` (pending IRR)* | — |
| 34 | `JAMNAAUTO` | `INE039C01032` | Capital Goods / Industrial Products | YES | Consumer Discretionary (`IN02`) | Automobile and Auto Components (`IN0201`) | Auto Components (`IN020102`) | Auto Components & Equipments (`IN020102001`) | *`null` (pending IRR)* | — |
| 35 | `JKIL` | `INE576I01022` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Construction (`IN0701`) | Construction (`IN070101`) | Civil Construction (`IN070101001`) | *`null` (pending IRR)* | — |
| 36 | `JPL` | `INE0BJO01010` | Capital Goods / Industrial Products | YES | Telecommunication (`IN10`) | Telecommunication (`IN1001`) | Telecom - Services (`IN100101`) | Telecom - Cellular & Fixed line services (`IN100101001`) | *`null` (pending IRR)* | — |
| 37 | `KMSUGAR` | `INE157H01023` | Capital Goods / Industrial Products | YES | Fast Moving Consumer Goods (`IN04`) | Fast Moving Consumer Goods (`IN0401`) | Agricultural Food & other Products (`IN040101`) | Sugar (`IN040101002`) | *`null` (pending IRR)* | — |
| 38 | `KPEL` | `INE127T01021` | Capital Goods / Industrial Products | YES | Utilities (`IN11`) | Power (`IN1101`) | Power (`IN110101`) | Power Generation (`IN110101004`) | *`null` (pending IRR)* | — |
| 39 | `KROSS` | `INE0O6601022` | Capital Goods / Industrial Products | YES | Consumer Discretionary (`IN02`) | Automobile and Auto Components (`IN0201`) | Auto Components (`IN020102`) | Auto Components & Equipments (`IN020102001`) | *`null` (pending IRR)* | — |
| 40 | `LANDMARK` | `INE559R01029` | Capital Goods / Industrial Products | YES | Consumer Discretionary (`IN02`) | Automobile and Auto Components (`IN0201`) | Automobiles (`IN020101`) | Auto Dealer (`IN020101004`) | **`Auto`** | `D2e` |
| 41 | `MATRIMONY` | `INE866R01028` | Capital Goods / Industrial Products | YES | Consumer Discretionary (`IN02`) | Consumer Services (`IN0206`) | Retailing (`IN020603`) | Internet & Catalogue Retail (`IN020603005`) | **`Consumer`** | `D2b` |
| 42 | `MONARCH` | `INE903D01011` | Capital Goods / Industrial Products | YES | Financial Services (`IN05`) | Financial Services (`IN0501`) | Capital Markets (`IN050103`) | Stockbroking & Allied (`IN050103006`) | *`null` (pending IRR)* | — |
| 43 | `MUFTI` | `INE220Q01020` | Capital Goods / Industrial Products | YES | Consumer Discretionary (`IN02`) | Consumer Services (`IN0206`) | Retailing (`IN020603`) | Speciality Retail (`IN020603001`) | **`Consumer`** | `D2c` |
| 44 | `OSWALPUMPS` | `INE0BYP01024` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Products (`IN070205`) | Compressors, Pumps & Diesel Engines (`IN070205017`) | *`null` (pending IRR)* | — |
| 45 | `PANAMAPET` | `INE305C01029` | Information Technology / Computers - Software & Consulting | YES | Energy (`IN03`) | Oil, Gas & Consumable Fuels (`IN0301`) | Petroleum Products (`IN030103`) | Lubricants (`IN030103002`) | *`null` (pending IRR)* | — |
| 46 | `PARADEEP` | `INE088F01024` | Capital Goods / Industrial Products | YES | Commodities (`IN01`) | Chemicals (`IN0101`) | Fertilizers & Agrochemicals (`IN010102`) | Fertilizers (`IN010102001`) | *`null` (pending IRR)* | — |
| 47 | `PDMJEPAPER` | `INE865T01018` | Agricultural Food & Products / Packaged Foods | YES | Commodities (`IN01`) | Forest Materials (`IN0104`) | Paper, Forest & Jute Products (`IN010401`) | Paper & Paper Products (`IN010401001`) | *`null` (pending IRR)* | — |
| 48 | `PRECWIRE` | `INE372C01037` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Products (`IN070205`) | Aluminium, Copper & Zinc Products (`IN070205014`) | *`null` (pending IRR)* | — |
| 49 | `PREMIERPOL` | `INE309M01020` | Financial Services / Non Banking Financial Company (NBFC) | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Products (`IN070205`) | Plastic Products - Industrial (`IN070205009`) | *`null` (pending IRR)* | — |
| 50 | `RAJOOENG` | `INE535F01024` | Capital Goods / Industrial Products | No *(codes added)* | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Manufacturing (`IN070204`) | Industrial Products (`IN070204008`) | *`null` (pending IRR)* | — |
| 51 | `RATEGAIN` | `INE0CLI01024` | Power / Power Generation | YES | Information Technology (`IN08`) | Information Technology (`IN0801`) | IT - Software (`IN080101`) | Computers - Software & Consulting (`IN080101001`) | *`null` (pending IRR)* | — |
| 52 | `SALASAR` | `INE170V01027` | Capital Goods / Industrial Products | No *(codes added)* | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Manufacturing (`IN070204`) | Industrial Products (`IN070204008`) | *`null` (pending IRR)* | — |
| 53 | `SHAKTIPUMP` | `INE908D01010` | Power / Power Generation | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Products (`IN070205`) | Compressors, Pumps & Diesel Engines (`IN070205017`) | *`null` (pending IRR)* | — |
| 54 | `SHARDAMOTR` | `INE597I01028` | Auto Components / Auto Components & Parts | YES | Consumer Discretionary (`IN02`) | Automobile and Auto Components (`IN0201`) | Auto Components (`IN020102`) | Auto Components & Equipments (`IN020102001`) | *`null` (pending IRR)* | — |
| 55 | `SIGMA` | `INE0A0S01028` | Auto Components / Auto Components & Parts | YES | Information Technology (`IN08`) | Information Technology (`IN0801`) | IT - Services (`IN080102`) | IT Enabled Services (`IN080102001`) | *`null` (pending IRR)* | — |
| 56 | `SIYSIL` | `INE076B01028` | Auto Components / Auto Components & Parts | YES | Consumer Discretionary (`IN02`) | Textiles (`IN0203`) | Textiles & Apparels (`IN020301`) | Other Textile Products (`IN020301002`) | **`Consumer`** | `D2a` |
| 57 | `STEELCAS` | `INE124E01038` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Products (`IN070205`) | Castings & Forgings (`IN070205004`) | *`null` (pending IRR)* | — |
| 58 | `SUZLON` | `INE040H01021` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Electrical Equipment (`IN070203`) | Heavy Electrical Equipment (`IN070203001`) | *`null` (pending IRR)* | — |
| 59 | `THYROCARE` | `INE594H01019` | Chemicals / Chemicals & Petrochemicals | YES | Healthcare (`IN06`) | Healthcare (`IN0601`) | Healthcare Services (`IN060103`) | Healthcare Service Provider (`IN060103002`) | *`null` (pending IRR)* | — |
| 60 | `TITAGARH` | `INE615H01020` | Auto Components / Auto Components & Parts | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Manufacturing (`IN070204`) | Railway Wagons (`IN070204005`) | *`null` (pending IRR)* | — |
| 61 | `VISHNU` | `INE270I01022` | Capital Goods / Industrial Products | YES | Commodities (`IN01`) | Chemicals (`IN0101`) | Chemicals & Petrochemicals (`IN010101`) | Specialty Chemicals (`IN010101002`) | *`null` (pending IRR)* | — |
| 62 | `VMM` | `INE01EA01019` | Capital Goods / Industrial Products | YES | Consumer Discretionary (`IN02`) | Consumer Services (`IN0206`) | Retailing (`IN020603`) | Diversified Retail (`IN020603003`) | **`Consumer`** | `D2d` |
| 63 | `VSSL` | `INE050M01012` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Industrial Products (`IN070205`) | Iron & Steel Products (`IN070205015`) | *`null` (pending IRR)* | — |
| 64 | `WAAREERTL` | `INE299N01021` | Information Technology / Computers - Software & Consulting | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Electrical Equipment (`IN070203`) | Other Electrical Equipment (`IN070203002`) | *`null` (pending IRR)* | — |
| 65 | `WEBELSOLAR` | `INE855C01023` | Capital Goods / Industrial Products | YES | Industrials (`IN07`) | Capital Goods (`IN0702`) | Electrical Equipment (`IN070203`) | Other Electrical Equipment (`IN070203002`) | *`null` (pending IRR)* | — |
