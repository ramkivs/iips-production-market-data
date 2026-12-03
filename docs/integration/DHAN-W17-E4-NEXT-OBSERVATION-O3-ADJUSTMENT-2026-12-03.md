# W-17 E4 — next observation specification: O3 ex-date / adjustment determinacy

**Date:** 2026-12-03
**Status:** **PLANNING ONLY — NOT AUTHORISED, NOT EXECUTED.** No vendor request has been made.
**Consumes the one-shot budget if executed.** Requires explicit operator authorisation.

---

## Why this observation, and why first

Every other open C10 item is smaller. **This one decides whether the platform can compute a
return.**

The adapter declares `isAdjusted: false` — declared, never determined. Dhan's historical
payload carries **no adjustment flag**, so IPD cannot currently tell an adjusted series from an
unadjusted one. If the series is unadjusted, then for a corporate-action-heavy instrument like
INFY (target `INE009A01021`, security `1594`) a single 2:1 split or 1:1 bonus appears as a
**−50 % one-day move**, and the compounded effect across the instrument's history can invert
the sign of a multi-year return.

Until this is answered, the honest position is: *daily data is correct for the two corroborated
dates and is unadjusted across corporate actions, therefore not yet safe for multi-year
analysis.* Weekly and monthly aggregation would multiply the error, so the stated goal
("weekly and monthly derived from validated daily data") is blocked behind this question.

---

## What a single request can settle

Request a `1D` window that **straddles a known ex-date** for the same instrument. Then compare:

| Observation | Interpretation |
|---|---|
| Returned close before ex-date **≈** returned close after ex-date × ratio | **Series is ADJUSTED** |
| Returned close halves exactly at the ex-date (a −50 % gap that did not happen in the market) | **Series is UNADJUSTED** |
| Neither, or the window returns fewer bars than expected | **INCONCLUSIVE** — report as such, never guess |

This is decisive because the ratio is externally known. It does not rely on the vendor telling
us anything: the prices themselves answer the question.

**Cross-check with the existing repository mechanism.** `src/quality/anomaly_detector.ts`
already raises `CORPORATE_ACTION_UNADJUSTED_SPIKE` for a ≥50 % overnight move without an
adjustment flag. That detector was **widened on 2026-12-03 from `> 0.5` to `>= 0.5`** precisely
because an exact 2:1 split gives exactly 0.5 and was slipping through. Running the returned
series through the detector is a second, independent reading of the same evidence.

---

## Blocking prerequisite — the ex-date must be governed, not scraped

The split/bonus dates for INFY **disagree between public sources** (see the C9/C10 findings
document §2.5: several events are quoted with two different ex-dates, and one is quoted as
either 4:1 or 2:1). A scraped date is not acceptable evidence for an acceptance decision.

Before O3 can run, the chosen ex-date and ratio must enter the governed D04 record
(`src/contracts/d04_corporate_actions.ts` → `CorporateActionPayload` with `exDate`,
`actionType`, `ratioNumerator`/`ratioDenominator`, `adjustmentFactor`), validated by
`validateCorporateAction`, from a source the operator accepts. **This document deliberately
does not assert a date as fact.**

---

## Request parameters

Same governed identity and shape as Attempt 3. Nothing else changes.

| Field | Value |
|---|---|
| Endpoint | `POST /v1/charts/historical` (via the loopback daemon) |
| `securityId` | `"1594"` (string — Dhan types it as a string) |
| `exchangeSegment` | `"NSE_EQ"` (mandatory; omitting it returns 502 `UNRESOLVED_INSTRUMENT`) |
| `instrument` | `"EQUITY"` |
| `interval` | `"1D"` |
| `fromDate` | ex-date **− 5 calendar days** |
| `toDate` | ex-date **+ 2 calendar days** → daemon converts to vendor-exclusive +1 |
| Calendar | `calendars/ipd-equity-2026.v2026-12-03.6.json` (or later) |

The ±5-day pad is deliberate: it makes the pre-ex close identifiable even if the ex-date lands
next to a weekend or holiday, and it gives the completeness assessor enough sessions to detect
a dropped bar. **These dates cannot be finalised until the governed ex-date exists.**

### Sibling observations, in descending value

| # | Purpose | Interval | Window | Settles |
|---|---|---|---|---|
| **O1** | Repeat read of an already-corroborated window | `1D` | `2026-11-26` … `2026-11-28` | `revision.state` restatement behaviour (C10 4) |
| **O2** | Same-day read after the 16:00 IST close | `1D` | last session − 5d … today + 1 | replaces the declared 6 h publication tolerance with a measured one (C9) |
| **O3** | **This one** | `1D` | ex-date ± pad | **adjusted vs unadjusted** (C10 5, the material gap) |
| **O4** | Interval coverage beyond `1D` | `5m`, `1h`, `1d` | same two dates | C12, session semantics |

**O1 is the cheapest and could run first** — it needs no new governed data, only re-requesting
a window already corroborated. If the operator prefers a single de-risking step before O3, run
**O1**, because a `REVISED` result would itself be a finding worth knowing before spending more
budget.

---

## What must be captured (unchanged from Attempt 3)

Reuse the existing governed mechanism — **do not build a new one**:

- `evidence/dhan-w17-e4/scripts/w17-preflight.mjs` — read-only prerequisites
- `evidence/dhan-w17-e4/scripts/w17-execute.mjs` — the one-shot governed request
- `evidence/dhan-w17-e4/scripts/w17-validate.mjs` / `w17-revalidate.mjs` — offline validation
- `IIPS_DHAN_HTTP_CAPTURE_PATH` — raw exchange capture (request sha, response sha, bodyBytes,
  correlationId, redacted headers)

Required per observation: raw request body, raw response body, both SHA-256 digests, HTTP
status, `retrievalTimestamp`, `correlationId`, the governed calendar version, and the
`dailyCompleteness` / `latestCompletedSession` / `dailyPublication` blocks now emitted by the
adapter.

**No credential value, header value or transport token may be captured.** Attempt 3's capture
redacted `access-token` and `client-id` correctly; that behaviour must be preserved.

---

## Cost and limits

- Rate limiter: **60 requests / 60 000 ms** (`dhan_operational_controls.ts:244`).
  One request is trivially inside it.
- Retry ceiling: `maxAttempts = 3`, so **worst case 3 requests** per observation.
- Dhan's published plans include daily historical data in the data-API subscription with **no
  separate per-request charge**. **This is documented, not measured by IIPS**, and is not a
  qualification claim.
- The binding constraint is not cost — it is the **one-shot authorisation discipline**.

---

## What would make this fail, and what that would mean

| Outcome | Meaning | Consequence |
|---|---|---|
| Window returns exactly the expected sessions and the ex-date gap is absent | Series is **adjusted** | `isAdjusted` can be set truthfully; returns become computable |
| Ex-date gap of exactly the ratio is present | Series is **unadjusted** | D04 binding to D02 becomes mandatory before any return is shown |
| Fewer bars than the calendar expects | Vendor drops bars near ex-dates | **New defect**, higher severity than the adjustment question |
| Request refused / non-200 | Authorisation or quota issue | No conclusion; report and stop |

**In all outcomes the disposition stays `NOT_VENDOR_QUALIFIED`** unless the separate
qualification criteria are independently met. One good observation does not qualify a vendor.

---

## Authorisation gate

Nothing in this document authorises anything. Execution requires all three:

1. The operator's explicit authorisation for **this specific window**;
2. a **governed D04 ex-date record** for the chosen event, validated by
   `validateCorporateAction`;
3. confirmation that the one-shot budget is being spent deliberately, with the expected result
   recorded **before** the request is made (otherwise the observation proves nothing).

---

## Next executable step (no authorisation needed)

```bash
cd iips-production-market-data
npm ci && npm run build
node --test dist/tests/w17_e4_daily_bar_freshness.test.js \
            dist/tests/w17_e4_attempt3_completeness.test.js \
            dist/tests/wsb_p07_quality_framework.test.js
```

Then, operator action: choose the ex-date and supply it as a governed D04 record, which unblocks
the O3 window definition.
