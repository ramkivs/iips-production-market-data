# W-17 E4 — O3: the Infosys 1:1 bonus (ex-date 2018-09-04) and Dhan price adjustment

**Date:** 2026-12-03
**Event:** Infosys Ltd, NSE `INFY` / ISIN `INE009A01021` / Dhan `1594` — **1:1 bonus**, ex-date **2018-09-04**, record date **2018-09-05**
**Status:** **EVENT FULLY ESTABLISHED. OBSERVATION BLOCKED ON VENDOR RETENTION.**
**Vendor requests made:** **0. Quota consumed: 0.**

| | Outcome |
|---|---|
| Corporate-action event established | **YES** — 7 independent sources, one disagreement documented |
| Adjustment verdict (adjusted vs unadjusted) | **NOT DETERMINED** — no observation possible |
| D02 factor correctness | **NOT DETERMINED** — but the convention defect below was found and fixed |
| Historical return economic consistency | **NOT DETERMINED** — depends on the above |
| Historical-data availability limitation | **YES — the material finding.** 2018 daily data is beyond Dhan's documented 5-year retention (1 186 days past the cutoff) |
| C10 | **Still `PARTIALLY_MET`.** Adjustment remains the blocking gap. |

---

## 1. The event — authoritative evidence

**1:1 bonus. Ex-date 2018-09-04. Record date 2018-09-05. Adjustment multiplier 0.5.**

Announced 2018-07-13, shareholder approval 2018-08-22, to mark the 25th year of the Indian
listing. Governed as `evidence/dhan-w17-e4/corporate-actions/infy-bonus-2018-09-04.json`.

| Source | Kind | Confirms |
|---|---|---|
| Business Standard, 27-Aug-2018 | contemporaneous news | record 05-Sep, **ex 04-Sep** |
| Business Standard, 04-Sep-2018 | contemporaneous news | trading ex-date 04-Sep, 1:1 |
| The Hindu BusinessLine, 31-Aug-2018 | contemporaneous news | ex 04-Sep, 1:1, 8th bonus since listing |
| Economic Times (carries the ISIN) | corporate-action table | ann. 13/07/2018, 1:1, rec. 05/09/2018, ex 04/09/2018 |
| Trendlyne | corporate-action table | ex 04-Sep-2018, 1:1, rec. 05-Sep-2018 |
| Moneycontrol | corporate-action table | ex 04-Sep-2018, 1:1 |
| Zerodha / NSE F&O note | adjustment-factor statement | factor (A+B)/B = **2**, i.e. ×0.5 on price |

### The one disagreement, recorded rather than smoothed over

BSE's corporate-action page **briefly showed 04-Sep-2018 as the record date** and the company
revised it to **05-Sep-2018 within hours**; contemporaneous commentary documents the revision.
BSE also shows the **2015** bonus with no ex-date at all, and the Infosys FAQ's bonus table is
**fiscal-year** based, which is why the 2018 event appears there under FY2019.

**Impact on O3: none.** The assessment uses the **ex-date** and the **ratio**, on which every
source agrees.

### Price context from contemporaneous reporting

| Point | Value | Source |
|---|---|---|
| Cum close, 3-Sep-2018 | **₹1 434.25** | Moneycontrol: "the stock price halved from its previous closing value of Rs 1,434.25" |
| Ex session close, 4-Sep-2018 | **₹737.15 NSE** / ₹735.65 BSE | DNA India |

The *market* gapped down ~50 % on the ex-date because the share count doubled. That is the real
corporate action. Whether the *vendor's series* shows that step or restates it is the question
O3 was designed to answer.

---

## 2. What Dhan claims, and why it is not evidence

Dhan's support FAQ states:

> "Yes, the Daily Historical Data provided through Dhan's Data API **is adjusted** for corporate
> actions such as bonuses and splits."

**Classified `VENDOR_DOCUMENTED_NOT_MEASURED`.** A vendor FAQ is a support statement, not an
observation. It may be stale, may apply only to recent history, may apply to splits but not
bonuses, and Dhan's documentation has changed shape across API versions. **It has not been
verified against any returned series, and this record does not accept it as established.**

> Note also the second documented limit: Dhan states **daily** data back to inception but
> **intraday only for 5 years**, while a Dhan principal has separately stated that
> "Historical data for Dhan Data APIs are available for period of 5 years." The two statements
> are **inconsistent**, and neither has been measured by IIPS.

---

## 3. The historical-data availability limitation — the material finding

**The 2018-09-04 event cannot be observed.** Not because of a defect, but because it is outside
the vendor's documented retention.

| | |
|---|---|
| Event age at 2026-12-03 | **3 012 days** (~8.25 years) |
| Dhan documented retention | **5 years** |
| Vendor cutoff as of 2026-12-03 | **2021-12-03** |
| Shortfall | **1 186 days beyond reach** |

### A correction I had to make to my own first draft

My initial assessment also claimed IPD's own `DHAN_MAX_HISTORICAL_WINDOW_DAYS = 1825` blocked the
window. **That was wrong.** That constant bounds the **span of a single request**, not the **age
of the data**: a `2018-08-30 … 2018-09-06` window spans **8 days** and passes it comfortably.
There is **no age or lookback check anywhere in IPD**; `validateDhanHistoricalRequest` checks
only ordering and span.

The unit test now pins both facts, so the invented second blocker cannot quietly return.
**The single real blocker is vendor retention.**

### Why "blocked" and not "impossible"

Vendor retention is **documented, not measured**. A 2018 request either returns bars or does
not, and that is cheaply falsifiable — but it consumes the one-shot budget, and the documented
position says it will fail. The honest classification is **BLOCKED**, with the residual
uncertainty named rather than hidden.

**Consequence for the platform:** the most recent INFY corporate action is the **2018-09-04
bonus** (and the 2018-09-12 split). **There is no INFY ex-date inside the vendor's 5-year
retention window at all.** So for this instrument, adjustment behaviour cannot be established
empirically through Dhan under the current retention — not now, and not by waiting.

---

## 4. A real defect found while implementing the assessment

Implementing `assessCorporateActionAdjustment` forced the adjustment arithmetic to be written
down precisely, and that exposed a **convention collision in the repository**:

- **D04 stores a MULTIPLIER.** `CorporateActionPayload.adjustmentFactor` is multiplied into an
  unadjusted price: `adjustHistoricalPrice = price × factor` (`src/pit/corporate_actions.ts`).
  For a 1:1 bonus that multiplier is **0.5**.
- **NSE publishes the RECIPROCAL (2)** and **divides** by it.

My first implementation mixed them and **inverted both** the adjusted/unadjusted discriminator
and the return arithmetic. The tests caught it against the real 2018 prices, and it took four
corrections to get the direction right:

| Series | Raw ratio across ex-date | Verdict |
|---|---|---|
| **Unadjusted** (raw exchange prices) | 737.15 / 1434.25 = **0.5140** ≈ multiplier 0.5 | `UNADJUSTED` |
| **Adjusted** (cum restated to 717.125) | 737.15 / 717.125 = **1.0279** ≈ 1, an ordinary day | `ADJUSTED` |

The convention is now stated in the module and in the event record, with a
`conventionWarning` field. **This is the kind of error that would have silently inverted every
future adjustment verdict**, so finding it before any vendor budget is spent is the main
technical result of this round.

### The economic consequence, now quantified rather than asserted

For an unadjusted series across this event:

| | |
|---|---|
| Naive return computed from the returned candles | **−48.60 %** |
| Economically correct return | **+2.79 %** |
| Error | **51.39 percentage points** |

A −48.6 % "loss" across a day the stock actually rose 2.79 %. Any multi-year return, CAGR,
drawdown or volatility built on an unadjusted series is materially wrong — and weekly/monthly
aggregation would compound it. This is exactly why C10's adjustment item matters more than the
other remaining gaps.

---

## 5. Observation parameters, had it been reachable

Prepared so that a change in retention, or a different instrument, needs no re-derivation.

| Field | Value |
|---|---|
| Endpoint | `POST /v1/charts/historical` (via the loopback daemon) |
| `securityId` | `"1594"` |
| `exchangeSegment` | `"NSE_EQ"` (mandatory) |
| `instrument` | `"EQUITY"` |
| `interval` | `"1D"` |
| `fromDate` | `2018-08-30` |
| `toDate` | `2018-09-06` |
| Vendor window | **8 days** — inside IPD's 1 825-day span bound |
| Calendar | `calendars/ipd-equity-2026.v2026-12-03.6.json` |

### ⚠ Known calendar limitation

**The governed calendar covers only 2026-01-15 … 2026-12-25. It cannot resolve any 2018 date.**
`assessDailySeries` would return `NOT_ASSESSABLE_CALENDAR_COVERAGE` and
`verifyLatestCompletedSession` a 2018 date it cannot resolve. This is a **pre-existing
limitation, correctly reported rather than papered over**: the calendar is a 2026 artifact.

For a 2018 observation the completeness check would have to be supplied a historical calendar,
**which does not exist in this repository** — so the O3 window would have had to be assessed on
candle arithmetic alone, with the calendar-derived assertions explicitly marked unassessable.
That is a second, independent reason an O3 result would have been weaker than the 2026 results,
and it is worth recording before anyone assumes the calendar generalises backwards.

---

## 6. Expected results (the decision table)

Had the window been reachable, the outcome would map as follows:

| Observation on the returned series | Verdict | Consequence |
|---|---|---|
| Ratio ≈ 1.0 (cum restated to ~₹717) | **ADJUSTED** | `isAdjusted` could be set `true` truthfully for this interval; returns computable |
| Ratio ≈ 0.5 (cum = ₹1 434.25, ex = ₹737) | **UNADJUSTED** | D04 binding to D02 becomes mandatory before any return is shown |
| Ratio ≈ anything else | **INCONSISTENT** | A found defect: wrong factor, partial adjustment, or restated series |
| Bars missing near the ex-date | **INDETERMINATE** + a C10 completeness defect | Higher severity than the adjustment question |
| Non-200 / empty | No conclusion | Report and stop |

**Every branch is a real finding.** The assessment cannot "pass" by default: a missing bar
yields `INDETERMINATE`, never a green result.

---

## 7. Evidence requirements and verification procedure

Reuse the Attempt 3 mechanism unchanged — no new tooling:

1. `w17-preflight.mjs` — read-only prerequisites; only loopback `/v1/health`, no vendor call.
2. `w17-execute.mjs` — the one-shot governed request, with `IIPS_DHAN_HTTP_CAPTURE_PATH` set.
3. Capture: raw request body, raw response body, both SHA-256 digests, HTTP status, `bodyBytes`,
   `retrievalTimestamp`, `correlationId`; headers redacted (`access-token`, `client-id`).
4. Normalise through the adapter → `candles`, `provenance`, `dailyCompleteness`,
   `latestCompletedSession`, `dailyPublication`.
5. `assessCorporateActionAdjustment({ candles, event })` → `basis`, `rawRatio`, `reasoning`.
6. `assessReturnConsistency({ assessment })` → the naive-vs-correct return and materiality.
7. `w17-validate.mjs` / `w17-revalidate.mjs` — offline revalidation.

**Verification that the observation itself is sound** (all must hold before any adjustment
verdict is read): request SHA matches, response SHA matches, epoch cross-check converts to the
expected IST session dates, `servedFromCache: false`, `revision.state: BASELINE` on a first read.

**Preserved:** no existing evidence was modified. The event record is additive; the Attempt 3
records, raw capture references and calendar snapshots are untouched.

---

## 8. Cost and rate limits

- Limiter: **60 requests / 60 000 ms** (`dhan_operational_controls.ts:244`), `maxAttempts` 3 →
  worst case 3 requests. One request is trivially inside it.
- **Zero requests were made here.** Quota consumed: **0**.
- Dhan Data API is a flat subscription (₹499 + taxes / month per Dhan's own statement) with no
  per-request charge. **Documented, not measured by IIPS.**

---

## 9. C10 assessment after O3

**Unchanged at `PARTIALLY_MET`.** O3 established the event and the mechanism, and eliminated a
false assumption, but produced **no adjustment observation** — so it cannot advance the
criterion it was designed to advance.

| C10 sub-item | Status after O3 |
|---|---|
| Completeness for 26/27-Nov-2026 | **MET** (unchanged) |
| Identity and provenance | **MET** (unchanged) |
| Repeat-read revision | **NOT MET** — O1 still outstanding, and cheap |
| **Adjustment basis determined** | **NOT MET — and now shown to be unreachable for INFY** |
| Intervals beyond 1D | **NOT MET** |

**The honest position:** daily data is correct for the two corroborated 2026 dates; it remains
**unadjusted across corporate actions**, and for INFY that cannot now be tested against a real
event through Dhan. Long-term return analysis stays barred until either an instrument with a
recent ex-date is used, or an adjustment model is bound to D02 from governed D04 records.

---

## 10. Next executable step

**Repository-side, no vendor budget:**

```bash
npm ci && npm run build
node --test dist/tests/w17_e4_o3_adjustment.test.js
```

**Then one of two decisions, and only one of them costs quota:**

1. **(Free, recommended) Re-target O3 to an instrument with a corporate action inside the
   5-year window.** INFY has none. A constituent with a 2022–2026 split or bonus makes the same
   test answerable with the same code — the assessment is instrument-agnostic. This needs only a
   governed D04 record plus a calendar that covers that date.
2. **(Costs one request) Spend a single authorised request on the 2018 window to falsify the
   retention limit empirically.** If Dhan does retain 2018 daily data, the block lifts and O3
   completes. If it returns empty, the documented limit is confirmed at a cost of one request.

**My recommendation is (1)**, because the platform's actual need is adjustment behaviour for the
period it will analyse — which is inside the retention window — not for 2018 specifically.

**Disposition unchanged: `NOT_VENDOR_QUALIFIED`.**
