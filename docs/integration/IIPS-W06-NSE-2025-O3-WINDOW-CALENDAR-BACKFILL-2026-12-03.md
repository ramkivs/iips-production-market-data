# Calendar Evidence — NSE Historical Backfill for the W-17 E4 O3 Thyrocare Window

**Snapshot produced:** `calendars/ipd-equity-2026.v2026-12-03.7.json`
**Base snapshot:** `calendars/ipd-equity-2026.v2026-12-03.6.json` (sha256 `680fd535ea6505803be451701046eaca6f7201a00ae13d14f6cd53d9892e12e7`)
**Generator:** `scripts/ipd-calendar-extend-nse.mjs`
**Input spec:** `calendars/extensions/2026-12-03.o3-window.nse.json`
**Date authored:** 2026-12-03

---

## 1. Purpose

The W-17 E4 O3 re-target selected **Thyrocare Technologies (ISIN `INE594H01019`) 2:1 bonus, ex-date 2025-11-28** as the primary corporate-action reachability candidate. Its assessment window is **2025-11-14 .. 2025-12-12**.

Snapshot `.6` carried **no 2025 rows at all** — its 48 NSE rows spanned 2026-01-15 .. 2026-12-25. Against `.6`, that window returned `complete: false` / `NOT_ASSESSABLE_CALENDAR_COVERAGE`, so any vendor request issued over it would have produced data the pipeline could not assess.

This snapshot resolves the window. **It resolves nothing else.**

## 2. What was added

**29 rows, one per calendar day** from 2025-11-14 through 2025-12-12:

| Class | Count | `status` | `dayKind` | `evidenceGrade` |
|---|---|---|---|---|
| NSE weekday sessions | **21** | `OPEN` | `ORDINARY_TRADING_DAY` | `DATED_REPORT_ARTIFACT` |
| Weekend closures | **8** | `CLOSED` | `ORDINARY_WEEKEND` | `WEEKEND_RULE` |

Open session dates:

```
2025-11-14  2025-11-17  2025-11-18  2025-11-19  2025-11-20  2025-11-21
2025-11-24  2025-11-25  2025-11-26  2025-11-27  2025-11-28
2025-12-01  2025-12-02  2025-12-03  2025-12-04  2025-12-05
2025-12-08  2025-12-09  2025-12-10  2025-12-11  2025-12-12
```

Weekend closures: 2025-11-15, 11-16, 11-22, 11-23, 11-29, 11-30, 12-06, 12-07.

**Why rows are added per calendar day, not per session:** `assessDailySeries` computes `calendarCoversWindow` from `unresolvedDates`, which is populated **for every calendar date in the requested window**. Supplying only the 21 trading sessions leaves the 8 weekend dates unresolved and the window unassessable. This was measured, not assumed (§5).

## 3. Evidence provenance

### 3.1 `NSE-CMTR-65587` — the primary artifact

- **Circular:** NSE/CMTR/65587, Circular Ref. **170/2024**
- **Date:** **2024-12-13**
- **Subject:** *Trading holidays for the calendar year 2025*
- **Department:** Capital Market Segment
- **URL:** `https://nsearchives.nseindia.com/content/circulars/CMTR65587.pdf`

The circular is a **closed-form inventory** of every 2025 Capital Market closure:

*Weekday closures (14):* 26-Feb (Mahashivratri), 14-Mar (Holi), 31-Mar (Id-Ul-Fitr), 10-Apr (Mahavir Jayanti), 14-Apr (Ambedkar Jayanti), 18-Apr (Good Friday), 01-May (Maharashtra Day), 15-Aug (Independence Day), 27-Aug (Ganesh Chaturthi), 02-Oct (Gandhi Jayanti/Dussehra), 21-Oct (Diwali Laxmi Pujan), 22-Oct (Diwali-Balipratipada), **05-Nov (Prakash Gurpurb)**, **25-Dec (Christmas)**.

*Weekend-dated holidays (4):* 26-Jan, 06-Apr, 07-Jun, 06-Jul.

**No closure falls inside 2025-11-14 .. 2025-12-12.** The nearest closures bracket the window: 05-Nov-2025 before it and 25-Dec-2025 after it. Because the inventory is complete and dated, a weekday absent from it is a **session date** — this is the basis for the `DATED_REPORT_ARTIFACT` grade.

### 3.2 `NSE-CMTR-71767` — corroborating December review

- **Circular:** NSE/CMTR/71767, Circular Ref. **171/2025**
- **Date:** **2025-12-11**
- **Subject:** *Special mock trading on Saturday, December 13, 2025*
- **URL:** `https://nsearchives.nseindia.com/content/circulars/CMTR71767.pdf`

Establishes two things: (i) no live Saturday session was notified inside the window; (ii) the only special Saturday activity in December 2025 is **13-Dec-2025 — one day after the window ends**. A mock session is not a live session in any case.

### 3.3 Why not `NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION`

That grade encodes **a session that has not yet occurred**. Every date in this backfill is in the past. Using it would have misdescribed the evidence. The grade used is the highest rung on the generator's ladder, `DATED_REPORT_ARTIFACT`, and it is applied to a dated artifact that proves **absence of a declared closure**, not to a post-session trade report.

## 4. What this snapshot does NOT establish

1. **It does not prove any security traded.** `DATED_REPORT_ARTIFACT` here rests on a holiday inventory, not on a `sec_bhavdata_full_*` bhavcopy. It establishes the date was a scheduled session. Strengthening each weekday row with its bhavcopy is the natural next confirmation and remains **outstanding**.
2. **It does not close the surrounding gap.** 2025-11-13 and 2025-12-13 remain unresolved, and `continuousCoverage` still begins 2026-11-01. Any window reaching outside 2025-11-14..2025-12-12 stays `NOT_ASSESSABLE_CALENDAR_COVERAGE`.
3. **No artifact sha256 is claimed.** The two circular texts were obtained by web search of the NSE archives in the authoring environment. The PDFs were not re-fetched byte-for-byte inside this sandbox, so no hash or byte count is asserted. Where the re-grade spec of `2026-12-03.6` could cite a sha256, it had fetched the bhavcopy directly; this backfill cannot, and says so.
4. **It does not evidence vendor behaviour.** It says nothing about whether Dhan holds or serves 2025 data, or whether its candles are corporate-action adjusted.

## 5. Validation results

Against **`.7`**, for `THYROCARE` over 2025-11-14 .. 2025-12-12:

```
calendarVersion      : 2026-12-03.7
calendarCoversWindow : true
complete             : true
basis                : COMPLETE_FOR_REQUESTED_WINDOW
expectedSessionCount : 21
unresolvedDates      : 0
missingDates         : 0
unexpectedDates      : 0
duplicateDates       : 0
```

Control, same window against **`.6`**: `complete: false`, `NOT_ASSESSABLE_CALENDAR_COVERAGE`.

**Preservation checks:**

| Check | Result |
|---|---|
| Prior rows preserved verbatim | **82/82 — 0 modified, 0 missing** |
| BSE rows identical to `.6` | **true** (byte-identical) |
| NSE `continuousCoverage` | **unchanged** at `2026-11-01 .. 2026-12-04` |
| Snapshots `.1`–`.6` | tracked, unmodified |
| Row ordering | exchange-major then date-ascending, matching the generated history of `.4`/`.5`/`.6` |

**Generator transcript:**

```
[calendar] wrote calendars/ipd-equity-2026.v2026-12-03.7.json
[calendar]   version          2026-12-03.7
[calendar]   asOf             2026-12-04
[calendar]   NSE coverage     2026-11-01 .. 2026-12-04
[calendar]   BSE coverage     unchanged
[calendar]   rows             111 (NSE 77 / BSE 34), was 82
[calendar]   additions        29
[calendar]   sha256           f8e214e48a39d5ddb366b16bacab3bb0f81ab57e67ea287b19ce846e443abb56
```

## 6. Regression

10 targeted suites, **124/124 pass, 0 fail**:

`w06_calendar_regrade`, `w17_e4_daily_bar_freshness`, `w17_e4_attempt3_completeness`, `w17_e4_o3_adjustment`, `w22_real_calendar`, `w22_bse_bounded_calendar`, `w22_nse_1126_coverage`, `w22_nse_1127_coverage`, `w22_nse_1204_coverage`, `w22_session_freshness`.

Note: these suites pin `.6` (and earlier) by explicit path, so they exercise frozen snapshots and are unaffected by the addition of `.7` — which is the intended behaviour of versioned snapshots.

**No implementation was changed.** Only calendar data and documentation.

## 7. Effect on disposition

**None.** `NOT_VENDOR_QUALIFIED` is unchanged. Dhan reachability remains **`UNMEASURED`**. This snapshot converts the Thyrocare request from *unassessable* to *assessable*; it does not convert *unmeasured* to *reachable*. No vendor request was issued and no API quota was consumed in producing it.
