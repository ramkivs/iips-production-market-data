#Requires -Version 5.1
<#
  Owner-local, read-only W-33 calendar-mode observation. A single authenticated
  GET asks the existing local daemon for freshness of a made-up, randomly named
  security scope. It cannot fetch a price, request a quote, contact Dhan, create
  an assessment, change settings or restart a service. The synthetic scope is
  designed to be absent from the cache; any other result causes a safe stop.

  The existing Windows DPAPI-protected local transport token is used in memory,
  never printed, and sent only to the verified loopback listener. The process
  checks are not cryptographic attestation. Mode alone does not establish which
  calendar contents are loaded, whether dates are accurate/covered, which
  calendar a future IRR assessment will read, or any quote's eligibility.
#>
[CmdletBinding()]
param(
  [string] $InstallRoot = 'H:\IIPS',
  [string] $IpdRepoRoot = 'H:\IIPS\iips-production-market-data',
  [string] $ManifestPath = 'H:\IIPS\logs\iips-pids-20261213-151956.json'
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$secureToken = $null
$tokenPointer = [IntPtr]::Zero
$token = $null
$response = $null
$reader = $null
$request = $null
$payload = $null
try {
  if ($env:OS -ne 'Windows_NT') { throw 'Windows required' }
  if (-not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) { throw 'Managed record unavailable' }
  $manifest = Get-Content -LiteralPath $ManifestPath -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
  $records = @($manifest.processes | Where-Object { $_.label -eq 'ipd-market-data-daemon' })
  if ($records.Count -ne 1 -or [int]$manifest.marketDataPort -ne 8791) { throw 'Managed record does not identify port' }
  $ownerId = [int]$records[0].pid
  if ($ownerId -le 0) { throw 'Invalid process ID' }
  $listeners = @(Get-NetTCPConnection -State Listen -LocalPort 8791 -ErrorAction Stop)
  if ($listeners.Count -ne 1 -or [int]$listeners[0].OwningProcess -ne $ownerId -or $listeners[0].LocalAddress -ne '127.0.0.1') {
    throw 'Listener ownership or address mismatch'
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

  # A unique made-up company scope avoids reading any actual holding or quote.
  $syntheticCompany = 'W33-SYNTHETIC-' + [guid]::NewGuid().ToString('N')
  $uri = 'http://127.0.0.1:8791/v1/freshness?domain=D01_QUOTES&companyId=' + $syntheticCompany + '&exchangeSegment=NSE_EQ&securityId=ISIN%3AINE000SYNTH1%3AEQ'
  $request = [System.Net.HttpWebRequest]::Create($uri)
  $request.Method = 'GET'
  $request.Proxy = $null
  $request.AllowAutoRedirect = $false
  $request.Timeout = 10000
  $request.ReadWriteTimeout = 10000
  $request.Headers['Authorization'] = 'Bearer ' + $token
  $response = $request.GetResponse()
  if ([int]$response.StatusCode -ne 200) { throw 'Unexpected response' }
  $reader = [System.IO.StreamReader]::new($response.GetResponseStream())
  $payload = $reader.ReadToEnd() | ConvertFrom-Json -ErrorAction Stop
  foreach ($field in @('domain', 'cacheState', 'calendarMode', 'calendarAssessment', 'eligibleForUse')) {
    if ($null -eq $payload -or $null -eq $payload.PSObject.Properties[$field]) { throw 'Incomplete response' }
  }
  if ($payload.domain -ne 'D01_QUOTES' -or $payload.cacheState -ne 'MISS' -or
      $payload.eligibleForUse -isnot [bool] -or $payload.eligibleForUse -ne $false) { throw 'Unexpected synthetic scope response' }
  if ($payload.calendarMode -eq 'SESSION_CALENDAR_CONFIGURED' -and $payload.calendarAssessment -eq 'NOT_EVALUATED') {
    $result = 'A market calendar is loaded in the local service.'
  } elseif ($payload.calendarMode -eq 'LEGACY_ELAPSED_UNQUALIFIED' -and $payload.calendarAssessment -eq 'NOT_CONFIGURED') {
    $result = 'No market calendar is loaded in the local service.'
  } else { throw 'Calendar mode not recognized' }

  Write-Output 'W-33 LOCAL CALENDAR MODE CHECK: completed'
  Write-Output $result
  Write-Output 'This does not identify or validate the calendar contents, establish the IRR assessment calendar, or establish price eligibility.'
  Write-Output 'One local read used a made-up security; no quote or vendor request was made by this tool.'
} catch {
  Write-Output 'W-33 CHECK STOPPED: local ownership, access, or response could not be verified.'
  Write-Output 'No result was recorded. Do not share credentials or full diagnostics; ask for help.'
  exit 1
} finally {
  if ($null -ne $reader) { $reader.Dispose() }
  if ($null -ne $response) { $response.Close() }
  if ($tokenPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
  if ($null -ne $secureToken) { $secureToken.Dispose() }
  $token = $null; $payload = $null; $request = $null
}
