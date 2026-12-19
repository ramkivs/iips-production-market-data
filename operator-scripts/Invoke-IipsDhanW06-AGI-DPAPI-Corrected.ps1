#Requires -Version 5.1
<#
.SYNOPSIS
  Guarded Dhan/W06 operator workflow for AGI Greenpac.
.DESCRIPTION
  Reuses the existing IPD credential CLI, managed Windows startup scripts,
  D-18 preparation helper and IRR W06 measurement script. Default is preflight.
  No live quote without -AuthorizeLiveQuote. No automatic retries.
#>
[CmdletBinding()]
param(
  [string]$InstallRoot='H:\IIPS',
  [string]$IrrRepoRoot='C:\tmp\iips-review-recovered',
  [string]$IPDRepoRoot='H:\IIPS\iips-production-market-data',
  [string]$IrrDataDir='',
  [string]$EquiCoreBaseUrl='http://127.0.0.1:8614',
  [Security.SecureString]$EquiCoreTransportToken,
  [string]$W06MeasurementPath='D:\W04\stl-w10-fix\tools\windows\snapshot-to-live\04-w06-quote-freshness-measure.ps1',
  [string]$LogRoot='H:\IIPS\logs',
  [string]$EvidenceRoot='G:\IIPS-Evidence\Dhan-W06',
  [string]$CalendarPath='C:\iips-data\market-data\calendar\ipd-equity-2026.v2026-11-27.4.json',
  [ValidateSet('INHERIT','DISABLED','ENABLED')][string]$QuoteRiskMode='INHERIT',
  [ValidateSet('INHERIT','BLOCKED')][string]$DhanEgressMode='INHERIT',
  [string]$RiskPolicyPath='',
  [string]$CapturePath='H:\IIPS\runtime\dhan-d18-depth-capture\agi-depth.json',
  [string]$AsOf=(Get-Date).ToString('yyyy-MM-dd'),
  [string]$NodeExecutable='C:\Program Files\nodejs\node.exe',
  [switch]$RotateAccessToken,
  [string]$ActualTokenExpiryUtc,
  [switch]$StartServices,
  [switch]$ArmCapture,
  [switch]$AuthorizeLiveQuote
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$runId='DHW06-'+[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')+'-'+[guid]::NewGuid().ToString('N').Substring(0,8)
$runDir=Join-Path $EvidenceRoot $runId
$WindowsSetupRoot=Join-Path $IPDRepoRoot 'windows-setup'
$results=New-Object System.Collections.Generic.List[object]
$stage='initialization'
$transportToken=$null
$priorTransportToken=$null
$equiCoreEnvApplied=$false
$priorEquiCoreBaseUrl=$null
$priorEquiCoreTransportToken=$null
$operatorInjectedTransportToken=$false
$calendarExplicit=$PSBoundParameters.ContainsKey('CalendarPath')
$quoteRiskEnvApplied=$false
$priorQuoteRiskPolicyPath=$null
$priorTradingCalendarPath=$null
$dhanEgressEnvApplied=$false
$priorDhanEgressPolicy=$null
$priorDhanVaultBackend=$null

# Block this managed daemon's Dhan adapter; this is not an OS-wide firewall.
function Set-DhanEgressLaunchEnvironment {
  if ($DhanEgressMode -ne 'BLOCKED') { return }
  $script:priorDhanEgressPolicy = [Environment]::GetEnvironmentVariable('IIPS_DHAN_EGRESS_POLICY','Process')
  $script:priorDhanVaultBackend = [Environment]::GetEnvironmentVariable('IIPS_DHAN_VAULT_BACKEND','Process')
  $script:dhanEgressEnvApplied = $true
  [Environment]::SetEnvironmentVariable('IIPS_DHAN_EGRESS_POLICY','BLOCKED','Process')
  # Independent fail-closed layer: no Dhan credential backend in this launch.
  [Environment]::SetEnvironmentVariable('IIPS_DHAN_VAULT_BACKEND','disabled','Process')
}
function Restore-DhanEgressLaunchEnvironment {
  if (-not $script:dhanEgressEnvApplied) { return }
  [Environment]::SetEnvironmentVariable('IIPS_DHAN_EGRESS_POLICY',$script:priorDhanEgressPolicy,'Process')
  [Environment]::SetEnvironmentVariable('IIPS_DHAN_VAULT_BACKEND',$script:priorDhanVaultBackend,'Process')
  $script:dhanEgressEnvApplied = $false
}

# Child servers inherit these process variables; never pass credentials as arguments.
function Set-EquiCoreLaunchEnvironment {
  $token = [Environment]::GetEnvironmentVariable('IIPS_EQUICORE_TRANSPORT_TOKEN','Process')
  $pointer = [IntPtr]::Zero
  try {
    if ($null -ne $EquiCoreTransportToken) {
      $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($EquiCoreTransportToken)
      $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
      if ([string]::IsNullOrWhiteSpace($token)) { throw 'EquiCore transport token must not be empty.' }
    }
    if ([string]::IsNullOrWhiteSpace($token)) {
      Record '02Q' 'READY' 'EquiCore token not supplied; historical transport remains unconfigured. Supply -EquiCoreTransportToken (Read-Host -AsSecureString) or the server environment variable.'
      return
    }
    $baseUrl = $EquiCoreBaseUrl
    if (-not $script:PSBoundParameters.ContainsKey('EquiCoreBaseUrl') -and
        -not [string]::IsNullOrWhiteSpace($env:IIPS_EQUICORE_BASE_URL)) {
      $baseUrl = $env:IIPS_EQUICORE_BASE_URL
    }
    $uri = $null
    if (-not [Uri]::TryCreate($baseUrl,[UriKind]::Absolute,[ref]$uri) -or
        $uri.Scheme -notin @('http','https') -or -not [string]::IsNullOrEmpty($uri.UserInfo) -or
        -not [string]::IsNullOrEmpty($uri.Query) -or -not [string]::IsNullOrEmpty($uri.Fragment)) {
      throw 'EquiCore base URL must be an absolute HTTP(S) URL without credentials, query or fragment.'
    }
    $script:priorEquiCoreBaseUrl = [Environment]::GetEnvironmentVariable('IIPS_EQUICORE_BASE_URL','Process')
    $script:priorEquiCoreTransportToken = [Environment]::GetEnvironmentVariable('IIPS_EQUICORE_TRANSPORT_TOKEN','Process')
    $script:equiCoreEnvApplied = $true
    $env:IIPS_EQUICORE_BASE_URL = $baseUrl
    $env:IIPS_EQUICORE_TRANSPORT_TOKEN = $token
    Record '02Q' 'READY' 'EquiCore historical transport environment configured for child servers; token redacted. Connectivity and authorization are not yet verified.'
  } finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    $token = $null
  }
}
function Restore-EquiCoreLaunchEnvironment {
  if (-not $script:equiCoreEnvApplied) { return }
  [Environment]::SetEnvironmentVariable('IIPS_EQUICORE_BASE_URL',$script:priorEquiCoreBaseUrl,'Process')
  [Environment]::SetEnvironmentVariable('IIPS_EQUICORE_TRANSPORT_TOKEN',$script:priorEquiCoreTransportToken,'Process')
  $script:priorEquiCoreTransportToken = $null
  $script:equiCoreEnvApplied = $false
}

# Preserve pre-existing capture state; arming would otherwise clear an old capture.
function Assert-CaptureStateSafeForStart {
  param([string]$TargetPath, [bool]$ArmRequested, [bool]$AfterStop=$false)
  $reason = $null
  if (Test-Path -LiteralPath "$TargetPath.arm") { $reason = 'A capture arm marker is already present.' }
  if ($ArmRequested -and (Test-Path -LiteralPath $TargetPath)) { $reason = 'Arming would remove an existing capture.' }
  if ($null -ne $reason) {
    if ($AfterStop) { throw "$reason Startup was not attempted and services may be stopped. The marker and capture were preserved." }
    throw "$reason No services were stopped; the marker and capture were preserved. Resolve the existing state deliberately before starting."
  }
}

# Temporarily configure only this wrapper's launch environment; restore on both exits.
function Set-QuoteRiskLaunchEnvironment {
  if ($QuoteRiskMode -eq 'INHERIT') { return }
  $script:priorQuoteRiskPolicyPath = [Environment]::GetEnvironmentVariable('IIPS_QUOTE_RISK_POLICY_PATH','Process')
  $script:priorTradingCalendarPath = [Environment]::GetEnvironmentVariable('IIPS_TRADING_CALENDAR_PATH','Process')
  $script:quoteRiskEnvApplied = $true
  if ($QuoteRiskMode -eq 'ENABLED') {
    [Environment]::SetEnvironmentVariable('IIPS_TRADING_CALENDAR_PATH',[IO.Path]::GetFullPath($CalendarPath),'Process')
    [Environment]::SetEnvironmentVariable('IIPS_QUOTE_RISK_POLICY_PATH',[IO.Path]::GetFullPath($RiskPolicyPath),'Process')
  } else {
    [Environment]::SetEnvironmentVariable('IIPS_QUOTE_RISK_POLICY_PATH',$null,'Process')
    if ($script:calendarExplicit) {
      [Environment]::SetEnvironmentVariable('IIPS_TRADING_CALENDAR_PATH',[IO.Path]::GetFullPath($CalendarPath),'Process')
    }
  }
}
function Restore-QuoteRiskLaunchEnvironment {
  if (-not $script:quoteRiskEnvApplied) { return }
  [Environment]::SetEnvironmentVariable('IIPS_QUOTE_RISK_POLICY_PATH',$script:priorQuoteRiskPolicyPath,'Process')
  [Environment]::SetEnvironmentVariable('IIPS_TRADING_CALENDAR_PATH',$script:priorTradingCalendarPath,'Process')
  $script:quoteRiskEnvApplied = $false
}

# Local GET only; never refreshes a quote or contacts the provider.
function Assert-QuoteRiskLaunchStatus {
  if ($QuoteRiskMode -eq 'INHERIT') { return }
  $query='domain=D01_QUOTES&companyId=EQ_AGI_IN&exchangeSegment=NSE_EQ&securityId=ISIN%3AINE415A01038%3AEQ'
  try {
    $status=Invoke-RestMethod -Uri "http://127.0.0.1:8791/v1/freshness?$query" -Method Get -Headers @{Authorization="Bearer $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN"} -TimeoutSec 10 -ErrorAction Stop
  } catch { throw 'Local freshness status could not be checked after startup; services may still be running.' }
  $mode=$status.PSObject.Properties['quotePolicyMode']
  $version=$status.PSObject.Properties['policyVersion']
  $cache=$status.PSObject.Properties['cacheState']
  if ($null -eq $mode -or $status.domain -ne 'D01_QUOTES') { throw 'Local freshness status lacks the expected quote-policy contract; services may still be running.' }
  if ($QuoteRiskMode -eq 'ENABLED') {
    if ($mode.Value -ne 'BOUNDED_RISK_CONFIGURED' -or $null -eq $version -or $version.Value -ne $script:verifiedQuotePolicyVersion) {
      throw 'Local daemon policy mode or version did not match preflight; services may still be running.'
    }
  } elseif ($mode.Value -ne 'DISABLED') { throw 'Local daemon did not report policy disabled; services may still be running.' }
  $state=if($null -eq $cache){'UNKNOWN'}else{[string]$cache.Value}
  Record '09P' 'PASS' "Local freshness reports mode $($mode.Value), cache $state. This does not prove policy bytes or observation coverage."
}

function Restore-OperatorTransportTokenEnvironment {
  if ($script:operatorInjectedTransportToken) {
    if ([string]::IsNullOrEmpty([string]$script:priorTransportToken)) {
      Remove-Item Env:\IIPS_MARKET_DATA_TRANSPORT_TOKEN -ErrorAction SilentlyContinue
    } else {
      $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN = $script:priorTransportToken
    }
    $script:operatorInjectedTransportToken = $false
    $script:priorTransportToken = $null
  }
}

function Stage([string]$id,[string]$text) { $script:stage=$id; Write-Host "`n[$id] $text" -ForegroundColor Cyan }
function Record([string]$id,[string]$status,[string]$detail) {
  $script:results.Add([pscustomobject]@{stage=$id;status=$status;detail=$detail;atUtc=[DateTimeOffset]::UtcNow.ToString('o')})|Out-Null
  Write-Host "  $status - $detail"
}
function Need([string]$path,[string]$label,[string]$kind='Leaf') {
  if (-not (Test-Path -LiteralPath $path -PathType $kind)) { throw "$label missing: $path" }
}
function Show-EnvironmentSnapshot([string]$Section) {
  Write-Host "  Environment snapshot - $Section" -ForegroundColor Yellow
  $rows = @(Get-ChildItem Env: | Where-Object {
    $_.Name -match '^(IIPS_|DHAN_)' -or $_.Name -in @('NODE_ENV','EXEC_TRANSPORT_PORT')
  } | Sort-Object Name)
  foreach ($row in $rows) {
    $value = [string]$row.Value
    if ($row.Name -match '(?i)(TOKEN|SECRET|PASSWORD|PRIVATE_KEY|API_KEY)') {
      $shown = '[REDACTED]'
      if (-not [string]::IsNullOrWhiteSpace($value)) { $shown = '[REDACTED - PRESENT]' }
    }
    else {
      $shown = $value
      if ([string]::IsNullOrEmpty($shown)) { $shown = '[EMPTY]' }
    }
    Write-Host ("    {0} = {1}" -f $row.Name, $shown)
  }
  if (-not ($rows | Where-Object { $_.Name -ceq 'IIPS_MARKET_DATA_TRANSPORT_URL' })) {
    Write-Host '    IIPS_MARKET_DATA_TRANSPORT_URL = [NOT SET in the supplied startup/common scripts or current process]' -ForegroundColor DarkYellow
  }
  if (-not ($rows | Where-Object { $_.Name -ceq 'IIPS_MARKET_DATA_BASE_URL' })) {
    Write-Host '    IIPS_MARKET_DATA_BASE_URL = [NOT SET in the operator process]' -ForegroundColor DarkYellow
  }
  if (-not ($rows | Where-Object { $_.Name -ceq 'IIPS_MARKET_DATA_TRANSPORT_TOKEN' })) {
    Write-Host '    IIPS_MARKET_DATA_TRANSPORT_TOKEN = [NOT PRESENT]' -ForegroundColor DarkYellow
  }
}
function Show-EnvironmentMap([string]$Title, [System.Collections.IDictionary]$Values) {
  Write-Host "  $Title" -ForegroundColor Yellow
  foreach ($name in ($Values.Keys | Sort-Object)) {
    $value = [string]$Values[$name]
    if ($name -match '(?i)(TOKEN|SECRET|PASSWORD|PRIVATE_KEY|API_KEY)') {
      $shown = '[REDACTED]'
      if (-not [string]::IsNullOrWhiteSpace($value)) { $shown = '[REDACTED - PRESENT]' }
    }
    else {
      $shown = $value
      if ([string]::IsNullOrEmpty($shown)) { $shown = '[EMPTY]' }
    }
    Write-Host ("    {0} = {1}" -f $name, $shown)
  }
}
function Show-StartupEnvironmentPlan {
  # Mirrors the environment hashtables in the supplied 03-Start-IipsServers.ps1
  # and the Set-Item/process-launch inheritance behaviour in Iips-Common.ps1.
  $runtimeRoot = Join-Path $InstallRoot 'runtime'
  $dataDir = Join-Path $runtimeRoot 'iips-data'
  if (-not [string]::IsNullOrEmpty($IrrDataDir)) { $dataDir = [IO.Path]::GetFullPath($IrrDataDir) }
  $ownerContextPath = Join-Path $runtimeRoot 'owner-context\owner-context.json'
  $reportsOwnerPath = Join-Path $runtimeRoot 'reports-owner\reports-owner-context.json'
  $np04Db = Join-Path (Join-Path $runtimeRoot 'np04') 'reports.sqlite'
  $stateDir = Join-Path $runtimeRoot 'ipd-state'
  $pipePath = '\\.\pipe\iips-user-portfolio-v1'
  $databasePath = 'C:\iips-data\iips\user-portfolio.sqlite'

  $effective = @{}
  Get-ChildItem Env: | Where-Object {
    $_.Name -match '^(IIPS_|DHAN_)' -or $_.Name -in @('NODE_ENV','EXEC_TRANSPORT_PORT')
  } | ForEach-Object { $effective[$_.Name] = [string]$_.Value }

  $ipcEnv = @{
    IIPS_G2_IPC_ENDPOINT = $pipePath
    IIPS_G3_DATABASE_PATH = $databasePath
    IIPS_G3_LOCAL_STATE_DIR = $stateDir
  }
  foreach ($name in $ipcEnv.Keys) { $effective[$name] = $ipcEnv[$name] }

  $transportEnv = @{
    EXEC_TRANSPORT_PORT = '8787'
    IIPS_DATA_DIR = $dataDir
    IIPS_OWNER_CONTEXT_PATH = $ownerContextPath
    NODE_ENV = 'development'
    IIPS_MARKET_DATA_TRANSPORT_URL = [string]$env:IIPS_MARKET_DATA_TRANSPORT_URL
    IIPS_MARKET_DATA_BASE_URL = [string]$env:IIPS_MARKET_DATA_BASE_URL
    IIPS_MARKET_DATA_TRANSPORT_TOKEN = [string]$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN
  }
  if (Test-Path -LiteralPath $reportsOwnerPath) { $transportEnv['IIPS_REPORTS_OWNER_PATH'] = $reportsOwnerPath }
  if (Test-Path -LiteralPath $np04Db) { $transportEnv['IIPS_NP04_DATABASE_PATH'] = $np04Db }
  $transportEnv['IIPS_G3_IPC_BINDING_PROVISIONED'] = 'true'
  $transportEnv['IIPS_G2_IPC_ENDPOINT'] = $pipePath
  foreach ($name in $transportEnv.Keys) { $effective[$name] = $transportEnv[$name] }

  $daemonEnv = @{
    NODE_ENV = 'development'
    IIPS_MARKET_DATA_DAEMON_HOST = '127.0.0.1'
    IIPS_MARKET_DATA_DAEMON_PORT = '8791'
    IIPS_MARKET_DATA_TRANSPORT_TOKEN = [string]$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN
  }
  foreach ($name in $daemonEnv.Keys) { $effective[$name] = $daemonEnv[$name] }

  $viteEnv = @{ EXEC_TRANSPORT_PORT = '8787'; IIPS_DATA_DIR = $dataDir }
  foreach ($name in $viteEnv.Keys) { $effective[$name] = $viteEnv[$name] }

  Show-EnvironmentMap 'Combined launch plan (IRR data root is not necessarily the daemon data root)' $effective
  if (-not $effective.ContainsKey('IIPS_MARKET_DATA_TRANSPORT_URL')) {
    Write-Host '    IIPS_MARKET_DATA_TRANSPORT_URL = [NOT SET - managed startup will require and forward it]' -ForegroundColor DarkYellow
  }
  Write-Host '    MARKET_DATA_HEALTH_PROBE_URL = http://127.0.0.1:8791/v1/health [constructed by startup; not an environment variable]' -ForegroundColor DarkYellow
  Write-Host '    Iips-Common.ps1 applies each hashtable key to Env:\ and Start-Process inherits the resulting process environment.' -ForegroundColor DarkGray
}
function RunPs([string]$path,[string[]]$ChildArgs) {
  Need $path 'Required PowerShell helper'
  $ps=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  & $ps -NoProfile -ExecutionPolicy Bypass -File $path @ChildArgs
  if ($LASTEXITCODE -ne 0) { throw "$([IO.Path]::GetFileName($path)) failed with exit $LASTEXITCODE" }
}

function Run-ManagedStartupWithIpcReadinessCorrection {
  # Keep the user's established startup script untouched. Create a same-directory,
  # per-run temporary copy so its $PSScriptRoot-relative Iips-Common.ps1 import remains valid.
  $source = Join-Path $WindowsSetupRoot '03-Start-IipsServers.ps1'
  Need $source 'Authoritative managed startup script'
  $raw = [IO.File]::ReadAllText($source)
  $needle = '$deadline = (Get-Date).AddSeconds(60)'
  $occurrences = [regex]::Matches($raw, [regex]::Escape($needle)).Count
  if ($occurrences -ne 1) {
    throw "Expected exactly one IPC 60-second readiness deadline in the managed startup script; found $occurrences. No startup script was changed."
  }

  # The observed run emitted the provider's bind message about 64 seconds after
  # the startup logs began. Extend only this IPC log-readiness deadline to 120s.
  $raw = $raw.Replace($needle, '$deadline = (Get-Date).AddSeconds(120)')
  $tempStartup = Join-Path $WindowsSetupRoot ('.03-Start-IipsServers-Operator-' + $runId + '.ps1')
  try {
    [IO.File]::WriteAllText($tempStartup, $raw, (New-Object System.Text.UTF8Encoding($true)))
    $startupArgs = @('-InstallRoot',$InstallRoot,'-IrrRepoRoot',$IrrRepoRoot,'-IpdRepoRoot',$IPDRepoRoot,'-RuntimeRoot',(Join-Path $InstallRoot 'runtime'),'-LogRoot',$LogRoot,'-StartIpdIpc','-StartMarketDataDaemon','-NoPause')
    if (-not [string]::IsNullOrEmpty($IrrDataDir)) { $startupArgs += @('-IrrDataDir',$IrrDataDir) }
    RunPs $tempStartup $startupArgs
  }
  finally {
    if (Test-Path -LiteralPath $tempStartup) {
      Remove-Item -LiteralPath $tempStartup -Force -ErrorAction SilentlyContinue
    }
  }
}
function Verify-Credentials {
  $cli=Join-Path $IPDRepoRoot 'dist\src\providers\dhan\dhan_credential_store_cli.js'
  Need $NodeExecutable 'Node executable'; Need $cli 'Compiled credential CLI'
  $lines=& $NodeExecutable $cli verify --json 2>&1
  $verifyExitCode=$LASTEXITCODE
  $raw=($lines|ForEach-Object{[string]$_}) -join "`n"

  # The CLI can return a non-zero exit code for an expired token while still
  # providing useful JSON/status output. Inspect that output BEFORE treating
  # every non-zero exit as an undifferentiated credential failure.
  $r=$null
  try{$r=$raw|ConvertFrom-Json -ErrorAction Stop}catch{
    if($raw -match '(?i)CREDENTIALS_EXPIRED|providerState\s*=\s*EXPIRED|access[\s_-]*token.{0,80}expired'){
      throw 'TOKEN_EXPIRED: the credential CLI reports that the Dhan access token is expired.'
    }
    throw "Credential verification failed (exit $verifyExitCode); credential CLI status metadata was not parseable. No services were stopped."
  }

  $entries=@($r.entries)
  $accessRows=@($entries|Where-Object{$_.role -ceq 'accessToken' -and $_.version -ceq 'v1'})
  $m=[regex]::Matches($raw,'"expiresAtUtc"\s*:\s*"(?<expiry>[^"]+)"')
  $expiryText=$null
  $expiryDto=[DateTimeOffset]::MinValue
  $hasValidExpiry=($m.Count -eq 1)
  if($hasValidExpiry){
    $expiryText=$m[0].Groups['expiry'].Value
    $hasValidExpiry=[DateTimeOffset]::TryParse($expiryText,[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::None,[ref]$expiryDto)
  }

  $reportedExpired=($raw -match '(?i)CREDENTIALS_EXPIRED|providerState\s*=\s*EXPIRED') -or
    (@($accessRows|Where-Object{$_.status -match '(?i)EXPIRED'}).Count -gt 0)
  if($reportedExpired -or ($hasValidExpiry -and $expiryDto -le [DateTimeOffset]::UtcNow)){
    $expiryDetail='expiry not supplied'
    if($hasValidExpiry){$expiryDetail=$expiryDto.ToUniversalTime().ToString('o')}
    throw "TOKEN_EXPIRED: Dhan access token expired ($expiryDetail)."
  }

  if($verifyExitCode -ne 0){throw "Credential verification failed (exit $verifyExitCode); no services were stopped."}
  $c=@($entries|Where-Object{$_.role -ceq 'clientId' -and $_.status -ceq 'PRESENT_OK' -and $_.version -ceq 'v1'})
  $t=@($entries|Where-Object{$_.role -ceq 'accessToken' -and $_.status -ceq 'PRESENT_OK' -and $_.version -ceq 'v1'})
  if($r.platformAdmissible -ne $true -or $r.locationAdmissible -ne $true -or $entries.Count -ne 2 -or $c.Count -ne 1 -or $t.Count -ne 1 -or -not $hasValidExpiry){
    throw 'Both v1 credentials must be PRESENT_OK and exactly one valid token expiry must be reported.'
  }
  return $expiryText
}
function Get-ExistingMarketDataTransportToken {
  # Decrypt only the already-provisioned Windows DPAPI token. Never create,
  # rotate, overwrite, print, or persist a replacement.
  if ($env:OS -ne 'Windows_NT') {
    throw 'Reading the local market-data transport credential requires Windows DPAPI.'
  }

  $runtimeRoot = Join-Path $InstallRoot 'runtime'
  $secretFile = Join-Path $runtimeRoot 'secrets\market-data-transport-token.dpapi'
  Need $secretFile 'Existing DPAPI-protected market-data transport credential'

  $protectedText = $null
  $secureToken = $null
  $tokenPointer = [IntPtr]::Zero
  try {
    $protectedText = (Get-Content -LiteralPath $secretFile -Raw -ErrorAction Stop).Trim()
    if ([string]::IsNullOrWhiteSpace($protectedText)) {
      throw 'The existing DPAPI-protected market-data transport credential is empty.'
    }

    # Match the existing managed Windows DPAPI credential format.
    $secureToken = ConvertTo-SecureString -String $protectedText -ErrorAction Stop
    $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
    $plainToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
    if ([string]::IsNullOrWhiteSpace($plainToken)) {
      throw 'The existing DPAPI-protected transport credential decrypted to an empty value.'
    }
    return $plainToken
  }
  catch {
    throw "Unable to read the existing DPAPI-protected market-data transport credential at '$secretFile'. No replacement or regeneration was attempted. Details: $($_.Exception.Message)"
  }
  finally {
    if ($tokenPointer -ne [IntPtr]::Zero) {
      [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer)
    }
    if ($null -ne $secureToken) { $secureToken.Dispose() }
    $protectedText = $null
  }
}

function Assert-StartupForwardsCapture {
  # The supplied startup design intentionally inherits D-18 variables from the caller's
  # environment. It does NOT enumerate those names in the startup source or copy them
  # into $daemonEnv. Verify that exact inheritance chain instead of searching for the
  # four variable names (which would falsely fail on the supplied, correct scripts).
  $a=Join-Path $WindowsSetupRoot '03-Start-IipsServers.ps1'
  $b=Join-Path $WindowsSetupRoot 'Iips-Common.ps1'
  Need $a 'Managed startup script';Need $b 'Matching startup helper'
  $startSrc=Get-Content -LiteralPath $a -Raw
  $commonSrc=Get-Content -LiteralPath $b -Raw
  if (-not [string]::IsNullOrEmpty($IrrDataDir)) {
    if ($startSrc -notmatch '\[string\]\s+\$IrrDataDir\s*=' -or
        $startSrc -notmatch '(?s)\$transportEnv\s*=\s*@\{.*?''IIPS_DATA_DIR''\s*=\s*\$dataDir' -or
        $startSrc -notmatch '(?s)\$viteEnv\s*=\s*@\{.*?''IIPS_DATA_DIR''\s*=\s*\$dataDir') {
      throw 'Selected managed startup does not expose the IRR data root option; no services were stopped.'
    }
  }

  $daemonBlock=[regex]::Match($startSrc,'(?s)\$daemonEnv\s*=\s*@\{(?<body>.*?)\}')
  if(-not $daemonBlock.Success){throw 'Could not identify the managed daemon environment block in 03-Start-IipsServers.ps1.'}
  if ($DhanEgressMode -eq 'BLOCKED' -and (
    $daemonBlock.Groups['body'].Value -match 'IIPS_DHAN_EGRESS_POLICY|IIPS_DHAN_VAULT_BACKEND' -or
    $startSrc -match '(?i)\$env:IIPS_DHAN_(EGRESS_POLICY|VAULT_BACKEND)\s*=')) {
    throw 'Managed startup overrides a blocked Dhan egress setting; no services were stopped.'
  }
  if($daemonBlock.Groups['body'].Value -match 'IIPS_DHAN_DEPTH_CAPTURE_|IIPS_DHAN_.*CAPTURE'){
    throw 'Managed startup explicitly overrides D-18 capture variables in $daemonEnv; review before restarting.'
  }
  if($startSrc -notmatch '(?s)Start-IipsService\s+-Label\s+''ipd-market-data-daemon''.*?-Environment\s+\$daemonEnv'){
    throw 'Managed startup does not pass its daemon environment through Start-IipsService.'
  }
  $hasEnvironmentLoop = $commonSrc.Contains('foreach ($k in $Environment.Keys)')
  $hasEnvironmentSet = $commonSrc.Contains('Set-Item -Path "Env:\$k" -Value $Environment[$k]')
  if(-not $hasEnvironmentLoop -or -not $hasEnvironmentSet){
    throw 'Iips-Common.ps1 does not apply the explicit daemon environment entries as expected.'
  }
  # Do not bind this check to one parameter spelling such as
  # `Start-Process -FilePath $Executable`. The managed helper may use a
  # differently named executable variable or another .NET process-launch API.
  # Validate the launcher inside Start-IipsService itself, after confirming
  # that the helper applies the supplied Environment hashtable to Env:.
  $serviceFunction = [regex]::Match(
    $commonSrc,
    '(?ms)^\s*function\s+Start-IipsService\b[^\r\n]*\r?\n(?<body>.*?)(?=^\s*function\s+|\z)'
  )
  if(-not $serviceFunction.Success){
    throw 'Could not identify Start-IipsService in Iips-Common.ps1; managed process launch cannot be verified.'
  }
  $serviceBody = $serviceFunction.Groups['body'].Value
  $hasProcessLauncher = $serviceBody -match '(?is)\bStart-Process\b|\[System\.Diagnostics\.Process\]::Start\s*\(|\bProcessStartInfo\b|\bStart-IipsNativeDetachedProcess\b'
  if(-not $hasProcessLauncher){
    throw 'Start-IipsService contains no recognized process-launch mechanism; environment inheritance cannot be verified.'
  }
  if($serviceBody -match '(?i)-UseNewEnvironment|UseNewEnvironment\s*=\s*\$true'){
    throw 'Start-IipsService requests a clean child environment; D-18 inheritance cannot be assumed.'
  }
  if($serviceBody -match '\bStart-IipsNativeDetachedProcess\b'){
    $nativeLauncher = [regex]::Match(
      $commonSrc,
      '(?ms)^\s*function\s+Start-IipsNativeDetachedProcess\b[^\r\n]*\r?\n(?<body>.*?)(?=^\s*function\s+|\z)'
    )
    $inheritsEnvironment = $commonSrc -match '(?s)CreateProcess\(app,\s*mutableCommand,\s*IntPtr\.Zero,\s*IntPtr\.Zero,\s*true,\s*CREATE_NO_WINDOW,\s*IntPtr\.Zero,\s*cwd'
    if(-not $nativeLauncher.Success -or -not $inheritsEnvironment){
      throw 'Native detached launcher could not be verified to inherit the caller environment.'
    }
  }
}
function Save-Evidence {
  # Materialize the generic List explicitly. PowerShell 5.1 can throw
  # "Argument types do not match" when a generic List is embedded via @()
  # during object construction / JSON serialization.
  if (-not (Test-Path -LiteralPath $runDir -PathType Container)) {
    New-Item -ItemType Directory -Path $runDir -Force | Out-Null
  }

  [object[]]$resultRows = $results.ToArray()
  $obj = [ordered]@{
    runId = $runId
    createdAtUtc = [DateTimeOffset]::UtcNow.ToString('o')
    asOf = $AsOf
    quoteIdentity = [ordered]@{
      companyId = 'EQ_AGI_IN'
      securityId = 'ISIN:INE415A01038:EQ'
      exchangeSegment = 'NSE_EQ'
    }
    depthCaptureIdentity = [ordered]@{
      segment = 'NSE_EQ'
      securityId = '1412'
      path = $CapturePath
    }
    results = $resultRows
    workstreamStatus = 'IN_PROGRESS_NOT_ACCEPTED'
    secretsRecorded = $false
  }

  $summaryPath = Join-Path $runDir 'operator-run-summary.json'
  $hashPath = Join-Path $runDir 'operator-run-summary.sha256'
  $json = ConvertTo-Json -InputObject $obj -Depth 8
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($summaryPath, $json, $utf8NoBom)

  $digest = (Get-FileHash -LiteralPath $summaryPath -Algorithm SHA256).Hash
  [System.IO.File]::WriteAllText($hashPath, ($digest + [Environment]::NewLine), $utf8NoBom)
}
function Get-DaemonStartupDiagnosticLine {
  # Use the exact stderr log recorded for the daemon in the newest managed PID manifest.
  # The supplied startup script reads the daemon's bind diagnostic from stderr, not stdout.
  $manifests = @(Get-ChildItem -LiteralPath $LogRoot -Filter 'iips-pids-*.json' -File -ErrorAction Stop |
    Sort-Object LastWriteTime -Descending)
  if($manifests.Count -eq 0) { throw 'No managed PID manifest found; daemon startup readiness is unverified.' }
  $manifest = Get-Content -LiteralPath $manifests[0].FullName -Raw | ConvertFrom-Json
  $row = @($manifest.processes | Where-Object { $_.label -eq 'ipd-market-data-daemon' }) | Select-Object -First 1
  if($null -eq $row) { throw 'Newest managed PID manifest has no market-data daemon row.' }
  $found = [string]$row.errLog
  if([string]::IsNullOrWhiteSpace($found) -or -not (Test-Path -LiteralPath $found -PathType Leaf)) {
    throw 'The daemon stderr log recorded in the newest PID manifest is missing; readiness is unverified.'
  }
  $line = Get-Content -LiteralPath $found -Tail 100 |
    Where-Object { $_ -match '\[ipd-market-data-daemon\] listening on' } |
    Select-Object -Last 1
  if($null -eq $line) { throw 'The daemon bind/readiness diagnostic is absent from its managed stderr log.' }
  return [string]$line
}
function Assert-DaemonCredentialReadiness {
  $line = Get-DaemonStartupDiagnosticLine
  if($line -match 'CREDENTIALS_EXPIRED|providerState=EXPIRED') {
    throw 'Daemon still reports expired credentials. Do not arm or quote.'
  }
  if($line -notmatch 'credentialReadiness=CONFIGURED' -or $line -notmatch 'providerState=CREDENTIALS_RESOLVED') {
    throw 'Daemon credential readiness is not CONFIGURED/CREDENTIALS_RESOLVED. Do not arm or quote.'
  }
}
function Assert-DhanEgressBlockedStatus {
  $line = Get-DaemonStartupDiagnosticLine
  if ($line -notmatch '(?:^|[,( ]+)dhanEgressPolicy=BLOCKED(?:[,)]|$)' -or
      $line -notmatch '(?:^|[,( ]+)vaultBackendSelector=disabled(?:[,)]|$)' -or
      $line -notmatch '(?:^|[,( ]+)vendorEgress=DISABLED_PRE_ACCESS(?:[,)]|$)') {
    throw 'Managed daemon did not report the requested Dhan egress block; services may still be running.'
  }
  try {
    $d = Invoke-RestMethod -Uri 'http://127.0.0.1:8791/v1/diagnostics' -Method Get -Headers @{Authorization="Bearer $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN"} -TimeoutSec 10 -ErrorAction Stop
  } catch { throw 'Local daemon egress diagnostics could not be checked; services may still be running.' }
  $mode=$d.PSObject.Properties['vendorEgressMode']
  $resolution=$d.PSObject.Properties['liveCredentialResolutionSupported']
  if ($null -eq $mode -or $mode.Value -ne 'DISABLED_PRE_ACCESS' -or $null -eq $resolution -or $resolution.Value -ne $false) {
    throw 'Local diagnostics did not confirm blocked Dhan egress and disabled vault; services may still be running.'
  }
  Record '09E' 'PASS' 'Managed daemon reports BLOCKED Dhan egress and disabled vault. This is not an OS firewall or a restriction on other processes.'
}
try {
  Write-Host "IIPS Dhan/W06 workflow - $runId" -ForegroundColor White
  Stage '01' 'Verify both credentials and actual token expiry'
  Need $IPDRepoRoot 'IPD repository' 'Container'
  if ($DhanEgressMode -eq 'BLOCKED' -and ($RotateAccessToken -or $ArmCapture -or $AuthorizeLiveQuote -or -not [string]::IsNullOrWhiteSpace($ActualTokenExpiryUtc))) {
    throw 'BLOCKED Dhan egress cannot be combined with token rotation, arming or a live quote; no services were stopped.'
  }
  $expiry=$null
  if ($DhanEgressMode -eq 'BLOCKED') {
    Record '01' 'READY' 'Dhan credentials are not read or verified in blocked mode; no renewal is requested.'
  } else {
  try{$expiry=Verify-Credentials}catch{
    $verifyMessage=$_.Exception.Message
    if($verifyMessage -notlike 'TOKEN_EXPIRED:*'){throw}

    # Expiry is the only condition that enters token renewal. Other credential,
    # DPAPI, platform or location failures remain hard stops.
    $rotationApproved=[bool]$RotateAccessToken
    if(-not $rotationApproved){
      $answer=Read-Host 'Dhan access token is expired. Start the existing interactive token-renewal flow now? Type Y to continue'
      $rotationApproved=($answer -match '^(?i:y|yes)$')
    }
    if(-not $rotationApproved){throw 'Expired token was not renewed; no services were stopped.'}

    $rotationExpiry=$ActualTokenExpiryUtc
    if([string]::IsNullOrWhiteSpace($rotationExpiry)){
      $rotationExpiry=Read-Host 'Enter the exact future expiresAtUtc value returned by Dhan (include Z or UTC offset)'
    }
    $dto=[DateTimeOffset]::MinValue
    if([string]::IsNullOrWhiteSpace($rotationExpiry) -or -not [DateTimeOffset]::TryParse($rotationExpiry,[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::None,[ref]$dto) -or $dto -le [DateTimeOffset]::UtcNow){
      throw 'Rotation requires the actual future expiry returned by Dhan; no 24-hour assumption is made.'
    }

    Write-Host 'Starting the existing interactive credential renewal command. Enter the new Dhan access token only in its secure prompt; do not paste it into this PowerShell command.' -ForegroundColor Yellow
    $npm=(Get-Command npm.cmd -ErrorAction Stop).Source
    & $npm run dhan:credential -- rotate access-token --expires-at $rotationExpiry
    if($LASTEXITCODE -ne 0){throw 'Interactive credential rotation failed. No services were stopped.'}
    $expiry=Verify-Credentials
    Record '01R' 'PASS' "Expired access token renewed and independently verified; new expiry $expiry"
  }
  Record '01' 'PASS' "Both v1 entries PRESENT_OK; token expiry $expiry"
  }

  Stage '02' 'Set approved non-secret environment parameters'
  $env:IIPS_DHAN_VAULT_BACKEND='windows-dpapi';$env:IIPS_DHAN_VAULT_PROVIDER='WINDOWS_DPAPI'
  $env:IIPS_MARKET_DATA_TRANSPORT_URL='http://127.0.0.1:8791'
  $env:IIPS_MARKET_DATA_BASE_URL='http://127.0.0.1:8791'
  $env:IIPS_DHAN_CLIENT_ID_SECRET_PATH='vault://dhan/client-id';$env:IIPS_DHAN_ACCESS_TOKEN_SECRET_PATH='vault://dhan/access-token'
  $env:IIPS_DHAN_SECRET_VERSION='v1';$env:IIPS_DHAN_SECRET_STATUS='ACTIVE';$env:IIPS_DHAN_ACCESS_TOKEN_EXPIRES_AT=$expiry
  $env:IIPS_DHAN_DEPTH_CAPTURE_PATH=$CapturePath;$env:IIPS_DHAN_DEPTH_CAPTURE_LABEL='D-18 AGI Greenpac NSE_EQ 1412, one live quote'
  $env:IIPS_DHAN_DEPTH_CAPTURE_SEGMENT='NSE_EQ';$env:IIPS_DHAN_DEPTH_CAPTURE_SECURITY_ID='1412'
  Set-DhanEgressLaunchEnvironment
  Set-EquiCoreLaunchEnvironment
  if (-not [string]::IsNullOrEmpty($IrrDataDir)) {
    # The same validation runs again in the managed launcher, before it starts anything.
    $rootPart = [IO.Path]::GetPathRoot($IrrDataDir)
    if ([string]::IsNullOrWhiteSpace($IrrDataDir) -or [string]::IsNullOrEmpty($rootPart) -or
        $rootPart.Length -lt 3 -or -not [IO.Path]::IsPathRooted($IrrDataDir) -or
        -not (Test-Path -LiteralPath $IrrDataDir -PathType Container)) {
      throw 'IrrDataDir must be an existing absolute drive or UNC directory; no services were stopped.'
    }
    $IrrDataDir = [IO.Path]::GetFullPath($IrrDataDir)
    Record '02D' 'READY' "IRR data root selected: $IrrDataDir. This also changes IRR journal and investment paths; no data was moved."
  }

  # The managed startup script requires the token in its launching process.
  # Load the existing DPAPI-protected value only when this invocation will start
  # services or make the explicitly authorized measurement call. Read-only
  # preflight must not fail merely because the operator shell lacks the variable.
  $transportTokenFile = Join-Path (Join-Path $InstallRoot 'runtime') 'secrets\market-data-transport-token.dpapi'
  $transportTokenPresent = Test-Path -LiteralPath $transportTokenFile -PathType Leaf
  if($StartServices -or $AuthorizeLiveQuote){
    if(-not $transportTokenPresent){
      throw 'Existing DPAPI-protected loopback transport credential is missing; refusing service start or live measurement. No token was created or replaced.'
    }
    $transportToken = Get-ExistingMarketDataTransportToken
    $priorTransportToken = [string]$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN
    $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN = $transportToken
    $operatorInjectedTransportToken = $true
  }

  Show-EnvironmentSnapshot 'operator process after Dhan/D-18 configuration'
  Show-StartupEnvironmentPlan
  if($transportTokenPresent){
    Record '02' 'PASS' 'Non-secret parameters configured; existing DPAPI transport credential file verified. Decrypted token remains redacted and is used only for this explicitly requested workflow.'
  }else{
    Record '02' 'READY' 'Non-secret parameters configured. Existing DPAPI transport credential is absent; read-only preflight may continue, but service start/live measurement are blocked.'
  }

  Stage '03' 'Verify repository and compiled entrypoints'
  Need $W06MeasurementPath 'Authoritative W06 measurement script'
  Need (Join-Path $IPDRepoRoot 'dist\src\providers\dhan\dhan_local_daemon.js') 'Compiled daemon'
  Need (Join-Path $IPDRepoRoot 'dist\src\providers\dhan\dhan_depth_capture.js') 'Compiled D-18 capture module'
  Record '03' 'PASS' 'Required repositories and compiled entrypoints present'
  if ($DhanEgressMode -eq 'BLOCKED') {
    $egressProbe = Join-Path $IPDRepoRoot 'scripts\check-blocked-dhan-egress.mjs'
    Need $egressProbe 'Blocked Dhan egress synthetic preflight'
    $probeResult = & $NodeExecutable $egressProbe $IPDRepoRoot
    if ($LASTEXITCODE -ne 0 -or ($probeResult -join "`n").Trim() -ne 'BLOCKED_EGRESS_SYNTHETIC_PREFLIGHT_OK') {
      throw 'Selected build did not pass blocked Dhan egress synthetic preflight; no services were stopped.'
    }
    Record '03E' 'PASS' 'Selected build passed an isolated synthetic loopback Dhan egress block test; not an OS firewall.'
  }

  Stage '04' 'Verify calendar file and digest'
  Need $CalendarPath 'Trading calendar'
  $calendarHash=(Get-FileHash $CalendarPath -Algorithm SHA256).Hash
  Record '04' 'PASS' "Calendar present; SHA-256 $calendarHash"

  # Explicit opt-in is validated using this selected build before any service is stopped.
  if ($QuoteRiskMode -eq 'ENABLED') {
    if (-not $calendarExplicit -or [string]::IsNullOrWhiteSpace($RiskPolicyPath)) {
      throw 'ENABLED requires an explicit -CalendarPath and -RiskPolicyPath; no services were stopped.'
    }
    Need $RiskPolicyPath 'Quote-risk policy'
    $policyCheck=Join-Path $IPDRepoRoot 'scripts\check-local-quote-risk-policy.mjs'
    Need $policyCheck 'Quote-risk policy preflight'
    $preflightOutput = & $NodeExecutable $policyCheck $IPDRepoRoot $CalendarPath $RiskPolicyPath
    if ($LASTEXITCODE -ne 0) { throw 'Quote-risk policy preflight failed; no services were stopped.' }
    try { $preflight = ($preflightOutput -join "`n") | ConvertFrom-Json -ErrorAction Stop }
    catch { throw 'Quote-risk preflight output was invalid; no services were stopped.' }
    if ($preflight.calendarSha256 -ine $calendarHash) { throw 'Calendar changed during preflight; no services were stopped.' }
    $script:verifiedQuotePolicyVersion=[string]$preflight.policyVersion
    Record '04P' 'PASS' "Policy and calendar structurally validated; policy SHA-256 $($preflight.policySha256); IST date $($preflight.todayIST); NSE calendar/policy $($preflight.coverage.NSE.calendar)/$($preflight.coverage.NSE.policy); BSE $($preflight.coverage.BSE.calendar)/$($preflight.coverage.BSE.policy). Source accuracy and retained-quote coverage not established."
  } elseif (-not [string]::IsNullOrWhiteSpace($RiskPolicyPath)) {
    throw '-RiskPolicyPath requires -QuoteRiskMode ENABLED; no services were stopped.'
  } elseif ($QuoteRiskMode -eq 'INHERIT') {
    Record '04P' 'READY' 'Quote-risk and calendar environment inherited as before; -CalendarPath alone does not configure the daemon.'
  } else {
    if ($calendarExplicit) {
      $calendarCheck=Join-Path $IPDRepoRoot 'scripts\check-local-quote-risk-policy.mjs'
      Need $calendarCheck 'Trading calendar preflight'
      $calendarOutput=& $NodeExecutable $calendarCheck $IPDRepoRoot $CalendarPath
      if ($LASTEXITCODE -ne 0) { throw 'Calendar preflight failed; no services were stopped.' }
      try { $calendarPreflight=($calendarOutput -join "`n") | ConvertFrom-Json -ErrorAction Stop }
      catch { throw 'Calendar preflight output was invalid; no services were stopped.' }
      if ($calendarPreflight.calendarSha256 -ine $calendarHash) { throw 'Calendar changed during preflight; no services were stopped.' }
      Record '04P' 'READY' "Policy disabled; selected calendar structurally valid. IST date $($calendarPreflight.todayIST); NSE $($calendarPreflight.coverage.NSE.calendar); BSE $($calendarPreflight.coverage.BSE.calendar). Source accuracy and retained-quote coverage not established."
    } else {
      Record '04P' 'READY' 'Policy will be disabled for this launch; the calendar is inherited from the caller.'
    }
  }

  Stage '05' 'Configure AGI depth-capture target'
  $captureDir=Split-Path -Parent $CapturePath
  if([IO.Path]::GetFullPath($CapturePath).StartsWith([IO.Path]::GetFullPath($IPDRepoRoot),[StringComparison]::OrdinalIgnoreCase)){throw 'Capture destination must remain outside the IPD checkout.'}
  if(Test-Path -LiteralPath $captureDir -PathType Container){
    Record '05' 'PASS' 'Configurable D-18 selector set to NSE_EQ / 1412; capture directory already exists outside repository'
  }else{
    Record '05' 'READY' 'D-18 selector set to NSE_EQ / 1412; capture directory will be created by the existing preparation helper during an explicitly requested service workflow'
  }

  if (Test-Path -LiteralPath "$CapturePath.arm") {
    Record '05A' 'READY' 'An existing capture arm marker is present and was not changed. A restart will be blocked until it is deliberately resolved.'
  } else {
    Record '05A' 'PASS' 'No capture arm marker is present at the selected path.'
  }

  Stage '06' 'Verify managed startup and inherited D-18 environment path'
  Assert-StartupForwardsCapture
  Record '06' 'PASS' 'Verified caller environment inheritance through managed startup and Start-IipsService; D-18 selectors are not overwritten'

  Stage '07-08' 'Stop/start services only through managed scripts'
  if($StartServices){
    if (-not (Test-Path -LiteralPath (Join-Path $IPDRepoRoot '.git'))) { throw 'IPDRepoRoot must be a Git checkout; no services were stopped.' }
    Assert-CaptureStateSafeForStart -TargetPath $CapturePath -ArmRequested ([bool]$ArmCapture)
    Set-QuoteRiskLaunchEnvironment
    RunPs (Join-Path $WindowsSetupRoot '06-Stop-IipsServers.ps1') @('-IrrRepoRoot',$IrrRepoRoot,'-IpdRepoRoot',$IPDRepoRoot,'-LogRoot',$LogRoot,'-NoPause')
    # A marker may have appeared during stop; fail closed rather than start an unexpectedly armed capture.
    Assert-CaptureStateSafeForStart -TargetPath $CapturePath -ArmRequested ([bool]$ArmCapture) -AfterStop $true
    # W-06 identity resolution requires the IPD user-portfolio IPC provider; D-18 also requires the market-data daemon.
    Run-ManagedStartupWithIpcReadinessCorrection
    Record '07-08' 'PASS' 'Managed stop/start scripts completed'
  }else{Record '07-08' 'BLOCKED' 'Not requested; no service was changed'}

  Stage '09-10' 'Verify daemon ownership and D-18 handoff'
  $prep=Join-Path $WindowsSetupRoot '07-Prepare-DepthCapture.ps1';Need $prep 'Existing D-18 helper'
  if($StartServices){
    RunPs $prep @('-Verify','-CapturePath',$CapturePath,'-CaptureSegment','NSE_EQ','-CaptureSecurityId','1412','-Label','D-18 AGI Greenpac NSE_EQ 1412, one live quote','-MarketDataPort','8791','-LogRoot',$LogRoot,'-NoPause')
    if ($DhanEgressMode -eq 'BLOCKED') {
      Assert-DhanEgressBlockedStatus
      Record '09-10' 'PASS' 'Existing helper verified PID/listener ownership; Dhan egress is blocked and credentials are not verified.'
    } else {
      Assert-DaemonCredentialReadiness
      Record '09-10' 'PASS' 'Existing helper verified PID/listener ownership and latest daemon startup log reports CONFIGURED/CREDENTIALS_RESOLVED'
    }
    Assert-QuoteRiskLaunchStatus
  }else{Record '09-10' 'BLOCKED' 'Daemon ownership not verified because service start was not requested'}

  Stage '11' 'Arm one-shot capture only when explicitly requested'
  if($ArmCapture){
    if(-not $StartServices){throw 'Arming requires -StartServices in the same invocation.'}
    RunPs $prep @('-Arm','-Verify','-CapturePath',$CapturePath,'-CaptureSegment','NSE_EQ','-CaptureSecurityId','1412','-Label','D-18 AGI Greenpac NSE_EQ 1412, one live quote','-MarketDataPort','8791','-LogRoot',$LogRoot,'-NoPause')
    Record '11' 'PASS' 'One-shot capture marker armed through existing helper'
  }elseif(Test-Path -LiteralPath "$CapturePath.arm"){Record '11' 'READY' 'Not armed by this invocation; an existing marker remains present and untouched'}
  else{Record '11' 'BLOCKED' 'No marker present; not armed by this invocation'}

  Stage '12' 'Final credential, marker, calendar and session gate'
  if ($DhanEgressMode -eq 'BLOCKED') {
    Record '12' 'BLOCKED' 'Dhan egress is blocked; credentials were not checked and no live quote was authorized.'
  } else {
  $expiry=Verify-Credentials
  if($AuthorizeLiveQuote){
    if(-not $StartServices -or -not $ArmCapture -or -not(Test-Path "$CapturePath.arm")){throw 'Live quote requires managed services and an armed one-shot marker.'}
    if((Get-Date).ToString('yyyy-MM-dd') -ne $AsOf){throw "AsOf $AsOf is not today's local date."}
    Record '12' 'PASS' "Final gate passed; token expiry $expiry; no NSE time-of-day restriction"
  }else{Record '12' 'BLOCKED' 'Live quote not authorized; no request sent'}
  }

  Stage '13-15' 'Run the existing W06 quote/freshness measurement exactly once'
  if($AuthorizeLiveQuote){
    # Path is independently configurable because the authoritative W06 script may
    # live in the separate STL worktree rather than inside the IRR repository root.
    Need $W06MeasurementPath 'Authoritative W06 measurement script'
    RunPs $W06MeasurementPath @('-AsOf',$AsOf)
    Need $CapturePath 'D-18 capture output'
    $captureHash=(Get-FileHash $CapturePath -Algorithm SHA256).Hash
    Record '13-15' 'PASS' "W06 measurement returned; D-18 capture SHA-256 $captureHash. No retry."
  }else{Record '13-15' 'BLOCKED' 'No quote/freshness call made; -AuthorizeLiveQuote is required'}

  Restore-QuoteRiskLaunchEnvironment
  Restore-DhanEgressLaunchEnvironment
  Restore-OperatorTransportTokenEnvironment
  Restore-EquiCoreLaunchEnvironment
  $transportToken = $null
  Stage '16' 'Preserve run evidence and integrity digest'
  Save-Evidence
  Record '16' 'PASS' "Operator summary and SHA-256 saved: $runDir"

  Stage '17' 'Report W06 progress without changing acceptance'
  Record '17' 'PASS' 'W06 remains IN PROGRESS / NOT COMPLETE / NOT ACCEPTED. Standalone AGI evidence is not portfolio-wide coverage.'
  Save-Evidence
  Write-Host "`nRun evidence: $runDir" -ForegroundColor Green
  exit 0
}catch{
  $failure = $_
  Restore-QuoteRiskLaunchEnvironment
  Restore-DhanEgressLaunchEnvironment
  Restore-OperatorTransportTokenEnvironment
  Restore-EquiCoreLaunchEnvironment
  $transportToken = $null
  Record $stage 'BLOCKED' $failure.Exception.Message
  try {
    Save-Evidence
  }
  catch {
    Write-Host "  EVIDENCE SAVE ALSO FAILED - $($_.Exception.Message)" -ForegroundColor Red
  }
  Write-Host "`nSTOPPED at $stage - $($failure.Exception.Message)" -ForegroundColor Red
  if ($failure.InvocationInfo.ScriptLineNumber -gt 0) {
    Write-Host ("Failure location: line {0}" -f $failure.InvocationInfo.ScriptLineNumber) -ForegroundColor DarkYellow
  }
  if (-not [string]::IsNullOrWhiteSpace($failure.ScriptStackTrace)) {
    Write-Host $failure.ScriptStackTrace -ForegroundColor DarkGray
  }
  Write-Host 'No automatic retry or second quote was attempted.' -ForegroundColor Yellow
  exit 2
}
