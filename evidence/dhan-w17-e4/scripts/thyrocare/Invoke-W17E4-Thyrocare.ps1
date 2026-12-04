#Requires -Version 5.1
<#
.SYNOPSIS
    W-17 E4 O3 -- Thyrocare historical qualification, with an INFY same-window control.

.DESCRIPTION
    Issues AT MOST ONE live Dhan historical request per invocation through the local IPD
    market-data daemon (POST http://127.0.0.1:8791/v1/historical), then writes an observation
    record in the exact envelope shape `w17-validate.mjs` / `w17-revalidate.mjs` consume.

    The intended run is EXACTLY TWO requests: one -Target THYROCARE, one -Target INFY_CONTROL.
    Each invocation is independently one-shot, guarded by its own marker, in its own package.

.WHY THIS SCRIPT EXISTS (and is not Invoke-W17E4-Attempt3.ps1)
    Attempt 3's script hard-codes a single frozen window (EQ_INFY_IN 2026-11-26..2026-11-27)
    in one hashtable, and w17-execute.mjs hard-asserts a different window at EX-GATE-04
    (2026-12-02..2026-12-04). Neither can express a 2025 corporate-action window, and the O3
    plan needs two different instruments in the SAME window. This script parameterises the
    target while keeping every other mechanic identical to attempt 3: marker-before-request,
    field-by-field body guard, capture join by correlation id, no retry on any outcome.

.WHAT IT DOES NOT DO
    It does not retry. It does not substitute an instrument, a window or an interval. It does
    not read or log credential material. It does not contact the vendor itself -- every request
    goes through the daemon, which owns the credential and the capture seam.

.PARAMETER Target
    THYROCARE    primary -- O3 corporate-action reachability target (2:1 bonus, ex 2025-11-28)
    INFY_CONTROL same window, no corporate action -- separates vendor 2025 coverage from
                 this-window coverage so a failure can be attributed rather than guessed.

.PARAMETER Execute
    Without it this is a DRY RUN: nothing is sent, nothing is written.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\Invoke-W17E4-Thyrocare.ps1 -Target THYROCARE
    powershell -ExecutionPolicy Bypass -File .\Invoke-W17E4-Thyrocare.ps1 -Target THYROCARE -Execute
    powershell -ExecutionPolicy Bypass -File .\Invoke-W17E4-Thyrocare.ps1 -Target INFY_CONTROL -Execute

.NOTES
    Exit codes: 0 ok/dry-run, 2 guard failure, 3 package already used, 4 request failed.
#>
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('THYROCARE', 'INFY_CONTROL')]
    [string] $Target,

    [Parameter(Mandatory = $false)][switch] $Execute,
    [Parameter(Mandatory = $false)][string] $IpdRoot = 'H:\IIPS\iips-production-market-data',
    [Parameter(Mandatory = $false)][string] $PackageRoot = 'H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4-o3-thyrocare',
    [Parameter(Mandatory = $false)][string] $CaptureDir = 'H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\observations\raw-exchanges',
    [Parameter(Mandatory = $false)][string] $DaemonHost = '127.0.0.1',
    [Parameter(Mandatory = $false)][int] $DaemonPort = 8791,
    [Parameter(Mandatory = $false)][string] $Interval = '1D',
    [Parameter(Mandatory = $false)][int] $TimeoutMs = 60000
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# -- Frozen target table ---------------------------------------------------------------------
# These are NOT parameters. Changing them changes what this run measures. The window is the
# O3 window fixed by the frozen expectations record; the identities are the P7-qualified ones.
$Targets = @{
    THYROCARE = @{
        CompanyId        = 'EQ_THYROCARE_IN'
        ExchangeSegment  = 'NSE_EQ'
        Isin             = 'INE594H01019'
        SecurityId       = '17032'
        Instrument       = 'EQUITY'
        CallerFromDate   = '2025-11-14'
        CallerToDate     = '2025-12-12'
        VendorExclToDate = '2025-12-13'
        ExpectedBars     = 21
        Role             = 'PRIMARY - O3 corporate-action reachability (2:1 bonus, ex 2025-11-28)'
    }
    INFY_CONTROL = @{
        CompanyId        = 'EQ_INFY_IN'
        ExchangeSegment  = 'NSE_EQ'
        Isin             = 'INE009A01021'
        SecurityId       = '1594'
        Instrument       = 'EQUITY'
        CallerFromDate   = '2025-11-14'
        CallerToDate     = '2025-12-12'
        VendorExclToDate = '2025-12-13'
        ExpectedBars     = 21
        Role             = 'CONTROL - same window, no corporate action'
    }
}

$T = $Targets[$Target]

$TokenEnv = 'IIPS_MARKET_DATA_TRANSPORT_TOKEN'
$CaptureEnv = 'IIPS_DHAN_HTTP_CAPTURE_PATH'

# Only the daily endpoint is implemented. validateDhanHistoricalRequest refuses every other
# interval before transport, so catch it here with a clearer message rather than a 400 later.
if ($Interval -ne '1D') {
    Write-Host "  [FAIL]    interval '$Interval' is not implemented: Dhan serves intraday candles on" -ForegroundColor Red
    Write-Host "            POST /charts/intraday, which this boundary does not request. Only 1D is accepted." -ForegroundColor Red
    exit 2
}

function Write-Head([string] $Text) { Write-Host ''; Write-Host "== $Text" -ForegroundColor White }
function Write-Ok([string] $Text)   { Write-Host "  [OK]      $Text" -ForegroundColor Green }
function Write-Warn2([string] $Text) { Write-Host "  [WARN]    $Text" -ForegroundColor Yellow }
function Write-Fail([string] $Text) { Write-Host "  [FAIL]    $Text" -ForegroundColor Red }
function Write-Note([string] $Text) { Write-Host "            $Text" -ForegroundColor DarkGray }

function Get-Sha256Hex([string] $Text) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
        return ($sha.ComputeHash($bytes) | ForEach-Object { $_.ToString('x2') }) -join ''
    } finally { $sha.Dispose() }
}

# -- Paths -----------------------------------------------------------------------------------
$PackageDir     = Join-Path $PackageRoot $Target
$ObservationsDir = Join-Path $PackageDir 'observations'
$MarkerPath     = Join-Path $PackageDir 'LIVE_REQUEST_ATTEMPTED.txt'

Write-Head '01-plan'
Write-Host (" MODE: {0}" -f $(if ($Execute) { 'LIVE -- exactly one request will be issued' } else { 'DRY RUN -- no request, no files written' }))
Write-Note "target        : $Target"
Write-Note "role          : $($T.Role)"
Write-Note "companyId     : $($T.CompanyId)"
Write-Note "identity      : securityId=$($T.SecurityId) instrument=$($T.Instrument) isin=$($T.Isin)"
Write-Note "caller window : $($T.CallerFromDate) .. $($T.CallerToDate) (inclusive)"
Write-Note "vendor bound  : toDate=$($T.VendorExclToDate) (exclusive; the daemon derives this)"
Write-Note "expected bars : $($T.ExpectedBars)"
Write-Note "package       : $PackageDir"

# -- 02 request body (caller payload to the DAEMON) -------------------------------------------
Write-Head '02-request'

$RequestBody = [ordered]@{
    companyId       = $T.CompanyId
    exchangeSegment = $T.ExchangeSegment
    isin            = $T.Isin
    interval        = $Interval
    fromDate        = $T.CallerFromDate
    toDate          = $T.CallerToDate
}
$RequestBodyJson = ($RequestBody | ConvertTo-Json -Compress)

Write-Note "endpoint      : POST http://$DaemonHost`:$DaemonPort/v1/historical"
Write-Note "body          : $RequestBodyJson"
Write-Note "caller window : $($T.CallerFromDate) .. $($T.CallerToDate) (inclusive)"
Write-Note "vendor bound  : toDate=$($T.VendorExclToDate) (exclusive; the daemon derives this)"

# Guard the exact body this run authorises. Field-by-field, not a string compare: PowerShell
# 5.1 and 7 differ in JSON escaping and ordering, and a string compare would fail on cosmetics
# while the body was in fact correct.
$expectedFields = [ordered]@{
    companyId       = $T.CompanyId
    exchangeSegment = $T.ExchangeSegment
    isin            = $T.Isin
    interval        = $Interval
    fromDate        = $T.CallerFromDate
    toDate          = $T.CallerToDate
}
$bodyMismatch = @()
foreach ($k in $expectedFields.Keys) {
    if ($RequestBody[$k] -ne $expectedFields[$k]) {
        $bodyMismatch += "$k expected '$($expectedFields[$k])' got '$($RequestBody[$k])'"
    }
}
foreach ($k in @($RequestBody.Keys | Where-Object { -not $expectedFields.Contains($_) })) {
    $bodyMismatch += "unexpected field '$k'"
}
if ($bodyMismatch.Count -gt 0) {
    Write-Fail 'the daemon-bound body does not match the authorised body'
    foreach ($m in $bodyMismatch) { Write-Note "- $m" }
    exit 2
}
Write-Ok 'daemon-bound body matches the authorised body field-for-field'

# The body guard above proves the body equals the frozen table. It cannot notice that the
# frozen table itself pairs one company's id with another company's ISIN, because both
# sides would agree. Check the pairing against the governed registry, so a copy/paste
# identity error fails HERE rather than being discovered after a consumed request.
$IsinOwner = @{
    'EQ_THYROCARE_IN' = 'INE594H01019'
    'EQ_INFY_IN'      = 'INE009A01021'
}
$expectedIsin = $IsinOwner[$T.CompanyId]
if ($null -eq $expectedIsin -or $IsinOwner.ContainsKey($T.CompanyId) -eq $false) {
    Write-Fail "companyId '$($T.CompanyId)' has no governed ISIN pairing on record"
    exit 2
}
if ($T.Isin -ne $expectedIsin) {
    Write-Fail "identity pairing is inconsistent: $($T.CompanyId) is recorded with ISIN $expectedIsin, but table carries $($T.Isin)"
    exit 2
}
Write-Ok "identity pairing consistent: $($T.CompanyId) <-> $($T.Isin)"
Write-Note 'NOTE: this is the DAEMON payload. The VENDOR body gains expiryCode and loses interval'
Write-Note '      after the 11012c2 correction -- verify that in the raw capture, not here.'

# -- 03 daemon reachability (read-only, no vendor egress) -------------------------------------
Write-Head '03-daemon'

# Authoritative env resolution. `$env:$TokenEnv` is NOT valid PowerShell: the $env: drive
# does not accept a variable for its name, so the expression yields $null and the script
# reports "transport token missing" on a host where the credential IS present. Read the
# named variable through the provider instead.
#
# The no-scope overload is deliberate: it is the exact form validated on the Windows
# execution host (Windows PowerShell 5.1), which searches Process, then User, then Machine.
# Do NOT "simplify" this back to the $env: form, and do not assume a scope argument is
# portable to 5.1 without re-testing on the host.
$token = [string] [Environment]::GetEnvironmentVariable($TokenEnv)
if ([string]::IsNullOrWhiteSpace($token)) {
    Write-Fail "$TokenEnv is not set in this session"
    Write-Note 'Set it in the SAME window before running this script.'
    exit 2
}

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

$healthUri = "http://$DaemonHost`:$DaemonPort/v1/health"
try {
    $health = Invoke-WebRequest -Uri $healthUri -UseBasicParsing -TimeoutSec 5 `
        -Headers @{ Authorization = "Bearer $token" } -ErrorAction Stop
    if ($health.StatusCode -ne 200) { Write-Fail "health returned HTTP $($health.StatusCode)"; exit 2 }
    Write-Ok 'health: HTTP 200'
} catch {
    Write-Fail "health check failed: $($_.Exception.Message)"
    exit 2
}

# -- 04 capture configuration (read-only) -----------------------------------------------------
Write-Head '04-capture'

$captureEnv = [string] [Environment]::GetEnvironmentVariable($CaptureEnv)
if ([string]::IsNullOrWhiteSpace($captureEnv)) {
    Write-Warn2 "$CaptureEnv is unset in this shell -- the request will succeed but the raw wire"
    Write-Note 'will be UNVERIFIABLE (VL-RAW-01 BLOCKED). Set it in the session that started the'
    Write-Note 'daemon, then restart the daemon. This script does not fix that for you.'
} else {
    Write-Ok "capture path in this shell: $captureEnv"
    Write-Note 'The daemon inherits its start-time environment. A value set here proves nothing'
    Write-Note 'about the DAEMON; Test-W17E4-DaemonCaptureConfig.ps1 -Execute is what proves it.'
}

$preExistingHashes = @{}
if (Test-Path -LiteralPath $CaptureDir) {
    foreach ($f in @(Get-ChildItem -LiteralPath $CaptureDir -Filter 'raw-exchange-*.json' -ErrorAction SilentlyContinue)) {
        $preExistingHashes[$f.Name] = $true
    }
}
Write-Note "pre-existing captures in $CaptureDir : $($preExistingHashes.Count)"

# -- 05 marker + one-shot enforcement ---------------------------------------------------------
Write-Head '05-one-shot'

if (Test-Path -LiteralPath $MarkerPath) {
    Write-Fail 'a previous attempt already ran against this package:'
    Write-Note $MarkerPath
    Write-Note 'Refusing to issue a second request. Use a fresh package directory for a new attempt.'
    exit 3
}
Write-Ok 'no marker present -- this package has not been used'

if (-not $Execute) {
    Write-Head 'DRY RUN -- nothing sent, nothing written'
    Write-Note "Re-run with -Target $Target -Execute to issue the single authorised request."
    exit 0
}

if (-not (Test-Path -LiteralPath $PackageDir)) { New-Item -ItemType Directory -Path $PackageDir -Force | Out-Null }
if (-not (Test-Path -LiteralPath $ObservationsDir)) { New-Item -ItemType Directory -Path $ObservationsDir -Force | Out-Null }

# Marker BEFORE the request: a crash mid-flight must not allow a silent second attempt.
$correlationId = [guid]::NewGuid().ToString()
$stampUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$markerLines = @(
    "W-17 E4 O3 THYROCARE -- LIVE REQUEST ATTEMPTED ($Target)",
    "attemptedAtUtc   : $stampUtc",
    "correlationId    : $correlationId",
    "target           : $Target",
    "companyId        : $($T.CompanyId)",
    "endpoint         : POST http://$DaemonHost`:$DaemonPort/v1/historical",
    "daemonBoundBody  : $RequestBodyJson",
    "callerFromDate   : $($T.CallerFromDate)",
    "callerToDate     : $($T.CallerToDate)",
    "vendorExclusive  : $($T.VendorExclToDate)",
    "captureDir       : $CaptureDir",
    "packageDir       : $PackageDir",
    "captureEnvInShell: $([string][Environment]::GetEnvironmentVariable($CaptureEnv))",
    "issuedBy         : Invoke-W17E4-Thyrocare.ps1",
    '',
    'This marker is written BEFORE the request. Its presence forbids a second run against',
    'this package. It does not by itself prove a request reached the vendor.',
    ''
)
[System.IO.File]::WriteAllLines($MarkerPath, $markerLines, (New-Object System.Text.UTF8Encoding($false)))
Write-Ok "marker written: $MarkerPath"
Write-Ok "correlationId: $correlationId"

# -- 06 the request ---------------------------------------------------------------------------
Write-Head '06-request-sent'

$uri = "http://$DaemonHost`:$DaemonPort/v1/historical"
# W-24 trace contract. BOTH headers are mandatory: supplying only the action id is not
# "untraced", it is a PRESENT-but-incomplete trace, which the daemon rejects at the
# boundary with HTTP 400 CONTRACT_MISMATCH -- before the request reaches the service, the
# adapter, or the vendor. That is what consumed the 2026-12-04 O3 requests (50 ms / 6 ms,
# empty body). The action id is adopted by the daemon as the capture correlation id, so
# omitting the version header also makes the raw capture unjoinable.
$headers = @{
    Authorization        = "Bearer $token"
    'Content-Type'       = 'application/json'
    'X-IIPS-Trace-Version' = '1'
    'X-IIPS-Action-Id'     = $correlationId
}

$httpStatus = $null
$bodyText = $null
$durationMs = $null
$transportError = $null
$bodyCaptureMethod = $null
$sw = [System.Diagnostics.Stopwatch]::StartNew()
try {
    $resp = Invoke-WebRequest -Uri $uri -Method Post -Body $RequestBodyJson -Headers $headers `
        -ContentType 'application/json' -UseBasicParsing -TimeoutSec ([int]([Math]::Ceiling($TimeoutMs / 1000))) -ErrorAction Stop
    $durationMs = $sw.ElapsedMilliseconds
    $httpStatus = [int] $resp.StatusCode
    $bodyText = [string] $resp.Content
    $bodyCaptureMethod = 'SUCCESS_RESPONSE_CONTENT'
} catch {
    $durationMs = $sw.ElapsedMilliseconds
    $transportError = $_.Exception.Message
    $resp = $null
    try { $resp = $_.Exception.Response } catch { $resp = $null }
    if ($null -ne $resp) {
        # Windows PowerShell 5.1 hands back HttpWebResponse (GetResponseStream); PowerShell 7
        # hands back HttpResponseMessage (Content.ReadAsStringAsync). The previous version
        # only implemented the first, and silently swallowed the failure, so a daemon 400
        # carrying {"error":{"code":"CONTRACT_MISMATCH",...}} was recorded as bodyBytes: 0
        # with no failure code -- the diagnostic was lost at exactly the moment it mattered.
        try { $httpStatus = [int] $resp.StatusCode } catch { $httpStatus = $null }
        try {
            if ($null -ne $resp.PSObject.Methods['GetResponseStream']) {
                $stream = $resp.GetResponseStream()
                if ($null -ne $stream) {
                    $reader = New-Object System.IO.StreamReader($stream)
                    $bodyText = $reader.ReadToEnd()
                    $reader.Dispose()
                    $bodyCaptureMethod = 'ERROR_STREAM'
                }
            } elseif ($null -ne $resp.Content -and $null -ne $resp.Content.PSObject.Methods['ReadAsStringAsync']) {
                $bodyText = [string] $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
                $bodyCaptureMethod = 'ERROR_CONTENT'
            }
        } catch { $bodyCaptureMethod = 'ERROR_BODY_UNREADABLE' }
    } else {
        $bodyCaptureMethod = 'NO_RESPONSE_OBJECT'
    }
} finally { $sw.Stop() }

$parsedBody = $null
if (-not [string]::IsNullOrWhiteSpace($bodyText)) {
    try { $parsedBody = $bodyText | ConvertFrom-Json } catch { $parsedBody = $null }
}

# The daemon's response text, verbatim, kept for the observation body.
#
# Round-tripping the response through ConvertFrom-Json -> ConvertTo-Json is NOT lossless for
# this payload. The producer emits candle instants via Date.toISOString(), which always
# carries three fractional digits ("2025-11-13T18:30:00.000Z"); PowerShell's serializer
# re-emits the same instant WITHOUT them ("2025-11-13T18:30:00Z"). The provenance
# contentDigest hashes candleStart/candleEnd as strings, so the observation on disk no longer
# reproduced the digest recorded over the producer's array (VL-STR-07 FAIL on the 2026-12-04
# O3 run: recorded 57147dff… vs recomputed 0f7afe8f…).
#
# The fix is to keep the bytes. Every PowerShell-structural field is still written from the
# parsed object; only response.body is spliced back as the original text, so the recorded
# digest is recomputable and no value is ever normalized.
$responseBodyJson = if (-not [string]::IsNullOrWhiteSpace($bodyText)) { $bodyText } else { $null }

if ($null -ne $httpStatus) {
    Write-Host "  HTTP $httpStatus in $durationMs ms" -ForegroundColor $(if ($httpStatus -eq 200) { 'Green' } else { 'Red' })
} else {
    Write-Fail "transport failure: $transportError"
}
if (-not [string]::IsNullOrWhiteSpace($bodyText)) {
    $preview = if ($bodyText.Length -gt 400) { $bodyText.Substring(0, 400) + '...' } else { $bodyText }
    Write-Note "body: $preview"
}

$returnedCount = $null
if ($null -ne $parsedBody -and $parsedBody.PSObject.Properties.Name -contains 'result') {
    $r = $parsedBody.result
    if ($null -ne $r -and $r.PSObject.Properties.Name -contains 'returnedCandleCount') {
        $returnedCount = [int] $r.returnedCandleCount
    }
}
if ($null -ne $returnedCount) {
    if ($returnedCount -eq $T.ExpectedBars) {
        Write-Ok "returnedCandleCount: $returnedCount (matches the expected $($T.ExpectedBars))"
    } else {
        Write-Warn2 "returnedCandleCount: $returnedCount -- expected $($T.ExpectedBars)"
        Write-Note 'Not necessarily a failure, but it is a DIFFERENT observation. Record it as such.'
        Write-Note 'Do not retry; the one-shot marker already exists.'
    }
}

if ($null -ne $httpStatus -and $httpStatus -ge 200 -and $httpStatus -lt 300) {
    $classification = 'SUCCESS'
} elseif ($null -ne $httpStatus -and $httpStatus -ge 400) {
    $classification = 'FAILED'
} elseif ($null -ne $transportError) {
    $classification = 'FAILED'
} else {
    $classification = 'MALFORMED'
}

# -- 06b failure classification ---------------------------------------------------------------
# The daemon always returns {"error":{"code","message"}} on a non-2xx. Keep the code, the
# message and (when present) the vendor status, and state plainly whether the failure
# happened inside the daemon or was a vendor response -- the O3 record could not tell
# these apart, so the 400 was reported with no cause at all.
$script:daemonFailureCode = $null
$script:daemonFailureMessage = $null
$script:daemonVendorStatus = $null
$script:daemonFailureOrigin = $null
if ($null -ne $parsedBody -and $parsedBody.PSObject.Properties.Name -contains 'error') {
    $err = $parsedBody.error
    if ($null -ne $err) {
        if ($err.PSObject.Properties.Name -contains 'code') { $script:daemonFailureCode = [string] $err.code }
        if ($err.PSObject.Properties.Name -contains 'message') { $script:daemonFailureMessage = [string] $err.message }
        if ($err.PSObject.Properties.Name -contains 'vendorHttpStatus') { $script:daemonVendorStatus = $err.vendorHttpStatus }
    }
}
if ($null -ne $script:daemonFailureCode) {
    # A vendor status present on the envelope means the failure is downstream of egress.
    # Its absence means the daemon itself refused the request. This is the distinction the
    # O3 evidence lacked, and it is what separates "identity rejected" from "vendor said no".
    if ($null -ne $script:daemonVendorStatus) { $script:daemonFailureOrigin = 'VENDOR_RESPONSE' }
    else { $script:daemonFailureOrigin = 'DAEMON_PRE_EGRESS' }
    Write-Fail "daemon refused: $($script:daemonFailureCode) ($($script:daemonFailureOrigin))"
    Write-Note $script:daemonFailureMessage
}

# -- 07 observation record --------------------------------------------------------------------

# The HEAD actually in force when the request went out. A literal 'UNRECORDED' made the
# record unable to prove which code produced it -- the O3 execution had to rely on the
# preflight log for this, which is not the same artifact.
$repoHead = 'UNRECORDED'
try {
    $headOut = & git -C $IpdRoot rev-parse HEAD 2>$null
    if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($headOut)) {
        $repoHead = ([string]$headOut).Trim()
    }
} catch { $repoHead = 'UNRECORDED' }
$observation = [ordered]@{
    schemaVersion  = 1
    recordId       = 'DHAN-W17-E4-OBSERVATION'
    observationId  = "W17-E4O3-$($stampUtc -replace '[:.]', '')"
    correlationId  = $correlationId
    generatedAtUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    repositoryHead = $repoHead
    vendorStatus   = 'NOT_VENDOR_QUALIFIED'
    target         = [ordered]@{
        label            = $Target
        role             = $T.Role
        companyId        = $T.CompanyId
        exchangeSegment  = $T.ExchangeSegment
        isin             = $T.Isin
        dhanSecurityId   = $T.SecurityId
        expectedBars     = $T.ExpectedBars
    }
    invocation     = [ordered]@{
        route             = 'POST /v1/historical'
        daemonBaseUrl     = "http://$DaemonHost`:$DaemonPort"
        interval          = $Interval
        authorizationFlag = '-Execute'
        requestsIssued    = 1
        retried           = $false
    }
    request        = [ordered]@{
        identity              = [ordered]@{
            companyId       = $T.CompanyId
            exchangeSegment = $T.ExchangeSegment
            isin            = $T.Isin
            dhanSecurityId  = $T.SecurityId
        }
        daemonBoundBody       = $RequestBodyJson
        daemonBoundBodySha256 = (Get-Sha256Hex $RequestBodyJson)
        callerFromDate        = $T.CallerFromDate
        callerToDate          = $T.CallerToDate
        vendorExclusiveToDate = $T.VendorExclToDate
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
        bodyBytes     = if ($null -ne $bodyText) { [System.Text.Encoding]::UTF8.GetByteCount($bodyText) } else { 0 }
        bodySha256    = if ($null -ne $bodyText -and $bodyText.Length -gt 0) { Get-Sha256Hex $bodyText } else { $null }
        bodyCaptureMethod = $bodyCaptureMethod
        transportError = $transportError
        returnedCandleCount = $returnedCount
    }
    outcome        = [ordered]@{
        classification   = $classification
        ok               = ($classification -eq 'SUCCESS')
        failureCode      = $script:daemonFailureCode
        failureMessage   = $script:daemonFailureMessage
        vendorHttpStatus = $script:daemonVendorStatus
        failureOrigin    = $script:daemonFailureOrigin
    }
    # rawVendorCapture is deliberately absent here: it is assigned in step 08, after the
    # join, so it can never be written as a placeholder that contradicts reality.
    evidenceStatus   = 'PENDING_CAPTURE_JOIN'
}

$obsStamp = $stampUtc -replace '[:.]', '-'
$obsPath = Join-Path $ObservationsDir "observation-$Interval-$obsStamp.json"
# The record is written AFTER the capture join (step 08) so that rawVendorCapture reflects
# what actually happened. Previously it was written here with `available = $false` and
# `reason = 'resolved after the exchange by step 08'` and never updated, so a successful
# historical response was recorded as capture-less even when a capture existed.

# -- 08 capture join (read-only) ---------------------------------------------------------------
Write-Head '08-capture-join'

Start-Sleep -Seconds 2   # the daemon writes the capture at the transport seam, synchronously
$matching = @()
$newFiles = @()
if (Test-Path -LiteralPath $CaptureDir) {
    $now = @(Get-ChildItem -LiteralPath $CaptureDir -Filter 'raw-exchange-*.json' -ErrorAction SilentlyContinue)
    foreach ($f in $now) { if (-not $preExistingHashes.ContainsKey($f.Name)) { $newFiles += $f.Name } }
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

$captureJoined = ($matching.Count -gt 0)
if (-not $captureJoined) {
    Write-Warn2 'NO capture matches this correlation id.'
    Write-Note 'The request may still have succeeded -- but the raw wire is now UNVERIFIABLE.'
    Write-Note 'Do NOT associate any other capture file with this attempt.'
} else {
    Write-Ok "raw exchange captured: $($matching[0])"
    Write-Note 'Next: confirm the VENDOR body carries expiryCode and NOT interval:'
    Write-Note "  Get-Content '$CaptureDir\$($matching[0])' | Select-String '\"expiryCode\":0','\"interval\"'"
}

# ── evidence gate BEFORE any candle claim ───────────────────────────────────────────────────
# A candle count is only auditable if the raw exchange that produced it is retained. Without a
# joined capture the returned candles are NOT evidence of anything, so the record says so and
# the run does not report a clean exit. Repeating a request does not fix this: an uncaptured
# success is permanently uncapturable, and the package is already consumed.
$evidenceStatus = if (-not $captureJoined) {
    'NO_CAPTURE_JOINED'
} elseif ($null -ne $returnedCount -and $returnedCount -gt 0) {
    'CAPTURE_JOINED_WITH_CANDLES'
} elseif ($null -ne $returnedCount) {
    'CAPTURE_JOINED_EMPTY'
} else {
    'CAPTURE_JOINED_NO_CANDLE_COUNT'
}

$observation.rawVendorCapture = [ordered]@{
    available      = $captureJoined
    captureRoot    = $CaptureDir
    correlationId  = $(if ($captureJoined) { $correlationId } else { $null })
    exchangeCount  = $matching.Count
    exchanges      = @($matching)
    reason         = $(if ($captureJoined) { 'joined by correlationId at the transport seam' } else { 'no capture file carries this correlation id' })
}
$observation.evidenceStatus = $evidenceStatus
# A candle claim is contingent on the capture. Keep it visible but explicitly non-evidential.
$observation.candleClaimIsAuditable = ($captureJoined -and $null -ne $returnedCount -and $returnedCount -gt 0)

# Serialise the observation, then splice the daemon's response text back in as raw JSON.
#
# Why splicing rather than ConvertTo-Json with a pre-rendered string: embedding the body as a
# PowerShell string would double-encode it ("{\"ok\":true,...}") and destroy the digest input
# just as surely as stripping the milliseconds did. Inserting the original text as a JSON
# object keeps both the schema and the values byte-identical to what the daemon returned.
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
Write-Ok "evidenceStatus: $evidenceStatus"

if ($captureJoined) {
    Write-Ok 'capture joined: returned candles are auditable against the raw exchange'
} else {
    Write-Fail 'NO capture joined: any returned candles are NOT auditable evidence'
    Write-Note 'Do not treat this run as historical evidence, and do not re-send a request to'
    Write-Note 'obtain a capture -- the package is consumed and capture is a property of the'
    Write-Note 'exchange that already happened.'
}

# -- summary ------------------------------------------------------------------------------------
Write-Head 'SUMMARY'
Write-Note "target        : $Target"
Write-Note "classification: $classification"
Write-Note "httpStatus    : $httpStatus"
Write-Note "correlationId : $correlationId"
Write-Note "observation   : $obsPath"
Write-Note 'qualification : NOT_VENDOR_QUALIFIED (a successful request does not qualify the vendor)'

if ($classification -ne 'SUCCESS') { exit 4 }
# A successful request whose exchange was not captured leaves W-17 E4 unable to reach a
# verdict. Exit distinctly so a driver script cannot mistake it for a usable run.
if (-not $captureJoined) { exit 5 }
exit 0
