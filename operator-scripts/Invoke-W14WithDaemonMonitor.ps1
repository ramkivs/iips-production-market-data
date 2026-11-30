#Requires -Version 5.1
<#
.SYNOPSIS
    Runs the W-14 quote script while recording IPD daemon process/listener state.
.DESCRIPTION
    Takes a baseline immediately before launch, samples port 8791 and its owning
    process during W-14 execution, and records a final snapshot and W-14 exit code.
    It never starts, stops, or signals the IPD daemon. W-14 stdout/stderr are
    captured separately from the JSON-lines monitor log. The W-14 child inherits
    the caller's environment, including IIPS_MARKET_DATA_TRANSPORT_TOKEN. The
    quote pacing value is forwarded; the child enforces a safe minimum and stops
    immediately after a daemon 429 or recognizable vendor-429 response signal.
#>
[CmdletBinding()]
param(
    [ValidateNotNullOrEmpty()]
    [string] $W14ScriptPath = 'D:\SCRIPTS\Invoke-W14LiveQuotes.ps1',

    [ValidateNotNullOrEmpty()]
    [string] $LogRoot = 'H:\IIPS\LOGS',

    [ValidateRange(1, 60)]
    [int] $SampleIntervalSeconds = 1,

    # W-14 enforces a minimum 1100 ms delay, preserving headroom under the daemon's
    # shared 60 requests / rolling 60 seconds budget. Forwarded to the child script.
    [ValidateRange(0, 10000)]
    [int] $DelayMsBetweenQuotes = 1100,

    [ValidateNotNullOrEmpty()]
    [string] $TransportTokenPath = 'H:\IIPS\runtime\secrets\market-data-transport-token.dpapi',

    [ValidateNotNullOrEmpty()]
    [string] $PowerShellPath = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($PowerShellPath)) {
    # Prefer PowerShell 7 when installed. The user's interactive host may be pwsh,
    # but Start-Process does not inherit that executable unless we select it here.
    $pwshCommand = Get-Command -Name 'pwsh.exe' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -ne $pwshCommand) {
        $PowerShellPath = $pwshCommand.Source
    } else {
        $PowerShellPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    }
}
if (-not (Test-Path -LiteralPath $W14ScriptPath -PathType Leaf)) {
    throw "W-14 script was not found: $W14ScriptPath"
}
if (-not (Test-Path -LiteralPath $PowerShellPath -PathType Leaf)) {
    throw "Windows PowerShell executable was not found: $PowerShellPath"
}
if (-not (Test-Path -LiteralPath $LogRoot -PathType Container)) {
    New-Item -ItemType Directory -Path $LogRoot -Force | Out-Null
}

$runStamp = [DateTime]::Now.ToString('yyyyMMdd-HHmmss-fff')
$monitorPath = Join-Path $LogRoot "w14-daemon-monitor-$runStamp.jsonl"
$stdoutPath = Join-Path $LogRoot "w14-script-$runStamp.stdout.log"
$stderrPath = Join-Path $LogRoot "w14-script-$runStamp.stderr.log"

# Surface paths immediately: W-14 output is redirected to files and this wrapper
# otherwise stays quiet until the child exits.
Write-Host "Daemon monitor log : $monitorPath" -ForegroundColor Cyan
Write-Host "W-14 stdout log    : $stdoutPath" -ForegroundColor Cyan
Write-Host "W-14 stderr log    : $stderrPath" -ForegroundColor Cyan
Write-Host 'Checking IPD listener on port 8791 before launching W-14...' -ForegroundColor Yellow

$script:MonitorWriter = [System.IO.StreamWriter]::new(
    $monitorPath,
    $false,
    [System.Text.UTF8Encoding]::new($false)
)
$script:ObservedDaemonPids = New-Object System.Collections.ArrayList
$script:operatorInjectedTransportToken = $false
$script:priorTransportToken = $null
$script:hadPriorTransportToken = $false

function Set-OperatorTransportTokenFromDpapi {
    if ($env:OS -ne 'Windows_NT') {
        throw 'Reading the local transport credential requires Windows DPAPI.'
    }
    if (-not (Test-Path -LiteralPath $TransportTokenPath -PathType Leaf)) {
        throw "Existing DPAPI-protected transport token not found: $TransportTokenPath. No token was created or replaced."
    }

    $protectedText = $null
    $secureToken = $null
    $tokenPointer = [IntPtr]::Zero
    try {
        $protectedText = (Get-Content -LiteralPath $TransportTokenPath -Raw -ErrorAction Stop).Trim()
        if ([string]::IsNullOrWhiteSpace($protectedText)) {
            throw 'The existing DPAPI-protected transport credential is empty.'
        }
        $secureToken = ConvertTo-SecureString -String $protectedText -ErrorAction Stop
        $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
        $plainToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
        if ([string]::IsNullOrWhiteSpace($plainToken)) {
            throw 'The existing DPAPI-protected transport credential decrypted to an empty value.'
        }

        $script:hadPriorTransportToken = Test-Path Env:\IIPS_MARKET_DATA_TRANSPORT_TOKEN
        if ($script:hadPriorTransportToken) {
            $script:priorTransportToken = [string]$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN
        }
        $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN = $plainToken
        $script:operatorInjectedTransportToken = $true
    }
    finally {
        if ($tokenPointer -ne [IntPtr]::Zero) {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer)
        }
        if ($null -ne $secureToken) { $secureToken.Dispose() }
        $protectedText = $null
        $plainToken = $null
    }
}

function Restore-OperatorTransportTokenEnvironment {
    if ($script:operatorInjectedTransportToken) {
        if ($script:hadPriorTransportToken) {
            $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN = $script:priorTransportToken
        }
        else {
            Remove-Item Env:\IIPS_MARKET_DATA_TRANSPORT_TOKEN -ErrorAction SilentlyContinue
        }
        $script:operatorInjectedTransportToken = $false
        $script:priorTransportToken = $null
        $script:hadPriorTransportToken = $false
    }
}

function Write-MonitorRecord {
    param([Parameter(Mandatory = $true)][System.Collections.IDictionary] $Record)
    $Record['timestampLocal'] = [DateTimeOffset]::Now.ToString('o')
    $Record['timestampUtc'] = [DateTimeOffset]::UtcNow.ToString('o')
    $script:MonitorWriter.WriteLine(($Record | ConvertTo-Json -Depth 8 -Compress))
    $script:MonitorWriter.Flush()
}

function Get-ProcessSnapshot {
    param([Parameter(Mandatory = $true)][int] $ProcessId)
    try {
        $process = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction Stop
        if ($null -eq $process) {
            return [pscustomobject]@{ processId = $ProcessId; exists = $false }
        }
        $parentName = $null
        try {
            $parent = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $([int]$process.ParentProcessId)" -ErrorAction Stop
            if ($null -ne $parent) { $parentName = [string]$parent.Name }
        }
        catch {
            $parentName = 'UNAVAILABLE'
        }
        return [pscustomobject]@{
            processId       = $ProcessId
            exists          = $true
            name            = [string]$process.Name
            executablePath  = [string]$process.ExecutablePath
            parentProcessId = [int]$process.ParentProcessId
            parentName      = $parentName
            creationDate    = [string]$process.CreationDate
        }
    }
    catch {
        return [pscustomobject]@{
            processId = $ProcessId
            exists    = $null
            queryError = $_.Exception.Message
        }
    }
}

function Write-DaemonSnapshot {
    param([Parameter(Mandatory = $true)][string] $Phase)

    $listeners = @()
    $queryError = $null
    try {
        $connections = @(Get-NetTCPConnection -LocalPort 8791 -State Listen -ErrorAction Stop)
        foreach ($connection in $connections) {
            $ownerPid = [int]$connection.OwningProcess
            if (-not $script:ObservedDaemonPids.Contains($ownerPid)) {
                [void]$script:ObservedDaemonPids.Add($ownerPid)
            }
            $listeners += [pscustomobject]@{
                localAddress = [string]$connection.LocalAddress
                localPort    = [int]$connection.LocalPort
                owningProcess = Get-ProcessSnapshot -ProcessId $ownerPid
            }
        }
    }
    catch {
        # On a normal no-listener sample, Get-NetTCPConnection returns no rows.
        # Keep genuine command/query errors distinguishable from that condition.
        $queryError = $_.Exception.Message
    }

    $trackedProcesses = @()
    foreach ($trackedPid in @($script:ObservedDaemonPids)) {
        $trackedProcesses += Get-ProcessSnapshot -ProcessId $trackedPid
    }

    Write-MonitorRecord ([ordered]@{
        recordType       = 'daemonSnapshot'
        phase            = $Phase
        port             = 8791
        listenerPresent  = ($listeners.Count -gt 0)
        listeners        = $listeners
        trackedProcesses = $trackedProcesses
        queryError       = $queryError
    })
    return $listeners
}

$child = $null
$childExitCode = $null
$monitorFailure = $null
try {
    # Load only the already-provisioned machine/user DPAPI token into this wrapper process.
    # Its child PowerShell inherits the environment; the original value is restored on every exit path.
    Set-OperatorTransportTokenFromDpapi

    Write-MonitorRecord ([ordered]@{
        recordType = 'runStart'
        w14Script  = [IO.Path]::GetFullPath($W14ScriptPath)
        monitorLog = $monitorPath
        childStdoutLog = $stdoutPath
        childStderrLog = $stderrPath
        sampleIntervalSeconds = $SampleIntervalSeconds
        delayMsBetweenQuotes = $DelayMsBetweenQuotes
        transportTokenPresent = -not [string]::IsNullOrWhiteSpace([string]$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN)
        note = 'Token value is intentionally not logged.'
    })

    $before = @(Write-DaemonSnapshot -Phase 'beforeW14')
    if ($before.Count -eq 0) {
        throw 'No listener was present on port 8791 before W-14 launch. W-14 was not started.'
    }

    # This wrapper intentionally passes no token or other secret on the command line.
    # The child PowerShell process inherits the current environment.
    $scriptArgument = '"{0}"' -f ([IO.Path]::GetFullPath($W14ScriptPath).Replace('"', '""'))
    $argumentLine = '-NoProfile -ExecutionPolicy Bypass -File ' + $scriptArgument + ' -DelayMsBetweenQuotes ' + [string]$DelayMsBetweenQuotes
    $child = Start-Process -FilePath $PowerShellPath `
        -ArgumentList $argumentLine `
        -WorkingDirectory (Split-Path -Parent $W14ScriptPath) `
        -RedirectStandardOutput $stdoutPath `
        -RedirectStandardError $stderrPath `
        -WindowStyle Hidden `
        -PassThru

    Write-MonitorRecord ([ordered]@{
        recordType = 'w14Started'
        w14ProcessId = [int]$child.Id
        executable = $PowerShellPath
    })
    Write-Host "W-14 started (PID $($child.Id)); sampling daemon state. Press Ctrl+C only if you intend to interrupt W-14." -ForegroundColor Yellow
    $lastHeartbeat = [DateTime]::UtcNow

    while (-not $child.WaitForExit($SampleIntervalSeconds * 1000)) {
        [void](Write-DaemonSnapshot -Phase 'duringW14')
        $child.Refresh()
        if (([DateTime]::UtcNow - $lastHeartbeat).TotalSeconds -ge 30) {
            Write-Host "Still monitoring W-14 (PID $($child.Id)); latest daemon sample is in $monitorPath" -ForegroundColor DarkGray
            $lastHeartbeat = [DateTime]::UtcNow
        }
    }
    $child.Refresh()
    $childExitCode = [int]$child.ExitCode
    [void](Write-DaemonSnapshot -Phase 'afterW14')
    Write-MonitorRecord ([ordered]@{
        recordType = 'w14Exited'
        w14ProcessId = [int]$child.Id
        exitCode = $childExitCode
        w14StdoutLog = $stdoutPath
        w14StderrLog = $stderrPath
    })
}
catch {
    $monitorFailure = $_
    try {
        Write-MonitorRecord ([ordered]@{
            recordType = 'monitorError'
            message = $_.Exception.Message
            w14ProcessId = if ($null -ne $child) { [int]$child.Id } else { $null }
            childStillRunning = if ($null -ne $child) { -not $child.HasExited } else { $false }
        })
    }
    catch {
        Write-Warning "Monitor log write failed; original monitor error: $($monitorFailure.Exception.Message)"
    }
    if ($null -ne $child) {
        try {
            $child.Refresh()
            if (-not $child.HasExited) {
                # Fail closed: stop only the W-14 PowerShell child that this wrapper launched,
                # never the independently managed IPD daemon.
                Stop-Process -Id $child.Id -Force -ErrorAction Stop
                $child.WaitForExit(5000) | Out-Null
                Write-MonitorRecord ([ordered]@{
                    recordType = 'w14StoppedAfterMonitorFailure'
                    w14ProcessId = [int]$child.Id
                    monitorError = $monitorFailure.Exception.Message
                    action = 'Stopped only wrapper-launched W-14 PowerShell child; daemon was not targeted.'
                })
            }
        }
        catch {
            Write-Warning "Could not stop or record W-14 child after monitor failure: $($_.Exception.Message)"
        }
        try { [void](Write-DaemonSnapshot -Phase 'afterMonitorFailure') } catch { }
    }
}
finally {
    Restore-OperatorTransportTokenEnvironment
    if ($null -ne $child) { $child.Dispose() }
    if ($null -ne $script:MonitorWriter) {
        $script:MonitorWriter.Flush()
        $script:MonitorWriter.Dispose()
    }
}

if ($null -ne $monitorFailure) {
    throw $monitorFailure
}
if ($null -ne $childExitCode) {
    exit $childExitCode
}
