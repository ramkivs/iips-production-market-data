<#
.SYNOPSIS
    W-17 E4 attempt-3 -- prove the DAEMON process can write a raw capture.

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
      Start-IipsService applies that hashtable with Set-Item Env:\... -- mutating the
      CALLER's process environment -- and then calls Start-IipsNativeDetachedProcess,
      which invokes Win32 CreateProcess with lpEnvironment = NULL. NULL means
      "inherit the parent's environment block", so the daemon receives its four
      injected variables PLUS every variable already set in the session that ran the
      startup script. That is the intended (and commented) design.

    WHAT THIS SCRIPT DOES
      It does NOT read another process's environment block. There is no reliable
      native way to read a running child's environment from PowerShell 5.1, and
      ReadProcessMemory pointer-walking would need elevation and give wrong answers.
      Instead it proves the property that actually matters, empirically:

        Does the daemon write a capture document when it makes an exchange?

      CORRECTION (supersedes the first published version of this script)
        The first version tried to prove this with POST /v1/connection/verify
        {"mode":"LOCAL_ONLY"} and it could never have worked. LOCAL_ONLY returns
        BEFORE any HTTP call is made:

          dhan_api_client.ts:1218
            if (options?.localOnly === true || probeInstrument === null) {
              this.stateRecorder.recordLocalReadinessVerified();
              return { outcome: 'VERIFIED_LOCAL_ONLY', probeAttempted: false, ... };
            }

        `probeAttempted: false` is enforced by the schema validator
        (dhan_market_data_service.ts:855). No transport.send() follows, so the capture
        seam -- which runs inside the client's request path -- is never reached. The
        preflight therefore reported NOT_PROVEN on a daemon that may have been
        perfectly configured. That was a false negative in THIS TOOL, not a finding
        about the daemon.

      The only routes that reach a vendor exchange are the market-data ones
      (/v1/quotes, /v1/historical). There is no vendor-free way to exercise the
      capture seam. So -Execute sends ONE /v1/quotes request for a fixed instrument
      and accepts any response, including a vendor rejection: the capture is written
      before the outcome is interpreted, so a 4xx still proves the writer is armed.

    VENDOR EGRESS
      -Execute makes exactly one vendor request. That request is NOT authorised by
      the attempt-3 authorisation; it must be counted and authorised separately.
      The live attempt-3 request itself remains a second, distinct request.

    A capture written by this preflight is a TEST ARTIFACT. It is not attempt-3
    evidence. Delete it before the live run, or the execution script's "new captures"
    count will be off by one.

.PARAMETER Execute
    Arms the single vendor probe. Without it, only read-only checks run.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\Test-W17E4-DaemonCaptureConfig.ps1
    # read-only: is the daemon up, is the token right, is the dir right. No vendor egress.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\Test-W17E4-DaemonCaptureConfig.ps1 -Execute
    # adds ONE /v1/quotes request to prove the capture writer fires. VENDOR EGRESS.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)][switch] $Execute,
    # Read-back of a capture that ALREADY EXISTS. Sends nothing. Use it to re-check the
    # wire-body assertion against retained evidence without spending a vendor request.
    [Parameter(Mandatory = $false)][string] $ExistingCapture = '',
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

# StrictMode-safe property read.
#
# This script runs under `Set-StrictMode -Version Latest`, so touching a property that is
# absent from the object is a TERMINATING error, not $null. That is correct strictness, but
# it means every OPTIONAL field must be probed rather than assumed.
#
# FreshnessStatus is a conditional-shape contract: dhan_freshness_status.ts:92 emits
# calendarVersion / calendarIssue / ageBasis / sessionState ONLY when a freshness evaluation
# actually ran. On a cold quote cache (cacheState MISS) there is no entry to evaluate, so
# calendarAssessment is NOT_EVALUATED and those four keys are simply absent from the JSON.
# Reading $fresh.calendarVersion there throws. Reading it through this helper does not.
function Get-OptionalProperty {
    param($Object, [string] $Name)
    if ($null -eq $Object) { return $null }
    $prop = $Object.PSObject.Properties[$Name]
    if ($null -eq $prop) { return $null }
    return $prop.Value
}

$verdict = 'NOT_PROVEN'
$failures = New-Object System.Collections.Generic.List[string]
$token = $null

# Always drop the managed plaintext reference; .NET cannot guarantee immediate erasure.
try {
Write-Host '=============================================================' -ForegroundColor White
Write-Host ' W-17 E4 -- DAEMON CAPTURE-CONFIG PREFLIGHT' -ForegroundColor White
Write-Host '=============================================================' -ForegroundColor White
if ($ExistingCapture) { Write-Host ' MODE: READBACK -- re-check an existing capture. No vendor request.' -ForegroundColor Cyan }
elseif ($Execute)     { Write-Host ' MODE: PROOF -- will spend ONE vendor request' -ForegroundColor Yellow }
else                  { Write-Host ' MODE: OBSERVE -- read-only checks only' -ForegroundColor Cyan }

# -- 01 session state (necessary, NOT sufficient) -------------------------------------------
Write-Head '01-session-environment'
Write-Note 'These describe THIS PowerShell window, not the daemon.'
Write-Note 'These can describe daemon inheritance only if this same session launched it.'

$shellCapture = [string] $env:IIPS_DHAN_HTTP_CAPTURE_PATH
if ([string]::IsNullOrWhiteSpace($shellCapture)) {
    Write-Warn2 "$CaptureEnv is not present in this preflight session."
    Write-Note 'The daemon may have been started by the managed launcher in another session.'
    Write-Note 'The decisive check is whether the daemon writes a new capture to CaptureDir.'
} else {
    Write-Ok "$CaptureEnv = $shellCapture"
    if ([IO.Path]::GetFullPath($shellCapture) -ne [IO.Path]::GetFullPath($CaptureDir)) {
        Write-Warn2 'that is NOT the directory the validator will read'
        Write-Note "expected by the runbook : $CaptureDir"
        Write-Note "set in this session     : $shellCapture"
        Write-Note 'This session may not have launched the daemon. Verify the daemon capture'
        Write-Note 'empirically against the validator directory; this difference alone is not proof.'
    } else {
        Write-Ok 'matches the directory w17-revalidate.mjs will read'
    }
}

$token = [string] $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN
if ([string]::IsNullOrWhiteSpace($token)) {
    # The daemon may have been started by the managed launcher in a different
    # PowerShell process. Its bearer token is intentionally not recoverable from
    # the daemon process, so do not treat this shell's missing environment variable
    # as proof that the daemon lacks a token. Prompt securely for the same token
    # solely to authenticate this preflight's local diagnostics/readiness requests.
    Write-Warn2 "$TokenEnv is not present in this preflight session."
    Write-Note 'The managed daemon may still be correctly configured; this shell is separate.'
    $secureToken = Read-Host "Enter $TokenEnv for authenticated local preflight checks" -AsSecureString
    if ($null -eq $secureToken -or $secureToken.Length -eq 0) {
        if ($null -ne $secureToken) { $secureToken.Dispose() }
        Write-Fail 'No transport token supplied; authenticated daemon checks are blocked.'
        $failures.Add('transport token unavailable for preflight authentication') | Out-Null
    } else {
        $tokenBstr = [IntPtr]::Zero
        try {
            $tokenBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
            $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenBstr)
        } finally {
            if ($tokenBstr -ne [IntPtr]::Zero) {
                [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenBstr)
            }
            $secureToken.Dispose()
        }
        if ([string]::IsNullOrWhiteSpace($token)) {
            $token = $null
            Write-Fail 'No transport token supplied; authenticated daemon checks are blocked.'
            $failures.Add('transport token unavailable for preflight authentication') | Out-Null
        } else {
            Write-Ok 'transport token supplied securely for this preflight; value never printed or persisted'
        }
    }
} else {
    Write-Ok "$TokenEnv present in this session -- value never printed"
}

# -- 02 daemon identity and attribution -----------------------------------------------------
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
    Write-Host '  VERDICT: NOT_PROVEN -- no daemon to prove anything about.' -ForegroundColor Red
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

# -- 03 diagnostics: authoritative egress mode and vendor accounting -------------------------
Write-Head '03-diagnostics'
Write-Note 'GET /v1/diagnostics reports what the DAEMON decided, not what this window thinks.'
Write-Note 'Two fields matter: vendorEgressMode (is egress even possible?) and'
Write-Note 'requestCounters.vendorRequestsTotal (did anything actually leave?).'

$diag = $null
if ([string]::IsNullOrWhiteSpace($token)) {
    Write-Warn2 'Authenticated diagnostics blocked: no transport token was supplied.'
} else {
    try {
        $dr = Invoke-WebRequest -Uri "http://$DaemonHost`:$DaemonPort/v1/diagnostics" -UseBasicParsing -TimeoutSec 10 -MaximumRedirection 0 `
            -Headers @{ Authorization = "Bearer $token" } -ErrorAction Stop
        $diag = $dr.Content | ConvertFrom-Json
    } catch {
        Write-Fail 'Authenticated diagnostics failed; the cause is not established.'
        Write-Note 'A 401 alone does not distinguish a credential, client, or request-path issue.'
        Write-Note 'Without diagnostics the egress mode is unknown, and a probe would be a guess.'
        $failures.Add('diagnostics probe failed') | Out-Null
    }
}

$egressMode    = $null
$vendorBefore  = $null
$qualification = $null
if ($null -ne $diag) {
    $egressMode    = [string] $diag.vendorEgressMode
    $qualification = [string] $diag.providerQualification
    if ($null -ne $diag.requestCounters) { $vendorBefore = [int] $diag.requestCounters.vendorRequestsTotal }
    Write-Ok "vendorEgressMode   : $egressMode"
    Write-Ok "vendorRequestsTotal: $vendorBefore"
    Write-Note "providerQualification: $qualification"
    Write-Note "providerState      : $($diag.providerState)"
    Write-Note "credentialResolutionOutcome: $($diag.credentialResolutionOutcome)"
    Write-Note "qualifiedMappingsLoaded: $($diag.qualifiedMappingsLoaded)"
}

# A local-only daemon can never write a capture: the transport is not invoked at all, so the
# capture seam is unreachable. Saying so here is the difference between a diagnosis and a
# 20-second wait that ends in a meaningless FAIL.
if ($egressMode -eq 'DISABLED_PRE_ACCESS') {
    Write-Head 'VERDICT'
    Write-Host '  CAPTURE_UNPROVABLE_BY_THIS_DAEMON -- no vendor egress is enabled.' -ForegroundColor Yellow
    Write-Note 'The daemon composed PreAccessNoNetworkTransport, so transport.send() is never'
    Write-Note 'reached and the capture seam cannot fire. No probe, of any shape, can produce'
    Write-Note 'a capture document against this process.'
    Write-Note ''
    Write-Note 'This is NOT evidence that IIPS_DHAN_HTTP_CAPTURE_PATH is missing or wrong.'
    Write-Note 'It is evidence that the daemon is running with vendor egress disabled, which'
    Write-Note 'the runbook requires to be IPD_SERVER_HTTPS for attempt 3.'
    Write-Note ''
    Write-Note 'Do not proceed to the live request. Resolve egress first (credential/vault'
    Write-Note 'readiness as reported by the vaultBackendId and providerReadiness fields),'
    Write-Note 'restart the daemon, and re-run this preflight.'
    exit 3
}

if ($egressMode -eq 'SYNTHETIC_INJECTED') {
    Write-Warn2 'egress mode is SYNTHETIC_INJECTED -- a test transport is injected.'
    Write-Note 'A probe will not reach the vendor, so vendorRequestsTotal will not move,'
    Write-Note 'but the capture seam still fires (injection is attached at the client).'
    Write-Note 'The probe result below is still meaningful for capture, not for wiring.'
    $failures.Add('daemon egress mode is SYNTHETIC_INJECTED, not IPD_SERVER_HTTPS') | Out-Null
}

if ($null -ne $diag -and $egressMode -ne 'IPD_SERVER_HTTPS' -and $egressMode -ne 'SYNTHETIC_INJECTED') {
    Write-Warn2 "unrecognised vendorEgressMode '$egressMode'"
    Write-Note 'Refusing to interpret it. Report this rather than guessing.'
    $failures.Add("unrecognised vendorEgressMode '$egressMode'") | Out-Null
}

# -- 03b calendar configuration: is a snapshot loaded at all, and does it cover the window? ---
Write-Head '03b-calendar-configuration'
Write-Note 'D02_OHLCV reports NOT_APPLICABLE until a historical observation is retained, so it'
Write-Note 'cannot answer "is a calendar configured". It did exactly that on the first real run.'
Write-Note 'D01_QUOTES is evaluated against the live quote-cache entry, and its calendarMode'
Write-Note 'depends only on whether a calendar is attached - so it discriminates even on a'
Write-Note 'cold daemon with an empty cache. Query D01_QUOTES with the probe scope.'
Write-Note ''
Write-Note 'What this can and cannot prove:'
Write-Note '  LEGACY_ELAPSED_UNQUALIFIED  -> NO calendar is configured. FAIL.'
Write-Note '  SESSION_CALENDAR_CONFIGURED -> a calendar IS configured. It does NOT reveal'
Write-Note '      which snapshot or its coverage end date: diagnostics exposes neither. .3'
Write-Note '      (coverage to 2026-11-26) and .5 (to 2026-12-04) both read identically here.'

$calendarMode = $null
$probeScopeQuery = 'domain=D01_QUOTES&companyId=EQ_INFY_IN&exchangeSegment=NSE_EQ&securityId=ISIN%3AINE009A01021%3AEQ'
if ([string]::IsNullOrWhiteSpace($token)) {
    Write-Warn2 'D01 freshness blocked: no transport token was supplied.'
} else {
    try {
        $fr = Invoke-WebRequest -Uri "http://$DaemonHost`:$DaemonPort/v1/freshness?$probeScopeQuery" -UseBasicParsing -TimeoutSec 10 -MaximumRedirection 0 `
            -Headers @{ Authorization = "Bearer $token" } -ErrorAction Stop
        $fresh = $fr.Content | ConvertFrom-Json

        # calendarMode is required on every FreshnessStatus and is the only field this gate
        # depends on. Every other field below is OPTIONAL and must be probed, never assumed:
        # under StrictMode a missing property is a terminating error.
        $calendarMode     = [string] (Get-OptionalProperty $fresh 'calendarMode')
        $assessment       = Get-OptionalProperty $fresh 'calendarAssessment'
        $calendarVersion  = Get-OptionalProperty $fresh 'calendarVersion'
        $calendarIssue    = Get-OptionalProperty $fresh 'calendarIssue'
        $sessionState     = Get-OptionalProperty $fresh 'sessionState'
        $cacheState       = Get-OptionalProperty $fresh 'cacheState'
        $verdict          = Get-OptionalProperty $fresh 'verdict'

        Write-Ok "calendarMode (D01_QUOTES, probe scope): $calendarMode"
        Write-Note "calendarAssessment: $(if ($null -ne $assessment) { $assessment } else { '(absent)' })"
        Write-Note "cacheState        : $(if ($null -ne $cacheState) { $cacheState } else { '(absent)' })"
        Write-Note "verdict           : $(if ($null -ne $verdict) { $verdict } else { '(absent)' })"

        # These three are emitted ONLY when a freshness evaluation ran (dhan_freshness_status.ts:92).
        # Their absence is expected on a cold quote cache and is reported as such rather than
        # treated as an error or silently skipped.
        if ($null -ne $calendarVersion) { Write-Note "calendarVersion   : $calendarVersion" }
        else { Write-Note 'calendarVersion   : (absent - no evaluation ran, so no snapshot identity is exposed)' }
        if ($null -ne $sessionState) { Write-Note "sessionState      : $sessionState" }
        if ($null -ne $calendarIssue) { Write-Note "calendarIssue     : $calendarIssue" }
    } catch {
        Write-Warn2 'could not read D01 freshness; the cause is not established.'
        Write-Note 'This gate cannot be evaluated. It is not proof of a calendar problem.'
        $failures.Add('D01 calendar mode could not be read') | Out-Null
    }
}

if ($calendarMode -eq 'LEGACY_ELAPSED_UNQUALIFIED') {
    Write-Warn2 'the daemon has NO trading calendar configured.'
    Write-Note 'IIPS_TRADING_CALENDAR_PATH is not set in the daemon environment, or names an'
    Write-Note 'unreadable file. Consequence: session-aware attribution is unavailable and any'
    Write-Note 'attempt-3 result can only be reported as elapsed-time, never session-attributed.'
    Write-Note 'Fix: set it in the launching window BEFORE the daemon starts, then restart.'
    $failures.Add('daemon has no trading calendar configured (LEGACY_ELAPSED_UNQUALIFIED)') | Out-Null
} elseif ($calendarMode -eq 'SESSION_CALENDAR_CONFIGURED') {
    Write-Ok 'a trading calendar is ATTACHED to the D01 quote path'
    Write-Note ''
    Write-Note 'Three distinct facts. Only the first is established here:'
    Write-Note '  (1) calendar attached to D01       : ESTABLISHED by this check.'
    Write-Note '  (2) calendar snapshot identity     : NOT established. calendarVersion is'
    Write-Note '      emitted only when a freshness evaluation ran; with cacheState MISS it'
    Write-Note '      is absent, and diagnostics exposes no version or coverage end date.'
    Write-Note '  (3) coverage of 2026-11-26/27      : NOT established. Not inferable from (1).'
    Write-Note ''
    Write-Note 'Do NOT read SESSION_CALENDAR_CONFIGURED as (2) or (3). .3 (coverage to'
    Write-Note '2026-11-26) and .5 (coverage to 2026-12-04) both report this same value.'
    Write-Note 'Confirm (2) and (3) out-of-band, from the launching session:'
    Write-Note '  $env:IIPS_TRADING_CALENDAR_PATH'
    Write-Note 'The .3 snapshot ends at 2026-11-26 and would make 2026-11-27 MISSING_COVERAGE.'
} elseif ($null -ne $calendarMode) {
    Write-Warn2 "unrecognised calendarMode '$calendarMode'"
    $failures.Add("unrecognised calendarMode '$calendarMode'") | Out-Null
}

# -- 03c READBACK of an existing capture (no vendor request; local GETs only) -------------------
#
# Lets the wire-body assertion be re-evaluated against evidence already on disk, so a
# correction to this script can be validated without spending a second vendor request.
if ($ExistingCapture) {
    Write-Head '03c-existing-capture-readback'
    Write-Note "reading: $ExistingCapture"
    if (-not (Test-Path -LiteralPath $ExistingCapture)) {
        Write-Fail "no such file: $ExistingCapture"
        Write-Note 'No vendor request was made. This is a path problem, not a capture problem.'
        exit 1
    }
    $doc = Get-Content -LiteralPath $ExistingCapture -Raw | ConvertFrom-Json
    Write-Note "correlationId : $($doc.correlationId)"
    Write-Note "pathSuffix    : $($doc.request.pathSuffix)"
    Write-Note "outcome       : $($doc.outcome)"
    Write-Note "vendorStatus  : $($doc.vendorStatus)"
    if ($null -ne $doc.response) {
        Write-Note "httpStatus    : $($doc.response.httpStatus)"
        Write-Note "parseableJson : $($doc.response.parseableJson)"
    }
    if ($null -ne $doc.transportFailure) { Write-Note "transportError: $($doc.transportFailure.errorClass)" }

    if ($null -ne $doc.request -and $doc.request.pathSuffix -eq '/marketfeed/quote') {
        Write-Ok 'captured path is the quote endpoint'
    } else {
        Write-Fail "captured path '$($doc.request.pathSuffix)' is not the quote endpoint"
        $failures.Add('capture is not a quote exchange') | Out-Null
    }

    $expectedWireBody = '{"NSE_EQ":[1594]}'
    Write-Note 'local API payload the probe sent (for contrast, NOT comparable to the wire body):'
    Write-Note '  {"companyId":"EQ_INFY_IN","securityId":"ISIN:INE009A01021:EQ","exchangeSegment":"NSE_EQ"}'
    Write-Note "expected upstream wire payload: $expectedWireBody"

    if ($null -ne $doc.request -and $doc.request.body -eq $expectedWireBody) {
        Write-Ok 'captured WIRE body equals the transformed expected payload'
        Write-Note 'The transformation ran: canonical D114 identity -> governed provider id ->'
        Write-Note 're-serialised at the vendor boundary. This is the correction under test.'
    } else {
        Write-Fail 'captured WIRE body does not equal the transformed expected payload'
        Write-Note "expected (wire): $expectedWireBody"
        Write-Note "captured (wire): $($doc.request.body)"
        $failures.Add('captured wire body does not match the transformed expected payload') | Out-Null
    }

    $redacted = @()
    if ($null -ne $doc.request -and $null -ne $doc.request.redactedHeaderNames) { $redacted = @($doc.request.redactedHeaderNames) }
    if ($redacted.Count -gt 0) { Write-Ok "credential headers redacted: $($redacted -join ', ')" }
    else {
        Write-Fail 'no redacted header names recorded'
        $failures.Add('capture did not record header redaction') | Out-Null
    }

    Write-Head 'VERDICT'
    if ($failures.Count -eq 0) {
        Write-Host '  WIRE-BODY ASSERTION CORRECTED AND CONFIRMED' -ForegroundColor Green
        Write-Note 'The retained capture satisfies the corrected assertion.'
        Write-Note ''
        Write-Note 'This does NOT prove capture configuration. Readback spends no vendor request, so it'
        Write-Note 'cannot establish that the writer is armed; it only shows that the assertion'
        Write-Note 'now describes what the capture actually contains.'
        Write-Note 'This readback alone does not establish the writer or attribution of the'
        Write-Note 'original exchange; retain its original evidence for independent review.'
        Write-Note 'W-17 remains NOT VENDOR-QUALIFIED. No vendor request was made.'
        exit 0
    }
    Write-Host '  ASSERTION STILL FAILS -- see above.' -ForegroundColor Red
    foreach ($f in $failures) { Write-Note "- $f" }
    Write-Note 'No vendor request was made.'
    exit 1
}

if (-not $Execute) {
    Write-Head 'VERDICT'
    if ($failures.Count -gt 0) {
        Write-Host '  NOT_PROVEN -- observe mode found the defects listed above.' -ForegroundColor Red
        foreach ($f in $failures) { Write-Note "- $f" }
        Write-Note 'Fix these before spending any vendor request.'
        exit 1
    }
    Write-Host '  NOT_PROVEN -- steps 01-03b cannot establish capture configuration.' -ForegroundColor Yellow
    Write-Note 'Read-only checks pass and egress mode is known, but a capture can only be'
    Write-Note 'proven by a real exchange. Two options:'
    Write-Note '  (a) authorize ONE extra vendor request and re-run with -Execute;'
    Write-Note '  (b) skip this proof and accept that a missing attempt-3 capture would be'
    Write-Note '      indistinguishable from a misconfigured daemon. Not recommended.'
    exit 0
}

if ($failures.Count -gt 0) {
    Write-Head 'VERDICT'
    Write-Host '  NOT_PROVEN -- refusing to spend a vendor request on an unhealthy daemon.' -ForegroundColor Red
    foreach ($f in $failures) { Write-Note "- $f" }
    Write-Note 'Fix the failures above. Nothing was sent.'
    exit 1
}

# -- 04 the single probe ---------------------------------------------------------------------
Write-Head '04-capture-proof'
Write-Note 'Sending exactly ONE POST /v1/quotes.'
Write-Note ''
Write-Note 'This IS a vendor request and it is NOT covered by the attempt-3 authorisation.'
Write-Note 'It must be authorised and counted separately. The attempt-3 historical request'
Write-Note 'remains a second, distinct request. Expected vendorRequestsTotal delta: 1.'
Write-Note ''
Write-Note 'The probe body uses the canonical D114 security id, because /v1/quotes rejects'
Write-Note 'anything else at the HTTP layer, before the service or provider is invoked.'
Write-Note 'It is resolved against the governed registry, so a missing mapping would show'
Write-Note 'up as 502 UNRESOLVED_INSTRUMENT with no capture.'

if (-not (Test-Path -LiteralPath $CaptureDir)) {
    Write-Warn2 "capture directory absent: $CaptureDir"
    Write-Note 'The daemon creates it on first capture. Absence here is uninformative.'
}

$before = @{}
if (Test-Path -LiteralPath $CaptureDir) {
    foreach ($f in @(Get-ChildItem -LiteralPath $CaptureDir -Filter 'raw-exchange-*.json' -ErrorAction SilentlyContinue)) {
        $before[$f.Name] = $true
    }
}
Write-Note "captures present BEFORE probe: $($before.Count)"

$probeBody = '{"companyId":"EQ_INFY_IN","securityId":"ISIN:INE009A01021:EQ","exchangeSegment":"NSE_EQ"}'
$probeUrl = "http://$DaemonHost`:$DaemonPort/v1/quotes"
Write-Note "probe body: $probeBody"

$probeStatus = $null
$probeBodyText = ''
try {
    $vr = Invoke-WebRequest -Uri $probeUrl -Method POST -UseBasicParsing -TimeoutSec 60 -MaximumRedirection 0 `
        -Headers @{
            'Authorization'        = "Bearer $token"
            'X-IIPS-Trace-Version' = '1'
            'X-IIPS-Action-Id'     = ([guid]::NewGuid().ToString())
        } -ContentType 'application/json' -Body $probeBody -ErrorAction Stop
    $probeStatus = [int] $vr.StatusCode
    $probeBodyText = [string] $vr.Content
} catch {
    try { $probeStatus = [int] $_.Exception.Response.StatusCode } catch { $probeStatus = $null }
    try {
        if ($null -ne $_.Exception.Response) {
            $stream = $_.Exception.Response.GetResponseStream()
            $reader = New-Object System.IO.StreamReader($stream)
            $probeBodyText = $reader.ReadToEnd()
            $reader.Dispose()
        }
    } catch { }
}

if ($null -eq $probeStatus) {
    Write-Warn2 'the probe produced no HTTP status (the daemon surfaced a local failure)'
} else {
    Write-Ok "probe returned HTTP $probeStatus"
}
if ($probeBodyText.Length -gt 0) {
    $head = $probeBodyText
    if ($head.Length -gt 500) { $head = $head.Substring(0, 500) + '...' }
    Write-Note "body: $head"
}

# -- 05 capture readback (delta-based) -------------------------------------------------------
Write-Head '05-capture-readback'
Write-Note "polling $CaptureDir for up to $WaitSeconds s for a capture that did not exist before"

$newFiles = @()
$deadline = (Get-Date).AddSeconds($WaitSeconds)
while ((Get-Date) -lt $deadline) {
    $newFiles = @()
    if (Test-Path -LiteralPath $CaptureDir) {
        foreach ($f in @(Get-ChildItem -LiteralPath $CaptureDir -Filter 'raw-exchange-*.json' -ErrorAction SilentlyContinue)) {
            if (-not $before.ContainsKey($f.Name)) { $newFiles += $f }
        }
    }
    if ($newFiles.Count -gt 0) { break }
    Start-Sleep -Seconds 1
}

if ($newFiles.Count -eq 0) {
    Write-Fail 'the probe produced NO new capture document.'
    Write-Note ''
    Write-Note 'Candidate causes, all of which look identical from here:'
    Write-Note '  a) the daemon process does not have IIPS_DHAN_HTTP_CAPTURE_PATH in its'
    Write-Note '     environment block (started before it was set, or from another window);'
    Write-Note '  b) it has a DIFFERENT value than $CaptureDir, so the file went elsewhere;'
    Write-Note '  c) the directory is not writable by the daemon account.'
    Write-Note ''
    Write-Note 'This preflight cannot distinguish them: the environment block of a running'
    Write-Note 'process is not established by this check. Preserve evidence and investigate'
    Write-Note 'the launch configuration before any separately authorized intervention:'
    Write-Note '  Get-ChildItem H:\IIPS -Recurse -Filter ''raw-exchange-*.json'' -ErrorAction SilentlyContinue |'
    Write-Note '    Select-Object FullName, LastWriteTime'
    Write-Note ''
    Write-Host '  VERDICT: NOT_PROVEN -- do NOT proceed to the live request.' -ForegroundColor Red
    exit 1
}

Write-Ok "$($newFiles.Count) new capture document(s) appeared"
$match = $newFiles[0]
Write-Ok "reading: $($match.FullName)"
$doc = Get-Content -LiteralPath $match.FullName -Raw | ConvertFrom-Json

Write-Note "correlationId  : $($doc.correlationId)"
Write-Note "exchangeSeq    : $($doc.exchangeSequence)"
Write-Note "outcome        : $($doc.outcome)"
Write-Note "capturedAtUtc  : $($doc.capturedAtUtc)"
Write-Note "vendorStatus   : $($doc.vendorStatus)"
Write-Note "pathSuffix     : $($doc.request.pathSuffix)"
if ($null -ne $doc.response) { Write-Note "httpStatus     : $($doc.response.httpStatus)" }
if ($null -ne $doc.transportFailure) { Write-Note "transportError : $($doc.transportFailure.errorClass)" }

# The document must correspond to THIS probe, not to some concurrent traffic.
# /v1/quotes does not thread the W-24 actionId into the capture, so correlationId will be
# 'local-<random>'; path and body are not a unique action-ID join.
if ($null -ne $doc.request -and $null -ne $doc.request.pathSuffix -and $doc.request.pathSuffix -eq '/marketfeed/quote') {
    Write-Ok 'captured path is the quote endpoint this probe targeted'
} else {
    Write-Fail "captured path '$($doc.request.pathSuffix)' is not this probe's endpoint"
    Write-Note 'Another request wrote that file. Re-run when the daemon is otherwise idle.'
    $failures.Add('capture is not attributable to the probe endpoint') | Out-Null
}

# Body equality must compare like with like.
#
# The capture records the UPSTREAM WIRE body, not the local API payload. Between the two
# sits an intentional transformation: /v1/quotes accepts a local payload
#   {companyId, securityId:"ISIN:<isin>:<series>", exchangeSegment}
# which the service resolves against the governed P7 registry and rebuilds at the vendor
# boundary as
#   {"NSE_EQ":[<dhanSecurityId>]}
# by DhanApiClient.buildQuoteRequestBody (dhan_api_client.ts:409-424). The local payload is
# consumed and discarded; it never reaches the wire.
#
# Comparing the local payload to the captured wire body can therefore never pass. That is
# the defect that produced the second false NOT_PROVEN on 2026-12-03: the captured body
# {"NSE_EQ":[1594]} was CORRECT and the assertion was wrong.
$expectedWireBody = $null
$wireExpectation  = $null
if ($null -ne $diag -and $null -ne $doc.request) {
    $expectedWireBody = '{"NSE_EQ":[1594]}'
    $wireExpectation  = 'canonical D114 ISIN:INE009A01021:EQ -> governed P7 dhanSecurityId 1594 on NSE_EQ'
}

Write-Note 'local API payload (what this preflight sent):'
Write-Note "  $probeBody"
Write-Note 'upstream wire payload (what the capture must record):'
Write-Note "  $expectedWireBody"
Write-Note "  derivation: $wireExpectation"

$bodyMatches = $false
if ($null -ne $doc.request -and $doc.request.body -eq $expectedWireBody) { $bodyMatches = $true }
if ($bodyMatches) {
    Write-Ok 'captured WIRE body equals the transformed expected payload'
    Write-Note 'This proves the transformation ran: the canonical D114 identity was resolved to'
    Write-Note 'the governed provider instrument id and re-serialised at the vendor boundary.'
} else {
    Write-Fail 'captured WIRE body does not equal the transformed expected payload'
    Write-Note "expected (wire): $expectedWireBody"
    Write-Note "captured (wire): $($doc.request.body)"
    Write-Note "local API payload (NOT comparable): $probeBody"
    Write-Note 'If the captured body equals the LOCAL payload, the capture boundary has moved'
    Write-Note 'and that is a finding, not a formatting difference.'
    $failures.Add('captured wire body does not match the transformed expected payload') | Out-Null
}

$redacted = @()
if ($null -ne $doc.request -and $null -ne $doc.request.redactedHeaderNames) { $redacted = @($doc.request.redactedHeaderNames) }
if ($redacted.Count -gt 0) { Write-Ok "credential headers redacted: $($redacted -join ', ')" }
else {
    Write-Fail 'no redacted header names recorded'
    Write-Note 'A capture carrying live credential material must not be kept as evidence.'
    $failures.Add('capture did not record header redaction') | Out-Null
}

# Vendor accounting: the probe must have been a real egress, and counted exactly once.
$vendorAfter = $null
try {
    $dr2 = Invoke-WebRequest -Uri "http://$DaemonHost`:$DaemonPort/v1/diagnostics" -UseBasicParsing -TimeoutSec 10 -MaximumRedirection 0 `
        -Headers @{ Authorization = "Bearer $token" } -ErrorAction Stop
    $d2 = $dr2.Content | ConvertFrom-Json
    if ($null -ne $d2.requestCounters) { $vendorAfter = [int] $d2.requestCounters.vendorRequestsTotal }
} catch { Write-Warn2 'could not re-read diagnostics to confirm vendor accounting' }

if ($null -ne $vendorBefore -and $null -ne $vendorAfter) {
    $delta = $vendorAfter - $vendorBefore
    Write-Note "vendorRequestsTotal: $vendorBefore -> $vendorAfter (delta $delta)"
    if ($egressMode -eq 'IPD_SERVER_HTTPS') {
        if ($delta -eq 1) { Write-Ok 'exactly one vendor request was counted for this probe' }
        else {
            Write-Warn2 "expected a delta of 1, observed $delta"
            Write-Note 'Do not assume this was only the probe: something else used the daemon.'
            $failures.Add("vendor request delta was $delta, expected 1") | Out-Null
        }
    }
}

Write-Head 'VERDICT'
if ($failures.Count -eq 0) {
    Write-Host '  PROVISIONAL -- a matching capture appeared; independent attribution is required.' -ForegroundColor Yellow
    Write-Note 'Path, body, timing and counters alone do not uniquely identify this action.'
    Write-Note 'Exclusive daemon use and independent review are required for attribution.'
    Write-Note ''
    Write-Note 'What this does NOT establish, and must not be reported as established:'
    Write-Note '  * correlation id round-trip. /v1/quotes does not pass the W-24 actionId to'
    Write-Note '    the capture seam, so its capture is keyed local-<random>. Only the'
    Write-Note '    HISTORICAL path threads the actionId (service.ts:1811). The join is'
    Write-Note '    therefore proven only by the attempt-3 capture itself, not by this probe.'
    Write-Note '  * any vendor qualification. W-17 stays NOT VENDOR-QUALIFIED.'
    Write-Note ''
    Write-Note 'Preserve these probe captures; they are not attempt-3 historical evidence:'
    foreach ($nf in $newFiles) { Write-Note "  $($nf.FullName)" }
    Write-Note 'Do not overwrite or delete evidence during investigation.'
    exit 0
}

Write-Host '  NOT_PROVEN -- see failures above.' -ForegroundColor Red
foreach ($f in $failures) { Write-Note "- $f" }
Write-Note 'If a capture WAS written but a check failed, keep it: it is evidence of a real'
Write-Note 'defect, not a test artifact to be tidied away.'
exit 1
} finally {
    $token = $null
}
