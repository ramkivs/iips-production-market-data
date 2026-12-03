# W-17 E4 — C9 and C10: daily historical freshness and coverage

**Date:** 2026-12-03
**Commit base:** `abe8cd51793419a5b31ed5010daf6a9a4d7b483c` (PR #250 merged)
**Scope:** Dhan daily (`1D`) historical data for long-term equity analysis. No vendor request is made by this record.
**Verdict in one line:** C9's `UNAVAILABLE` is an **arithmetic tautology, not a defect**, and the criterion as written is **not answerable for historical data** — it has been replaced with the question that is answerable. C10 is **met for the corroborated window** and **unproven beyond it**, with adjustment status the remaining material gap.

| | Status |
|---|---|
| C9 — historical daily freshness | **ANSWERS CHANGE; NOT ANSWERABLE AS WRITTEN.** New mechanism implemented and tested. |
| C10 — daily coverage and provenance | **MET for 26/27-Nov-2026; PARTIALLY MET overall** (adjustment, retention, longer windows). |
| Vendor qualification | **`NOT_VENDOR_QUALIFIED` — unchanged.** |

---

## 1. C9 — why historical daily candles report `UNAVAILABLE`

### 1.1 The exact cause (traced, not inferred)

`src/quality/freshness_evaluator.ts:142` sets, for a `DAILY_CLOSE` session:

```ts
if (session.kind === 'DAILY_CLOSE') ageSeconds = completedTradingDays * 86_400;
```

`completedTradingDays` counts **sessions between the bar's date and the evaluation instant**
(`:132-140`), and `:144-150` then applies the AD-12 bands against the `D02_OHLCV` nominal
threshold of 24 h (`DEFAULT_FRESHNESS_CONFIG.D02_OHLCV`):

| Band | Condition | Verdict |
|---|---|---|
| GOOD | age ≤ 24 h | — |
| STALE | 24 h < age ≤ 48 h | — |
| UNAVAILABLE, `suppressExecution: true` | age > 48 h | **this is what a historical candle always hits** |

The Attempt 3 records show it exactly: **4 completed trading days → 345 600 s** and
**3 completed trading days → 259 200 s**, i.e. 4× and 3× the nominal threshold.

**The arithmetic is correct for the question it asks.** "How old is the newest bar I hold?"
is a real question, and for a bar dated 26-Nov evaluated on 3-Dec the answer really is four
trading days. The defect is not in the arithmetic — it is that this **is not a freshness
question for a completed daily bar**:

- A 2019 close is no less correct for being old. Price history does not decay.
- For any historical window the verdict is **predictable before the request is made**.
  `UNAVAILABLE` therefore carries **zero information**: it is the sound of a rule being
  applied to a question it cannot answer.
- Worse, because it is always `UNAVAILABLE`, it **cannot discriminate**. A vendor that
  silently drops yesterday's bar produces the same `UNAVAILABLE` as one that is perfect.
  A metric that cannot fail cannot pass.

**`suppressExecution: true` is also easy to misread.** On the historical path it is advisory
only: `dhan_historical_adapter.ts` attaches `dailyFreshness` as a projection, the envelope
stays `ok: true`, and nothing converts suppression into a failed retrieval. Treating it as
"the retrieval was suppressed" would be wrong — no retrieval was suppressed.

### 1.2 What Dhan actually declares

**Nothing about publication time.** `providerResponseTimestamp` is structurally
`NOT_DECLARED` (`dhan_historical_provenance.ts:16-22`): the historical payload carries
**no vendor-side timestamp field at all**. What Dhan does declare, via the candles
themselves, is the only instant it can be held to:

- `timestamp[]` — **epoch SECONDS at candle START** (provisional semantics, now confirmed
  by the Attempt 3 epoch cross-check: `1795631400` → `2026-11-25T18:30:00Z` = 26-Nov
  00:00 IST).
- No revision marker, no `isAdjusted` flag, no publication instant, no row count.

So the four D-4.3 instants remain: `marketTimestamp` **DECLARED**,
`providerResponseTimestamp` **NOT_DECLARED**, `retrievalTimestamp` **DECLARED** (IPD's own
receive instant), `cacheTimestamp` **NOT_AVAILABLE** until stored.

### 1.3 How freshness *should* be measured for completed daily data

Replace the age-of-bar question with the **"was it due, and did it arrive"** question, measured
in **sessions**, not seconds. Implemented in `src/quality/daily_bar_freshness.ts`:

```
secondsSinceSessionClose = evaluationInstant − exchange session close
```

measured **from the session close**, never from the bar's period start. This matters: at
00:00 IST a bar's period start is 16 hours *before* its session even closes, so measuring
from the period start would report every bar as already a day old the instant it was
published.

| State | Meaning | Is it a defect? |
|---|---|---|
| `PUBLISHED` | Bar held; session closed | No |
| `PENDING_PUBLICATION_WINDOW` | Bar absent, closed ≤ tolerance ago | **No** — this is the legitimate publication delay |
| `OVERDUE_ABSENT` | Bar absent, closed > tolerance ago | **Yes** |
| `SESSION_NOT_CLOSED` | Session has not closed yet | No — a negative age is never reported |
| `UNRESOLVED` | Calendar does not cover the date | No — unknown, not missing |

**The tolerance is declared, not measured.** `DEFAULT_DAILY_PUBLICATION_TOLERANCE_SECONDS`
is **6 h** from the session close and every verdict carries
`derivation: 'EXCHANGE_SESSION_CLOSE_PLUS_DECLARED_TOLERANCE'` and
`vendorPublicationInstantDeclared: false`, so the assumption cannot be mistaken for a vendor
fact. **No live observation has yet timed Dhan's EOD publication**, so this number is an
operational assumption that the first timed observation should replace.

### 1.4 Holidays, weekends and delayed EOD publication

All three are handled by making the **calendar the sole authority**:

- **Weekends/holidays** — the calendar says `CLOSED`; nothing is missing. A window may
  legitimately *end* on a weekend (26-Nov → 29-Nov is complete with only 2 sessions).
- **Delayed publication** — the `PENDING_PUBLICATION_WINDOW` band exists solely for this.
  Without it, every normal evening would raise a false defect.
- **Calendar gaps** — a date the calendar does not cover is `UNRESOLVED`, **never** assumed
  to be a session and **never** assumed to be a holiday. This is what stops a calendar hole
  from silently becoming either a phantom missing bar or a silently ignored one.

### 1.5 Verifying the latest completed trading day

`verifyLatestCompletedSession` derives "the latest completed session" **from the calendar**,
walking backwards over calendar dates until it finds a session whose close has passed. It
deliberately does **not** use the newest returned bar — otherwise a vendor that silently
stops one day short would define its own success criterion. Tested exactly for that: a
series containing only a 1-Nov bar still reports 2-Dec as the latest completed session and
`LATEST_BAR_OVERDUE`.

Applied to the real Attempt 3 observation (3-Dec 14:48 IST, before the 16:00 IST close):
latest completed session = **2026-12-02**, **not held** by a 26/27-Nov request,
`LATEST_BAR_OVERDUE`. That is the honest answer, and it is the answer the old projection
could never give.

### 1.6 Recommended C9 acceptance criteria

> **C9 (revised).** For a governed daily request over a bounded window:
> 1. Every expected session in the window returns exactly one bar (`complete: true`), and
>    no bar falls on a non-session date.
> 2. The latest completed session is identified **from the calendar**, and its bar is
>    either present or `PENDING_PUBLICATION_WINDOW`.
> 3. No bar in the window is `OVERDUE_ABSENT`.
> 4. The verdict states its own derivation and never claims a vendor publication instant.
> 5. `dailyFreshness`'s `UNAVAILABLE` is **recorded as expected arithmetic** and is **not**
>    treated as a freshness failure for historical data.

Criterion (1) belongs to C10's mechanism but is listed here because C9 and C10 are answered
by the same evidence; they were always one question split in two.

**The old C9 cannot be "met".** Nothing observable can make a bar dated 26-Nov less than 48 h
old on 3-Dec. Retaining it as an acceptance criterion would guarantee a permanent red.

---

## 2. C10 — coverage, completeness and provenance

### 2.1 Method

`assessDailySeries` reconciles **requested dates vs returned bars vs expected calendar
sessions**, and reports separately — because they mean different things:

| Finding | Meaning | Test |
|---|---|---|
| `missingDates` | Calendar says OPEN, no bar | 26-Nov absent → `INCOMPLETE_MISSING_SESSIONS` |
| `duplicateDates` | Two bars for one session | duplicate 26-Nov → `INCOMPLETE_DUPLICATE_BARS` |
| `unexpectedDates` | Bar on a CLOSED date, or outside the window | bar on 28-Nov (Sat) → `INCOMPLETE_UNEXPECTED_BARS` |
| `unresolvedDates` | Calendar does not cover the date | 2027 dates → `NOT_ASSESSABLE_CALENDAR_COVERAGE` |

An empty series reports **every session missing**, never "empty success". A non-daily
interval emits **no** completeness assertion, because session semantics are undefined for it.

### 2.2 Results on the real Attempt 3 window

`2026-11-26 … 2026-11-27`, INFY / `NSE_EQ` / security `1594`:

- expected sessions **2**, returned **2**, `complete: true`,
  `basis: COMPLETE_FOR_REQUESTED_WINDOW`, calendar `2026-12-03.6`
- missing **[]**, duplicates **[]**, unexpected **[]**, unresolved **[]**
- `coverageClaim` remains **`ACCESS_PENDING_UNVERIFIED`** — completeness for this window is
  **not** a platform-wide coverage claim, and the code cannot upgrade it.

### 2.3 Instrument identity and provenance

Chain: NSE bhavcopy row `INFY`/`EQ` (unique) → Dhan scrip master `NSE`+`EQ`+`INFY` →
`securityId 1594` → declared target ISIN `INE009A01021`. **The bhavcopy carries no ISIN
column**, so identity is symbol+series+exchange, not ISIN, on the exchange side. BSE's
`500209` is a **different security id for the same ISIN** — a real dual-listing hazard that
makes `securityId`-only identity unsafe. Provenance: `mappingProvenance:
'DHAN_INSTRUMENT_MASTER'`, `servedFromCache: false`, `revision.state: BASELINE`.

### 2.4 Consistency across repeated retrievals

**Not yet tested.** `revision.state` is `BASELINE` with `priorContentDigest: null`, so no
restatement has been observed. The content digest (`dhanHistoricalContentDigest`) makes this
testable by **re-reading the same window later** and comparing digests: `UNCHANGED` vs
`REVISED` is already implemented and needs only a second observation. This is the single
cheapest remaining C10 item.

### 2.5 Corporate actions and adjustment

This is the **material gap for long-term investing**, and it is a **repository-side** gap, not
a vendor-evidence one:

- The adapter declares `isAdjusted: false` — **declared, not measured**. Dhan's payload
  carries no adjustment flag, so IPD cannot currently tell adjusted from unadjusted.
- **`isAdjusted` is also in the cache key** (`dhanHistoricalCacheKey` includes adjustment),
  yet it is a constant `false` — so the key component is currently inert.
- **Nothing applies corporate actions to D02.** `src/pit/corporate_actions.ts` already has
  `calculateSplitFactor`, `calculateBonusFactor`, `calculateDividendFactor`,
  `computeCumulativeFactor`, `adjustHistoricalPrice` and `adjustHistoricalVolume`, and D04
  already has a validated `CorporateActionPayload` contract with an `adjustmentFactor`. **The
  mathematics exists; the binding to D02 history does not.**
- Per D-4.4 this is deliberate until authorised: unadjusted prices are barred from
  split-sensitive valuation and return attribution, and `margin.ts`'s
  `UNADJUSTED_PRICE_ACROSS_CORPORATE_ACTION` refusal is preserved.

**Consequence for long-term analysis — stated plainly:** an unadjusted series produces a
**false disaster** at a split and a **false gap** at a large dividend. A 2:1 split shows as a
50 % one-day loss and a 1:1 bonus as another, which corrupts every multi-year return, CAGR,
drawdown and volatility figure. **This is the highest-priority remaining item for the stated purpose of the
platform**, and it blocks the "weekly and monthly derived from daily" chain because weekly
and monthly aggregation multiplies the error.

**INFY specifically — and note this is external evidence, not repository evidence.** The
target instrument (`INE009A01021`, NSE `INFY`) is one of the most corporate-action-heavy
large caps in the index. Public split/bonus records show repeated share-count doublings, and
the sources disagree on the precise dates, which is itself a caution:

| Type | Ex-date (as published) | Ratio |
|---|---|---|
| Split | 2018-09-12 / bonus 2018-09-04 | 2:1 / 1:1 |
| Split | 2015-06-25 (some sources: 2015-06-15) | 2:1 / bonus 1:1 |
| Split | 2014-12-08 (some sources: 2014-12-02) | 2:1 / bonus 1:1 |
| Split | 2006-07-18 (some sources: 2006-07-13) | 2:1 / bonus 1:1 |
| Split | 2004-07-07 (some sources: 2004-07-01) | reported as 4:1 or 2:1 — **sources conflict** |
| Split | 2000-02-15 | 2:1 |

Aggregate effect quoted by one aggregator: one share bought before February 2000 equals
**64 shares** today. The date and ratio **disagreement between sources** is exactly why the
D04 factor must come from a governed, validation-checked source rather than a scrape.

**Consequence for INFY — stated plainly:** any multi-year INFY series retrieved from Dhan
today must be **assumed unadjusted** and **must not drive return, CAGR, drawdown or
volatility figures**, because a single unadjusted 2:1 split or 1:1 bonus injects a **false
−50 % one-day move**. Across the full history above, the compounded error is large enough to
invert the sign of a multi-year return. This is not a hypothetical edge case for this
instrument — it is the normal case.

### 2.6 Recommended C10 acceptance criteria

> **C10 (revised).**
> 1. `complete: true` over the qualifying window, with missing/duplicate/unexpected all empty.
> 2. Zero bars on non-session dates; zero bars outside the requested range.
> 3. Identity resolved through the instrument master, not echoed from the caller, and
>    `securityId` never used alone (dual-listing).
> 4. Repeated retrieval of the same window yields `revision.state: UNCHANGED` (or a
>    `REVISED` state with the prior digest retained and the change explained).
> 5. **Adjustment status is positively determined** — either the vendor is confirmed to
>    return adjusted prices, or IPD applies D04 factors and labels each candle's adjustment
>    basis. Until then, unadjusted series are explicitly barred from return attribution.

---

## 3. What already exists and can be reused

**Reuse — do not rebuild:**

| Mechanism | Path | Why it is already right |
|---|---|---|
| Calendar authority | `src/quality/trading_calendar.ts` | Sessions, statuses, `istDate`, strict parse; `.6` is governed |
| AD-12 bands | `src/quality/freshness_evaluator.ts` | Correct for its own question; untouched |
| Four-timestamp provenance | `src/providers/dhan/dhan_historical_provenance.ts` | Already `NOT_DECLARED` for provider time — do not "fix" this |
| Historical cache + digests | `dhan_operational_controls.ts`, service | Revision detection ready for the repeat-read test |
| Corporate-action maths | `src/pit/corporate_actions.ts` | Split/bonus/dividend factors already implemented and tested |
| D04 contract | `src/contracts/d04_corporate_actions.ts` | `exDate`, `adjustmentFactor`, validation |
| Evidence discipline | `evidence/dhan-w17-e4/*` | Attempt 3 manifests, acceptance, corroboration |

**New this round:** `src/quality/daily_bar_freshness.ts`,
`tests/w17_e4_daily_bar_freshness.test.ts` (24), `tests/w17_e4_attempt3_completeness.test.ts` (9),
and three additive fields on `DhanHistoricalNormalizationResult`.

---

## 4. Remaining implementation gaps

| # | Gap | Owner | Blocks |
|---|---|---|---|
| 1 | **D02 adjustment binding** — D04 factors not applied to candles; `isAdjusted` declared not determined | IPD + authorisation | **Long-term returns, weekly/monthly** |
| 2 | No repeat-read revision test against the live vendor | Observation | C10 (4) |
| 3 | Intervals other than `1D` (5m, 1h, 1d) entirely unobserved | Observation | C12, session semantics |
| 4 | Publication tolerance is declared (6 h), never measured | Observation | C9 precision only |
| 5 | `coverageClaim` never upgrades — no path from "complete for window" to a qualified claim | IPD | C10 (1) platform-wide |
| 6 | No `1w`/`1M` aggregation from validated `1d` | IPD | The stated weekly/monthly goal |

Gap 1 is the one that matters for the platform's purpose. Gaps 2–4 are cheap observations.
Gap 6 is straightforward once 1 is closed.

---

## 5. Additional Dhan observations required

**None is authorised. Each consumes the one-shot budget and needs explicit operator approval.**
Rate limiter is **60 requests / 60 000 ms** (`dhan_operational_controls.ts:244`,
`maxRequests: 60, windowMs: 60_000`, wired at `dhan_market_data_service.ts:1105`). Daily
historical data on Dhan's published plans is **included in the data APIs subscription** with
no separate per-request charge — but **this is documented, not measured**, and is not a
qualification claim.

| # | Purpose | Closes | Request |
|---|---|---|---|
| **O1** | **Repeat read of the same window** — restatement/retention | C10 (4) | `POST /v1/charts/historical` · `{"securityId":"1594","exchangeSegment":"NSE_EQ","instrument":"EQUITY","interval":"1D","fromDate":"2026-11-26","toDate":"2026-11-28"}` |
| **O2** | **Latest completed session** — proves the publication window empirically | C9 precision | same shape, `fromDate` = last qualifying session − 5 days, `toDate` = today + 1 |
| **O3** | **Ex-date window across a known split/bonus** — the decisive adjustment test | C10 (5), gap 1 | same shape, INFY window straddling a historical ex-date |
| **O4** | Interval coverage beyond `1D` | C12, gap 3 | `interval:"5m"`, `"1h"`, `"1d"` over the same two dates |

**O3 is the highest value.** Comparing the returned prices across a known ex-date against the
D04 factor answers adjusted-vs-unadjusted definitively — a single request settles the question
that currently disqualifies every multi-year return in the platform.

---

## 6. Code and tests changed

| File | Change |
|---|---|
| `src/quality/daily_bar_freshness.ts` | **New.** Completeness, publication and latest-session assessment. |
| `src/quality/index.ts` | Exports the module. |
| `src/providers/dhan/dhan_historical_adapter.ts` | Additive `dailyCompleteness`, `latestCompletedSession`, `dailyPublication` for `1D` + calendar. `dailyFreshness` untouched. |
| `tests/w17_e4_daily_bar_freshness.test.ts` | **New**, 24 tests, anchored to real `.6` calendar. |
| `tests/w17_e4_attempt3_completeness.test.ts` | **New**, 9 tests, driven by the verbatim Attempt 3 payload. |

**Deliberately not changed:** `freshness_evaluator.ts` (its arithmetic is right for its own
question), `coverageClaim`, `isAdjusted`, any calendar snapshot, any evidence record.

---

## 7. Expected test results

| Suite | Expected |
|---|---|
| `w17_e4_daily_bar_freshness` | **24 / 24 pass** |
| `w17_e4_attempt3_completeness` | **9 / 9 pass** |
| Full suite | **2 675 tests, 2 632 pass, 23 fail** |
| Baseline before this change | 2 642 / 2 599 / 23 |

The **23 failures are pre-existing and unchanged** — the W-14 Scope B fixture baseline
(`W-14 batch payload — Scope B 96`, `W-14 batch response reconciliation`), documented in
`docs/integration/CI-BASELINE-W14-PAYLOAD-ARTIFACTS-ABSENT-2026-12-03.md`. Delta is **+33
tests, +33 passes, ±0 failures** — verified by stashing the change and re-running.

---

## 8. Next executable step

Repository-side, needs no vendor quota and no authorisation:

```bash
cd iips-production-market-data
npm ci && npm run build
node --test dist/tests/w17_e4_daily_bar_freshness.test.js dist/tests/w17_e4_attempt3_completeness.test.js
```

Then, **pending operator authorisation**, the single highest-value observation is **O3** — the
ex-date window that determines whether Dhan's prices are adjusted. Until that is answered, the
honest position for long-term use is: **daily data is correct for the two corroborated dates,
and unadjusted across corporate actions, so it is not yet safe for multi-year return
analysis.**

**Disposition unchanged: `NOT_VENDOR_QUALIFIED`.**
