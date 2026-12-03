# NSE calendar — governed post-session re-grade of 26 and 27 November 2026

**Date:** 2026-12-03
**Scope:** NSE cash-equity calendar grading only. **Nothing else in the snapshot changes.**
**Result:** a new immutable snapshot `calendars/ipd-equity-2026.v2026-12-03.6.json` (`version: "2026-12-03.6"`, **82** rows) in which exactly **two** rows advance from `NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION` to `DATED_REPORT_ARTIFACT`.
**W-17 E4:** C11 `PARTIALLY_MET → MET`. **W-17 remains `NOT_VENDOR_QUALIFIED`.**

---

## 1. Why this action was needed, and why it is not a rewrite

The two dates were graded as **forward sessions**. A forward session becomes a past session once a dated post-session artifact exists. `.4` and `.5` both faced this and both chose to **preserve the row byte-for-byte** and record a `priorForwardRowReconfirmation` block — correctly, because at those moments no row change had been authorised and, in `.5`'s case, the re-confirmation was explicitly described as *incomplete* ("does NOT claim a dated 27-Nov-2026 post-session report was inspected").

That preservation rule is what makes `.1`–`.5` trustworthy. So the re-grade could not be done by editing a row.

**The generator had no way to express it.** `scripts/ipd-calendar-extend-nse.mjs` hard-refuses any prior-row change:

```
[calendar] REFUSING: NSE:2026-11-26 already exists in the base snapshot. Extensions add, they never rewrite.
```

Rather than bypass the generator with a hand edit — which would have made the change invisible and unauditable — the generator was extended with a **narrow, verified re-grade path**. This is the first snapshot produced through it.

---

## 2. The governed re-grade discipline

A re-grade is expressible **only** through a `regrades` array in an extension spec, and the generator enforces:

| Rule | Enforced behaviour |
|---|---|
| **Advance only** | Grades move along a fixed ladder `FORWARD_SESSION → NO_DATED_ARTIFACT_OBSERVED → DATED_REPORT_ARTIFACT`. A downgrade is refused: *"Evidence grades may only advance. A downgrade is not expressible."* |
| **Dated artifact mandatory** | `file`, `url`, `httpStatus`, `sha256` (64-hex), `retrievedOn`, `retrievedOnUtc`, `matchedRow` are all required. An assertion without an artifact is rejected. |
| **`from` must match reality** | The row's actual current grade must equal the declared `from`, or the run aborts. |
| **Non-grade fields frozen** | Every field outside `evidenceGrade` and `source` must survive byte-identical, or the run aborts naming the field. |
| **Target must exist** | A regrade may not target a missing row or a row added in the same spec. |
| **Reproducible** | `--check` re-generates and must match the committed snapshot byte-for-byte. |
| **Generator still refuses everything else** | The addition path is unchanged; `.5` still reproduces exactly from `.4` and `2026-12-04.nse.json`. |

All six refusals are covered by `tests/w06_calendar_regrade.test.ts`, including an explicit proof that a downgrade cannot be expressed.

---

## 3. The evidence

Both files were retrieved by the governed read-only verifier on the Windows host. Neither was reconstructed.

| | 2026-11-26 | 2026-11-27 |
|---|---|---|
| File | `sec_bhavdata_full_26112026.csv` | `sec_bhavdata_full_27112026.csv` |
| HTTP | 200 | 200 |
| Bytes | 403,413 | 403,571 |
| SHA-256 | `2d3a4b9c…387ab8` | `784a7ca6…024497` |
| Retrieved (UTC) | `2026-12-03T10:59:51.647Z` | `2026-12-03T10:59:53.664Z` |
| Row selector | `SYMBOL=INFY`, `SERIES=EQ`, `DATE1` verified | same |

**Exact agreement on every compared field:**

| Date | Field | Dhan | NSE | Δ |
|---|---|---|---|---|
| 26-Nov | Open | 1151.00 | 1151.00 | 0.00 |
| | High | 1185.00 | 1185.00 | 0.00 |
| | Low | 1148.30 | 1148.30 | 0.00 |
| | Close | 1183.00 | 1183.00 | 0.00 |
| | Volume | 16676971 | 16676971 | exact |
| 27-Nov | Open | 1179.00 | 1179.00 | 0.00 |
| | High | 1179.00 | 1179.00 | 0.00 |
| | Low | 1151.30 | 1151.30 | 0.00 |
| | Close | 1151.30 | 1151.30 | 0.00 |
| | Volume | 10015114 | 10015114 | exact |

**A useful independent check:** the 27-Nov file's `PREV_CLOSE` is `1183.00`, which equals the 26-Nov file's `CLOSE`. The two files therefore describe **consecutive sessions with none intervening** — consistent with the caller window `2026-11-26 … 2026-11-27` inclusive and the vendor-exclusive end `2026-11-28`.

**Identity** is unchanged and is *not* claimed from the bhavcopy: the file carries no ISIN. The chain remains NSE row (`INFY`/`EQ`) → Dhan scrip master (`NSE`+`EQ`+`INFY` → `SEM_SMST_SECURITY_ID=1594`, unique) → declared target `INE009A01021`. The BSE listing of the same ISIN is a different security id (`500209`).

---

## 4. What changed in `.6`, exactly

| Property | `.5` | `.6` |
|---|---|---|
| Rows | 82 (NSE 48 / BSE 34) | **82 — identical key set** |
| Rows changed | — | **2** |
| Fields changed per row | — | **`evidenceGrade`, `source` only** |
| `status` | `OPEN` | `OPEN` — unchanged |
| `sessions` | 09:15–15:35, 15:50–16:00 | **identical** |
| `dayKind` | `ORDINARY_TRADING_DAY` | unchanged |
| NSE coverage | 2026-11-01 … 2026-12-04 | **unchanged** |
| BSE coverage | 2026-11-01 … 2026-11-19 | **unchanged** |
| Sources | 39 | **40** (1 appended, 39 preserved verbatim) |
| SHA-256 | `74623a46…19cbef` | `680fd535…2e12e7` |

Every predecessor `.1`–`.5` is byte-identical and still reproduces from its own base.

---

## 5. What this does **not** establish

- **It does not qualify the Dhan vendor.** C11 is met; vendor qualification is not. Interval coverage beyond `1D` is unobserved, and `providerResponseTimestamp` is `NOT_DECLARED` on every response, so vendor-side availability cannot be measured.
- **It does not re-grade the other forward rows.** `02/03/04-Dec-2026` remain forward sessions pending their own post-session confirmation. `28/29-Nov` remain weekend closures.
- **It does not change coverage.** No date is added and no bound moves.
- **It does not touch the Windows host**, issue any vendor request, or modify the attempt-3 observation, raw capture or validation JSON.
- **It does not make the snapshot read by the daemon at execution time `.6`.** Attempt 3 ran against `.5`, and its records correctly say `calendarVersion: "2026-12-01.5"`. That provenance is preserved deliberately; see `request-manifest.json` → `crossReference.calendarRegrade`.

---

## 6. Authority

The generator's own header records that calendar decisions are made under the accepted bounded calendar model and that automated authors are "not a claimed acceptance act". Re-grading a previously accepted row is a stronger act than adding one, so it required an explicit **operator instruction**, which was given. This document does not self-authorise: it records the instruction, the evidence it was based on, and the exact mechanical constraint that kept the change to two grade fields.

**What / Who / How / When**

| # | What | Who | How | Status |
|---|---|---|---|---|
| 1 | Retrieve official NSE post-session files for both dates | Operator / Arena verifier | Read-only, no vendor request | **Done** — both HTTP 200 |
| 2 | Compare against the daemon's returned candles | Verifier | Header-name lookup, symbol+series+date selection | **Done** — all ten fields exact |
| 3 | Authorise the grade advance | **Operator** | Explicit instruction | **Given** |
| 4 | Extend the generator with a governed re-grade path | Arena | Advance-only ladder, artifact-mandatory, field-frozen | **Done** — 20 tests |
| 5 | Produce `.6` and verify | Arena | Generator + `--check` | **Done** — reproducible |
| 6 | Update C11 and disposition records | Arena | Additive revisions | **Done** |

---

## 7. Remaining gaps after this re-grade

| Gap | Blocks vendor qualification? | Next action |
|---|---|---|
| Intervals other than `1D` (5m, 1h, 1d) unobserved | **Yes** | Authorised live intervals, one at a time under the one-shot discipline |
| `providerResponseTimestamp` `NOT_DECLARED` | No (but limits provenance) | Needs a vendor response shape carrying its own timestamp; not closable by repeating this request |
| Vendor revision/retention untested (`BASELINE`, no prior digest) | No | A second observation of the same window later in time |
| `isAdjusted` unvalidated against a corporate action | No | An ex-date window observation |
| `dailyFreshness` cannot affirmatively qualify a historical window | No | Pursue as the D01 live quote-path acceptance case, not a historical one |

**W-17 E4 stands at `OBSERVED — WIRE VERIFIED — DAILY DATES CORROBORATED`. Qualification: `NOT_VENDOR_QUALIFIED`.**
