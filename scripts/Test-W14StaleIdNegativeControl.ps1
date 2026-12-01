#requires -Version 5.1
<#
.SYNOPSIS
    Sends one W-14 deliberately incorrect identity to the local daemon and checks fail-closed behavior.
.DESCRIPTION
    Makes exactly one POST to loopback /v1/quotes with the established three-field body.
    GET /v1/diagnostics snapshots bracket the POST to verify vendorRequestsTotal did not change.
    A PASS requires HTTP 502, UNRESOLVED_INSTRUMENT, and a zero vendor-request counter delta.
    This is an operator-run test; never run during an active capture or against a remote daemon.
#>
[CmdletBinding()]
param(
    [string]$OutputJson = '',
    [string]$OutputSummary = '',
    [ValidateRange(1,60)][int]$TimeoutSec = 15
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$baseUrl = 'http://127.0.0.1:8791'
$body = [ordered]@{ companyId='EQ_RELIANCE_IN'; securityId='ISIN:INE002A01018:BE'; exchangeSegment='NSE_EQ' }
if ([string]::IsNullOrWhiteSpace($env:IIPS_MARKET_DATA_TRANSPORT_TOKEN)) { throw 'Set IIPS_MARKET_DATA_TRANSPORT_TOKEN in this PowerShell session; no request sent.' }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
if (-not $OutputJson) { $OutputJson = Join-Path $PSScriptRoot "../evidence/dhan-w14-e4/w14-stale-id-negative-control-$stamp.json" }
if (-not $OutputSummary) { $OutputSummary = Join-Path $PSScriptRoot "../evidence/dhan-w14-e4/w14-stale-id-negative-control-$stamp.summary.txt" }
$headers = @{ Authorization = "Bearer $($env:IIPS_MARKET_DATA_TRANSPORT_TOKEN)"; Accept='application/json' }
function Invoke-W14JsonGet([string]$Url) {
    try { $r=Invoke-WebRequest -Uri $Url -Method Get -Headers $headers -TimeoutSec $TimeoutSec -UseBasicParsing; return @{ status=[int]$r.StatusCode; body=[string]$r.Content; parsed=($r.Content | ConvertFrom-Json) } }
    catch { $resp=$_.Exception.Response; if ($null -eq $resp) { throw }; $sr=New-Object IO.StreamReader($resp.GetResponseStream()); $text=$sr.ReadToEnd(); return @{ status=[int]$resp.StatusCode; body=$text; parsed=if($text){$text|ConvertFrom-Json}else{$null} } }
}
function Get-W14VendorRequests($Doc) {
    foreach ($path in @('counters.vendorRequestsTotal','diagnostics.counters.vendorRequestsTotal')) {
        $cur=$Doc
        foreach ($part in $path.Split('.')) { if ($null -eq $cur -or $null -eq $cur.PSObject.Properties[$part]) { $cur=$null; break }; $cur=$cur.$part }
        if ($null -ne $cur) { return [long]$cur }
    }
    return $null
}
$before=Invoke-W14JsonGet "$baseUrl/v1/diagnostics"
$beforeCount=Get-W14VendorRequests $before.parsed
$started=[DateTimeOffset]::UtcNow
$status=$null; $raw=''; $response=$null; $transportError=$null
try {
    $resp=Invoke-WebRequest -Uri "$baseUrl/v1/quotes" -Method Post -Headers $headers -ContentType 'application/json' -Body (ConvertTo-Json $body -Compress) -TimeoutSec $TimeoutSec -UseBasicParsing
    $status=[int]$resp.StatusCode; $raw=[string]$resp.Content
} catch {
    $transportError=$_.Exception.Message
    if ($null -ne $_.Exception.Response) {
        $webResponse=$_.Exception.Response; $status=[int]$webResponse.StatusCode
        $reader=New-Object IO.StreamReader($webResponse.GetResponseStream()); $raw=$reader.ReadToEnd()
    }
}
$ended=[DateTimeOffset]::UtcNow
if ($raw) { try { $response=$raw | ConvertFrom-Json } catch {} }
$failureCode=$null
if ($response -and $response.error) { $failureCode=[string]$response.error.code }
elseif ($response -and $response.code) { $failureCode=[string]$response.code }
$after=Invoke-W14JsonGet "$baseUrl/v1/diagnostics"
$afterCount=Get-W14VendorRequests $after.parsed
$delta=if ($null -ne $beforeCount -and $null -ne $afterCount) { $afterCount-$beforeCount } else { $null }
$issues=[System.Collections.Generic.List[string]]::new()
if ($status -ne 502) { $issues.Add("Expected HTTP 502; got $status") }
if ($failureCode -ne 'UNRESOLVED_INSTRUMENT') { $issues.Add("Expected UNRESOLVED_INSTRUMENT; got $failureCode") }
if ($null -eq $delta) { $issues.Add('Could not read vendorRequestsTotal before and after; no-vendor-request condition is unverified') } elseif ($delta -ne 0) { $issues.Add("Expected vendorRequestsTotal delta 0; got $delta") }
$pass=$issues.Count -eq 0
$result=[pscustomobject]@{ schemaVersion='1.0'; task='W-14 stale-ID negative control'; status=if($pass){'PASS'}else{'FAIL'}; endpoint="$baseUrl/v1/quotes"; method='POST'; requestBody=$body; startedAtUtc=$started.ToString('o'); completedAtUtc=$ended.ToString('o'); httpStatus=$status; responseBodyRaw=$raw; failureCode=$failureCode; transportError=$transportError; vendorRequestsTotalBefore=$beforeCount; vendorRequestsTotalAfter=$afterCount; vendorRequestsTotalDelta=$delta; exactlyOneQuotePost=$true; issues=@($issues.ToArray()) }
$dir=Split-Path $OutputJson -Parent; if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
$result | ConvertTo-Json -Depth 15 | Set-Content -LiteralPath $OutputJson -Encoding UTF8
$summary=@("W-14 stale-ID negative control: $($result.status)","HTTP status: $status; failure code: $failureCode","Vendor request counter: before=$beforeCount after=$afterCount delta=$delta",'Exactly one POST /v1/quotes was sent; GET diagnostics snapshots bracketed the POST.')
if ($issues.Count) { $summary += 'Issues:'; $summary += @($issues | ForEach-Object { "- $_" }) } else { $summary += 'Issues: none' }
$summary | Set-Content -LiteralPath $OutputSummary -Encoding UTF8
$summary | ForEach-Object { Write-Host $_ }; Write-Host "JSON: $OutputJson`nSummary: $OutputSummary"
if (-not $pass) { exit 1 }
