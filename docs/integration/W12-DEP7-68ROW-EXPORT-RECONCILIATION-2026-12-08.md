# W12 — DEP-7: the 68-row broker export against the accepted 65-holding population

**Task:** reconcile the 68-row Dhan broker export with the accepted 65-holding Order-12 population,
classify every row, and identify the exact net difference and what governs it.
**Repository:** `ramkivs/iips-production-market-data` (IPD only).
**Base commit:** `d436edcd3c2986ea63e88f3c897a4719fd856b20` (`origin/main`, PR #279 merge).
**Date:** 2026-12-08.

## 1. The premise, corrected

The brief describes a three-row gap between a 68-row export and a 65-holding population, and asks which
three rows were dropped. **The evidence does not support a three-row drop, and no artifact records one.**
The two populations were built from different sources:

- the **68-row export** is a Dhan demat holdings statement as of 2026-11-06, reconciled by the owner against
  the Dhan Demat holdings statement (B-04; explicitly *not independently broker-authenticated*, and carrying
  no exchange-side evidence);
- the **65 holdings** are IRR's W15 active-holding roster (`outcomes-65.csv`, sha256 `90a864c8…`), joined by
  exact ISIN to the IPD D05 2026-11-08 master and carried into the governed overlay.

Their relationship is **64 shared rows, 4 export-only rows, 1 population-only row** — a symmetric difference
of five rows that nets to three only because the crossings nearly cancel. Any account that describes this as
"three rows were dropped" is arithmetically true (68 − 65 = 3) and substantively false.

The task label "D7" should also be read carefully. In the controlling ODR
(`W12-ODR-GROUP1-2026-12-06`, frozen `aced990c…`) decision **`D7`** is the missing-historical-corrections
decision, and outstanding dependency **`DEP-7`** is the PA-decision supersession for `GRAUWEIL`/`RATEGAIN`
(retaining `GEEKAYWIRE`). Neither is this work: the 68-row question comes from the B-06 / WS-A lineage
(`IIPS_V3_D05_B06_ROOT_CAUSE_INVESTIGATION_2026-11-08`). This record reconciles the export; it does not
execute or close ODR `DEP-7`, and it changes no ODR decision.

## 2. Artifacts of record

| Artifact | Path | SHA-256 |
| --- | --- | --- |
| Broker export — 68 rows, ISIN-bearing | `evidence/operator_drop/wave2-2026-11-06/source.csv` | `2dc1d1fba6e183cfa657652d0dab98daac570df6e3ef3adbbc8f2a397fcabd0d` |
| Observed Dhan UI surface — 68 rows, no ISIN/exchange | `evidence/integration/ws-a-dhan-68-row/dhan-web-ui-summary-68-reconstructed.csv` | `c44e3cdb06e2d49f88c46d61867444f8a301cdf71a068b0e3aa1d748e6d52f31` |
| Observed-row evidence (digit-string decompositions) | `evidence/integration/ws-a-dhan-68-row/rows.json` | `bfd0496e080fdd2c01f1033cf9adf2e33a218c589b9154bb5ae9ff5532a8c4d0` |
| Authenticated identity outcomes (3 RESOLVED / 65 UNRESOLVED) | `evidence/integration/ws-a-dhan-68-row/identity-outcomes-authenticated-2026-11-08.json` | `4712ebb2ef217c9ad80afd7f529648a1fb3eb386720677d71f6fca4fbb52fe13` |
| Authenticated D05 universe — 2,390 records, immutable | `evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json` | `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4` |
| Accepted 65-holding governed overlay | `evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json` | `3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346` |
| Listing evidence (NSE EQ series, BSE group) | DEP-4 container `evidence/D05-Wave3/D05_Wave3_EQ_Source_and_Evidence_Bundle_2026-11-07.zip` | `6332b050132a160e89e5906d131e12535ac1105d4b781330fa63f0e0af1d41f4` |

## 3. Method

1. **Same 68 positions, two surfaces.** The ISIN-free UI surface and the ISIN-bearing export join **68/68**
   by exact normalized display name, with 68 distinct names and zero duplicates. Three quantity fields differ
   by digit-boundary de-concatenation of the observed digit string (documented in `rows.json`); that is a
   numeric-representation artifact that touches no name and no ISIN.
2. **Governed identity key.** Each of the 68 export rows is matched to the accepted population by **exact
   ISIN**, not by name. This is the same ISIN-first path the governed resolver uses when an ISIN is supplied.
3. **Listing scope.** Each unmatched row is tested against the DEP-4-registered NSE master (`SERIES`) and BSE
   active-equity list (`Group`, `Status`), and against the authenticated D05 master.
4. **Reproducibility.** The report is generated from the artifacts above by a deterministic script and pinned
   by an offline verifier that re-reads the export, the overlay and the container.

## 4. Result

| Measure | Value |
| --- | --- |
| Export rows | **68** |
| Matched to an accepted holding (exact ISIN) | **64** |
| Outside the accepted population | **4** (3 outside universe scope, 1 in scope but not on the roster) |
| Duplicate or repeated representation | **0** |
| Unresolved identity or mapping discrepancy | **0** |
| Accepted population | **65** |
| Accepted holdings without an export row | **1** (INFY) |

Arithmetic, stated as it actually is:

```
68 export rows        = 64 matched + 3 outside universe scope + 1 in scope but not on the roster
65 accepted holdings  = 64 matched + 1 without an export row (INFY)
net difference 3      = (4 export-only) − (1 population-only)
gross difference 5    = 4 export-only + 1 population-only
```

An independent check falls out of the authenticated master: **65 of the 68 export ISINs are present in the
D05 authenticated universe, and exactly three are not** — `INE562X01013` (Univastu), `INE583V01021`
(Radhika Jeweltech), `INE721I01024` (National Stock Exchange of India). That is the same three-failure set
the B-06 root-cause investigation recorded (rows 44, 51, 63), reproduced here from the artifacts.

## 5. The four rows outside the population

| # | Broker row | ISIN | NSE series | BSE | In D05 master | Why it is outside |
|---:|---|---|---|---|---|---|
| 5 | Arkade Developers | `INE0QRL01017` | EQ (`ARKADE`) | group B, `544261`, Active | **yes** — `EQ_ARKADE_IN`, CIN `L84073MH1994PLC633213` | In scope and fully identified, but **absent from IRR's W15 65-holding roster**. No repository artifact explains the exclusion. |
| 44 | National Stock Exchange of India | `INE721I01024` | **absent** | group A, `544937`, Active | no | No NSE listing; the authorized universe is NSE CM EQ, so it fails closed `UNMAPPED_IDENTIFIER`. |
| 51 | Radhika Jeweltech | `INE583V01021` | **BE** | group T (SME/T2T), `540125` | no | NSE series `BE`, not `EQ`; outside the authorized universe. |
| 63 | Univastu | `INE562X01013` | **BE** | absent | no | NSE series `BE`, not `EQ`, and no BSE active-equity presence; outside the authorized universe. |

These are **scope and roster facts, not identity failures**: all four ISINs are structurally valid and
explicitly identified. The three `BE`/no-NSE rows fail closed by design under `AD-W1-AUTH-2026-01`; the B-06
root-cause record states that admitting them requires a new governance decision on universe scope, not a
technical fix.

## 6. The one accepted holding without an export row

`INFY` (`INE009A01021`) is one of the 65 and has **no row in the export**, by ISIN and by name. Its accepted
identity is the preserved `REL-1-INFOSYS-2026-11-06` record (CIN `L85110KA1981PLC013115`), not a position in
this Dhan demat statement. Whether INFY is held in another account, or outside the exported demat, is not
recorded anywhere in this repository — so no position, quantity or account is inferred here.

## 7. What the discrepancy does and does not affect

| Dimension | Effect | Basis |
| --- | --- | --- |
| Identity | **none** | all 64 matches bind on exact ISIN; zero ambiguous or conflicting identities |
| ISIN | **none** | 64/64 exact; no correction indicated; no ISIN invented for any holding |
| CIN | **none** | no CIN decision follows from the surplus rows; ARKADE's master CIN is unrelated to population membership |
| Symbol | **none** | no symbol conflict; the out-of-scope rows keep their exchange symbols in listing evidence only |
| Broker account representation | **present** | the export is a single Dhan demat snapshot; INFY has no position in it |
| Population scope | **present, and located** | 3 rows fall outside the authorized universe scope; 1 row is in scope but not on the IRR roster |

## 8. Owner decisions required

Recorded precisely; none is assumed, and none is executed by this record.

1. **`DEP7-OD-1` — universe scope.** Should `RADHIKA JEWELTECH` (`INE583V01021`, NSE `BE`), `UNIVASTU`
   (`INE562X01013`, NSE `BE`) and `NATIONAL STOCK EXCHANGE OF INDIA` (`INE721I01024`, no NSE listing) be
   admitted? Current position: they fail closed `UNMAPPED_IDENTIFIER` under `AD-W1-AUTH-2026-01`.
2. **`DEP7-OD-2` — roster composition.** Is `ARKADE DEVELOPERS` (`INE0QRL01017`) correctly absent from the IRR
   W15 roster, or an omission? It is NSE `EQ`, present in the authenticated master, and held in the export.
   IPD holds no roster-derivation record beyond the IRR hash reference.
3. **`DEP7-OD-3` — account representation.** Confirm where `INFY` is held, given it is one of the 65 and the
   demat export contains no position for it.

## 9. Preserved

The accepted 65-holding population (65 records, overlay digest `3621fead…`), all identity and classification
decisions, the four owner-ratified `UNCLASSIFIED` holdings (`ECOSMOBLTY`, `GATEWAY`, `GPPL`, `IGIL`), the 56
`null` sectors, the immutable 2026-11-08 D05 deposition (`b555fd28…`), the frozen 13-sector vocabulary, and
the DEP-4 custody records are unchanged. This record is additive only.

## 10. Verification

| Gate | Result |
| --- | --- |
| Offline verifier | **31 checks, 31 passed** |
| Focused regression tests (`tests/w12_dep7_export_reconciliation.test.ts`) | **12/12 pass** (DEP7-01 … DEP7-12) |
| `npm run build:tsc` | clean |
| `npm test` | **2,968 executed, 2,948 passed, 0 failed, 20 skipped**, exit 0 (`test-guard` OK) |

Artifact digests:

| File | SHA-256 |
| --- | --- |
| `export-68-to-population-65-reconciliation.json` | `4207578f5188a9e7a8c394d99e6526da89a9495a41b5610e57ac831223588fb8` |
| `verify-w12-dep7-export-reconciliation.mjs` | `37af0938a2ab2f83f36f4086894751cc846f2976aa3cbf365856c2219517e89e` |
| `README.md` | `3ad6b195ae9f7b24b525b44d9dbc54b3f6777061f2622f641b46b56e8a8499f2` |

## 11. Row-level reconciliation (all 68 rows)

| # | Broker row (verbatim) | ISIN | NSE series | Classification | Accepted holding |
|---:|---|---|---|---|---|
| 1 | Himadri Speciality Chemical | INE019C01026 | EQ | matched | HSCL |
| 2 | Vishal Mega Mart | INE01EA01019 | EQ | matched | VMM |
| 3 | Bank of Baroda | INE028A01039 | EQ | matched | BANKBARODA |
| 4 | Jamna Auto Industries | INE039C01032 | EQ | matched | JAMNAAUTO |
| 5 | Suzlon Energy | INE040H01021 | EQ | matched | SUZLON |
| 6 | Fineotex Chemical | INE045J01034 | EQ | matched | FCL |
| 7 | Vardhman Special Steels | INE050M01012 | EQ | matched | VSSL |
| 8 | Bharat Coking Coal | INE05XR01022 | EQ | matched | BHARATCOAL |
| 9 | ECOS Mobility & Hospitality | INE06HJ01020 | EQ | matched | ECOSMOBLTY |
| 10 | Siyaram Silk Mills | INE076B01028 | EQ | matched | SIYSIL |
| 11 | Gateway Distriparks | INE079J01017 | EQ | matched | GATEWAY |
| 12 | Paradeep Phosphates | INE088F01024 | EQ | matched | PARADEEP |
| 13 | Jai Balaji Industries | INE091G01026 | EQ | matched | JAIBALAJI |
| 14 | IDFC First Bank | INE092T01019 | EQ | matched | IDFCFIRSTB |
| 15 | Sigma Solve | INE0A0S01028 | EQ | matched | SIGMA |
| 16 | Jio Platforms | INE0BJO01010 | EQ | matched | JPL |
| 17 | Oswal Pumps | INE0BYP01024 | EQ | matched | OSWALPUMPS |
| 18 | RateGain Travel | INE0CLI01024 | EQ | matched | RATEGAIN |
| 19 | GMR Power & Urban Infra | INE0CU601026 | EQ | matched | GMRP&UI |
| 20 | Blue Jet Healthcare | INE0KBH01020 | EQ | matched | BLUEJET |
| 21 | EPack Prefab Technologies | INE0MLS01022 | EQ | matched | EPACKPEB |
| 22 | Kross | INE0O6601022 | EQ | matched | KROSS |
| 23 | EMS | INE0OV601013 | EQ | matched | EMSLIMITED |
| 24 | International Gemological Institute | INE0Q9301021 | EQ | matched | IGIL |
| 25 | Arkade Developers | INE0QRL01017 | EQ | outside population · not on roster | — |
| 26 | Steelcast | INE124E01038 | EQ | matched | STEELCAS |
| 27 | KP Energy | INE127T01021 | EQ | matched | KPEL |
| 28 | KM Sugar Mills | INE157H01023 | EQ | matched | KMSUGAR |
| 29 | Salasar Techno Engineering | INE170V01027 | EQ | matched | SALASAR |
| 30 | Elecon Engineering Company | INE205B01031 | EQ | matched | ELECON |
| 31 | Canara Robeco Asset Management Company | INE218I01013 | EQ | matched | CRAMC |
| 32 | Credo Brands Marketing (Mufti) | INE220Q01020 | EQ | matched | MUFTI |
| 33 | Grauer & Weil | INE266D01021 | EQ | matched | GRAUWEIL |
| 34 | Vishnu Chemicals | INE270I01022 | EQ | matched | VISHNU |
| 35 | Ajax Engineering | INE274Y01021 | EQ | matched | AJAXENGG |
| 36 | DAM Capital Advisors | INE284H01025 | EQ | matched | DAMCAPITAL |
| 37 | Waaree Renewable Technologies | INE299N01021 | EQ | matched | WAAREERTL |
| 38 | Panama Petrochem | INE305C01029 | EQ | matched | PANAMAPET |
| 39 | Premier Polyfilm | INE309M01020 | EQ | matched | PREMIERPOL |
| 40 | Precision Wires India | INE372C01037 | EQ | matched | PRECWIRE |
| 41 | AGI Greenpac | INE415A01038 | EQ | matched | AGI |
| 42 | Arihant Capital Markets | INE420B01036 | EQ | matched | ARIHANTCAP |
| 43 | Ashoka Buildcon | INE442H01029 | EQ | matched | ASHOKA |
| 44 | IIFL Capital Services | INE489L01022 | EQ | matched | IIFLCAPS |
| 45 | ASK Automotive | INE491J01022 | EQ | matched | ASKAUTOLTD |
| 46 | Engineers India | INE510A01028 | EQ | matched | ENGINERSIN |
| 47 | Gujarat Pipavav Port | INE517F01014 | EQ | matched | GPPL |
| 48 | Rajoo Engineers | INE535F01024 | EQ | matched | RAJOOENG |
| 49 | GHCL | INE539A01019 | EQ | matched | GHCL |
| 50 | Emami | INE548C01032 | EQ | matched | EMAMILTD |
| 51 | Landmark Cars | INE559R01029 | EQ | matched | LANDMARK |
| 52 | Univastu | INE562X01013 | BE | outside population · universe scope | — |
| 53 | Arrow Greentech | INE570D01018 | EQ | matched | ARROWGREEN |
| 54 | International Conveyors | INE575C01027 | EQ | matched | INTLCONV |
| 55 | J Kumar Infraprojects | INE576I01022 | EQ | matched | JKIL |
| 56 | Radhika Jeweltech | INE583V01021 | BE | outside population · universe scope | — |
| 57 | Thyrocare Technologies | INE594H01019 | EQ | matched | THYROCARE |
| 58 | Sharda Motor | INE597I01028 | EQ | matched | SHARDAMOTR |
| 59 | Titagarh Rail Systems | INE615H01020 | EQ | matched | TITAGARH |
| 60 | Geekay Wires | INE669X01032 | EQ | matched | GEEKAYWIRE |
| 61 | Indraprastha Medical Corporation | INE681B01017 | EQ | matched | INDRAMEDCO |
| 62 | National Stock Exchange of India | INE721I01024 | — absent — | outside population · universe scope | — |
| 63 | Websol Energy System | INE855C01023 | EQ | matched | WEBELSOLAR |
| 64 | Pudumjee Paper Products | INE865T01018 | EQ | matched | PDMJEPAPER |
| 65 | Matrimony.com | INE866R01028 | EQ | matched | MATRIMONY |
| 66 | Monarch Networth Capital | INE903D01011 | EQ | matched | MONARCH |
| 67 | Shakti Pumps | INE908D01010 | EQ | matched | SHAKTIPUMP |
| 68 | Genus Power Infrastructures | INE955D01029 | EQ | matched | GENUSPOWER |

## 12. Remaining work and next dependency

Remaining DEP-7 work is **decision-dependent only** — the reconciliation itself is closed:

1. `DEP7-OD-1` universe-scope disposition for the three `BE`/no-NSE securities.
2. `DEP7-OD-2` roster-composition confirmation for `ARKADE DEVELOPERS`.
3. `DEP7-OD-3` account-representation confirmation for `INFY`.

Next W12 dependency: **`DEP7-OD-2` and `DEP7-OD-3` are prerequisites for any statement that the 65-holding
population is definitively complete relative to the owner's actual holdings.** Until they are answered, the
population remains exactly as accepted (65), and the export's four surplus rows remain outside it by design.

---

**Reconciliation directory:** `evidence/integration/w12-dep7-export-68-reconciliation-2026-12-08/` —
`export-68-to-population-65-reconciliation.json` (row-level record), `verify-w12-dep7-export-reconciliation.mjs`,
`README.md`.
**Pinned by:** `tests/w12_dep7_export_reconciliation.test.ts`.
