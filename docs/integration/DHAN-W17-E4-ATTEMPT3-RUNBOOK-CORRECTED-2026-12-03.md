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

## 0. Prerequisites — both must be true before §5

| | Prerequisite | How it is discharged |
|---|---|---|
| **P1** | The daemon is running **with** `IIPS_DHAN_HTTP_CAPTURE_PATH` in its own environment | §4 preflight returns `PROVEN` |
| **P2** | The user explicitly authorises **one** live Dhan request | Your instruction. The two previous authorisations are spent. |

If either is false, stop. Attempt 3 without P1 reproduces attempt 2 exactly — a second
`INCOMPLETE` and a wasted vendor request.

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

powershell -ExecutionPolicy Bypass -File .\03-Start-IipsServers.ps1 -StartMarketDataDaemon
```

**Why both, in this window.** The daemon inherits this session's environment (§2). Setting
either after the start, or in a different window, means the daemon does not see it.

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

**Where:** the IPD repo root. **Do this before any live request.**
**Changes:** none to evidence; writes one throwaway test capture.
**Vendor egress:** **none.**

```powershell
cd H:\IIPS\iips-production-market-data
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-DaemonCaptureConfig.ps1
```

The default (no `-Execute`) runs read-only checks and will end `NOT_PROVEN` by design. Then:

```powershell
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-DaemonCaptureConfig.ps1 -Execute
```

**What `-Execute` does.** Sends `POST /v1/connection/verify {"mode":"LOCAL_ONLY"}` with its
own trace id. `LOCAL_ONLY` performs **no vendor egress**. If the daemon can capture at all, the
capture seam records this exchange (a `RESPONSE_RECEIVED` document, or a
`TRANSPORT_FAILURE` one — either proves the writer is armed), and the script reads it back and
verifies the correlation id and request body round-tripped.

**Expected — PROVEN**

```
== 05-capture-readback
  [OK]      capture written: H:\IIPS\...\raw-exchanges\raw-exchange-<uuid>-e1.json
            correlationId  : <uuid>
            outcome        : TRANSPORT_FAILURE
  [OK]      captured request body equals what this preflight sent
  [OK]      correlation id round-tripped through the daemon
  [OK]      credential headers redacted: access-token

== VERDICT
  PROVEN — the daemon writes raw captures and correlates them correctly.
```

**If `NOT_PROVEN`** — the daemon is capture-blind. Do **not** proceed. The daemon was started
without the variable: return to §4.2, confirm both variables are set in the window **before**
§4.4, and repeat. This is the single most important gate in the runbook.

**Then remove the test artifact** so the live run starts from a clean baseline:

```powershell
Remove-Item -LiteralPath 'H:\IIPS\...\raw-exchanges\raw-exchange-<uuid>-e1.json' -WhatIf
```

Drop `-WhatIf` once the printed path is confirmed to be the preflight's own file. Delete
**nothing else** in that directory.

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
- `captures matching <uuid>: 0` → capture failed despite §4.5. The observation is still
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
| Preflight `NOT_PROVEN` twice | Stop. Report the preflight output. The daemon is not inheriting; guessing further wastes requests. |
| Token unknown | `IIPS_MARKET_DATA_TRANSPORT_TOKEN` is session-set, not stored in the repo. It must be the value the daemon holds; a mismatch yields `401` on health. |
| Live request returned an error | **No retry.** The marker exists. Record it, revalidate offline, and open a fresh package for any new attempt. |

---

## 8. Readiness assessment

**READY FOR USER EXECUTION**, contingent on P1 (§4.5 `PROVEN`) and P2 (your authorisation).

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
| 4.4 | `$env:… ; 03-Start-IipsServers.ps1 -StartMarketDataDaemon` | starts stack |
| 4.5 | `Test-W17E4-DaemonCaptureConfig.ps1 [-Execute]` | 1 local call, **no vendor** |
| 4.6 | `Invoke-W17E4-Attempt3.ps1` | dry run, writes nothing |
| 4.7 | `Invoke-W17E4-Attempt3.ps1 -Execute` | **1 vendor request** |
| 4.8 | `w17-revalidate.mjs --observation … --raw-capture-dir … --out …` | offline |
| 4.9 | `06-Stop-IipsServers.ps1` | stops stack |
