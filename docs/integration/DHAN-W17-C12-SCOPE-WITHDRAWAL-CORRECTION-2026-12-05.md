# DHAN W-17 — Scope decision (correction and restatement): withdrawal of the intraday interval-coverage sub-requirement

**Recorded:** 2026-12-05
**Work Item:** W-17 · Gate E4 · Historical wire qualification
**Authority:** Sole Principal / Product Owner / Program Authority — @ramkivs
**Corrects:** [`DHAN-W17-C12-SCOPE-WITHDRAWAL-2026-12-05.md`](./DHAN-W17-C12-SCOPE-WITHDRAWAL-2026-12-05.md) (PR #262) and its machine-readable twin `evidence/dhan-w17-e4/c12-scope-withdrawal-2026-12-05.json` — **§1 only**, the C10 scope claim
**Predecessor records (unchanged, byte-identical):** [`DHAN-W17-E4-ATTEMPT3-ACCEPTANCE-AND-DISPOSITION-2026-12-03.md`](./DHAN-W17-E4-ATTEMPT3-ACCEPTANCE-AND-DISPOSITION-2026-12-03.md) · [`evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json`](../../evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json) · [`evidence/dhan-w17-e4/traded-session-evidence-status-2026-12-03.json`](../../evidence/dhan-w17-e4/traded-session-evidence-status-2026-12-03.json)
**Machine-readable twin:** `evidence/dhan-w17-e4/c12-scope-withdrawal-correction-2026-12-05.json`
**Qualification:** **NOT_VENDOR_QUALIFIED** — **unchanged**
**Vendor requests made by this record:** **none**

---

## 0. Bottom line

The scope decision stands and needs no correction: **the intraday interval-coverage sub-requirement is withdrawn from the W-17 qualification obligation**, because IIPS is a long-horizon investment application whose production consumers request `'1d'` only.

What this record corrects is a **scope over-reach** in how the predecessor record expressed that decision. The predecessor withdrew the `intervals beyond 1D` entry from **C10's `notMetFor`**. That is broader than the decision requires and broader than is acceptable: **C10 must be preserved unchanged, including its `notMetFor` contents.**

Interval coverage is withdrawn from the **qualification obligation** — the set of things W-17 must evidence before qualification may be considered. It is **not** struck from C10's historical record of what was not met. Those are different acts, and only the first is authorised.

Nothing else changes. C12 remains `NOT_MET`. C10 remains `PARTIALLY_MET` with its `notMetFor` intact. C10b remains open. C9 remains with D01. Qualification remains withheld.

---

## 1. The correction, stated precisely

| | Predecessor (PR #262) said | This record establishes |
|---|---|---|
| Scope of withdrawal | interval sub-requirement withdrawn from **the obligation** *and* the `intervals beyond 1D` entry withdrawn from **C10.`notMetFor`** | withdrawn from **the qualification obligation only** |
| Effect on C10 | "Only its `intervals beyond 1D` entry is withdrawn" | **C10 is preserved unchanged in full** — status, `notMetFor`, and every entry |
| Effect on C12 | `NOT_MET`, three remaining reasons | **unchanged — `NOT_MET`, all four reasons intact** |
| Effect on the obligation | interval coverage no longer required | **unchanged** — interval coverage no longer required |

The first row is the whole correction. The predecessor's *decision* was right; its *expression* touched an artifact it should not have touched.

### 1.1 Why the distinction is not pedantry

C10's `notMetFor` is a **record of observation**, not a statement of obligation. It says: *"as at 2026-12-03, coverage and provenance were not qualified for these four reasons."* That remained true regardless of what W-17 is later required to evidence.

Deleting `intervals beyond 1D` from that list would assert that, on 2026-12-03, interval coverage was *not* a gap in coverage qualification. That is false. Interval coverage genuinely was unobserved — and remains unobserved to this day. Withdrawing it from the **obligation** says we no longer require it; removing it from **C10's findings** would say we never lacked it. Only the former is true.

This is the same error the repository has already learned to avoid: the r2 failure was preserved rather than rewritten, and the r1 acceptance record declared `supersedesNothing: true` and amended only by cross-reference. A finding of "not met" is not undone by deciding it no longer matters.

### 1.2 What this means for the interval axis

It is withdrawn from scope, and it is **still unobserved**. Both statements are true simultaneously:

- **Outside qualification scope** — no request/response pair is required, and their absence does not block qualification.
- **Still unobserved** — none of `5m`, `1h`, `1d` has ever been exercised against the vendor.

The withdrawal is a **scope decision**, not an attainment. Nothing here should ever be read as evidence that intraday works, that the vendor supports it, or that the integration is closer to vendor qualification. It says only that the application does not need it.

---

## 2. The decision (restated, unchanged in substance)

> **The investment application consumes daily data only. The inspected production consumers request `'1d'`. Intraday interval coverage is therefore outside the applicable qualification scope — it is not an attained capability, and it is not evidence of vendor qualification.**

### 2.1 Basis — inspected production consumers

| Location | Finding |
|---|---|
| `src/d114/cm_udiff_parser.ts:318` | `interval: '1d'` |
| `src/d114/legacy_bhavcopy_parser.ts:225` | `interval: '1d'` |
| `src/contracts/d02_ohlcv.ts:11` | `CandleInterval` **declares** `'1m' \| '5m' \| '15m' \| '1h' \| '1d' \| '1w' \| '1M'` — a type surface, no consumer |
| `src/providers/dhan/dhan_historical_dto.ts:22-24` | `DHAN_SUPPORTED_HISTORICAL_INTERVALS` — a validation allow-list, no consumer |
| `src/persistence`, `src/portfolio`, `src/reporting` | no `'1m'` / `'5m'` / `'15m'` / `'1h'` occurrence |

**Every production consumer requests `'1d'`.** The intraday entries elsewhere are a declared surface and an allow-list, not requesting consumers. Every W-17 request ever executed used `interval: "1D"`.

### 2.2 Declared deployment model

Consistent with [`IPD-LIMITATION-B-C-PRINCIPAL-RISK-ACCEPTANCE-AND-CLOSURE-2026-12-04.md`](./IPD-LIMITATION-B-C-PRINCIPAL-RISK-ACCEPTANCE-AND-CLOSURE-2026-12-04.md) §1: single-user personal application; local, non-production; hosted exclusively on the Principal's Windows laptop; no shared-host or multi-user deployment; no production deployment.

**Scope guard.** Applies **only** to that deployment and a long-horizon investment use case. **Void** if the application acquires an intraday consumer — a live quote path, a momentum-signal or execution-timing feature — or any multi-user, shared-host or production deployment. Introducing such a consumer **re-opens** intraday interval qualification in full.

---

## 3. What is preserved exactly as recorded

Every item below is **unchanged** by this record. None is re-graded, re-stated, promoted, or edited.

- **`C12` = "Vendor qualification attained" remains `NOT_MET`**, with **all four** of its `whyStillNotMet` reasons intact, **including** `"Intervals other than 1D (5m, 1h, 1d) have no observed request/response pair."` That reason remains a factually accurate statement about what has been observed.
- **`C10` = "Historical coverage and provenance qualified" remains `PARTIALLY_MET`**, with its `notMetFor` **unchanged in full**: `adjustment basis`, `repeat-read revision`, **`intervals beyond 1D`**, `windows beyond 2 sessions`.
- **`C10b` — revision, retention and adjustment — remains OPEN** and unadvanced (§4.2).
- **`C9` remains assigned to D01** (§4.3).
- **Qualification remains `NOT_VENDOR_QUALIFIED`**; promotion **WITHHELD**.
- **Disposition remains `OBSERVED — WIRE VERIFIED — DAILY DATES CORROBORATED`.**
- **Every historical acceptance and qualification record is unedited** — `attempt3-acceptance-2026-12-03.json`, `traded-session-evidence-status-2026-12-03.json`, and the acceptance document remain **byte-identical**.
- **No validator, check, schema, writer or test is changed.** No check is relaxed, removed, or skipped.

### 3.1 What this record supersedes

**One claim, and only one:** the predecessor's statement that the `intervals beyond 1D` entry is withdrawn from `C10.notMetFor`, together with the corresponding line in its §3.2 (*"Only its `intervals beyond 1D` entry is withdrawn"*) and the `supersedes[]` entry in its machine-readable twin targeting that C10 field.

That claim is **corrected to: no C10 field is superseded.** The predecessor's substantive decision remains in force and is reaffirmed in §2.

---

## 4. Remaining qualification limitations — all unchanged

### 4.1 `C10a` — `providerResponseTimestamp` is never declared *(accepted provider limitation)*

Every Dhan response observed carries `providerResponseTimestamp: null` with evidence `NOT_DECLARED`. The vendor supplies no publication timestamp, so vendor-side availability **cannot be measured**. Not closable by repeating any request — it is a property of the vendor's response shape, not a gap in our collection.

Status: **accepted provider limitation.** Any freshness figure derived without it measures our own retrieval lag and must never be attributed to vendor latency.

### 4.2 `C10b` — revision, retention and adjustment remain unvalidated *(OPEN)*

`revision.state` is `BASELINE` with `priorContentDigest: null` on every observation; the `UNCHANGED` → `REVISED` restatement path has **never executed against real data**. `isAdjusted` is reported `false` but **never validated against a known corporate action**. Only two consecutive sessions have ever been observed.

Status: **OPEN.** Requires a second observation of an already-observed window, preferably spanning a known corporate action. **Not addressed, not narrowed, not advanced by this record.**

### 4.3 `C9` — `dailyFreshness` cannot qualify a past window *(assigned to D01)*

For any completed historical window, `ageSeconds = completedTradingDays × 86400` exceeds the `2×` suppression bound by construction, so `UNAVAILABLE` is arithmetic, not measurement. An affirmative result requires a **live D01 quote-path observation in an open session** returning `GOOD`.

Status: **assigned to D01.** Not moved, not resolved, not claimed here.

---

## 5. Explicitly out of scope

- **No change to vendor qualification status.** `NOT_VENDOR_QUALIFIED` throughout.
- **No promotion** of the integration, the provider, or any disposition.
- **No provider requests.** Quota consumed: **0**.
- **No alteration of historical acceptance evidence.** Zero pre-existing records modified.
- **No expansion into W-18** or any other qualification work.
- **No claim of attained intraday capability.**

---

## 6. Verification performed on this change

| Check | Result |
|---|---|
| `attempt3-acceptance-2026-12-03.json` unmodified | confirmed — not in diff |
| `traded-session-evidence-status-2026-12-03.json` unmodified | confirmed — not in diff |
| Predecessor record (#262) unedited | confirmed — not in diff; corrected additively |
| `C12` still `NOT_MET`, all four reasons intact | confirmed |
| `C10` still `PARTIALLY_MET`, `notMetFor` intact incl. `intervals beyond 1D` | confirmed |
| `C10b` still OPEN | confirmed |
| `C9` still assigned to D01 | confirmed |
| `qualification` still `NOT_VENDOR_QUALIFIED` | confirmed |
| Pinned test asserting C12 `NOT_MET` passes unmodified | `tests/dhan_w17_attempt3_acceptance.test.ts` — 17/17 |
| W-17 validation suites | 275 pass / 1 fail — the single failure is pre-existing (§6.1) |
| `npm run build:tsc` | exit 0 |
| `git diff --check` | clean |
| Vendor requests issued | **0** |
| Files changed | 2 added, 0 modified |

### 6.1 Pre-existing failure, not caused by this change

`dhan_w17_preparation_package` → *"generated output directories are git-ignored, not committed"* fails because `evidence/dhan-w17-e4/observations/raw-exchanges/raw-exchange-9c561e7f-…-e2.json` **is tracked**, committed by `6f1f312` alongside the attempt3-r3 evidence. The test asserts nothing under that path is tracked.

This reproduces identically on pristine `main` with this change stashed, and `main`'s CI fails on the same two steps. It is **not** addressed here — resolving it means untracking evidence a completed review relied upon, which is a separate decision. Recorded so the boundary of this change is auditable.

---

## 7. Disposition

**`OBSERVED — WIRE VERIFIED — DAILY DATES CORROBORATED`** — unchanged.
**`NOT_VENDOR_QUALIFIED`** — unchanged. Promotion **WITHHELD**.

The intraday interval-coverage **sub-requirement** is withdrawn from the W-17 **qualification obligation**. It is **not** an attained capability, and it is **not** evidence of vendor qualification. C12 remains `NOT_MET`. C10 is preserved unchanged in full. C10b remains open. The vendor remains unqualified.
