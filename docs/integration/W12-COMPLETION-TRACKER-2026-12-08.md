# W12 — consolidated completion tracker (IPD)

| Field | Value |
|---|---|
| **Document ID** | `W12-COMPLETION-TRACKER-2026-12-08` |
| **Date** | `2026-12-08` |
| **Repository** | `ramkivs/iips-production-market-data` (IPD) |
| **Base** | `main` @ `a244328` (PR #281), updated through the `DEP-2`/`DEP-5` closure pass, the Dhan `W-12` recovery and the `DEP7-OD-1` / `DEP7-OD-2` ratifications |
| **Status** | Working status register. **Complements — never replaces** the frozen ODR (`aced990c…`) and its §8 dependency register, which this document does not edit |

> **Why this file exists.** W12 work in this estate spans three unrelated workstreams that share a label. A
> single "W12 status" statement is unsafe unless the strand is named. This tracker keeps them separate and
> records one row per work item with the evidence that establishes its status.

## 0. The three strands

| Strand | Subject | Owner | Status summary |
|---|---|---|---|
| **A — W12 governed identity / roster** | Orders 1–12, ODR `D1–D7`, `DEP-1…DEP-9` | IPD-led, IRR consumer | Orders complete incl. D6 install; 4 dependencies closed, 3 open/partial, 1 decision queue |
| **B — W12 valuation methodology** | Coverage denominator, stale treatment, threshold (`D1`/`D2`/`D3`, `θM`, Section K) | IRR | **Design complete; 0 of 3 decisions taken** |
| **C — Dhan `W-12`** | Quote **and** historical request/response qualification against the live vendor | IPD | Quote + credential legs complete; **historical leg outstanding**; preparation recovered, qualification open |

## 1. Strand A — work items

| Item | Status | Evidence |
|---|---|---|
| ODR Group 1 `D1–D7` (13 register rows) | **RATIFIED 2026-12-06** | `W12-ODR-GROUP1-2026-12-06.md` (`aced990c…`) §2, §7 — frozen, not edited |
| Orders 3/4 — governed overlay published & consumed | **COMPLETE** | overlay `3621fead…`; supplements `8546bd8f…`, `c0c6607a…`, `e01f2974…`; IRR tracker §16.406 |
| Orders 5/6 — W04 Mapping-2, hash-field remediation, delivery scope | **COMPLETE** | `W12-W04-MAPPING-2-AND-DELIVERY-SCOPE-CONTRACT-2026-12-06.md` |
| Order 7 — 6 special issuers, fail-closed treatments | **COMPLETE** | `W12-ORDER7-…-2026-12-06.md`; 0/65 core-field diffs; IRR #708 `a144e32e` |
| Order 8 — 65-holding identity handoff + IRR receipt | **COMPLETE** | `evidence/integration/w12-order8-identity-handoff-2026-12-06/`; IPD #269 `ade54a3e`; IRR #713 `dfb3e915` |
| Order 9 — independent parity re-verification | **COMPLETE** | IRR `evidence/w12-order11-12-2026-12-07/02-order9-parity-check.json` |
| Order 10 — IRR preflight | **COMPLETE** | delivered with IPD #269 |
| Order 11 — Path A `PORTFOLIO_SUBSET` + `replace-all` | **DECIDED** | IRR #715 `6bc955df` |
| Order 12 — owner acceptance of the 65-holding roster | **ACCEPTED** | IRR #715 `6bc955df` |
| D6 — runtime installation | **EXECUTED_AND_VERIFIED** | IRR `evidence/w12-d6-2026-12-07/03-d6-completion.json`; host run `d6-20261208-003623`; 65/65/**66**/0; semantic **17/17**; IRR #716/#717; tracker §16.404 |
| `ASKAUTOLTD` BSE listing acceptance + custody (v1.1) | **ACCEPTED** | `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/`; IPD #270 `e0dfa0d9` |
| `D3` NSE quote-evidence custody | **COMPLETE** (transport provenance PARTIAL, recorded) | `evidence/integration/w12-d3-nse-quote-evidence-2026-12-07/`; IPD #272 `78b60b95` |
| L1–L4 classification remediation | **COMPLETE** | `W12-L1-L4-CLASSIFICATION-REMEDIATION-REPORT-2026-12-06.md`; 61/65 remediated, 4 upgraded |
| 68-row export reconciliation | **COMPLETE** | `W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md`; 64 matched, 4 outside, 1 population-only |

### Strand A — dependencies

| Dep | Status | Remaining work / dependency |
|---|---|---|
| `DEP-1` CIN corrections (INFY/RATEGAIN/GRAUWEIL) | **CLOSED** | Applied at runtime projection; deposit `b555fd28…` immutable (`W12-DEP1-…-2026-12-08.md`, IPD #278) |
| `DEP-2` L1–L4 contract + taxonomy remediation | **CLOSED 2026-12-08** | `W12-DEP2-CLASSIFICATION-CONTRACT-CLOSURE-2026-12-08.md` — contract, runtime overlay, generator byte-identity, 11/11 + 12/12 tests |
| `DEP-3` 62 synthetic Wave-3 CINs | **OPEN — BLOCKED** | Licensed **MCA V3 bulk master** absent (`d3853a0d…` declared, not in bundle). IPD/Ops licence |
| `DEP-4` source custody + filing evidence | **PARTIAL** | 6 source artifacts registered; **0/65** filing PDFs custodied; MCA master missing (`W12-DEP4-…-2026-12-08.md`, IPD #279) |
| `DEP-5` `ASKAUTOLTD` `AMBIGUOUS_LISTING` | **CLOSED 2026-12-08** | `W12-DEP5-ASKAUTOLTD-LISTING-AMBIGUITY-CLOSURE-2026-12-08.md` — `D5` treatment, `["B"]` variant, BSE 544022 @ 2023-11-15, 7/7 + 17/17 |
| `DEP-6` ingestion handling for governed absence states | **PARTIAL** | Definition + 10-test pin merged IRR #718 `d0656b0a`; **owner decision on unclassified issuers outstanding** |
| `DEP-7` (ODR) superseding PA decisions | **CLOSED** | `pa_decisions_w12_supplement.json` (`b4de7ca2…`, base `mutated:false`); test pin `shell_security_master_surface.test.ts:122` |
| `DEP-8` IRR frontend IPD pin upgrade | **OPEN** | Pin `0071980f…` is **198 commits behind** `97c8194`; `.ci/verify-ipd-pins.mjs` + 3 test pins must move together |
| `DEP-9` unmeasurable sector population (Option B) | **CLOSED** | IPD #274/#275/#276; IRR #714 `fef7fc8e`; tracker §16.405 |
| `DEP7-OD-1` universe scope (Radhika/Univastu/NSE India) | **CLOSED 2026-12-08 — RATIFIED (retain)** | `W12-DEP7-OD1-OWNER-DISPOSITION-2026-12-08.md` — §9-C declination ratified; universe retained at 2,390; three ISINs explicitly excluded; future expansion only via a separate new authorization act |
| `DEP7-OD-2` ARKADE roster composition | **CLOSED 2026-12-08 — TREATMENT A (retain 65)** | `W12-DEP7-OD2-OWNER-DISPOSITION-2026-12-08.md` — `ARKADE` (`INE0QRL01017`) stays in the universe, **not** admitted as the 66th holding; population 65 and universe 2,390 unchanged; absence accepted for roster purposes, no sale inferred |
| `DEP7-OD-3` INFY account representation | **CLOSED 2026-12-08 — ALTERNATIVE B (account representation confirmed by owner attestation)** | `W12-DEP7-OD3-OWNER-DISPOSITION-2026-12-08.md` — `INFY` (`INE009A01021`, `EQ_INFY_IN`) attested held in another account, outside the Dhan demat account represented by the 2026-11-06 export; `INFY` retained in the accepted 65-holding population; population 65 and universe 2,390 unchanged; owner attestation, not independently verified broker evidence; contract `D7` remains open pending dated account evidence |

## 2. Strand B — valuation methodology (IRR)

| Item | Status | Evidence |
|---|---|---|
| Readiness investigation, technical design, 18 synthetic vectors | **COMPLETE (design only)** | IRR #635/#636; tracker §16.329–330 |
| Section K amendment; `D1–D3` × Section K with V19–V24 | **COMPLETE (design only)** | IRR #647/#648; §16.342–343 |
| W12–W20 valuation interface contract | **COMPLETE** | IRR #649; §16.344 |
| `D1` coverage denominator | **UNDECIDED** | `W12-COMPLETION-VERIFICATION` §B1; no decision record in either repo |
| `D2` stale/missing treatment (stale concession) | **PARTIALLY SETTLED — concession UNDECIDED** | §B2; `staleConcessionActive` echoed only |
| `D3` / `θM` coverage threshold | **NOT ESTABLISHED** | W20 `BLOCKED`, `θM UNESTABLISHED` |
| W20 monetary gate acceptance | **BLOCKED** | synthetic mechanics verified only |
| Actual portfolio coverage | **1 of 65 valued** (64 `IDENTITY_UNRESOLVED`) | W13 final run `STL-08-W13-20261201T164928Z` |

**Blocking note:** the W05/W06 evidence dependency has cleared (`§16.394` ACCEPTED, `§16.379` PASS), so `D1`/`D3`
now wait on an **owner decision**, not on data. Strand B is out of IPD's scope and is recorded here only for
completeness.

## 3. Strand C — Dhan `W-12`

| Item | Status | Evidence |
|---|---|---|
| Quote leg — numeric serialization qualified | **COMPLETE** | IPD #176 (`26855625`); one live Reliance HTTP 200; `dhan_quote_numeric_serialization.test.ts` |
| Credential-readiness leg — DPAPI child-process ACL independence | **COMPLETE** | `tests/dhan_w12_dpapi_acl_cmdlet_independence.test.ts`, `dhan_w12_dpapi_acl_windows_runtime.test.ts` |
| Offline quote-qualification preparation (owner-reported closing snapshot + fixture) | **RECOVERED 2026-12-08, valid as evidence** | `docs/integration/DHAN-W12-QUOTE-QUALIFICATION-PREPARATION.md`; fixture blob `4305d252…` byte-identical; reconciled test 7/7 |
| Single-attempt procedure | **SUPERSEDED** | Quote path uses `withBoundedRetry`, `maxAttempts = 3` (`dhan_operational_controls.ts:461`, `:371`) |
| Retry configurability (`IIPS_DHAN_QUOTE_MAX_ATTEMPTS`) | **NOT SUPPORTED on `main`** | `DHAN-W11-IPD-DAEMON-CONFIGURATION-AND-OPERATIONS.md:67` |
| Historical leg — live schema qualification | **OUTSTANDING / BLOCKED** | `securityId` string, `instrument` hardcoded, all intervals on `/charts/historical` (`G-12`), zero live historical calls; `BLK-4`, `BLK-8`, `BLK-2` |

**Explicit:** no part of strand C's historical qualification is complete, and nothing in this pass claims it is.

## 4. Cross-references to IRR evidence

| IPD record | IRR evidence |
|---|---|
| `W12-ORDER7-…` | `W12-ORDER7-LISTING-RESOLUTION-2026-12-06.md`; #708; tracker §16.407–408 |
| `W12-ORDER8-…` / handoff | `evidence/w12-order8-identity-handoff-receipt-2026-12-07/00-receipt.json`; #713 |
| `W12-DEP5-…` (this pass) | `evidence/w12-d6-2026-12-07/` (66 listings, 17/17 semantic, 3 ASK resolutions) |
| `W12-DEP9-…` | `W12-DEP9-UNMEASURABLE-SECTOR-POPULATION-IRR-2026-12-08.md`; #714 `fef7fc8e` |
| `W12-DEP6-IRR-MERGE-VERIFICATION-…` | `W12-DEP6-INGESTION-HANDLING-DEFINITION-2026-12-08.md`; #718 `d0656b0a` |

## 5. Next steps (from the evidence, not from preference)

1. **Strand B:** owner decision on `D1` (denominator) and `D3`/`θM` — the only strand whose data blocker has cleared.
2. **`DEP-8`:** lift the IRR frontend pin to `97c8194` (198 commits), updating `.ci/verify-ipd-pins.mjs` and the three test pins together.
3. **`DEP-6`:** owner decision on unclassified issuers (definition already merged).
4. **`DEP-3` / `DEP-4`:** gated on the licensed MCA bulk master and on filing-retrieval authorisation.
5. **Strand C:** historical leg remains blocked on `BLK-2` (E4 authorisation) and `BLK-4` (no live historical capability).

**Pinned by:** `tests/w12_dep2_dep5_closure.test.ts`.


## 7. Dated addendum — `DEP7-OD-1` disposition rendered (2026-12-08)

- `DEP7-OD-1` (universe scope) is **CLOSED — RATIFIED (2026-12-08)**: the owner ratified the 2026-11-08 §9-C PA disposition — the existing refusal of universe expansion. The universe remains exactly **2,390** NSE CM EQ securities; the 65-holding population is unchanged; the §9-A reassessment outcomes (`e99989b9…`) stand; the three securities (`INE721I01024` National Stock Exchange of India; `INE583V01021` Radhika Jeweltech; `INE562X01013` Univastu) remain fail-closed `UNMAPPED_IDENTIFIER` and explicitly excluded.
- Preserved: the deposit `b555fd28…`, manifest `7c5b6022…`, overlay-65 `3621fead…`, reconciliation arithmetic (net 3 / gross 5), B-06 **OPEN**, eligibility `NOT_ASSERTED`. No admission, alias, exception, mapping or eligibility bypass was created.
- Future universe expansion remains possible **only** through a separate new PA authorization act (new deposition + full validation/acceptance); this ratification grants none.
- `DEP7-OD-2` / `DEP7-OD-3` remained **AWAITING OWNER** and undecided at that date; `DEP7-OD-2` was rendered later the same day (§8). Pinned by `tests/w12_dep7_od1_owner_disposition.test.ts`.

## 8. Dated addendum — `DEP7-OD-2` disposition rendered (2026-12-08)

- `DEP7-OD-2` (roster composition) is **CLOSED — TREATMENT A (retain the 65-holding population, 2026-12-08)**: the
  owner directed that `ARKADE DEVELOPERS` (`INE0QRL01017`, `EQ_ARKADE_IN`) **not** be added as the 66th holding.
  The population stays at **65** (overlay `3621fead…` unchanged) and the universe at **2,390** (`b555fd28…`
  unchanged); `ARKADE` remains in the universe and outside the population.
- **Two observations stay distinct, both unedited:** the 2026-11-06 broker export shows **30 shares**
  (`source.csv` `2dc1d1fb…`, physical line 26 / `exportRowIndex` 25), while the later **2026-11-26 revision-4**
  capture basis (roster of record `outcomes-65.csv`, `90a864c8…`, 65 rows, zero `ARKADE` occurrences) carries no
  `ARKADE` position. **No sale, transfer, closure or corporate action is inferred** — the historical reason is
  recorded as unproven.
- **Carried unchanged:** the reconciliation arithmetic (68 = 64 + 3 outside scope + 1 in scope not on roster;
  65 = 64 + `INFY`; net 3 / gross 5), the `OUTSIDE_ACCEPTED_POPULATION__IN_SCOPE_NOT_IN_IRR_W15_ROSTER`
  classification, `B-06` **OPEN**, eligibility **`NOT_ASSERTED`**, `DEP7-OD-1` closed-not-reopened, and
  `DEP7-OD-3` undecided and untouched. No snapshot, manifest, overlay, reconciliation artifact or historical
  record was modified; no new universe authorization is implied.
- Record: `W12-DEP7-OD2-OWNER-DISPOSITION-2026-12-08.md`. Pinned by
  `tests/w12_dep7_od2_owner_disposition.test.ts` (alongside the earlier strands' pins).


## 9. Dated addendum — `DEP7-OD-3` disposition rendered (2026-12-08)

- `DEP7-OD-3` (`INFY` account representation) is **CLOSED — ALTERNATIVE B (2026-12-08)**: the **owner
  attests** that `INFY` (`INE009A01021`, `EQ_INFY_IN`) is **held in another account, outside the Dhan demat
  account represented by the 2026-11-06 export**, and directs that `INFY` be **retained in the accepted
  65-holding population** with this account representation recorded.
- **This is an owner attestation, not independently verified broker evidence.** No artifact for the other
  account exists in either repository and none is admitted, invented or inferred by this addendum; the other
  account is **unidentified by design** — no account number, custodian, broker, holder or instrument detail
  is recorded.
- **Two observations preserved separately, not reconciled into a narrative:** (1) the 2026-11-06 Dhan demat
  export (`source.csv`, `2dc1d1fb…`) carries no `INFY` row by ISIN or name (likewise the 2026-11-05 web-UI
  surface `c44e3cdb…` and the observed-row decomposition `bfd0496e…` — all grep-verified); (2) the stored
  portfolio state records a `DHAN`-labelled `INFY` row — revision 4 `MERGE` 2026-11-22T15:19:56.714Z (65
  holdings; `INFY` 10 @ avg 1053.86, LTP 1096.40, value 10,964.00, weight 2.2868 %), capture
  2026-11-26T04:43:41.135Z (`5c53e6ba…3e5b`); revision 5 re-baselined 2026-12-03; W13 evaluation
  2026-12-01T16:49:34.631Z (`30:INFY`, `VALUED`); published sanitized capture at IRR
  `evidence/stl-w02-w12-publication` @ `cb3ea285…`. Neither observation is edited; neither is reconciled
  into a sale/purchase/transfer/account-change narrative; the account-change history is **not inferred and
  remains unproven**.
- **Carried unchanged:** the accepted **65-holding** population (overlay `3621fead…`), the **2,390**
  authorized universe (`b555fd28…`), the reconciliation arithmetic (matched 64 / export-only 4 /
  population-only 1; net 3 / gross 5), `B-06` **OPEN**, eligibility **`NOT_ASSERTED`**, `DEP7-OD-1`
  closed-not-reopened (ratified), `DEP7-OD-2` closed-not-reopened (Treatment A), and the REL-1 identity of
  `INFY` (`IN:CIN:L85110KA1981PLC013115`; sector `Technology`; overlay record unchanged). No snapshot,
  manifest, overlay, reconciliation artifact or historical record was modified; no new universe
  authorization is implied; **no exactly-once broker-byte claim is enabled by this addendum** — contract
  `D7` remains **OPEN** pending dated account evidence (an admitted, dated artifact evidencing the other
  account's `INFY` position) and its exactly-once broker-byte gate.
- Dated statements in this tracker written before 2026-12-08T18:00Z that leave `DEP7-OD-3` as **AWAITING
  OWNER** / **undecided and untouched** were accurate when written and are preserved verbatim; this addendum
  supersedes them **for OD-3 only**.
- Record: `W12-DEP7-OD3-OWNER-DISPOSITION-2026-12-08.md`. Pinned by
  `tests/w12_dep7_od3_owner_disposition.test.ts`.
