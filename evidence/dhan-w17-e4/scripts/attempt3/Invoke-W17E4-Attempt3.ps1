<#
.SYNOPSIS
    W-17 E4 attempt-3 -- single historical diagnostic request, capture-verified.

.DESCRIPTION
    Issues AT MOST ONE live Dhan historical request through the local IPD market-data
    daemon (POST http://127.0.0.1:8791/v1/historical), then writes an observation record
    in the exact envelope shape `w17-validate.mjs` / `w17-revalidate.mjs` consume.

    WHY THIS SCRIPT EXISTS
      The repository's `w17-execute.mjs` cannot be used for attempt 3. It takes its request
      window from `evidence/dhan-w17-e4/request-manifest.json`, which pins the merged
      candidate window 2026-12-02..2026-12-04, and `EX-GATE-04` hard-asserts that window.
      Attempt 3 needs 2026-11-26..2026-11-27, which attempt 2 already successfully used.
      Verified: a dry run of w17-execute.mjs emits
        {"companyId":"EQ_INFY_IN",...,"fromDate":"2026-12-02","toDate":"2026-12-04"}
      so it cannot target attempt 3 without editing the manifest -- which would rewrite
      merged, reviewed evidence. This script therefore reproduces the same contract
      locally rather than mutating the governed package.

    SAFETY
      * -DryRun (the DEFAULT when -Execute is absent) issues no request and writes nothing.
      * ONE request maximum. No retry on any status, including 5xx and timeouts.
      * A marker file is written BEFORE the request. A second run against the same package
        refuses, whether or not the first completed.
      * Attempts 1 and 2 are never written to. The package path is fixed to attempt 3.
      * Raw captures are never created, moved, renamed or inferred.
      * Credentials are never printed. Only a boolean "token present" is shown.

.PARAMETER Execute
    Arms exactly one live request. Absent => dry run.

.PARAMETER IpdRoot
    IPD checkout root (the folder containing package.json and dist\).

.PARAMETER PackageDir
    Attempt-3 evidence package. Fixed by default; override only deliberately.

.PARAMETER CaptureDir
    The directory the DAEMON writes raw exchanges to. MUST equal the value of
    IIPS_DHAN_HTTP_CAPTURE_PATH that was in effect in the DAEMON's environment,
    and MUST be the directory later passed to w17-revalidate.mjs --raw-capture-dir.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\Invoke-W17E4-Attempt3.ps1
    # dry run: shows the exact request, endpoint, package and capture dir. No request sent.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\Invoke-W17E4-Attempt3.ps1 -Execute
    # the single authorised live request.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)][switch] $Execute,
    [Parameter(Mandatory = $false)][string] $IpdRoot = 'H:\IIPS\iips-production-market-data',
    [Parameter(Mandatory = $false)][string] $PackageDir = 'H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4-diagnostic-20261203-attempt3',
    [Parameter(Mandatory = $false)][string] $CaptureDir = 'H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\observations\raw-exchanges',
    [Parameter(Mandatory = $false)][string] $DaemonHost = '127.0.0.1',
    [Parameter(Mandatory = $false)][int] $DaemonPort = 8791,
    [Parameter(Mandatory = $false)][string] $Interval = '1D',
    [Parameter(Mandatory = $false)][int] $TimeoutMs = 60000
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# -- Frozen diagnostic parameters ------------------------------------------------------------
# These are NOT parameters. Changing them changes what attempt 3 measures, and the runbook
# authorises exactly this request. Edit deliberately, never by accident.
$Target = @{
    CompanyId       = 'EQ_INFY_IN'
    ExchangeSegment = 'NSE_EQ'
    Isin            = 'INE009A01021'
    SecurityId      = '1594'
    Instrument      = 'EQUITY'
    CallerFromDate  = '2026-11-26'
    CallerToDate    = '2026-11-27'
    VendorExclToDate = '2026-11-28'
}

$TokenEnv = 'IIPS_MARKET_DATA_TRANSPORT_TOKEN'
$CaptureEnv = 'IIPS_DHAN_HTTP_CAPTURE_PATH'

function Write-Head([string] $Text) {
    Write-Host ''
    Write-Host "== $Text" -ForegroundColor White
}
function Write-Ok([string] $Text)   { Write-Host "  [OK]      $Text" -ForegroundColor Green }
function Write-Warn2([string] $Text) { Write-Host "  [WARN]    $Text" -ForegroundColor Yellow }
function Write-Fail([string] $Text) { Write-Host "  [FAIL]    $Text" -ForegroundColor Red }
function Write-Note([string] $Text) { Write-Host "            $Text" -ForegroundColor DarkGray }

# -- The daemon-bound body, built once so every display and the wire agree -------------------
# Property order is significant only for display; the daemon parses JSON.
$RequestBody = [ordered]@{
    companyId       = $Target.CompanyId
    exchangeSegment = $Target.ExchangeSegment
    isin            = $Target.Isin
    interval        = $Interval
    fromDate        = $Target.CallerFromDate
    toDate          = $Target.CallerToDate
}
$RequestBodyJson = ($RequestBody | ConvertTo-Json -Compress)

$MarkerPath     = Join-Path $PackageDir 'LIVE_REQUEST_ATTEMPTED.txt'
$ObservationsDir = Join-Path $PackageDir 'observations'

function Get-Sha256Hex([string] $Text) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
        return ([System.BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLowerInvariant()
    } finally { $sha.Dispose() }
}

# ============================================================================================
Write-Host '=============================================================' -ForegroundColor White
Write-Host ' W-17 E4 -- ATTEMPT 3 HISTORICAL DIAGNOSTIC' -ForegroundColor White
Write-Host '=============================================================' -ForegroundColor White
if ($Execute) { Write-Host ' MODE: LIVE -- exactly one request will be issued' -ForegroundColor Red }
else          { Write-Host ' MODE: DRY RUN -- no request, no files written' -ForegroundColor Cyan }

# -- 01 preconditions ------------------------------------------------------------------------
Write-Head '01-preconditions'

if (-not (Test-Path -LiteralPath $IpdRoot)) { Write-Fail "IPD root not found: $IpdRoot"; exit 2 }
$packageJson = Join-Path $IpdRoot 'package.json'
if (-not (Test-Path -LiteralPath $packageJson)) { Write-Fail "not an IPD checkout (no package.json): $IpdRoot"; exit 2 }
Write-Ok "IPD root: $IpdRoot"

$daemonEntry = Join-Path $IpdRoot 'dist\src\providers\dhan\dhan_local_daemon.js'
if (-not (Test-Path -LiteralPath $daemonEntry)) {
    Write-Fail "compiled daemon entrypoint missing: $daemonEntry"
    Write-Note "run: npm.cmd run build:tsc   (inside $IpdRoot)"
    exit 2
}
Write-Ok 'compiled daemon entrypoint present'

# Attempts 1 and 2 must remain untouched. Refuse if the attempt-3 path collides with them.
$forbidden = @('dhan-w17-e4-diagnostic-20261202', 'dhan-w17-e4-diagnostic-20261202-attempt2')
foreach ($f in $forbidden) {
    if ($PackageDir -like "*$f*") { Write-Fail "PackageDir must not be, or contain, $f"; exit 2 }
}
Write-Ok 'package path does not collide with attempt 1 or attempt 2'

# Transport bearer -- presence only. The value is never read into output.
$token = [string] $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN
if ([string]::IsNullOrWhiteSpace($token)) {
    Write-Fail "$TokenEnv is not set in THIS PowerShell session."
    Write-Note 'The daemon fails closed without it, and every route returns 401.'
    Write-Note "Set it in the same window that will run this script."
    exit 2
}
Write-Ok "$TokenEnv present ($($token.Length) chars) -- value never printed"

# -- 02 what the daemon will be asked --------------------------------------------------------
Write-Head '02-request'
Write-Note "endpoint      : POST http://$DaemonHost`:$DaemonPort/v1/historical"
Write-Note "body          : $RequestBodyJson"
Write-Note "identity      : securityId=$($Target.SecurityId) instrument=$($Target.Instrument) isin=$($Target.Isin)"
Write-Note "caller window : $($Target.CallerFromDate) .. $($Target.CallerToDate) (inclusive)"
Write-Note "vendor bound  : toDate=$($Target.VendorExclToDate) (exclusive; the daemon derives this)"

# Guard the exact body the runbook authorises.
# Compared field-by-field rather than as a raw string: Windows PowerShell 5.1 and
# PowerShell 7 differ in JSON escaping/ordering, and a string compare would fail on
# cosmetics while the body was in fact correct.
$expectedFields = [ordered]@{
    companyId       = 'EQ_INFY_IN'
    exchangeSegment = 'NSE_EQ'
    isin            = 'INE009A01021'
    interval        = '1D'
    fromDate        = '2026-11-26'
    toDate          = '2026-11-27'
}
$bodyMismatch = @()
foreach ($k in $expectedFields.Keys) {
    if ($RequestBody[$k] -ne $expectedFields[$k]) {
        $bodyMismatch += "$k expected '$($expectedFields[$k])' got '$($RequestBody[$k])'"
    }
}
$extraKeys = @($RequestBody.Keys | Where-Object { -not $expectedFields.Contains($_) })
foreach ($k in $extraKeys) { $bodyMismatch += "unexpected field '$k'" }
if ($bodyMismatch.Count -gt 0) {
    Write-Fail 'the daemon-bound body does not match the authorised attempt-3 body'
    foreach ($m in $bodyMismatch) { Write-Note "- $m" }
    exit 2
}
Write-Ok 'daemon-bound body matches the authorised attempt-3 body field-for-field'

# -- 03 daemon reachability (read-only, no vendor egress) ------------------------------------
Write-Head '03-daemon'

$owner = $null
try {
    $conn = Get-NetTCPConnection -LocalPort $DaemonPort -State Listen -ErrorAction Stop | Select-Object -First 1
    if ($null -ne $conn) { $owner = [int] $conn.OwningProcess }
} catch { $owner = $null }

if ($null -eq $owner) {
    Write-Fail "nothing is listening on $DaemonHost`:$DaemonPort"
    Write-Note 'Start it with 03-Start-IipsServers.ps1 -StartMarketDataDaemon (see the runbook).'
    exit 2
}
$proc = Get-Process -Id $owner -ErrorAction SilentlyContinue
Write-Ok "listener present: PID $owner ($($proc.ProcessName))"
Write-Note 'record this PID. It must be the same PID after the capture-enabled restart.'

$healthUri = "http://$DaemonHost`:$DaemonPort/v1/health"
try {
    $health = Invoke-WebRequest -Uri $healthUri -UseBasicParsing -TimeoutSec 5 `
        -Headers @{ Authorization = "Bearer $token" } -ErrorAction Stop
    if ($health.StatusCode -ne 200) { Write-Fail "health returned HTTP $($health.StatusCode)"; exit 2 }
    Write-Ok "health: HTTP 200"
    Write-Note "body: $($health.Content)"
} catch {
    Write-Fail "health probe failed: $($_.Exception.Message)"
    Write-Note 'A 401 here means the token in this session is not the token the daemon holds.'
    exit 2
}

# -- 04 capture readiness -- the point of attempt 3 ------------------------------------------
Write-Head '04-capture'

if (-not (Test-Path -LiteralPath $CaptureDir)) {
    Write-Warn2 "capture directory does not exist yet: $CaptureDir"
    Write-Note 'The daemon creates it on the first capture. That is only acceptable if the daemon'
    Write-Note 'really has the variable set -- which the preflight script must establish first.'
} else {
    Write-Ok "capture directory exists: $CaptureDir"
}

$preExisting = @()
if (Test-Path -LiteralPath $CaptureDir) {
    $preExisting = @(Get-ChildItem -LiteralPath $CaptureDir -Filter 'raw-exchange-*.json' -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty Name)
}
Write-Ok "raw captures present before this run: $($preExisting.Count)"
if ($preExisting.Count -gt 0) {
    foreach ($f in $preExisting) { Write-Note $f }
    Write-Note 'These are OTHER attempts. Attempt 3 must add a new file with a NEW correlation id.'
    Write-Note 'It must never be pointed at one of these.'
}
$preExistingHashes = @{}
foreach ($f in $preExisting) {
    $preExistingHashes[$f] = (Get-FileHash -LiteralPath (Join-Path $CaptureDir $f) -Algorithm SHA256).Hash
}

Write-Note ''
Write-Note "This script reads $CaptureEnv from ITS OWN session: $([string]$env:IIPS_DHAN_HTTP_CAPTURE_PATH)"
Write-Warn2 'That is NOT proof the daemon has it. Run Test-W17E4-DaemonCaptureConfig.ps1 first.'
Write-Note 'If the daemon lacks it, this request still returns 200 but writes NO capture --'
Write-Note 'which is exactly how attempt 2 lost its raw exchange.'

# -- 05 marker + one-shot enforcement -------------------------------------------------------
Write-Head '05-one-shot'

if (Test-Path -LiteralPath $MarkerPath) {
    Write-Fail "a previous attempt already ran against this package:"
    Write-Note $MarkerPath
    Write-Note 'Refusing to issue a second request. Use a fresh package directory for a new attempt.'
    exit 3
}
Write-Ok 'no marker present -- this package has not been used'

if (-not $Execute) {
    Write-Head 'DRY RUN -- nothing sent, nothing written'
    Write-Note 'Re-run with -Execute to issue the single authorised request.'
    exit 0
}

if (-not (Test-Path -LiteralPath $PackageDir)) { New-Item -ItemType Directory -Path $PackageDir -Force | Out-Null }
if (-not (Test-Path -LiteralPath $ObservationsDir)) { New-Item -ItemType Directory -Path $ObservationsDir -Force | Out-Null }

# Marker BEFORE the request: a crash mid-flight must not allow a silent second attempt.
$correlationId = [guid]::NewGuid().ToString()
$stampUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$markerLines = @(
    'W-17 E4 ATTEMPT 3 -- LIVE REQUEST ATTEMPTED',
    "attemptedAtUtc   : $stampUtc",
    "correlationId    : $correlationId",
    "endpoint         : POST http://$DaemonHost`:$DaemonPort/v1/historical",
    "daemonBoundBody  : $RequestBodyJson",
    "callerFromDate   : $($Target.CallerFromDate)",
    "callerToDate     : $($Target.CallerToDate)",
    "vendorExclusive  : $($Target.VendorExclToDate)",
    "captureDir       : $CaptureDir",
    "packageDir       : $PackageDir",
    "captureEnvInShell: $([string]$env:IIPS_DHAN_HTTP_CAPTURE_PATH)",
    "issuedBy         : Invoke-W17E4-Attempt3.ps1",
    '',
    'This marker is written BEFORE the request. Its presence forbids a second run against',
    'this package. It does not by itself prove a request reached the vendor.',
    ''
)
# UTF8 without BOM, so the file is readable by both PowerShell 5.1 and node.
[System.IO.File]::WriteAllLines($MarkerPath, $markerLines, (New-Object System.Text.UTF8Encoding($false)))
Write-Ok "marker written: $MarkerPath"
Write-Ok "correlationId: $correlationId"

# -- 06 the single request ------------------------------------------------------------------
Write-Head '06-request-sent'
Write-Note 'Issuing exactly one POST. No retry will follow, whatever the result.'

$headers = @{
    'Authorization'      = "Bearer $token"
    'Content-Type'       = 'application/json'
    # W-24 trace contract. The daemon adopts this as the capture correlation id, and the
    # adapter echoes it onto the result. Both headers must be present: supplying one only
    # yields CONTRACT_MISMATCH / MISSING_HEADERS.
    'X-IIPS-Trace-Version' = '1'
    'X-IIPS-Action-Id'     = $correlationId
}

$httpStatus = $null
$bodyText = ''
$durationMs = $null
$transportError = $null
$startedMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()

try {
    $response = Invoke-WebRequest -Uri "http://$DaemonHost`:$DaemonPort/v1/historical" `
        -Method POST -Headers $headers -Body $RequestBodyJson `
        -ContentType 'application/json' -UseBasicParsing -TimeoutSec ([int]([Math]::Ceiling($TimeoutMs / 1000))) `
        -ErrorAction Stop
    $httpStatus = [int] $response.StatusCode
    $bodyText = [string] $response.Content
} catch {
    $durationMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $startedMs
    $resp = $null
    try { $resp = $_.Exception.Response } catch { $resp = $null }
    if ($null -ne $resp) {
        # A non-2xx response is still evidence: keep the body and status.
        try { $httpStatus = [int] $resp.StatusCode } catch { $httpStatus = $null }
        # Windows PowerShell 5.1 hands back HttpWebResponse (GetResponseStream);
        # PowerShell 7 hands back HttpResponseMessage (Content.ReadAsStringAsync).
        try {
            if ($null -ne $resp.PSObject.Methods['GetResponseStream']) {
                $stream = $resp.GetResponseStream()
                $reader = New-Object System.IO.StreamReader($stream)
                $bodyText = $reader.ReadToEnd()
                $reader.Dispose()
            } elseif ($null -ne $resp.Content -and $null -ne $resp.Content.PSObject.Methods['ReadAsStringAsync']) {
                $bodyText = [string] $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            } else {
                $bodyText = ''
            }
        } catch { $bodyText = '' }
    } else {
        $transportError = $_.Exception.Message
    }
}
if ($null -eq $durationMs) { $durationMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $startedMs }

if ($null -ne $transportError) {
    Write-Fail "transport failure: $transportError"
    Write-Note 'No HTTP status was received. This is a LOCAL failure, not a vendor response.'
} else {
    $colour = 'Green'
    if ($null -eq $httpStatus -or $httpStatus -ge 400) { $colour = 'Red' }
    Write-Host "  HTTP $httpStatus in $durationMs ms" -ForegroundColor $colour
    Write-Note "body bytes: $([System.Text.Encoding]::UTF8.GetByteCount($bodyText))"
    Write-Note "body: $bodyText"
}

# -- 07 observation record -----------------------------------------------------------------
Write-Head '07-observation'

$parsedBody = $null
try { $parsedBody = $bodyText | ConvertFrom-Json -ErrorAction Stop } catch { $parsedBody = $null }

# The daemon's response text, verbatim, kept for the observation body.
#
# Round-tripping the response through ConvertFrom-Json -> ConvertTo-Json is NOT lossless for
# this payload. The producer emits candle instants via Date.toISOString(), which always
# carries three fractional digits ("2025-11-13T18:30:00.000Z"); Windows PowerShell re-emits
# the same instant WITHOUT them ("2025-11-13T18:30:00Z"). The provenance contentDigest hashes
# candleStart/candleEnd as strings, so an observation written this way no longer reproduced
# the digest recorded over the producer's array. That is VL-STR-07 failing on the 2026-12-04
# THYROCARE run: recorded 57147dff… vs recomputed 0f7afe8f…, and restoring .000Z on the
# retained series reproduced the recorded digest exactly.
#
# The fix is to keep the bytes. Every PowerShell-structural field is still written from the
# parsed object; only response.body is spliced back as the original text, so the recorded
# digest stays recomputable and no value is ever normalized.
$responseBodyJson = if (-not [string]::IsNullOrWhiteSpace($bodyText)) { $bodyText } else { $null }
if ($null -eq $parsedBody) { Write-Warn2 'response body is not valid JSON; the validator will classify it MALFORMED' }

if ($null -ne $parsedBody -and $parsedBody.PSObject.Properties.Name -contains 'ok' -and $parsedBody.ok -eq $true) {
    $classification = 'SUCCESS'
} elseif ($null -ne $httpStatus -and $httpStatus -ge 400) {
    $classification = 'FAILED'
} elseif ($null -ne $transportError) {
    $classification = 'FAILED'
} else {
    $classification = 'MALFORMED'
}

$observation = [ordered]@{
    schemaVersion  = 1
    recordId       = 'DHAN-W17-E4-OBSERVATION'
    observationId  = "W17-E4A3-$($stampUtc -replace '[:.]', '')"
    correlationId  = $correlationId
    generatedAtUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    repositoryHead = 'UNRECORDED'
    vendorStatus   = 'NOT_VENDOR_QUALIFIED'
    invocation     = [ordered]@{
        route            = 'POST /v1/historical'
        daemonBaseUrl    = "http://$DaemonHost`:$DaemonPort"
        interval         = $Interval
        authorizationFlag = '-Execute'
        requestsIssued   = 1
        retried          = $false
    }
    request        = [ordered]@{
        # The identity asserted on the wire, recorded so VL-WIRE-02 can compare the record
        # against the body that was actually sent. Every value comes from $Target, the same
        # hashtable that built $RequestBody above -- nothing is reconstructed or inferred.
        #
        # This is not optional decoration. VL-WIRE-02 fails closed when request.identity is
        # absent (w17-common.mjs evaluateSentIdentity -> NO_RECORDED_IDENTITY), which is how
        # the 2026-12-04 attempt-3 run (correlation d14aff45-114d-4855-a972-66febb25b7a2)
        # ended 22 pass / 1 fail: a correctly-sent INFY request whose identity was never
        # written down. The THYROCARE writer has always recorded this block; this writer
        # did not, and the asymmetry is what the regression test pins.
        identity              = [ordered]@{
            companyId       = $Target.CompanyId
            exchangeSegment = $Target.ExchangeSegment
            isin            = $Target.Isin
            dhanSecurityId  = $Target.SecurityId
        }
        daemonBoundBody       = $RequestBodyJson
        daemonBoundBodySha256 = (Get-Sha256Hex $RequestBodyJson)
        callerFromDate        = $Target.CallerFromDate
        callerToDate          = $Target.CallerToDate
        vendorExclusiveToDate = $Target.VendorExclToDate
        boundaryNote          = 'Caller-inclusive window; the daemon applies the documented exclusive daily conversion.'
    }
    response       = [ordered]@{
        httpStatus    = $httpStatus
        contentType   = 'application/json'
        durationMs    = $durationMs
        receivedAtUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
        # body is spliced in verbatim at write time; see $responseBodyJson. The parsed object is
        # deliberately NOT stored here, because re-serialising it is what changed the instants.
        bodyRepresentation = 'DAEMON_RESPONSE_TEXT_VERBATIM'
        bodyBytes     = [System.Text.Encoding]::UTF8.GetByteCount($bodyText)
        bodySha256    = (Get-Sha256Hex $bodyText)
    }
    outcome        = [ordered]@{
        classification   = $classification
        ok               = ($classification -eq 'SUCCESS')
        failureCode      = if ($null -ne $parsedBody -and $parsedBody.PSObject.Properties.Name -contains 'error') { $parsedBody.error.code } else { $null }
        failureMessage   = if ($null -ne $parsedBody -and $parsedBody.PSObject.Properties.Name -contains 'error') { $parsedBody.error.message } else { $null }
        vendorHttpStatus = $null
    }
    rawVendorCapture = [ordered]@{
        available      = $false
        captureRoot    = $CaptureDir
        correlationId  = $null
        exchangeCount  = 0
        exchanges      = @()
        reason         = 'resolved after the exchange by step 08; not asserted here'
    }
}

$obsStamp = $stampUtc -replace '[:.]', '-'
$obsPath = Join-Path $ObservationsDir "observation-$Interval-$obsStamp.json"
# Serialise the observation, then splice the daemon's response text back in as raw JSON.
#
# Why splicing rather than embedding the body as a PowerShell string: a stored string would
# double-encode it ("{\"ok\":true,...}") and destroy the digest input just as surely as
# stripping the milliseconds did. Inserting the original text as a JSON object keeps both the
# schema and the values byte-identical to what the daemon returned.
#
# The marker is generated per run and cannot occur inside the body, so the replacement is
# unambiguous and touches exactly one location.
$bodyMarker = "__W17_RESPONSE_BODY_$([guid]::NewGuid().ToString('N'))__"
$observation.response.body = $bodyMarker
$obsJson = $observation | ConvertTo-Json -Depth 12

if ($null -ne $responseBodyJson) {
    $bodyJsonVerbatim = $responseBodyJson.Trim()
} elseif ($null -ne $parsedBody) {
    # No text retained (should not happen on any real path); fall back rather than emit a marker.
    $bodyJsonVerbatim = $parsedBody | ConvertTo-Json -Depth 12 -Compress
} else {
    $bodyJsonVerbatim = 'null'
}
# Reject an unusable splice instead of writing a marker into evidence.
if ($bodyJsonVerbatim -notmatch '^[\[{]' -and $bodyJsonVerbatim -ne 'null') {
    Write-Fail 'refusing to write an observation whose response body is not JSON'
    Write-Note 'The response text was not a JSON object or array; the record would be unverifiable.'
    exit 4
}
$obsJson = $obsJson.Replace("`"$bodyMarker`"", $bodyJsonVerbatim)

[System.IO.File]::WriteAllText($obsPath, $obsJson, (New-Object System.Text.UTF8Encoding($false)))
$latestPath = Join-Path $ObservationsDir 'observation-latest.json'
[System.IO.File]::WriteAllText($latestPath, $obsJson, (New-Object System.Text.UTF8Encoding($false)))

Write-Ok "observation written: $obsPath"
Write-Ok "observation-latest : $latestPath"
Write-Ok "classification     : $classification"

# -- 08 capture join (read-only) -----------------------------------------------------------
Write-Head '08-capture-join'

Start-Sleep -Seconds 2   # the daemon writes the capture at the transport seam, synchronously
$matching = @()
$newFiles = @()
if (Test-Path -LiteralPath $CaptureDir) {
    $now = @(Get-ChildItem -LiteralPath $CaptureDir -Filter 'raw-exchange-*.json' -ErrorAction SilentlyContinue)
    foreach ($f in $now) {
        if (-not $preExistingHashes.ContainsKey($f.Name)) { $newFiles += $f.Name }
    }
    foreach ($f in $now) {
        try {
            $doc = Get-Content -LiteralPath $f.FullName -Raw | ConvertFrom-Json
            if ($doc.correlationId -eq $correlationId) { $matching += $f.Name }
        } catch { }
    }
}

Write-Ok "new capture files since this run: $($newFiles.Count)"
foreach ($f in $newFiles) { Write-Note $f }
Write-Ok "captures matching ${correlationId}: $($matching.Count)"
foreach ($f in $matching) { Write-Note $f }

if ($matching.Count -eq 0) {
    Write-Warn2 'NO capture matches this correlation id.'
    Write-Note 'The request may still have succeeded -- but the raw wire is now UNVERIFIABLE,'
    Write-Note 'exactly as in attempt 2. w17-validate will report VL-RAW-01 BLOCKED.'
    Write-Note 'Do NOT associate any other capture file with this attempt.'
} else {
    $first = $matching[0]
    Write-Ok "raw exchange captured: $first"
    Write-Note "Path: $(Join-Path $CaptureDir $first)"
}

# -- 09 summary ----------------------------------------------------------------------------
Write-Head '09-summary'
Write-Note "correlationId : $correlationId"
Write-Note "httpStatus    : $httpStatus"
Write-Note "durationMs    : $durationMs"
Write-Note "observation   : $obsPath"
Write-Note "capture       : $(if ($matching.Count -gt 0) { $matching[0] } else { 'NONE -- raw wire unverified' })"
Write-Note "marker        : $MarkerPath"
Write-Note ''
Write-Note 'Next (offline, no vendor request):'
Write-Note "  node `"$IpdRoot\evidence\dhan-w17-e4\scripts\w17-revalidate.mjs`" ``"
Write-Note "       --observation `"$obsPath`" ``"
Write-Note "       --raw-capture-dir `"$CaptureDir`" ``"
Write-Note "       --out `"$(Join-Path $PackageDir 'validation')`""
Write-Note ''
Write-Note 'W-17 remains NOT VENDOR-QUALIFIED regardless of this run''s classification.'

exit 0
