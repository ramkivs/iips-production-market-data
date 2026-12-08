# W12 `DEP7-OD-3` — Owner disposition: INFY account representation **ALTERNATIVE B — `INFY` is held in another account, outside the Dhan demat account represented by the 2026-11-06 export; retain `INFY` in the accepted 65-holding population with this account representation recorded** (2026-12-08)

| Field | Value |
|---|---|
| **Document ID** | `W12-DEP7-OD3-OWNER-DISPOSITION-2026-12-08` |
| **Date** | `2026-12-08` |
| **Repository** | `ramkivs/iips-production-market-data` (`IPD`) — execution/recording |
| **Companion IRR state** | **Read-only in this execution.** IRR's records pin the pre-decision state and remain on `main` unedited; they now lag this disposition by design of the read-only boundary (see §9) |
| **Authority** | **Owner (`ramkivs`), explicit decision rendered 2026-12-08** — Alternative B, answering the `DEP7-OD-3` question posed by `W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md` §8 |
| **Base** | IPD `main` @ `f4aec76b94f16f068e0a28450b7c1a7541a25b6f` (includes PR #281–#285: `DEP7-OD-1` ratification, `DEP7-OD-2` Treatment A, `DEP-2`/`DEP-5` closures, Dhan `W-12` recovery — all untouched here) |
| **Status** | **DISPOSITION RENDERED — `DEP7-OD-3` is CLOSED by this record.** `INFY` remains in the governed 65-holding population. `DEP7-OD-1` stays closed (ratified); `DEP7-OD-2` stays closed (Treatment A); both **not reopened**. Contract `D7` remains **OPEN** pending dated account evidence and its exactly-once broker-byte gate |

> This decision **retains** the population of record with an account representation recorded. No holding was
> added, removed, reweighted or reclassified; no roster revision was built; no overlay, snapshot, manifest,
> reconciliation artifact or historical record was modified. `INFY` (`INE009A01021`, `EQ_INFY_IN`) stays in the
> accepted 65-holding population exactly where it was before this record, now with its account representation
> recorded: held in another account, outside the Dhan demat account represented by the 2026-11-06 export.

---

## 1. The owner decision, verbatim (2026-12-08)

> Alternative B — INFY (`INE009A01021`, `EQ_INFY_IN`) is held in another account, outside the Dhan demat account represented by the 2026-11-06 export. Retain INFY in the accepted 65-holding population with this account representation recorded.

Recorded as a dated owner disposition that distinguishes the 2026-11-06 broker-export evidence (no `INFY` row)
from the stored application state (a `DHAN`-labelled `INFY` row, revision 4) — both preserved as dated,
separate observations.

## 2. What this disposition does and does not do

**Does:** renders `DEP7-OD-3` (`ACCOUNT_REPRESENTATION_CONFIRMATION`) as decided — the owner **attests** that
`INFY` is held in another account, outside the Dhan demat account represented by the 2026-11-06 export, and
**retains `INFY` in the accepted 65-holding population** with this account representation recorded. It records
the representation; it does not upgrade it to independently verified broker evidence.

**Does NOT:** identify, name, describe or characterize the other account in any way — no account number,
custodian, broker, demat, holder, jurisdiction, ownership structure, joint/sole status, account type or
instrument detail is recorded, because the owner did not supply them and this record does not invent them;
verify, admit or pin any broker artifact for the other account (no such artifact exists in either repository);
assert a purchase date, acquisition price, corporate action, or when/how the position entered any account;
infer a sale, transfer, closure, pledge, off-market movement, or account change; declare the 2026-11-06 export
erroneous, or the later capture complete; create or modify any roster, overlay, universe entry, mapping,
alias, exception, snapshot or reconciliation artifact; touch `DEP7-OD-1` (closed — ratified) or `DEP7-OD-2`
(closed — Treatment A), both **not reopened**; close or narrow `B-06` (**remains OPEN**) or the contract
`D7` line (**remains OPEN** pending dated account evidence and its exactly-once broker-byte gate); or assert
eligibility for any instrument (eligibility remains **`NOT_ASSERTED`**).

## 3. The two observations, preserved separately

The `DEP7-OD-3` question exists because two observations — a broker-side account statement and the stored
application state — disagree about where `INFY` is held. Both remain exactly as recorded. Neither is edited,
and they are **not reconciled into a narrative**.

| | **Broker-export evidence (2026-11-06)** | **Stored application state (revision 4 / 5)** |
|---|---|---|
| **Date** | export of **2026-11-06** (owner-reconciled against the Dhan demat statement, B-04; *not* independently broker-authenticated) | revision **4** `MERGE` committed **2026-11-22T15:19:56.714Z**; capture **2026-11-26T04:43:41.135Z** (`5c53e6ba…3e5b`); revision **5** census re-baselined **2026-12-03** (host-local, LOCAL-ONLY); W13 evaluation **2026-12-01T16:49:34.631Z** |
| **Artifact** | `evidence/operator_drop/wave2-2026-11-06/source.csv`, sha256 `2dc1d1fba6e183cfa657652d0dab98daac570df6e3ef3adbbc8f2a397fcabd0d` (headers `Scrip Name,ISIN Code,Quantity,Avg. Buy Rate,…`) | W03 host-execution `STL-02-W03-20261125T100309Z` (`PASS`) with the detail response published (sanitized) at IRR `evidence/stl-w02-w12-publication` @ `cb3ea28576afbd0fe9e95d26fdeda0cadce80bcf` — `output/api-user-portfolios-detail.json` (sha256 `021fd139b0c8b4a28a861a532e666e66087c1beb41d6704a32174c32e8b2a464`); revisions `output/api-user-portfolios-revisions.json` (`58323f799a3fb730732fe270e6caf96f387025c2bc858dc5fbadccaa645c1afe`); W13 `output/w13-valuation-report.json` (`a849c2b7ed29783f5f8f041ff758f7c6ce3cd1ac3bc4074cf3440d0b331d2744`, manifest-pinned) |
| **`INFY` present?** | **No** — no row by ISIN (`INE009A01021`) or by name; likewise absent from the 2026-11-05 web-UI surface `c44e3cdb06e2d49f88c46d61867444f8a301cdf71a068b0e3aa1d748e6d52f31` and from the observed-row decomposition `bfd0496e080fdd2c01f1033cf9adf2e33a218c589b9154bb5ae9ff5532a8c4d0` (all three grep-verified in this pass) | **Yes** — holdingIndex `30`: `INFY`, `companyId` `EQ_INFY_IN`, quantity **10**, averageBuyPrice **1053.86**, currentPrice **1096.40**, marketValue **10,964.00**, weightPercentage **2.2868 %**, `active` true, **`sourceBroker` `DHAN`**, `dpQty`/`availableQty`/`profitLoss` **null**, `identityStatus` `RESOLVED`, `resolutionDisposition` `CANONICAL_P04`, `securityIdentity` `ISIN:INE009A01021:EQ` NON_AUTHORITATIVE, `lineageDigest` `7a257469750a21e508db478cb888f2e4a2d5167d3d060074d44fbb6c879c0acd`. W13: `30:INFY`, `VALUED`, stored divergence `872`, observed ltp `1183.6` (`SYNTHETIC_ONLY_NOT_LIVE_QUALIFIED`) |
| **What it is** | a **position snapshot of the Dhan demat account** — what that account showed on one date, and nothing more | the **application's stored portfolio state** — a `DHAN`-labelled position as imported/merged on 2026-11-22 (revision 4, +10,964.00 vs revision 3, i.e. exactly the `INFY` value); revision 5 retained it with exchange `NSE` persisted |
| **What it is not** | not proof that `INFY` is held nowhere else | not proof of ownership in any account, not an account statement, not a transaction or settlement record |

**Neither observation is edited, and the two are not reconciled into a narrative.** The export remains truthful
for its date and for the account it covers; the stored row remains truthful for its revision and its dates.
The `DHAN` source label on the stored row is recorded as what it is — a label on a stored record — and is
**not** treated as proof that the position sits in the Dhan demat account, nor as proof that it does not.

## 4. What the owner attestation establishes — and what it does not

The disposition answers the question `DEP7-OD-3` posed and only that question:

1. `INFY` (`INE009A01021`, `EQ_INFY_IN`) **is held in another account** — outside the Dhan demat account
   represented by the 2026-11-06 export. Stated by the owner, on 2026-12-08.
2. `INFY` is **retained in the accepted 65-holding population**, with this account representation recorded.

It does **not** establish, and no IPD artifact supports any of the following:

1. the **identity of the other account** — it is **unidentified by design**: this record (like every prior
   record) contains no account number, custodian, broker, demat, holder, jurisdiction, account type, status,
   or any other account attribute; none may be inferred from it;
2. that the position was **bought, sold, transferred, pledged, gifted, or off-market moved** at any time;
3. that the 2026-11-06 export **omitted** an existing position, or was otherwise incomplete or erroneous;
4. that the `DHAN_PORTFOLIO` revision-4 import **source file** was (or was not) a genuine Dhan capture;
5. any **date** on which the position entered its current account, or any quantity/price history before
   2026-11-22;
6. any **quantity, weight, eligibility or assessability** fact beyond the stored values quoted in §3;
7. that `B-06`, contract `D7`, the exactly-once broker-byte gate, or eligibility has moved at all — they
   have not.

**The attestation is not independently verified broker evidence.** It is an owner attestation — authoritative
for the owner decision it renders, and inadmissible as a substitute for a dated account artifact wherever a
dated account artifact is required. No such artifact exists in either repository today and none is produced,
admitted or pinned by this record.

## 5. The population state after this decision

| Dimension | State | Basis |
|---|---|---|
| Governed population | **65 holdings** — unchanged | `w12_governed_overlay_65.json`, sha256 `3621fead…685346` |
| `INFY` in the population | **Yes** — record unchanged (`VERIFIED_REL1_ACCEPTED_AND_PRIMARY_FILING`; `IN:CIN:L85110KA1981PLC013115`; sector `Technology`; REL-1 preserved; D05 prior CIN `L86033MH2008PLC368891` flag retained `d05ConflictDetected`) | same overlay |
| `INFY` in the authorized universe | **Yes** — `EQ_INFY_IN` | authenticated D05 master, 2,390 records, `b555fd28…` |
| 66th holding created | **No** | population count re-derived as 65 in this pass |
| Reconciliation arithmetic | **unchanged** — 68 = 64 matched + 3 outside universe scope + 1 in scope not on roster; 65 = 64 + `INFY`; net **3**, gross **5** | `export-68-to-population-65-reconciliation.json`, `4207578f…` |
| Row classification for `INFY` | **unchanged** — `ACCEPTED_HOLDING_WITHOUT_EXPORT_ROW`; `decisionRequired: ACCOUNT_REPRESENTATION_CONFIRMATION` (the decision this record renders); evidence quoted: "the accepted identity is the preserved REL-1 record …, not a position in this Dhan demat export" | same artifact |
| Export absence of `INFY` | **preserved verbatim** — zero `INFY` / `INE009A01021` occurrences | `source.csv`, `2dc1d1fb…` (grep-verified this pass) |
| `B-06` / eligibility / contract `D7` | **`B-06` OPEN**; eligibility **`NOT_ASSERTED`**; **`D7` OPEN** pending dated account evidence and its exactly-once broker-byte gate | §7, §8 |

## 6. Artifacts verified at this base (2026-12-08)

| Artifact | SHA-256 | Observation |
|---|---|---|
| Broker export `source.csv` (68 rows, ISIN-bearing, 2026-11-06) | `2dc1d1fba6e183cfa657652d0dab98daac570df6e3ef3adbbc8f2a397fcabd0d` | no `INFY` row (grep-verified) |
| Dhan web-UI surface (68 rows, no ISIN, 2026-11-05) | `c44e3cdb06e2d49f88c46d61867444f8a301cdf71a068b0e3aa1d748e6d52f31` | no `INFY` row (grep-verified) |
| Observed-row decomposition `rows.json` | `bfd0496e080fdd2c01f1033cf9adf2e33a218c589b9154bb5ae9ff5532a8c4d0` | no `INFY` row (grep-verified) |
| 68-row reconciliation `IPD_W12_DEP7_EXPORT_RECONCILIATION_V1` | `4207578f5188a9e7a8c394d99e6526da89a9495a41b5610e57ac831223588fb8` | `INFY` = population-only (`ACCEPTED_HOLDING_WITHOUT_EXPORT_ROW`) |
| Reconciliation record `W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md` | `e47e9b69e29e77ef826ab0087c72fff0da47ce422a753160308e2fb3810cf46a` | §8 poses OD-3; preserved verbatim |
| Authenticated universe deposit (2,390 records) | `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4` | `INFY` present as `EQ_INFY_IN` |
| Authenticated universe manifest | `7c5b60221102ff4b0646d89e39c9156eca9bcc4db6d7ed5c3b2d341f5e9b0012` | pinned, unchanged |
| Governed overlay-65 | `3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346` | `INFY` record retained, unchanged |
| Controlling ODR Group 1 | `aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f` | frozen; `D7` untouched |
| `B-06` root-cause investigation | `9370900e55c950ab739db8e50ce15b6cc87ef224a214e07cf6da24c8ae3dc11d` | `B-06` remains OPEN |
| `B-06` 68-row reassessment (+2026-11-08 PA review disposition) | `e249cd82a9d353c4d2334db9a1d5f2396bbd8aca8db07e0d02bd4bd990c3090a` | §9-C declination; fail-closed preserved |
| §9-A reassessment outcomes | `e99989b9962a686d33df42b43746f9127929ebced9c0a99690a64e6270ae5c2e` | 62/62 in-scope positions resolved; preserved |
| `DEP7-OD-1` owner disposition (closed — ratified) | `5fd6f36bd0c7bcf3412ff1ca88e9a26e440616b9f3c1b9f2deda0af08ce756a8` | untouched |
| `DEP7-OD-2` owner disposition (closed — Treatment A) | `090562e7f9a4e8cb78091e1943a45c9c8595ff3e40d4f0637aeab7228e805a7f` | untouched |
| REL-1 information set (IRR, read-only external evidence) | `f38334a45fcee8bc81bd9902afae9deda659ec9373778d4e113c20151b876065` | REL-1 eligible roster; `INFY` identity `IN:CIN:L85110KA1981PLC013115` |
| Roster of record, W15 outcomes (IRR, read-only external evidence) | `90a864c8e51de22eeb25edd28c635eea0a0db30e22a7fa820237d7d29b118eb0` | 65 rows; `INFY` row 30 |
| Resolver input transcription (IRR, read-only external evidence) | `a05b6aeab938d1b010a12e62031afb40bf5e715ca5703c51c4d357a859d24bfa` | `INFY` row: `EQ_INFY_IN`, `ISIN:INE009A01021:EQ` NON_AUTHORITATIVE |
| Governed issuer-key probe (IRR, read-only external evidence) | `90edfe074a0e8f478cba1c4055cab6b14c1d56eb8fe406b0ce8ebd9b926f1107` | `INE009A01021` → `IN:CIN:L85110KA1981PLC013115` (64 CIN-keyed + 1 equity-ISIN-keyed) |
| Published capture detail (IRR evidence branch `cb3ea285`, read-only) | `021fd139b0c8b4a28a861a532e666e66087c1beb41d6704a32174c32e8b2a464` | revision 4 detail; `INFY` row verbatim (§3) |
| Published capture revisions (IRR evidence branch `cb3ea285`, read-only) | `58323f799a3fb730732fe270e6caf96f387025c2bc858dc5fbadccaa645c1afe` | revision history §3 |
| Published W13 valuation report (IRR evidence branch `cb3ea285`, read-only) | `a849c2b7ed29783f5f8f041ff758f7c6ce3cd1ac3bc4074cf3440d0b331d2744` | `30:INFY`, `VALUED`, stored 1096.40 / 10964 / 2.2868 % |

External (IRR) artifacts are pinned by digest only; they were read read-only and are not vendored, copied or
modified by this record. The host-only revision-4/5 captures were not opened, re-run or re-attested here.

## 7. What is preserved, exactly

- **Universe: 2,390 authorized `NSE CM EQ` securities** — unchanged; deposit and manifest byte-identical.
- **Population: exactly 65 holdings** — no addition, no removal; overlay digest `3621fead…` unchanged.
- **`INFY`'s own identity facts** — ISIN `INE009A01021`, companyId `EQ_INFY_IN`, CIN `L85110KA1981PLC013115`
  (REL-1 accepted; REL-1 immutable digests preserved), NSE `EQ` `INFY`, BSE scrip `500209` — retained; not
  deleted, not demoted, not re-keyed by this record.
- **Historical evidence** — the 2026-11-06 export (including its absence of `INFY`), the 2026-11-05 web-UI
  surface, the observed-row decomposition, the reconciliation artifact and its record, and the published
  sanitized capture and W13 report all stand as dated, unedited.
- **`DEP7-OD-1`** — closed by ratification (retain the authorized universe); **not reopened, not narrowed**.
- **`DEP7-OD-2`** — closed by Treatment A (retain the 65-holding population; `ARKADE` not admitted);
  **not reopened**.
- **`B-06` remains OPEN**; **eligibility remains `NOT_ASSERTED`** for every instrument named here. This is an
  account-representation decision, not a substitution for either.
- **Contract `D7` remains OPEN** — see §8. No exactly-once broker-byte claim is enabled by this record.
- **`DEP-1`…`DEP-9`, ODR `D1`–`D7`, Option A unapproval, the `Services` vocabulary exclusion, the zero-fill
  prohibition, REL-1 `INFY`, the four `D3` `UNCLASSIFIED` holdings, the 56 `null` sectors, the 55
  `UNDECIDED_NULL` rows** — unchanged.

## 8. The remaining gate: dated account evidence, then exactly-once (`D7`)

This record renders the **representation** decision; it does **not** render the **verification** decision.
Raising this attestation to the standard contract `D7` requires, at minimum:

1. a **dated account artifact** evidencing the other account's `INFY` position (owner-supplied; its custody
   and publication discipline fixed at that time, e.g. an operator-supplied, sha256-registered drop admitted
   under the same evidence rules the 68-row export followed);
2. a **re-run of the DEP-7 reconciliation** recording the account representation against that artifact;
3. only then, consideration of the **exactly-once broker-byte gate** for the `INFY` row under contract `D7`.

Until all three are done, `D7` remains open, `B-06` remains open, and eligibility remains `NOT_ASSERTED`.
This record schedules none of those steps and grants no authorization of any kind — in particular, no new
universe or roster authorization, and no broker-byte or account-access grant.

## 9. Cross-references and the read-only boundary

- `W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md` §8 recorded `DEP7-OD-3` as decision-required. That record
  is preserved verbatim; this file changes only that item's status.
- Tracker `W12-COMPLETION-TRACKER-2026-12-08.md` — dependency row `DEP7-OD-3` → **CLOSED 2026-12-08 —
  ALTERNATIVE B**, with the dated addendum in §9 of that file.
- Pinned by `tests/w12_dep7_od3_owner_disposition.test.ts`.
- **Two incidental assertions were widened, not weakened** (same pattern as the OD-1→OD-2 widening):
  `tests/w12_dep7_od1_owner_disposition.test.ts` `DEP7-OD1-09` and `tests/w12_dep7_od2_owner_disposition.test.ts`
  now accept *either* the `AWAITING OWNER` state or this dated `CLOSED — ALTERNATIVE B` disposition for the row
  they pin; every other OD-1 and OD-2 assertion — the ratification, the Treatment A decision, the append-only
  addenda and the artifact hashes — is unchanged, and the OD-1 and OD-2 records themselves were not edited.
- **IRR was not modified.** IRR `main` continues to record `DEP7-OD-3` as `DECISION_REQUIRED_NOT_RENDERED`,
  plus the W13/capture artifacts unchanged. That lag is a property of the IPD-only execution boundary; the
  repair is a dated IRR consumption addendum under a separate owner-authorized IRR pass.

## 10. Non-goals and non-claims

- No account identity of any kind is recorded, inferred or hinted; **the other account remains unidentified
  by design**.
- No sale, disposal, transfer, purchase, pledge, gift, off-market movement, closure or account change is
  asserted; no acquisition date or price history is asserted.
- No claim that the 2026-11-06 export was erroneous, or that the stored `DHAN`-labelled row is incorrect.
- No roster revision, overlay rebuild, persistence, runtime install, activation or probe; no broker-side
  interaction; no host or production operation.
- No claim that this closes `B-06`, the contract `D7` line, or any Gate/Admission/Qualification.
- No claim about valuation `D1`–`D3`, `θM`, Dhan `W-12`, or any classification question.
- No arithmetic, count, digest or claim elsewhere in the ledger is amended; every prior record stands as dated.

## 11. Known limitations

1. The **revision-4 capture of 2026-11-26 is not published** in either repository (host artifact). The stored
   `INFY` row is therefore established through the published sanitized capture detail and W13 report, and
   through the owner's attestation — not by opening the capture. This is stated, not papered over.
2. The **owner attestation is not independently verified broker evidence**; the position in the other account
   has not been observed by any artifact this or any prior pass held.
3. The **account-change history** — how, when, or whether the position moved between accounts — is **unproven**
   and is not investigated here.
4. The 2026-11-06 export's correctness **as of its own date** is not adjudicated either way; its absence of
   `INFY` is preserved, not explained.
5. The `DHAN` source label on the stored row is recorded as a stored fact and is not adjudicated as an
   account or an import claim.
6. **IRR-side records lag** this disposition (see §9) and are not repaired in an IPD-only pass.
