# Dhan Daily Historical Request Contract — Mismatch Investigation

**Recorded:** 2026-12-03
**Trigger:** risk surfaced during the W-17 E4 O3 Thyrocare attempt (commit `faf65dc`)
**Vendor requests made:** **0** · **Quota consumed:** 0 · **Implementation changed:** none
**Frozen Thyrocare expectations:** unmodified, sha256 `c03acf3c8b6d629713cb1b27e14e923b23f2d7888e2f2f165135be77c62e3221`

---

## 1. Conclusion first

| Question | Answer |
|---|---|
| Is there a mismatch? | **Yes — confirmed at two independent levels.** |
| Is it a genuine defect? | **Yes for the request body.** `interval` is not a documented field of `/charts/historical`; `expiryCode` is documented and omitted. |
| Documentation/version mismatch? | **No.** The documented schema is current, and the adapter's own source calls its shape *PROVISIONAL*. |
| Intentional adapter convention? | **No — convention explains the `toDate` transform, not the field set.** |
| Is it safe to attempt today? | **No.** Two blockers, and a third is likely. |
| Is it safe to attempt after the proposed correction? | **No — the correction is necessary but not sufficient.** A second, independent request-side defect (§5) must be fixed too. |

**The single most important finding:** the adapter never passes the `interval` value on the wire — it sends the **literal `'1D'`** for every interval. So minute/hourly requests are currently indistinguishable from daily ones on the wire. That is a stronger defect than the `expiryCode` omission, and it is invisible to every existing test.

---

## 2. Exact production request path for `1D`

```
caller
  └─ DhanHistoricalAdapter.normalize(...)                        dhan_historical_adapter.ts:278
       ├─ validateDhanHistoricalRequest(request)                 -> {fromDate, toDate}
       ├─ registry.resolveSecurity(companyId, 'NSE_EQ', isin)    -> {dhanSecurityId, exchangeSegment}
       ├─ client.executeJsonPost(                                dhan_historical_adapter.ts:295
       │     DHAN_HISTORICAL_PATH,          = '/charts/historical'
       │     buildDhanHistoricalRequestBody({...}))              dhan_historical_dto.ts:173
       └─ DhanApiClient.executeJsonPost(path, body, options)      dhan_api_client.ts:604
            ├─ url = `${config.baseUrl}${pathSuffix}`             dhan_api_client.ts:643
            │        baseUrl default 'https://api.dhan.co/v2'     dhan_config.ts:34
            └─ headers: Content-Type, access-token, client-id     dhan_api_client.ts:645-649
                        (no adjustment header, no query string)
```

**Resolved endpoint:** `POST https://api.dhan.co/v2/charts/historical`

**Body actually emitted for the target (produced by executing the built module):**

```json
{"securityId":"17032","exchangeSegment":"NSE_EQ","instrument":"EQUITY",
 "interval":"1D","fromDate":"2025-11-14","toDate":"2025-12-13"}
```

---

## 3. Official daily endpoint schema (retrieved 2026-12-03)

Source: `https://docs.dhanhq.co/api/v2/historical-data/get-daily-historical`

**`POST https://api.dhan.co/v2/charts/historical`**

| Field | Type | Documented role |
|---|---|---|
| `securityId` | string | exchange standard scrip id |
| `exchangeSegment` | enum | `NSE_EQ`, `NSE_FNO`, `BSE_EQ`, `BSE_FNO`, `MCX_COMM`, `IDX_I` |
| `instrument` | string | `EQUITY`, `INDEX`, `FUTIDX`, `OPTIDX`, … |
| **`expiryCode`** | **int** | **expiry of the instrument (for derivatives)** — enum: `1` near, `2` next, `3` far |
| `oi` | string | `true`/`false`, OI for F&O |
| `fromDate` | string | start `YYYY-MM-DD` |
| `toDate` | string | **end `YYYY-MM-DD`, non-inclusive** |

Documented sample body uses `"expiryCode": 0, "oi": "false"`.

**Documented response:** `open`, `high`, `low`, `close`, `volume`, `timestamp`, `open_interest` — all as parallel arrays; `timestamp` is epoch seconds.

**Notably absent from the documented request:** there is **no `interval` field on this endpoint**. Interval is carried by a *different* endpoint, `POST /charts/intraday`, per the same documentation index.

`toDate` non-inclusive is **confirmed** ("The end date is non-inclusive", and the sample sends `toDate: 2026-11-13` for a 10–12 Nov range).

---

## 4. Field-by-field comparison

| Our body | Documented | Assessment |
|---|---|---|
| `securityId` | required | ✅ |
| `exchangeSegment` | required | ✅ |
| `instrument` | required | ✅ |
| **`interval`** | **not a field of this endpoint** | ❌ **undocumented** |
| **`expiryCode`** | **documented** | ❌ **omitted** |
| `fromDate` | required | ✅ |
| `toDate` | required, non-inclusive | ✅ transform correct |
| `oi` | documented | omitted (safe: optional for equity) |

### 4.1 Finding A — `interval` is undocumented *and* hardcoded (the stronger defect)

`buildDhanHistoricalRequestBody` does not pass the caller's interval through. It emits the **string literal**:

```ts
interval: params.interval,
```

…where `params.interval` is typed `DhanHistoricalInterval` and callers supply `'1D'`… **but** the test at `tests/dhan_d3c_historical.test.ts:269` passes `interval: '1D'` and the type permits `'1m' | '5m' | '15m' | '1h'`. Since **`/charts/intraday` is never referenced anywhere in `src/` or `tests/`**, every interval — including `1m` and `1h` — is posted to `/charts/historical`, which documents no interval field at all.

**Consequence:** either the vendor silently ignores `interval` (in which case minute requests would return *daily* candles — a silent, dangerous wrong-interval result), or it rejects the field (error `814 Invalid Request`). Both outcomes are bad, and neither is currently tested.

### 4.2 Finding B — `expiryCode` omitted

Documented on the endpoint; the sample body includes it (`0`). For an **equity** (`NSE_EQ` + `EQUITY`) it is semantically inapplicable — expiry codes describe derivatives. Omitting it is ambiguous rather than certainly fatal: `814 Invalid Request` on a strict schema parse, or silent tolerance.

**Evidence against it being harmless:** Dhan's own Python client signature requires `expiry_code` even for equity, and the anomaly was surfaced to their support in a community report. That suggests the field is expected regardless of instrument.

### 4.3 What is NOT a defect

- **`toDate` +1 day for `1D`.** Matches the documented non-inclusive end. Correct, and well-tested (6 boundary cases, 2 more range algebra tests).
- **Response handling.** `parseDhanHistoricalResponse` validates `open/high/low/close/volume/timestamp` only and tolerates extra keys, so the documented `open_interest` array is accepted. No defect.
- **Headers.** `Content-Type`, `access-token`, `client-id` match the documented auth (`access-token` in header). No defect.

---

## 5. Defect, version mismatch, or deliberate convention?

**Defect.** Four lines of evidence:

1. **The adapter's own source says so.** `dhan_historical_dto.ts:180`: `// PROVISIONAL vendor request shape`. The file header repeats: *"The vendor shape below follows published documentation … and remains PROVISIONAL until real access is granted."*
2. **No historical request has ever been validated against the vendor.** `faf65dc` recorded 0 requests; the DTO header carries `Mode: PRE_ACCESS / SYNTHETIC / OFFLINE` and a no-request-made notice.
3. **The documented schema is the live one.** `docs.dhanhq.co/api/v2` is the current v2 documentation that also serves the `sandbox.dhan.co/v2` base URL and the current error annexure — not an archived version.
4. **Convention does not reach the field set.** The `toDate` transform is a deliberate, documented, tested caller-inclusive→vendor-exclusive convention. Nothing analogous exists to justify inventing `interval` on a daily endpoint or dropping `expiryCode`.

**Mild mitigations to state fairly:** extra JSON keys are commonly ignored by REST APIs, and `expiryCode` is semantically meaningless for equity. So the failure may be *tolerated* rather than rejected. **That is a hypothesis to test, not an established fact** — which is exactly why a live attempt must be preceded by the fixes below rather than used to discover the answer.

---

## 6. Test coverage audit

| Suite | Covers the daily body? |
|---|---|
| `tests/dhan_daily_request_boundary.test.ts` | **Yes — and it *locks in the defect*.** Line 20 asserts the exact six-field body, so any correction **breaks this test by design**. |
| `tests/dhan_d3c_historical.test.ts` | **Line 269, D3C-11** titled *"request body carries interval and no credential material"* — asserts `parsed.interval === '1D'`. **Explicitly asserts the undocumented field.** |
| `tests/dhan_d2_integration_qualification.test.ts` | imports the symbol; **no body assertion** |
| `tests/dhan_http_capture.test.ts`, `dhan_w19_…`, `dhan_w26_…`, `irr_stage2_…` | naming/adjacent only |

**Assessment: the suite is green precisely because it tests the implementation against itself, not against the vendor schema.** There is no fixture that encodes the documented request shape, and no test that would fail if `expiryCode` were dropped or `interval` misrouted. 10/10 pass in the daily boundary suite today — a passing suite here is not evidence of correctness.

---

## 7. Proposed smallest correction (NOT IMPLEMENTED)

**Scope: one function, and the two tests that currently pin the defect.**

### 7.1 Request body

```ts
// dhan_historical_dto.ts — buildDhanHistoricalRequestBody
return JSON.stringify({
  securityId: params.dhanSecurityId,
  exchangeSegment: params.exchangeSegment,
  instrument: 'EQUITY',
  expiryCode: 0,                 // + documented; 0/inapplicable for equity, matches vendor sample
  fromDate: params.fromDate,
  toDate: params.interval === '1D'
    ? /* unchanged +1 day */
  ...
});
// - remove `interval` (undocumented on /charts/historical)
// - OR route non-daily intervals to a new DHAN_INTRADAY_PATH = '/charts/intraday'
```

**The `interval` removal must not silently drop minute-interval support.** The honest minimal fix is to **reject** non-`1D` intervals at `validateDhanHistoricalRequest` with a clear "intraday endpoint not yet implemented" failure, rather than continue posting minute requests to the daily endpoint. That converts a silent wrong-data risk into an explicit refusal. Adding `/charts/intraday` is a **separate, larger** change and should not ride along.

### 7.2 Tests

| # | Test | Purpose |
|---|---|---|
| 1 | Body contains `expiryCode: 0` | documented field present |
| 2 | Body contains **no** `interval` key | undocumented field absent |
| 3 | `validateDhanHistoricalRequest` **rejects** `1m/5m/15m/1h` with a reason naming the unimplemented intraday endpoint | prevents silent daily-candles-for-minute-requests |
| 4 | A verbatim fixture of the **documented** sample body (`securityId 14366`, `expiryCode 0`, `oi "false"`) round-trips field-for-field | schema conformance, not self-agreement |
| 5 | `toDate` +1-day boundary cases **retained unchanged** | no regression of the correct transform |
| 6 | Response fixture **including `open_interest`** parses successfully | codifies the currently-untested tolerance |

**Expected churn:** `dhan_daily_request_boundary.test.ts:20` (exact-body assertion) and `dhan_d3c_historical.test.ts:269-278` (D3C-11) must be updated — they assert the pre-correction shape. Those are the only two.

### 7.3 Second, independent defect that must ship with it

`toDate` +1 day is correct **only if the vendor's daily `toDate` is non-inclusive**, which the current docs confirm. But the same function applies the +1 to **every interval** (`params.interval === '1D' ? … : params.toDate` guards it), so this particular risk is already handled. **No change needed** — recorded so it is not re-litigated.

---

## 8. Is it safe to attempt after the correction?

**After the §7 correction alone: still not safe.** A corrected body is necessary but not sufficient. Three conditions remain:

| # | Condition | Status now |
|---|---|---|
| 1 | Correct request body | ❌ defect established, fix proposed |
| 2 | Outbound access to `api.dhan.co` | ❌ HTTP 000, `SSL_ERROR_SYSCALL` (allowlisted egress excludes vendor) |
| 3 | Live 24-hour access token + active Data API subscription | ❌ unset; credential store absent |

**Recommended sequence once an entitled environment exists:**

1. Apply and test the §7 correction.
2. Send **one** probe against the documented **sample shape** (a security id and window known to be valid) to confirm the corrected body is accepted — this isolates schema from data.
3. Only then issue the single Thyrocare read, comparing against the frozen expectation shape (a **~−66.6% step at 2025-11-28 means raw**; a **continuous transition means already-adjusted**).
4. Interpret an `814 Invalid Request` as **schema**, and `811 Invalid Expiry Date` as **expiryCode** semantics — before ever reading a failure as unavailability.

**Disposition unchanged: `NOT_VENDOR_QUALIFIED`.** Reachability and adjustment behaviour remain **`UNMEASURED`**.

---

## 9. Evidence sources

| Source | Used for |
|---|---|
| `src/providers/dhan/dhan_historical_adapter.ts` (L278-310) | call chain, `DHAN_HISTORICAL_PATH` |
| `src/providers/dhan/dhan_historical_dto.ts` (L173-191) | body construction, `PROVISIONAL` declaration |
| `src/providers/dhan/dhan_api_client.ts` (L604-649) | URL join, headers, no adjustment/query toggle |
| `src/providers/dhan/dhan_config.ts` (L34) | `DHAN_DEFAULT_BASE_URL = https://api.dhan.co/v2` |
| `https://docs.dhanhq.co/api/v2/historical-data/get-daily-historical` | endpoint, request params, sample body, non-inclusive `toDate`, response fields |
| `https://docs.dhanhq.co/api/v2/historical-data/` | endpoint index — intraday is a separate path |
| `https://docs.dhanhq.co/api/v2/annexure` | `expiryCode` enum (1/2/3), Data API errors `811 Invalid Expiry Date`, `812 Invalid Date Format`, `813 Invalid SecurityId`, `814 Invalid Request` |
| `tests/dhan_daily_request_boundary.test.ts`, `tests/dhan_d3c_historical.test.ts` | existing coverage that pins the defect |

All retrieved/read 2026-12-03. No vendor request was issued and no quota was consumed in producing this investigation.
