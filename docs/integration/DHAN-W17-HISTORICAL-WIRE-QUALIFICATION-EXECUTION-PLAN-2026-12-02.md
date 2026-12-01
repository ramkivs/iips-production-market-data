# W-17 — Historical Wire Qualification: Execution Preparation

**Prepared:** 2026-12-02 · **Status:** PREPARATION ONLY — NO LIVE REQUEST AUTHORIZED OR MADE
**Builds on:** `DHAN-W17-HISTORICAL-WIRE-QUALIFICATION-INVESTIGATION-2026-12-02.md`
**Companion artifacts:** `evidence/dhan-w17-e4/request-manifest.json` and `evidence/dhan-w17-e4/capture-template.json`

## Scope and interval decision

The local adapter currently accepts five provisional spellings: `1m`, `5m`, `15m`, `1h`, `1D`. The available Dhan documentation assessment says `/charts/historical` is the daily timeframe endpoint and `/charts/intraday` the minute-timeframe endpoint, but documents **no accepted interval enum or request schema**. The implementation tests establish only IPD's own vocabulary.

**Decision for preparation:** `1m`, `5m`, and `15m` are documented only at the granularity-family level (minute); `1D` is documented only as daily. All four remain vendor-unqualified. `1h` is absent from **both** documented vocabularies and must not be described as Dhan-supported. It is classified **UNSUPPORTED BY AVAILABLE DOCUMENTATION / PROVISIONAL IPD-ONLY CANDIDATE**. The manifest includes at most one explicitly gated `1h` probe to settle whether this candidate is accepted; a successful response would establish only observed acceptance for that request, not broad vendor support. No implementation change to remove or promote it is authorized by this preparation.

The repository sources do not define the exact Dhan request schema for either charts endpoint. The manifest therefore states the exact **candidate** values in the present IPD wire builder, flags unresolved fields, and requires that no candidate be sent until the missing live authorization is granted. For the route comparison, the intraday candidate uses the same request field set only as a test hypothesis; it is not represented as a documented contract.

## Minimum observation matrix

Each observation is one instrument, one date range, one interval, one endpoint and one local request ID. Shared sample: current P7-qualified `EQ_INFY_IN`, `ISIN:INE009A01021:EQ`, `NSE_EQ`, Dhan security ID `1594` (P7 manifest qualified mapping; the E4 operator must confirm the active local registry resolves this exact identity before any request). Shared caller date range: inclusive `2026-11-24` through `2026-11-26`, chosen as a bounded historical window; select the actual persisted request window only after authorization and verify it contains exchange sessions from the available committed calendar. These dates do not claim that each interval will return candles on every day.

| ID | Candidate interval | Candidate vendor route | Purpose / key evidence |
|---|---|---|---|
| H01 | `1D` | `/charts/historical` | Daily request and OHLCV shape; observe daily candle date/epoch relation, caller-inclusive end vs vendor-exclusive `toDate` (`2026-11-27` wire candidate), returned final date and empty/missing behavior. |
| H02 | `1m` | `/charts/intraday` | Minute-family low interval; prove endpoint accepts the exact candidate spelling/body and return arrays/timestamp behavior. |
| H03 | `5m` | `/charts/intraday` | Separate interval acceptance and candle duration/boundaries. |
| H04 | `15m` | `/charts/intraday` | Separate interval acceptance and candle duration/boundaries. |
| H05 | `1h` | `/charts/intraday` | **GATED CANDIDATE ONLY**; no supporting enum in available docs. Record rejection as an implementation/doc mismatch; do not silently map `1h` to `60`, since that wire spelling is not grounded by current repository evidence. |
| H06 | `5m` repeat with identical identity/range/body, route `/charts/historical` | `/charts/historical` | Single paired route comparison with H03: distinguishes documented minute-vs-daily endpoint split for a minute interval. Compare status, typed outcome and returned candle series; difference/one-route failure is evidence, not permission to infer a universal routing rule. |

The first five rows are the minimum one-per-IPD-interval observations. H06 is the minimum additional same-input route comparison to investigate G-12. If H06 cannot be safely issued or the endpoint body schema is rejected, endpoint necessity remains unresolved; do not add exploratory probes under the 8-request cap.

### Exact candidate requests

Local authenticated request for each row: `POST http://127.0.0.1:8791/v1/historical`, bearer token from the existing operator session, content type JSON. The token is never recorded. Shared body fields:

```json
{"companyId":"EQ_INFY_IN","exchangeSegment":"NSE_EQ","isin":"INE009A01021","interval":"<row interval>","fromDate":"2026-11-24","toDate":"2026-11-26"}
```

The current adapter resolves the P7 mapping and emits this **candidate Dhan body** on `/charts/historical`:

```json
{"securityId":"1594","exchangeSegment":"NSE_EQ","instrument":"EQUITY","interval":"<row interval>","fromDate":"2026-11-24","toDate":"2026-11-26"}
```

For `1D` only, current code emits `toDate:"2026-11-27"` (exclusive end). For the other current interval choices it emits `toDate:"2026-11-26"`. The manifest captures the exact body per row. Existing implementation routes all intervals to `/charts/historical`; H02–H05 route assignments above are intended test candidates based on the documentation's minute/daily endpoint descriptions, and need an explicitly authorized mechanism capable of selecting `/charts/intraday`. The current `/v1/historical` path cannot select that route. Do not present an intraday observation as performed if no such authorized path exists.

`isAdjusted` is omitted: it is not in `DhanHistoricalRequest` and the current vendor builder does not send it. Do not add it speculatively. Current output's `isAdjusted:false` is an IPD disclosure, **not vendor-confirmed adjustment behavior**.

## Minimum evidence requirements per observation

1. Exact authorized manifest row, actual resolved mapping provenance, local build SHA, daemon identity/build SHA, request timestamp UTC, interval, endpoint and request body (without authorization header/token).
2. Demonstrate cache miss/provider attempt for that row using the existing sanitized diagnostics/counters; record before/after values. A local 200 or cache hit alone is not vendor observation.
3. Record local HTTP status, typed error code, latency and sanitized response schema. Preserve only D-7-permitted fields; do not persist credentials, vendor error bodies or forbidden raw material. For success, retain returned `open/high/low/close/volume/timestamp` types, array lengths, bounded canonical candle output, and a content digest. For failure, retain local status/code, vendor numeric status if exposed, and sanitized failure classification; no raw vendor body.
4. **Units and timestamp convention:** preserve returned epoch integers and their count; test both seconds and milliseconds interpretation against observed candle spacing and the request interval. Establish whether timestamp labels candle start or end using returned neighbouring timestamps and expected interval duration; do not choose the interpretation solely because the current adapter does so.
5. **Timezone/daily semantics:** map epoch instants to UTC and IST, compare daily candle dates/session boundaries to the committed exchange calendar, record both instants and derived session date, and establish whether daily timestamps represent IST midnight, UTC midnight or another boundary. For intraday, compare first/last returned bars against documented/observed session boundary; documentation lacks timezone detail.
6. **Date bounds:** record caller dates, exact wire dates, first/last returned timestamp/date, whether an expected session on the end date is included, and whether any returned observation falls outside the requested range. Daily's documented exclusive `toDate` plus current +1-day conversion is the hypothesis; live response must show whether it yields the inclusive caller end. No evidence from a synthetic fixture counts.
7. **Adjustment:** inspect whether a vendor adjustment flag is present (current DTO does not define one). To establish actual adjusted/unadjusted behavior, a successful single response is insufficient where no flag exists: the evidence would need a reference around a known split/bonus/dividend or equivalent authoritative comparison. If that reference/event is unavailable, record behavior **UNKNOWN**, retain the D-4.4 unadjusted disclosure and do not use prices for split-sensitive valuation/returns. Any additional targeted request needed for such a comparison requires separate authorization beyond this minimum matrix.
8. Capture errors/empty arrays distinctly from valid OHLCV. Check numeric finite arrays, equal lengths, chronological order, candle duration and OHLC consistency. A failed row remains failed; do not substitute another source or interval.

## Request count and practical failure allowance

- **Minimum planned unique observations:** 6 requests (five interval rows plus one 5m route comparison). Five alone covers the implementation's five candidates but does not address the existing `/charts/intraday` routing gap.
- **Practical allowance:** up to **2 additional manually initiated retries** for transient timeout, transport failure or server 5xx across the whole matrix; no automatic retry is enabled by the current historical service path. Stop after two such failures; any incomplete interval/route matrix is PARTIAL, not qualified.
- **Proposed hard ceiling: 8 vendor attempts** (6 unique + 2 retries), one outstanding request at a time, at least 1 second between attempts, no concurrency, no widening date range, no extra identity and no repeated successful row. This is a preparation estimate only—not an approved D4/BLK-2 budget. The local shared limiter is 60/minute but is not an authorization or Dhan historical-family quota. Existing W-14's 96/288 quote budget is unrelated.
- Authentication/authorization failures, malformed requests, identity resolution failures, rate-limit response or indication of a vendor-call mismatch: stop immediately; no retry unless the future explicit authorization specifically allows it. Record the row as blocked/failed. The cap does not guarantee adjustment policy or every semantic question can be resolved.

## Exact prerequisite to commence

**No historical call is presently authorized.** The D-4 acceptance record §6 item 5 explicitly lists the historical E4 single-request probe as `NOT AUTHORIZED`; no W-17-specific ceiling/session window has been found. The immediate prerequisite is an explicit owner/PA authorization identifying the W-17 scope and bounded budget (proposed ceiling 8), plus confirmation that sequence 15's E4 gate and W-06 formal M1 prerequisite are satisfied or explicitly dispositioned. Sequence 16 W-14 must be complete before sequence 17 W-17 and the two E4 phases must not overlap; W-14's scoped closure is not W-17 evidence. Authorization must also cover how to exercise `/charts/intraday`, because the current daemon historical route always calls `/charts/historical`.

This preparation grants no authorization and proposes no request be sent now. No live execution, code changes, or tests were run for this package.
