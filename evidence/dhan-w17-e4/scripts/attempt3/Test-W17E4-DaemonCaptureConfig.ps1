<#
.SYNOPSIS
    W-17 E4 attempt-3 — prove the DAEMON process can write a raw capture.

.DESCRIPTION
    The whole point of attempt 3 is to capture the raw Dhan exchange with the same
    correlation id as the observation. Attempt 2 lost that because
    IIPS_DHAN_HTTP_CAPTURE_PATH was not in effect in the DAEMON's environment.

    Printing the variable in your PowerShell window proves NOTHING. Neither does
    Test-Path on the directory. Both can be true while the daemon is capture-blind.

    WHY THE DAEMON IS EXPECTED TO INHERIT IT
      windows-setup\03-Start-IipsServers.ps1 launches the daemon via
        Start-IipsService -Label 'ipd-market-data-daemon' -Environment $daemonEnv
      where $daemonEnv contains ONLY NODE_ENV, IIPS_MARKET_DATA_DAEMON_HOST,
      IIPS_MARKET_DATA_DAEMON_PORT and IIPS_MARKET_DATA_TRANSPORT_TOKEN.
      Start-IipsService applies that hashtable with Set-Item Env:\... — mutating the
      CALLER's process environment — and then calls Start-IipsNativeDetachedProcess,
      which invokes Win32 CreateProcess with lpEnvironment = NULL. NULL means
      "inherit the parent's environment block", so the daemon receives its four
      injected variables PLUS every variable already set in the session that ran the
      startup script. That is the intended (and commented) design.

    WHAT THIS SCRIPT DOES
      It does NOT read another process's environment block. There is no reliable
      native way to read a running child's environment from PowerShell 5.1 without
      Ptrace-class tricks, and ReadProcessMemory would need elevation and 64-bit
      pointer walking that would silently give wrong answers. Instead it proves the
      property that actually matters, empirically:

        Does the daemon write a capture document when asked to make an exchange?

      Step A proves the observation path survives authentication (no vendor egress).
      Step B proves the capture writer fires (no vendor egress) by inducing a
      transport failure the capture seam still records.
      Step C reads back the capture and verifies it carries the correlation id we
      supplied and that its request body hashes to what we sent.

    A capture written by THIS preflight is a test artifact. It is clearly stamped and
    it is NOT attempt-3 evidence. Delete it before the live run so step 04 of the
    execution script starts from a clean baseline.

.PARAMETER Execute
    Arms step B (the induced transport failure). Without it, only step A runs.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\Test-W17E4-DaemonCaptureConfig.ps1
    # read-only checks only: is the daemon up, is the token right.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\Test-W17E4-DaemonCaptureConfig.ps1 -Execute
    # adds the induced-transport-failure capture proof. Still no vendor request.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)][switch] $Execute,
    [Parameter(Mandatory = $false)][string] $IpdRoot = 'H:\IIPS\iips-production-market-data',
    [Parameter(Mandatory = $false)][string] $CaptureDir = '',
    [Parameter(Mandatory = $false)][string] $DaemonHost = '127.0.0.1',
    [Parameter(Mandatory = $false)][int] $DaemonPort = 8791,
    [Parameter(Mandatory = $false)][int] $WaitSeconds = 20
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$TokenEnv = 'IIPS_MARKET_DATA_TRANSPORT_TOKEN'
$CaptureEnv = 'IIPS_DHAN_HTTP_CAPTURE_PATH'

if ([string]::IsNullOrWhiteSpace($CaptureDir)) {
    $CaptureDir = Join-Path $IpdRoot 'evidence\dhan-w17-e4\observations\raw-exchanges'
}

function Write-Head([string] $Text) { Write-Host ''; Write-Host "== $Text" -ForegroundColor White }
function Write-Ok([string] $Text)   { Write-Host "  [OK]      $Text" -ForegroundColor Green }
function Write-Warn2([string] $Text) { Write-Host "  [WARN]    $Text" -ForegroundColor Yellow }
function Write-Fail([string] $Text) { Write-Host "  [FAIL]    $Text" -ForegroundColor Red }
function Write-Note([string] $Text) { Write-Host "            $Text" -ForegroundColor DarkGray }

$verdict = 'NOT_PROVEN'
$failures = New-Object System.Collections.Generic.List[string]

Write-Host '=============================================================' -ForegroundColor White
Write-Host ' W-17 E4 — DAEMON CAPTURE-CONFIG PREFLIGHT' -ForegroundColor White
Write-Host '=============================================================' -ForegroundColor White
if ($Execute) { Write-Host ' MODE: PROOF — will induce one local transport failure' -ForegroundColor Yellow }
else          { Write-Host ' MODE: OBSERVE — read-only checks only' -ForegroundColor Cyan }

# ── 01 session state (necessary, NOT sufficient) ───────────────────────────────────────────
Write-Head '01-session-environment'
Write-Note 'These describe THIS PowerShell window, not the daemon.'
Write-Note 'They are necessary preconditions for inheritance and prove nothing on their own.'

$shellCapture = [string] $env:IIPS_DHAN_HTTP_CAPTURE_PATH
if ([string]::IsNullOrWhiteSpace($shellCapture)) {
    Write-Warn2 "$CaptureEnv is UNSET in this session"
    Write-Note 'If you started the daemon from this same window before setting it, the daemon'
    Write-Note 'does not have it either. Restart the daemon from a window where it is set.'
    $failures.Add("$CaptureEnv unset in the launching session") | Out-Null
} else {
    Write-Ok "$CaptureEnv = $shellCapture"
    if ([IO.Path]::GetFullPath($shellCapture) -ne [IO.Path]::GetFullPath($CaptureDir)) {
        Write-Warn2 'that is NOT the directory the validator will read'
        Write-Note "expected by the runbook : $CaptureDir"
        Write-Note "set in this session     : $shellCapture"
        Write-Note 'A capture written elsewhere will never be joined to the observation.'
        $failures.Add('session capture dir differs from the validator read dir') | Out-Null
    } else {
        Write-Ok 'matches the directory w17-revalidate.mjs will read'
    }
}

$token = [string] $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN
if ([string]::IsNullOrWhiteSpace($token)) {
    Write-Fail "$TokenEnv is not set in this session"
    $failures.Add('transport token unset') | Out-Null
} else {
    Write-Ok "$TokenEnv present ($($token.Length) chars) — value never printed"
}

# ── 02 daemon identity and attribution ─────────────────────────────────────────────────────
Write-Head '02-daemon-process'

$owner = $null
try {
    $conn = Get-NetTCPConnection -LocalPort $DaemonPort -State Listen -ErrorAction Stop | Select-Object -First 1
    if ($null -ne $conn) { $owner = [int] $conn.OwningProcess }
} catch { $owner = $null }

if ($null -eq $owner) {
    Write-Fail "nothing listening on $DaemonHost`:$DaemonPort"
    Write-Note 'Start it with 03-Start-IipsServers.ps1 -StartMarketDataDaemon, or restart it'
    Write-Note 'from a session where the capture variable is set.'
    Write-Note ''
    Write-Host '  VERDICT: NOT_PROVEN — no daemon to prove anything about.' -ForegroundColor Red
    exit 2
}

$proc = Get-Process -Id $owner -ErrorAction SilentlyContinue
$cim = Get-CimInstance Win32_Process -Filter "ProcessId = $owner" -ErrorAction SilentlyContinue
$cmdLine = ''
if ($null -ne $cim -and $null -ne $cim.CommandLine) { $cmdLine = $cim.CommandLine }
$startedAt = if ($null -ne $proc) { $proc.StartTime } else { $null }

Write-Ok "listener PID $owner ($($proc.ProcessName))"
Write-Note "command line: $cmdLine"
if ($null -ne $startedAt) { Write-Note "started: $($startedAt.ToString('yyyy-MM-dd HH:mm:ss'))" }

if ($cmdLine -match 'dhan_local_daemon') {
    Write-Ok 'this really is the IPD market-data daemon entrypoint'
} else {
    Write-Warn2 'command line does not mention dhan_local_daemon.js'
    Write-Note 'Something else is holding 8791. Do not proceed until this is the daemon.'
    $failures.Add('listener is not the market-data daemon') | Out-Null
}

# ── 03 authenticated health ───────────────────────────────────────────────────────────────
Write-Head '03-health'
try {
    $health = Invoke-WebRequest -Uri "http://$DaemonHost`:$DaemonPort/v1/health" -UseBasicParsing -TimeoutSec 5 `
        -Headers @{ Authorization = "Bearer $token" } -ErrorAction Stop
    Write-Ok "health: HTTP $($health.StatusCode)"
    Write-Note "body: $($health.Content)"
} catch {
    Write-Fail "authenticated health failed: $($_.Exception.Message)"
    Write-Note 'A 401 means this session holds a different token than the daemon.'
    $failures.Add('health probe failed') | Out-Null
}

if (-not $Execute) {
    Write-Head 'VERDICT'
    Write-Host '  NOT_PROVEN — steps 01-03 cannot establish capture configuration.' -ForegroundColor Yellow
    Write-Note 'Re-run with -Execute to add the empirical capture proof (still no vendor request).'
    exit 0
}

# ── 04 STEP B — induce a local transport failure the capture seam will record ─────────────
Write-Head '04-capture-proof'
Write-Note 'Sending POST /v1/connection/verify {mode:"LOCAL_ONLY"} with a valid trace id.'
Write-Note 'LOCAL_ONLY performs no vendor egress. The capture seam records every HTTP exchange'
Write-Note 'the client makes, including a transport failure, so this proves the writer is armed'
Write-Note 'without spending a vendor request.'

if (-not (Test-Path -LiteralPath $CaptureDir)) {
    Write-Warn2 "capture directory absent: $CaptureDir"
    Write-Note 'The daemon creates it on first capture. That absence is itself uninformative.'
}

$before = @{}
if (Test-Path -LiteralPath $CaptureDir) {
    foreach ($f in @(Get-ChildItem -LiteralPath $CaptureDir -Filter 'raw-exchange-*.json' -ErrorAction SilentlyContinue)) {
        $before[$f.Name] = $true
    }
}

$proofId = [guid]::NewGuid().ToString()
$verifyBody = '{"mode":"LOCAL_ONLY"}'
$verifyUrl = "http://$DaemonHost`:$DaemonPort/v1/connection/verify"
Write-Note "proof correlation id: $proofId"

$verifyStatus = $null
try {
    $vr = Invoke-WebRequest -Uri $verifyUrl -Method POST -UseBasicParsing -TimeoutSec 30 `
        -Headers @{
            'Authorization'        = "Bearer $token"
            'X-IIPS-Trace-Version' = '1'
            'X-IIPS-Action-Id'     = $proofId
        } -ContentType 'application/json' -Body $verifyBody -ErrorAction Stop
    $verifyStatus = [int] $vr.StatusCode
} catch {
    try { $verifyStatus = [int] $_.Exception.Response.StatusCode } catch { $verifyStatus = $null }
}
Write-Ok "verifyConnection returned HTTP $verifyStatus (any status is acceptable here)"

# ── 05 look for a capture carrying the proof correlation id ────────────────────────────────
Write-Head '05-capture-readback'
Write-Note "polling $CaptureDir for up to $WaitSeconds s for a capture with correlationId $proofId"

$match = $null
$deadline = (Get-Date).AddSeconds($WaitSeconds)
while ((Get-Date) -lt $deadline) {
    if (Test-Path -LiteralPath $CaptureDir) {
        foreach ($f in @(Get-ChildItem -LiteralPath $CaptureDir -Filter 'raw-exchange-*.json' -ErrorAction SilentlyContinue)) {
            try {
                $doc = Get-Content -LiteralPath $f.FullName -Raw | ConvertFrom-Json
                if ($doc.correlationId -eq $proofId) { $match = $f; break }
            } catch { }
        }
    }
    if ($null -ne $match) { break }
    Start-Sleep -Seconds 1
}

if ($null -eq $match) {
    Write-Fail 'NO capture was written for the proof correlation id.'
    Write-Note ''
    Write-Note 'This is the attempt-2 failure mode. The daemon is capture-blind.'
    Write-Note 'The most likely cause: the variable was set AFTER the daemon started, in a'
    Write-Note 'different window, or not at all. Restart the daemon from a session where'
    Write-Note "  `$env:$CaptureEnv = '$CaptureDir'"
    Write-Note 'is already set, then re-run this preflight.'
    Write-Note ''
    Write-Host '  VERDICT: NOT_PROVEN — do NOT proceed to the live request.' -ForegroundColor Red
    exit 1
}

Write-Ok "capture written: $($match.FullName)"
$doc = Get-Content -LiteralPath $match.FullName -Raw | ConvertFrom-Json

Write-Note "correlationId  : $($doc.correlationId)"
Write-Note "exchangeSeq    : $($doc.exchangeSequence)"
Write-Note "outcome        : $($doc.outcome)"
Write-Note "capturedAtUtc  : $($doc.capturedAtUtc)"
if ($null -ne $doc.response) { Write-Note "httpStatus     : $($doc.response.httpStatus)" }
if ($null -ne $doc.transportFailure) { Write-Note "transportError : $($doc.transportFailure.errorClass)" }

# The capture must be internally consistent, not merely present.
$bodyMatches = $false
if ($null -ne $doc.request -and $doc.request.body -eq $verifyBody) { $bodyMatches = $true }
if ($bodyMatches) { Write-Ok 'captured request body equals what this preflight sent' }
else { Write-Fail 'captured request body does not match what was sent'; $failures.Add('capture body mismatch') | Out-Null }

if ($doc.correlationId -eq $proofId) { Write-Ok 'correlation id round-tripped through the daemon' }

# The capture must be secret-free: the credential header must be redacted.
$redacted = @()
if ($null -ne $doc.request -and $null -ne $doc.request.redactedHeaderNames) { $redacted = @($doc.request.redactedHeaderNames) }
if ($redacted.Count -gt 0) { Write-Ok "credential headers redacted: $($redacted -join ', ')" }
else { Write-Warn2 'no redacted header names recorded — check the capture writer' }

Write-Head 'VERDICT'
if ($failures.Count -eq 0) {
    Write-Host '  PROVEN — the daemon writes raw captures and correlates them correctly.' -ForegroundColor Green
    Write-Note 'The proof capture is a TEST ARTIFACT, not attempt-3 evidence.'
    Write-Note 'Delete it before the live run, so the execution script starts from a clean'
    Write-Note 'baseline (otherwise its "new captures" count is off by one):'
    Write-Note "  Remove-Item -LiteralPath '$($match.FullName)' -WhatIf"
    Write-Note 'Drop -WhatIf once the path above is confirmed to be the test artifact.'
    Write-Note 'Do NOT delete any other file in that directory.'
    exit 0
}
Write-Host '  NOT_PROVEN — see failures above.' -ForegroundColor Red
foreach ($f in $failures) { Write-Note "- $f" }
exit 1
