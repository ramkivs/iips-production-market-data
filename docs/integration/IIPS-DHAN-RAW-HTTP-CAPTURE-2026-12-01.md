# Raw vendor request/response capture for Dhan historical

**Date:** 2026-12-01. **Scope:** transport-layer evidence capture only.
**Status of W-17 after this change: still NOT EXECUTED / NOT VENDOR-QUALIFIED.** No
historical request was made while implementing this, and no credential was read.

---

## 1. The problem this closes

The W-17 preparation package recorded raw vendor-response capture as an unresolved
prerequisite (`PF-CAP-01` = `BLOCKED`) for a sound reason: `DhanHistoricalAdapter`
parses and normalizes the vendor body *inside* the adapter, and the daemon's HTTP
surface returns only `{ ok, result }` — canonical candles plus provenance. The verbatim
`/charts/historical` payload never crossed that boundary.

The consequence was not merely cosmetic. Without the original body:

- a reviewer could not re-run normalization from the evidence;
- a vendor contract change and an IPD normalization bug were indistinguishable;
- a non-JSON body — the most diagnostic case — was destroyed by `JSON.parse`;
- the vendor's true HTTP status was lost behind the daemon's uniform `502`.

## 2. Approach

Capture at the **transport seam**, in `DhanApiClient.executeJsonPost`, modelled on the
existing `dhan_depth_capture.ts` precedent for quotes.

The placement is the design decision that matters. `captureHttpExchange` runs
**before** status mapping, before timeout classification, and before `JSON.parse`.
Capturing after any of those would record IPD's interpretation rather than the vendor's
answer.

Both terminal paths are captured:

| Path | Captured |
|---|---|
| Response received | request + original status + original body + both instants |
| Transport failure | request + the absence of a response, provably |

A transport failure document is why the missing response is *evidence* rather than an
assertion.

## 3. What is recorded

New module `src/providers/dhan/dhan_http_capture.ts` (schema v1), one document per
exchange:

| Field | Content |
|---|---|
| `request.body` / `bodyBytes` / `bodySha256` | the exact outbound bytes |
| `request.headers` | headers as sent, credential **values** redacted |
| `request.redactedHeaderNames` | which values were replaced, so redaction is visible |
| `request.sentAtUtc` / `sentAtEpochMs` | request instant |
| `response.httpStatus` | the **original** vendor status, pre-mapping |
| `response.bodyText` / `bodyBytes` / `bodySha256` | the **original** body, pre-normalization |
| `response.parseableJson` | `false` is evidence, not a capture failure |
| `response.receivedAtUtc` / `latencyMs` | response instant |
| `correlationId` | join key to the normalized observation |
| `exchangeSequence` | total order over exchanges |
| `transportFailure.errorClass` / `message` | errno code or class name only, never a raw message |

## 4. Correlation

The execute leg generates a lowercase UUIDv4 and sends it as the W-24
`X-IIPS-Action-Id`. The daemon adopts it verbatim as the capture's correlation id
(`DhanMarketDataService.getHistorical` → `fetchDailyCandles({ correlationId })` →
`executeJsonPost`), and the adapter echoes it onto the normalized result. One identifier
therefore spans **execute → capture → observation → validation**.

### Why `exchangeSequence` exists

A finding from the tests, not a design flourish. **One correlation id can legitimately
cover more than one exchange**: a 401 rejection and the single D-2 bounded retry that
follows it share an actionId. With the correlation id alone in the filename, the retry
overwrote the rejection — silently destroying the most diagnostically valuable exchange
of the pair.

The sequence discriminator fixes it. The test asserts both documents survive:

```
raw-exchange-corr-401-e1.json   HTTP 401  {"errorMessage":"bad token"}
raw-exchange-corr-401-e2.json   HTTP 200  {"timestamp":[...], ...}
```

## 5. Separation of artifacts

The raw exchange and the normalized observation remain **separately identifiable**:

- raw → `evidence/dhan-w17-e4/observations/raw-exchanges/raw-exchange-<id>-e<n>.json`
- normalized → `evidence/dhan-w17-e4/observations/observation-<interval>-<stamp>.json`

Each carries its own metadata and SHA-256. Validation re-reads the capture from disk and
**recomputes** both body digests rather than trusting the observation's summary of it,
because a record asserting `captured: true` would prove nothing. A test re-normalizes
from the captured body alone and asserts the candles match exactly, which is what makes
the capture sufficient evidence rather than merely adjacent to it.

## 6. Security

- `access-token` and `client-id` values become `[REDACTED]` at **document construction**,
  so a captured document is safe to hold in memory, not merely safe on disk.
- Header **names** are retained: a reviewer can see the credential was attached.
- Defence in depth: after serialization the client re-scans for the live credential
  values and drops the document if one appears, so a future header added without being
  listed cannot leak.
- No credential value, fragment, length or digest is ever written.

## 7. Failure posture

Capture is diagnostic and cannot change a call's outcome. Every failure is counted in
`getHttpCaptureSummary().captureErrors` and swallowed. A test points the capture at an
unwritable destination and asserts the vendor call still succeeds — the evidence write
fails, the observation does not.

## 8. What this does not do

- It does **not** qualify the wire, assert traded sessions, or claim coverage.
- It does **not** enable itself. With `IIPS_DHAN_HTTP_CAPTURE_PATH` unset the hook
  returns immediately and the daemon behaves exactly as before.
- It does **not** add a second egress path: capture observes the existing request.
- `vendorStatus` stays `NOT_VENDOR_QUALIFIED` on every document it writes.

## 9. Operational consequence

The capture is written by the **daemon**, so the variable must be in the daemon's
environment. `windows-setup/03-Start-IipsServers.ps1` deliberately inherits `IIPS_DHAN_*`
from the launching session rather than setting them itself, so no launcher change was
needed — but setting the variable only in the shell that runs `w17-execute.mjs` produces
a working request with no capture. That state is surfaced, not hidden: the observation
records `rawVendorCapture.available=false`, validation reports `VL-RAW-01` = `BLOCKED`,
and preflight's `PF-CAP-02` distinguishes the two states before a request is authorized.
