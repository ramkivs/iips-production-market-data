# W-17 INFY quote and May 2024 observation runbook

**Preparation only.** These are independent observations, not R1, R2-V, R2-I or C10 qualification and not vendor-execution authorisation. R2-I remains OPEN and the provider remains `NOT_VENDOR_QUALIFIED`. No production behavior, accepted D-2/W-05 policy or D02/D04 design is changed. Never repeat Attempt 3, delete markers/captures or overwrite historical evidence.

## Authority and budget

Obtain separate authority for the fresh quote and May historical request. Each executor invocation issues **at most one local POST**, not necessarily one upstream request. The existing D-2/W-05 daemon may make a second Dhan attempt following 401/403 and a bounded credential re-read: budget **up to two upstream attempts per observation, four in total**. No operator/script retry is performed. A missing capture, counter discrepancy, error, interruption, existing package or timeout consumes the package and is **not** permission to resend. The tool captures pre/post `vendorRequestsTotal`, observed delta and every newly detected exchange. It flags multiple attempts inconclusive unless there are exactly two and the first is 401/403. Other traffic or a daemon restart makes attribution inconclusive.

The tool cannot prove the running daemon's build identity. It verifies the locally compiled historical builder and hashes it, then checks the actual outgoing body in the capture. It records the checkout HEAD, **not** a process-bound daemon build identity. R1 now uses separate listener PID/start-time checkpoints for process continuity; R1 itself remains open until a qualifying pair is actually observed.

## Host and capture prerequisites

Work from the regular Windows checkout on the same host as the loopback daemon, running Node and PowerShell. Verify the intended reviewed commit, a clean checkout (apart from intentionally retained evidence), correct identity mapping and a daemon built from that checkout. Do not publish credentials. Confirm the market session and permissions independently. For a fresh quote use an idle daemon with no competing quote traffic or cache hit; the tool will treat a zero vendor-counter delta as inconclusive.

Set `IIPS_MARKET_DATA_TRANSPORT_TOKEN` via the existing secure operator procedure, not in a recorded command or transcript. Set the following before starting the daemon in the **same launching session**; they are read at process start:

- `IIPS_DHAN_HTTP_CAPTURE_PATH`: an existing writable directory accessible to the daemon account; conventionally `<checkout>\evidence\dhan-w17-e4\observations\raw-exchanges`.
- `IIPS_TRADING_CALENDAR_PATH`: the approved calendar appropriate to the scope. Historical completeness requires explicit coverage and independent traded-session evidence for the 2024 window; a 2026 snapshot is not a substitute.
- Local daemon endpoint is `127.0.0.1:8791` by default (`IIPS_MARKET_DATA_DAEMON_PORT` may select another loopback port). The script never contacts Dhan directly. Use the existing secure vault/daemon configuration.

After `npm ci` if needed, build the reviewed checkout with `npm run build:tsc` and start the daemon using the existing `windows-setup\03-Start-IipsServers.ps1 -StartMarketDataDaemon` procedure. Confirm port ownership and health. A local-only check is:

```powershell
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-DaemonCaptureConfig.ps1 -IpdRoot (Get-Location).Path -CaptureDir $env:IIPS_DHAN_HTTP_CAPTURE_PATH
```

Without `-Execute` this makes no vendor request; it cannot prove the capture writer is armed in the daemon. The observations below are the intended requests; do not spend an additional quote probe solely for capture proof unless separately authorised. The first real exchange is the empirical capture test.

## Execute exactly one observation per package

From the repository root, with a separately authorised budget and the daemon already running:

```powershell
$Tool = '.\evidence\dhan-w17-e4\scripts\infy-observation\w17-infy-observation.mjs'
$OutRoot = Join-Path (Get-Location).Path 'evidence\dhan-w17-infy-observation-runs'
if (-not (Test-Path -LiteralPath $OutRoot)) { New-Item -ItemType Directory -Path $OutRoot | Out-Null }
$Tag = Get-Date -Format 'yyyyMMdd-HHmmss'
$QuotePkg = Join-Path $OutRoot "quote-$Tag"
$HistoryPkg = Join-Path $OutRoot "may2024-$Tag"
if ((Test-Path -LiteralPath $QuotePkg) -or (Test-Path -LiteralPath $HistoryPkg)) { throw 'Package exists: stop; never overwrite evidence.' }
```

**A — live quote:**

```powershell
node $Tool --execute quote --package $QuotePkg
if ($LASTEXITCODE -ne 0) { throw 'Quote incomplete or failed: preserve package and stop; do not retry.' }
node $Tool --verify $QuotePkg
if ($LASTEXITCODE -ne 0) { throw 'Quote verification incomplete: preserve evidence and stop.' }
```

**B — May historical** (independent second action; run only after its own authorisation and readiness checks):

```powershell
node $Tool --execute historical --package $HistoryPkg
if ($LASTEXITCODE -ne 0) { throw 'History incomplete or failed: preserve package and stop; do not retry.' }
node $Tool --verify $HistoryPkg
if ($LASTEXITCODE -ne 0) { throw 'History verification incomplete: preserve evidence and stop.' }
node .\evidence\dhan-w17-e4\scripts\w17-revalidate.mjs --observation (Join-Path $HistoryPkg 'observation.json') --raw-capture-dir $env:IIPS_DHAN_HTTP_CAPTURE_PATH --out (Join-Path $HistoryPkg 'validation')
```

Local quote body is `{"companyId":"EQ_INFY_IN","securityId":"ISIN:INE009A01021:EQ","exchangeSegment":"NSE_EQ"}`, expected Dhan `/v2/marketfeed/quote` body `{"NSE_EQ":[1594]}`. Local historical body is `{"companyId":"EQ_INFY_IN","exchangeSegment":"NSE_EQ","isin":"INE009A01021","interval":"1D","fromDate":"2024-05-29","toDate":"2024-06-03"}`. Expected Dhan `/v2/charts/historical` body is `{"securityId":"1594","exchangeSegment":"NSE_EQ","instrument":"EQUITY","expiryCode":0,"fromDate":"2024-05-29","toDate":"2024-06-04"}`. Both local requests carry the loopback bearer, JSON content type and `X-IIPS-Trace-Version: 1` with a fresh `X-IIPS-Action-Id`. The daemon—not the script—holds vendor credentials.

## Evidence and interpretation

Each package is atomically reserved as a new directory. Before the POST it contains `LIVE_REQUEST_ATTEMPTED.txt` with its action ID. It then retains the complete local HTTP response as `daemon-response.bin` and records byte size/SHA-256, request, status, timing, capture filenames and their SHA-256, counter delta and classification in `observation.json`. Credential values are not logged; if a response or capture contains the local token, the tool fails closed. Capture files remain in their original daemon directory; they are never copied over or deleted. A crash can leave only the marker: treat the result as unknown and do not resend. `--verify` is offline and rehashes the retained response and captures; it cannot prove source transport or adjudicate the action.

Historical captures must match the exact action ID. The quote path does **not** thread the action ID into the raw capture: a new capture's `local-...` ID, path, body, time and counter are bounded **temporal attribution**, not an ID join or proof against concurrent identical traffic. The quote's `CAPTURED_REQUIRES_OFFLINE_REVIEW` is therefore not final acceptance. Confirm exclusivity, HTTP 200, actual quote identity, fields, session and freshness; a `PROVEN` capture writer or quote alone is not vendor qualification. These hashes cover captured UTF-8 text and retained local response bytes, not necessarily original network wire octets.

The historical result must additionally pass the existing W-17 revalidation, identity and full-window calendar/traded-session checks. Compare all returned OHLCV to independently governed NSE records. The package has retained 30 and 31 May rows, but **29 May and 3 June source rows/bytes are not retained**; they must be recovered or obtained and validated before a four-session acceptance. The conditional dividend factor `(1427.45-28)/1427.45` is a hypothesis, not a verified provider factor. Account for action completeness, later adjustment endpoints, precision, unchanged cash-dividend volume and double adjustment. Unknown or ambiguous basis is quarantined. R1, R2-V, R2-I and broader-window C10 remain separate and open pending their accepted evidence and authority decision.
