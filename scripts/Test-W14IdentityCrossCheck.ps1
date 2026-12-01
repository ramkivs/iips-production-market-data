#requires -Version 5.1
<#
.SYNOPSIS
    Offline cross-check of the published W-14 Scope B identities and 2026-12-01 04:14:46 capture.
.DESCRIPTION
    Compares all 96 request identities with aggregate and per-instrument records. Optionally
    compares identities with a local JSON/CSV reference (columns: companyId, securityId,
    exchangeSegment; optional symbol). Returned ISIN/series cannot be inferred from quote fields.
#>
[CmdletBinding()]
param(
    [string]$EvidenceDir = '',
    [string]$ReferencePath = '',
    [string]$OutputJson = '',
    [string]$OutputSummary = ''
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $EvidenceDir) { $EvidenceDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'evidence/dhan-w14-e4' }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
if (-not $OutputJson) { $OutputJson = Join-Path $EvidenceDir "w14-identity-cross-check-$stamp.json" }
if (-not $OutputSummary) { $OutputSummary = Join-Path $EvidenceDir "w14-identity-cross-check-$stamp.summary.txt" }
$jsonPath = Join-Path $EvidenceDir 'w14-scope-b-96-identities.json'
$txtPath = Join-Path $EvidenceDir 'w14-scope-b-96-identities.txt'
$aggregatePath = Join-Path $EvidenceDir 'w14-live-quotes-20261201-041446.json'
$issues = [System.Collections.Generic.List[string]]::new()
$unverifiable = @('Requested ISIN and series cannot be independently confirmed: response payload has no returned securityId/securityIdentity.', 'The response does not return exchangeSegment; payload.exchange is only a venue label (NSE/BSE), not a canonical segment echo.')
foreach ($path in @($jsonPath,$txtPath,$aggregatePath)) { if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required evidence missing: $path" } }
$identityDoc = Get-Content -LiteralPath $jsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
$identities = @($identityDoc.instruments)
if ($identities.Count -ne 96) { $issues.Add("Identity JSON count is $($identities.Count), expected 96") }
$txtLines = @(Get-Content -LiteralPath $txtPath -Encoding UTF8 | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
if ($txtLines.Count -ne 384) { $issues.Add("Identity TXT has $($txtLines.Count) non-empty lines, expected 384") }
$txtValues = @{}
foreach ($line in $txtLines) { if ($line -match '^\s*(companyId|securityId|exchangeSegment)\s*=\s*(.*?)\s*$') { $txtValues["$($matches[1])|$($matches[2])"] = $true } else { $issues.Add("Unrecognized identity TXT line: $line") } }
$identityKeys = @{}
foreach ($id in $identities) {
    $key = "$($id.companyId)|$($id.securityId)|$($id.exchangeSegment)"
    if ($identityKeys.ContainsKey($key)) { $issues.Add("Duplicate requested identity: $key") } else { $identityKeys[$key] = $true }
    foreach ($field in @('companyId','securityId','exchangeSegment')) { if (-not $txtValues.ContainsKey("$field|$($id.$field)")) { $issues.Add("TXT is missing $field=$($id.$field)") } }
}
$aggregate = Get-Content -LiteralPath $aggregatePath -Raw -Encoding UTF8 | ConvertFrom-Json
$results = @($aggregate.results)
if ($results.Count -ne 96) { $issues.Add("Aggregate result count is $($results.Count), expected 96") }
$seen = @{}
$records = [System.Collections.Generic.List[object]]::new()
$quoteFields = @('symbol','exchange','currency','bid','ask','ltp','open','high','low','close','previousClose','volume','change','pctChange','vwap')
foreach ($r in $results) {
    $id = $r.requestedIdentity; $key = "$($id.companyId)|$($id.securityId)|$($id.exchangeSegment)"
    if ($seen.ContainsKey($key)) { $issues.Add("Duplicate aggregate result: $key") } else { $seen[$key] = $true }
    if (-not $identityKeys.ContainsKey($key)) { $issues.Add("Aggregate request not in published identity set: $key") }
    $safeCompany = [string]$id.companyId; $safeSegment = [string]$id.exchangeSegment
    $file = Join-Path $EvidenceDir "w14-live-quote-$safeCompany-$safeSegment-20261201-041446.json"
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { $issues.Add("Missing per-instrument file: $file") }
    else {
        try {
            $per = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
            $aggJson = ConvertTo-Json -InputObject $r.responseBody -Depth 30 -Compress
            $perJson = ConvertTo-Json -InputObject $per -Depth 30 -Compress
            # JSON property order/UTC spelling can differ: compare parsed semantic fields used by this check.
            $a = $r.responseBody.envelope; $b = $per.envelope
            if ([string]$a.envelopeId -ne [string]$b.envelopeId -or [string]$a.companyId -ne [string]$b.companyId -or [string]$a.payload.symbol -ne [string]$b.payload.symbol -or [string]$a.provenance.lineageHash -ne [string]$b.provenance.lineageHash) { $issues.Add("Aggregate/per-file response mismatch: $key") }
        } catch { $issues.Add("Unreadable per-instrument JSON for $key : $($_.Exception.Message)") }
    }
    $env = $r.responseBody.envelope; $payload = $env.payload
    $expectedVenue = if ($safeSegment -eq 'NSE_EQ') { 'NSE' } elseif ($safeSegment -eq 'BSE_EQ') { 'BSE' } else { $null }
    if ([string]$env.companyId -ne [string]$id.companyId) { $issues.Add("Returned companyId mismatch: $key => $($env.companyId)") }
    if ($expectedVenue -and [string]$payload.exchange -ne $expectedVenue) { $issues.Add("Returned exchange mismatch: $key => $($payload.exchange), expected $expectedVenue") }
    $returned = [ordered]@{ companyId=$env.companyId; symbol=$payload.symbol; exchange=$payload.exchange }
    foreach ($field in $quoteFields) { if ($payload.PSObject.Properties.Name -contains $field) { $returned[$field] = $payload.$field } }
    $records.Add([pscustomobject]@{ requested=$id; returned=$returned; httpStatus=$r.httpStatus; freshness=$r.freshness; perInstrumentFile=(Split-Path $file -Leaf) })
}
foreach ($key in $identityKeys.Keys) { if (-not $seen.ContainsKey($key)) { $issues.Add("Requested identity missing aggregate result: $key") } }
$referenceStatus = 'NOT_SUPPLIED'
if ($ReferencePath) {
    if (-not (Test-Path -LiteralPath $ReferencePath -PathType Leaf)) { throw "Reference file not found: $ReferencePath" }
    $referenceStatus = 'COMPARED'
    $refRows = if ([IO.Path]::GetExtension($ReferencePath) -eq '.csv') { @(Import-Csv -LiteralPath $ReferencePath) } else { @((Get-Content -LiteralPath $ReferencePath -Raw -Encoding UTF8 | ConvertFrom-Json).instruments) }
    $ref = @{}; foreach ($row in $refRows) { $k="$($row.companyId)|$($row.securityId)|$($row.exchangeSegment)"; if ($ref.ContainsKey($k)) { $issues.Add("Duplicate reference identity: $k") } else { $ref[$k]=$row } }
    foreach ($id in $identities) {
        $k="$($id.companyId)|$($id.securityId)|$($id.exchangeSegment)"
        if (-not $ref.ContainsKey($k)) { $issues.Add("Identity absent from reference: $k"); continue }
        $row = $ref[$k]
        $record = $records | Where-Object { $_.requested.companyId -eq $id.companyId -and $_.requested.securityId -eq $id.securityId -and $_.requested.exchangeSegment -eq $id.exchangeSegment } | Select-Object -First 1
        if ($row.symbol -and $record -and ([string]$row.symbol -ne [string]$record.returned.symbol)) { $issues.Add("Reference symbol mismatch: $k") }
    }
}
$pass = $issues.Count -eq 0
$result = [pscustomobject]@{ schemaVersion='1.0'; task='W-14 Scope B identity cross-check'; run='20261201-041446'; checkedAtUtc=[DateTimeOffset]::UtcNow.ToString('o'); status=if($pass){'PASS'}else{'FAIL'}; identityCount=$identities.Count; aggregateResultCount=$results.Count; perInstrumentRecordCount=$records.Count; identityReferenceStatus=$referenceStatus; independentlyUnverifiableAttributes=$unverifiable; issues=@($issues.ToArray()); records=@($records.ToArray()) }
$parent = Split-Path $OutputJson -Parent; if ($parent -and -not (Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
$result | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath $OutputJson -Encoding UTF8
$summary = @("W-14 identity cross-check: $($result.status)","Identities: $($identities.Count); aggregate results: $($results.Count); per-instrument records: $($records.Count)","Independent reference: $referenceStatus",'Unverifiable from response fields: requested ISIN/series (no securityId/securityIdentity echo); canonical exchangeSegment (only NSE/BSE venue label returned).')
if ($issues.Count) { $summary += 'Issues:'; $summary += @($issues | ForEach-Object { "- $_" }) } else { $summary += 'Issues: none' }
$summary | Set-Content -LiteralPath $OutputSummary -Encoding UTF8
$summary | ForEach-Object { Write-Host $_ }
Write-Host "JSON: $OutputJson`nSummary: $OutputSummary"
if (-not $pass) { exit 1 }
