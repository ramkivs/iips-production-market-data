# W-17 E4 — Attempt 3 Historical Diagnostic · Corrected Execution Runbook

**Status: READY FOR USER EXECUTION — subject to the two prerequisites in §0.**
**Prepared:** 2026-12-03 · **Repository:** `ramkivs/iips-production-market-data` @ `06e2ce1` (verified)
**Requires:** explicit live-request authorisation (§0, P2). **This document issues no request.**

> **What attempt 3 is for.** Attempt 2 proved the historical request/response contract works
> (HTTP 200, 2 candles, `semanticStatus: PASS`) but lost its raw vendor capture, leaving
> `VL-RAW-01` BLOCKED and the overall status `INCOMPLETE`. Attempt 3 re-runs the **same,
> already-successful** request with the capture path genuinely armed, so the vendor's literal
> bytes can be joined to the observation and digest-verified.
>
> **What it is not.** It is not a new date-range experiment, and it does not by itself
> qualify W-17.

---

## 0. Prerequisites — all three must be true before §5

| | Prerequisite | How it is discharged |
|---|---|---|
| **P0** | The daemon has a **trading calendar covering 2026-11-26 and 2026-11-27** | `IIPS_TRADING_CALENDAR_PATH` set before start; §4.5 `calendarMode` = `SESSION_CALENDAR_CONFIGURED` |
| **P1** | The daemon writes raw captures, and writes them to the directory the validator reads | §4.5 returns `PROVEN` |
| **P2** | The user explicitly authorises the vendor request(s) | Your instruction. The two previous authorisations are spent. §4.5 `-Execute` and §4.7 each spend one. |
| **P3** | The host clock is synchronised within a few ms of a reference | `w32tm /stripchart` mean offset within a few ms; §4.5b |

If any is false, stop. Attempt 3 without P1 reproduces attempt 2 exactly — a second
`INCOMPLETE` and a wasted vendor request. Attempt 3 without P0 can still produce a valid
**wire** observation, but it cannot be *attributed to a session*, and the distinguishing
2026-11-28 request (§4.7) loses its calendar basis.

> **P0 is new, added 2026-12-03.** It was missing from the first published version of this
> runbook and is a real gap: the repository holds three calendar snapshots whose NSE coverage
> ends on different dates, and the daemon reads whichever one `IIPS_TRADING_CALENDAR_PATH`
> names **once at startup**. A missing row evaluates to `MISSING_COVERAGE`, never "closed".

---

## 1. Review findings — what was wrong with the draft runbook

The draft could not have been executed safely. Ten defects, in descending severity.

| # | Defect | Why it matters | Correction |
|---|---|---|---|
| **F1** | It invoked `w17-execute.mjs` for attempt 3 | **Blocking.** That script takes its window from `request-manifest.json` (`2026-12-02..2026-12-04`) and `EX-GATE-04` hard-asserts it (`w17-execute.mjs:127–134`). A verified dry run emits `"fromDate":"2026-12-02","toDate":"2026-12-04"`. It **cannot** produce attempt 3's `2026-11-26..2026-11-27`. | Purpose-written script (§3), reproducing the same envelope contract without mutating the merged manifest |
| **F2** | Capture was "configured" by exporting the variable in the operator's PowerShell window | Necessary but **not sufficient**, and not verifiable by inspection. Attempt 2 failed exactly this way. | Empirical preflight (§4) that proves the daemon *writes* a capture |
| **F3** | Daemon was assumed to "maybe" overwrite the environment | Unfounded. `Start-IipsService` uses `Set-Item Env:\` on the **caller's** block (`Iips-Common.ps1:922`), then `CreateProcessW` with `lpEnvironment = IntPtr.Zero` (`:884`) — NULL ⇒ inherit. Inheritance is real, but undocumented in the runbook and unproven by it. | §2 states the mechanism with line references; §4 proves the effect |
| **F4** | A full IIPS restart was prescribed | Unnecessary. `03-Start-IipsServers.ps1` refuses to start the daemon if 8791 is held (`:383–386`) — it never kills what it did not start — so it **cannot** restart the daemon alone. The smallest reliable scope is a **full stop + start with `-StartMarketDataDaemon`**. | §4.2 |
| **F5** | `03-Start-IipsServers.ps1 -StartMarketDataDaemon` alone was implied | It also starts IRR transport (8787) and the Vite frontend (5176) and **waits on both** (`:451`, `:475`, `:485`). If IRR is unhealthy the script fails and rolls the daemon back. | Stated as a precondition, not a side effect |
| **F6** | The capture directory was not tied to the validator's read path | `w17-revalidate.mjs` reads `--raw-capture-dir` verbatim. A capture written anywhere else is never joined. | Both scripts take one `$CaptureDir`; §4 checks the two agree |
| **F7** | Validation output was to reuse the W-17 package `validation/` directory | Mixes attempt-3 output into merged evidence. | Writes to the attempt-3 package (§6) |
| **F8** | The trace header contract was unstated | `X-IIPS-Trace-Version: 1` **and** `X-IIPS-Action-Id: <uuid v4 lowercase>` are both required. Supplying one yields `400 CONTRACT_MISMATCH / MISSING_HEADERS`, and no capture correlation. | §3 script emits both |
| **F9** | "Dry run" was not clearly separated from the live path | Risk of an accidental request. | `-DryRun` is the **default**; `-Execute` must be passed explicitly |
| **F10** | Output paths were described, not pinned | Preflight had no way to distinguish attempt-3 output from attempt-2 | Every path is an explicit script parameter with a fixed default |

**Verified correct in the draft** (retained): caller window `2026-11-26..2026-11-27`, vendor
bound `2026-11-28`, endpoint `http://127.0.0.1:8791/v1/historical`, identity
`EQ_INFY_IN`/`NSE_EQ`/`INE009A01021`/`1594`/`EQUITY`, interval `1D`.

---

## 2. How the daemon inherits `IIPS_DHAN_HTTP_CAPTURE_PATH`

Verified from source, not assumed.

1. `03-Start-IipsServers.ps1:388–396` builds `$daemonEnv` containing **only** `NODE_ENV`,
   `IIPS_MARKET_DATA_DAEMON_HOST`, `IIPS_MARKET_DATA_DAEMON_PORT`,
   `IIPS_MARKET_DATA_TRANSPORT_TOKEN`. The source comment at `:388–392` states explicitly
   that everything else — *"including any `IIPS_DHAN_*` capture switch"* — is **inherited
   from the session that launched the script**, and that capture variables are deliberately
   *not* copied into the hashtable so a missing operator variable cannot be masked.
2. `Start-IipsService` (`Iips-Common.ps1:922`) applies that hashtable with
   `Set-Item -Path "Env:\$k"`. This mutates the **calling PowerShell process's** environment.
3. It then calls `Start-IipsNativeDetachedProcess` (`:948`), which invokes
   `CreateProcessW(..., lpEnvironment: IntPtr.Zero, ...)` (`Iips-Common.ps1:884`).
   **`NULL` means the child inherits the parent's environment block.**
4. Therefore the daemon receives its four injected variables **plus every variable set in
   the PowerShell session that ran the script** — including `IIPS_DHAN_HTTP_CAPTURE_PATH`.

**Consequences, and the trap:**

- The variable must be set in the **same window** that runs `03-Start-IipsServers.ps1`,
  **before** that script runs.
- `Set-Item Env:\` persists in that window after the script exits. A later window inherits
  nothing — it starts from the machine/user defaults.
- **The daemon reads the variable at call time**, not at startup
  (`resolveHttpCapturePath(runtimeEnv)` inside the capture seam, `dhan_api_client.ts:807`).
  So it is genuinely **not** sufficient to print the variable in your window, and genuinely
  **not** possible to infer the daemon's value by inspection. It must be proven behaviourally.
- If the variable is unset in the daemon, capture is **inert by design** and never fails a
  call (`:810`). The request still returns 200. That is precisely how attempt 2 lost its
  capture.

> **Do not attempt to read another process's environment block.** PowerShell 5.1 has no
> reliable native mechanism, and `ReadProcessMemory` pointer-walking needs elevation and
> yields wrong answers on 64-bit. §4 proves the *property that matters* — that the daemon
> writes a capture — which no environment read can substitute for.

---

## 3. Files you need

Two scripts accompany this runbook. **Both are supplied complete.** Save them at the paths
below so the defaults resolve; both are parameters if you prefer another location.

| Script | Save to | Purpose | Vendor egress |
|---|---|---|---|
| `Invoke-W17E4-Attempt3.ps1` | `H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\scripts\attempt3\` | Issues the single request, writes the observation | **Yes, once, under `-Execute`** |
| `Test-W17E4-DaemonCaptureConfig.ps1` | same directory | Proves the daemon writes captures | **None** |

They live in the repository because they are part of the W-17 E4 evidence package and should
be reviewable. Copy them to `%USERPROFILE%\Downloads` if you would rather run them outside
the checkout — neither has any dependency on its own location.

**Neither script calls Dhan directly.** All traffic goes to `127.0.0.1:8791`; the daemon
alone reaches the vendor.

---

## 4. Execution

> **Every step states: where to run it · whether it changes state · expected output · what to
> do if it does not match.** Run all steps in **Windows PowerShell 5.1** (`powershell.exe`),
> not `pwsh` — the startup scripts are `#Requires -Version 5.1`.

### 4.1 Verify the checkout

**Where:** any PowerShell window.
**Changes:** nothing.

```powershell
cd H:\IIPS\iips-production-market-data
git rev-parse --short HEAD
git status --porcelain
```

**Expected**

```
06e2ce1
```
…and **no output** from `git status --porcelain`.

**If not:** if the commit differs, confirm it contains the PR #239 remediation
(`git log --oneline -1 -- evidence/dhan-w17-e4/scripts/w17-validate.mjs` should show
`490cbdd`). If the tree is dirty, resolve it before proceeding — attempt 3 must not run
against a modified validator.

### 4.2 Stop the running stack

**Where:** `H:\IIPS\iips-production-market-data\windows-setup`.
**Changes:** terminates IIPS processes; releases ports 8787, 5176, 5174, **8791**.

```powershell
cd H:\IIPS\iips-production-market-data\windows-setup
powershell -ExecutionPolicy Bypass -File .\06-Stop-IipsServers.ps1
```

**Expected**

```
  ports released      : 4 / 4
```

**If not:** a port is still held. The script only terminates processes it can attribute to
an IIPS repository root (`06-Stop…:193–198`); anything else is reported `PRESERVE`. Inspect
with `Get-NetTCPConnection -LocalPort 8791 -State Listen` and resolve manually. **Do not**
`taskkill /F` an unidentified PID.

### 4.3 Prepare the build

**Where:** `windows-setup`.
**Changes:** rebuilds `dist\` inside the IPD checkout.

```powershell
powershell -ExecutionPolicy Bypass -File .\07-Prepare-DepthCapture.ps1 -Build
```

`03-Start-IipsServers.ps1` refuses a missing `dist\src\providers\dhan\dhan_local_daemon.js`
(`:374–377`), so this is the sanctioned build step. You may substitute
`npm.cmd run build:tsc` in the IPD root; the full `npm.cmd run build` also works but takes
considerably longer.

**Expected:** the script reports the compiled module present and exits 0.

**If not:** fix the build before continuing. A daemon built from an earlier commit would
answer with the previous implementation and look healthy.

### 4.4 Set the environment and start the daemon — **the critical step**

**Where:** `windows-setup`, **in the same window**, in this order.
**Changes:** sets two session variables; starts the stack; leaves 8791 listening.

```powershell
$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN = '<your transport token>'
$env:IIPS_DHAN_HTTP_CAPTURE_PATH = 'H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\observations\raw-exchanges'
$env:IIPS_TRADING_CALENDAR_PATH = 'H:\IIPS\iips-production-market-data\calendars\ipd-equity-2026.v2026-12-01.5.json'

powershell -ExecutionPolicy Bypass -File .\03-Start-IipsServers.ps1 -StartMarketDataDaemon
```

**Why all three, in this window.** The daemon inherits this session's environment (§2). Setting
any of them after the start, or in a different window, means the daemon does not see it.

**Which calendar.** Coverage differs by snapshot, and only the coverage matters here:

| Snapshot | NSE coverage ends | 2026-11-26 | 2026-11-27 |
|---|---|---|---|
| `…v2026-11-26.3.json` | 2026-11-26 | `OPEN` | **no row → `MISSING_COVERAGE`** |
| `…v2026-11-27.4.json` | 2026-11-27 | `OPEN` | `OPEN` |
| `…v2026-12-01.5.json` | 2026-12-04 | `OPEN` | `OPEN` ← recommended |

`.5` is recommended only because it is the current head and also covers the vendor-exclusive
`2026-11-28` discriminator. **`.3` is insufficient** and would make 2026-11-27 attribute as
missing coverage. If `IIPS_TRADING_CALENDAR_PATH` is unset the daemon does not guess: it runs
`LEGACY_ELAPSED_UNQUALIFIED`, which §4.5 flags as a failure.

**Why no `-StartIpdShell`/`-StartIpdIpc`.** Not needed for a historical request. Smaller
surface, fewer failure modes.

**What this unavoidably also starts:** IRR transport (8787) and the Vite frontend (5176). The
script waits on both (`:451`, `:475`, `:485`) and **rolls the daemon back** if either fails.
That is a precondition, not an incidental cost — see §7 for what to do if IRR is unhealthy.

**Expected** (abridged; the run ends with a PASS banner)

```
==> 03b-market-data  Starting the IPD market-data daemon (owned by this run)
  [OK]  market-data daemon entrypoint present: H:\IIPS\...\dist\src\providers\dhan\dhan_local_daemon.js
  [OK]  market-data daemon bound loopback-only: 127.0.0.1:8791
  [OK]  market-data daemon health -> 200
  [OK]  listener ownership verified: port 8791 -> PID <n>
  [OK]  PID manifest: H:\IIPS\logs\iips-pids-<stamp>.json
```

**Note the daemon PID.** You will confirm it is unchanged after the preflight.

**If not:**
- `port 8791 is already held by PID …` → the daemon was not stopped. Return to §4.2.
- `IIPS_MARKET_DATA_TRANSPORT_TOKEN is not set in this session` → set it before running the script.
- `did not become ready` → inspect `H:\IIPS\logs\services-<stamp>\ipd-market-data-daemon.err.log`.
- Exit 3/4 → the same log holds the reason; the script prints its tail on failure.

### 4.5 **Preflight** — prove the daemon writes captures

> **Corrected 2026-12-03 after the first real Windows execution.** The first published
> version of this section was wrong in a way that could not work. It is replaced in full
> below. If you already ran the old §4.5 and got `NOT_PROVEN`, that result was a false
> negative produced by the tool, not a finding about your daemon.

**Where:** the IPD repo root. **Do this before any live request.**
**Changes:** none to evidence; writes one throwaway test capture.
**Vendor egress:** **none** for the default run; **exactly one** request for `-Execute`.

```powershell
cd H:\IIPS\iips-production-market-data
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-DaemonCaptureConfig.ps1
```

The default (no `-Execute`) runs read-only checks and always ends `NOT_PROVEN` — by design,
because nothing has been proven yet. It now also prints the daemon's own `vendorEgressMode`,
which decides whether a proof is even possible.

```powershell
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-DaemonCaptureConfig.ps1 -Execute
```

**Why the old version could not work.** It proved capture with
`POST /v1/connection/verify {"mode":"LOCAL_ONLY"}`. That mode returns before any HTTP call:

```ts
// src/providers/dhan/dhan_api_client.ts:1218
if (options?.localOnly === true || probeInstrument === null) {
  this.stateRecorder.recordLocalReadinessVerified();
  return { outcome: 'VERIFIED_LOCAL_ONLY', probeAttempted: false, ... };
}
```

`probeAttempted: false` is enforced by the schema (`dhan_market_data_service.ts:855`), and
`transport.send()` is never reached — so the capture seam, which lives inside that send path,
can never fire. `LOCAL_ONLY` was structurally incapable of proving capture. The same applies to
`PreAccessNoNetworkTransport` (no egress at all) and to a `null` probe instrument.

**What `-Execute` does now.**

1. `GET /v1/diagnostics` — reads `vendorEgressMode` and `requestCounters.vendorRequestsTotal`.
   If the mode is `DISABLED_PRE_ACCESS` the script stops with exit code **3** and says
   `CAPTURE_UNPROVABLE_BY_THIS_DAEMON`. No probe is spent, and this is explicitly **not** a
   statement about `IIPS_DHAN_HTTP_CAPTURE_PATH`.
2. Sends **one** `POST /v1/quotes` with the canonical identity
   `{"companyId":"EQ_INFY_IN","securityId":"ISIN:INE009A01021:EQ","exchangeSegment":"NSE_EQ"}`.
   Any HTTP status is acceptable: the capture is written at the transport seam *before* the
   status is interpreted, and a transport failure is captured too (`dhan_api_client.ts:668`).
3. Re-reads `vendorRequestsTotal` and requires a delta of **exactly 1**.
4. Walks the capture directory for a **file that did not exist before the probe** — not a
   correlation-id search — and checks the captured `pathSuffix` is `/marketfeed/quote` and the
   captured body equals the canonical body the client built. It also requires the credential
   headers to be recorded as redacted.

> **Vendor-egress disclosure.** Step 2 is a real vendor request. It is **not** covered by the
> attempt-3 authorisation and must be authorised and counted separately. Attempt 3's
> historical request is a second, distinct request. If you do not want to spend it, run the
> default form and stop: the runbook stays `NOT READY` at gate P1, which is the honest state.

**Step 03b — calendar configuration, queried on the D01 path.**

> **Corrected 2026-12-03 after the first `-Execute` run.** This step previously read
> `GET /v1/freshness?domain=D02_OHLCV` and treated `NOT_APPLICABLE` as "not a failure". That
> was misleading: `NOT_APPLICABLE` arises from `!lookup?.entry` on the D02 domain, i.e. no
> *historical* observation is retained yet, and it says **nothing** about whether
> `IIPS_TRADING_CALENDAR_PATH` is set. A daemon with no calendar at all produced exactly that
> value, and the gate passed.

The script now queries the quote domain with the probe scope:

```
GET /v1/freshness?domain=D01_QUOTES&companyId=EQ_INFY_IN&exchangeSegment=NSE_EQ
                 &securityId=ISIN:INE009A01021:EQ
```

`D01_QUOTES` derives `calendarMode` from whether a session context exists, not from cache
contents, so it discriminates **on a cold daemon with an empty cache** (verified against the
real `freshnessStatus` function):

| `calendarMode` | Meaning | Gate |
|---|---|---|
| `SESSION_CALENDAR_CONFIGURED` | a calendar is attached to the quote path | pass |
| `LEGACY_ELAPSED_UNQUALIFIED` | **no** calendar configured | **FAIL** (P0) |

**StrictMode and conditional fields — why the first real run failed here.**

`FreshnessStatus` is a *conditional-shape* contract. `dhan_freshness_status.ts:92` spreads
`calendarVersion`, `calendarIssue`, `ageBasis` and `sessionState` **only when a freshness
evaluation actually ran**. On a cold quote cache there is no entry to evaluate, so those keys
are absent from the JSON:

```
cold cache (cacheState MISS):
  calendarMode       : SESSION_CALENDAR_CONFIGURED
  calendarAssessment : NOT_EVALUATED
  calendarVersion    : (absent)
```

The script runs under `Set-StrictMode -Version Latest`, so reading `$fresh.calendarVersion`
where the property does not exist is a **terminating** error, not `$null`. The first
`-ExistingCapture` run read it directly; the resulting property-not-found error aborted the
read and was reported as "the D01 freshness read could not be completed".

The script now probes every optional field through a `Get-OptionalProperty` helper and prints
`(absent - no evaluation ran, so no snapshot identity is exposed)` rather than failing. Only
`calendarMode` is required, because only `calendarMode` is always emitted.

Regression coverage: `tests/dhan_w17_freshness_projection_shape.test.ts` pins the real shape,
including the absence of the four conditional fields on a cold cache.

**Three facts, deliberately kept separate.**

| Fact | Established by §4.5 `03b`? |
|---|---|
| (1) A calendar is **attached** to the D01 quote path | **Yes** — `calendarMode` |
| (2) The calendar **snapshot identity** | **No** — `calendarVersion` is absent without an evaluation, and diagnostics exposes no version |
| (3) **Coverage** of 2026-11-26 / 2026-11-27 | **No** — not exposed by this projection at all |

`SESSION_CALENDAR_CONFIGURED` establishes (1) only. It must never be read as (2) or (3).
`.3` (coverage to 2026-11-26) and `.5` (to 2026-12-04) both report this identical value — the
projection cannot distinguish them, which is asserted in the regression test. Facts (2) and (3)
are confirmed out-of-band from the launching session, and definitively only by the attempt-3
response itself. Confirm the
loaded file out-of-band from the launching session:

```powershell
$env:IIPS_TRADING_CALENDAR_PATH
```

**Expected — PROVEN**

```
== 03-diagnostics
  [OK]      vendorEgressMode   : IPD_SERVER_HTTPS
  [OK]      vendorRequestsTotal: <n>
== 03b-calendar-configuration
  [OK]      calendarMode (D01_QUOTES, probe scope): SESSION_CALENDAR_CONFIGURED
== 04-capture-proof
  [OK]      probe returned HTTP 200
== 05-capture-readback
  [OK]      1 new capture document(s) appeared
            correlationId  : local-<random>
            outcome        : RESPONSE_RECEIVED
            pathSuffix     : /marketfeed/quote
  [OK]      captured path is the quote endpoint this probe targeted
  [OK]      captured WIRE body equals the transformed expected payload
  [OK]      credential headers redacted: access-token
  [OK]      exactly one vendor request was counted for this probe

== VERDICT
  PROVEN — the daemon has vendor egress and writes correlated raw captures.
```

**Local API payload vs upstream wire payload — they are not the same object.**

`/v1/quotes` accepts a *local* payload and the service rebuilds a *wire* payload before any
HTTP call. The capture records the wire form, because that is what the transport was handed
(`dhan_http_capture.ts`: "The exact outbound request body bytes, verbatim").

```
local API payload (what you POST)     : {"companyId":"EQ_INFY_IN",
                                         "securityId":"ISIN:INE009A01021:EQ",
                                         "exchangeSegment":"NSE_EQ"}
upstream wire payload (what is sent)  : {"NSE_EQ":[1594]}
```

`1594` is the governed P7 `dhanSecurityId` for `ISIN:INE009A01021:EQ` on `NSE_EQ`
(`evidence/dhan-p7/qualification-manifest.json`; the BSE listing is `500209` and is correctly
not used). The transform is `DhanApiClient.buildQuoteRequestBody`
(`dhan_api_client.ts:409-424`), which groups by segment and serialises the id as a JSON
integer. The service passes only `{exchangeSegment, dhanSecurityId}` onward
(`dhan_market_data_source.ts:124`); `companyId` and the ISIN never reach the wire.

The assertion compares the captured body to `{"NSE_EQ":[1594]}`, **not** to the local payload.
Comparing across those two layers can never pass, and did produce a second false `NOT_PROVEN`
on 2026-12-03 against a daemon whose capture was correct.

**Re-checking the assertion without a vendor request.** The script takes a readback mode that
sends nothing:

```powershell
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-DaemonCaptureConfig.ps1 `
  -ExistingCapture 'evidence\dhan-w17-e4\observations\raw-exchanges\raw-exchange-local-c56d3857-fa3f-4e14-9ea6-29489de11415-e1.json'
```

Expected: `WIRE-BODY ASSERTION CORRECTED AND CONFIRMED`, exit 0. Readback does **not** prove
capture configuration — it sends nothing — it only shows the assertion now describes what the
capture actually contains.

**What `PROVEN` does and does not mean.** It establishes that the capture writer is armed *in
the daemon process* — not merely that this shell has the variable — that the daemon writes to
the directory the validator reads, that bodies are recorded verbatim, and that credentials are
redacted. It does **not** establish correlation-id round-trip: `/v1/quotes` does not pass the
W-24 actionId to the capture seam, so that capture is keyed `local-<random>`. Only the
historical path threads the actionId (`dhan_market_data_service.ts:1811`), so the join is proven
by the attempt-3 capture itself. It does not confer any vendor qualification: W-17 remains
**NOT VENDOR-QUALIFIED**.

**If `CAPTURE_UNPROVABLE_BY_THIS_DAEMON` (exit 3)** — the daemon has vendor egress disabled.
This is a wiring/credential problem, not a capture problem. Do not proceed. Check
`providerReadiness`, `vaultBackendId` and `credentialResolutionOutcome` in the same payload,
resolve egress per §4.2/§4.4, restart the daemon, and re-run.

**If `NOT_PROVEN` with no new capture file** — the script lists the three indistinguishable
causes (variable absent from the daemon's environment block, different directory value, or a
non-writable directory) and gives you a disk-wide search:

```powershell
Get-ChildItem H:\IIPS -Recurse -Filter 'raw-exchange-*.json' -ErrorAction SilentlyContinue |
  Select-Object FullName, LastWriteTime
```

A file found somewhere else is proof of cause (b) and is a *config* defect, not a capture
defect. No file anywhere, after a restart from a window where the variable is set, is the
attempt-2 failure mode.

**Then remove the test artifact** so the live run starts from a clean baseline. The script
prints the exact paths it created:

```powershell
Remove-Item -LiteralPath 'H:\IIPS\...\raw-exchanges\raw-exchange-local-<random>-e1.json' -WhatIf
```

Drop `-WhatIf` once the printed path is confirmed to be the preflight's own file. Delete
**nothing else** in that directory. If a capture was written but a *check* failed, keep it —
that is evidence of a real defect, not a test artifact.

### 4.5b **Clock check — read the offset before trusting any 502**

**Where:** the IPD repo root, same window. **Changes:** none. **Vendor egress:** none.

```powershell
w32tm /stripchart /computer:time.windows.com /samples:5 /dataonly
```

Mean offset should be within a few milliseconds. Anything beyond ~100 ms explains a
`STALE_DATA_SUPPRESSED` 502 without any further investigation.

**Why this exists.** On 2026-12-03 the daemon's clock lagged the exchange by 729–1728 ms (from
vendor evidence: `last_trade_time` was 729 ms *after* receipt, with `latencyMs` only 271). The
evaluator correctly rejects a vendor timestamp that leads local time
(`freshness_evaluator.ts:115`, `dataTimeMs > evalTimeMs` → `INVALID_OBSERVATION` →
`ageSeconds: Infinity` → suppress), and `dhan_normalizer.ts:319-325` converts suppression into
`STALE_DATA_SUPPRESSED`. The result was a local HTTP 502 on a vendor HTTP 200 whose payload was
entirely valid.

The guard is right; the host clock was wrong. It was resynchronised (W32Time RUNNING, source
`time.windows.com`, resync SUCCESS, stratum 5, five post-sync samples 4.605–14.902 ms, mean
**+8.987 ms**). See
`evidence/dhan-w17-e4/clock-remediation-2026-12-03.json`.

**This mitigation is not a resolution.** A ~9 ms residual still means two independent clocks,
and ordering is not guaranteed at that scale. The 502 is only considered resolved once a
subsequent exchange classifies `GOOD`, which requires a vendor request — and no such request has
been made. Recording the fix is not the same as proving it.

### 4.6 Dry run — confirm the exact request

**Where:** IPD repo root. **Changes:** none. Writes nothing. **Vendor egress:** none.

```powershell
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Invoke-W17E4-Attempt3.ps1
```

**Expected**

```
 MODE: DRY RUN — no request, no files written
== 02-request
            endpoint      : POST http://127.0.0.1:8791/v1/historical
            body          : {"companyId":"EQ_INFY_IN","exchangeSegment":"NSE_EQ","isin":"INE009A01021","interval":"1D","fromDate":"2026-11-26","toDate":"2026-11-27"}
            caller window : 2026-11-26 .. 2026-11-27 (inclusive)
            vendor bound  : toDate=2026-11-28 (exclusive; the daemon derives this)
  [OK]      daemon-bound body matches the authorised attempt-3 body field-for-field
== 03-daemon
  [OK]      listener present: PID <n> (node)
  [OK]      health: HTTP 200
== 05-one-shot
  [OK]      no marker present — this package has not been used

== DRY RUN — nothing sent, nothing written
```

**If not:** a `[FAIL]` stops with an exit code. `listener present` failing means §4.4 did not
complete. `no marker present` failing means the package was already used — **use a fresh
package directory**, never delete the marker.

### 4.7 **The live request** — requires your authorisation

**Where:** IPD repo root. **Changes:** writes the package, the marker, the observation, and
one raw capture. **Vendor egress: exactly one request. No retry, on any outcome.**

```powershell
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Invoke-W17E4-Attempt3.ps1 -Execute
```

**Expected — success with capture**

```
 MODE: LIVE — exactly one request will be issued
  [OK]      marker written: ...\dhan-w17-e4-diagnostic-20261203-attempt3\LIVE_REQUEST_ATTEMPTED.txt
  [OK]      correlationId: <uuid>
== 06-request-sent
  HTTP 200 in <n> ms
            body: {"ok":true,"result":{"candles":[...],"returnedCandleCount":2,...}}
== 08-capture-join
  [OK]      new capture files since this run: 1
  [OK]      captures matching <uuid>: 1
  [OK]      raw exchange captured: raw-exchange-<uuid>-e1.json
```

**Expect `returnedCandleCount: 2`** — attempt 2 returned exactly that for this window.
A different count is not a failure, but it is a different observation and must be recorded
as such.

**If it does not match:**
- `HTTP 400` with `DH-907` → the vendor rejected the window. Record it; do not retry.
- `HTTP 500/502` → the daemon could not complete. Check
  `...\logs\services-<stamp>\ipd-market-data-daemon.err.log`. **Do not retry** — the
  one-shot marker already exists.
- `captures matching <uuid>: 0` → no historical capture was written. §4.5 proved the *quote* path
  captures; only the historical path threads the W-24 actionId, so this is a distinct failure. The
  observation is still
  written; the result will be `INCOMPLETE` again. Do **not** associate any other file.
- `transport failure` → local, not a vendor response. The marker exists; a new attempt needs
  a new package.

### 4.8 Offline revalidation

**Where:** IPD repo root. **Changes:** writes one validation file. **Vendor egress:** none.

Substitute the actual observation filename from §4.7.

```powershell
node .\evidence\dhan-w17-e4\scripts\w17-revalidate.mjs `
  --observation "H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4-diagnostic-20261203-attempt3\observations\observation-1D-<stamp>.json" `
  --raw-capture-dir "H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\observations\raw-exchanges" `
  --out "H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4-diagnostic-20261203-attempt3\validation"
```

**Arguments, verified against the merged source:** `--observation` and `--raw-capture-dir` are
required; `--out` defaults to the W-17 package's `validation/` and **must** be overridden
here; `--json-only` is optional. Output is always a fresh
`validation-revalidated-<stamp>.json` — it never overwrites, and never writes to the
observation (digest recorded before and after).

**Expected**

```
  classification: SUCCESS
  semanticStatus: PASS
  overallStatus:  PASS          ← only if the capture was found AND verified
  wire verdict:   PASS
  qualification:  NOT_VENDOR_QUALIFIED

  → PASS (pass=23 fail=0 blocked=0)
```

**With a missing capture** (the attempt-2 outcome):

```
  overallStatus:  INCOMPLETE
  [BLOCKED] VL-RAW-01 — no raw exchange present in ...; the wire is unverifiable offline
  → INCOMPLETE (pass=19 fail=0 blocked=1)
```

**If not:** a `[FAIL]` on `VL-STR-02` would indicate the exchange-local date mapping regressed —
check `git log -1 -- evidence/dhan-w17-e4/scripts/w17-validate.mjs` shows `490cbdd`.

### 4.9 Restore

**Where:** `windows-setup`. Optional but tidy — the daemon retains the capture variable
until restarted.

```powershell
powershell -ExecutionPolicy Bypass -File .\06-Stop-IipsServers.ps1
```

---

## 5. What each result would establish

| Outcome | Establishes | Does **not** establish |
|---|---|---|
| `PASS`, 23/23, capture verified | Wire contract held **and** the vendor's literal bytes are digest-verified. `VL-RAW-01` closes. | Traded sessions. Vendor qualification. |
| `INCOMPLETE`, `VL-RAW-01` BLOCKED | Contract held; raw wire unverified — attempt-2 repeated | Nothing about the vendor's actual bytes |
| `FAIL` on `VL-WIRE-*` | The daemon-bound body diverged from the record | — |
| `FAIL` on `VL-STR-02` | The date mapping regressed | — |

**Even a clean `PASS` does not qualify W-17.** Qualification needs three conditions; see §8.

---

## 6. Evidence layout and preservation

```
evidence\dhan-w17-e4-diagnostic-20261203-attempt3\     ← created by the script
├── LIVE_REQUEST_ATTEMPTED.txt                        ← written BEFORE the request
├── observations\
│   ├── observation-1D-<stamp>.json                   ← the record
│   └── observation-latest.json                       ← same bytes, stable name
└── validation\
    └── validation-revalidated-<stamp>.json           ← step 4.8 output
```

`evidence\dhan-w17-e4-diagnostic-20261202\` and `…-attempt2\` are **never written to**. The
script refuses any `-PackageDir` containing either name. `LIVE_REQUEST_ATTEMPTED.txt` in
attempt 1 is preserved untouched.

Raw captures accumulate in `evidence\dhan-w17-e4\observations\raw-exchanges\` — all attempts,
one directory, joined by correlation id and by nothing else.

---

## 7. Contingencies

| Situation | Action |
|---|---|
| IRR unhealthy, so `03-Start…` rolls back the daemon (exit 3/4) | Fix IRR, or start the daemon out-of-band as a documented deviation — but you **lose** the `03-Start` ownership and PID-manifest guarantees. Prefer fixing IRR. |
| Port 8791 held by an unattributable process | `Get-CimInstance Win32_Process -Filter "ProcessId = <pid>"` to identify it. Do not kill blind. |
| Preflight `NOT_PROVEN` twice | Stop. Report the preflight output. The environment block of the running daemon cannot be read back, so guessing further is not diagnosis. |
| Preflight exits **3** (`CAPTURE_UNPROVABLE_BY_THIS_DAEMON`) | `vendorEgressMode` is `DISABLED_PRE_ACCESS`. No probe was spent. This is an egress/credential fault, not a capture fault. Resolve egress, restart, re-run. |
| Token unknown | `IIPS_MARKET_DATA_TRANSPORT_TOKEN` is session-set, not stored in the repo. It must be the value the daemon holds; a mismatch yields `401` on health. |
| Live request returned an error | **No retry.** The marker exists. Record it, revalidate offline, and open a fresh package for any new attempt. |

---

## 8. Readiness assessment

**READY FOR USER EXECUTION**, contingent on **P0** (§4.5 `calendarMode`), **P1** (§4.5
`PROVEN`) and **P2** (your authorisation).

> **Re-issued 2026-12-03 after the first real execution failed.** Two defects were found in the
> deliverables themselves, plus one gap in the runbook. All three are corrected here. Details
> in §10.

**Verified in this pass**

- Repository at `06e2ce1`, clean tree, PR #239 remediation present.
- Daemon inheritance mechanism traced to source: `Iips-Common.ps1:922` (`Set-Item Env:\`),
  `:884` (`lpEnvironment = NULL` ⇒ inherit), `03-Start-IipsServers.ps1:388–396`
  (four injected variables only).
- All startup/stop parameters verified against the scripts: `-StartMarketDataDaemon`,
  `-MarketDataPort 8791`, stop targets `@(8787,5176,5174,8791)`.
- `w17-revalidate.mjs` argument contract verified: `--observation`, `--raw-capture-dir`
  (required), `--out` (defaults to the W-17 package — overridden), `--json-only`.
- The observation envelope emitted by the script was run through the **real** merged
  validator: **23 checks, 19 PASS, 0 FAIL, 1 BLOCKED (`VL-RAW-01`), 3 INFO → `INCOMPLETE`**,
  i.e. conformant, with the one expected block standing in for the capture a live run would
  supply.

**Not verified, and why**

- **No PowerShell in this environment.** Both scripts were statically checked (brace balance,
  parameter usage, no direct vendor endpoint) but **not executed on Windows**. §4.5 is the
  first real test of them; it is designed to fail safe.
- Real daemon behaviour, real token, real capture write — all require your host.

**Traded-session confirmation remains outstanding.** `2026-11-26` and `2026-11-27` are
`NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION` in
`calendars/ipd-equity-2026.v2026-12-01.5.json` — scheduled, **not** confirmed traded. The
confirmatory artefacts (NSE Market Activity Report `MA261126.csv`/`MA271126.csv`, full
bhavcopy `sec_bhavdata_full_*`, index daily snapshot) were **not retrievable** during the
prior recording pass (HTTP 500). **That evidence is still not available in either repository
and remains outstanding.** No source is invented here. Until it is obtained, W-17 stays
`NOT VENDOR-QUALIFIED` even on a clean capture.

---

## 9. Command reference

| Step | Command | Effect |
|---|---|---|
| 4.1 | `git rev-parse --short HEAD` | none |
| 4.2 | `06-Stop-IipsServers.ps1` | stops stack |
| 4.3 | `07-Prepare-DepthCapture.ps1 -Build` | rebuilds `dist\` |
| 4.4 | `$env:` token + `IIPS_DHAN_HTTP_CAPTURE_PATH` + `IIPS_TRADING_CALENDAR_PATH`; `03-Start-IipsServers.ps1 -StartMarketDataDaemon` | starts 3 services, writes PID manifest |
| 4.5 | `Test-W17E4-DaemonCaptureConfig.ps1 [-Execute]` | **1 vendor request** (`-Execute` only; default run is local-only) |
| 4.6 | `Invoke-W17E4-Attempt3.ps1` | dry run, writes nothing |
| 4.7 | `Invoke-W17E4-Attempt3.ps1 -Execute` | **1 vendor request** |
| 4.8 | `w17-revalidate.mjs --observation … --raw-capture-dir … --out …` | offline |
| 4.9 | `06-Stop-IipsServers.ps1` | stops stack |

---

## 10. Post-execution defect record — first real Windows run, 2026-12-03

You ran the package successfully up to §4.5 and got `NOT_PROVEN`. That result was **not** a
finding about your daemon. It was three defects in my deliverables.

### D-1 (owner: the preflight script) — the proof mode was structurally incapable

The preflight proved capture with `POST /v1/connection/verify {"mode":"LOCAL_ONLY"}`.
`LOCAL_ONLY` returns before any HTTP call:

```ts
// src/providers/dhan/dhan_api_client.ts:1218
if (options?.localOnly === true || probeInstrument === null) {
  this.stateRecorder.recordLocalReadinessVerified();
  return { outcome: 'VERIFIED_LOCAL_ONLY', probeAttempted: false, ... };
}
```

`dhan_market_data_service.ts:855` forbids `LOCAL_ONLY` with `probeAttempted`, and
`transport.send()` is never reached — so the capture seam, which lives inside that send path,
could never fire. The old §4.5 could not return `PROVEN` on *any* daemon, correctly configured
or not. **Your `NOT_PROVEN` carries no information about your daemon.**

Corroborating evidence that your environment was right all along: `IIPS_DHAN_HTTP_CAPTURE_PATH`
appeared in both the operator snapshot and the effective-at-launch snapshot, and
`07-PrepareDepthCapture.ps1 -Verify` matched the manifest row, live PID 25780, and port 8791
ownership.

**Fix:** the probe is now one `POST /v1/quotes` for a fixed non-W-17 identity, gated by
`vendorEgressMode`, with a `vendorRequestsTotal` delta assertion and a delta-based capture
readback. This spends one vendor request; §4.5 says so explicitly and you must authorise it
separately from attempt 3. Readback no longer looks for a correlation id, because
`/v1/quotes` does not thread the W-24 actionId into the capture seam (only the historical path
does, at `dhan_market_data_service.ts:1811`); it discriminates on `pathSuffix` and the captured
body instead.

### D-2 (owner: the script encoding) — BOM-less UTF-8 broke PowerShell 5.1

Both `.ps1` files were UTF-8 **without BOM** and contained non-ASCII (em dashes and box-drawing,
26 and 18 lines). `powershell -File` decodes a BOM-less file as ANSI/cp1252, so a 3-byte em dash
became three cp1252 characters, one of which is a quote — producing a spurious
`Missing closing '}'` at `:121 char:48`. Direct `.\script.ps1` invocation parses differently,
which is why it looked intermittent.

**Fix:** both scripts are now **pure ASCII** (0 non-ASCII bytes, no BOM). Encoding ambiguity is
eliminated rather than papered over.

### D-3 (owner: the runbook) — no calendar prerequisite

The daemon reads `IIPS_TRADING_CALENDAR_PATH` once at startup and does not default to any
snapshot. Without it, `calendarMode` is `LEGACY_ELAPSED_UNQUALIFIED`. The three snapshots in the
repository disagree over the attempt-3 window:

| Snapshot | NSE coverage ends | 2026-11-27 |
|---|---|---|
| `…v2026-11-26.3.json` | 2026-11-26 | no row → `MISSING_COVERAGE` |
| `…v2026-11-27.4.json` | 2026-11-27 | `OPEN` |
| `…v2026-12-01.5.json` | 2026-12-04 | `OPEN` |

The first runbook said nothing about this. **Fix:** new prerequisite **P0**, a third environment
variable in §4.4, and step `03b` in the preflight that fails on `LEGACY_ELAPSED_UNQUALIFIED`.

### What is still unverified

- **§4.5 has still never been executed.** No PowerShell exists in this environment. It was
  checked statically: pure ASCII, balanced delimiters, no direct vendor endpoint, an
  exit-code table that distinguishes "no capture" from "no egress" from "no calendar".
- Your run proved §4.1-§4.4 and `07-PrepareDepthCapture.ps1 -Verify`. It did **not** prove
  §4.5, §4.6, §4.7 or §4.8.
- W-17 remains **NOT VENDOR-QUALIFIED**.

---

## 11. Closure — attempt 3 executed, 2026-12-03

This section is appended after the fact. Everything above is left as written on 2026-12-03
*before* execution; it is the plan, and it is preserved as the plan.

### §4.5–§4.8 are now proven, not merely static

The preflight (§4.5) ran for real on Windows and passed readback, the corrected wire-body
assertion, HTTP 200, parseable JSON and credential redaction. The dry run (§4.6), the live
request (§4.7) and offline revalidation (§4.8) all ran. The "still unverified" list above is
therefore superseded — the scripts have now been executed rather than only inspected.

### Outcome, in the terms of §5

§5 predicted four possible outcomes. The one that occurred is **the first row**:

| Outcome | Occurred? |
|---|---|
| `PASS`, capture verified — wire contract held **and** vendor bytes digest-verified | **YES** — 22/22, `VL-RAW-01` `PASS` |
| `INCOMPLETE`, `VL-RAW-01` BLOCKED | No — the attempt-2 failure did not repeat |
| `FAIL` on `VL-WIRE-*` | No |
| `FAIL` on `VL-STR-02` | No |

The capture seam armed because `IIPS_DHAN_HTTP_CAPTURE_PATH` was present in the **daemon's**
environment this time — see the §2 note. `LIVE_REQUEST_ATTEMPTED.txt` for attempt 3 exists and
is consumed; no second request is possible from that package directory.

### What §5 said a clean PASS would and would not establish — confirmed

§5 stated: *"`PASS` … Establishes wire contract held and vendor bytes digest-verified.
`VL-RAW-01` closes. Does **not** establish: traded sessions. Vendor qualification."*

That is exactly what happened. `VL-RAW-01` closed; traded-session confirmation and vendor
qualification did **not** follow, and were not expected to. **§5 was correct.**

### Two things this runbook did not predict, both benign

- **`dailyFreshness[*].quality: UNAVAILABLE`.** Expected behaviour, not a defect: D02 age is
  `completedTradingDays * 86400`, so any historical candle exceeds twice the 86400 s threshold.
  `suppressExecution: true` here is arithmetic, not a suppressed retrieval — the envelope is
  `ok:true` and the historical path treats `dailyFreshness` as advisory only. See the acceptance
  record §5.
- **`coverageClaim: ACCESS_PENDING_UNVERIFIED`** on the envelope and on every candle. This is the
  daemon deliberately declining to certify coverage. It is not an error, and it is the reason
  two candles cannot be used to prove the dates traded.

### Authoritative disposition

See [`DHAN-W17-E4-ATTEMPT3-ACCEPTANCE-AND-DISPOSITION-2026-12-03.md`](./DHAN-W17-E4-ATTEMPT3-ACCEPTANCE-AND-DISPOSITION-2026-12-03.md).

**W-17 E4: `OBSERVED — WIRE VERIFIED — PARTIALLY QUALIFIED`. Qualification: `NOT_VENDOR_QUALIFIED`.**
