# W12 DEP-7 — 68-row broker export vs the 65-holding population (2026-12-08)

Row-level reconciliation of the 68-row Dhan broker export against the accepted 65-holding W12
population. **This directory reconciles; it changes nothing.** No population member is added or
removed, no identity or classification decision is altered, and no owner decision is assumed.

| File | What it is |
| --- | --- |
| `export-68-to-population-65-reconciliation.json` | All 68 export rows, each classified against the accepted population by exact ISIN, with listing evidence, authenticated-master membership, the one population-only holding, the arithmetic, and the three owner decisions required. |
| `verify-w12-dep7-export-reconciliation.mjs` | Offline read-only verifier. Re-reads the export and the overlay, re-derives the join, and checks the arithmetic: `node evidence/integration/w12-dep7-export-reconciliation-2026-12-08/verify-w12-dep7-export-reconciliation.mjs` → 31 checks, exit 0. |

## The answer

```
68 export rows        = 64 matched + 3 outside universe scope + 1 in scope but not on the roster
65 accepted holdings  = 64 matched + 1 without an export row (INFY)
net difference 3      = (4 export-only) − (1 population-only)
gross difference 5    = 4 export-only + 1 population-only
```

**There was no three-row drop.** The 68-row export is a Dhan demat statement (2026-11-06); the 65 is IRR's
W15 active-holding roster joined by ISIN to the D05 master. They are different populations with 64 rows in
common, a symmetric difference of five, and a net count difference of three.

| | Rows |
| --- | --- |
| Matched (exact ISIN) | 64 |
| Outside the population | 4 — `ARKADE` (in scope, not on the roster), `NSE INDIA` (no NSE listing), `RADHIKA JEWELTECH` (NSE `BE`), `UNIVASTU` (NSE `BE`) |
| Duplicate / repeated representation | 0 |
| Unresolved identity | 0 |
| Population-only | 1 — `INFY` (`REL-1` preserved identity, no demat position in the export) |

## Hashes

| Artifact | SHA-256 |
| --- | --- |
| Broker export (68 rows, ISIN-bearing) | `2dc1d1fba6e183cfa657652d0dab98daac570df6e3ef3adbbc8f2a397fcabd0d` |
| Observed Dhan UI surface (68 rows, no ISIN) | `c44e3cdb06e2d49f88c46d61867444f8a301cdf71a068b0e3aa1d748e6d52f31` |
| Observed-row evidence | `bfd0496e080fdd2c01f1033cf9adf2e33a218c589b9154bb5ae9ff5532a8c4d0` |
| Authenticated identity outcomes | `4712ebb2ef217c9ad80afd7f529648a1fb3eb386720677d71f6fca4fbb52fe13` |
| Authenticated D05 universe (2,390) | `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4` |
| Accepted 65 overlay | `3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346` |
| DEP-4 listing container | `6332b050132a160e89e5906d131e12535ac1105d4b781330fa63f0e0af1d41f4` |

## Cross-check that falls out of the master

65 of the 68 export ISINs are present in the D05 authenticated universe; exactly three are not
(`INE562X01013`, `INE583V01021`, `INE721I01024`). That is the same three-failure set the B-06 root-cause
investigation recorded, reproduced here from the artifacts rather than assumed.

## Decisions this record does not make

1. **Universe scope** — admitting the three `BE`/no-NSE securities requires a governance decision; they
   currently fail closed `UNMAPPED_IDENTIFIER` under `AD-W1-AUTH-2026-01`.
2. **Roster composition** — `ARKADE DEVELOPERS` is in scope and in the master but not on the IRR roster; no
   repository artifact explains why.
3. **Account representation** — `INFY` is one of the 65 with no position in the demat export.

Hashes here establish integrity and identity only. Nothing in this directory asserts a position quantity, an
account, or a change to the accepted population.
