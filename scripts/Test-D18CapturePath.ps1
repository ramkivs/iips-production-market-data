#Requires -Version 5.1
<#
.SYNOPSIS
    IIPS D-18 Diagnostic B - Authenticated capture-path diagnostic for AGI Greenpac (NSE_EQ / 1412).

.DESCRIPTION
    Inspects the IPD market-data daemon on loopback (default 127.0.0.1:8791) across:
      - GET  /v1/health
      - GET  /v1/diagnostics
      - GET  /v1/freshness (scoped to D01_QUOTES / EQ_AGI_IN / NSE_EQ / ISIN:INE415A01038:EQ)
      - GET  /v1/trace/ring
      - Capture output file and sibling .arm marker
      - Newest ipd-market-data-daemon.err.log sanitized lines (looking for [dhan-depth-capture])

    READ-ONLY BY DEFAULT:
      Without -SendSingleQuote, this script performs ZERO vendor requests and ZERO quote requests.
      It evaluates whether the daemon is ready to capture or whether a pre-existing blocker
      (cached CURRENT quote, absent .arm marker, DISABLED_PRE_ACCESS egress, auth latch, etc.)
      would prevent capture.

    CONTROLLED SINGLE-QUOTE MODE (-SendSingleQuote):
      Sends EXACTLY ONE authenticated POST /v1/quotes for AGI Greenpac, captures full BEFORE
      and AFTER snapshots of /v1/diagnostics (including vendorRequestsTotal and quoteCacheHits),
      /v1/freshness, /v1/trace/ring, agi-depth.json, agi-depth.json.arm, and newly appended
      daemon stderr lines, then outputs a deterministic diagnosis code distinguishing:
        - CAPTURE_SUCCEEDED (HTTP 200 and capture file written)
        - CAPTURE_WRITTEN_BUT_LOCAL_QUOTE_FAILED (capture file written, local /v1/quotes returned non-200)
        - CACHE_HIT_NO_VENDOR_CALL (HTTP 200 served from cache; Dhan never called)
        - VENDOR_REQUEST_FAILED_NON_2XX (HTTP != 200 or provider failure before capture hook)
        - VENDOR_CALL_SUCCEEDED_BUT_CAPTURE_NOT_WRITTEN (Dhan returned 200, capture hook skipped/failed)
        - CAPTURE_OUTCOME_INDETERMINATE_AFTER_SNAPSHOT_UNAVAILABLE (after-snapshot diagnostics unavailable)
        - PREFLIGHT_ABORT_CACHE_CURRENT (refused before quote because cache already CURRENT)

    SECURITY:
      - Prefers read-only in-memory decryption of the existing DPAPI transport token file
        (<RuntimeRoot>\secrets\market-data-transport-token.dpapi) when present, matching the
        established daemon launcher (Invoke-IipsDhanW06-AGI-DPAPI-Corrected.ps1), with fallback
        to $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN when DPAPI is absent, unreadable, or rejected
        while a differing valid session token is set.
      - Never creates, modifies, rotates, prints, logs, or writes tokens, client IDs, access
        tokens, or vault references.

    EXIT CODES
      0  completed cleanly (read-only preflight done, OR -SendSingleQuote captured successfully)
      1  unhandled error
      2  precondition failure (missing transport token, invalid output path, or daemon unreachable)
      3  diagnostic detected a capture-path failure or refusal

.EXAMPLE
    # Read-only preflight (zero vendor requests):
    Set-Location 'H:\IIPS\iips-production-market-data'
    powershell -ExecutionPolicy Bypass -File .\scripts\Test-D18CapturePath.ps1 -NoPause

.EXAMPLE
    # Controlled single-quote test (issues exactly one POST /v1/quotes for AGI) with JSON report:
    Set-Location 'H:\IIPS\iips-production-market-data'
    powershell -ExecutionPolicy Bypass -File .\scripts\Test-D18CapturePath.ps1 `
      -InstallRoot 'H:\IIPS' -SendSingleQuote `
      -OutputFile 'H:\IIPS\runtime\dhan-d18-diagnostics\capture-path.json' -NoPause
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [ValidateNotNullOrEmpty()]
    [string] $InstallRoot = 'H:\IIPS',

    [Parameter(Mandatory = $false)]
    [string] $RuntimeRoot = '',

    [Parameter(Mandatory = $false)]
    [string] $LogRoot = '',

    [Parameter(Mandatory = $false)]
    [ValidateSet('127.0.0.1', 'localhost')]
    [string] $BindAddress = '127.0.0.1',

    [Parameter(Mandatory = $false)]
    [ValidateRange(1, 65535)]
    [int] $MarketDataPort = 8791,

    [Parameter(Mandatory = $false)]
    [string] $CapturePath = '',

    [Parameter(Mandatory = $false)]
    [ValidateNotNullOrEmpty()]
    [string] $CompanyId = 'EQ_AGI_IN',

    [Parameter(Mandatory = $false)]
    [ValidateNotNullOrEmpty()]
    [string] $SecurityId = 'ISIN:INE415A01038:EQ',

    [Parameter(Mandatory = $false)]
    [ValidateSet('NSE_EQ', 'BSE_EQ')]
    [string] $ExchangeSegment = 'NSE_EQ',

    [Parameter(Mandatory = $false)]
    [ValidatePattern('^[1-9][0-9]*$')]
    [string] $ExpectedDhanSecurityId = '1412',

    [Parameter(Mandatory = $false)]
    [switch] $SendSingleQuote,

    [Parameter(Mandatory = $false)]
    [switch] $ForceQuoteWhenCached,

    [Parameter(Mandatory = $false)]
    [switch] $IncludeTraceHeaders,

    [Parameter(Mandatory = $false)]
    [string] $OutputFile = '',

    [Parameter(Mandatory = $false)]
    [switch] $NoPause
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:CurrentStage = '00-init'
$script:OutputFileValidated = $false

function Write-D18Step {
    param([string] $Id, [string] $Title)
    $script:CurrentStage = $Id
    Write-Host ''
    Write-Host "[$Id] $Title" -ForegroundColor Cyan
}

function Write-D18Info {
    param([string] $Message)
    Write-Host "  INFO  $Message" -ForegroundColor Gray
}

function Write-D18Ok {
    param([string] $Message)
    Write-Host "  OK    $Message" -ForegroundColor Green
}

function Write-D18Warn {
    param([string] $Message)
    Write-Host "  WARN  $Message" -ForegroundColor Yellow
}

function Write-D18Fail {
    param([string] $Message)
    Write-Host "  FAIL  $Message" -ForegroundColor Red
}

function Write-IipsPause {
    param([switch] $NoPause)
    if ($NoPause) { return }
    Write-Host ''
    Write-Host 'Press Enter to close this window...' -ForegroundColor Yellow
    try { $null = Read-Host }
    catch { Write-Host '(no interactive input available - continuing without a pause)' -ForegroundColor DarkGray }
}

function Write-IipsFinalStatus {
    param(
        [ValidateSet('PASS', 'FAIL')] [string] $Outcome,
        [string] $Message,
        [int] $ExitCode = 0,
        [switch] $NoPause
    )
    $colour = 'Green'
    if ($Outcome -eq 'FAIL') { $colour = 'Red' }
    Write-Host ''
    Write-Host '=============================================================' -ForegroundColor $colour
    Write-Host " FINAL STATUS: $Outcome" -ForegroundColor $colour
    Write-Host " $Message" -ForegroundColor $colour
    Write-Host '=============================================================' -ForegroundColor $colour
    Write-IipsPause -NoPause:$NoPause
    return $ExitCode
}

$script:ExtraRedactedTokens = [System.Collections.Generic.List[string]]::new()

function Register-D18RedactedSecret {
    param([string] $SecretValue)
    if ([string]::IsNullOrWhiteSpace($SecretValue) -or $SecretValue.Length -lt 4) { return }
    foreach ($existing in $script:ExtraRedactedTokens) {
        if ([string]::CompareOrdinal($existing, $SecretValue) -eq 0) { return }
    }
    $script:ExtraRedactedTokens.Add($SecretValue)
}

function Redact-D18Text {
    param([string] $Text)
    if ([string]::IsNullOrEmpty($Text)) { return '' }
    $out = $Text
    $sessionToken = [string]$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN
    if (-not [string]::IsNullOrWhiteSpace($sessionToken) -and $sessionToken.Length -ge 4) {
        $out = $out.Replace($sessionToken, '[REDACTED_SESSION_TOKEN]')
    }
    foreach ($extraSecret in $script:ExtraRedactedTokens) {
        if (-not [string]::IsNullOrWhiteSpace($extraSecret) -and $extraSecret.Length -ge 4) {
            $out = $out.Replace($extraSecret, '[REDACTED_TRANSPORT_TOKEN]')
        }
    }
    $out = [regex]::Replace($out, '(?i)(Bearer\s+)[^\s''"`]+', '$1[REDACTED]')
    $out = [regex]::Replace($out, '(?i)(access-token|client-id|authorization)\s*[:=]\s*[^\s,;''"`]+', '$1=[REDACTED]')
    $out = [regex]::Replace($out, '(?i)vault://[^\s''"`),;]+', 'vault://[REDACTED]')
    $out = [regex]::Replace($out, '\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b', '[REDACTED_JWT]')
    return $out
}

function Get-D18Prop {
    param($Object, [string] $Name)
    if ($null -eq $Object -or [string]::IsNullOrEmpty($Name)) { return $null }
    if ($Object -is [System.Collections.IDictionary]) {
        if ($Object.Contains($Name)) { return $Object[$Name] }
        return $null
    }
    try {
        $p = $Object.PSObject.Properties[$Name]
        if ($null -eq $p) { return $null }
        return $p.Value
    } catch {
        return $null
    }
}

function Get-D18IntPropOrNull {
    param($Object, [string] $Name)
    $val = Get-D18Prop -Object $Object -Name $Name
    if ($null -eq $val) { return $null }
    try {
        return [int]$val
    } catch {
        return $null
    }
}

function Get-D18SafeDelta {
    param($AfterValue, $BeforeValue)
    if ($null -eq $AfterValue -or $null -eq $BeforeValue) { return $null }
    try {
        return ([int]$AfterValue - [int]$BeforeValue)
    } catch {
        return $null
    }
}

function Get-D18FileState {
    param([string] $Path)
    if (-not (Test-Path -LiteralPath $Path)) {
        return [pscustomobject]@{
            path             = $Path
            exists           = $false
            isDirectory      = $false
            sizeBytes        = $null
            lastWriteTimeUtc = $null
            sha256           = $null
        }
    }
    $item = Get-Item -LiteralPath $Path
    $isDir = [bool]$item.PSIsContainer
    $sizeVal = $null
    $hashVal = $null
    if (-not $isDir) {
        $sizeVal = [int64]$item.Length
        try { $hashVal = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() } catch { $hashVal = $null }
    }
    return [pscustomobject]@{
        path             = $Path
        exists           = $true
        isDirectory      = $isDir
        sizeBytes        = $sizeVal
        lastWriteTimeUtc = $item.LastWriteTimeUtc.ToString('o')
        sha256           = $hashVal
    }
}

function Read-D18AllLinesSafe {
    param([string] $Path)
    $result = [System.Collections.Generic.List[string]]::new()
    if ([string]::IsNullOrWhiteSpace($Path) -or -not (Test-Path -LiteralPath $Path)) {
        return $result.ToArray()
    }
    $fs = $null
    $sr = $null
    $readOk = $false
    try {
        $fs = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
        $sr = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8, $true)
        while (-not $sr.EndOfStream) {
            $line = $sr.ReadLine()
            if ($null -ne $line) {
                $result.Add($line)
            }
        }
        $readOk = $true
    } catch {
        $readOk = $false
    }
    if ($null -ne $sr) {
        try { $sr.Dispose() } catch { }
    }
    if ($null -ne $fs) {
        try { $fs.Dispose() } catch { }
    }
    if (-not $readOk) {
        $fallback = @(Get-Content -LiteralPath $Path -ErrorAction SilentlyContinue)
        foreach ($fl in $fallback) {
            $result.Add([string]$fl)
        }
    }
    return $result.ToArray()
}

function Test-D18TransportTokenSyntax {
    param([string] $Candidate)
    $validationCode = 'VALID_FORMAT'
    $hasWhitespace = $false
    $hasNonAscii = $false
    $hasLiteralQuotes = $false

    if ([string]::IsNullOrWhiteSpace($Candidate)) {
        $validationCode = 'TRANSPORT_TOKEN_MISSING'
    }
    if (-not [string]::IsNullOrWhiteSpace($Candidate)) {
        if (($Candidate.StartsWith('"') -and $Candidate.EndsWith('"')) -or ($Candidate.StartsWith("'") -and $Candidate.EndsWith("'"))) {
            $hasLiteralQuotes = $true
        }
        for ($i = 0; $i -lt $Candidate.Length; $i++) {
            $code = [int][char]$Candidate[$i]
            $isAllowedAscii = ($code -eq 0x09) -or ($code -eq 0x0A) -or ($code -eq 0x0D) -or ($code -ge 0x20 -and $code -le 0x7E)
            if (-not $isAllowedAscii) {
                $hasNonAscii = $true
            }
            if (($code -eq 0x09) -or ($code -eq 0x0A) -or ($code -eq 0x0D) -or ($code -eq 0x20) -or [char]::IsWhiteSpace($Candidate[$i])) {
                $hasWhitespace = $true
            }
        }
        if ($hasNonAscii) {
            $validationCode = 'TRANSPORT_TOKEN_NOT_ASCII'
        }
        if (-not $hasNonAscii -and $hasWhitespace) {
            $validationCode = 'TRANSPORT_TOKEN_WHITESPACE'
        }
    }

    return [pscustomobject]@{
        validationCode           = $validationCode
        formatValid              = ($validationCode -eq 'VALID_FORMAT')
        hasWhitespace            = [bool]$hasWhitespace
        hasNonAscii              = [bool]$hasNonAscii
        hasLiteralWrappingQuotes = [bool]$hasLiteralQuotes
    }
}

function Read-D18ExistingDpapiTransportToken {
    param([string] $SecretFilePath)
    if ([string]::IsNullOrWhiteSpace($SecretFilePath) -or -not (Test-Path -LiteralPath $SecretFilePath)) {
        return [pscustomobject]@{
            ok                       = $false
            status                   = 'FILE_ABSENT'
            validationCode           = 'TRANSPORT_TOKEN_MISSING'
            hasWhitespace            = $false
            hasNonAscii              = $false
            hasLiteralWrappingQuotes = $false
            errorRedacted            = $null
            token                    = $null
        }
    }
    if ($env:OS -ne 'Windows_NT') {
        return [pscustomobject]@{
            ok                       = $false
            status                   = 'NON_WINDOWS_HOST'
            validationCode           = 'DPAPI_UNSUPPORTED_PLATFORM'
            hasWhitespace            = $false
            hasNonAscii              = $false
            hasLiteralWrappingQuotes = $false
            errorRedacted            = 'DPAPI decryption requires Windows_NT.'
            token                    = $null
        }
    }

    $protectedText = $null
    $secureToken = $null
    $tokenPointer = [IntPtr]::Zero
    $plainToken = $null
    $decryptError = $null

    try {
        $rawContent = Get-Content -LiteralPath $SecretFilePath -Raw -ErrorAction Stop
        if ($null -ne $rawContent) {
            $protectedText = ([string]$rawContent).Trim()
        }
        $rawContent = $null
        if (-not [string]::IsNullOrWhiteSpace($protectedText)) {
            $secureToken = ConvertTo-SecureString -String $protectedText -ErrorAction Stop
            $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
            $plainToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
        }
    } catch {
        $decryptError = Redact-D18Text -Text ([string]$_.Exception.Message)
    }

    if ($tokenPointer -ne [IntPtr]::Zero) {
        try { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) } catch { }
        $tokenPointer = [IntPtr]::Zero
    }
    if ($null -ne $secureToken) {
        try { $secureToken.Dispose() } catch { }
        $secureToken = $null
    }

    $protectedWasEmpty = [string]::IsNullOrWhiteSpace($protectedText)
    $protectedText = $null

    if ($null -ne $decryptError) {
        $plainToken = $null
        return [pscustomobject]@{
            ok                       = $false
            status                   = 'DECRYPT_FAILED'
            validationCode           = 'DPAPI_CREDENTIAL_DECRYPT_FAILED'
            hasWhitespace            = $false
            hasNonAscii              = $false
            hasLiteralWrappingQuotes = $false
            errorRedacted            = $decryptError
            token                    = $null
        }
    }
    if ($protectedWasEmpty) {
        $plainToken = $null
        return [pscustomobject]@{
            ok                       = $false
            status                   = 'EMPTY_FILE'
            validationCode           = 'DPAPI_CREDENTIAL_DECRYPT_FAILED'
            hasWhitespace            = $false
            hasNonAscii              = $false
            hasLiteralWrappingQuotes = $false
            errorRedacted            = 'DPAPI transport token file is empty.'
            token                    = $null
        }
    }
    if ([string]::IsNullOrWhiteSpace($plainToken)) {
        $plainToken = $null
        return [pscustomobject]@{
            ok                       = $false
            status                   = 'DECRYPTED_EMPTY'
            validationCode           = 'DPAPI_CREDENTIAL_DECRYPT_FAILED'
            hasWhitespace            = $false
            hasNonAscii              = $false
            hasLiteralWrappingQuotes = $false
            errorRedacted            = 'DPAPI transport token decrypted to an empty value.'
            token                    = $null
        }
    }

    Register-D18RedactedSecret -SecretValue $plainToken
    $syntax = Test-D18TransportTokenSyntax -Candidate $plainToken
    if (-not $syntax.formatValid) {
        $plainToken = $null
        return [pscustomobject]@{
            ok                       = $false
            status                   = 'DECRYPTED_MALFORMED'
            validationCode           = $syntax.validationCode
            hasWhitespace            = $syntax.hasWhitespace
            hasNonAscii              = $syntax.hasNonAscii
            hasLiteralWrappingQuotes = $syntax.hasLiteralWrappingQuotes
            errorRedacted            = "Decrypted DPAPI transport token failed syntax validation ($($syntax.validationCode))."
            token                    = $null
        }
    }

    return [pscustomobject]@{
        ok                       = $true
        status                   = 'DECRYPTED_OK'
        validationCode           = 'VALID_FORMAT'
        hasWhitespace            = $false
        hasNonAscii              = $false
        hasLiteralWrappingQuotes = $syntax.hasLiteralWrappingQuotes
        errorRedacted            = $null
        token                    = $plainToken
    }
}

function Get-D18TransportTokenHealth {
    param([string] $RuntimeRootPath)
    $raw = [Environment]::GetEnvironmentVariable('IIPS_MARKET_DATA_TRANSPORT_TOKEN', 'Process')
    $userRaw = $null
    $machineRaw = $null
    try { $userRaw = [Environment]::GetEnvironmentVariable('IIPS_MARKET_DATA_TRANSPORT_TOKEN', 'User') } catch { $userRaw = $null }
    try { $machineRaw = [Environment]::GetEnvironmentVariable('IIPS_MARKET_DATA_TRANSPORT_TOKEN', 'Machine') } catch { $machineRaw = $null }

    $dpapiTokenPath = ''
    $dpapiTokenPresent = $false
    if (-not [string]::IsNullOrWhiteSpace($RuntimeRootPath)) {
        $dpapiTokenPath = Join-Path (Join-Path $RuntimeRootPath 'secrets') 'market-data-transport-token.dpapi'
        $dpapiTokenPresent = [bool](Test-Path -LiteralPath $dpapiTokenPath)
    }

    $processSet = -not [string]::IsNullOrEmpty($raw)
    $userSet = -not [string]::IsNullOrEmpty($userRaw)
    $machineSet = -not [string]::IsNullOrEmpty($machineRaw)
    $syntax = Test-D18TransportTokenSyntax -Candidate $raw
    $raw = $null
    $userRaw = $null
    $machineRaw = $null

    return [pscustomobject]@{
        processScopeSet            = [bool]$processSet
        userScopeSet               = [bool]$userSet
        machineScopeSet            = [bool]$machineSet
        validationCode             = $syntax.validationCode
        formatValid                = [bool]$syntax.formatValid
        hasWhitespace              = [bool]$syntax.hasWhitespace
        hasNonAscii                = [bool]$syntax.hasNonAscii
        hasLiteralWrappingQuotes   = [bool]$syntax.hasLiteralWrappingQuotes
        dpapiTransportTokenPath    = $dpapiTokenPath
        dpapiTransportTokenPresent = [bool]$dpapiTokenPresent
    }
}

function Get-D18ListenerSummary {
    param([int] $Port)
    $owners = [System.Collections.Generic.List[object]]::new()
    $seen = [System.Collections.Generic.HashSet[int]]::new()
    try {
        $conns = @(Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue)
        foreach ($c in $conns) {
            if ($null -eq $c) { continue }
            $stateVal = Get-D18Prop -Object $c -Name 'State'
            $stateStr = ''
            if ($null -ne $stateVal) { $stateStr = [string]$stateVal }
            if ($stateStr -and $stateStr -ne 'Listen' -and $stateStr -ne 'Bound' -and $stateStr -ne '2') { continue }
            $pidRaw = Get-D18Prop -Object $c -Name 'OwningProcess'
            if ($null -eq $pidRaw) { continue }
            $ownPid = [int]$pidRaw
            if (-not $seen.Add($ownPid)) { continue }
            $procName = $null
            $cmdRedacted = $null
            $isNodeDaemon = $false
            try {
                $cimRows = @(Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $ownPid" -ErrorAction SilentlyContinue)
                if ($cimRows.Count -gt 0 -and $null -ne $cimRows[0]) {
                    $procName = [string](Get-D18Prop -Object $cimRows[0] -Name 'Name')
                    $rawCmd = [string](Get-D18Prop -Object $cimRows[0] -Name 'CommandLine')
                    $cmdRedacted = Redact-D18Text -Text $rawCmd
                    $isNodeDaemon = ($procName -match '(?i)^node(\.exe)?$') -and ($rawCmd -match 'dhan_local_daemon')
                }
            } catch { }
            $owners.Add([pscustomobject]@{
                owningProcess       = $ownPid
                localAddress        = [string](Get-D18Prop -Object $c -Name 'LocalAddress')
                processName         = $procName
                commandLineRedacted = $cmdRedacted
                isIpdMarketDaemon   = [bool]$isNodeDaemon
            })
        }
    } catch { }
    return [pscustomobject]@{
        port      = $Port
        listening = ($owners.Count -gt 0)
        owners    = $owners.ToArray()
    }
}

function Write-D18CaptureReport {
    param(
        [string] $Path,
        $ReportObject
    )
    if ([string]::IsNullOrWhiteSpace($Path)) { return }
    $outDir = Split-Path -Parent $Path
    if (-not [string]::IsNullOrWhiteSpace($outDir) -and -not (Test-Path -LiteralPath $outDir)) {
        New-Item -ItemType Directory -Path $outDir -Force | Out-Null
    }
    $jsonText = $ReportObject | ConvertTo-Json -Depth 12
    [System.IO.File]::WriteAllText($Path, ($jsonText + "`n"), (New-Object System.Text.UTF8Encoding($false)))
    Write-D18Ok "Report written: $Path"
}

function Invoke-D18HttpJsonClean {
    param(
        [ValidateSet('GET', 'POST')] [string] $Method,
        [string] $Url,
        [hashtable] $Headers,
        [string] $Body = '',
        [int] $TimeoutSec = 15
    )
    $statusCode = $null
    $rawBody = ''
    $parsedBody = $null
    $errorKind = $null
    $contentType = $null
    $serverHeader = $null
    $authHeaderSent = $false

    $resp = $null
    $stream = $null
    $reader = $null
    try {
        # Use direct HttpWebRequest with Proxy=$null and AllowAutoRedirect=$false so
        # loopback traffic never traverses WinINET proxies or strips Authorization headers.
        $req = [System.Net.HttpWebRequest]([System.Net.WebRequest]::Create($Url))
        $req.Method = $Method
        $req.Proxy = $null
        $req.AllowAutoRedirect = $false
        $req.KeepAlive = $false
        $req.Timeout = $TimeoutSec * 1000
        $req.ReadWriteTimeout = $TimeoutSec * 1000
        $req.Accept = 'application/json'

        if ($null -ne $Headers) {
            foreach ($k in $Headers.Keys) {
                $keyStr = [string]$k
                $valStr = [string]$Headers[$k]
                if ($keyStr.Equals('Authorization', [System.StringComparison]::OrdinalIgnoreCase)) {
                    $authHeaderSent = $true
                }
                $req.Headers.Add($keyStr, $valStr)
            }
        }

        if ($Method -eq 'POST') {
            $req.ContentType = 'application/json; charset=utf-8'
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($Body)
            $req.ContentLength = $bytes.Length
            $reqStream = $req.GetRequestStream()
            $reqStream.Write($bytes, 0, $bytes.Length)
            $reqStream.Dispose()
        }

        $resp = $req.GetResponse()
        $statusCode = [int]$resp.StatusCode
        $contentType = [string]$resp.ContentType
        try { $serverHeader = [string]$resp.Headers['Server'] } catch { $serverHeader = $null }
        $stream = $resp.GetResponseStream()
        if ($null -ne $stream) {
            $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8, $true)
            $rawBody = $reader.ReadToEnd()
        }
    } catch {
        # In PowerShell 5.1, .NET method calls like $req.GetResponse() wrap thrown
        # System.Net.WebException inside System.Management.Automation.MethodInvocationException.
        # Walk the InnerException chain to unwrap the real WebException and its HTTP response.
        $webEx = $null
        $curEx = $_.Exception
        while ($null -ne $curEx) {
            if ($curEx -is [System.Net.WebException]) {
                $webEx = $curEx
                break
            }
            $curEx = $curEx.InnerException
        }
        $webResp = $null
        if ($null -ne $webEx) {
            $webResp = $webEx.Response
        }
        if ($null -ne $webResp) {
            $errorKind = 'HTTP_ERROR'
            try { $statusCode = [int]$webResp.StatusCode } catch { $statusCode = -1 }
            try { $contentType = [string]$webResp.ContentType } catch { $contentType = $null }
            try { $serverHeader = [string]$webResp.Headers['Server'] } catch { $serverHeader = $null }
            $errStream = $null
            $errReader = $null
            try {
                $errStream = $webResp.GetResponseStream()
                if ($null -ne $errStream) {
                    $errReader = New-Object System.IO.StreamReader($errStream, [System.Text.Encoding]::UTF8, $true)
                    $rawBody = $errReader.ReadToEnd()
                }
            } catch { $rawBody = '' }
            if ($null -ne $errReader) { try { $errReader.Dispose() } catch { } }
            if ($null -ne $errStream) { try { $errStream.Dispose() } catch { } }
            try { $webResp.Close() } catch { }
        }
        if ($null -eq $webResp) {
            if ($null -ne $webEx) {
                $errorKind = 'CONNECTION_FAILED'
                $rawBody = Redact-D18Text -Text ("WebException($($webEx.Status)): $($webEx.Message)")
            }
            if ($null -eq $webEx) {
                $errorKind = 'REQUEST_ERROR'
                $rawBody = Redact-D18Text -Text ("$($_.Exception.GetType().FullName): $($_.Exception.Message)")
            }
        }
    }

    if ($null -ne $reader) { try { $reader.Dispose() } catch { } }
    if ($null -ne $stream) { try { $stream.Dispose() } catch { } }
    if ($null -ne $resp)   { try { $resp.Close() } catch { } }

    $safeBody = Redact-D18Text -Text $rawBody
    if (-not [string]::IsNullOrWhiteSpace($safeBody)) {
        try { $parsedBody = $safeBody | ConvertFrom-Json } catch { $parsedBody = $null }
    }
    $fallbackRaw = $null
    if ($null -eq $parsedBody -and -not [string]::IsNullOrWhiteSpace($safeBody)) {
        $fallbackRaw = $safeBody.Substring(0, [Math]::Min(500, $safeBody.Length))
    }

    $errorCode = $null
    $errorMessage = $null
    $vendorHttpStatus = $null
    if ($null -ne $parsedBody) {
        $errObj = Get-D18Prop -Object $parsedBody -Name 'error'
        if ($null -ne $errObj) {
            $rawErrCode = Get-D18Prop -Object $errObj -Name 'code'
            $rawErrMsg = Get-D18Prop -Object $errObj -Name 'message'
            if ($null -ne $rawErrCode) { $errorCode = [string]$rawErrCode }
            if ($null -ne $rawErrMsg) { $errorMessage = [string]$rawErrMsg }
            $vendorHttpStatus = Get-D18IntPropOrNull -Object $errObj -Name 'vendorHttpStatus'
        }
    }

    $isIpdUnauthenticated401 = ($statusCode -eq 401) -and ($errorCode -eq 'UNAUTHENTICATED')
    $isIpdHealthContract200 = $false
    if ($statusCode -eq 200 -and $null -ne $parsedBody) {
        $hasSvc = $null -ne (Get-D18Prop -Object $parsedBody -Name 'service')
        $hasCfg = $null -ne (Get-D18Prop -Object $parsedBody -Name 'providerConfiguration')
        $hasLive = $null -ne (Get-D18Prop -Object $parsedBody -Name 'liveProviderConnectivity')
        $noVaultLeak = ($safeBody -notmatch '(?i)vault://')
        $isIpdHealthContract200 = ($hasSvc -and $hasCfg -and $hasLive -and $noVaultLeak)
    }

    return [pscustomobject]@{
        ok                      = ($statusCode -eq 200)
        statusCode              = $statusCode
        contentType             = $contentType
        serverHeader            = $serverHeader
        authHeaderSent          = [bool]$authHeaderSent
        errorKind               = $errorKind
        errorCode               = $errorCode
        errorMessage            = $errorMessage
        vendorHttpStatus        = $vendorHttpStatus
        isIpdUnauthenticated401 = [bool]$isIpdUnauthenticated401
        isIpdHealthContract200  = [bool]$isIpdHealthContract200
        body                    = $parsedBody
        rawRedacted             = $fallbackRaw
    }
}

function Find-D18DaemonErrLog {
    param([string] $LogsDir)
    if ([string]::IsNullOrWhiteSpace($LogsDir) -or -not (Test-Path -LiteralPath $LogsDir)) { return $null }
    $manifests = @(Get-ChildItem -LiteralPath $LogsDir -Filter 'iips-pids-*.json' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTimeUtc -Descending)
    if ($manifests.Count -gt 0) {
        try {
            $m = Get-Content -LiteralPath $manifests[0].FullName -Raw | ConvertFrom-Json
            $procs = Get-D18Prop -Object $m -Name 'processes'
            if ($null -ne $procs) {
                foreach ($row in @($procs)) {
                    if ([string](Get-D18Prop -Object $row -Name 'label') -eq 'ipd-market-data-daemon') {
                        $p = [string](Get-D18Prop -Object $row -Name 'errLog')
                        if (-not [string]::IsNullOrWhiteSpace($p) -and (Test-Path -LiteralPath $p)) { return $p }
                    }
                }
            }
        } catch { }
    }
    $svcDirs = @(Get-ChildItem -LiteralPath $LogsDir -Filter 'services-*' -Directory -ErrorAction SilentlyContinue | Sort-Object LastWriteTimeUtc -Descending)
    foreach ($sd in $svcDirs) {
        $cand = Join-Path $sd.FullName 'ipd-market-data-daemon.err.log'
        if (Test-Path -LiteralPath $cand) { return $cand }
    }
    return $null
}

function Get-D18Snapshot {
    param(
        [string] $BaseUrl,
        [hashtable] $Headers,
        [string] $FreshnessQuery,
        [string] $CaptureFile,
        [string] $ArmMarkerFile,
        [string] $DaemonErrLogPath,
        [switch] $ProbeSecondaryWhenHealthDegraded
    )
    $healthRes    = Invoke-D18HttpJsonClean -Method 'GET' -Url "$BaseUrl/v1/health" -Headers $Headers
    $diagRes      = $null
    $freshRes     = $null
    $traceRes     = $null

    $healthOk = [bool](Get-D18Prop -Object $healthRes -Name 'ok')
    $healthContractOk = [bool](Get-D18Prop -Object $healthRes -Name 'isIpdHealthContract200')
    $healthErrKind = [string](Get-D18Prop -Object $healthRes -Name 'errorKind')
    $healthStatus = Get-D18Prop -Object $healthRes -Name 'statusCode'

    $shouldProbeSecondary = ($healthOk -and $healthContractOk)
    if ((-not $shouldProbeSecondary) -and $ProbeSecondaryWhenHealthDegraded -and ($healthErrKind -ne 'CONNECTION_FAILED') -and ($healthStatus -ne 401)) {
        $shouldProbeSecondary = $true
    }
    if ($shouldProbeSecondary) {
        $diagRes  = Invoke-D18HttpJsonClean -Method 'GET' -Url "$BaseUrl/v1/diagnostics" -Headers $Headers
        $freshRes = Invoke-D18HttpJsonClean -Method 'GET' -Url "$BaseUrl/v1/freshness?$FreshnessQuery" -Headers $Headers
        $traceRes = Invoke-D18HttpJsonClean -Method 'GET' -Url "$BaseUrl/v1/trace/ring?limit=50" -Headers $Headers
    }
    $captureState = Get-D18FileState -Path $CaptureFile
    $armState     = Get-D18FileState -Path $ArmMarkerFile

    $errLineCount = 0
    if (-not [string]::IsNullOrWhiteSpace($DaemonErrLogPath) -and (Test-Path -LiteralPath $DaemonErrLogPath)) {
        $allLines = @(Read-D18AllLinesSafe -Path $DaemonErrLogPath)
        $errLineCount = $allLines.Count
    }

    return [pscustomobject]@{
        capturedAtUtc   = [datetime]::UtcNow.ToString('o')
        health          = $healthRes
        diagnostics     = $diagRes
        freshness       = $freshRes
        traceRing       = $traceRes
        captureFile     = $captureState
        armMarker       = $armState
        errLogPath      = $DaemonErrLogPath
        errLogLineCount = $errLineCount
    }
}

function Test-D18PathInsideRoot {
    param(
        [string] $CandidatePath,
        [string] $RootPath
    )
    if ([string]::IsNullOrWhiteSpace($CandidatePath) -or [string]::IsNullOrWhiteSpace($RootPath)) {
        return $false
    }
    try {
        $candFull = [System.IO.Path]::GetFullPath($CandidatePath).TrimEnd('\', '/')
        $rootFull = [System.IO.Path]::GetFullPath($RootPath).TrimEnd('\', '/')
        if ($candFull.Equals($rootFull, [System.StringComparison]::OrdinalIgnoreCase)) {
            return $true
        }
        $prefix = $rootFull + [System.IO.Path]::DirectorySeparatorChar
        return $candFull.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)
    } catch {
        return $false
    }
}

$startedAtUtc = [datetime]::UtcNow.ToString('o')
$modeLabel = 'READ_ONLY_PREFLIGHT'
if ($SendSingleQuote) { $modeLabel = 'CONTROLLED_SINGLE_QUOTE' }
$targetObj = $null
$tokenHealth = $null
$credentialSelection = $null
$listenerCheck = $null
$preflightBlockers = [System.Collections.Generic.List[string]]::new()
$before = $null
$quoteAttempt = $null
$after = $null
$afterSnapshotStatus = $null
$deltas = $null
$newErrLogLines = @()
$capturedDocSummary = $null
$token = $null
$authHeaders = $null
$quoteHeaders = $null
$fallbackCandidateToken = $null

try {
    if ([string]::IsNullOrWhiteSpace($RuntimeRoot)) { $RuntimeRoot = Join-Path $InstallRoot 'runtime' }
    if ([string]::IsNullOrWhiteSpace($LogRoot))     { $LogRoot     = Join-Path $InstallRoot 'logs' }
    if ([string]::IsNullOrWhiteSpace($CapturePath)) {
        $CapturePath = Join-Path (Join-Path $RuntimeRoot 'dhan-d18-depth-capture') 'agi-depth.json'
    }

    $ipdRoot = Join-Path $InstallRoot 'iips-production-market-data'
    $irrRoot = Join-Path $InstallRoot 'iips-review-recovered'
    $captureDir = Split-Path -Parent $CapturePath
    $startedAtUtc = [datetime]::UtcNow.ToString('o')
    $baseUrl = "http://${BindAddress}:${MarketDataPort}"
    $armMarkerPath = "$CapturePath.arm"
    $freshnessQuery = "domain=D01_QUOTES&companyId=$([uri]::EscapeDataString($CompanyId))&exchangeSegment=$([uri]::EscapeDataString($ExchangeSegment))&securityId=$([uri]::EscapeDataString($SecurityId))"

    Write-Host '=============================================================' -ForegroundColor White
    Write-Host ' IIPS D-18 Diagnostic B - Capture-Path Diagnostic ' -ForegroundColor White
    Write-Host '=============================================================' -ForegroundColor White
    Write-D18Info "Started UTC     : $startedAtUtc"
    Write-D18Info "InstallRoot     : $InstallRoot"
    Write-D18Info "RuntimeRoot     : $RuntimeRoot"
    Write-D18Info "LogRoot         : $LogRoot"
    Write-D18Info "Daemon Base URL : $baseUrl"
    Write-D18Info "Instrument      : $CompanyId | $ExchangeSegment | $SecurityId (Dhan ID $ExpectedDhanSecurityId)"
    Write-D18Info "CapturePath     : $CapturePath"
    Write-D18Info "ArmMarker       : $armMarkerPath"
    $modeLabel = 'READ_ONLY_PREFLIGHT'
    if ($SendSingleQuote) { $modeLabel = 'CONTROLLED_SINGLE_QUOTE' }
    Write-D18Info "Effective Mode  : $modeLabel"

    if (-not [string]::IsNullOrWhiteSpace($OutputFile)) {
        if (Test-D18PathInsideRoot -CandidatePath $OutputFile -RootPath $captureDir) {
            Write-D18Fail "Refusing to write diagnostic output inside D-18 capture directory ($captureDir): $OutputFile"
            Write-IipsFinalStatus -Outcome 'FAIL' -Message 'Precondition failed: -OutputFile must be separate from the D-18 capture directory.' -ExitCode 2 -NoPause:$NoPause | Out-Null
            exit 2
        }
        if ((Test-D18PathInsideRoot -CandidatePath $OutputFile -RootPath $ipdRoot) -or (Test-D18PathInsideRoot -CandidatePath $OutputFile -RootPath $irrRoot)) {
            Write-D18Fail "Refusing to write diagnostic output inside a git repository working tree: $OutputFile"
            Write-IipsFinalStatus -Outcome 'FAIL' -Message 'Precondition failed: -OutputFile must be outside both git repositories.' -ExitCode 2 -NoPause:$NoPause | Out-Null
            exit 2
        }
        $script:OutputFileValidated = $true
    }

    $targetObj = [pscustomobject]@{
        installRoot            = $InstallRoot
        runtimeRoot            = $RuntimeRoot
        logRoot                = $LogRoot
        baseUrl                = $baseUrl
        companyId              = $CompanyId
        securityId             = $SecurityId
        exchangeSegment        = $ExchangeSegment
        expectedDhanSecurityId = $ExpectedDhanSecurityId
        capturePath            = $CapturePath
        armMarkerPath          = $armMarkerPath
    }

    $tokenHealth = Get-D18TransportTokenHealth -RuntimeRootPath $RuntimeRoot
    $sessionToken = [Environment]::GetEnvironmentVariable('IIPS_MARKET_DATA_TRANSPORT_TOKEN', 'Process')
    if (-not [string]::IsNullOrWhiteSpace($sessionToken)) {
        Register-D18RedactedSecret -SecretValue $sessionToken
    }

    $dpapiResult = Read-D18ExistingDpapiTransportToken -SecretFilePath $tokenHealth.dpapiTransportTokenPath
    $dpapiValid = [bool]$dpapiResult.ok
    $dpapiStatus = [string]$dpapiResult.status
    $dpapiValidationCode = [string]$dpapiResult.validationCode
    $dpapiErrorRedacted = $dpapiResult.errorRedacted
    $dpapiToken = $dpapiResult.token
    $dpapiResult = $null

    $sessionValid = [bool]($tokenHealth.processScopeSet -and $tokenHealth.formatValid)
    $sessionDiffersFromDpapi = $null
    if ($sessionValid -and $dpapiValid) {
        $sessionDiffersFromDpapi = ([string]::CompareOrdinal($sessionToken, $dpapiToken) -ne 0)
    }

    $selectedSource = 'NONE'
    $fallbackCandidateSource = $null
    $fallbackCandidateToken = $null
    $fallbackUsed = $false
    $dpapiRejectedWith401 = $false
    $token = $null

    if ($dpapiValid) {
        $selectedSource = 'DPAPI_SECRET_FILE'
        $token = $dpapiToken
        if ($sessionValid -and $sessionDiffersFromDpapi) {
            $fallbackCandidateSource = 'SESSION_ENV_FALLBACK_AFTER_DPAPI_401'
            $fallbackCandidateToken = $sessionToken
        }
    }
    if (-not $dpapiValid -and $sessionValid) {
        $selectedSource = 'SESSION_ENV'
        if ($tokenHealth.dpapiTransportTokenPresent) {
            $selectedSource = 'SESSION_ENV_AFTER_DPAPI_ERROR'
        }
        $token = $sessionToken
    }

    $dpapiToken = $null
    $sessionToken = $null
    $daemonErrLog = Find-D18DaemonErrLog -LogsDir $LogRoot

    $credentialSelection = [pscustomobject]@{
        selectedSource          = $selectedSource
        dpapiTokenPresent       = [bool]$tokenHealth.dpapiTransportTokenPresent
        dpapiTokenPath          = $tokenHealth.dpapiTransportTokenPath
        dpapiDecryptionStatus   = $dpapiStatus
        dpapiDecryptionError    = $dpapiErrorRedacted
        sessionEnvSet           = [bool]$tokenHealth.processScopeSet
        sessionEnvFormatValid   = [bool]$tokenHealth.formatValid
        sessionDiffersFromDpapi = $sessionDiffersFromDpapi
        fallbackUsed            = [bool]$fallbackUsed
        dpapiRejectedWith401    = [bool]$dpapiRejectedWith401
    }

    if ($null -eq $token) {
        $diagCode = 'TRANSPORT_TOKEN_MISSING'
        $diagDetail = 'No usable transport credential found: IIPS_MARKET_DATA_TRANSPORT_TOKEN is not set in this PowerShell session and no DPAPI transport token file exists.'

        if ($tokenHealth.dpapiTransportTokenPresent -and (-not $tokenHealth.processScopeSet) -and ($dpapiStatus -ne 'DECRYPTED_MALFORMED')) {
            $diagCode = 'DPAPI_CREDENTIAL_DECRYPT_FAILED'
            $diagDetail = "DPAPI transport token file exists at $($tokenHealth.dpapiTransportTokenPath) but read-only decryption failed (status=$dpapiStatus) and session IIPS_MARKET_DATA_TRANSPORT_TOKEN is unset. Error: $dpapiErrorRedacted"
        }
        if ($dpapiStatus -eq 'DECRYPTED_MALFORMED' -and (-not $tokenHealth.processScopeSet)) {
            $diagCode = 'HEALTH_AUTH_TOKEN_MALFORMED'
            $diagDetail = "Decrypted DPAPI transport token at $($tokenHealth.dpapiTransportTokenPath) fails daemon credential syntax (${dpapiValidationCode}: daemon requires printable ASCII with zero whitespace) and session IIPS_MARKET_DATA_TRANSPORT_TOKEN is unset. No HTTP request was sent."
        }
        if ($tokenHealth.processScopeSet -and (-not $tokenHealth.formatValid)) {
            $diagCode = 'HEALTH_AUTH_TOKEN_MALFORMED'
            $diagDetail = "IIPS_MARKET_DATA_TRANSPORT_TOKEN in this PowerShell session fails daemon credential syntax ($($tokenHealth.validationCode): daemon requires printable ASCII with zero whitespace). No HTTP request was sent; fix the session environment variable (check for trailing newlines, spaces, or non-ASCII characters) and re-run."
            if ($tokenHealth.dpapiTransportTokenPresent) {
                $diagDetail = $diagDetail + " DPAPI transport token file at $($tokenHealth.dpapiTransportTokenPath) was also unusable (status=$dpapiStatus)."
            }
        }

        Write-D18Fail $diagDetail
        $earlyReport = [pscustomobject]@{
            schemaVersion       = 1
            diagnostic          = 'D18_CAPTURE_PATH'
            startedAtUtc        = $startedAtUtc
            completedAtUtc      = [datetime]::UtcNow.ToString('o')
            mode                = $modeLabel
            noVendorRequests    = (-not [bool]$SendSingleQuote)
            noSecretsEmitted    = $true
            target              = $targetObj
            tokenHealth         = $tokenHealth
            credentialSelection = $credentialSelection
            listenerCheck       = (Get-D18ListenerSummary -Port $MarketDataPort)
            preflightBlockers   = @($diagCode)
            before              = $null
            quoteAttempt        = $null
            after               = $null
            deltas              = $null
            newDaemonErrLines   = @()
            capturedDocSummary  = $null
            diagnosis           = [pscustomobject]@{
                code         = $diagCode
                failureClass = 'PRECONDITION_ERROR'
                detail       = $diagDetail
            }
        }
        Write-D18CaptureReport -Path $OutputFile -ReportObject $earlyReport
        Write-IipsFinalStatus -Outcome 'FAIL' -Message "$diagCode : $diagDetail" -ExitCode 2 -NoPause:$NoPause | Out-Null
        exit 2
    }

    Write-D18Info "Auth credential : source=$selectedSource (dpapiPresent=$($tokenHealth.dpapiTransportTokenPresent), dpapiStatus=$dpapiStatus, sessionSet=$($tokenHealth.processScopeSet), sessionDiffersFromDpapi=$sessionDiffersFromDpapi)"
    $authHeaders = @{ 'Authorization' = "Bearer $token" }

    # -----------------------------------------------------------------------------------------
    Write-D18Step '01-before-snapshot' 'Capturing BEFORE state (health, diagnostics, freshness, trace ring, files)'

    $before = Get-D18Snapshot -BaseUrl $baseUrl -Headers $authHeaders -FreshnessQuery $freshnessQuery `
        -CaptureFile $CapturePath -ArmMarkerFile $armMarkerPath -DaemonErrLogPath $daemonErrLog

    if ((-not $before.health.ok) -and ($before.health.statusCode -eq 401) -and $before.health.isIpdUnauthenticated401 -and ($null -ne $fallbackCandidateToken)) {
        $dpapiRejectedWith401 = $true
        $fallbackUsed = $true
        $selectedSource = $fallbackCandidateSource
        $token = $fallbackCandidateToken
        $authHeaders = @{ 'Authorization' = "Bearer $token" }
        $credentialSelection = [pscustomobject]@{
            selectedSource          = $selectedSource
            dpapiTokenPresent       = [bool]$tokenHealth.dpapiTransportTokenPresent
            dpapiTokenPath          = $tokenHealth.dpapiTransportTokenPath
            dpapiDecryptionStatus   = $dpapiStatus
            dpapiDecryptionError    = $dpapiErrorRedacted
            sessionEnvSet           = [bool]$tokenHealth.processScopeSet
            sessionEnvFormatValid   = [bool]$tokenHealth.formatValid
            sessionDiffersFromDpapi = $sessionDiffersFromDpapi
            fallbackUsed            = [bool]$fallbackUsed
            dpapiRejectedWith401    = [bool]$dpapiRejectedWith401
        }
        Write-D18Warn 'GET /v1/health rejected DPAPI transport token with HTTP 401 UNAUTHENTICATED; retrying read-only /v1/health once with differing session IIPS_MARKET_DATA_TRANSPORT_TOKEN.'
        $before = Get-D18Snapshot -BaseUrl $baseUrl -Headers $authHeaders -FreshnessQuery $freshnessQuery `
            -CaptureFile $CapturePath -ArmMarkerFile $armMarkerPath -DaemonErrLogPath $daemonErrLog
    }
    $fallbackCandidateToken = $null

    $listenerCheck = $null
    if (-not $before.health.ok -or -not $before.health.isIpdHealthContract200) {
        $token = $null
        $authHeaders = $null
        $listenerCheck = Get-D18ListenerSummary -Port $MarketDataPort
        $hStatus = $before.health.statusCode
        $hErrKind = $before.health.errorKind
        $hErrCode = $before.health.errorCode
        $hErrMsg = $before.health.errorMessage
        $hDiagCode = 'HEALTH_NON_200_ERROR'
        $hDiagDetail = "GET $baseUrl/v1/health failed (status=$hStatus, errorKind=$hErrKind, errorCode=$hErrCode, errorMessage=$hErrMsg)."

        if ($hErrKind -eq 'CONNECTION_FAILED' -or $null -eq $hStatus) {
            $hDiagCode = 'DAEMON_UNREACHABLE'
            $hDiagDetail = "Unable to connect to $baseUrl/v1/health (errorKind=$hErrKind, portListening=$($listenerCheck.listening)). Confirm the IPD market-data daemon is running on ${BindAddress}:${MarketDataPort}."
            if (-not [string]::IsNullOrWhiteSpace([string]$before.health.rawRedacted)) {
                $hDiagDetail = $hDiagDetail + " Detail: $($before.health.rawRedacted)"
            }
        }
        if ($hStatus -eq 401 -and $before.health.isIpdUnauthenticated401) {
            $hDiagCode = 'HEALTH_AUTH_REJECTED_401'
            if ($fallbackUsed) {
                $hDiagDetail = "IPD daemon at $baseUrl/v1/health is reachable and enforcing bearer authentication, but rejected BOTH the DPAPI transport credential ($($tokenHealth.dpapiTransportTokenPath)) AND the differing session IIPS_MARKET_DATA_TRANSPORT_TOKEN with HTTP 401 UNAUTHENTICATED (message='$hErrMsg'). The daemon validates every request against the exact token captured at daemon startup."
            }
            if (-not $fallbackUsed -and $selectedSource -eq 'DPAPI_SECRET_FILE') {
                $dpapiRejectedWith401 = $true
                $credentialSelection.dpapiRejectedWith401 = $true
                $hDiagDetail = "IPD daemon at $baseUrl/v1/health is reachable and enforcing bearer authentication, but rejected the DPAPI transport credential ($($tokenHealth.dpapiTransportTokenPath)) with HTTP 401 UNAUTHENTICATED (message='$hErrMsg'). The daemon validates every request against the exact token captured at daemon startup."
                if (-not $tokenHealth.processScopeSet) {
                    $hDiagDetail = $hDiagDetail + ' Session IIPS_MARKET_DATA_TRANSPORT_TOKEN is unset.'
                }
                if ($sessionValid -and ($sessionDiffersFromDpapi -eq $false)) {
                    $hDiagDetail = $hDiagDetail + ' Session IIPS_MARKET_DATA_TRANSPORT_TOKEN matches the DPAPI credential.'
                }
            }
            if (-not $fallbackUsed -and $selectedSource -ne 'DPAPI_SECRET_FILE') {
                $hDiagDetail = "IPD daemon at $baseUrl/v1/health is reachable and enforcing bearer authentication, but rejected the session IIPS_MARKET_DATA_TRANSPORT_TOKEN with HTTP 401 UNAUTHENTICATED (message='$hErrMsg'). The daemon validates every request against the exact token captured at daemon startup."
                if ($tokenHealth.hasLiteralWrappingQuotes) {
                    $hDiagDetail = $hDiagDetail + ' Session token contains literal wrapping quotes.'
                }
                if ($selectedSource -eq 'SESSION_ENV_AFTER_DPAPI_ERROR') {
                    $hDiagDetail = $hDiagDetail + " DPAPI token file at $($tokenHealth.dpapiTransportTokenPath) could not be decrypted (status=$dpapiStatus)."
                }
            }
        }
        if ($hStatus -eq 401 -and -not $before.health.isIpdUnauthenticated401) {
            $hDiagCode = 'UNEXPECTED_LISTENER_ON_PORT'
            $hDiagDetail = "Endpoint $baseUrl/v1/health returned HTTP 401 WITHOUT the IPD daemon UNAUTHENTICATED JSON contract (contentType=$($before.health.contentType), server=$($before.health.serverHeader)). A non-IPD service or proxy may be listening on port $MarketDataPort."
        }
        if ($hStatus -eq 200 -and -not $before.health.isIpdHealthContract200) {
            $hDiagCode = 'UNEXPECTED_LISTENER_ON_PORT'
            $hDiagDetail = "Endpoint $baseUrl/v1/health returned HTTP 200 WITHOUT the required IPD health fields (service, providerConfiguration, liveProviderConnectivity). A different process is listening on port $MarketDataPort."
        }

        Write-D18Fail "$hDiagCode : $hDiagDetail"
        $healthFailReport = [pscustomobject]@{
            schemaVersion       = 1
            diagnostic          = 'D18_CAPTURE_PATH'
            startedAtUtc        = $startedAtUtc
            completedAtUtc      = [datetime]::UtcNow.ToString('o')
            mode                = $modeLabel
            noVendorRequests    = (-not [bool]$SendSingleQuote)
            noSecretsEmitted    = $true
            target              = $targetObj
            tokenHealth         = $tokenHealth
            credentialSelection = $credentialSelection
            listenerCheck       = $listenerCheck
            preflightBlockers   = @($hDiagCode)
            before              = $before
            quoteAttempt        = $null
            after               = $null
            deltas              = $null
            newDaemonErrLines   = @()
            capturedDocSummary  = $null
            diagnosis           = [pscustomobject]@{
                code         = $hDiagCode
                failureClass = 'PRECONDITION_ERROR'
                detail       = $hDiagDetail
            }
        }
        Write-D18CaptureReport -Path $OutputFile -ReportObject $healthFailReport
        Write-IipsFinalStatus -Outcome 'FAIL' -Message "$hDiagCode : $hDiagDetail" -ExitCode 2 -NoPause:$NoPause | Out-Null
        exit 2
    }
    Write-D18Ok "GET /v1/health -> 200 (IPD contract verified; credentialSource=$selectedSource)"

    $beforeDiagCheckObj = Get-D18Prop -Object $before -Name 'diagnostics'
    $beforeDiagCheckOk = [bool](Get-D18Prop -Object $beforeDiagCheckObj -Name 'ok')
    if ($null -eq $beforeDiagCheckObj -or -not $beforeDiagCheckOk) {
        $token = $null
        $authHeaders = $null
        $dStatus = Get-D18Prop -Object $beforeDiagCheckObj -Name 'statusCode'
        $dDiagCode = 'DIAGNOSTICS_ENDPOINT_FAILED'
        $dDiagDetail = "GET $baseUrl/v1/diagnostics failed (status=$dStatus) after /v1/health succeeded."
        Write-D18Fail $dDiagDetail
        $diagFailReport = [pscustomobject]@{
            schemaVersion       = 1
            diagnostic          = 'D18_CAPTURE_PATH'
            startedAtUtc        = $startedAtUtc
            completedAtUtc      = [datetime]::UtcNow.ToString('o')
            mode                = $modeLabel
            noVendorRequests    = (-not [bool]$SendSingleQuote)
            noSecretsEmitted    = $true
            target              = $targetObj
            tokenHealth         = $tokenHealth
            credentialSelection = $credentialSelection
            listenerCheck       = (Get-D18ListenerSummary -Port $MarketDataPort)
            preflightBlockers   = @($dDiagCode)
            before              = $before
            quoteAttempt        = $null
            after               = $null
            afterSnapshotStatus = $null
            deltas              = $null
            newDaemonErrLines   = @()
            capturedDocSummary  = $null
            diagnosis           = [pscustomobject]@{
                code         = $dDiagCode
                failureClass = 'PRECONDITION_ERROR'
                detail       = $dDiagDetail
            }
        }
        Write-D18CaptureReport -Path $OutputFile -ReportObject $diagFailReport
        Write-IipsFinalStatus -Outcome 'FAIL' -Message "$dDiagCode : $dDiagDetail" -ExitCode 2 -NoPause:$NoPause | Out-Null
        exit 2
    }

    $diagBefore = Get-D18Prop -Object $beforeDiagCheckObj -Name 'body'
    $countersBefore = Get-D18Prop -Object $diagBefore -Name 'requestCounters'
    $cacheBefore    = Get-D18Prop -Object $diagBefore -Name 'quoteCache'
    $persistBefore  = Get-D18Prop -Object $diagBefore -Name 'persistence'
    $beforeFreshObj = Get-D18Prop -Object $before -Name 'freshness'
    $freshBefore    = Get-D18Prop -Object $beforeFreshObj -Name 'body'

    $vendorEgressMode = [string](Get-D18Prop -Object $diagBefore -Name 'vendorEgressMode')
    $providerState    = [string](Get-D18Prop -Object $diagBefore -Name 'providerState')
    $credOutcome      = [string](Get-D18Prop -Object $diagBefore -Name 'credentialResolutionOutcome')
    $authLatched      = [bool](Get-D18Prop -Object $diagBefore -Name 'authLatched')
    $vendorReqBefore  = Get-D18IntPropOrNull -Object $countersBefore -Name 'vendorRequestsTotal'
    $vendorOkBefore   = Get-D18IntPropOrNull -Object $countersBefore -Name 'vendorSuccesses'
    $quoteReqBefore   = Get-D18IntPropOrNull -Object $countersBefore -Name 'quoteRequests'
    $cacheHitsBefore  = Get-D18IntPropOrNull -Object $countersBefore -Name 'quoteCacheHits'
    $provFailBefore   = Get-D18IntPropOrNull -Object $countersBefore -Name 'providerFailures'
    $agiCacheStateBefore = [string](Get-D18Prop -Object $freshBefore -Name 'cacheState')
    $agiVerdictBefore    = [string](Get-D18Prop -Object $freshBefore -Name 'verdict')
    $agiCalModeBefore    = [string](Get-D18Prop -Object $freshBefore -Name 'calendarMode')
    $agiCalAssessBefore  = [string](Get-D18Prop -Object $freshBefore -Name 'calendarAssessment')
    $persistStatus       = [string](Get-D18Prop -Object $persistBefore -Name 'restoreStatus')
    $persistQuotes       = Get-D18IntPropOrNull -Object $persistBefore -Name 'quotesRestored'
    $beforeCaptureObj    = Get-D18Prop -Object $before -Name 'captureFile'
    $beforeArmObj        = Get-D18Prop -Object $before -Name 'armMarker'
    $beforeCaptureExists = [bool](Get-D18Prop -Object $beforeCaptureObj -Name 'exists')
    $beforeCaptureIsDir  = [bool](Get-D18Prop -Object $beforeCaptureObj -Name 'isDirectory')
    $beforeCaptureSize   = Get-D18Prop -Object $beforeCaptureObj -Name 'sizeBytes'
    $beforeCaptureSha    = Get-D18Prop -Object $beforeCaptureObj -Name 'sha256'
    $beforeArmExists     = [bool](Get-D18Prop -Object $beforeArmObj -Name 'exists')
    $beforeErrLogCount   = [int](Get-D18Prop -Object $before -Name 'errLogLineCount')

    Write-D18Info "providerState=$providerState | vendorEgressMode=$vendorEgressMode | credOutcome=$credOutcome | authLatched=$authLatched"
    Write-D18Info "counters BEFORE: quoteRequests=$quoteReqBefore quoteCacheHits=$cacheHitsBefore vendorRequestsTotal=$vendorReqBefore vendorSuccesses=$vendorOkBefore providerFailures=$provFailBefore"
    Write-D18Info "persistence    : restoreStatus=$persistStatus quotesRestored=$persistQuotes"
    Write-D18Info "AGI freshness  : cacheState=$agiCacheStateBefore verdict=$agiVerdictBefore calendarMode=$agiCalModeBefore calendarAssessment=$agiCalAssessBefore"
    Write-D18Info "captureFile    : exists=$beforeCaptureExists size=$beforeCaptureSize"
    Write-D18Info "armMarker      : exists=$beforeArmExists"

    # -----------------------------------------------------------------------------------------
    Write-D18Step '02-preflight-analysis' 'Evaluating preflight blockers before any quote request'

    $preflightBlockers = [System.Collections.Generic.List[string]]::new()
    if ($vendorEgressMode -eq 'DISABLED_PRE_ACCESS') {
        $preflightBlockers.Add('VENDOR_EGRESS_DISABLED_PRE_ACCESS')
        Write-D18Fail 'vendorEgressMode is DISABLED_PRE_ACCESS (daemon cannot contact Dhan).'
    }
    if ($authLatched) {
        $preflightBlockers.Add('AUTH_LATCHED_RESTART_REQUIRED')
        Write-D18Fail 'Daemon authLatched is true (no vendor calls possible until re-provision + restart).'
    }
    if (-not $beforeArmExists) {
        $preflightBlockers.Add('ARM_MARKER_MISSING')
        Write-D18Warn "Arm marker is absent: $armMarkerPath"
    }
    if ($beforeCaptureIsDir) {
        $preflightBlockers.Add('CAPTURE_PATH_IS_DIRECTORY')
        Write-D18Fail "CapturePath is a directory: $CapturePath"
    }
    if ($agiCacheStateBefore -eq 'CURRENT') {
        $preflightBlockers.Add('AGI_QUOTE_ALREADY_CACHED_CURRENT')
        Write-D18Warn "AGI quote is ALREADY cached with cacheState=CURRENT (asOf=$(Get-D18Prop -Object $freshBefore -Name 'asOf')). A POST /v1/quotes will hit SKIPPED_FRESH and NEVER call Dhan!"
    }
    if ($preflightBlockers.Count -eq 0) {
        Write-D18Ok 'No preflight blockers detected on daemon state, AGI freshness, or arm marker.'
    }

    $diagnosisCode = 'READ_ONLY_PREFLIGHT_READY'
    $diagnosisFailureClass = 'NONE'
    $diagnosisDetail = 'Read-only preflight completed with no blockers. Re-run with -SendSingleQuote when ready to test one controlled AGI quote.'

    if (-not $SendSingleQuote) {
        if ($preflightBlockers.Count -gt 0) {
            $diagnosisCode = 'READ_ONLY_PREFLIGHT_BLOCKERS_DETECTED'
            $diagnosisFailureClass = 'PRECONDITION_ERROR'
            $diagnosisDetail = 'Read-only preflight detected blocker(s): ' + [string]::Join(', ', $preflightBlockers.ToArray())
        }
    }

    # -----------------------------------------------------------------------------------------
    if ($SendSingleQuote) {
        Write-D18Step '03-single-quote' 'Controlled single AGI quote request'

        $abortDueToCache = ($agiCacheStateBefore -eq 'CURRENT' -and -not $ForceQuoteWhenCached)
        if ($abortDueToCache) {
            $diagnosisCode = 'PREFLIGHT_ABORT_CACHE_CURRENT'
            $diagnosisFailureClass = 'PRECONDITION_ERROR'
            $diagnosisDetail = 'Aborted BEFORE sending POST /v1/quotes because GET /v1/freshness already reports cacheState=CURRENT for EQ_AGI_IN. Sending a quote now would hit SKIPPED_FRESH without calling Dhan. Clear/disable W-23 persisted state or wait for cache expiry and restart cleanly (or pass -ForceQuoteWhenCached to observe the cache hit directly).'
            Write-D18Warn $diagnosisDetail
        }

        if (-not $abortDueToCache) {
            $quoteHeaders = @{ 'Authorization' = "Bearer $token" }
            $traceActionId = $null
            if ($IncludeTraceHeaders) {
                $traceActionId = [guid]::NewGuid().ToString()
                $quoteHeaders['X-IIPS-Trace-Version'] = '1'
                $quoteHeaders['X-IIPS-Action-Id'] = $traceActionId
                Write-D18Info "Trace headers enabled: actionId=$traceActionId"
            }

            $quoteBodyObj = [ordered]@{
                companyId       = $CompanyId
                securityId      = $SecurityId
                exchangeSegment = $ExchangeSegment
            }
            $quoteBodyJson = $quoteBodyObj | ConvertTo-Json -Compress
            Write-D18Info "Sending EXACTLY ONE POST $baseUrl/v1/quotes body=$quoteBodyJson"

            $quoteRes = Invoke-D18HttpJsonClean -Method 'POST' -Url "$baseUrl/v1/quotes" -Headers $quoteHeaders -Body $quoteBodyJson -TimeoutSec 20
            $quoteStatus       = Get-D18Prop -Object $quoteRes -Name 'statusCode'
            $quoteOk           = [bool](Get-D18Prop -Object $quoteRes -Name 'ok')
            $quoteContentType  = Get-D18Prop -Object $quoteRes -Name 'contentType'
            $quoteErrKind      = Get-D18Prop -Object $quoteRes -Name 'errorKind'
            $quoteErrCode      = Get-D18Prop -Object $quoteRes -Name 'errorCode'
            $quoteErrMsg       = Get-D18Prop -Object $quoteRes -Name 'errorMessage'
            $quoteVendorStatus = Get-D18Prop -Object $quoteRes -Name 'vendorHttpStatus'
            $quoteBody         = Get-D18Prop -Object $quoteRes -Name 'body'
            $quoteRawRedacted  = Get-D18Prop -Object $quoteRes -Name 'rawRedacted'

            $quoteAttempt = [pscustomobject]@{
                sentAtUtc        = [datetime]::UtcNow.ToString('o')
                requestBody      = $quoteBodyObj
                traceActionId    = $traceActionId
                statusCode       = $quoteStatus
                ok               = $quoteOk
                contentType      = $quoteContentType
                errorKind        = $quoteErrKind
                errorCode        = $quoteErrCode
                errorMessage     = $quoteErrMsg
                vendorHttpStatus = $quoteVendorStatus
                responseBody     = $quoteBody
                rawRedacted      = $quoteRawRedacted
            }
            Write-D18Info "POST /v1/quotes HTTP status -> $quoteStatus (ok=$quoteOk, errorKind=$quoteErrKind, errorCode=$quoteErrCode, vendorHttpStatus=$quoteVendorStatus)"
            if (-not $quoteOk -and -not [string]::IsNullOrWhiteSpace([string]$quoteErrMsg)) {
                Write-D18Warn "POST /v1/quotes error message -> $quoteErrMsg"
            }

            # ---------------------------------------------------------------------------------
            Write-D18Step '04-after-snapshot' 'Capturing AFTER state and computing exact deltas'

            Start-Sleep -Milliseconds 300
            $after = Get-D18Snapshot -BaseUrl $baseUrl -Headers $authHeaders -FreshnessQuery $freshnessQuery `
                -CaptureFile $CapturePath -ArmMarkerFile $armMarkerPath -DaemonErrLogPath $daemonErrLog `
                -ProbeSecondaryWhenHealthDegraded

            $afterHealthObj = Get-D18Prop -Object $after -Name 'health'
            $afterDiagObj   = Get-D18Prop -Object $after -Name 'diagnostics'
            $afterHealthOk  = [bool](Get-D18Prop -Object $afterHealthObj -Name 'ok')
            $afterDiagOk    = [bool](Get-D18Prop -Object $afterDiagObj -Name 'ok')
            $diagAfter      = Get-D18Prop -Object $afterDiagObj -Name 'body'
            $countersAfter  = Get-D18Prop -Object $diagAfter -Name 'requestCounters'
            $afterLastFailureCategory = Get-D18Prop -Object $diagAfter -Name 'lastFailureCategory'

            $afterDiagnosticsAvailable = ($null -ne $afterDiagObj) -and $afterDiagOk -and ($null -ne $diagAfter)
            $afterCountersAvailable    = ($null -ne $countersAfter)

            $afterSnapshotStatus = [pscustomobject]@{
                afterHealthOk              = [bool]$afterHealthOk
                afterHealthStatusCode      = Get-D18Prop -Object $afterHealthObj -Name 'statusCode'
                afterHealthErrorKind       = Get-D18Prop -Object $afterHealthObj -Name 'errorKind'
                afterDiagnosticsAvailable  = [bool]$afterDiagnosticsAvailable
                afterDiagnosticsStatusCode = Get-D18Prop -Object $afterDiagObj -Name 'statusCode'
                afterDiagnosticsErrorKind  = Get-D18Prop -Object $afterDiagObj -Name 'errorKind'
                afterCountersAvailable     = [bool]$afterCountersAvailable
                afterLastFailureCategory   = $afterLastFailureCategory
            }

            if (-not $afterDiagnosticsAvailable) {
                Write-D18Warn ("AFTER /v1/diagnostics unavailable (healthOk=$afterHealthOk, healthStatus=$($afterSnapshotStatus.afterHealthStatusCode), diagStatus=$($afterSnapshotStatus.afterDiagnosticsStatusCode), diagErrorKind=$($afterSnapshotStatus.afterDiagnosticsErrorKind)); counter deltas will be reported as null rather than fabricated.")
            }

            $vendorReqAfter  = Get-D18IntPropOrNull -Object $countersAfter -Name 'vendorRequestsTotal'
            $vendorOkAfter   = Get-D18IntPropOrNull -Object $countersAfter -Name 'vendorSuccesses'
            $quoteReqAfter   = Get-D18IntPropOrNull -Object $countersAfter -Name 'quoteRequests'
            $cacheHitsAfter  = Get-D18IntPropOrNull -Object $countersAfter -Name 'quoteCacheHits'
            $provFailAfter   = Get-D18IntPropOrNull -Object $countersAfter -Name 'providerFailures'

            $deltaQuoteReq  = Get-D18SafeDelta -AfterValue $quoteReqAfter -BeforeValue $quoteReqBefore
            $deltaCacheHits = Get-D18SafeDelta -AfterValue $cacheHitsAfter -BeforeValue $cacheHitsBefore
            $deltaVendorReq = Get-D18SafeDelta -AfterValue $vendorReqAfter -BeforeValue $vendorReqBefore
            $deltaVendorOk  = Get-D18SafeDelta -AfterValue $vendorOkAfter -BeforeValue $vendorOkBefore
            $deltaProvFail  = Get-D18SafeDelta -AfterValue $provFailAfter -BeforeValue $provFailBefore

            $afterCaptureObj    = Get-D18Prop -Object $after -Name 'captureFile'
            $afterArmObj        = Get-D18Prop -Object $after -Name 'armMarker'
            $afterCaptureExists = [bool](Get-D18Prop -Object $afterCaptureObj -Name 'exists')
            $afterCaptureIsDir  = [bool](Get-D18Prop -Object $afterCaptureObj -Name 'isDirectory')
            $afterCaptureSha    = Get-D18Prop -Object $afterCaptureObj -Name 'sha256'
            $afterArmExists     = [bool](Get-D18Prop -Object $afterArmObj -Name 'exists')

            $captureCreated = (-not $beforeCaptureExists) -and $afterCaptureExists -and (-not $afterCaptureIsDir)
            $captureUpdated = $beforeCaptureExists -and $afterCaptureExists -and (-not $afterCaptureIsDir) -and ($beforeCaptureSha -ne $afterCaptureSha)
            $armConsumed    = $beforeArmExists -and (-not $afterArmExists)

            $deltas = [pscustomobject]@{
                countersAvailable        = [bool]$afterCountersAvailable
                quoteRequestsDelta       = $deltaQuoteReq
                quoteCacheHitsDelta      = $deltaCacheHits
                vendorRequestsTotalDelta = $deltaVendorReq
                vendorSuccessesDelta     = $deltaVendorOk
                providerFailuresDelta    = $deltaProvFail
                captureFileCreated       = [bool]$captureCreated
                captureFileHashChanged   = [bool]$captureUpdated
                armMarkerConsumed        = [bool]$armConsumed
            }

            $dispQuoteReq  = 'unavailable'
            $dispCacheHits = 'unavailable'
            $dispVendorReq = 'unavailable'
            $dispVendorOk  = 'unavailable'
            $dispProvFail  = 'unavailable'
            if ($null -ne $deltaQuoteReq)  { $dispQuoteReq  = "+$deltaQuoteReq" }
            if ($null -ne $deltaCacheHits) { $dispCacheHits = "+$deltaCacheHits" }
            if ($null -ne $deltaVendorReq) { $dispVendorReq = "+$deltaVendorReq" }
            if ($null -ne $deltaVendorOk)  { $dispVendorOk  = "+$deltaVendorOk" }
            if ($null -ne $deltaProvFail)  { $dispProvFail  = "+$deltaProvFail" }

            Write-D18Info "DELTAS: countersAvailable=$afterCountersAvailable quoteReq=$dispQuoteReq cacheHits=$dispCacheHits vendorReq=$dispVendorReq vendorOk=$dispVendorOk provFail=$dispProvFail"
            Write-D18Info "FILES : captureCreated=$captureCreated captureHashChanged=$captureUpdated armConsumed=$armConsumed"

            if (-not [string]::IsNullOrWhiteSpace($daemonErrLog) -and (Test-Path -LiteralPath $daemonErrLog)) {
                $allErrAfter = @(Read-D18AllLinesSafe -Path $daemonErrLog)
                if ($allErrAfter.Count -gt $beforeErrLogCount) {
                    $newSlice = @($allErrAfter[$beforeErrLogCount..($allErrAfter.Count - 1)])
                    $newErrLogLines = @($newSlice | ForEach-Object { Redact-D18Text -Text ([string]$_) })
                    foreach ($nl in $newErrLogLines) {
                        Write-D18Info "NEW DAEMON STDERR: $nl"
                    }
                }
            }

            if ($afterCaptureExists -and -not $afterCaptureIsDir) {
                try {
                    $doc = Get-Content -LiteralPath $CapturePath -Raw | ConvertFrom-Json
                    $quotesArr = @(Get-D18Prop -Object $doc -Name 'quotes')
                    $firstQuote = $null
                    if ($quotesArr.Count -gt 0) { $firstQuote = $quotesArr[0] }
                    $capturedDocSummary = [pscustomobject]@{
                        captureSchemaVersion  = Get-D18Prop -Object $doc -Name 'captureSchemaVersion'
                        capturedAtUtc         = Get-D18Prop -Object $doc -Name 'capturedAtUtc'
                        httpStatus            = Get-D18Prop -Object $doc -Name 'httpStatus'
                        responseStatus        = Get-D18Prop -Object $doc -Name 'responseStatus'
                        requestedSecurityIds  = @(Get-D18Prop -Object $doc -Name 'requestedSecurityIds')
                        instrumentsInResponse = Get-D18Prop -Object $doc -Name 'instrumentsInResponse'
                        firstQuoteSegment     = Get-D18Prop -Object $firstQuote -Name 'segment'
                        firstQuoteSecurityId  = Get-D18Prop -Object $firstQuote -Name 'securityId'
                        firstQuoteDepthState  = Get-D18Prop -Object $firstQuote -Name 'depthState'
                    }
                } catch {
                    $capturedDocSummary = [pscustomobject]@{ parseError = 'INVALID_JSON' }
                }
            }

            # Deterministic diagnosis classification
            $d18NewLines = @($newErrLogLines | Where-Object { $_ -match '\[dhan-depth-capture\] outcome=' })

            if (($captureCreated -or $captureUpdated) -and ($quoteStatus -eq 200)) {
                $diagnosisCode = 'CAPTURE_SUCCEEDED'
                $diagnosisFailureClass = 'NONE'
                $diagnosisDetail = "Capture file written at $CapturePath (armConsumed=$armConsumed, vendorReq=$dispVendorReq)."
                Write-D18Ok $diagnosisDetail
            }
            if (($captureCreated -or $captureUpdated) -and ($quoteStatus -ne 200)) {
                $diagnosisCode = 'CAPTURE_WRITTEN_BUT_LOCAL_QUOTE_FAILED'
                $diagnosisFailureClass = 'QUOTE_REQUEST_FAILURE'
                $capHttp = Get-D18Prop -Object $capturedDocSummary -Name 'httpStatus'
                $capRespStatus = Get-D18Prop -Object $capturedDocSummary -Name 'responseStatus'
                $diagnosisDetail = "Capture file written at $CapturePath (armConsumed=$armConsumed, capturedHttpStatus=$capHttp, capturedResponseStatus=$capRespStatus), BUT local POST /v1/quotes returned HTTP $quoteStatus (errorKind=$quoteErrKind, errorCode=$quoteErrCode, vendorHttpStatus=$quoteVendorStatus, afterLastFailureCategory=$afterLastFailureCategory, vendorReq=$dispVendorReq, provFail=$dispProvFail). Capture executes at raw JSON ingress before post-capture normalization/validation/freshness checks."
                if (-not [string]::IsNullOrWhiteSpace([string]$quoteErrMsg)) {
                    $diagnosisDetail = $diagnosisDetail + " Error: $quoteErrMsg"
                }
                Write-D18Fail $diagnosisDetail
            }
            if (-not ($captureCreated -or $captureUpdated)) {
                if ($quoteStatus -ne 200) {
                    $diagnosisCode = 'VENDOR_REQUEST_FAILED_NON_2XX'
                    $diagnosisFailureClass = 'QUOTE_REQUEST_FAILURE'
                    $diagnosisDetail = "POST /v1/quotes returned HTTP $quoteStatus (errorKind=$quoteErrKind, errorCode=$quoteErrCode, vendorHttpStatus=$quoteVendorStatus, afterLastFailureCategory=$afterLastFailureCategory, vendorReq=$dispVendorReq, provFail=$dispProvFail). captureRawDepthIfEnabled only runs after a 2xx JSON response from Dhan."
                    if (-not [string]::IsNullOrWhiteSpace([string]$quoteErrMsg)) {
                        $diagnosisDetail = $diagnosisDetail + " Error: $quoteErrMsg"
                    }
                    Write-D18Fail $diagnosisDetail
                }
                if ($quoteStatus -eq 200 -and $null -eq $deltaVendorReq) {
                    $diagnosisCode = 'CAPTURE_OUTCOME_INDETERMINATE_AFTER_SNAPSHOT_UNAVAILABLE'
                    $diagnosisFailureClass = 'CAPTURE_PIPELINE_FAILURE'
                    $diagnosisDetail = "POST /v1/quotes returned HTTP 200 and $CapturePath was NOT created/updated (armConsumed=$armConsumed), while AFTER /v1/diagnostics was unavailable (healthOk=$afterHealthOk, diagStatus=$($afterSnapshotStatus.afterDiagnosticsStatusCode)), so vendor request delta cannot be determined."
                    Write-D18Fail $diagnosisDetail
                }
                if ($quoteStatus -eq 200 -and $null -ne $deltaVendorReq -and $deltaVendorReq -eq 0) {
                    $diagnosisCode = 'CACHE_HIT_NO_VENDOR_CALL'
                    $diagnosisFailureClass = 'CAPTURE_PIPELINE_FAILURE'
                    $diagnosisDetail = "POST /v1/quotes returned HTTP 200 with vendorRequestsTotalDelta=0 (quoteCacheHitsDelta=$dispCacheHits). The response was served from cache (SKIPPED_FRESH / W-23 restored cache) and NEVER reached DhanApiClient.executeJsonPost or captureRawDepthIfEnabled."
                    Write-D18Fail $diagnosisDetail
                }
                if ($quoteStatus -eq 200 -and $null -ne $deltaVendorReq -and $deltaVendorReq -gt 0) {
                    $diagnosisCode = 'VENDOR_CALL_SUCCEEDED_BUT_CAPTURE_NOT_WRITTEN'
                    $diagnosisFailureClass = 'CAPTURE_PIPELINE_FAILURE'
                    $stderrHint = 'No [dhan-depth-capture] stderr line emitted (either running pre-instrumentation build or IIPS_DHAN_DEPTH_CAPTURE_PATH was unset in daemon process environment).'
                    if ($d18NewLines.Count -gt 0) {
                        $stderrHint = 'Daemon emitted: ' + ($d18NewLines -join ' | ')
                    }
                    $diagnosisDetail = "POST /v1/quotes reached Dhan and succeeded (HTTP 200, vendorReq=$dispVendorReq, vendorOk=$dispVendorOk), yet $CapturePath was NOT created/updated (armConsumed=$armConsumed). $stderrHint"
                    Write-D18Fail $diagnosisDetail
                }
            }
        }
    }

    # -----------------------------------------------------------------------------------------
    Write-D18Step '05-report' 'Finalizing capture-path diagnostic output'

    $token = $null
    $authHeaders = $null
    $quoteHeaders = $null

    $report = [pscustomobject]@{
        schemaVersion       = 1
        diagnostic          = 'D18_CAPTURE_PATH'
        startedAtUtc        = $startedAtUtc
        completedAtUtc      = [datetime]::UtcNow.ToString('o')
        mode                = $modeLabel
        noVendorRequests    = (-not [bool]$SendSingleQuote)
        noSecretsEmitted    = $true
        target              = $targetObj
        tokenHealth         = $tokenHealth
        credentialSelection = $credentialSelection
        listenerCheck       = $listenerCheck
        preflightBlockers   = $preflightBlockers.ToArray()
        before              = $before
        quoteAttempt        = $quoteAttempt
        after               = $after
        afterSnapshotStatus = $afterSnapshotStatus
        deltas              = $deltas
        newDaemonErrLines   = @($newErrLogLines)
        capturedDocSummary  = $capturedDocSummary
        diagnosis           = [pscustomobject]@{
            code         = $diagnosisCode
            failureClass = $diagnosisFailureClass
            detail       = $diagnosisDetail
        }
    }

    Write-D18CaptureReport -Path $OutputFile -ReportObject $report

    $isPass = ($diagnosisCode -eq 'CAPTURE_SUCCEEDED') -or ($diagnosisCode -eq 'READ_ONLY_PREFLIGHT_READY')
    if ($isPass) {
        Write-IipsFinalStatus -Outcome 'PASS' -Message "$diagnosisCode : $diagnosisDetail" -ExitCode 0 -NoPause:$NoPause | Out-Null
        exit 0
    }
    Write-IipsFinalStatus -Outcome 'FAIL' -Message "$diagnosisCode : $diagnosisDetail" -ExitCode 3 -NoPause:$NoPause | Out-Null
    exit 3
} catch {
    $token = $null
    $authHeaders = $null
    $quoteHeaders = $null
    $fallbackCandidateToken = $null
    $errType = $_.Exception.GetType().FullName
    $errLine = $_.InvocationInfo.ScriptLineNumber
    $safeErr = Redact-D18Text -Text ([string]$_.Exception.Message)
    Write-D18Fail "Unhandled diagnostic error in stage [$script:CurrentStage] ($errType at line $errLine): $safeErr"
    if ($script:OutputFileValidated -and -not [string]::IsNullOrWhiteSpace($OutputFile)) {
        try {
            $blockersArr = @()
            if ($null -ne $preflightBlockers) { $blockersArr = $preflightBlockers.ToArray() }
            $errReport = [pscustomobject]@{
                schemaVersion       = 1
                diagnostic          = 'D18_CAPTURE_PATH'
                startedAtUtc        = $startedAtUtc
                completedAtUtc      = [datetime]::UtcNow.ToString('o')
                mode                = $modeLabel
                noVendorRequests    = (-not [bool]$SendSingleQuote)
                noSecretsEmitted    = $true
                target              = $targetObj
                tokenHealth         = $tokenHealth
                credentialSelection = $credentialSelection
                listenerCheck       = $listenerCheck
                preflightBlockers   = $blockersArr
                before              = $before
                quoteAttempt        = $quoteAttempt
                after               = $after
                afterSnapshotStatus = $afterSnapshotStatus
                deltas              = $deltas
                newDaemonErrLines   = @($newErrLogLines)
                capturedDocSummary  = $capturedDocSummary
                error               = [pscustomobject]@{
                    stage           = $script:CurrentStage
                    failureClass    = 'DIAGNOSTIC_IMPLEMENTATION_ERROR'
                    exceptionType   = $errType
                    scriptLine      = $errLine
                    messageRedacted = $safeErr
                }
                diagnosis           = [pscustomobject]@{
                    code         = 'UNHANDLED_DIAGNOSTIC_ERROR'
                    failureClass = 'DIAGNOSTIC_IMPLEMENTATION_ERROR'
                    detail       = "Stage [$script:CurrentStage] ($errType at line $errLine): $safeErr"
                }
            }
            Write-D18CaptureReport -Path $OutputFile -ReportObject $errReport
        } catch { }
    }
    Write-IipsFinalStatus -Outcome 'FAIL' -Message "D-18 capture-path diagnostic failed in stage [$script:CurrentStage] ($errType at line $errLine): $safeErr" -ExitCode 1 -NoPause:$NoPause | Out-Null
    exit 1
}
