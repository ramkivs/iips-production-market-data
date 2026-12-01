# W-17 — Dhan Historical Wire Qualification: Current-State Investigation

> **Current disposition (2026-12-02):** This investigation's readiness and authorization gates are a historical technical analysis, superseded as current governance actions by `IIPS-CURRENT-PORTFOLIO-EXECUTION-ROADMAP.md` and the 2026-12-01 PA/PO scope/evidence-closure direction. W-17 remains **NOT EXECUTED / NOT VENDOR-QUALIFIED**; no live request, approval chase, or further evidence generation is planned under the current personal-use scope. Do not read the historical blockers below as open requirements. See `DHAN-W17-W06-SEQ15-PREREQUISITE-RECONCILIATION-2026-12-02.md` for current status.

**Date:** 2026-12-02  
**Repository:** `ramkivs/iips-production-market-data`  
**Scope:** Read-only review of current IPD source, tests, committed evidence and governing roadmap/authorization records. No implementation changes, live requests or credentials were used for this report.

## Executive disposition

**W-17 is not execution-ready and remains unqualified.** IPD has a functioning, typed historical adapter and composed local `POST /v1/historical` route, with synthetic contract/normalization tests. Those prove local behavior against fixtures, not Dhan's actual historical wire behavior. The committed records state that no live `/charts/historical` request has been made and no W-17 evidence package exists. Existing owner/PA E4 records do not authorize a W-17 request; the historical single-request E4 probe is explicitly `NOT AUTHORIZED`. Sequence 15 (E4 authorization) and then sequence 16 (W-14) precede sequence 17 W-17, which must be serialized after W-14. W-14's later scoped closure is not W-17 historical-wire evidence or authorization.

## Confirmed implementation and contract

| Area | Current IPD behavior | Qualification status |
|---|---|---|
| Local transport | Authenticated loopback `POST /v1/historical`; default daemon `127.0.0.1:8791`; body cap 16 KiB; local handler timeout 10 s. Vendor HTTP timeout default 5 s. | Local contract documented; not evidence of vendor call success. |
| Public request | `DhanHistoricalRequest`: required `companyId`, `interval`, ISO `fromDate`, ISO `toDate`; optional `exchangeSegment` and `isin`. The type does **not** include `isAdjusted`. | Implemented, not live-qualified. The W-11 endpoint table lists optional `isAdjusted`, but the type/adapter do not accept or forward it; do not infer that this parameter is supported. |
| Vendor request | `POST /charts/historical`; JSON includes `securityId` as a **string**, `exchangeSegment`, hardcoded `instrument: "EQUITY"`, `interval`, `fromDate`, `toDate`. | Explicitly provisional; no historical response establishes whether ID must be string or number, whether `instrument` is accepted, or the vendor's interval vocabulary. |
| Intervals | Code accepts `1m`, `5m`, `15m`, `1h`, `1D`; canonical output maps `1D` to `1d`. | Synthetic tests cover all five. Roadmap flags `1h` as absent from the documented enum; each spelling remains unqualified against the vendor. |
| Date bounds / `toDate` | Public request validator treats both dates as inclusive and allows same-day. For `1D` only, builder adds one UTC calendar day to vendor `toDate` to implement documented exclusive upper bound; other intervals are sent unchanged. Output retains caller's original inclusive range. | `1D` exclusive-end basis is documented in `IPD-D3-MARKET-CLOSED-FRESHNESS-DECISION-2026-11-19.md`; `dhan_daily_request_boundary.test.ts` checks date arithmetic synthetically. Actual service inclusion, start-bound semantics, empty behavior, and intraday `toDate` behavior remain unobserved. The builder does not filter returned timestamps against requested bounds. |
| Adjustment | No adjustment is applied; normalized candles and provenance declare `isAdjusted: false`; coverage remains `ACCESS_PENDING_UNVERIFIED`. | Correctly avoids claiming adjusted history. Whether Dhan returns adjusted or unadjusted data, and whether it accepts any adjustment parameter, are not established. D-4.4 requires disclosure and bars split-sensitive use until verified/modelled. |
| Timestamp / timezone | DTO requires `timestamp: number[]`; adapter treats values as Unix **seconds**, truncates to whole seconds, constructs UTC ISO candle starts, and computes candle end by interval duration. Daily synthetic fixture interprets midnight UTC as 05:30 IST. | Epoch unit, whether timestamp denotes candle start, daily IST-versus-UTC boundary, and interval timezone semantics are provisional. No source timezone or provider publication timestamp is returned in the DTO. IPD explicitly does not infer provider response time from candle time. |
| OHLCV structure | Vendor DTO is columnar arrays `open`, `high`, `low`, `close`, `volume`, `timestamp`; all required, finite numeric, equal length. Uniform empty arrays are valid. Adapter emits validated canonical candles and fails closed on malformed/ragged arrays, invalid OHLC, duplicate or out-of-order timestamps. | Local parser/normalizer behavior is tested with synthetic fixtures; exact live Dhan response shape and completeness are unverified. |
| Composed service | `getHistorical` validates, resolves mapping, uses DhanHistoricalAdapter, then retains validated observations in W-19 historical cache. Cache identity includes resolved identity, interval, range and `isAdjusted:false`; cache hit can avoid vendor call. | W-19's cache/freshness behavior has synthetic execution evidence (5/5). A cache hit is not live W-17 evidence. For a wire test, capture must distinguish cache from vendor attempt. |

**Implementation locations:** `src/providers/dhan/dhan_market_data_http.ts` (`MARKET_DATA_ROUTES.historical`); `src/providers/dhan/dhan_historical_dto.ts` (request type, interval list, date validation, body builder and response parser); `src/providers/dhan/dhan_historical_adapter.ts` (wire call and normalization); `src/providers/dhan/dhan_api_client.ts` (HTTP transport); `src/providers/dhan/dhan_market_data_service.ts` (`getHistorical`, rate limit/cache); `src/providers/dhan/dhan_historical_provenance.ts` (four distinct timestamps).

## Existing evidence and what it establishes

- **`tests/dhan_d3c_historical.test.ts`** — synthetic DTO/adapter tests for intervals, validation, array structure, OHLCV normalization, timestamp order and fail-closed behavior. No live transport.
- **`tests/dhan_daily_request_boundary.test.ts`** — synthetic tests for daily `toDate + 1 day`, same-day and adjacent ranges; other intervals unchanged. Does not prove server behavior.
- **`tests/dhan_p5_service_transport.test.ts`** — composed route/adapter exercised with mock transport, including `/charts/historical`; not vendor evidence.
- **`tests/dhan_w19_d02_freshness_cache.test.ts`** — synthetic service/cache tests; explicitly uses scripted transport and asserts `/charts/historical`; establishes local cache/provenance logic only.
- **`docs/integration/DHAN-W12-PR176-SERIALIZATION-VERIFICATION-2026-11-23.md` §5** — historical builder still emits string `securityId`, hardcoded `instrument: EQUITY`; explicitly OUT OF SCOPE / NOT QUALIFIED, no historical endpoint response tied to the body.
- **`docs/integration/IPD-D3-MARKET-CLOSED-FRESHNESS-DECISION-2026-11-19.md`** — documented daily exclusive upper bound and corresponding local conversion; says actual server range behavior is not live-qualified.
- **`docs/integration/D-4-D02-D114-PIT-MIRROR-ACCEPTANCE-2026-11-23.md` §6–7** — D-4.4 adjustment disclosure; W-19 IPD obligations and D02 timestamp limits; §6 item 5 calls for a bounded single-request historical E4 probe to settle wire ID type, interval spelling, `/charts/intraday`, `toDate`, and adjustment policy, with status **NOT AUTHORIZED**.
- **Roadmap** `docs/integration/DHAN-LIVE-INTEGRATION-CURRENT-STATE-INVESTIGATION-AND-EXECUTION-ROADMAP-2026-11-25.md` W-17 row / BLK-4 — says zero live historical calls and no W-17 evidence directory; identifies interval, timestamp, daily boundary, adjustment and endpoint-routing questions. The same roadmap's dependency sequence and blocker tables are historical planning records, reconciled below.

Sufficient evidence exists for **local request construction, date arithmetic, parser/normalizer rules, cache behavior and explicit non-claims**. None of those qualify the actual Dhan historical wire or data semantics. No real `/charts/historical` response, per-interval vendor result, live OHLCV artifact, vendor request-count log or observed limit was found in the W-17 evidence record.

## W-06 prerequisite

The committed `docs/integration/DHAN-W06-BLK3-ATTESTATION-GREP-DISPOSITION-2026-11-26.md` records BLK-3 resolved and the reproducible zero-secret/zero-location grep published. It distinguishes **M1 substantively achieved** (a historical D01 authenticated success) from **M1 formal acceptance still pending owner confirmation of the grep**. W-06's successful interaction was D01 quotes, not D02 history. The roadmap's sequence 14 W-06 fix precedes sequence 15 E4 authorization; W-17 row also names W-06 as a prerequisite. Therefore W-06 is not evidence that historical access is authorized or qualified; formal M1 status remains a governance prerequisite to reconcile before an E4 window.

## E4 authorization, budget and sequencing

**Authorization found:** none for a W-17 historical request. The D-4 mirror acceptance explicitly marks the one-request historical qualification probe **NOT AUTHORIZED**. BLK-2's `96 expected / 288 retry ceiling` is the W-14 quote proposal and is **not** a W-17 budget or authorization. W-14's final scope-bounded closure does not authorize historical egress.

**Planning estimate, not an approved budget:** the roadmap's stated full W-17 objective is a five-interval live capture plus a `/charts/intraday` necessity determination. At one mapped instrument and one date window, a baseline is **5 logical interval probes** (one per listed interval). If endpoint routing cannot be settled by the same probe, an additional route-comparison probe may be needed; no such increment is authorized or included in an approved ceiling. Data-depth, retries, failures and repeat calls are not estimated by existing records. The distinct D-4 historical schema probe is described as one bounded request; it is not authorization for a five-probe W-17 run.

Current service uses a shared limiter of 60 requests per 60 seconds. `getHistorical` calls the adapter directly once on a cache miss; the historical path does not use the quote `withBoundedRetry` wrapper. Thus the code path is one vendor HTTP attempt per successful logical call absent an external replay, but no operator request ceiling, permitted retry policy, vendor budget, cache-cold protocol or session window is approved. Any planned count must be explicitly bounded and authorized before execution; this report grants no authorization.

**Sequence:** roadmap sequence 15 is the E4 owner authorization gate; sequence 16 is W-14; sequence 17 is W-17, explicitly serialized after 16 because the work shares the scarce E4 budget. W-14 is now closed only as scope-bounded, with vendor qualification waived/not verified; that does not substitute for W-17's prerequisite outcome or authorize W-17. Sequence 18 W-12 historical builder/schema close, then sequence 19 W-18 cap/chunking reconciliation, depend on W-17. The roadmap's older execution table calls W-17 “READY — authorisation only,” but this is qualified by the explicit NOT-AUTHORIZED E4 record, W-06 formal status and sequence gates; it must not be read as permission to send requests.

## Outstanding qualification requirements

1. Explicit, applicable E4 authorization and a W-17-specific request ceiling/session window/retry policy; sequence 15 gate and W-06 formal prerequisite disposition.
2. Serialize and observe actual request wire types/fields, including string `securityId`, hardcoded `instrument`, exact `interval`, endpoint routing and any adjustment control.
3. Establish actual vendor acceptance and response structure for each intended interval, including numeric column arrays, empties/errors, and time-bound coverage.
4. Resolve timestamp epoch unit, start/end labeling, timezone and daily IST/UTC interpretation against live source evidence.
5. Resolve actual daily and intraday `toDate` inclusion/exclusion behavior; the daily +1-day conversion is documentation-derived and synthetically tested only.
6. Establish adjustment behavior; continue to label current output unadjusted/unknown in the interim and do not imply adjusted history.
7. Retain bounded per-probe evidence and show cache state/vendor-attempt count; W-19 cache hit alone is insufficient.
8. Establish vendor per-request depth/maximum range for W-18; the local 1,825-day guard is an IPD limit, not a vendor-qualified limit.

## Readiness and recommended next step

**Historical technical status at investigation time:** W-17 was not started, not execution-ready, and vendor qualification was outstanding. The listed M1/sequence-15 approvals were then treated as gates; that governance conclusion is superseded by the standing IIPS scope/evidence-closure decision. **Current status:** W-17 remains not executed and not vendor-qualified, with no additional evidence generation planned under the current scope. This investigation made no live request.
