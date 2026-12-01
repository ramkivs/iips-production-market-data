# W-17 — Daily Historical Wire Qualification: Revised Execution Preparation

**Prepared:** 2026-12-02 · **Status:** PREPARATION ONLY — NO LIVE REQUEST AUTHORIZED OR MADE
**Product scope:** Single-user, local, non-production personal investment and portfolio management; long-term investing, not intraday trading.
**Builds on:** `DHAN-W17-HISTORICAL-WIRE-QUALIFICATION-INVESTIGATION-2026-12-02.md`
**Companion artifacts:** `evidence/dhan-w17-e4/request-manifest.json` and `evidence/dhan-w17-e4/capture-template.json`

## Revised W-17 objective

W-17 qualifies **daily `1D` OHLCV historical data only** for the stated product purpose. Minute intervals, hourly candles, and `/charts/intraday` endpoint comparisons are removed from scope. This revises W-17's investigation/execution plan; it does not erase the earlier investigation findings or assert that removed intervals are unsupported by the product's code.

The local adapter accepts `1D` and maps it to canonical `1d`. Other interval values remain in source/tests but are not exercised or qualified by this W-17 package. The repository's Dhan documentation identifies `/charts/historical` as the daily timeframe endpoint but does not give a complete request schema or an adjustment policy. The `1D` wire request therefore remains a candidate to be observed, not a provider-confirmed contract.

## Minimum observation and exact request

**Minimum: one unique, successful daily historical observation** for one P7-qualified identity and one bounded date range. Use the exact row in `evidence/dhan-w17-e4/request-manifest.json`; current preparation values are:

- Mapping: `EQ_INFY_IN`, `ISIN:INE009A01021:EQ`, `NSE_EQ`, Dhan security ID string `1594` (`evidence/dhan-p7/qualification-manifest.json`, qualified entry). Confirm local registry resolution at authorized execution; the published mapping's `lastVerifiedAt` is not live-validation.
- Caller range: `fromDate=2026-11-24`, `toDate=2026-11-26` inclusive. Check the committed exchange calendar has usable sessions in this historic range before any authorized call.
- Local call: authenticated `POST http://127.0.0.1:8791/v1/historical`; exact local body:

```json
{"companyId":"EQ_INFY_IN","exchangeSegment":"NSE_EQ","isin":"INE009A01021","interval":"1D","fromDate":"2026-11-24","toDate":"2026-11-26"}
```

- Current candidate vendor call: `POST /charts/historical`; current builder body:

```json
{"securityId":"1594","exchangeSegment":"NSE_EQ","instrument":"EQUITY","interval":"1D","fromDate":"2026-11-24","toDate":"2026-11-27"}
```

The +1 calendar day on vendor `toDate` is current code's implementation of the documented exclusive daily upper bound, while the IPD caller range is inclusive. This wire behavior is supported by local unit tests and the repository's documentation assessment, not a live Dhan observation.

No `isAdjusted` field is sent: current `DhanHistoricalRequest` has no such field and the body builder does not emit one. The existing response DTO has no adjustment flag. Capture whether the response unexpectedly contains an adjustment indicator, but absent one the result must state **adjustment behavior UNKNOWN**, keep `isAdjusted:false` as an IPD disclosure only, and preserve D-4.4 restrictions. This one-call minimum cannot independently prove adjusted/unadjusted treatment if the vendor supplies no flag or explicit policy. A corporate-action/reference comparison would be additional scope and is not included or authorized here.

## Required evidence from that one response

1. Authorization reference, manifest row, repository and daemon build identifiers, active exact mapping-resolution result, UTC request/response times, endpoint, request body, HTTP status and sanitized typed outcome. Never capture token/header values.
2. Prove this was a cache miss and a vendor attempt using existing sanitized diagnostics/counters. A local HTTP 200 or cached result alone is not vendor qualification.
3. Capture the sanitized response schema: top-level/series keys; numeric types and lengths for `open`, `high`, `low`, `close`, `volume`, `timestamp`; empty vs nonempty arrays; returned count; and bounded normalized candle values/digest. Do not retain credentials or prohibited raw error bodies.
4. **Timestamp unit and convention:** preserve returned epoch values, test seconds vs milliseconds, record converted UTC instants, check spacing, and determine whether epoch denotes candle start or end. The current adapter assumes epoch seconds at candle start; do not use that assumption as its own proof.
5. **Timezone and daily session date:** report each epoch in UTC and IST, match to the committed exchange session calendar, and state whether it represents IST midnight, UTC midnight or another boundary. Do not infer a provider publication/availability time from candle time.
6. **Daily date boundary:** record caller range and exact wire range, first/last returned instant and session date, whether the last expected session in the inclusive caller range appears, and any out-of-range dates. Validate against known exchange sessions so an empty/non-trading date is not misread as exclusive-bound behavior. The response must be consistent with `toDate` exclusion and the local +1-day translation for the inclusive caller end.
7. **Adjustment:** record whether an adjustment flag is present and its value. If no vendor field/policy appears, conclude UNKNOWN, not “unadjusted”; do not claim adjustment qualification. D-4.4's no-split-sensitive-valuation/return-attribution restriction remains.
8. Validate finite numeric OHLCV, equal series lengths, chronological unique timestamps, OHLC relationships and daily candle duration. Distinguish a valid empty result from malformed data. Do not substitute other sources.

One observation can establish only the observed daily request/response shape and its date window. It cannot establish arbitrary historical depth, data completeness, a universal adjustment policy or robust reliability.

## Request budget

- **Minimum:** 1 unique 1D observation.
- **Practical failure allowance:** 1 manually initiated retry for a transient timeout, transport failure or server 5xx; no automatic retry occurs in the current historical service call path.
- **Proposed maximum:** **2 vendor attempts total** (1 unique + 1 retry). Stop after the one permitted transient retry; if the observation is not successful, W-17 remains incomplete. No retry for authentication, malformed request, unresolved identity or rate limit; stop and record the typed outcome.
- Single outstanding request, no concurrency, at least 1 second between attempts. Do not expand dates/identity or repeat a successful request under this ceiling.

This is a preparation estimate, **not an approved request budget**. The W-14 96/288 quote budget is unrelated; shared local limiter settings are not Dhan historical authorization or a vendor-family quota. Adjustment comparison requiring additional calls is outside this two-attempt package and needs separate authorization.

## Adapter review — necessary changes

- **No adapter change is required merely to execute a daily-only W-17 observation.** The existing adapter supports `1D`; the route calls `/charts/historical`, serializes `securityId` as a string, hardcodes `instrument:EQUITY`, advances daily wire `toDate` by one day, parses columnar OHLCV and normalizes timestamps. The request builder/date conversion/parser/normalizer are covered by synthetic tests, but remain unqualified against Dhan.
- The adapter supports non-daily intervals too; W-17 scope exclusion does not automatically require deleting them or changing public behavior. A product-wide prohibition would be a separate implementation decision, not needed for this daily qualification.
- **Date-validation correction completed (2026-12-02):** inspection confirmed the D-4 §6 item 4 defect: JavaScript `Date.parse` normalizes `2026-02-30` to March 2, so an impossible bound could pass when the other bound was later (for example `2026-03-03`). `validateDhanHistoricalRequest` now validates the written Gregorian calendar date before parsing/range checks. Targeted regression covers impossible `fromDate` and `toDate`, leap-day acceptance, and existing valid daily ranges. The daily inclusive-to-exclusive `toDate` builder is unchanged and its rollover/leap-year cases still pass. Evidence: `DHAN-W17-IMPOSSIBLE-DATE-VALIDATION-CORRECTION-2026-12-02.md`. The identified code readiness defect is fixed; this does not create permission for a live vendor request.
- No response timestamp can populate `providerResponseTimestamp`; the Dhan DTO declares no provider publication timestamp. IPD should continue to preserve that as structurally unavailable rather than manufacture one.

## Exact prerequisite to commence

**Historical preparation only — do not execute.** This plan was prepared before reconciliation of the standing IIPS principal decision and 2026-12-01 PA/PO direction. Those authoritative records make existing evidence final and decline further evidence generation for the single-user, local, personal-use, non-production application. W-06 M1's separate owner-confirmation loop and W-17's sequence-15 authorization/evidence gates are therefore waived as current-scope governance actions; W-06 is scope-bounded closed, while W-17 remains not executed and not vendor-qualified. D-4 §6 item 5 `NOT AUTHORIZED` remains historical, and this plan is not execution authority.

The following checklist is retained as a historical technical-readiness analysis, not as current governance prerequisites or a route to execution: W-06 owner disposition, W-17 sequence-15 authorization, W-14 sequencing, and the impossible-date guard. No call is planned or authorized under the current scope direction; do not treat this checklist as a request for more approvals or evidence. See the superseding current status in `DHAN-W17-W06-SEQ15-PREREQUISITE-RECONCILIATION-2026-12-02.md`.

This package grants no authorization. No request, test, discrepancy investigation or implementation change was made while preparing it.
