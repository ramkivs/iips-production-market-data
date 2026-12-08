# W12 `DEP7-OD-2` — Owner disposition: roster composition **TREATMENT A — retain the existing 65-holding population; `ARKADE` is not admitted as the 66th holding** (2026-12-08)

| Field | Value |
|---|---|
| **Document ID** | `W12-DEP7-OD2-OWNER-DISPOSITION-2026-12-08` |
| **Date** | `2026-12-08` |
| **Repository** | `ramkivs/iips-production-market-data` (`IPD`) — execution/recording |
| **Companion IRR state** | **Read-only in this execution.** IRR's records pin the pre-decision state and remain on `main` unedited; they now lag this disposition by design of the read-only boundary (see §9) |
| **Authority** | **Owner (`ramkivs`), explicit decision rendered 2026-12-08** — Treatment A, answering the `DEP7-OD-2` question posed by `W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md` §8 |
| **Base** | IPD `main` @ `a2443288a2b087d8649fced5159bb6411169e55a` (includes PR #281–#283: `DEP7-OD-1` ratification, Dhan `W-12` recovery, `DEP-2`/`DEP-5` closures — all untouched here) |
| **Status** | **DISPOSITION RENDERED — `DEP7-OD-2` is CLOSED by this record.** `ARKADE` remains outside the governed population. `DEP7-OD-1` stays closed (ratified); `DEP7-OD-3` remains **OPEN and untouched** |

> This decision **retains** the roster of record. No holding was added, removed, reweighted or reclassified; no
> roster revision was built; no overlay, snapshot, manifest, reconciliation artifact or historical record was
> modified. `ARKADE DEVELOPERS` (`INE0QRL01017`) stays in the **authorized universe** as `EQ_ARKADE_IN` and stays
> **outside** the governed 65-holding population — exactly where it was before this record.

---

## 1. The owner decision, verbatim (2026-12-08)

> Treatment A — Retain the existing 65-holding population. ARKADE is not to be added as the 66th holding.

Recorded as a dated owner disposition that distinguishes the historical broker-export evidence (30 shares,
November 2026) from the later 2026-11-26 revision-4 capture in which `ARKADE` is absent.

## 2. What this disposition does and does not do

**Does:** renders `DEP7-OD-2` (`ROSTER_COMPOSITION_CONFIRMATION`) as decided — the absence of `ARKADE DEVELOPERS`
from the 65-holding roster of record is **accepted for roster purposes**, and the population is confirmed as the
65 holdings already governed. It records *why* two different observations are allowed to stand side by side
without either being rewritten.

**Does NOT:** add `ARKADE` (or anything else) to the population; create a 66th holding, a roster revision, an
overlay record, a mapping, an alias, an exception or an eligibility claim; delete, redact, "correct" or backdate
the November broker-export evidence or the reconciliation artifact that classified the row; infer a sale,
transfer, closure, corporate action or account change; modify the 2,390-security universe, the deposit, the
manifest, the overlay, the reconciliation JSON, the `DEP-4` custody records or any historical record; decide,
touch or narrow `DEP7-OD-3`; or reopen `DEP7-OD-1`.

## 3. The two observations, distinguished

The `DEP7-OD-2` question exists because two observations, made twenty days apart, disagree about whether
`ARKADE` is held. Both remain exactly as recorded.

| | **Historical broker-export evidence** | **Later capture of record** |
|---|---|---|
| **Date** | export of **2026-11-06** (owner-reconciled against the Dhan demat statement, B-04; *not* independently broker-authenticated) | **2026-11-26T04:43:41Z** — capture revision **4** (`5c53e6ba…3e5b`) |
| **Artifact** | `evidence/operator_drop/wave2-2026-11-06/source.csv`, sha256 `2dc1d1fb…cabd0d` | IRR coverage assessment `docs/integration/W12-ACTUAL-DATA-COVERAGE-ASSESSMENT-2026-12-06.md` §1 cites the capture; the capture itself is a **host artifact not published in either repository** |
| **`ARKADE` present?** | **Yes** — physical line 26 (`exportRowIndex` 25): `Arkade Developers, INE0QRL01017, 30 shares`, avg buy `115.71`, buy value `3,471.30`, LTP `111.24`, current value `3,337.20`, P&L `−134.10 (−3.86 %)` | **No** — absent; and absent from the roster of record derived for the `W15` package: IRR `evidence/w15-candidate-o1-roster-impact-2026-11-27/outcomes-65.csv` (sha256 `90a864c8…b118eb0`), **65 data rows, zero `ARKADE` occurrences** (re-verified by direct read in this pass) |
| **What it is** | a **position snapshot** — what a demat statement showed on one date | a **roster basis** — which holdings the portfolio methodology evaluates |
| **What it is not** | not proof of continuing ownership | not a transaction, settlement or corporate-action record |

**The two are not reconciled into a narrative.** The export is not edited to remove the 30 shares; the roster is
not edited to add them. Each remains evidence of its own date and its own purpose.

## 4. Why absence is accepted without inferring a sale

The disposition accepts the absence **for roster purposes only**, because the repository holds no artifact that
would support any stronger statement. Specifically, this record does **not** assert, and no IPD artifact
supports, any of the following:

1. that the 30 shares were **sold**, transferred, gifted, pledged, or otherwise disposed of;
2. that the position was **closed**, or that it never existed;
3. that a **corporate action** (split, merger, demerger, symbol change) transformed or moved the holding;
4. that `ARKADE` is held in a **different account**, a different demat, or a different broker;
5. that the November export was **wrong**, or that the later capture is **incomplete**.

The precise historical reason for the difference is **unproven** and is recorded as unproven. Under the standing
non-fabrication discipline, an unproven reason is not filled in by inference: absence from a later roster basis
is treated as a **roster fact**, not as an event in the account's history. This is deliberately the weaker
reading — it is the only one the evidence bears.

## 5. The roster state after this decision

| Dimension | State | Basis |
|---|---|---|
| Governed population | **65 holdings** — unchanged | `w12_governed_overlay_65.json`, sha256 `3621fead…685346` |
| `ARKADE` in the population | **No** | overlay contains no `INE0QRL01017`; 65 records enumerated |
| `ARKADE` in the authorized universe | **Yes** — `EQ_ARKADE_IN`, CIN `L84073MH1994PLC633213`, NSE `EQ` `ARKADE`, BSE group `B` scrip `544261` | authenticated D05 master, 2,390 records, `b555fd28…` |
| 66th holding created | **No** | population count re-derived as 65 in this pass |
| Reconciliation arithmetic | **unchanged** — 68 = 64 matched + 3 outside universe scope + 1 in scope not on roster; 65 = 64 + `INFY`; net **3**, gross **5** | `export-68-to-population-65-reconciliation.json`, `4207578f…` |
| Row classification for `ARKADE`'s export row | **unchanged** — `OUTSIDE_ACCEPTED_POPULATION__IN_SCOPE_NOT_IN_IRR_W15_ROSTER`, `decisionRequired: ROSTER_COMPOSITION_CONFIRMATION` | same artifact |

The four owner-ratified `UNCLASSIFIED` holdings (`ECOSMOBLTY`, `GATEWAY`, `GPPL`, `IGIL`), the 56 `null` sectors and
the five owner-approved mappings are untouched: this decision is about **membership**, not classification.

## 6. Artifacts verified at this base (2026-12-08)

| Artifact | SHA-256 | Observation |
|---|---|---|
| Broker export `source.csv` (68 rows, ISIN-bearing, 2026-11-06) | `2dc1d1fba6e183cfa657652d0dab98daac570df6e3ef3adbbc8f2a397fcabd0d` | contains `ARKADE`, 30 shares, line 26 |
| 68-row reconciliation `IPD_W12_DEP7_EXPORT_RECONCILIATION_V1` | `4207578f5188a9e7a8c394d99e6526da89a9495a41b5610e57ac831223588fb8` | `ARKADE` = in scope, not on roster |
| Reconciliation record `W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md` | `e47e9b69e29e77ef826ab0087c72fff0da47ce422a753160308e2fb3810cf46a` | §8 poses OD-2; preserved verbatim |
| Authenticated universe deposit (2,390 records) | `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4` | `ARKADE` present as `EQ_ARKADE_IN` |
| Governed overlay-65 | `3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346` | `ARKADE` absent |
| `B-06` root-cause investigation | `9370900e55c950ab739db8e50ce15b6cc87ef224a214e07cf6da24c8ae3dc11d` | `B-06` remains OPEN |
| `B-06` 68-row reassessment (+2026-11-08 PA review disposition) | `e249cd82a9d353c4d2334db9a1d5f2396bbd8aca8db07e0d02bd4bd990c3090a` | §9-C declination; fail-closed preserved |
| Controlling ODR Group 1 | `aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f` | frozen; `DEP-7`/`D7` untouched |
| Roster of record (IRR, read-only external evidence) | `90a864c8e51de22eeb25edd28c635eea0a0db30e22a7fa820237d7d29b118eb0` | 65 rows, no `ARKADE` |
| Row-index note | — | export `exportRowIndex` **25** (0-based data row) = `source.csv` physical line **26**; the ISIN-free UI surface carries the same position at its physical line 6. Both conventions coexist; neither is changed here |

## 7. What is preserved, exactly

- **Universe: 2,390 authorized `NSE CM EQ` securities** — unchanged; deposit and manifest byte-identical.
- **Population: exactly 65 holdings** — no addition, no removal; overlay digest `3621fead…` unchanged.
- **`ARKADE`'s own identity facts** — ISIN `INE0QRL01017`, companyId `EQ_ARKADE_IN`, CIN `L84073MH1994PLC633213`,
  NSE `EQ` `ARKADE`, BSE group `B` scrip `544261` — retained in the universe; not deleted, not demoted, not aliased.
- **Historical evidence** — the 2026-11-06 export (including the 30-share row), the ISIN-free UI surface, the
  identity outcomes, the reconciliation artifact and its record all stand as dated, unedited.
- **`DEP7-OD-1`** — closed by ratification (retain the authorized universe); **not reopened, not narrowed**.
- **`DEP7-OD-3`** (`INFY` account representation) — **undecided, untouched**, still `DECISION_REQUIRED`.
- **`B-06` remains OPEN**; **eligibility remains `NOT_ASSERTED`** for every instrument named here. This is a
  membership decision, not a substitution for either.
- **`DEP-1`…`DEP-9`, ODR `D1`–`D7`, Option A unapproval, the `Services` vocabulary exclusion, the zero-fill
  prohibition, REL-1 `INFY`, the four `D3` `UNCLASSIFIED` holdings, the 56 `null` sectors** — unchanged.

## 8. A different outcome later requires a separate act

Retaining the population now does **not** foreclose admitting `ARKADE` later, and this record is not a permanent
bar. Any future admission would require, at minimum: an owner roster-revision decision dated and referenced
separately; a rebuilt overlay and population with its own acceptance act; re-run reconciliation against the
export and the roster basis of its date; and downstream re-pinning (governed identity, D6 install, receipts).
Nothing here schedules, presumes or accelerates that, and no authorization of any kind is implied — in
particular, **no new universe authorization** arises from this record.

## 9. Cross-references and the read-only boundary

- `W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md` §8 recorded `DEP7-OD-2` as decision-required. That record
  is preserved verbatim; this file changes only that item's status.
- Tracker `W12-COMPLETION-TRACKER-2026-12-08.md` — dependency row `DEP7-OD-2` → **CLOSED 2026-12-08**, with the
  dated addendum in §8 of that file.
- Pinned by `tests/w12_dep7_od2_owner_disposition.test.ts`.
- **One incidental assertion in `tests/w12_dep7_od1_owner_disposition.test.ts` was widened, not weakened.**
  Its `DEP7-OD1-09` case had pinned the tracker's `DEP7-OD-2` row at `AWAITING OWNER` — the correct state when
  that suite was written. That case now accepts *either* the awaiting state or this dated disposition, and still
  requires `DEP7-OD-3` to remain `AWAITING OWNER`. Every OD-1 assertion — the ratification, the three exclusions,
  the append-only addendum and the artifact hashes — is unchanged, and the OD-1 record itself was not edited.
- **IRR was not modified.** IRR `main` continues to record `DEP7-OD-2` as undecided, plus the revision-4/5 roster
  packages unchanged. That lag is a property of the IPD-only execution boundary; the repair is a dated IRR
  addendum under a separate owner-authorized IRR pass.

## 10. Non-goals and non-claims

- No sale, disposal, transfer or closure is asserted; **the historical reason stays unproven**.
- No claim that the November export was erroneous, or that the later capture is complete.
- No roster revision, overlay rebuild, persistence, runtime install, activation or probe; no broker-side
  interaction; no host or production operation.
- No claim that this closes `B-06`, the contract `D7` line, `DEP7-OD-3`, or any Gate/Admission/Qualification.
- No claim about valuation `D1`–`D3`, `θM`, Dhan `W-12`, or any classification question.
- No arithmetic, count, digest or claim elsewhere in the ledger is amended; every prior record stands as dated.

## 11. Known limitations

1. The **revision-4 capture of 2026-11-26 is not published** in either repository (host artifact
   `H:\IIPS\runtime\iips-data\investment\identity`, rosterVersion `sha256:4baa4e59…e7199`). Its `ARKADE`
   absence is therefore established through the roster of record (`outcomes-65.csv`, `90a864c8…`, zero
   occurrences) and the owner's attestation — not by opening the capture. This is stated, not papered over.
2. The **reason** for the 2026-11-06 → 2026-11-26 difference remains unproven and is not investigated here.
3. **IRR-side records lag** this disposition (see §9) and are not repaired in an IPD-only pass.
