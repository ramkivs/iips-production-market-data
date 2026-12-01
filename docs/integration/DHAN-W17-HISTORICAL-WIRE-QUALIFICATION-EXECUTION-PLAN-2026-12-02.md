# DHAN W-17 — Historical Wire Qualification · Execution Plan (candidate window corrected to 2026-12-02 … 2026-12-04)

**Workstream:** W-17 — Qualify the Dhan historical request/response per interval · **Gate:** E4 (execution authorization)
**Repository:** `ramkivs/iips-production-market-data` · **Owner:** IPD
**Calendar basis:** `calendars/ipd-equity-2026.v2026-11-27.4.json` (id `IPD-EQUITY-2026-BOUNDED`)
**Machine-readable companion:** `evidence/dhan-w17-e4/request-manifest.json`
**Record date:** 2026-12-01 (candidate-date correction)

> **Status: PLANNING ONLY — NOT EXECUTED — NOT VENDOR-QUALIFIED.**
> **No historical request has been made. No credential was read. No calendar row was added. No observation evidence was generated.**
> **This document is not a request authorization.** It fixes the candidate window so a later, separately authorized execution is unambiguous. Quota consumption by this change: **0**.

---

## 0. Headline finding

The W-17 candidate window is **2026-12-02 through 2026-12-04 inclusive** at the caller boundary, which becomes **`toDate = 2026-12-05`** on the wire for the interval that uses the documented exclusive upper bound.

Those three dates sit **entirely outside** the retained calendar's coverage. Coverage ends **2026-11-27** for `NSE_EQ` and **2026-11-19** for `BSE_EQ`. All three candidate dates are therefore **UNKNOWN**, and the number of **confirmed eligible dates is zero**.

That is the whole point of this record: the window is being fixed *before* execution precisely so that nobody executes against it and then mistakes a vendor candle for proof of an eligible session.

---

## 1. What this correction changes, and what it does not [R]

| Aspect | State after this correction |
|---|---|
| Caller `fromDate` | `2026-12-02` |
| Caller `toDate` | `2026-12-04` (inclusive) |
| Vendor `toDate` | `2026-12-05` (exclusive) |
| Candidate date count | 3 |
| Calendar coverage end | `2026-11-27` (NSE) / `2026-11-19` (BSE) |
| Candidate dates inside coverage | 0 |
| Confirmed eligible dates | **0** |
| `capture-template.json` | **Untouched** — out of scope, not created, not modified |
| Evidence-closure direction | **Preserved** — closure on observation, never on planning |
| Request authorization | **None.** `vendorRequestAuthorized: false` |
| W-17 status | **NOT EXECUTED / NOT VENDOR-QUALIFIED** |

The correction is deliberately *only* a date fix plus an unchanged calendar assessment. It adds no implementation, no test, no capture template and no evidence of any observation.

### 1.1 The correction, stated plainly

The previously prepared candidate dates were superseded. The corrected values are:

```text
caller fromDate        2026-12-02
caller toDate          2026-12-04   (inclusive)
vendor toDate          2026-12-05   (exclusive, callerToDate + 1 calendar day)
```

The exclusive-bound derivation is UTC calendar arithmetic, not trading-day arithmetic. It is the same rule already encoded at `src/providers/dhan/dhan_historical_dto.ts` (`buildDhanHistoricalRequestBody`) and unit-tested in `tests/dhan_daily_request_boundary.test.ts`, including the year boundary `2026-12-31 → 2027-01-01`.

---

## 2. Calendar assessment — the decisive constraint [R]

Source of truth: `calendars/ipd-equity-2026.v2026-11-27.4.json`.

| Item | Value |
|---|---|
| Calendar id | `IPD-EQUITY-2026-BOUNDED` |
| Version | `2026-11-27.4` |
| `qualification.asOf` | `2026-11-27` |
| NSE_EQ continuous coverage | `2026-11-01` … **`2026-11-27`** |
| BSE_EQ continuous coverage | `2026-11-01` … **`2026-11-19`** |
| Explicit December rows present | **one** — `2026-12-25` (Christmas, CLOSED, exchange holiday) |
| Explicit rows for `2026-12-02`/`03`/`04` | **none** |

The calendar's own outside-coverage rule is the binding text:

> "UNKNOWN/UNAVAILABLE: only explicit rows qualify; no runtime weekday inference, elapsed-time or cross-venue fallback"

Applying it:

| Candidate date | Explicit row | Status | Eligible | Reason |
|---|---|---|---|---|
| `2026-12-02` | no | **UNKNOWN** | **no** | Beyond coverage; no inference permitted |
| `2026-12-03` | no | **UNKNOWN** | **no** | Beyond coverage; no inference permitted |
| `2026-12-04` | no | **UNKNOWN** | **no** | Beyond coverage; no inference permitted |

**Coverage ends 2026-11-27. All three candidate dates are UNKNOWN. Confirmed eligible dates: 0.**

Two clarifications that are easy to get wrong:

1. The presence of a `2026-12-25` holiday row does **not** imply that December is covered. A holiday row is a closure assertion for one date; it is not a coverage grant and it says nothing about `2026-12-02`–`04`.
2. `2026-12-02`, `-03` and `-04` are weekday dates. That is **not** evidence of a session. The calendar explicitly forbids weekday inference, and no dated exchange artifact for these dates has been reviewed.

### 2.1 Consequence for any future execution

A response covering these dates **cannot be attributed** to confirmed exchange sessions. Until an authorized calendar change adds explicit rows, any such data must be retained as **UNATTRIBUTED**, and it cannot support a D02 coverage or freshness claim. Attribution is a *precondition* of closing W-17, not a follow-on nicety.

### 2.2 What this record does not do to the calendar

- It does **not** extend coverage past `2026-11-27`.
- It does **not** add, amend or re-version any calendar row.
- It does **not** treat `2026-12-25` or any other row as a precedent for December coverage.

Extending coverage is a separate, governed act requiring dated exchange evidence, and it is out of scope here by instruction.

---

## 3. Planned intervals — all still unqualified [R]

No interval has ever been exercised against the vendor. The table records intent only.

| Interval | Vendor token | Canonical | Caller range | Wire `toDate` (1D only) | Boundary status |
|---|---|---|---|---|---|
| 1m | `1m` | `1m` | 2026-12-02 … 2026-12-04 | n/a | PROVISIONAL |
| 5m | `5m` | `5m` | 2026-12-02 … 2026-12-04 | n/a | PROVISIONAL |
| 15m | `15m` | `15m` | 2026-12-02 … 2026-12-04 | n/a | PROVISIONAL |
| 1h | `1h` | `1h` | 2026-12-02 … 2026-12-04 | n/a | PROVISIONAL — token absent from documented enum |
| 1D | `1D` | `1d` | 2026-12-02 … 2026-12-04 | **`2026-12-05`** | Implemented + unit-tested; **never observed** |

Notes that must survive into any execution record:

- Only `1D` converts the caller inclusive end to the documented exclusive wire end. The other intervals are deliberately unchanged, and their end-date semantics are unqualified.
- `1h` is not in Dhan's documented interval vocabulary. Whether it works, whether it aliases, or whether `/charts/intraday` is required instead, is **unknown** and is an intended finding of the future execution — not an assumption here.
- `DHAN_MAX_HISTORICAL_WINDOW_DAYS = 365 * 5` is a local guard, not an observed vendor limit. The *effective* limit remains unknown (W-18).
- The per-request count is intentionally **unset** in the manifest. Instrument scope, retry budget and the `/charts/intraday` necessity test belong to the authorized execution record. Naming a number now would be a fabricated budget.

---

## 4. Evidence-closure direction — preserved [R]

W-17 closes on **observation**, never on planning. This record makes the closure obligation sharper, not looser, because the candidate window now sits outside coverage.

**Closure requires all of:**

1. a bounded live window separately authorized and recorded against the live request budget;
2. an observed request/response pair retained per planned interval;
3. the daily inclusive→exclusive boundary confirmed by observation, not only by unit test;
4. the `1h` token — and every other token — confirmed against observed vendor behaviour;
5. every returned date attributed to an explicit calendar row, or explicitly recorded as **UNATTRIBUTED**;
6. the `/charts/intraday` necessity question answered from observation;
7. the observed per-request limit replacing `365*5` as a documented effective limit by evidence.

**Current blockers, all open:** the window is outside calendar coverage; no live window is authorized; zero `/charts/historical` calls have ever been made.

`evidence/dhan-w17-e4/capture-template.json` is **unchanged** and is not part of this change. Nothing in this record may be used to pre-populate, seed or generate observation evidence.

---

## 5. Explicitly not performed [R]

- No historical request issued to Dhan; quota consumption 0.
- No credential material read, logged or transmitted.
- No calendar row added, extended, amended or re-versioned.
- No observation evidence generated; `capture-template.json` untouched.
- No `/charts/intraday` call; no limit experiment; no retry or rate-limit probing.
- No unrelated W-14 artifacts and no `downloads/` content in this change set.

---

## 6. Verification performed on this change [R]

| Check | Result |
|---|---|
| `git diff --check` | clean (no whitespace errors) |
| Manifest JSON parses | yes |
| Caller window is 3 inclusive dates | yes — 2026-12-02, 2026-12-03, 2026-12-04 |
| Vendor-exclusive bound | `2026-12-05` everywhere it appears |
| Duplicate date fields agree | yes — top-level window and all five interval entries carry identical dates |
| Calendar coverage end matches source | yes — 2026-11-27 (NSE) / 2026-11-19 (BSE) |
| Candidate dates all UNKNOWN | yes — 3 of 3 |
| Confirmed eligible dates | **0** |
| `capture-template.json` in diff | **no** — untouched |
| Authorization language | planning-only; `vendorRequestAuthorized: false`; no authorization granted |
| W-14 / `downloads/` files in diff | none |

---

## 7. Bottom line

The candidate window for W-17 is corrected and now frozen at **2026-12-02 … 2026-12-04 inclusive**, wire end **`2026-12-05` exclusive**.

Those dates remain outside the retained calendar: coverage stops at **2026-11-27**, all three dates are **UNKNOWN**, and **zero** dates are confirmed eligible. Nothing here authorizes a request, extends the calendar, or produces observation evidence.

**W-17 remains NOT EXECUTED / NOT VENDOR-QUALIFIED.**
