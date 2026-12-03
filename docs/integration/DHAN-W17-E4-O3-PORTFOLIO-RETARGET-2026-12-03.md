# W-17 E4 O3 — Portfolio Corporate-Action Re-target: Ranked Shortlist

**Date:** 2026-12-03 (session date 2026-12-01)
**Revision:** `.4` — supersedes `.3`. Empirical attempt made: **STOPPED BEFORE ANY VENDOR REQUEST**, 0 requests, 0 quota. See §9.
**Status:** Assessment preparation only. **No Dhan/vendor request was issued. No API quota consumed. No implementation changed. No PR created or merged.**

**Calendar gate: CLOSED.** The 29-row historical NSE backfill for 2025-11-14..2025-12-12 is committed as snapshot **`2026-12-03.7`** (spec `calendars/extensions/2026-12-03.o3-window.nse.json`). The Thyrocare window now validates `complete: true` / `COMPLETE_FOR_REQUESTED_WINDOW` with 21 expected sessions and zero unresolved dates. **Reachability remains `UNMEASURED`** — the calendar makes the request assessable, not reachable.
**Disposition remains `NOT_VENDOR_QUALIFIED`. Reachability remains `UNMEASURED`.**

---

## Revision log (nothing below is silently rewritten)

| Item | In `.1` | In `.2` | Why |
|---|---|---|---|
| Preferred candidate | SHARDAMOTR (1:1 bonus) | **THYROCARE (2:1 bonus)** | Holdings export now confirms THYROCARE ISIN exactly; SHARDAMOTR ISIN does not reconcile |
| SHARDAMOTR status | Rank 1 | **Withdrawn — identity unresolved** | Export ISIN `INE937A01015` belongs to **SPML Infra**, not Sharda Motor |
| Holdings provenance | In-repo 68-row reconstruction only | **Authoritative export supplied + cross-checked** | `dhan_holdings_withisin(2).csv` now available to the operator |
| Calendar additions | Estimated "~20 rows" | **Exact 29-row spec, validated to `COMPLETE_FOR_REQUESTED_WINDOW`** | Measured, not estimated |
| Calendar gating rule | "additions per session" | **Additions required per CALENDAR DAY** | `assessDailySeries` marks weekends unresolved otherwise |

---

## 0. Holdings-export cross-check (new in `.2`)

The authoritative export `dhan_holdings_withisin(2).csv` was located **outside** the Arena workspace and its contents were supplied by the operator. It is **not readable from this sandbox**, so the figures below are **operator-reported, not sandbox-verified** — recorded as given and cross-checked against the repository's Dhan scrip master.

| Holding | Export ISIN | Export qty | Dhan master ISIN | Master issuer | Verdict |
|---|---|---|---|---|---|
| **THYROCARE** | `INE594H01019` | **13** | `INE594H01019` | Thyrocare Technologies Ltd | ✅ **EXACT MATCH** |
| **SHARDAMOTR** | `INE937A01015` | **10** | `INE597I01028` | Sharda Motor Industries Ltd | ❌ **MISMATCH — see §5** |

The Thyrocare match is confirmed by four independent sources *and* the Dhan master (NSE scrip 17032 / BSE 539871). It is the only candidate in this assessment with **no identity residual**.

**The quantity 13 is itself an evidential asset.** A 2:1 bonus is a **threefold** increase in share count, so a correctly processed portfolio must show **13 → 39 shares**. That is a portfolio-level reconciliation check that does not depend on the price feed at all — and it is a check a mis-applied factor cannot pass.

---

## 1. Primary candidate — THYROCARE TECHNOLOGIES (THYROCARE), bonus 2:1, ex-date 2025-11-28

### 1.1 Event identity (all primary sources)

| Field | Value | Source |
|---|---|---|
| Company | Thyrocare Technologies Ltd | — |
| Portfolio identity | **ISIN `INE594H01019`**, qty **13**, NSE symbol `THYROCARE`, BSE 539871 | export + master |
| Action type | **Bonus equity issue, 2:1** — 2 fully-paid bonus equity shares of FV ₹10 for every 1 held, ranking pari-passu | company filing 2025-11-16 |
| Capital source | Capital redemption reserve / securities premium / free reserves / retained earnings | company filing 2025-10-14 |
| Announcement (board recommendation) | **2025-10-14** | company filing, with Q2 FY26 results |
| Shareholder approval | **2025-11-16** | company filing 2025-11-16 |
| **Record date** | **2025-11-28** (Friday) | company filing 2025-11-16; BSE notice 20251118-44 |
| **Ex-date** | **2025-11-28** (ex-bonus and record date coincide) | BSE notice 20251118-44, DR-766/2025-2026 |
| Cum-date (last day to qualify) | **2025-11-27** | implied by the above |
| Deemed allotment | **2025-12-01** | company filing 2025-11-16 |
| Bonus shares tradable from | **2025-12-02** | company filing 2025-11-16 |
| Shares allotted | **106,107,794** | company filing 2025-12-01 |
| Paid-up capital | ₹53,05,38,970 (5,30,53,897 sh) → ₹1,59,16,16,910 (15,91,61,691 sh) | company filing 2025-12-01 |
| Company bonus history | **first-ever bonus** | Trendlyne, cited by Economic Times |

The 2025-12-01 filing is the strongest single artifact in this assessment: 5,30,53,897 → 15,91,61,691 is **exactly 3×**, which is arithmetic proof of the 2:1 ratio independent of any price feed.

### 1.2 D04 factor — verified by execution

```
calculateBonusFactor(2, 1) = 0.3333333333333333
```

Convention preserved: **`adjusted = raw × factor`** (multiplier). This is the **reciprocal** of NSE's published convention (which divides by 3). Confirmed by running the built module, not by reading it:

```
3 existing shares × calculateBonusFactor(2,1) = 1 share-equivalent   ✓
```

So **0.3333… is the correct factor, and a pipeline that multiplies by 3 instead of ⅓ is the specific failure this test detects.**

### 1.3 Pre- and post-event observations

Published closes and ex-date prints, reconciled against the factor:

| Reading | Value | Source |
|---|---|---|
| Close 2025-11-27 (cum-date), NSE | **₹1,475.10** | Business Today (NSE previous close) |
| Close 2025-11-27, alt quote | ₹1,473.90 | Livemint |
| Close 2025-11-27, alt quote | ₹1,472.00 | HDFC Sky / Business Today |
| **Expected adjusted price** | **₹1,475.10 × ⅓ = ₹491.70** | computed |
| Ex-date price reported | **₹491.70** (exact match) | HDFC Sky |
| Ex-date price reported | ₹492 | Economic Times |
| Ex-date open reported | ₹501 | Livemint |
| Ex-date open reported | ₹510 | Business Today |

**Reconciliation:** one report gives the ex-date print as **₹491.70, exactly `1,475.10 / 3`**. That is a **0.00% deviation** from the D04 prediction — the best possible confirmation that the factor is right. The spread of other figures (₹492 / ₹501 / ₹510) is consistent with different observation points (pre-open vs open vs intraday) and does **not** indicate a different factor.

**The test signal, computed:**
```
UNadjusted one-session return: ₹1,473.90 → ₹491.70  = −66.64%
D04 adjusted  one-session return: ₹491.30 → ₹510.00  =  +3.81%   (reported as +3.9%)
gap between the two readings                          ≈ 70 percentage points
```

A pipeline that mishandles this action fails by **~70 percentage points in a single session**. It is the largest, cleanest detector signal available in this portfolio.

**Caveat, stated plainly:** these are *published secondary figures used to compute an expectation*. They are **not** vendor observations. The actual test compares **Dhan's** raw and adjusted responses against each other; the numbers above are the predicted shape, prepared **in advance** of the request, per standing instruction.

---

## 2. Calendar assessment — exact additions required

### 2.1 Current state

The governed calendar `calendars/ipd-equity-2026.v2026-12-03.6.json` holds **48 NSE rows over a 345-day span (2026-01-15 .. 2026-12-25)**. It has **no 2025 rows whatsoever**. Therefore:

```
against .6:  assessDailySeries(2025-11-14 .. 2025-12-12)  ->  complete: false
                                                              NOT_ASSESSABLE_CALENDAR_COVERAGE
against .7:  assessDailySeries(2025-11-14 .. 2025-12-12)  ->  complete: true
                                                              COMPLETE_FOR_REQUESTED_WINDOW
                                                              expectedSessionCount: 21
                                                              unresolvedDates: 0
```

The gap was a genuine coverage gap, not a freshness finding. **It is now closed and committed** as snapshot `.7` (§2.4).

### 2.2 The gating rule — corrected from `.1`

`.1` reported that back-dated `additions[]` are accepted. That is true, but **incomplete in a way that matters**:

- A probe adding **only the 21 OPEN sessions** still returned `complete: false` / `NOT_ASSESSABLE_CALENDAR_COVERAGE`.
- The reason is `calendarCoversWindow = (unresolvedDates.length === 0)`, where `unresolvedDates` is built **per calendar day in the window, not per session**. Weekend days therefore need **`CLOSED` rows** (`dayKind: ORDINARY_WEEKEND`) or they count as unresolved.
- A second failure mode: every `OPEN` row **must** carry an explicit `evidenceGrade` — the generator rejects ungraded sessions (`an OPEN row requires an explicit evidenceGrade`).

### 2.3 Exact spec required — measured, not estimated

**29 additions to the NSE calendar**, covering every calendar day in the window:

- **21 OPEN rows** — `dayKind: ORDINARY_TRADING_DAY`, two sessions each (09:15–15:35 and 15:50–16:00 IST)
- **8 CLOSED rows** — `dayKind: ORDINARY_WEEKEND`
- **No `EXCHANGE_HOLIDAY` rows needed** — no NSE holiday falls in 2025-11-14 .. 2025-12-12

Open session dates (21):

```
2025-11-14, 2025-11-17, 2025-11-18, 2025-11-19, 2025-11-20, 2025-11-21,
2025-11-24, 2025-11-25, 2025-11-26, 2025-11-27, 2025-11-28,
2025-12-01, 2025-12-02, 2025-12-03, 2025-12-04, 2025-12-05,
2025-12-08, 2025-12-09, 2025-12-10, 2025-12-11, 2025-12-12
```

Weekend dates (8): 2025-11-15, 11-16, 11-22, 11-23, 11-29, 11-30, 12-06, 12-07.

**Validated by execution** — a throwaway spec (written to `/tmp` only; **no governed file modified**) with these 29 rows produced:

```
[calendar] wrote output
[calendar]   rows      111 (NSE 77 / BSE 34), was 82
[calendar]   additions 29
assessDailySeries(2025-11-14 .. 2025-12-12) -> complete: TRUE
                                               COMPLETE_FOR_REQUESTED_WINDOW
                                               expected sessions: 21
```

So the calendar gap is **closed and proven closable** with a bounded, enumerated change. Each OPEN row still needs a real dated primary artifact (NSE circular or holiday list) to carry a grade above the probe placeholder — the generator refuses ungraded rows, and a probe-grade row must not be committed as evidence.

### 2.4 The committed fix — snapshot `2026-12-03.7` (CLOSED)

Built by `scripts/ipd-calendar-extend-nse.mjs` from base `.6` (sha256 `680fd535ea65…e12e7`) with spec `calendars/extensions/2026-12-03.o3-window.nse.json`.

| Property | Value |
|---|---|
| Snapshot | **`calendars/ipd-equity-2026.v2026-12-03.7.json`** |
| sha256 | `f8e214e48a39d5ddb366b16bacab3bb0f81ab57e67ea287b19ce846e443abb56` |
| Rows | 111 (NSE 77 / BSE 34), was 82 |
| Additions | **29** — 21 OPEN `DATED_REPORT_ARTIFACT`, 8 CLOSED `WEEKEND_RULE` |
| Prior rows | all 82/82 preserved **verbatim** (0 modified, 0 missing) |
| BSE rows | byte-identical to `.6` |
| NSE `continuousCoverage` | **unchanged** — `2026-11-01 .. 2026-12-04` (no bound extended) |
| Snapshots `.1`–`.6` | untouched |

**Evidence grade upgraded from the `.2` plan.** All 29 dates are in the past at authoring time, so `NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION` would be wrong. The weekday rows instead carry **`DATED_REPORT_ARTIFACT`** grounded in **NSE/CMTR/65587, Circular 170/2024 (dated 2024-12-13)** — the closed-form Capital Market trading-holiday inventory for 2025, which enumerates all 14 weekday closures and all 4 weekend-dated holidays. No closure falls in the window (last before it: 05-Nov-2025; next after: 25-Dec-2025). Under a complete dated closure inventory, a weekday absent from it is a session date. This is stronger than the forward-session rung and stronger than `NOT_A_DECLARED_HOLIDAY_NO_DATED_ARTIFACT_OBSERVED`.

**Recorded residual risk (verbatim from the spec):**
1. **Gap integrity** — only 2025-11-14..2025-12-12 is resolved. 2025-11-13 and 2025-12-13 are not, and `continuousCoverage` still begins 2026-11-01. A window reaching outside this span stays unassessable.
2. **Grade basis** — `DATED_REPORT_ARTIFACT` here proves *absence of a declared closure* from a dated inventory, not that any security traded. Strengthening each weekday with its `sec_bhavdata_full` file remains outstanding.
3. **Retrieval provenance** — the circular texts were obtained by web search of the NSE archives in the authoring environment; the PDFs were **not** re-fetched byte-for-byte in the sandbox, so **no sha256 is claimed** for either artifact.
4. Committing this snapshot **does not evidence Dhan availability or adjustment**, and does not change `NOT_VENDOR_QUALIFIED`.

**Regression result:** 10 targeted suites, **124/124 tests pass, 0 fail** (`w06_calendar_regrade`, `w17_e4_daily_bar_freshness`, `w17_e4_attempt3_completeness`, `w17_e4_o3_adjustment`, `w22_real_calendar`, `w22_bse_bounded_calendar`, `w22_nse_1126/1127/1204_coverage`, `w22_session_freshness`).

---

## 3. Request window and the evidence that would establish each claim

### 3.1 Window

| Parameter | Value |
|---|---|
| `fromDate` | **2025-11-14** |
| `toDate` | **2025-12-12** |
| Span | **29 calendar days** |
| Expected sessions | **21** |
| Instrument | `THYROCARE`, ISIN `INE594H01019`, NSE |
| Interval | `1d` |

Measured with `assessObservationReachability`:

```
verdict        : REACHABLE
requestedSpan  : 29 days
lookbackFrom   : 2021-12-03   (asOfDate 2026-12-03, 5-year lookback)
```

**Important, and consistent with standing instruction:** this `REACHABLE` verdict is computed from **the documented 5-year policy**, not from a measurement. The function's own explanation says so — it "rests on DOCUMENTED vendor policy, not on a measurement by IIPS." **Reachability therefore remains `UNMEASURED` until a real request returns both sides of the ex-date.** Do not upgrade it on the strength of this verdict.

Window is comfortably inside both bounds: 29 days ≪ 1825-day span bound; 2025-11-14 ≫ 2021-12-03 retention floor (~12 months of margin).

### 3.2 Evidence required, per claim

| Claim to establish | Evidence needed | What would falsify it |
|---|---|---|
| **Reachability** | One authorised request for 2025-11-14..2025-12-12 returning **all 21 expected sessions**, with pre-ex bars **and** post-ex bars present | Any missing session inside the window; an empty or truncated series; a range-clipping response |
| **Adjustment status** | Compare the returned series around the ex-date: does the ex-date bar still show the ~−66% cliff (unadjusted), or is it continuous with the prior close (adjusted)? | A gap at 2025-11-28 with no factor explanation |
| **Correct factor application** | Apply D04 factor ⅓ to the raw series; the ex-date transition must flatten to normal daily volatility. Cross-check: adjusted close 2025-11-27 ≈ ₹491.70 | Applying ×3 instead of ×⅓; factor applied on the wrong side of the ex-date |
| **Portfolio-level consistency** | Holding quantity 13 → **39** after the action | Any other post-action quantity |

**The decisive comparison:** request the window **with** the provider's own adjustment enabled and **without** it. If both return identical bars, the provider is not adjusting and D04 must. If they differ by exactly ⅓ at the ex-date, the provider adjusts and D04 must **not** double-apply — that double-application is the specific defect this assessment is looking for.

---

## 4. Required repository changes before execution

1. **Calendar** — add the 29 rows in §2.3 with real dated artifacts and governing grades. *Mechanically validated; needs primary sourcing, not new tooling.*
2. **Governed D04 event record** for THYROCARE, mirroring `evidence/dhan-w17-e4/corporate-actions/infy-bonus-2018-09-04.json`, with `adjustmentFactor: 0.3333…`. *Only the INFY bonus record exists today.*
3. **No change** to `src/pit/corporate_actions.ts` or `src/quality/corporate_action_adjustment.ts` — both verified instrument-agnostic and correct.

---

## 5. Sharda Motor ISIN discrepancy — investigation result

**Conclusion: this is an UNRESOLVED IDENTITY ISSUE, not a legitimate ISIN transition. Sharda Motor is withdrawn from the shortlist.**

### 5.1 The finding

`INE937A01015` (export) and `INE597I01028` (everything else) are **not interchangeable**. In an Indian ISIN, characters 4–7 after the `IN` prefix identify the **issuer**, not the specific security:

```
INE597I01028  ->  issuer 597I  |  serial 01028
INE937A01015  ->  issuer 937A  |  serial 01015
```

**Different issuer.** A legitimate ISIN change from a corporate action preserves the issuer prefix — exactly as observed for Websol Energy (`INE855C…` before and after its split, §6).

Looks-like-a-transition is not the same as is-a-transition. A serial change under issuer `937A` cannot be a corporate-action transition of issuer `597I`.

### 5.2 What issuer `937A` actually is

Searched the Dhan scrip master for `INE937A*` — **exactly one security**:

```
BSE  seg=E  id=500402  ISIN=INE937A01023  symbol=SPML INFRA LIMITED   name=SPML Infra
NSE  seg=E  id=3321    ISIN=INE937A01023  symbol=SPML INFRA LIMITED   name=SPML Infra
```

So issuer `937A` is **SPML Infra Limited**, a different listed company. Note the master's `937A` serial is `01023`; the export's serial is `01015` — consistent with `01015` being a **pre-split ISIN of SPML Infra** (a serial change under the *same* issuer), but this is **not confirmed** and is not needed to reach the conclusion.

Meanwhile **Dhan's master lists Sharda Motor under `INE597I01028`** on both exchanges (BSE 535602, NSE 10530).

### 5.3 Why this is not a stale-master problem

A stale-master explanation requires the *export* to be older than the master. But Sharda Motor's **1:1 bonus in July 2025 did not change its ISIN** — the company's own 2025-06-28 and 2025-07-01 filings, in the paragraph fixing the record date, quote **`ISIN No.: INE597I01028`** *for the bonus issue itself*. There is no face-value change and therefore no ISIN transition to be stale about.

So all three hypotheses resolve as follows:

| Hypothesis | Verdict |
|---|---|
| Legitimate ISIN transition from the bonus | **Rejected** — bonus preserved face value ₹2; issuer prefix differs |
| Stale holdings-master data | **Rejected** — the export's value points at a *different company*, not an older version of this one |
| **Unresolved identity issue** | **ACCEPTED** — export carries an ISIN belonging to another issuer |

### 5.4 Consequence

Either the export's ISIN column is corrupted/misaligned on that row, or the holding labelled `SHARDAMOTR` is not Sharda Motor. **Both possibilities are disqualifying** for an O3 assessment, whose entire premise is a verified portfolio identity. `INE594H01019` for Thyrocare has no such residual, which is the operative reason the ranking changed.

**Do not use Sharda Motor as a candidate** until the export row is re-sourced from the NSDL/CDSL ISIN master or the operator re-exports. Note its quantity is 10, so if it does resolve to Sharda Motor, the 1:1 bonus predicts 10 → **20**.

---

## 6. Other candidates — status unchanged from `.1`

| Candidate | Status |
|---|---|
| WAAREE RENEWABLE (WAAREERTL) | Rank 3 fallback. Split 1:5, ex 2024-03-15, factor **0.2**, ISIN `INE299N01021`. ~33 months old — furthest from the retention boundary, therefore worst reachability risk. |
| SIYARAM SILK MILLS (SIYSIL) | **REJECT** — Aug-2026 "bonus" is NCRPS preference shares under an NCLT scheme; equity price does not adjust; not D04-representable. |
| WEBSOL ENERGY (WEBELSOLAR) | **REJECT pending ISIN lineage** — company filing says `INE855C01015`, master says `INE855C01023`. Here the issuer prefix **does** match and the serial differs, consistent with a face-value-change transition — but unconfirmed, and strictly dominated by Thyrocare. |
| TITAGARH / SUZLON / GENUS POWER / ASHOKA BUILDCON / JAMNA AUTO | **REJECT** — no split or bonus in the 2022–2026 window. |
| TECH MAHINDRA | **Excluded by standing instruction** — not a holding. |

---

## 7. Confirmed vs assumed vs unresolved

**Confirmed (primary filings, exchange notices, or executed code):**
- THYROCARE 2:1 bonus; record & ex both 2025-11-28; allotment 2025-12-01; 106,107,794 shares; paid-up capital exactly tripled.
- Export ISIN `INE594H01019` **matches** the Dhan master and four independent sources.
- `calculateBonusFactor(2,1) = 0.3333…`; convention is `adjusted = raw × factor`.
- Expected adjusted ex-date price ₹1,475.10 × ⅓ = **₹491.70**, matching a reported ex-date print exactly.
- Governed calendar has **no 2025 rows**; the window is currently `NOT_ASSESSABLE_CALENDAR_COVERAGE`.
- **29 additions** (21 OPEN + 8 CLOSED) make the window `COMPLETE_FOR_REQUESTED_WINDOW` — validated by execution.
- `assessObservationReachability` returns `REACHABLE` on documented policy only.
- `INE937A` = **SPML Infra** in the Dhan master; Sharda Motor is `INE597I01028`.
- Sharda Motor's own July-2025 bonus filings quote `INE597I01028`, so no transition exists to explain the export value.

**Assumed (stated, not proven):**
- That the operator's transcription of the export is accurate — the file is outside this sandbox and could not be read directly.
- That `INE937A01015` is a pre-split ISIN of SPML Infra. Not verified; not needed for the conclusion.

**Unresolved:**
- **Root cause of the Sharda ISIN discrepancy** — misaligned column vs mislabelled holding. Needs re-sourcing from NSDL/CDSL.
- Whether Dhan's bars for 2025 are corporate-action adjusted — the thing O3 exists to measure.
- Whether Dhan serves the **pre-action** ISIN for historical requests.
- Coverage remains partial: of 68 reconstruction rows, ~58 are still uncleared for 2022–2026 splits/bonuses. The shortlist is **not exhaustive**.

---

## 8. Next step to execute the Thyrocare O3 assessment

The calendar gate is **closed** (snapshot `.7`). The blocking precondition is satisfied.

**Next step:**

> Issue the authorised Dhan historical-data request for `THYROCARE` / `INE594H01019` over **2025-11-14 .. 2025-12-12**, daily interval, under the standing P2 / attempt-3 authorisation gates — once, adjustment-enabled and adjustment-disabled, **after** the expected results in §1.3 and §3.2 are re-confirmed as frozen.

**Preconditions that remain open, and must be stated when reporting:**
1. Reachability is **`UNMEASURED`**. Nothing in this document, or in snapshot `.7`, constitutes evidence that Dhan will serve 2025-11-14. The `REACHABLE` verdict from `assessObservationReachability` rests on documented policy only.
2. Disposition stays **`NOT_VENDOR_QUALIFIED`**.
3. Provider charges and rate limits must be addressed explicitly before the call.

**Success criteria for the request** (frozen in advance, per §1.3/§3.2): 21 sessions returned; pre-ex and post-ex bars both present; unadjusted series shows the ~−66% cliff at 2025-11-28; after applying D04 factor ⅓ the transition flattens to normal volatility; and the adjustment-on vs adjustment-off comparison reveals whether Dhan adjusts — establishing whether D04 must apply the factor or must **not** double-apply it.

**This revision did not perform that request.** No vendor contact, no quota consumed, no implementation modified, no PR created or merged.

---

## 9. Empirical attempt — execution outcome (revision `.4`)

**Outcome: NOT EXECUTED. 0 requests issued. 0 quota consumed. INR 0 charged.**

The plan was frozen first, as instructed, then the two hard gates were checked in order. Two independent blockers stopped execution before any vendor contact, and one of them invalidates the planned comparison itself.

### 9.1 Frozen expectations (recorded before any request)

`evidence/dhan-w17-e4/corporate-actions/thyrocare-bonus-2025-11-28-frozen-expectations.json`
sha256 `c03acf3c8b6d629713cb1b27e14e923b23f2d7888e2f2f165135be77c62e3221`

Verified against governed evidence, not restated from memory:

| Quantity | Frozen value | Verified how |
|---|---|---|
| Expected trading sessions | **21** | counted from calendar `.7` (commit `ad79536`) |
| Expected bars | **21** | 1 per session at 1D |
| Unresolved calendar dates | **0** | `assessDailySeries` against `.7` |
| D04 factor | **0.3333333333333333** | `calculateBonusFactor(2,1)` executed |
| Factor is exactly 1/3 | **true** | strict equality, not tolerance |
| Convention | `adjusted = raw × factor` | multiplier, opposite encoding to NSE's divide-by-3 |
| Portfolio check | 13 → **39** shares | 2:1 bonus is a threefold increase |
| Window | 2025-11-14 .. 2025-12-12, vendor-exclusive end **2025-12-13** | wire `toDate` = requested `toDate` + 1 day for 1D |

### 9.2 Blocker B1 — the adjustment toggle does not exist (FATAL to the planned comparison)

This was the specific risk the instruction warned about, and it is real.

The exact wire body the adapter would emit for this target, produced by **executing** `buildDhanHistoricalRequestBody` against the built modules:

```json
{"securityId":"17032","exchangeSegment":"NSE_EQ","instrument":"EQUITY",
 "interval":"1D","fromDate":"2025-11-14","toDate":"2025-12-13"}
```

Six fields. **Zero** match `/adjust/i`. Corroborated at four levels:
- `DhanHistoricalRequest` has no adjustment member (`companyId`, `interval`, `fromDate`, `toDate`, `exchangeSegment`, `isin`);
- the adapter hardcodes `isAdjusted: false` at lines 159 and 205, with the comment *"Adjustment status is unverified pre-access; declared unadjusted rather than assumed"*;
- `dhan_api_client.ts` sends only `Content-Type`, `access-token`, `client-id` — no adjustment query parameter or header;
- the public DhanHQ v2 `HistoricalDataRequest` shape carries no adjustment field either; the platform documents its history as already adjusted rather than exposing a switch.

**Consequence:** two calls with identical bodies cannot produce different data. Running "adjustment-on" and "adjustment-off" would have spent two authorised observations to learn nothing. **The second observation is cancelled.**

### 9.3 Blockers B2 and B3 — environment cannot reach the vendor

| Gate | Measurement | Result |
|---|---|---|
| Egress | `curl https://api.dhan.co/v2/charts/historical` | **HTTP 000**, `SSL_ERROR_SYSCALL` — sandbox egress is allowlisted and excludes `api.dhan.co` |
| Credentials | `DHAN_CLIENT_ID`, `DHAN_ACCESS_TOKEN` | both **unset**; `~/.iips` store absent; repo credential CLI is Windows DPAPI-oriented |

These are independent of B1 and independent of each other. Either one alone would have blocked the call.

### 9.4 Limits and charges — established, and never the blocker

| Item | Value |
|---|---|
| Data API rate limit | **5 requests/sec** |
| Data API daily cap | **100,000 requests/day** |
| Per-minute / per-hour caps | removed (vendor's May-2025 Data API upgrade) |
| Historical depth | 5 years |
| Price | **₹499 + taxes per month**, waived at 25+ trades in 30 days |

Two planned requests against a 100,000/day cap is **0.002%** of the daily allowance. The binding commercial cost is the **monthly subscription**, not the per-call charge. Limits were never the constraint.

### 9.5 Observation accounting

| Class | Status |
|---|---|
| adjustment-on read | **NOT ISSUED** (B1, B2, B3) |
| adjustment-off read | **NOT ISSUED** (B1) |
| missing | **all 21 bars** — because nothing was requested. This is **absence of execution**, *not* a vendor `MISSING_SESSION` finding, and must not be reported as evidence about Dhan. |
| duplicate / unexpected / stale / failed | **none** — no call was attempted, so there is no failure status to record |
| unavailable | dataset **UNAVAILABLE** for the reason *"no execution environment"*, which is categorically different from *"vendor reports unavailable"* |

### 9.6 Disposition

**`NOT_VENDOR_QUALIFIED` — unchanged.** No empirical evidence was collected, so qualification cannot advance. **And per the standing rule, even two successful reads would not have qualified the vendor.** Dhan reachability remains **`UNMEASURED`**; adjustment behaviour remains **`UNMEASURED`**.

A new untested risk was surfaced and recorded: the adapter sends `interval` (which the vendor declares only on its *intraday* endpoint) and omits `expiryCode` (which the vendor declares on its *daily* endpoint). That schema divergence predates this work, remains unverified, and would show up as a `DH-905 Input_Exception` rather than a data-availability finding.

### 9.7 The plan that would actually work, once an environment exists

1. Run from a host with egress to `api.dhan.co` and a live 24-hour token.
2. Issue **one** historical read, not two — the toggle does not exist. Compare the single series against the frozen expectation shape: a **~−66.6% step at 2025-11-28 means raw**; a **continuous transition means already-adjusted**.
3. Request an **INFY control** over the same window simultaneously, so a schema rejection can be attributed to the instrument or the boundary instead of guessed.
4. Treat a `DH-905` as the **wire-schema divergence**, not as unavailability.

The frozen expectations file is deliberately left unmodified so this remains a pre-registered test.

**No implementation was changed. No vendor request was issued. No quota was consumed. No PR was created or merged.**
