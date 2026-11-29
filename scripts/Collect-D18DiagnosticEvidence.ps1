#Requires -Version 5.1
<#
.SYNOPSIS
    IIPS D-18 Diagnostic C - Consolidated read-only evidence collector for AGI raw-depth capture.

.DESCRIPTION
    Collects a self-contained, timestamped, strictly read-only diagnostic evidence bundle under:
        <OutputRoot>\<yyyyMMdd-HHmmssZ>\
    Default OutputRoot: <RuntimeRoot>\dhan-d18-diagnostics (i.e. H:\IIPS\runtime\dhan-d18-diagnostics),
    kept strictly separate from the D-18 raw-depth capture output directory
    (H:\IIPS\runtime\dhan-d18-depth-capture) and outside both git repositories
    (H:\IIPS\iips-production-market-data and H:\IIPS\iips-review-recovered).

    STRICT GUARANTEES:
      - ZERO vendor requests (never calls POST /v1/quotes or POST /v1/connection/verify).
      - ZERO repository writes, git mutations, builds, or service start/stop actions.
      - ZERO credential creation, rotation, printing, or persistence (Diagnostic B uses
        read-only in-memory decryption of the existing DPAPI transport token file when present
        solely to authenticate loopback daemon HTTP probes, and never touches Dhan vendor
        credentials).
      - ZERO secret leakage (multi-pattern redaction + explicit stripping of any active session
        or DPAPI transport token before any file is written).
      - FAIL-CLOSED destination separation: refuses to write diagnostic bundles inside the D-18
        capture output directory or inside either git working tree.

    BUNDLE CONTENTS:
      01-environment-and-process.json   Output of Test-D18EnvironmentAndProcess.ps1
      02-capture-path-readonly.json     Output of Test-D18CapturePath.ps1 (read-only mode)
      03-daemon-logs-sanitized.txt      Redacted tails of newest daemon err/out logs
      04-newest-pid-manifest.json       Sanitized copy of newest iips-pids-*.json manifest (if any)
      05-summary.txt                    Human-readable diagnostic summary and next-step pointers
      manifest.json                     Bundle metadata, guarantees, and SHA-256 inventory
      SHA256SUMS.txt                    SHA-256 digests of all artifacts including manifest.json

    EXIT CODES
      0  evidence bundle collected, hashed, and D-18 read-only preflight passed with no blockers
      1  unhandled error (bundle incomplete)
      2  precondition failure (missing sibling diagnostic script or invalid output destination)
      3  evidence bundle collected and hashed cleanly, but D-18 preflight is NOT ready
         (Diagnostic A failed/found blockers, Diagnostic B failed/returned 401/found blockers,
         or daemon HTTP probes were skipped)

.EXAMPLE
    Set-Location 'H:\IIPS\iips-production-market-data'
    powershell -ExecutionPolicy Bypass -File .\scripts\Collect-D18DiagnosticEvidence.ps1 -NoPause

.EXAMPLE
    Set-Location 'H:\IIPS\iips-production-market-data'
    powershell -ExecutionPolicy Bypass -File .\scripts\Collect-D18DiagnosticEvidence.ps1 `
      -InstallRoot 'H:\IIPS' -OutputRoot 'H:\IIPS\runtime\dhan-d18-diagnostics' -NoPause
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
    [string] $ScriptsRoot = '',

    [Parameter(Mandatory = $false)]
    [string] $OutputRoot = '',

    [Parameter(Mandatory = $false)]
    [ValidateSet('127.0.0.1', 'localhost')]
    [string] $BindAddress = '127.0.0.1',

    [Parameter(Mandatory = $false)]
    [ValidateRange(1, 65535)]
    [int] $MarketDataPort = 8791,

    [Parameter(Mandatory = $false)]
    [string] $CapturePath = '',

    [Parameter(Mandatory = $false)]
    [ValidateSet('NSE_EQ', 'BSE_EQ')]
    [string] $ExpectedSegment = 'NSE_EQ',

    [Parameter(Mandatory = $false)]
    [ValidatePattern('^[1-9][0-9]*$')]
    [string] $ExpectedSecurityId = '1412',

    [Parameter(Mandatory = $false)]
    [switch] $SkipDaemonHttpProbes,

    [Parameter(Mandatory = $false)]
    [switch] $NoPause
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:CurrentStage = '00-init'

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

function Redact-D18Text {
    param([string] $Text)
    if ([string]::IsNullOrEmpty($Text)) { return '' }
    $out = $Text
    $sessionToken = [string]$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN
    if (-not [string]::IsNullOrWhiteSpace($sessionToken) -and $sessionToken.Length -ge 4) {
        $out = $out.Replace($sessionToken, '[REDACTED_SESSION_TOKEN]')
    }
    $out = [regex]::Replace($out, '(?i)(Bearer\s+)[^\s''"`]+', '$1[REDACTED]')
    $out = [regex]::Replace($out, '(?i)(access-token|client-id|authorization)\s*[:=]\s*[^\s,;''"`]+', '$1=[REDACTED]')
    $out = [regex]::Replace($out, '(?i)vault://[^\s''"`),;]+', 'vault://[REDACTED]')
    $out = [regex]::Replace($out, '\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b', '[REDACTED_JWT]')
    $out = [regex]::Replace($out, '(?i)(IIPS_MARKET_DATA_TRANSPORT_TOKEN|DHAN_ACCESS_TOKEN|DHAN_CLIENT_ID|TOKEN|SECRET|PASSWORD)\s*=\s*[^\s;''"`]+', '$1=[REDACTED]')
    return $out
}

function Write-D18Utf8File {
    param([string] $Path, [string] $Content)
    $safeContent = Redact-D18Text -Text $Content
    [System.IO.File]::WriteAllText($Path, $safeContent, (New-Object System.Text.UTF8Encoding($false)))
}

function Get-D18Prop {
    param($Object, [string] $Name)
    if ($null -eq $Object) { return $null }
    $p = $Object.PSObject.Properties[$Name]
    if ($null -eq $p) { return $null }
    return $p.Value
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

function Read-D18TailLinesSafe {
    param(
        [string] $Path,
        [int] $MaxLines = 200
    )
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
    if ($null -ne $sr) { try { $sr.Dispose() } catch { } }
    if ($null -ne $fs) { try { $fs.Dispose() } catch { } }
    if (-not $readOk) {
        $fallback = @(Get-Content -LiteralPath $Path -Tail $MaxLines -ErrorAction SilentlyContinue)
        foreach ($fl in $fallback) {
            $result.Add([string]$fl)
        }
        return $result.ToArray()
    }
    $arr = $result.ToArray()
    if ($arr.Length -le $MaxLines) {
        return $arr
    }
    $startIdx = $arr.Length - $MaxLines
    $slice = [System.Collections.Generic.List[string]]::new()
    for ($i = $startIdx; $i -lt $arr.Length; $i++) {
        $slice.Add($arr[$i])
    }
    return $slice.ToArray()
}

function Find-D18DirectLogArtifacts {
    param([string] $LogsDir)
    $manifestPath = ''
    $errPath = ''
    $outPath = ''
    if ([string]::IsNullOrWhiteSpace($LogsDir) -or -not (Test-Path -LiteralPath $LogsDir)) {
        return [pscustomobject]@{
            manifestPath = $manifestPath
            errLogPath   = $errPath
            outLogPath   = $outPath
        }
    }
    $manifests = @(Get-ChildItem -LiteralPath $LogsDir -Filter 'iips-pids-*.json' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTimeUtc -Descending)
    if ($manifests.Count -gt 0) {
        $manifestPath = $manifests[0].FullName
        try {
            $parsed = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
            $procs = Get-D18Prop -Object $parsed -Name 'processes'
            if ($null -ne $procs) {
                foreach ($row in @($procs)) {
                    if ([string](Get-D18Prop -Object $row -Name 'label') -eq 'ipd-market-data-daemon') {
                        $errPath = [string](Get-D18Prop -Object $row -Name 'errLog')
                        $outPath = [string](Get-D18Prop -Object $row -Name 'outLog')
                    }
                }
            }
        } catch { }
    }
    if ([string]::IsNullOrWhiteSpace($errPath) -or -not (Test-Path -LiteralPath $errPath)) {
        $svcDirs = @(Get-ChildItem -LiteralPath $LogsDir -Filter 'services-*' -Directory -ErrorAction SilentlyContinue | Sort-Object LastWriteTimeUtc -Descending)
        foreach ($sd in $svcDirs) {
            $candErr = Join-Path $sd.FullName 'ipd-market-data-daemon.err.log'
            $candOut = Join-Path $sd.FullName 'ipd-market-data-daemon.out.log'
            if (Test-Path -LiteralPath $candErr) {
                $errPath = $candErr
                if ([string]::IsNullOrWhiteSpace($outPath) -and (Test-Path -LiteralPath $candOut)) {
                    $outPath = $candOut
                }
                break
            }
            if ([string]::IsNullOrWhiteSpace($outPath) -and (Test-Path -LiteralPath $candOut)) {
                $outPath = $candOut
            }
        }
    }
    return [pscustomobject]@{
        manifestPath = $manifestPath
        errLogPath   = $errPath
        outLogPath   = $outPath
    }
}

try {
    if ([string]::IsNullOrWhiteSpace($RuntimeRoot)) { $RuntimeRoot = Join-Path $InstallRoot 'runtime' }
    if ([string]::IsNullOrWhiteSpace($LogRoot))     { $LogRoot     = Join-Path $InstallRoot 'logs' }
    if ([string]::IsNullOrWhiteSpace($CapturePath)) {
        $CapturePath = Join-Path (Join-Path $RuntimeRoot 'dhan-d18-depth-capture') 'agi-depth.json'
    }
    if ([string]::IsNullOrWhiteSpace($OutputRoot)) {
        $OutputRoot = Join-Path $RuntimeRoot 'dhan-d18-diagnostics'
    }

    $ipdRoot = Join-Path $InstallRoot 'iips-production-market-data'
    $irrRoot = Join-Path $InstallRoot 'iips-review-recovered'
    $captureDir = Split-Path -Parent $CapturePath
    $armMarkerPath = "$CapturePath.arm"

    if (Test-D18PathInsideRoot -CandidatePath $OutputRoot -RootPath $captureDir) {
        Write-D18Fail "Refusing -OutputRoot inside D-18 capture directory ($captureDir): $OutputRoot"
        Write-IipsFinalStatus -Outcome 'FAIL' -Message 'Evidence bundle destination must remain strictly separate from the D-18 capture output directory.' -ExitCode 2 -NoPause:$NoPause | Out-Null
        exit 2
    }
    if ((Test-D18PathInsideRoot -CandidatePath $OutputRoot -RootPath $ipdRoot) -or (Test-D18PathInsideRoot -CandidatePath $OutputRoot -RootPath $irrRoot)) {
        Write-D18Fail "Refusing -OutputRoot inside a git repository working tree: $OutputRoot"
        Write-IipsFinalStatus -Outcome 'FAIL' -Message 'Evidence bundle destination must be outside both git repositories.' -ExitCode 2 -NoPause:$NoPause | Out-Null
        exit 2
    }

    $scriptA = Join-Path $PSScriptRoot 'Test-D18EnvironmentAndProcess.ps1'
    $scriptB = Join-Path $PSScriptRoot 'Test-D18CapturePath.ps1'
    if (-not (Test-Path -LiteralPath $scriptA)) {
        Write-D18Fail "Required sibling script missing: $scriptA"
        Write-IipsFinalStatus -Outcome 'FAIL' -Message 'Missing Test-D18EnvironmentAndProcess.ps1' -ExitCode 2 -NoPause:$NoPause | Out-Null
        exit 2
    }
    if (-not (Test-Path -LiteralPath $scriptB)) {
        Write-D18Fail "Required sibling script missing: $scriptB"
        Write-IipsFinalStatus -Outcome 'FAIL' -Message 'Missing Test-D18CapturePath.ps1' -ExitCode 2 -NoPause:$NoPause | Out-Null
        exit 2
    }

    $stampUtc = [datetime]::UtcNow.ToString('yyyyMMdd-HHmmssZ')
    $collectedAtUtc = [datetime]::UtcNow.ToString('o')
    $bundleDir = Join-Path $OutputRoot $stampUtc
    New-Item -ItemType Directory -Path $bundleDir -Force | Out-Null

    Write-Host '=============================================================' -ForegroundColor White
    Write-Host ' IIPS D-18 Diagnostic C - Read-Only Evidence Collector ' -ForegroundColor White
    Write-Host '=============================================================' -ForegroundColor White
    Write-D18Info "Collected UTC : $collectedAtUtc"
    Write-D18Info "Bundle Dir    : $bundleDir"
    Write-D18Info "InstallRoot   : $InstallRoot"
    Write-D18Info "IPD Repo      : $ipdRoot"
    Write-D18Info "IRR Repo      : $irrRoot"
    Write-D18Info "RuntimeRoot   : $RuntimeRoot"
    Write-D18Info "LogRoot       : $LogRoot"
    Write-D18Info "CapturePath   : $CapturePath"
    Write-D18Info "ArmMarker     : $armMarkerPath"
    Write-D18Info "Vendor Calls  : 0 (strictly read-only collector)"

    $collectorWarnings = [System.Collections.Generic.List[string]]::new()

    # -----------------------------------------------------------------------------------------
    Write-D18Step '01-run-env-process' 'Running Diagnostic A (environment, process, compiled modules, filesystem)'

    $envProcFile = Join-Path $bundleDir '01-environment-and-process.json'
    $envProcExit = 0
    $diagAError = $null
    $diagAParams = @{
        InstallRoot        = $InstallRoot
        RuntimeRoot        = $RuntimeRoot
        LogRoot            = $LogRoot
        MarketDataPort     = $MarketDataPort
        CapturePath        = $CapturePath
        ExpectedSegment    = $ExpectedSegment
        ExpectedSecurityId = $ExpectedSecurityId
        OutputFile         = $envProcFile
        NoPause            = $true
    }
    if (-not [string]::IsNullOrWhiteSpace($ScriptsRoot)) {
        $diagAParams['ScriptsRoot'] = $ScriptsRoot
    }
    $global:LASTEXITCODE = 0
    try {
        & $scriptA @diagAParams
        $envProcExit = [int]$LASTEXITCODE
    } catch {
        $envProcExit = 1
        $diagAError = Redact-D18Text -Text ([string]$_.Exception.Message)
        $collectorWarnings.Add("Diagnostic A threw: $diagAError")
        Write-D18Warn ("Diagnostic A threw: $diagAError")
    }
    Write-D18Info "Diagnostic A exit code: $envProcExit"

    if (-not (Test-Path -LiteralPath $envProcFile)) {
        $collectorWarnings.Add("Diagnostic A did not write $envProcFile (exit=$envProcExit); writing failure stub.")
        $stubA = [pscustomobject]@{
            schemaVersion    = 1
            diagnostic       = 'D18_ENVIRONMENT_AND_PROCESS'
            collectedAtUtc   = [datetime]::UtcNow.ToString('o')
            collectorStub    = $true
            exitCode         = $envProcExit
            errorRedacted    = $diagAError
            noVendorRequests = $true
            noSecretsEmitted = $true
            findings         = @(
                [pscustomobject]@{
                    severity = 'FAIL'
                    code     = 'DIAGNOSTIC_A_NO_REPORT'
                    message  = "Diagnostic A exited with code $envProcExit without writing a JSON report."
                }
            )
            summary          = [pscustomobject]@{
                failCount = 1
                warnCount = 0
                outcome   = 'DIAGNOSTIC_A_FAILED_NO_REPORT'
            }
        }
        Write-D18Utf8File -Path $envProcFile -Content (($stubA | ConvertTo-Json -Depth 8) + "`n")
        Write-D18Warn "Wrote Diagnostic A failure stub: $envProcFile"
    }

    # -----------------------------------------------------------------------------------------
    Write-D18Step '02-run-capture-path-readonly' 'Running Diagnostic B in strictly read-only mode (no quote sent)'

    $capturePathFile = Join-Path $bundleDir '02-capture-path-readonly.json'
    $capturePathExit = $null
    $diagBError = $null
    $tokenPresent = -not [string]::IsNullOrWhiteSpace([string]$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN)
    $dpapiTokenPath = Join-Path (Join-Path $RuntimeRoot 'secrets') 'market-data-transport-token.dpapi'
    $dpapiTokenPresent = [bool](Test-Path -LiteralPath $dpapiTokenPath)
    $hasAuthCredentialSource = ($tokenPresent -or $dpapiTokenPresent)

    if ($SkipDaemonHttpProbes) {
        $collectorWarnings.Add('Diagnostic B skipped by -SkipDaemonHttpProbes.')
        $skipDoc = ([pscustomobject]@{
            schemaVersion    = 1
            diagnostic       = 'D18_CAPTURE_PATH'
            skipped          = $true
            reason           = 'SKIPPED_BY_OPERATOR_SWITCH'
            noVendorRequests = $true
            diagnosis        = [pscustomobject]@{
                code   = 'SKIPPED_BY_OPERATOR_SWITCH'
                detail = 'Daemon HTTP probes skipped via -SkipDaemonHttpProbes.'
            }
        } | ConvertTo-Json -Depth 6) + "`n"
        Write-D18Utf8File -Path $capturePathFile -Content $skipDoc
        Write-D18Info 'Skipped daemon HTTP probes (-SkipDaemonHttpProbes).'
    }
    if (-not $SkipDaemonHttpProbes -and -not $hasAuthCredentialSource) {
        $collectorWarnings.Add('Diagnostic B skipped because neither DPAPI transport token file nor session IIPS_MARKET_DATA_TRANSPORT_TOKEN is present.')
        $skipDoc = ([pscustomobject]@{
            schemaVersion    = 1
            diagnostic       = 'D18_CAPTURE_PATH'
            skipped          = $true
            reason           = 'NO_TRANSPORT_CREDENTIAL_SOURCE_PRESENT'
            noVendorRequests = $true
            diagnosis        = [pscustomobject]@{
                code   = 'TRANSPORT_TOKEN_MISSING'
                detail = "Neither DPAPI transport token ($dpapiTokenPath) nor session IIPS_MARKET_DATA_TRANSPORT_TOKEN is present."
            }
        } | ConvertTo-Json -Depth 6) + "`n"
        Write-D18Utf8File -Path $capturePathFile -Content $skipDoc
        Write-D18Warn 'Skipped daemon HTTP probes because neither DPAPI transport token nor session IIPS_MARKET_DATA_TRANSPORT_TOKEN is present.'
    }
    if (-not $SkipDaemonHttpProbes -and $hasAuthCredentialSource) {
        $global:LASTEXITCODE = 0
        try {
            & $scriptB -InstallRoot $InstallRoot -RuntimeRoot $RuntimeRoot -LogRoot $LogRoot `
                -BindAddress $BindAddress -MarketDataPort $MarketDataPort -CapturePath $CapturePath `
                -ExchangeSegment $ExpectedSegment -ExpectedDhanSecurityId $ExpectedSecurityId `
                -OutputFile $capturePathFile -NoPause
            $capturePathExit = [int]$LASTEXITCODE
        } catch {
            $capturePathExit = 1
            $diagBError = Redact-D18Text -Text ([string]$_.Exception.Message)
            $collectorWarnings.Add("Diagnostic B threw: $diagBError")
            Write-D18Warn ("Diagnostic B threw: $diagBError")
        }
        Write-D18Info "Diagnostic B (read-only) exit code: $capturePathExit"

        if (-not (Test-Path -LiteralPath $capturePathFile)) {
            $collectorWarnings.Add("Diagnostic B did not write $capturePathFile (exit=$capturePathExit); writing failure stub.")
            $stubB = [pscustomobject]@{
                schemaVersion    = 1
                diagnostic       = 'D18_CAPTURE_PATH'
                completedAtUtc   = [datetime]::UtcNow.ToString('o')
                collectorStub    = $true
                exitCode         = $capturePathExit
                errorRedacted    = $diagBError
                noVendorRequests = $true
                noSecretsEmitted = $true
                diagnosis        = [pscustomobject]@{
                    code   = 'DIAGNOSTIC_B_NO_REPORT'
                    detail = "Diagnostic B exited with code $capturePathExit without writing a JSON report."
                }
            }
            Write-D18Utf8File -Path $capturePathFile -Content (($stubB | ConvertTo-Json -Depth 8) + "`n")
            Write-D18Warn "Wrote Diagnostic B failure stub: $capturePathFile"
        }
    }

    # -----------------------------------------------------------------------------------------
    Write-D18Step '03-collect-logs-and-manifest' 'Collecting redacted daemon logs and newest PID manifest'

    $envProcObj = $null
    if (Test-Path -LiteralPath $envProcFile) {
        try { $envProcObj = Get-Content -LiteralPath $envProcFile -Raw | ConvertFrom-Json } catch { $envProcObj = $null }
    }

    $logDumpLines = [System.Collections.Generic.List[string]]::new()
    $logDumpLines.Add("# IIPS D-18 Sanitized Daemon Logs (collected $collectedAtUtc)")
    $logDumpLines.Add("# Redaction applied; zero secrets or bearer tokens retained.")
    $logDumpLines.Add('')

    $daemonLogsObj = Get-D18Prop -Object $envProcObj -Name 'daemonLogs'
    $errPath = [string](Get-D18Prop -Object $daemonLogsObj -Name 'errLogPath')
    $outPath = [string](Get-D18Prop -Object $daemonLogsObj -Name 'outLogPath')
    $manifestObj = Get-D18Prop -Object $envProcObj -Name 'manifest'
    $newestManifestPath = [string](Get-D18Prop -Object $manifestObj -Name 'newestManifestPath')
    $logDiscoverySource = 'diagnostic-a-report'

    # Direct LogRoot fallback whenever Diagnostic A failed or omitted log/manifest paths.
    if ([string]::IsNullOrWhiteSpace($errPath) -or [string]::IsNullOrWhiteSpace($newestManifestPath)) {
        $directScan = Find-D18DirectLogArtifacts -LogsDir $LogRoot
        if ([string]::IsNullOrWhiteSpace($errPath) -and -not [string]::IsNullOrWhiteSpace($directScan.errLogPath)) {
            $errPath = $directScan.errLogPath
            $logDiscoverySource = 'direct-logroot-fallback'
        }
        if ([string]::IsNullOrWhiteSpace($outPath) -and -not [string]::IsNullOrWhiteSpace($directScan.outLogPath)) {
            $outPath = $directScan.outLogPath
        }
        if ([string]::IsNullOrWhiteSpace($newestManifestPath) -and -not [string]::IsNullOrWhiteSpace($directScan.manifestPath)) {
            $newestManifestPath = $directScan.manifestPath
        }
    }

    $logDumpLines.Add("# Log discovery source: $logDiscoverySource")
    $logDumpLines.Add("=== STDERR LOG: $errPath ===")
    if (-not [string]::IsNullOrWhiteSpace($errPath) -and (Test-Path -LiteralPath $errPath)) {
        $rawErr = @(Read-D18TailLinesSafe -Path $errPath -MaxLines 200)
        foreach ($ln in $rawErr) { $logDumpLines.Add((Redact-D18Text -Text ([string]$ln))) }
    }
    if ([string]::IsNullOrWhiteSpace($errPath) -or -not (Test-Path -LiteralPath $errPath)) {
        $logDumpLines.Add('(no daemon stderr log found)')
    }
    $logDumpLines.Add('')
    $logDumpLines.Add("=== STDOUT LOG: $outPath ===")
    if (-not [string]::IsNullOrWhiteSpace($outPath) -and (Test-Path -LiteralPath $outPath)) {
        $rawOut = @(Read-D18TailLinesSafe -Path $outPath -MaxLines 100)
        foreach ($ln in $rawOut) { $logDumpLines.Add((Redact-D18Text -Text ([string]$ln))) }
    }
    if ([string]::IsNullOrWhiteSpace($outPath) -or -not (Test-Path -LiteralPath $outPath)) {
        $logDumpLines.Add('(no daemon stdout log found)')
    }

    $logsFile = Join-Path $bundleDir '03-daemon-logs-sanitized.txt'
    Write-D18Utf8File -Path $logsFile -Content (([string]::Join("`n", $logDumpLines.ToArray())) + "`n")
    Write-D18Ok "Sanitized logs written: $logsFile"

    $manifestCopyFile = Join-Path $bundleDir '04-newest-pid-manifest.json'
    $pidManifestPresent = $false
    if (-not [string]::IsNullOrWhiteSpace($newestManifestPath) -and (Test-Path -LiteralPath $newestManifestPath)) {
        $rawManifest = Get-Content -LiteralPath $newestManifestPath -Raw
        Write-D18Utf8File -Path $manifestCopyFile -Content ($rawManifest.TrimEnd() + "`n")
        $pidManifestPresent = $true
        Write-D18Ok "PID manifest snapshot written: $manifestCopyFile"
    }
    if (-not $pidManifestPresent) {
        $absentManifest = ([pscustomobject]@{
            present         = $false
            searchedLogRoot = $LogRoot
            discoverySource = $logDiscoverySource
        } | ConvertTo-Json -Depth 3) + "`n"
        Write-D18Utf8File -Path $manifestCopyFile -Content $absentManifest
        Write-D18Info 'No PID manifest present; recorded explicit absence stub.'
    }

    # -----------------------------------------------------------------------------------------
    Write-D18Step '04-summary-and-hashes' 'Writing human-readable summary, manifest.json, and SHA256SUMS.txt'

    $capturePathObj = $null
    if (Test-Path -LiteralPath $capturePathFile) {
        try { $capturePathObj = Get-Content -LiteralPath $capturePathFile -Raw | ConvertFrom-Json } catch { $capturePathObj = $null }
    }

    $diagAReportPresent = ($null -ne $envProcObj) -and (-not [bool](Get-D18Prop -Object $envProcObj -Name 'collectorStub'))
    $diagBReportPresent = ($null -ne $capturePathObj) -and (-not [bool](Get-D18Prop -Object $capturePathObj -Name 'collectorStub'))
    $diagBRes = Get-D18Prop -Object $capturePathObj -Name 'diagnosis'
    $diagBCode = [string](Get-D18Prop -Object $diagBRes -Name 'code')
    $diagBDetail = [string](Get-D18Prop -Object $diagBRes -Name 'detail')
    $diagBCredSel = Get-D18Prop -Object $capturePathObj -Name 'credentialSelection'
    $diagBCredSource = [string](Get-D18Prop -Object $diagBCredSel -Name 'selectedSource')
    $diagBSessionDiffers = Get-D18Prop -Object $diagBCredSel -Name 'sessionDiffersFromDpapi'
    $diagASummary = Get-D18Prop -Object $envProcObj -Name 'summary'
    $diagAOutcome = [string](Get-D18Prop -Object $diagASummary -Name 'outcome')

    $preflightReady = ($envProcExit -eq 0) -and ($null -ne $capturePathExit) -and ($capturePathExit -eq 0) -and ($diagBCode -eq 'READ_ONLY_PREFLIGHT_READY')
    $preflightStatus = 'PREFLIGHT_NOT_READY'
    if ($preflightReady) { $preflightStatus = 'PREFLIGHT_READY' }

    $summaryLines = [System.Collections.Generic.List[string]]::new()
    $summaryLines.Add('IIPS D-18 AGI Greenpac Raw-Depth Capture - Read-Only Diagnostic Summary')
    $summaryLines.Add('=======================================================================')
    $summaryLines.Add("Collected UTC          : $collectedAtUtc")
    $summaryLines.Add("Bundle Directory       : $bundleDir")
    $summaryLines.Add("InstallRoot            : $InstallRoot")
    $summaryLines.Add("IPD Repository         : $ipdRoot")
    $summaryLines.Add("IRR Repository         : $irrRoot")
    $summaryLines.Add("RuntimeRoot            : $RuntimeRoot")
    $summaryLines.Add("LogRoot                : $LogRoot")
    $summaryLines.Add("CapturePath (separate) : $CapturePath")
    $summaryLines.Add("ArmMarker (separate)   : $armMarkerPath")
    $summaryLines.Add("PowerShell Engine      : $($PSVersionTable.PSVersion) ($($PSVersionTable.PSEdition))")
    $summaryLines.Add("Vendor Requests Issued : 0 (strictly read-only)")
    $summaryLines.Add("Secrets Collected      : none (strictly redacted)")
    $summaryLines.Add("Bundle Complete        : True")
    $summaryLines.Add("D-18 Preflight Status  : $preflightStatus")
    $summaryLines.Add("Diagnostic A Exit Code : $envProcExit (outcome=$diagAOutcome, reportPresent=$diagAReportPresent)")
    $summaryLines.Add("Diagnostic B Exit Code : $capturePathExit (code=$diagBCode, reportPresent=$diagBReportPresent)")
    $summaryLines.Add("PID Manifest Present   : $pidManifestPresent")
    $summaryLines.Add('')

    $repoObj = Get-D18Prop -Object $envProcObj -Name 'repository'
    $dcModObj = Get-D18Prop -Object $repoObj -Name 'depthCaptureModule'
    $summaryLines.Add("IPD Git HEAD           : $(Get-D18Prop -Object $repoObj -Name 'gitHead') ($(Get-D18Prop -Object $repoObj -Name 'gitBranch'))")
    $summaryLines.Add("dhan_depth_capture.js  : $(Get-D18Prop -Object $dcModObj -Name 'classification') ($((Get-D18Prop -Object $dcModObj -Name 'sizeBytes')) bytes)")
    $summaryLines.Add("dhan_depth_capture sha : $(Get-D18Prop -Object $dcModObj -Name 'sha256')")

    if ($null -ne $diagBRes) {
        $summaryLines.Add("Capture-Path Preflight : $diagBCode")
        if (-not [string]::IsNullOrWhiteSpace($diagBCredSource)) {
            $summaryLines.Add("Auth Credential Source : $diagBCredSource (sessionDiffersFromDpapi=$diagBSessionDiffers)")
        }
        $summaryLines.Add("Preflight Detail       : $diagBDetail")
    }
    if ($collectorWarnings.Count -gt 0) {
        $summaryLines.Add('')
        $summaryLines.Add('Collector Warnings:')
        foreach ($cw in $collectorWarnings) {
            $summaryLines.Add("  - $cw")
        }
    }
    $summaryLines.Add('')
    $summaryLines.Add('Findings from Diagnostic A:')
    $findingsProp = Get-D18Prop -Object $envProcObj -Name 'findings'
    $findingsWritten = 0
    if ($null -ne $findingsProp) {
        foreach ($f in @($findingsProp)) {
            if ($null -eq $f) { continue }
            $summaryLines.Add(("  [{0}] {1}: {2}" -f (Get-D18Prop -Object $f -Name 'severity'), (Get-D18Prop -Object $f -Name 'code'), (Get-D18Prop -Object $f -Name 'message')))
            $findingsWritten++
        }
    }
    if ($findingsWritten -eq 0) {
        $summaryLines.Add("  (no findings available from Diagnostic A; exit=$envProcExit)")
    }

    $summaryFile = Join-Path $bundleDir '05-summary.txt'
    Write-D18Utf8File -Path $summaryFile -Content (([string]::Join("`n", $summaryLines.ToArray())) + "`n")

    $artifactNames = @(
        '01-environment-and-process.json',
        '02-capture-path-readonly.json',
        '03-daemon-logs-sanitized.txt',
        '04-newest-pid-manifest.json',
        '05-summary.txt'
    )

    $artifactEntries = [System.Collections.Generic.List[object]]::new()
    foreach ($name in $artifactNames) {
        $full = Join-Path $bundleDir $name
        if (-not (Test-Path -LiteralPath $full)) { continue }
        $item = Get-Item -LiteralPath $full
        $sha = (Get-FileHash -LiteralPath $full -Algorithm SHA256).Hash.ToLowerInvariant()
        $artifactEntries.Add([pscustomobject]@{
            file      = $name
            sizeBytes = [int64]$item.Length
            sha256    = $sha
        })
    }

    # Explicit ToArray() avoids Windows PowerShell 5.1 'Argument types do not match' on @($list).
    $bundleManifest = [pscustomobject]@{
        schemaVersion             = 1
        evidenceId                = 'IIPS-D18-AGI-DIAGNOSTIC-BUNDLE'
        collectedAtUtc            = $collectedAtUtc
        bundleStampUtc            = $stampUtc
        installRoot               = $InstallRoot
        ipdRoot                   = $ipdRoot
        irrRoot                   = $irrRoot
        runtimeRoot               = $RuntimeRoot
        logRoot                   = $LogRoot
        capturePath               = $CapturePath
        armMarkerPath             = $armMarkerPath
        outputRoot                = $OutputRoot
        bundleDirectory           = $bundleDir
        powershellVersion         = [string]$PSVersionTable.PSVersion
        powershellEdition         = [string]$PSVersionTable.PSEdition
        noVendorRequestsIssued    = $true
        noSecretsCollected        = $true
        noRepoMutations           = $true
        bundleComplete            = $true
        preflightReady            = [bool]$preflightReady
        diagnosticPreflightStatus = $preflightStatus
        diagnosticAExitCode       = $envProcExit
        diagnosticAReportPresent  = [bool]$diagAReportPresent
        diagnosticAOutcome        = $diagAOutcome
        diagnosticBExitCode          = $capturePathExit
        diagnosticBReportPresent     = [bool]$diagBReportPresent
        diagnosticBCode              = $diagBCode
        diagnosticBCredentialSource  = $diagBCredSource
        pidManifestPresent           = [bool]$pidManifestPresent
        collectorWarnings         = $collectorWarnings.ToArray()
        artifacts                 = $artifactEntries.ToArray()
    }

    $manifestFile = Join-Path $bundleDir 'manifest.json'
    Write-D18Utf8File -Path $manifestFile -Content (($bundleManifest | ConvertTo-Json -Depth 8) + "`n")

    $shaLines = [System.Collections.Generic.List[string]]::new()
    foreach ($a in $artifactEntries) {
        $shaLines.Add(("{0}  {1}" -f $a.sha256, $a.file))
    }
    $manifestSha = (Get-FileHash -LiteralPath $manifestFile -Algorithm SHA256).Hash.ToLowerInvariant()
    $shaLines.Add(("{0}  manifest.json" -f $manifestSha))

    $shaFile = Join-Path $bundleDir 'SHA256SUMS.txt'
    Write-D18Utf8File -Path $shaFile -Content (([string]::Join("`n", $shaLines.ToArray())) + "`n")

    Write-D18Ok "Bundle manifest : $manifestFile"
    Write-D18Ok "SHA-256 sums    : $shaFile"

    if ($preflightReady) {
        Write-IipsFinalStatus -Outcome 'PASS' -Message "Read-only D-18 diagnostic evidence collected in $bundleDir (PREFLIGHT_READY)." -ExitCode 0 -NoPause:$NoPause | Out-Null
        exit 0
    }
    Write-IipsFinalStatus -Outcome 'FAIL' -Message "Read-only D-18 evidence bundle COMPLETE in $bundleDir, but D-18 preflight is NOT READY (Diagnostic A exit=$envProcExit, Diagnostic B exit=$capturePathExit, code=$diagBCode)." -ExitCode 3 -NoPause:$NoPause | Out-Null
    exit 3
} catch {
    $errType = $_.Exception.GetType().FullName
    $errLine = $_.InvocationInfo.ScriptLineNumber
    $safeErr = Redact-D18Text -Text ([string]$_.Exception.Message)
    Write-D18Fail "Unhandled collector error in stage [$script:CurrentStage] ($errType at line $errLine): $safeErr"
    Write-IipsFinalStatus -Outcome 'FAIL' -Message "D-18 diagnostic evidence collection failed in stage [$script:CurrentStage] ($errType at line $errLine): $safeErr" -ExitCode 1 -NoPause:$NoPause | Out-Null
    exit 1
}
