# W-17 E4 O3 — Thyrocare: 2026-12-04 Execution Post-Mortem and Corrective Runbook

**Execution analysed:** 2026-12-04, Windows host, repository HEAD `a14b0bc`
**Both authorised historical requests: CONSUMED. Zero succeeded.**
**Vendor requests made while writing this:** **0**
**Disposition: `NOT_VENDOR_QUALIFIED`** · **Reachability: `UNMEASURED`** · **Adjustment behaviour: `UNMEASURED`**

> **Short version.** Both historical requests were rejected by the **local daemon**, not by Dhan,
> and the rejection happened **before any vendor egress** — which is why there is no raw capture
> and no candle evidence. The cause is a single missing HTTP header in the execution script,
> reproduced deterministically in `tests/w17_e4_o3_execution_defects.test.ts`. A second,
> independent defect in the validator produced a misleading "matches the governed Infosys
> listing" verdict. Both are fixed. **No further vendor request is authorised by this document.**

---

## 1. Confirmed facts

| # | Fact | Source |
|---|---|---|
| 1 | Both requests returned **HTTP 400** in **50 ms** and **6 ms**, with a **0-byte** body | execution report §4, §6 |
| 2 | **No matching raw capture** for either correlation id; 3 captures existed, none matched | §4, §6, §8 (VL-RAW-01 BLOCKED) |
| 3 | The **quote probe**, same daemon and same capture writer, produced a **vendor HTTP 200** and a **verified capture** | §5 — `raw-exchange-local-b1ee1670…` |
| 4 | The daemon's own diagnostics reported `vendorRequestsTotal: 0` before the probe, `1` after | §5 |
| 5 | The historical record carried **no failure code, no vendor status, no body** | §4, §6 observations |
| 6 | `VL-WIRE-02` FAIL claimed the THYROCARE identity "matches the governed Infosys NSE_EQ listing" | §8 |
| 7 | The governed registry resolves THYROCARE and INFY **correctly and unambiguously** | reproduced below |
| 8 | The calendar `.7` covers the whole 2025 window, 21 OPEN NSE rows | reproduced below |

Facts 1–2 rule out "vendor rejected us": a vendor rejection has a vendor status and, on this
daemon, a raw capture. Facts 3–4 rule out a broken capture writer. Fact 5 is the reason the
original report could not name the cause — the script discarded the daemon's diagnostic body.

---

## 2. Root causes, ranked and proven

### RC-1 — the script omitted `X-IIPS-Trace-Version` (cause of both 400s). **Proven.**

`src/providers/dhan/dhan_market_data_http.ts:664-668`:

```js
const traceExtraction = extractTraceContext(req);
if (traceExtraction && !traceExtraction.ok) {
  sendError(res, 400, 'CONTRACT_MISMATCH', 'trace version mismatch or invalid actionId');
  return;                                   // ← before the service, adapter and vendor
}
```

`extractTraceContext` (`:283`) returns `null` only when **neither** trace header is present. A
request carrying `X-IIPS-Action-Id` alone is **present but incomplete**, so it falls through to
`validateTraceHeaders` (`dhan_trace.ts:75`) which returns `MISSING_HEADERS` → **400
`CONTRACT_MISMATCH`**.

`Invoke-W17E4-Thyrocare.ps1` sent:

```powershell
'X-IIPS-Action-Id' = $correlationId      # ← and nothing else
```

The pre-existing `Invoke-W17E4-Attempt3.ps1:311-312` sends **both** headers, and its comment says
so explicitly. The defect was introduced when the target parameterisation was added, by
transcribing only one of the two headers.

**Reproduced** (real daemon HTTP server, injected transport that counts invocations):

| Request headers | HTTP | Body | Service reached |
|---|---|---|---|
| `X-IIPS-Action-Id` only (THYROCARE, the shipped script) | **400** | `{"error":{"code":"CONTRACT_MISMATCH","message":"trace version mismatch or invalid actionId"}}` | **no** |
| `X-IIPS-Action-Id` only (INFY_CONTROL, the shipped script) | **400** | same | **no** |
| Both headers | not 400 | reaches service | **yes** |

This single defect explains facts 1, 2, 4 and 5 completely. Both targets failed identically
because the header set is identical for both — it is not an instrument-specific failure.

### RC-2 — the script discarded the daemon's diagnostic body. **Proven.**

`Invoke-W17E4-Thyrocare.ps1` step 06 read the error body with Windows PowerShell 5.1
syntax only:

```powershell
$reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
```

On PowerShell 7 the response object exposes `Content.ReadAsStringAsync()` instead, so this threw,
was swallowed by `catch { }`, and the record was written with `bodyBytes: 0` and every failure
field `null`. The information needed to diagnose RC-1 in minutes was present on the wire and was
thrown away by the client.

### RC-3 — `VL-WIRE-02` asserted a hardcoded Infosys identity. **Proven.**

`w17-validate.mjs`:

```js
sentBody.companyId === 'EQ_INFY_IN' && sentBody.exchangeSegment === 'NSE_EQ'
```

The gate's *message* was "Requested identity matches the governed Infosys NSE_EQ listing". One
execution's instrument had been encoded as the platform contract, so a **correctly identified**
Thyrocare request failed — and reported the opposite of what had happened. This is a governance
defect, not a data defect: the underlying instrument master was right (see §3).

### RC-4 — `$env:$TokenEnv` / `$env:$CaptureEnv` are invalid PowerShell. **Proven.**

```powershell
$token = [string] $env:$TokenEnv      # the env: drive takes a literal leaf name, not a variable
```

This evaluates to `$null`, so the script aborts with "transport token missing" on a host where the
credential is present. The operator worked around it locally (§2.4 of the execution report) — the
workaround was correct, and the defect is now fixed in the authoritative script.

### RC-5 — the preflight validated a different identity set from the one the script sends.
**Proven by absence.**

`PF-ID-00..05` all read `target-identity.json`'s legacy `target` block, which is **INFY**. The
parameterised script sends **THYROCARE** as its primary target and that identity was gated by
**nothing**. This is why 29 structural PASSes coexisted with an execution that would have been
rejected had identity been the problem. (It was not the problem here, but the gate gap is real.)

### RC-6 — the observation could not be traced to its own identity or commit. **Proven.**

`repositoryHead` was the literal `'UNRECORDED'`, and `request` carried no `identity` block. The
record therefore cannot, by itself, prove what it sent or which code produced it.

### Explicitly **not** causes

| Hypothesis | Verdict | Why |
|---|---|---|
| Thyrocare identity / scrip master wrong | **Disproved** | Registry resolves `EQ_THYROCARE_IN`→`INE594H01019`→`17032`, symbol `THYROCARE TECH LTD`; INFY→`1594`. Cross-pairings fail closed. |
| `17032` belongs to another instrument | **Disproved** | The scrip master carries `17032,INE594H01019` and INFY as `1594,INE009A01021`. |
| Calendar `.7` lacks the 2025 window | **Disproved** | `.7` carries 2025-11-14…2025-12-12: 29 NSE rows, 21 OPEN, `DATED_REPORT_ARTIFACT`. |
| Calendar config caused the failure | **Disproved** | The calendar is consulted **after** a successful response, for freshness attribution (`dhan_historical_adapter.ts:216-243`). It is never read on the request path, so it cannot produce a 400. |
| `expiryCode` / `interval` body is wrong | **Not reached** | The adapter builds the vendor body only after the boundary admits the request. |
| Credential resolution failed | **Not reached** | Observed at startup and proven by the quote probe. |
| Vendor rejected the requests | **Disproved** | No vendor status, no capture, 6–50 ms, and the diagnostic body was lost client-side. |
| Daemon capture seam broken for historical | **Unproven — no evidence either way** | No historical request has ever reached the transport. This must not be assumed to work; see §6. |

---

## 3. Identity lineage (verified, unchanged)

```
evidence/dhan-p7/source/api-scrip-master-detailed.csv
  17032, INE594H01019, NSE_EQ, EQ, "THYROCARE TECH LTD"   (BSE 539871)
   1594, INE009A01021, NSE_EQ, EQ, "INFOSYS LIMITED"      (BSE 500209)
        ↓
evidence/dhan-p7/qualification-manifest.json  (disposition QUALIFIED)
        ↓
loadGovernedP7InstrumentRegistry()  → DhanInstrumentRegistry
        ↓
resolveSecurity(companyId, segment, isin)  →  mapping.dhanSecurityId  (17032 / 1594)
        ↓
buildDhanHistoricalRequestBody()  →  {"securityId":"17032","exchangeSegment":"NSE_EQ",
                                      "instrument":"EQUITY","expiryCode":0,
                                      "fromDate":"2025-11-14","toDate":"2025-12-13"}
```

No link in this chain required a change. The chain is now also gated by `PF-ID-06/07/08`.

---

## 4. What was changed

| File | Change |
|---|---|
| `evidence/…/scripts/thyrocare/Invoke-W17E4-Thyrocare.ps1` | **RC-1** send both trace headers · **RC-2** read both error-response shapes, record `bodyCaptureMethod`, `transportError`, `failureCode/Message/Origin` (`DAEMON_PRE_EGRESS` vs `VENDOR_RESPONSE`) · **RC-4** `[Environment]::GetEnvironmentVariable` · **RC-6** real `repositoryHead`, `request.identity` block · plus a pre-send companyId↔ISIN pairing check |
| `evidence/…/scripts/w17-validate.mjs` | **RC-3** `VL-WIRE-02` now asserts sent-vs-recorded identity consistency via a tested helper; no hardcoded company |
| `evidence/…/scripts/w17-common.mjs` | new exported `evaluateSentIdentity()` so the gate itself is regression-testable |
| `evidence/…/scripts/w17-preflight.mjs` | **RC-5** `PF-ID-06` every declared target is gated · `PF-ID-07` each resolves to the declared vendor id · `PF-ID-08` no ISIN claimed by two companies |
| `evidence/dhan-w17-e4/request-manifest.json` | `o3ThyrocareTarget.executionRecord` records the consumed requests, correlation ids, root cause and consequences; O3 `recordStatus` → `EXECUTED_FAILED_PRE_EGRESS` |
| `tests/w17_e4_o3_execution_defects.test.ts` | **new**, 26 assertions, including a live daemon reproducing the 400 |
| `tests/dhan_w17_preparation_package.test.ts` | revalidation fixture gains `request.identity` (required by the corrected gate) |

Deliberately **not** changed: the instrument master, the P7 manifest, any calendar snapshot, the
DTO/`expiryCode` correction from `11012c2`, the quote-path capture writer, and any validation rule
that could be "passed" by weakening it.

---

## 5. Verification

```
w17-preflight.mjs --no-daemon   →  exit 0, pass=29 fail=0 blocked=6   (PF-ID-06/07/08 green)
w17-thyrocare-compare.mjs --selftest  →  PASS, 12 assertions
```

| Suite | Result |
|---|---|
| `w17_e4_o3_execution_defects` (new) | 26 / 0 |
| `w17_e4_o3_thyrocare_execution` | 34 / 0 |
| `dhan_w17_preparation_package` | 68 / 0 |
| `dhan_w17_attempt3_acceptance` | 17 / 0 |
| `dhan_w17_traded_session_evidence` | 50 / 0 |
| `dhan_w17_freshness_projection_shape` | 6 / 0 |
| `w06_calendar_regrade` | 20 / 0 |
| `w17_e4_o3_adjustment` | 22 / 0 |
| `w22_nse_1204_coverage` | 10 / 0 |
| `w17_e4_attempt3_completeness` | 9 / 0 |
| `w17_e4_daily_bar_freshness` | 24 / 0 |
| `dhan_w24_http_safeguards` | 8 / 0 |
| `dhan_w24_identifiers_and_ring` | 12 / 0 |
| `dhan_w24_failure_and_interaction` | 5 / 0 |

**311 assertions, 0 failures.**

---

## 6. Artifact disposition

| Artifact | Status |
|---|---|
| `…o3-thyrocare\THYROCARE\LIVE_REQUEST_ATTEMPTED.txt` | **CONSUMED — permanently failed.** Never delete; it is the record of the consumed authorisation. |
| `…o3-thyrocare\INFY_CONTROL\LIVE_REQUEST_ATTEMPTED.txt` | **CONSUMED — permanently failed.** |
| `…\THYROCARE\observations\observation-1D-2026-12-04T05-43-52-238Z.json` | **valid as an artifact, failed as evidence.** Retain unmodified. |
| `…\INFY_CONTROL\observations\observation-1D-2026-12-04T05-51-03-182Z.json` | **valid as an artifact, failed as evidence.** Retain unmodified. |
| `…\THYROCARE\revalidation\validation-revalidated-…json` | **SUPERSEDED** — its `VL-WIRE-02` FAIL was produced by RC-3 and is now known to be a false finding. Do not cite. |
| `…\comparison\comparison-2026-12-04T05-54-29-610Z.json` | **VALID and final for this run**: `INDETERMINATE`, 0 of 21 bars. Correct on empty input. |
| `raw-exchange-local-b1ee1670-…-e1.json` (quote probe) | **VALID for the quote path only.** Proves egress and capture writing. Not historical evidence. |
| Calendar `.7`, P7 manifest, instrument master | **unchanged, still valid.** |
| `request-manifest.json` `candidateWindow`, `requestAuthorization` | **unchanged.** The 2026 window authorisation was never exercised. |

**No historical evidence was produced.** The vendor was never asked anything historical.

---

## 7. Next attempt — prerequisites

This is **not** authorised by this document. It requires a fresh operator authorisation because
the two historical requests have been consumed.

1. **Code.** A HEAD containing RC-1…RC-6. Verify `PF-ID-06/07/08` are green.
2. **Fresh package root.** The existing one is consumed by design:
   `-PackageRoot H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4-o3-thyrocare-r2`.
   Do **not** delete the old markers.
3. **A pre-send proof of the trace contract** — new gate `PF-TRACE-01` verifies the script sends
   both headers before a request is authorised. Without it there is no reason to believe the next
   run will behave differently.
4. **Explicit acceptance that historical capture is unproven.** No historical request has ever
   reached the transport. §4.5 of the previous runbook assumes the seam works by analogy to
   `/marketfeed/quote`; that is an assumption, not evidence. The first successful historical
   response must be treated as the proof, and its capture join checked before any candle claim.

---

## 7a. Request budget and authorisation — read before anything else

**Every vendor request costs a slot, whatever route it uses.** There are three, not two.

| # | Request | Route | Evidence it produces | Required authorisation |
|---|---|---|---|---|
| 1 | Capture proof probe | `POST /v1/quotes` | proves the capture writer for the **quote** path only | **its own separate authorisation** — it is *not* covered by a historical authorisation |
| 2 | THYROCARE historical | `POST /v1/historical` | the primary O3 evidence | historical authorisation, slot 1 of 2 |
| 3 | INFY_CONTROL historical | `POST /v1/historical` | attribution control | historical authorisation, slot 2 of 2 |

**Authorisation must state the total explicitly**, e.g. *"authorise 3 vendor requests: 1 quote
capture proof, 2 historical"* — or *"authorise 2 historical requests, quote proof not
authorised"*, in which case **skip Step 5** and accept that historical capture is unproven until
the first historical response is inspected.

The daemon's `requestCounters.vendorRequestsTotal` counter is the independent check. Record it
before the run and after each step; the delta must equal the table above. A delta larger than
authorised is a governance failure, not a retry.

**Optional Step 5, and what skipping it costs.** `/marketfeed/quote` capture working does **not**
prove historical capture works: the two routes share the writer but not the route adapter. If
Step 5 is skipped, the first historical response itself becomes the test — and if that capture is
missing, the run yields no auditable evidence.

**If a historical request succeeds but is not captured, do not re-send it.** Capture is a property
of an exchange that already happened; a repeat is a new request with no better chance of being
captured, and it consumes a slot that would have to be authorised. The script now exits **5** in
that case rather than reporting success.

---

## 7b. Exit codes from Invoke-W17E4-Thyrocare.ps1

| Code | Meaning | Operator response |
|---|---|---|
| `0` | request succeeded **and** its capture joined | proceed |
| `2` | pre-send guard failed (body, identity pairing, token, daemon health) | fix; nothing was sent |
| `3` | package already consumed (marker present) | use a fresh `-PackageRoot`; never delete the marker |
| `4` | request failed (any daemon/vendor failure) | read `failureCode` + `failureOrigin`; do not retry |
| `5` | request succeeded but **no capture joined** | stop; candles are not auditable; do not re-send |

---

## 8. Operator procedure (one command at a time)

> Run only after a fresh authorisation and only on a HEAD containing the RC fixes.
> **Stop at the first deviation.** Do not retry, do not re-run a package, do not delete a marker.

### Step 1 — sync and build

```powershell
cd H:\IIPS\iips-production-market-data
git fetch origin
git log --oneline -1
```
**Expect:** the HEAD named in the authorisation. **Stop if** it differs.

```powershell
.\windows-setup\07-Prepare-DepthCapture.ps1 -Build
```
**Expect:** `BUILD PASS`.

### Step 2 — structural preflight

```powershell
node .\evidence\dhan-w17-e4\scripts\w17-preflight.mjs --no-daemon
```
**Expect:** `pass=29 fail=0 blocked=6`, exit 0, and these three lines green:
`PF-ID-06`, `PF-ID-07`, `PF-ID-08`.
**Stop if** any `PF-ID-*` fails — the identity chain the live route uses is inconsistent.

### Step 3 — prove the script's trace contract before spending anything

```powershell
Select-String -Path .\evidence\dhan-w17-e4\scripts\thyrocare\Invoke-W17E4-Thyrocare.ps1 -Pattern "X-IIPS-Trace-Version"
```
**Expect:** exactly one match, in the `$headers` block.
**Stop if** zero matches — that is RC-1 and the run will 400 before egress.

### Step 4 — environment and daemon

```powershell
.\windows-setup\06-Stop-IipsServers.ps1
```

```powershell
.\windows-setup\03-Start-IipsServers.ps1 -StartMarketDataDaemon
```
**Expect:** daemon listener on 8791, health HTTP 200.
**Stop if** the daemon does not report the environment it was started with — it inherits its
start-time environment, and a value set in this shell afterwards proves nothing about it.

### Step 5 — OPTIONAL: confirm capture wiring (1 vendor request, separately authorised)

> **This step spends a real vendor request.** It uses the quote route (`/marketfeed/quote`,
> `EQ_INFY_IN` / `1594`). It is **not** a historical request and is **not** covered by a
> historical authorisation. Run it only if the authorisation names it.
>
> **Skipping it is a valid choice.** You lose early warning on the capture writer; you do not
> lose a request slot. If you skip, treat the first historical response as the capture test.

```powershell
.\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-DaemonCaptureConfig.ps1 -Execute
```
**Expect:** `PROVEN`, a vendor 200, one capture file, and `vendorRequestsTotal` +1.
**Exit 3 = `CAPTURE_UNPROVABLE_BY_THIS_DAEMON`** — no vendor egress is enabled; fix that before
spending anything further.

**Then delete the probe capture** (it is a test artifact; leaving it makes the historical run's
"new captures" count off by one):
```powershell
Get-ChildItem .\evidence\dhan-w17-e4\observations\raw-exchanges\raw-exchange-local-*.json | Remove-Item -WhatIf
```
Re-run without `-WhatIf` once the list is what you expect.

**Stop if** not `PROVEN` and you did not deliberately skip this step.

### Step 6 — dry runs (no egress, nothing written)

```powershell
$S = ".\evidence\dhan-w17-e4\scripts\thyrocare\Invoke-W17E4-Thyrocare.ps1"
$P = "H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4-o3-thyrocare-r2"
```

> **`-PackageRoot` is mandatory in every invocation below, and it is not optional hygiene.**
> The script's *default* is the consumed `…\dhan-w17-e4-o3-thyrocare` package. Omitting the flag
> would target a directory whose `LIVE_REQUEST_ATTEMPTED.txt` already exists, and the script would
> exit 3 without sending — which is the safest possible failure, but it wastes a full run.
> Never delete or move the old package to make the default work.

Confirm the fresh root is empty and distinct before proceeding:
```powershell
Test-Path "$P\THYROCARE\LIVE_REQUEST_ATTEMPTED.txt"
```
**Expect:** `False`. **Stop if `True`** — you are pointing at a consumed package.

```powershell
powershell -ExecutionPolicy Bypass -File $S -Target THYROCARE -PackageRoot $P
```
**Expect:** `body: {…"EQ_THYROCARE_IN"…"INE594H01019"…}`, `caller window : 2025-11-14 .. 2025-12-12`,
`vendor bound : toDate=2025-12-13`, `identity pairing consistent`, `no marker present`, `DRY RUN`.

```powershell
powershell -ExecutionPolicy Bypass -File $S -Target INFY_CONTROL -PackageRoot $P
```
**Expect:** the same, with `EQ_INFY_IN` / `INE009A01021`.

### Step 7 — the first historical request

```powershell
powershell -ExecutionPolicy Bypass -File $S -Target THYROCARE -PackageRoot $P -Execute
```
**Expect:** `HTTP 200`, `correlationId: <uuid>`, `captures matching <uuid>: 1`,
`evidenceStatus: CAPTURE_JOINED_WITH_CANDLES`, `returnedCandleCount` near 21, exit **0**.
**Stop conditions — do not proceed to step 8:**
- `HTTP 400 CONTRACT_MISMATCH` → RC-1 regressed; the header block is wrong.
- `HTTP 400` with any other code → read `failureCode` and `failureMessage` from the observation;
  they are now recorded. That is schema feedback, not an availability finding.
- `HTTP 502` with `vendorHttpStatus` → the vendor rejected it; the vendor status is now preserved.
- `exit 5` / `NO_CAPTURE_JOINED` → the request succeeded but the exchange was not captured.
  The candles are **not** auditable evidence. The record now says so itself
  (`candleClaimIsAuditable: false`). **Do not re-send the request.** Stop and report: this is a
  capture-seam defect on the historical route, which the quote probe cannot rule out.

### Step 8 — the control request

Only if step 7 produced a joined capture.

```powershell
powershell -ExecutionPolicy Bypass -File $S -Target INFY_CONTROL -PackageRoot $P -Execute
```

### Step 9 — compare

```powershell
node .\evidence\dhan-w17-e4\scripts\thyrocare\w17-thyrocare-compare.mjs --selftest
```
**Expect:** `PASS - 12 assertions`.

```powershell
node .\evidence\dhan-w17-e4\scripts\thyrocare\w17-thyrocare-compare.mjs `
  --observation (Get-ChildItem "$P\THYROCARE\observations\observation-1D-*.json" | Select-Object -Last 1).FullName `
  --control     (Get-ChildItem "$P\INFY_CONTROL\observations\observation-1D-*.json" | Select-Object -Last 1).FullName `
  --out         "$P\comparison"
```
**Expect:** `bars returned : N of 21`, then `VENDOR_SERVES_RAW`, `VENDOR_SERVES_ADJUSTED` or
`INDETERMINATE`. `disposition` stays `NOT_VENDOR_QUALIFIED` on every path.

**Precondition — check first:**
```powershell
(Get-Content (Get-ChildItem "$P\THYROCARE\observations\observation-1D-*.json" | Select-Object -Last 1).FullName -Raw | ConvertFrom-Json).candleClaimIsAuditable
```
**Expect:** `True`. **Stop if `False`** — the comparison output is not evidence and must not be
cited, however complete the series looks.

### Step 10 — offline revalidation

```powershell
node .\evidence\dhan-w17-e4\scripts\w17-revalidate.mjs `
  --observation (Get-ChildItem "$P\THYROCARE\observations\observation-1D-*.json" | Select-Object -Last 1).FullName `
  --raw-capture-dir .\evidence\dhan-w17-e4\observations\raw-exchanges `
  --out "$P\THYROCARE\revalidation"
```
**Expect:** `VL-WIRE-02` PASS (sent identity equals recorded identity) and `VL-RAW-01` PASS.
**Stop if** `VL-RAW-01` is BLOCKED — the capture is not joinable and the run is not auditable.

---

*Nothing in this document authorises a vendor request. Both historical slots are consumed; the
disposition remains `NOT_VENDOR_QUALIFIED`.*
