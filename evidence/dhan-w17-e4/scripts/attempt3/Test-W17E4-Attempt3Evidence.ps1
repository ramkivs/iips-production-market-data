<#
.SYNOPSIS
  W-17 E4 - read-only verification of the attempt-3 raw capture digests and the
  NSE post-session evidence for 2026-11-26 / 2026-11-27.

.DESCRIPTION
  Issues NO Dhan request, restarts nothing, writes nothing, changes no configuration.
  It only reads local files and (optionally) fetches two public NSE reports.

  Part A answers the question the aggregate "22 pass / 0 fail" cannot:
  do the captured bodies RE-HASH to the digests recorded in the capture file?
  That is the check named in VL-RAW-01 and it is performed here independently of
  w17-validate.mjs, so the two results can be compared rather than trusted.

  Part B determines whether INFOSYS (INE009A1021 / SYMBOL INFY, NSE_EQ) actually
  TRADED on 26-Nov-2026 and 27-Nov-2026, and compares NSE's official close and
  volume against the candles the daemon returned.

  IMPORTANT: nothing here converts "a report exists" into "the security traded".
  The script only reports what the official file says.

.PARAMETER Repo
  Repository root. Defaults to H:\IIPS\iips-production-market-data.

.PARAMETER NoNse
  Skip the two network fetches; do parts A and C only.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-Attempt3Evidence.ps1

.NOTES
  Owner: W-17 E4 evidence closure. Companion to attempt3-acceptance-2026-12-03.json.
  ASCII only, no BOM, so PowerShell 5.1 parses it correctly.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)][string] $Repo = 'H:\IIPS\iips-production-market-data',
    [Parameter(Mandatory = $false)][switch] $NoNse
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Write-Head([string] $Text) { Write-Host ''; Write-Host "== $Text" -ForegroundColor White }
function Write-Ok([string] $Text)   { Write-Host "  [OK]      $Text" -ForegroundColor Green }
function Write-Warn2([string] $Text){ Write-Host "  [WARN]    $Text" -ForegroundColor Yellow }
function Write-Fail([string] $Text) { Write-Host "  [FAIL]    $Text" -ForegroundColor Red }
function Write-Note([string] $Text) { Write-Host "            $Text" -ForegroundColor DarkGray }

$failures = New-Object System.Collections.ArrayList

# -- frozen expected evidence -----------------------------------------------------------------
# These match attempt3-acceptance-2026-12-03.json. If they disagree, the evidence has moved
# and this script is looking at the wrong artifacts -- stop rather than "adjust" them.
$CorrelationId     = 'bfb4b69c-098d-4da5-9878-525a01a4edc8'
$ObservationSha256 = '06b1b96f63d01b6d1b2bc9d635c5fa66677359a5cd1766e916d5749a39ea2e59'
$ObservationPath   = 'evidence\dhan-w17-e4-diagnostic-20261203-attempt3\observations\observation-1D-2026-12-03T09-18-50-911Z.json'
$CaptureDir        = 'evidence\dhan-w17-e4\observations\raw-exchanges'
$CaptureFile       = 'raw-exchange-bfb4b69c-098d-4da5-9878-525a01a4edc8-e2.json'
$Isin              = 'INE009A01021'
$SymbolExpected    = 'INFY'

# Candles as returned by the daemon on 2026-12-03 (from the attempt-3 console output).
# IST trading date is the candleStart instant +05:30, so 25-Nov 18:30Z is 26-Nov IST.
$ReturnedCandles = @(
    @{ IstDate = '2026-11-26'; Open = 1151.0; High = 1185.0; Low = 1148.3; Close = 1183.0;  Volume = 16676971 },
    @{ IstDate = '2026-11-27'; Open = 1179.0; High = 1179.0; Low = 1151.3; Close = 1151.3; Volume = 10015114 }
)

# -- helpers ----------------------------------------------------------------------------------

function Get-Sha256HexOfString {
    # MUST be UTF-8 to match Node's createHash('sha256').update(text) in w17-common.mjs:210.
    # Recomputing over UTF-16 or ASCII bytes would produce a false MISMATCH.
    param([string] $Text)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
        return ([System.BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLowerInvariant()
    } finally { $sha.Dispose() }
}

function Get-Sha256HexOfFile {
    param([string] $Path)
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Get-OptionalProperty {
    param($Object, [string] $Name)
    if ($null -eq $Object) { return $null }
    $prop = $Object.PSObject.Properties[$Name]
    if ($null -eq $prop) { return $null }
    return $prop.Value
}

# -- 00 preconditions -------------------------------------------------------------------------

Write-Host ''
Write-Host '=============================================================' -ForegroundColor White
Write-Host ' W-17 E4 -- ATTEMPT 3 EVIDENCE VERIFICATION (READ-ONLY)' -ForegroundColor White
Write-Host ' No Dhan request. No restart. No writes. No config change.' -ForegroundColor White
Write-Host '=============================================================' -ForegroundColor White

Write-Head '00-preconditions'
if (-not (Test-Path -LiteralPath $Repo)) { Write-Fail "repository not found: $Repo"; exit 2 }
Write-Ok "repository: $Repo"

$obsFull = Join-Path $Repo $ObservationPath
if (-not (Test-Path -LiteralPath $obsFull)) { Write-Fail "observation not found: $obsFull"; exit 2 }
Write-Ok 'observation present'

$capFull = Join-Path (Join-Path $Repo $CaptureDir) $CaptureFile
if (-not (Test-Path -LiteralPath $capFull)) {
    Write-Fail "matching capture not found: $capFull"
    Write-Note 'Part A cannot run. Do not substitute another capture file.'
    exit 2
}
Write-Ok "capture present: $CaptureFile"

# The observation digest must still be the one the acceptance record cites. If the file was
# edited after acceptance, every downstream conclusion would be about different bytes.
Write-Head '00b-observation-digest'
$obsActual = Get-Sha256HexOfFile $obsFull
Write-Note "expected: $ObservationSha256"
Write-Note "actual  : $obsActual"
if ($obsActual -eq $ObservationSha256) {
    Write-Ok 'observation digest matches the accepted record'
} else {
    Write-Fail 'OBSERVATION DIGEST MISMATCH -- the file has changed since acceptance'
    Write-Note 'Stop. Do not re-accept on altered bytes.'
    $failures.Add('observation digest mismatch') | Out-Null
}

# -- A. VL-RAW-01 underlying digest checks ----------------------------------------------------

Write-Head 'A-VL-RAW-01-digests'
Write-Note 'The aggregate revalidation said PASS. This recomputes the two checks it is made of.'
Write-Note 'w17-common.mjs:309 verifyRawExchangeDigests compares:'
Write-Note '  request.body  sha256(utf8)  == request.bodySha256'
Write-Note '  response.bodyText sha256(utf8) == response.bodySha256'
Write-Note ''

try {
    $cap = Get-Content -LiteralPath $capFull -Raw -Encoding UTF8 | ConvertFrom-Json
} catch {
    Write-Fail "capture is not parseable JSON: $($_.Exception.Message)"
    $failures.Add('capture unparseable') | Out-Null
    $cap = $null
}

if ($null -ne $cap) {
    $capCorr = Get-OptionalProperty $cap 'correlationId'
    Write-Note "capture correlationId : $capCorr"
    if ($capCorr -eq $CorrelationId) {
        Write-Ok 'capture correlation id matches the observation'
    } else {
        Write-Fail "capture correlation id does NOT match ($capCorr)"
        $failures.Add('capture correlation id mismatch') | Out-Null
    }

    $seq = Get-OptionalProperty $cap 'exchangeSequence'
    $capturedAt = Get-OptionalProperty $cap 'capturedAtUtc'
    Write-Note "exchangeSequence      : $seq"
    Write-Note "capturedAtUtc         : $capturedAt"

    # Preserve the DISTINCTION the record already draws: this is the daemon-bound body,
    # not Dhan's literal bytes. The response body is Dhan's bytes.
    $reqBody = Get-OptionalProperty (Get-OptionalProperty $cap 'request') 'body'
    $reqSha  = Get-OptionalProperty (Get-OptionalProperty $cap 'request') 'bodySha256'
    $resBody = Get-OptionalProperty (Get-OptionalProperty $cap 'response') 'bodyText'
    $resSha  = Get-OptionalProperty (Get-OptionalProperty $cap 'response') 'bodySha256'
    $resBytes = Get-OptionalProperty (Get-OptionalProperty $cap 'response') 'bodyBytes'
    $httpStatus = Get-OptionalProperty (Get-OptionalProperty $cap 'response') 'httpStatus'
    $redacted = Get-OptionalProperty (Get-OptionalProperty $cap 'request') 'redactedHeaderNames'

    Write-Note ''
    Write-Note "captured httpStatus   : $httpStatus"
    Write-Note "redacted header names : $(@($redacted) -join ', ')"

    if ([string]::IsNullOrEmpty($reqBody) -or [string]::IsNullOrEmpty($reqSha)) {
        Write-Fail 'request body or bodySha256 is absent from the capture'
        $failures.Add('request digest inputs missing') | Out-Null
    } else {
        $reqActual = Get-Sha256HexOfString $reqBody
        Write-Note ''
        Write-Note 'REQUEST BODY (daemon-bound body as sent to the daemon)'
        Write-Note "  recorded sha256 : $reqSha"
        Write-Note "  recomputed      : $reqActual"
        if ($reqActual -eq $reqSha) { Write-Ok 'requestBodyMatches = TRUE' }
        else { Write-Fail 'requestBodyMatches = FALSE (capture was edited after writing)'; $failures.Add('request digest mismatch') | Out-Null }
        Write-Note "  body            : $reqBody"
    }

    if ([string]::IsNullOrEmpty($resBody) -or [string]::IsNullOrEmpty($resSha)) {
        Write-Fail 'response bodyText or bodySha256 is absent from the capture'
        $failures.Add('response digest inputs missing') | Out-Null
    } else {
        $resActual = Get-Sha256HexOfString $resBody
        $resByteLen = [System.Text.Encoding]::UTF8.GetByteCount($resBody)
        Write-Note ''
        Write-Note 'RESPONSE BODY (Dhan literal bytes, as captured at the transport seam)'
        Write-Note "  recorded sha256 : $resSha"
        Write-Note "  recomputed      : $resActual"
        if ($resActual -eq $resSha) { Write-Ok 'responseBodyMatches = TRUE' }
        else { Write-Fail 'responseBodyMatches = FALSE (capture was edited after writing)'; $failures.Add('response digest mismatch') | Out-Null }
        Write-Note "  bodyBytes recorded : $resBytes"
        Write-Note "  UTF-8 bytes now    : $resByteLen"
        if ($null -ne $resBytes -and $resBytes -ne $resByteLen) {
            Write-Warn2 'byte count differs from the recorded bodyBytes -- investigate before quoting'
        }
        Write-Note "  body (first 300)   : $($resBody.Substring(0, [Math]::Min(300, $resBody.Length)))"
    }

    # Cross-check the captured response against the accepted observation. If these disagree,
    # the raw evidence and the normalized record describe different exchanges.
    Write-Note ''
    Write-Note 'CROSS-CHECK: does the captured vendor body contain the accepted candles?'
    foreach ($c in $ReturnedCandles) {
        # The ISO instant for IST midnight is 18:30Z on the previous UTC date.
        $prev = ([datetime]::ParseExact($c.IstDate, 'yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)).AddDays(-1).ToString('yyyy-MM-dd')
        $needle = "$($prev)T18:30:00.000Z"
        if ([string]::IsNullOrEmpty($resBody)) { break }
        if ($resBody.Contains($needle)) { Write-Ok "candle start $needle present in captured vendor body" }
        else { Write-Warn2 "candle start $needle NOT found verbatim in captured body"; $failures.Add("candle $($c.IstDate) absent from capture") | Out-Null }
    }
}

# -- C. what the existing calendar evidence does and does not claim ----------------------------

Write-Head 'C-existing-calendar-evidence'
$calPath = Join-Path $Repo 'calendars\ipd-equity-2026.v2026-12-01.5.json'
if (-not (Test-Path -LiteralPath $calPath)) {
    Write-Fail "calendar not found: $calPath"
} else {
    $cal = Get-Content -LiteralPath $calPath -Raw -Encoding UTF8 | ConvertFrom-Json
    Write-Note "calendar version: $((Get-OptionalProperty $cal 'version'))"
    foreach ($d in @('2026-11-26', '2026-11-27')) {
        $row = $null
        foreach ($x in $cal.days) { if ($x.exchange -eq 'NSE' -and $x.date -eq $d) { $row = $x; break } }
        if ($null -eq $row) { Write-Warn2 "$d : no NSE row"; continue }
        $grade = [string] (Get-OptionalProperty $row 'evidenceGrade')
        Write-Note ''
        Write-Note "$d  status=$((Get-OptionalProperty $row 'status'))  grade=$grade"
        if ($grade -like '*FORWARD_SESSION*') {
            Write-Warn2 'graded FORWARD_SESSION: scheduled, NOT confirmed traded by independent evidence'
        } else {
            Write-Ok 'graded from a dated post-session artefact'
        }
    }
    # The dated-report source record proves NSE PUBLISHED a 26-Nov block. It does not
    # contain INFY row values, so it cannot confirm the price without the file itself.
    $datedSrc = $null
    foreach ($s in $cal.sources) { if ((Get-OptionalProperty $s 'id') -eq 'NSE-DATED-REPORTS-20261126') { $datedSrc = $s; break } }
    if ($null -ne $datedSrc) {
        Write-Note ''
        Write-Ok 'source NSE-DATED-REPORTS-20261126 exists: NSE published the 26-Nov-2026 post-session block'
        Write-Note '  It records publication, NOT INFY prices. Price confirmation needs the file itself.'
    }
}

# -- B. NSE post-session confirmation, per security -------------------------------------------

Write-Head 'B-NSE-post-session-confirmation'
if ($NoNse) {
    Write-Note '-NoNse supplied: network steps skipped.'
    Write-Note 'The two dates remain UNCONFIRMED as traded sessions until this runs.'
} else {
    Write-Note 'Retrieving the official NSE full security-wise bhavcopy for each date.'
    Write-Note 'Pattern grounded in this repository: docs/integration/'
    Write-Note '  IPD-D3-MARKET-CLOSED-FRESHNESS-DECISION-BLOCKER-2026-11-19.md:147'
    Write-Note 'NOTE: that same document records this endpoint once returning HTTP 500 to'
    Write-Note 'automated fetch. A 500/403 is an ACCESS failure, not evidence of no trading.'
    Write-Note ''

    # browser-like headers: NSE rejects bare scripted requests
    $nseHeaders = @{
        'User-Agent'      = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
        'Accept'          = 'text/csv,application/json,text/plain,*/*'
        'Accept-Language' = 'en-US,en;q=0.9'
        'Referer'         = 'https://www.nseindia.com/all-reports'
    }

    $today = (Get-Date).ToString('yyyy-MM-dd')
    $results = New-Object System.Collections.ArrayList

    foreach ($c in $ReturnedCandles) {
        $dmy = ([datetime]::ParseExact($c.IstDate, 'yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)).ToString('ddMMyyyy')
        $url = "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_$dmy.csv"
        Write-Note ''
        Write-Note "--- $($c.IstDate)  ($url)"
        $csv = $null
        try {
            $r = Invoke-WebRequest -Uri $url -Headers $nseHeaders -UseBasicParsing -TimeoutSec 45 -ErrorAction Stop
            $csv = [string] $r.Content
            Write-Ok "HTTP $([int]$r.StatusCode), $($csv.Length) chars received"
        } catch {
            $code = $null
            try { $code = [int] $_.Exception.Response.StatusCode } catch { $code = $null }
            Write-Fail "retrieval failed: $($_.Exception.Message)"
            Write-Note 'This is an ACCESS failure. It establishes NOTHING about whether the security traded.'
            $results.Add([pscustomobject]@{ IstDate = $c.IstDate; Outcome = 'ACCESS_FAILED'; Detail = "$code $($_.Exception.Message)" }) | Out-Null
        }

        if ($null -ne $csv) {
            # Full bhavcopy is comma separated with padded column names. Locate columns by
            # name rather than fixed index so a column-order change cannot silently misread.
            $lines = $csv -split "`r?`n"
            $header = $lines[0]
            $cols = @($header -split ',' | ForEach-Object { $_.Trim() })
            $idx = @{}
            for ($i = 0; $i -lt $cols.Count; $i++) { $idx[$cols[$i]] = $i }

            $needed = @('SYMBOL', 'SERIES', 'DATE1', 'OPEN_PRICE', 'HIGH_PRICE', 'LOW_PRICE', 'CLOSE_PRICE', 'TTL_TRD_QNTY', 'ISIN')
            $missing = @($needed | Where-Object { -not $idx.ContainsKey($_) })
            if ($missing.Count -gt 0) {
                Write-Fail "unexpected column set; missing: $($missing -join ', ')"
                Write-Note "  header seen: $header"
                Write-Note '  Do NOT guess column positions. Report this and stop.'
                $results.Add([pscustomobject]@{ IstDate = $c.IstDate; Outcome = 'COLUMN_MISMATCH'; Detail = ($missing -join ',') }) | Out-Null
            } else {
                $hit = $null
                for ($j = 1; $j -lt $lines.Count; $j++) {
                    $line = $lines[$j]
                    if ([string]::IsNullOrWhiteSpace($line)) { continue }
                    $f = $line -split ','
                    # Require BOTH symbol and ISIN to agree. Either alone could collide.
                    if ($f[$idx['SYMBOL']].Trim() -eq $SymbolExpected -and $f[$idx['ISIN']].Trim() -eq $Isin) { $hit = $f; break }
                }
                if ($null -eq $hit) {
                    Write-Warn2 "$SymbolExpected / $Isin NOT FOUND in the file for $($c.IstDate)"
                    Write-Note 'Either the security did not trade, or the file is partial. Distinguish before concluding.'
                    $results.Add([pscustomobject]@{ IstDate = $c.IstDate; Outcome = 'SECURITY_ABSENT'; Detail = '' }) | Out-Null
                } else {
                    $o = [double]::Parse($hit[$idx['OPEN_PRICE']].Trim(), [System.Globalization.CultureInfo]::InvariantCulture)
                    $h = [double]::Parse($hit[$idx['HIGH_PRICE']].Trim(), [System.Globalization.CultureInfo]::InvariantCulture)
                    $l = [double]::Parse($hit[$idx['LOW_PRICE']].Trim(), [System.Globalization.CultureInfo]::InvariantCulture)
                    $cl = [double]::Parse($hit[$idx['CLOSE_PRICE']].Trim(), [System.Globalization.CultureInfo]::InvariantCulture)
                    $v = $hit[$idx['TTL_TRD_QNTY']].Trim()

                    Write-Ok "NSE reports $SymbolExpected traded on $($c.IstDate)"
                    Write-Note "  series=$($hit[$idx['SERIES']].Trim())  DATE1=$($hit[$idx['DATE1']].Trim())"
                    Write-Note "  OPEN=$o  HIGH=$h  LOW=$l  CLOSE=$cl  VOLUME=$v"
                    Write-Note "  daemon returned: OPEN=$($c.Open) HIGH=$($c.High) LOW=$($c.Low) CLOSE=$($c.Close) VOLUME=$($c.Volume)"

                    $closeMatch = [Math]::Abs($cl - $c.Close) -lt 0.005
                    $openMatch  = [Math]::Abs($o - $c.Open) -lt 0.005
                    $highMatch  = [Math]::Abs($h - $c.High) -lt 0.005
                    $lowMatch   = [Math]::Abs($l - $c.Low) -lt 0.005
                    $volMatch   = ($v -eq [string]$c.Volume)

                    if ($closeMatch) { Write-Ok 'CLOSE matches the daemon candle' } else { Write-Warn2 "CLOSE differs: NSE $cl vs daemon $($c.Close)" }
                    if ($openMatch)  { Write-Ok 'OPEN matches the daemon candle' }  else { Write-Warn2 "OPEN differs: NSE $o vs daemon $($c.Open)" }
                    if ($highMatch)  { Write-Ok 'HIGH matches the daemon candle' }  else { Write-Warn2 "HIGH differs: NSE $h vs daemon $($c.High)" }
                    if ($lowMatch)   { Write-Ok 'LOW matches the daemon candle' }   else { Write-Warn2 "LOW differs: NSE $l vs daemon $($c.Low)" }
                    if ($volMatch)   { Write-Ok 'VOLUME matches the daemon candle' } else { Write-Warn2 "VOLUME differs: NSE $v vs daemon $($c.Volume)" }

                    $outcome = if ($closeMatch -and $openMatch -and $highMatch -and $lowMatch -and $volMatch) { 'MATCH' } else { 'MISMATCH' }
                    $results.Add([pscustomobject]@{ IstDate = $c.IstDate; Outcome = $outcome; Detail = "O=$o H=$h L=$l C=$cl V=$v" }) | Out-Null
                }
            }
        }
    }

    Write-Note ''
    Write-Note 'SUMMARY (copy this into the acceptance record)'
    foreach ($r in $results) { Write-Note ("  {0}  {1,-16} {2}" -f $r.IstDate, $r.Outcome, $r.Detail) }

    $confirmed = @($results | Where-Object { $_.Outcome -eq 'MATCH' -or $_.Outcome -eq 'MISMATCH' })
    Write-Note ''
    if ($confirmed.Count -eq 2) {
        Write-Ok 'BOTH dates independently confirmed as traded sessions by an official NSE file.'
        Write-Note 'C11 can now be MET for both dates -- subject to the O/H/L/C/V comparison above.'
        Write-Note 'Re-grade through the governed calendar process; do not edit the snapshot here.'
    } elseif ($confirmed.Count -eq 1) {
        Write-Warn2 'ONE date confirmed. The other is still open. Do not generalise.'
    } else {
        Write-Warn2 'NEITHER date confirmed from an official file in this run.'
        Write-Note 'C11 remains NOT_MET. Qualification stays withheld.'
    }
}

# -- verdict ----------------------------------------------------------------------------------

Write-Head 'Z-verdict'
if ($failures.Count -eq 0) {
    Write-Ok 'RAW EVIDENCE INTEGRITY: VERIFIED -- both captured bodies re-hash to their recorded digests'
    Write-Ok 'No digest mismatch. The capture is unaltered since it was written.'
} else {
    Write-Fail "RAW EVIDENCE INTEGRITY: FAILED ($($failures.Count) problem(s))"
    foreach ($f in $failures) { Write-Note "  - $f" }
}
Write-Note ''
Write-Note 'This script writes nothing and changes no record.'
Write-Note 'W-17 remains NOT VENDOR-QUALIFIED unless a dated official file confirms both dates.'
Write-Note ''

if ($failures.Count -gt 0) { exit 1 }
exit 0
