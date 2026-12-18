[CmdletBinding()]
param(
  [string]$RunRoot = 'G:\IIPS-Evidence\phase-4-valuation\ROUNDS-20261218T052654Z',
  [string]$CaptureRoot = 'H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\observations\raw-exchanges',
  [string]$ServiceLogRoot = 'H:\IIPS\logs',
  [string]$OutputRoot = 'G:\IIPS-Evidence\STL-W13-W20-20261218T052654Z-existing-evidence',
  [datetime]$FromUtc = [datetime]::SpecifyKind([datetime]'2026-12-18T05:20:00', [DateTimeKind]::Utc),
  [datetime]$ToUtc = [datetime]::SpecifyKind([datetime]'2026-12-18T05:30:00', [DateTimeKind]::Utc)
)
$ErrorActionPreference = 'Stop'

# READ-ONLY collection only. This script makes NO HTTP, IPC, provider, or market-data calls.
# Raw daemon captures/logs may contain sensitive material. Keep OutputRoot private; review and
# redact before sharing. Source files are copied, never edited or removed.

if (-not (Test-Path -LiteralPath $RunRoot -PathType Container)) { throw "Run evidence folder not found: $RunRoot" }
if ($ToUtc -le $FromUtc) { throw 'ToUtc must be later than FromUtc.' }
New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null
$runOut = Join-Path $OutputRoot 'w20-run-artifacts'
New-Item -ItemType Directory -Path $runOut -Force | Out-Null

$manifest = [System.Collections.Generic.List[object]]::new()
function Copy-RecordedFile([string]$Source, [string]$Destination) {
  $destDir = Split-Path -Parent $Destination
  New-Item -ItemType Directory -Path $destDir -Force | Out-Null
  Copy-Item -LiteralPath $Source -Destination $Destination -Force
  $srcHash = (Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash.ToLowerInvariant()
  $dstHash = (Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash.ToLowerInvariant()
  $manifest.Add([pscustomobject]@{source=$Source; copiedAs=$Destination; sha256=$srcHash; copyVerified=($srcHash -eq $dstHash)})
}

# Copy the run folder as delivered, including report, measurement, diagnostic, gates and runner output.
Get-ChildItem -LiteralPath $RunRoot -File -Recurse | ForEach-Object {
  $relative = $_.FullName.Substring($RunRoot.TrimEnd('\').Length).TrimStart('\')
  Copy-RecordedFile $_.FullName (Join-Path $runOut $relative)
}

# Existing raw Dhan exchanges only; select by file modification time within the run window.
# If capture was not configured during the W20 run, this will report that fact rather than probing.
$sourceRoots = @()
if (Test-Path -LiteralPath $CaptureRoot -PathType Container) { $sourceRoots += @{path=$CaptureRoot; label='provider-captures'} }
else { Write-Warning "No existing capture directory at configured/default path: $CaptureRoot" }

# Include existing service logs touched during the window. Do not collect env vars, credentials, or process memory.
if (Test-Path -LiteralPath $ServiceLogRoot -PathType Container) {
  Get-ChildItem -LiteralPath $ServiceLogRoot -Directory -Filter 'services-*' | ForEach-Object {
    $sourceRoots += @{path=$_.FullName; label=('service-logs-' + $_.Name)}
  }
} else { Write-Warning "Service log root not found: $ServiceLogRoot" }

foreach ($root in $sourceRoots) {
  Get-ChildItem -LiteralPath $root.path -File -Recurse -ErrorAction SilentlyContinue | Where-Object {
    $t = $_.LastWriteTimeUtc
    $t -ge $FromUtc -and $t -le $ToUtc
  } | ForEach-Object {
    $relative = $_.FullName.Substring($root.path.TrimEnd('\').Length).TrimStart('\')
    $dest = Join-Path (Join-Path $OutputRoot $root.label) $relative
    Copy-RecordedFile $_.FullName $dest
  }
}

$manifestPath = Join-Path $OutputRoot 'collection-manifest.json'
[pscustomobject]@{
  schema='stl.existing-evidence-collection/v1'
  collectionMode='READ_ONLY_NO_MARKET_DATA_REQUESTS'
  collectedAtUtc=[datetime]::UtcNow.ToString('o')
  runWindowUtc=@{from=$FromUtc.ToString('o'); to=$ToUtc.ToString('o')}
  runRoot=$RunRoot
  captureRoot=$CaptureRoot
  serviceLogRoot=$ServiceLogRoot
  files=$manifest
} | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $manifestPath -Encoding UTF8

Write-Host "Read-only evidence copy complete: $OutputRoot"
Write-Host "Files copied: $($manifest.Count); copy hashes verified: $(($manifest | Where-Object copyVerified).Count)"
Write-Warning 'Do not share raw capture/log files without private review and redaction. Missing captures mean provider attribution remains unproven; this script does not create it.'
