#Requires -Version 5.1
<#
 Owner-local W-28 check. Uses the already-running managed service and the
 previously saved capture. No service restart, vendor request or price request.
 The local transport credential and capture locations are sent only over a
 private child-process stdin pipe, not printed or put in command arguments.
 Counts can still be sensitive; review them before sharing.
 Listener/PID checks are not cryptographic attestation. The saved input checks
 are narrower than replay through IRR's adapter and do not authenticate origin.
#>
[CmdletBinding()]
param(
  [string] $InstallRoot = 'H:\IIPS',
  [string] $IpdRepoRoot = 'H:\IIPS\iips-production-market-data',
  [string] $ManifestPath = 'H:\IIPS\logs\iips-pids-20261213-151956.json',
  [string] $CaptureRun = (Join-Path $env:LOCALAPPDATA 'IIPS\w11-dep1-capture\w11-dep1-capture-20261203T122724Z-e2a3247e'),
  [string] $CheckerPath = (Join-Path $PSScriptRoot 'Check-IipsW28SavedIdentities.mjs')
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$secureToken = $null
$tokenPointer = [IntPtr]::Zero
$token = $null
$process = $null
$privateInput = $null

try {
  if ($env:OS -ne 'Windows_NT') { throw 'Windows required' }
  if ($env:NODE_OPTIONS -or $env:NODE_USE_ENV_PROXY) { throw 'Unsafe node environment' }
  $capture = Join-Path $CaptureRun 'LOCAL-ONLY-DO-NOT-PUBLISH\exact-owner-bound-portfolio-capture.json'
  $summary = Join-Path $CaptureRun 'SANITIZED-SUMMARY\w11-dep1-capture-summary.json'
  foreach ($file in @($ManifestPath, $capture, $summary, $CheckerPath)) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Required file unavailable' }
  }
  $manifest = Get-Content -LiteralPath $ManifestPath -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
  $records = @($manifest.processes | Where-Object { $_.label -eq 'ipd-market-data-daemon' })
  if ($records.Count -ne 1 -or [int]$manifest.marketDataPort -ne 8791) { throw 'Managed record does not identify port' }
  $ownerId = [int]$records[0].pid
  if ($ownerId -le 0) { throw 'Invalid process ID' }
  $listeners = @(Get-NetTCPConnection -State Listen -LocalPort 8791 -ErrorAction Stop)
  if ($listeners.Count -ne 1 -or [int]$listeners[0].OwningProcess -ne $ownerId -or $listeners[0].LocalAddress -ne '127.0.0.1') {
    throw 'Listener ownership or address does not match'
  }
  $processInfo = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$ownerId" -ErrorAction Stop
  $daemonFile = [IO.Path]::GetFullPath((Join-Path $IpdRepoRoot 'dist\src\providers\dhan\dhan_local_daemon.js'))
  if ($null -eq $processInfo -or $processInfo.Name -ine 'node.exe' -or
      [string]::IsNullOrWhiteSpace([string]$processInfo.CommandLine) -or
      ([string]$processInfo.CommandLine).IndexOf($daemonFile, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
    throw 'Expected daemon could not be verified'
  }
  $secretFile = Join-Path $InstallRoot 'runtime\secrets\market-data-transport-token.dpapi'
  if (-not (Test-Path -LiteralPath $secretFile -PathType Leaf)) { throw 'Local access credential unavailable' }
  $protectedText = (Get-Content -LiteralPath $secretFile -Raw -ErrorAction Stop).Trim()
  if ([string]::IsNullOrWhiteSpace($protectedText)) { throw 'Local access credential unavailable' }
  $secureToken = ConvertTo-SecureString -String $protectedText -ErrorAction Stop
  $protectedText = $null
  $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
  $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
  if ([string]::IsNullOrWhiteSpace($token)) { throw 'Local access credential unavailable' }

  $node = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
  $start = [Diagnostics.ProcessStartInfo]::new()
  $start.FileName = $node
  $start.Arguments = '"' + [IO.Path]::GetFullPath($CheckerPath) + '"'
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $start.RedirectStandardInput = $true
  $start.RedirectStandardOutput = $true
  $start.RedirectStandardError = $true
  $process = [Diagnostics.Process]::new()
  $process.StartInfo = $start
  if (-not $process.Start()) { throw 'Local checker did not start' }
  $privateInput = @{ capturePath = [IO.Path]::GetFullPath($capture); summaryPath = [IO.Path]::GetFullPath($summary); transportToken = $token } | ConvertTo-Json -Compress
  $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($privateInput))
  $process.StandardInput.WriteLine($encoded)
  $process.StandardInput.Close()
  $privateInput = $null; $encoded = $null; $token = $null
  $output = $process.StandardOutput.ReadToEnd()
  $ignoredError = $process.StandardError.ReadToEnd()
  $process.WaitForExit()
  if ($process.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($output)) { throw 'Checker stopped' }
  Write-Output 'W-28 LOCAL SAVED-IDENTITY CHECK: completed'
  Write-Output $output
  Write-Output 'Saved capture only. No present-day portfolio, provider-ID or price coverage is established.'
  Write-Output 'Review these counts before sharing. Never share capture files or credentials.'
} catch {
  Write-Output 'W-28 CHECK STOPPED: a required local file, local service or response could not be verified.'
  Write-Output 'No result was recorded. Do not share credentials or private files; ask for help.'
  exit 1
} finally {
  if ($null -ne $process) { $process.Dispose() }
  if ($tokenPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
  if ($null -ne $secureToken) { $secureToken.Dispose() }
  $token = $null; $privateInput = $null
}
