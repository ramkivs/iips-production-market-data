# W12 `DEP7-OD-1` — Owner disposition: universe scope **RATIFIED — retain the existing authorized universe** (2026-12-08)

| Field | Value |
|---|---|
| **Document ID** | `W12-DEP7-OD1-OWNER-DISPOSITION-2026-12-08` |
| **Date** | `2026-12-08` |
| **Repository** | `ramkivs/iips-production-market-data` (`IPD`) — execution/recording |
| **Companion IRR state** | **Read-only in this execution.** IRR's records (`evidence/w12-dep7-export-reconciliation-receipt-2026-12-08/`, tracker §16.411, contract addendum 2026-12-08) pin the pre-decision state and remain on `main` unedited; they now lag this disposition by design of the read-only boundary (see §8) |
| **Authority** | **Owner (`ramkivs`), explicit decision rendered 2026-12-08** — the OD-1 question posed by `W12-DEP7-68ROW-EXPORT-RECONCILIATION-2026-12-08.md` §8, Option (B)-style ratification of the prior PA disposition |
| **Base** | IPD `main` @ `feb2ae2a735ed1c78b3ab87417a80128b3381296` (includes PR #282, DEP-2/DEP-5 closure — untouched here) |
| **Status** | **RATIFIED — DISPOSITION RENDERED.** `DEP7-OD-1` is **CLOSED** by this record. `DEP7-OD-2` / `DEP7-OD-3` remain **OPEN** (untouched) |

> This is a **ratification of the existing refusal of universe expansion**, not a new universe authorization.
> No universe was widened, no holding was added or removed, nothing was admitted. The three excluded
> securities remain fail-closed `UNMAPPED_IDENTIFIER` **by design**. Fail-closed behaviour is preserved.

---

## 1. The owner decision, verbatim (2026-12-08)

> Ratify the prior PA disposition of 2026-11-08 under §9-C. Retain the existing authorized universe and explicitly exclude all three securities:
>
> - `INE721I01024` — National Stock Exchange of India
> - `INE583V01021` — Radhika Jeweltech
> - `INE562X01013` — Univastu
>
> This is a ratification of the existing refusal of universe expansion, not a new universe authorization.

## 2. What this disposition does and does not do

**Does:** confirms, as an explicit W12-context owner act, the standing 2026-11-08 PA REVIEW DISPOSITION to `IIPS_V3_D05_B06_68ROW_REASSESSMENT_2026-11-08.md` ("§9-C disposition: **ACCEPTED.** Universe expansion declined. … Fail-closed behaviour preserved."; sha256 `e249cd82a9d353c4d2334db9a1d5f2396bbd8aca8db07e0d02bd4bd990c3090a`, at IPD `main`), rendered for the three rows of the 68-row broker export.

**Does NOT:** widen, re-open, bracket, alias, except or extend the authorized universe; create any mapping, alias, exception, or eligibility bypass; touch the D05 deposition, its manifest, the overlay, any roster, or any historical record; render `DEP7-OD-2` or `DEP7-OD-3`; change any count, digest or status anywhere prior.

## 3. The explicit exclusions (by exact ISIN)

| ISIN | Name (verbatim broker surface) | NSE evidence | BSE evidence | Broker export position | Basis for exclusion (A) | In authorized universe? |
|---|---|---|---|---|---|---|
| `INE721I01024` | `National Stock Exchange of India ` | No NSE CM EQ listing (absent from `EQUITY_L(1).csv` series=EQ, 2,630 rows) | BSE ACTIVE group **A** scrip `544937` | 8 @ 1785.00 | BSE-exclusive active group A equity; outside `NSE CM EQ` act scope | **No** |
| `INE583V01021` | `Radhika Jeweltech` | NSE symbol `RADHIKAJWE`, series **`BE`** (not EQ) | BSE ACTIVE group **`T`** (SME/T2T) scrip `540125` | 100 @ 56.90 | NSE `BE` series; `BE` is exactly the class the `NSE CM EQ` scope act excludes by series | **No** |
| `INE562X01013` | `Univastu` | NSE symbol `UNIVASTU`, series **`BE`** (not EQ) | Absent from BSE active-equity master (2026-11-07 cleaned, 5,137 rows) | 20 @ 76.80 | NSE `BE` series; absent from BSE active-equity | **No** |

Evidence of exclusion (all byte-pinned, verified at IPD `main` @ `feb2ae2a…` on 2026-12-08):

| Artifact | SHA-256 |
|---|---|
| Authorized universe deposit, 2,390 records | `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4` (`…2026-11-08.json`) |
| Deposit manifest (`BATCH-D05-REPLACEMENT-AUTHENTICATED-UNIVERSE-2026-11-08-001`; supersedes Broad-Universe `2250`) | `7c5b60221102ff4b0646d89e39c9156eca9bcc4db6d7ed5c3b2d341f5e9b0012` |
| Governed overlay-65 | `3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346` |
| 68-row reconciliation (`IPD_W12_DEP7_EXPORT_RECONCILIATION_V1`) | `4207578f5188a9e7a8c394d99e6526da89a9495a41b5610e57ac831223588fb8` |
| Reconciliation record | `e47e9b69e29e77ef826ab0087c72fff0da47ce422a753160308e2fb3810cf46a` |
| B-06 root-cause investigation | `9370900e55c950ab739db8e50ce15b6cc87ef224a214e07cf6da24c8ae3dc11d` |
| B-06 68-row reassessment governance record (+2026-11-08 PA review disposition addendum) | `e249cd82a9d353c4d2334db9a1d5f2396bbd8aca8db07e0d02bd4bd990c3090a` |
| §9-A reassessment outcome (65/68 resolved; three rows `UNMAPPED_IDENTIFIER`; `EXCLUDED_FROM_UNIVERSE by PA 2026-11-08`) | `e99989b9962a686d33df42b43746f9127929ebced9c0a99690a64e6270ae5c2e` |
| Authenticated identity outcomes (ISIN-free surface; 3 RESOLVED / 65 UNRESOLVED) | `4712ebb2ef217c9ad80afd7f529648a1fb3eb386720677d71f6fca4fbb52fe13` |
| Broker export `source.csv` | `2dc1d1fb…` full: `2dc1d1fba6e183cfa657652d0dab98daac570df6e3ef3adbbc8f2a397fcabd0d` |
| UI reconstruction surface | `c44e3cdb06e2d49f88c46d61867444f8a301cdf71a068b0e3aa1d748e6d52f31` |
| Controlling ODR Group 1 | `aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f` |

Independent re-derivation (this pass): the authenticated universe contains none of the three ISINs (2,390 records recomputed), and ARKADE (`INE0QRL01017`, in scope, `EQ_ARKADE_IN`) remains present — untouched, as `DEP7-OD-2`'s domain.

Row-numbering note (both are used in the record; never mix): UI-surface order `44` / `51` / `63` (authenticated-outcomes `rowIndex`, WS-A doc, B-06 root cause, IPD DEP-7 §2, IRR receipt); export 1-based data-row `52` / `56` / `62` (recon `exportRowIndex`, B-06 reassessment table, `source.csv` physical lines 53/57/63).

## 4. What is preserved, exactly

- **Universe: 2,390 authorized NSE CM EQ securities** — unchanged, additive-nothing, subtractive-nothing; `…2026-11-08.json` and manifest byte-identical (`b555fd28…` / `7c5b6022…`); the superseded 2,250-record Broad-Universe deposition stays retained-as-legacy evidence; nothing is deleted or edited.
- **Population: exactly 65 holdings** — the governed overlay-65 (`3621fead…`), the W15 roster and the eligible-roster proposal stand unchanged; the three excluded securities remain **outside** it.
- **Reconciliation arithmetic (ledger of record):** 68 export rows = 64 matched + 3 outside universe scope + 1 in-scope off-roster (`ARKADE`); 65 = 64 + `INFY`; net difference **3**, gross difference **5**. No three-row drop ever existed; nothing about that arithmetic changes.
- **Fail-closed identity behaviour:** the three securities continue to resolve to `UNMAPPED_IDENTIFIER` through the governed path (ISIN-first; exact keys only; no fuzzy matching, aliases, exceptions or substitution). No alias, mapping, exception, eligibility bypass, alternative mapping or downgrade of any control was created or authorized.
- **B-06 remains OPEN** (2026-11-08 PA review: "B-06 must not be marked complete, closed or production-accepted…").
- **Eligibility remains `NOT_ASSERTED`** for every instrument named here; a scope act would not assert eligibility, and this ratification asserts nothing new.
- **ODR Group 1** decisions (`D1`–`D7`), `DEP-1`/`DEP-2`/`DEP-3`/`DEP-4`/`DEP-5`/`DEP-6`/`DEP-8`/`DEP-9` states, Option A unapproval, `Services` vocabulary exclusion, zero-fill prohibition, REL-1 `INFY` identity, the four `D3` UNCLASSIFIED holdings, the 56 `null` sectors, §16.xxx IRR history — all unchanged.

## 5. Future universe expansion remains possible — by a separate new act only

Ratifying expansion-refusal now does **not** foreclose expansion later. Any future admission of the three (or any of them) requires:

1. **A new, separate PA authorization act** (a new `AD-*`/`AUTH-*` reference; the `AUTH-D05-REPLACEMENT-AUTHENTICATED-UNIVERSE-ACT-2026-11-08-001` cannot and will not be edited), explicitly naming the class(es) admitted — for rows 51/63 that is the NSE `BE` class (a new scope for those series), and for row 44 the BSE-exclusive listing class (a new scope for BSE-exclusive active equity) — and enumerating the admitted ISINs;
2. **A new deposition** built under that act from source exports with full revalidation (NSE/BSE masters re-acquired; counts/tier/digest republished; superseded deposit retained immutable);
3. **The complete required validation and acceptance process**: corpus audit, byte-identity `--check`, hydration/integrity suites re-pinned, overlay/roster rebuild, owner acceptance act (all proposal records are `PROPOSED_PENDING_OWNER_REVIEW`), and only then population/roster/receipt impacts — as separate, separately authorized steps.

Nothing in this ratification waives, presumes, schedules or accelerates any of that. "Possible later" means: lawful, and requiring its own act — never implied, never automatic, and never available by silence.

**OD-1's disposition leaves exactly-once claims against broker bytes blocked** for the three rows under the retained act (contract `D7`), which is the ratified state of record — not a defect, and not waivable except by §5's process.

## 6. Cross-references and convention notes

- Reconciliation record §8 named `DEP7-OD-1` as DECISION_REQUIRED_NOT_RENDERED; this record renders it (ratification). The record is preserved verbatim; this file supersedes only that item's status.
- Row-index duality listed in §3. The two conventions coexist in the record; both are pinned by the focused test.
- This record was registered by the same IPD PR that carries the tracker row update (`W12-COMPLETION-TRACKER-2026-12-08.md`, Strand A dependencies table: `DEP7-OD-1` → **CLOSED 2026-12-08** with dated reference), the dated addendum to the universe-scope contract record of execution (`IIPS_V3_D05_AUTHENTICATED_UNIVERSE_REPLACEMENT_EXECUTION_2026-11-08.md`, append-only), and focused validation (`tests/w12_dep7_od1_owner_disposition.test.ts`).
- **IRR was not modified in this execution** (read-only boundary). IRR-side records now state the pre-decision status; the dated IRR addendum is a separate, owner-authorized step.

## 7. Non-goals and non-claims

- `DEP7-OD-2` (`ARKADE`) and `DEP7-OD-3` (`INFY`) are **not decided**, not touched, remain `DECISION_REQUIRED_NOT_RENDERED`.
- No universe admission, no alias/exception/mapping creation, no eligibility claim, no persistence, no runtime install, activation or probe; no broker-side interaction; no production or host operation of any kind.
- No claim that this decision closes B-06, the contract `D7` line, or any Gate/Admission/Qualification. No claim about valuation D1–D3, `θM`, the 55 `UNDECIDED_NULL` rows, Option A, or REL-1 (all untouched).
- No arithmetic, count, digest or claim elsewhere in the ledger is amended; every prior record stands as dated.

## 8. Known limitation (stated, not fixed here)

IRR `main` (merged PR #720, `6cd0aa2b…`) records `DEP7-OD-1…3` as `DECISION_REQUIRED_NOT_RENDERED` and states the universe is unchanged — accurate at its date, incomplete as to OD-1 today. Because this execution is IPD-only, that lag is **not** repaired here. The correct repair is a dated IRR addendum (receipt/contract/tracker §16.412+) under a separate owner-authorized IRR pass.
