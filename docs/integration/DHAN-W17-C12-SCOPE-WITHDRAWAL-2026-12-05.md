# DHAN W-17 — Scope decision: withdrawal of intraday interval qualification (C12)

**Recorded:** 2026-12-05
**Work Item:** W-17 · Gate E4 · Historical wire qualification
**Authority:** Sole Principal / Product Owner / Program Authority — @ramkivs
**Predecessor records (unchanged):**
[`DHAN-W17-E4-ATTEMPT3-ACCEPTANCE-AND-DISPOSITION-2026-12-03.md`](./DHAN-W17-E4-ATTEMPT3-ACCEPTANCE-AND-DISPOSITION-2026-12-03.md) ·
[`evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json`](../../evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json) ·
[`evidence/dhan-w17-e4/traded-session-evidence-status-2026-12-03.json`](../../evidence/dhan-w17-e4/traded-session-evidence-status-2026-12-03.json)
**Machine-readable twin:** `evidence/dhan-w17-e4/c12-scope-withdrawal-2026-12-05.json`
**Qualification:** **NOT_VENDOR_QUALIFIED** — **unchanged**
**Vendor requests made by this record:** **none**

---

## 0. Bottom line

The intraday interval axis (`5m`, `1h`, `1d`; and by extension `1m`, `15m`, `1w`, `1M`) is **withdrawn from the W-17 vendor-qualification obligation.** IIPS is a long-horizon investment application that consumes daily data only; no non-test application path requests an intraday interval, so intraday capability is outside the scope of what must be qualified.

This record withdraws **one sub-requirement** of the vendor-qualification criterion. It does **not** promote the disposition, does **not** close C12, and does **not** qualify the vendor. C12 remains `NOT_MET`.

---

## 1. An important correction of terminology, recorded before the decision

The shorthand "C12" used in review conversation has been ambiguous, and the ambiguity matters enough to pin down rather than perpetuate.

In [`attempt3-acceptance-2026-12-03.json`](../../evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json), **`C12` is not "interval coverage."** It is the *vendor-qualification attained* criterion:

| Criterion | Definition in the acceptance record | Status |
|---|---|---|
| `C12` | **"Vendor qualification attained"** | `NOT_MET` |
| `C10` | "Historical coverage and provenance qualified" | `PARTIALLY_MET`, `notMetFor` includes `intervals beyond 1D` |

Interval coverage beyond `1D` appears as **one of four** stated reasons inside `C12.whyStillNotMet`, and as **one of four** entries in `C10.notMetFor`. It is a sub-requirement of two criteria, not a criterion of its own.

**Therefore this decision is expressed precisely as: the withdrawal of the interval-coverage sub-requirement from the W-17 qualification obligation.** C12 and C10 both remain otherwise intact and untouched. Anything less precise would leave a reader believing C12 itself was satisfied by this record, which would be false.

---

## 2. The decision

> **The investment application consumes daily data. No non-test application path requests intraday intervals. Intraday capability is therefore outside the required qualification scope.**

The Principal directs that intraday interval qualification (`5m`, `1h`, `1d`) be **withdrawn** from the W-17 vendor-qualification obligation, for the declared deployment.

### 2.1 Basis — verified against this repository, not assumed

The decision rests on a code inspection recorded at the time of this decision. `src/` was searched for interval consumers:

| Location | Finding |
|---|---|
| `src/contracts/d02_ohlcv.ts:11` | `CandleInterval` **declares** `'1m' \| '5m' \| '15m' \| '1h' \| '1d' \| '1w' \| '1M'` — a type surface, not a consumer |
| `src/providers/dhan/dhan_historical_dto.ts:22-24` | `DhanHistoricalInterval` / `DHAN_SUPPORTED_HISTORICAL_INTERVALS` **declare** `1m, 5m, 15m, 1h, 1D` — a validation allow-list, not a consumer |
| `src/d114/cm_udiff_parser.ts:318` | `interval: '1d'` |
| `src/d114/legacy_bhavcopy_parser.ts:225` | `interval: '1d'` |
| `src/persistence`, `src/portfolio`, `src/reporting` | **no** occurrence of `'5m'`, `'1h'`, `'1m'`, `'15m'` |

**No non-test application path requests an intraday interval.** The intraday entries in the D02 contract and the Dhan DTO are a *declared surface* with no *requesting consumer*. Qualifying vendor behaviour for a surface the application never invokes would consume live request budget to characterise capability that is never exercised.

The observed execution history corroborates this: every W-17 request ever made has been `interval: "1D"`.

### 2.2 Declared deployment model (the scope of this decision)

Consistent with [`IPD-LIMITATION-B-C-PRINCIPAL-RISK-ACCEPTANCE-AND-CLOSURE-2026-12-04.md`](./IPD-LIMITATION-B-C-PRINCIPAL-RISK-ACCEPTANCE-AND-CLOSURE-2026-12-04.md) §1:

- Single-user personal application.
- Local, non-production deployment.
- Hosted exclusively on the Principal's current Windows laptop.
- No shared-host or multi-user deployment.
- No production deployment.

**Scope guard.** This withdrawal applies **only** to that declared deployment and to a long-horizon investment use case. It is **void** if the application acquires an intraday consumer — for example a live quote path, a momentum-signal or execution-timing feature, or any multi-user or production deployment. Introducing such a consumer **re-opens** intraday interval qualification in full. The withdrawal is not silently expanded beyond the model above.

---

## 3. What is superseded, and what is emphatically not

### 3.1 Superseded (disposition only)

This record supersedes, **for the declared deployment**:

- the interval-coverage sub-requirement as stated in `C12.whyStillNotMet[0]` (`"Intervals other than 1D (5m, 1h, 1d) have no observed request/response pair."`), **for qualification purposes**; and
- the `intervals beyond 1D` entry in `C10.notMetFor`, **for qualification purposes**; and
- the corresponding `C12 — vendor qualification additionally requires interval coverage beyond 1D` position recorded in the predecessor acceptance document §11.

### 3.2 Not superseded, not altered, not rewritten

The following are **preserved exactly as recorded**:

- **`C12` remains `NOT_MET`.** This record withdraws a sub-requirement; it does not satisfy, close, or re-grade the criterion. C12's remaining three blocking reasons stand unaltered (§4).
- **`C10` remains `PARTIALLY_MET`.** Only its `intervals beyond 1D` entry is withdrawn; `adjustment basis`, `repeat-read revision`, and `windows beyond 2 sessions` remain.
- **Qualification remains `NOT_VENDOR_QUALIFIED`.** Promotion is **WITHHELD**.
- **Every historical acceptance and qualification record is unedited.** No historical result is rewritten. The interval sub-requirement's recorded status stands as the accurate description of what was observed before this decision; this record adds a *forward-looking scope disposition* on top of it, it does not retcon it.
- **`evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json` and `evidence/dhan-w17-e4/traded-session-evidence-status-2026-12-03.json` are byte-identical after this change.**
- **The W-17 validators are unchanged.** No check is relaxed, removed or skipped.

### 3.3 Why the historical records are not amended

Amending `C12.whyStillNotMet` to delete the interval reason would falsify the record: at the time of that assessment, interval coverage genuinely was unobserved and genuinely did block qualification. Deleting the reason would make a past disposition read as though it had always excluded intervals, and would destroy the audit trail explaining why C12 was `NOT_MET`.

The established repository practice for this exact situation — followed by the r1 acceptance record itself, which declared `supersedesNothing: true` and amended only by cross-reference — is **additive supersession**: a new record states the scope change, and the old record continues to describe what was true when it was written. This record follows that practice.

---

## 4. Remaining qualification limitations — unchanged by this record

Three gaps remain. **This decision closes none of them.**

### 4.1 `C10a` — `providerResponseTimestamp` is never declared *(provider limitation)*

Recorded as a **limitation of the provider**, not as work outstanding.

Every Dhan response observed carries `providerResponseTimestamp: null` with evidence `NOT_DECLARED`. The vendor supplies no publication timestamp, so the interval between vendor-side availability and daemon retrieval **cannot be measured**. This is not closable by repeating any request; it is a property of the vendor's response shape. Any freshness figure derived without it measures our own retrieval lag and must never be attributed to vendor latency.

Status: **accepted provider limitation.** No vendor request will resolve it.

### 4.2 `C10b` — revision, retention and adjustment remain unvalidated *(open)*

- `revision.state` is `BASELINE` with `priorContentDigest: null` on every observation to date; the `UNCHANGED` → `REVISED` restatement path has **never executed against real data**.
- `isAdjusted` is reported `false` but has **never been validated against a known corporate action.**
- Only two consecutive sessions have ever been observed.

Status: **OPEN.** Requires a second observation of an already-observed window, and preferably one spanning a known corporate action. **Not addressed, not narrowed, and not advanced by this record.**

### 4.3 `C9` — `dailyFreshness` cannot qualify a past window *(assigned to D01)*

For any completed historical window, `ageSeconds = completedTradingDays × 86400` exceeds the `2×` suppression bound by construction, so `UNAVAILABLE` is arithmetic rather than a measurement. The criterion cannot vary and therefore cannot be met. An affirmative result requires a **live D01 quote-path observation in an open session** returning `GOOD`.

Status: **assigned to D01.** It is the D01 clock-skew acceptance case and does **not** belong to W-17. This record does not move it, resolve it, or claim it.

---

## 5. Explicitly out of scope

By instruction, and recorded so the boundary is auditable:

- **No expansion into W-18.** The vendor's real per-request depth limit (`DHAN_MAX_HISTORICAL_WINDOW_DAYS = 365 * 5` is a local guard, never an observed vendor limit) and the absence of chunking are **untouched** by this record. They remain exactly as recorded in the roadmap. *Observation for the reader: for a long-horizon investment application, depth is a more consequential unqualified dimension than intraday intervals ever were. That is noted here and deliberately not acted upon.*
- **No expansion into any other qualification work.**
- **No vendor request** of any kind. Quota consumed: **0**.
- **No calendar change** — no row added, extended, amended, or re-versioned.
- **No validator, schema, writer or test change.**
- **No change to the disposition** `OBSERVED — WIRE VERIFIED — DAILY DATES CORROBORATED`.
- **No promotion whatsoever.**

---

## 6. Effect on the W-17 closure obligation

W-17's closure obligation is reduced by exactly one axis. It is not made easier in any other respect.

| Obligation | Before this record | After |
|---|---|---|
| Daily (`1D`) wire contract | qualified — 23/0/0 | **unchanged** |
| Dates confirmed as traded sessions (C11) | `MET` | **unchanged** |
| Interval coverage beyond `1D` | required | **WITHDRAWN** |
| `providerResponseTimestamp` (C10a) | required | **limitation — accepted, not closable** |
| Revision / retention / adjustment (C10b) | required | **unchanged — OPEN** |
| `dailyFreshness` affirmative (C9) | boundary case | **assigned to D01 — unchanged** |

**W-17 remains `NOT_VENDOR_QUALIFIED`.** Remaining closure requires C10b to be evidenced and C10a to be formally accepted as a standing provider limitation. Neither is delivered here.

---

## 7. Verification performed on this change

Read-only review of the repository; no vendor contact.

| Check | Result |
|---|---|
| No non-test intraday consumer in `src/` | confirmed — see §2.1 |
| `attempt3-acceptance-2026-12-03.json` unmodified | confirmed — not in diff |
| `traded-session-evidence-status-2026-12-03.json` unmodified | confirmed — not in diff |
| Prior acceptance documents unmodified | confirmed — not in diff |
| `C12` still `NOT_MET` in the historical record | confirmed — unchanged |
| `qualification` still `NOT_VENDOR_QUALIFIED` | confirmed — unchanged |
| Reviewer-visible pinning test still passes unmodified | `tests/dhan_w17_attempt3_acceptance.test.ts` — 17/17 |
| W-17 validation suites | 276 assertions, 0 failures |
| `npm run build:tsc` | exit 0 |
| `git diff --check` | clean |
| Vendor requests issued | **0** |
| Files changed | 2 (this document + its machine-readable twin) |

---

## 8. Disposition

**`OBSERVED — WIRE VERIFIED — DAILY DATES CORROBORATED`** — **unchanged.**

**`NOT_VENDOR_QUALIFIED`** — **unchanged.**

Intraday interval qualification is **withdrawn** from the W-17 qualification obligation for the declared deployment. C12 remains `NOT_MET` on its other grounds. The vendor is **not** qualified, and this record neither asserts nor implies otherwise.
