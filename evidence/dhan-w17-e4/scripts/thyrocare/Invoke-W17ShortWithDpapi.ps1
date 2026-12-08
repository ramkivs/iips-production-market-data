#Requires -Version 5.1
<#
.SYNOPSIS
  Single-user, local non-production W-17 short Thyrocare capture wrapper. Default is read-only preflight.
.DESCRIPTION
  No token is read and no child is launched by default. Execution requires BOTH
  -Execute and -AuthorizeShortWindow, an existing capture directory, and a new output
  directory. One local request may reach the vendor; the existing daemon may perform
  a bounded 401/403 auth retry. The wrapper and child do not retry.
  Reads the existing DPAPI-protected local transport credential only for the child;
  never creates or rotates credentials, starts or restarts services, or changes the
  caller's environment. This wrapper does not prove daemon-loaded code/calendar.
#>
[CmdletBinding()]
param(
    [switch] $Execute,
    [switch] $AuthorizeShortWindow,
    [string] $IpdRoot = '',
    [string] $InstallRoot = 'H:\IIPS',
    [string] $NodeExecutable = '',
    [string] $CaptureDir = '',
    [string] $OutputDir = '',
    [ValidateRange(1, 65535)][int] $DaemonPort = 8791
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($IpdRoot)) {
    # Resolve after parameter binding: $PSScriptRoot is not reliable in a PS 5.1
    # default parameter expression, particularly when the script is dot-sourced.
    $scriptPath = $MyInvocation.MyCommand.Path
    if ([string]::IsNullOrWhiteSpace($scriptPath)) { throw 'Short script location is unavailable.' }
    $IpdRoot = [IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $scriptPath) '..\..\..\..'))
}

function ConvertTo-ShortArgument([string] $Value) {
    # Win32 argument quoting for paths that contain spaces or end in backslashes.
    if ($Value -match '["\r\n]') { throw 'A path contains unsupported characters.' }
    $escaped = [regex]::Replace($Value, '(\\+)$', '$1$1')
    return '"' + $escaped + '"'
}

function Get-ShortExistingTransportToken([string] $SecretFile) {
    # The format and location are the existing Windows DPAPI transport credential.
    # Never called by preflight and never creates, replaces, rotates or prompts for it.
    $protectedText = $null
    $secureToken = $null
    $tokenPointer = [IntPtr]::Zero
    try {
        $protectedText = (Get-Content -LiteralPath $SecretFile -Raw -ErrorAction Stop).Trim()
        if ([string]::IsNullOrWhiteSpace($protectedText)) { throw 'empty protected credential' }
        $secureToken = ConvertTo-SecureString -String $protectedText -ErrorAction Stop
        $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
        $plainToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
        if ([string]::IsNullOrWhiteSpace($plainToken)) { throw 'empty transport credential' }
        return $plainToken
    } catch {
        # Do not echo exception text: credential-provider errors are not safe output.
        throw 'Existing DPAPI transport credential could not be read. No replacement was attempted.'
    } finally {
        if ($tokenPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
        if ($null -ne $secureToken) { $secureToken.Dispose() }
        $protectedText = $null
        $plainToken = $null
    }
}

function Invoke-ShortNodeChild([string] $NodePath, [string] $ToolPath, [string] $Root,
                            [string] $CapturePath, [string] $PackagePath, [int] $Port,
                            [string] $TransportToken) {
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $process = $null
    $stdoutTask = $null
    $stderrTask = $null
    try {
        $start.FileName = $NodePath
        $start.WorkingDirectory = $Root
        $start.UseShellExecute = $false
        $start.CreateNoWindow = $true
        $start.RedirectStandardOutput = $true
        $start.RedirectStandardError = $true
        $start.Arguments = (ConvertTo-ShortArgument $ToolPath) + ' --execute --authorize-short-window' +
            ' --daemon-port ' + $Port + ' --capture-dir ' + (ConvertTo-ShortArgument $CapturePath) +
            ' --out ' + (ConvertTo-ShortArgument $PackagePath)
        # Only routine OS variables and this loopback credential enter the child.
        # No preload flags or unrelated credentials are inherited.
        $start.EnvironmentVariables.Clear()
        foreach ($name in @('SystemRoot', 'WINDIR', 'SystemDrive', 'OS', 'PATH', 'PATHEXT', 'COMSPEC',
                            'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA', 'APPDATA')) {
            $value = [Environment]::GetEnvironmentVariable($name, 'Process')
            if ($null -ne $value) { $start.EnvironmentVariables[$name] = $value }
        }
        $start.EnvironmentVariables['IIPS_MARKET_DATA_TRANSPORT_TOKEN'] = $TransportToken
        $process = [System.Diagnostics.Process]::Start($start)
        if ($null -eq $process) { throw 'child start failed' }
        # Drain both streams concurrently, but do not echo or persist untrusted child output.
        $stdoutTask = $process.StandardOutput.ReadToEndAsync()
        $stderrTask = $process.StandardError.ReadToEndAsync()
        $process.WaitForExit()
        $stdoutTask.Wait()
        $stderrTask.Wait()
        return $process.ExitCode
    } finally {
        $start.EnvironmentVariables.Remove('IIPS_MARKET_DATA_TRANSPORT_TOKEN')
        if ($null -ne $process) { $process.Dispose() }
        $stdoutTask = $null
        $stderrTask = $null
        $TransportToken = $null
    }
}

function Invoke-ShortMain {
    $token = $null
    try {
        $root = [IO.Path]::GetFullPath($IpdRoot)
        $tool = Join-Path $root 'evidence\dhan-w17-e4\scripts\thyrocare\w17-short-window-capture.mjs'
        $secretFile = Join-Path (Join-Path $InstallRoot 'runtime') 'secrets\market-data-transport-token.dpapi'
        if (-not $Execute) {
            Write-Host 'Short preflight only: no credential read, child process or request.'
            Write-Host "Short script: $(if (Test-Path -LiteralPath $tool -PathType Leaf) { 'PRESENT' } else { 'MISSING' })"
            Write-Host "Existing protected credential: $(if (Test-Path -LiteralPath $secretFile -PathType Leaf) { 'PRESENT' } else { 'MISSING' })"
            Write-Host 'Capture-writer readiness and daemon-loaded code/calendar are not established.'
            return 0
        }
        if (-not $AuthorizeShortWindow) { throw 'Both -Execute and -AuthorizeShortWindow are required.' }
        if ($env:OS -ne 'Windows_NT') { throw 'Windows DPAPI is required.' }
        if ([string]::IsNullOrWhiteSpace($CaptureDir) -or [string]::IsNullOrWhiteSpace($OutputDir)) {
            throw 'Explicit existing CaptureDir and new OutputDir are required.'
        }
        $capture = [IO.Path]::GetFullPath($CaptureDir)
        $output = [IO.Path]::GetFullPath($OutputDir)
        # Validate quoting before any credential read or child start.
        $null = ConvertTo-ShortArgument $tool
        $null = ConvertTo-ShortArgument $capture
        $null = ConvertTo-ShortArgument $output
        if (-not (Test-Path -LiteralPath $root -PathType Container) -or
            -not (Test-Path -LiteralPath $tool -PathType Leaf)) { throw 'Short checkout or tool is unavailable.' }
        if (-not (Test-Path -LiteralPath $capture -PathType Container)) { throw 'Capture directory is unavailable.' }
        if (Test-Path -LiteralPath $output) { throw 'Output path already exists; refusing overwrite.' }
        if (-not (Test-Path -LiteralPath $secretFile -PathType Leaf)) { throw 'Existing protected credential is unavailable.' }
        if ([string]::IsNullOrWhiteSpace($NodeExecutable)) {
            $command = Get-Command 'node.exe' -CommandType Application -ErrorAction Stop
            $NodeExecutable = $command.Source
        }
        if (-not (Test-Path -LiteralPath $NodeExecutable -PathType Leaf)) { throw 'Node executable is unavailable.' }
        $token = Get-ShortExistingTransportToken $secretFile
        if ([string]::IsNullOrWhiteSpace($token) -or $token.Length -lt 8) { throw 'Transport credential is unavailable or too short.' }
        $exitCode = Invoke-ShortNodeChild $NodeExecutable $tool $root $capture $output $DaemonPort $token
        Write-Host "Short child exit code: $exitCode"
        Write-Host "Evidence package: $output"
        if ($exitCode -ne 0) { Write-Host 'Preserve any partial evidence; stop and do not retry.' }
        return [int] $exitCode
    } catch {
        # Deliberately do not print exception details or token-bearing child output.
        Write-Error 'Short wrapper stopped. Check prerequisites locally; preserve any partial evidence and investigate before retrying.' -ErrorAction Continue
        return 2
    } finally {
        $token = $null
    }
}

# Dot-sourcing is reserved for synthetic mocked tests; normal invocation runs once.
if ($MyInvocation.InvocationName -ne '.') { exit (Invoke-ShortMain) }
