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

# Fixed-width row formatting WITHOUT composite format strings.
#
# DEFECT D-4 CORRECTED 2026-12-03: an earlier version used '{1,>14}', which is NOT valid .NET
# composite formatting -- alignment takes a bare number ({1,14}), never a '>' prefix. PowerShell
# throws "Invalid format string" at the first row and the whole comparison output is lost.
#
# Padding is now explicit and cannot throw on any input, including an empty string, a null, or
# a culture-formatted double.
function Format-Row {
    param($C1, $C2, $C3, $C4, $C5)
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    $a = [string]::Format($inv, '{0}', $C1)
    $b = [string]::Format($inv, '{0}', $C2)
    $c = [string]::Format($inv, '{0}', $C3)
    $d = [string]::Format($inv, '{0}', $C4)
    $e = [string]::Format($inv, '{0}', $C5)
    return '  ' + $a.PadRight(9) + ' ' + $b.PadLeft(14) + ' ' + $c.PadLeft(14) + ' ' + $d.PadLeft(10) + '  ' + $e
}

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
    @{ IstDate = '2026-11-26'; CandleStartUtc = '2026-11-25T18:30:00.000Z'; ExpectedEpoch = 1795631400
       Open = 1151.0; High = 1185.0; Low = 1148.3; Close = 1183.0;  Volume = 16676971 },
    @{ IstDate = '2026-11-27'; CandleStartUtc = '2026-11-26T18:30:00.000Z'; ExpectedEpoch = 1795717800
       Open = 1179.0; High = 1179.0; Low = 1151.3; Close = 1151.3; Volume = 10015114 }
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

    # Cross-check the captured response against the accepted observation.
    #
    # DEFECT CORRECTED 2026-12-03: an earlier version searched the raw JSON for the ISO string
    # "2026-11-25T18:30:00.000Z". That was WRONG. Dhan's wire format carries Unix epoch SECONDS
    # (e.g. 1795631400), not ISO-8601. The string never appears, so a perfectly valid capture
    # would have been reported as missing. Epochs are now converted to instants and compared.
    Write-Note ''
    Write-Note 'CROSS-CHECK: does the captured vendor body carry the accepted candle instants?'
    Write-Note 'Dhan emits the timestamp array in SCIENTIFIC NOTATION, e.g. 1.7956314E9.'
    Write-Note 'The digits 1795631400 therefore never appear in the raw text, so a string or'
    Write-Note 'regex search CANNOT work. The body is parsed as JSON and the numeric array'
    Write-Note 'is read. (Earlier versions tried both a substring and an anchored regex; both'
    Write-Note 'were wrong for exactly this reason. See defect D-3.)'
    if ([string]::IsNullOrEmpty($resBody)) {
        Write-Warn2 'no response body captured; cross-check cannot run'
    } else {
        $vjson = $null
        $parseErr = $null
        try { $vjson = $resBody | ConvertFrom-Json } catch { $parseErr = $_.Exception.Message }

        if ($null -eq $vjson) {
            Write-Fail "captured response body is not parseable JSON: $parseErr"
            $failures.Add('captured response body unparseable') | Out-Null
        } else {
            # Locate the numeric timestamp array. Dhan places it beside the candle arrays,
            # normally at result.timestamp. Accept exactly these two paths and nothing else,
            # so a wrong guess is reported rather than silently mis-read.
            $tsArray = $null
            $tsPath = $null
            $propResult = $vjson.PSObject.Properties['result']
            if ($null -ne $propResult -and $null -ne $propResult.Value) {
                $p2 = $propResult.Value.PSObject.Properties['timestamp']
                if ($null -ne $p2) { $tsArray = $p2.Value; $tsPath = 'result.timestamp' }
            }
            if ($null -eq $tsArray) {
                $p1 = $vjson.PSObject.Properties['timestamp']
                if ($null -ne $p1) { $tsArray = $p1.Value; $tsPath = 'timestamp' }
            }

            if ($null -eq $tsArray) {
                Write-Fail 'no numeric timestamp array found at result.timestamp or timestamp'
                Write-Note '  Top-level keys present in the captured body:'
                foreach ($pr in $vjson.PSObject.Properties) { Write-Note "    $($pr.Name)" }
                $failures.Add('timestamp array absent from captured body') | Out-Null
            } else {
                Write-Ok "numeric timestamp array found at $tsPath ($(@($tsArray).Count) value(s))"

                # Normalise the parsed values to epoch SECONDS. JSON parsing already resolved
                # 1.7956314E9 to 1795631400; the units guard protects against milli/micro.
                $observed = @()
                foreach ($v in @($tsArray)) {
                    $num = [double] $v
                    if ([Math]::Abs($num) -ge 1e14) { $num = $num / 1e6 }
                    elseif ([Math]::Abs($num) -ge 1e11) { $num = $num / 1e3 }
                    $observed += [long] [Math]::Round($num)
                }
                Write-Note "  parsed epochs   : $($observed -join ', ')"

                foreach ($c in $ReturnedCandles) {
                    $expectedIso = $c.CandleStartUtc
                    $expectedEpoch = [long] $c.ExpectedEpoch
                    Write-Note ''
                    Write-Note "  IST date        : $($c.IstDate)"
                    Write-Note "  accepted start  : $expectedIso"
                    Write-Note "  expected epoch  : $expectedEpoch"

                    $present = $observed -contains $expectedEpoch
                    if (-not $present) {
                        Write-Warn2 "epoch $expectedEpoch NOT present in the parsed timestamp array"
                        Write-Note "  observed array: $($observed -join ', ')"
                        Write-Note '  Either the capture covers a different window, or Dhan used a'
                        Write-Note '  different time base. Report it; do not silently pass.'
                        $failures.Add("candle $($c.IstDate) absent from capture (epoch $expectedEpoch)") | Out-Null
                        continue
                    }

                    # Assert on the INSTANT, derived independently from the parsed number.
                    $roundTrip = [datetimeoffset]::FromUnixTimeSeconds($expectedEpoch).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ss.fffZ', [System.Globalization.CultureInfo]::InvariantCulture)
                    if ($roundTrip -eq $expectedIso) {
                        Write-Ok "epoch $expectedEpoch -> $roundTrip (equals the accepted observation start)"
                    } else {
                        Write-Fail "epoch $expectedEpoch -> $roundTrip but observation says $expectedIso"
                        $failures.Add("epoch/instant disagreement for $($c.IstDate)") | Out-Null
                    }
                }

                # Report any extra timestamps so a wider-than-expected window is visible.
                $expectedAll = @($ReturnedCandles | ForEach-Object { [long] $_.ExpectedEpoch })
                $extra = @($observed | Where-Object { $expectedAll -notcontains $_ })
                if ($extra.Count -gt 0) {
                    Write-Warn2 "capture also carries timestamps not in the accepted observation: $($extra -join ', ')"
                    Write-Note '  Not a failure, but the capture window is wider than the accepted pair.'
                }
            }
        }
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
    Write-Note 'Both dates remain UNRESOLVED as traded sessions until this runs.'
} else {
    Write-Note 'Retrieving the official NSE full security-wise bhavcopy for each date.'
    Write-Note 'Pattern grounded in this repository: docs/integration/'
    Write-Note '  IPD-D3-MARKET-CLOSED-FRESHNESS-DECISION-BLOCKER-2026-11-19.md:147'
    Write-Note 'An HTTP failure is an ACCESS failure, never evidence that nothing traded.'
    Write-Note ''

    # DEFECT CORRECTED 2026-12-03: the actual downloaded NSE bhavcopy has NO ISIN column.
    # An earlier version required one and would have failed on a perfectly valid file.
    # Columns are now resolved BY NAME from the file's own header, never by position.
    #
    # Observed schema (relevant subset, confirm against the live header each run):
    #   SYMBOL, SERIES, DATE1, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, CLOSE_PRICE, TTL_TRD_QNTY
    #
    # The bhavcopy therefore does NOT supply an ISIN, and this script must never claim it does.
    # Identity is established by a separate cross-check, see 'B2-identity' below.
    $RequiredColumns = @('SYMBOL', 'SERIES', 'DATE1', 'OPEN_PRICE', 'HIGH_PRICE', 'LOW_PRICE', 'CLOSE_PRICE', 'TTL_TRD_QNTY')

    # Numeric comparison rules, stated explicitly so the result is not a matter of judgement.
    #   Price fields  : equal when |nse - dhan| <= 0.005 (half of the 0.01 tick; both sides
    #                   carry 2 decimals and are parsed as invariant doubles, never strings).
    #   Quantity      : equal when the integer values are identical after trimming and removing
    #                   any decimal suffix (".0"), because exchange and vendor differ on that
    #                   cosmetic detail. No tolerance: a different quantity is a different
    #                   quantity.
    $PriceTolerance = 0.005

    function ConvertTo-InvariantDouble {
        param([string] $Text)
        return [double]::Parse($Text.Trim(), [System.Globalization.NumberStyles]::Float,
            [System.Globalization.CultureInfo]::InvariantCulture)
    }
    function ConvertTo-NormalisedQuantity {
        param([string] $Text)
        $t = $Text.Trim()
        if ($t -match '^([0-9]+)\.0+$') { return $Matches[1] }
        return $t
    }

    $nseHeaders = @{
        'User-Agent'      = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
        'Accept'          = 'text/csv,application/json,text/plain,*/*'
        'Accept-Language' = 'en-US,en;q=0.9'
        'Referer'         = 'https://www.nseindia.com/all-reports'
    }

    $evidence = New-Object System.Collections.ArrayList

    foreach ($c in $ReturnedCandles) {
        $dmy = ([datetime]::ParseExact($c.IstDate, 'yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)).ToString('ddMMyyyy')
        $url = "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_$dmy.csv"
        Write-Note ''
        Write-Note "--- $($c.IstDate)  IST  ($url)"

        $rec = [ordered]@{
            istDate           = $c.IstDate
            sourceUrl         = $url
            retrievedAtUtc    = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
            httpStatus        = $null
            fileSha256        = $null
            fileBytes         = $null
            headerColumns     = @()
            matchedRow        = $null
            nseValues         = $null
            dhanValues        = $null
            comparisons       = @()
            outcome           = 'UNRESOLVED'
            detail            = ''
        }

        $csv = $null
        try {
            $r = Invoke-WebRequest -Uri $url -Headers $nseHeaders -UseBasicParsing -TimeoutSec 45 -ErrorAction Stop
            $csv = [string] $r.Content
            $rec.httpStatus = [int] $r.StatusCode
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($csv)
            $rec.fileBytes = $bytes.Length
            $sha = [System.Security.Cryptography.SHA256]::Create()
            try { $rec.fileSha256 = ([System.BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLowerInvariant() }
            finally { $sha.Dispose() }
            Write-Ok "HTTP $($rec.httpStatus), $($rec.fileBytes) bytes, sha256 $($rec.fileSha256)"
        } catch {
            $code = $null
            try { $code = [int] $_.Exception.Response.StatusCode } catch { $code = $null }
            $rec.outcome = 'ACCESS_FAILED'
            $rec.detail = "HTTP $code : $($_.Exception.Message)"
            Write-Fail "retrieval failed: $($rec.detail)"
            Write-Note 'ACCESS failure. Establishes NOTHING about whether the security traded.'
            $evidence.Add($rec) | Out-Null
            continue
        }

        $lines = $csv -split "`r?`n"
        if ($lines.Count -lt 2) {
            $rec.outcome = 'EMPTY_FILE'
            $rec.detail = 'file had no data rows'
            Write-Fail 'file contained no data rows'
            $evidence.Add($rec) | Out-Null
            continue
        }

        # Header names may be padded with spaces; normalise but keep the original for evidence.
        $rawCols = @($lines[0] -split ',')
        $cols = @($rawCols | ForEach-Object { $_.Trim() })
        $rec.headerColumns = $cols
        Write-Note "  header columns  : $($cols -join ', ')"

        $idx = @{}
        for ($i = 0; $i -lt $cols.Count; $i++) { $idx[$cols[$i]] = $i }

        $missing = @($RequiredColumns | Where-Object { -not $idx.ContainsKey($_) })
        if ($missing.Count -gt 0) {
            $rec.outcome = 'SCHEMA_MISMATCH'
            $rec.detail = "missing required column(s): $($missing -join ', ')"
            Write-Fail $rec.detail
            Write-Note '  Do NOT fall back to positional indexing. Report and treat as unresolved.'
            $evidence.Add($rec) | Out-Null
            continue
        }
        Write-Ok 'all required columns present (resolved by NAME, not position)'

        if ($idx.ContainsKey('ISIN')) {
            Write-Warn2 'this file DOES carry an ISIN column; identity can be cross-checked in-file'
        } else {
            Write-Note '  note: this file carries NO ISIN column, as expected. Identity for this'
            Write-Note '        comparison is established separately in B2-identity.'
        }

        # -- select the candidate INFY equity row ------------------------------------------
        # Selection is on SYMBOL, SERIES and the trade date in DATE1. The date is checked
        # because a stale or mis-served file is the failure mode that would silently pair the
        # wrong day's prices with this candle.
        $candidates = New-Object System.Collections.ArrayList
        for ($j = 1; $j -lt $lines.Count; $j++) {
            $line = $lines[$j]
            if ([string]::IsNullOrWhiteSpace($line)) { continue }
            $f = $line -split ','
            if ($f.Count -le $idx['DATE1']) { continue }
            if ($f[$idx['SYMBOL']].Trim() -ne 'INFY') { continue }
            if ($f[$idx['SERIES']].Trim() -ne 'EQ') { continue }
            $candidates.Add($f) | Out-Null
        }

        if ($candidates.Count -eq 0) {
            $rec.outcome = 'ROW_ABSENT'
            $rec.detail = 'no row with SYMBOL=INFY and SERIES=EQ'
            Write-Warn2 $rec.detail
            Write-Note 'UNRESOLVED for this date. This is NOT evidence that no trading occurred.'
            $evidence.Add($rec) | Out-Null
            continue
        }
        if ($candidates.Count -gt 1) {
            $rec.outcome = 'AMBIGUOUS'
            $rec.detail = "$($candidates.Count) INFY/EQ rows; refusing to choose"
            Write-Warn2 $rec.detail
            $evidence.Add($rec) | Out-Null
            continue
        }

        $hit = $candidates[0]
        $rec.matchedRow = ($hit -join ',')
        $dateSeen = $hit[$idx['DATE1']].Trim()
        Write-Note "  matched row     : $($rec.matchedRow)"
        Write-Note "  row DATE1       : $dateSeen   (expected trade date for $($c.IstDate))"

        # DATE1 is DD-Mon-YYYY in this file family. Normalise and require it to equal the IST
        # trading date of this candle. A mismatch means the file does not describe this day.
        $parsedDate = $null
        foreach ($fmt in @('dd-MMM-yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd')) {
            try {
                $parsedDate = [datetime]::ParseExact($dateSeen, $fmt, [System.Globalization.CultureInfo]::InvariantCulture)
                break
            } catch { }
        }
        if ($null -eq $parsedDate) {
            $rec.outcome = 'DATE_UNPARSEABLE'
            $rec.detail = "could not parse DATE1 '$dateSeen'"
            Write-Fail $rec.detail
            $evidence.Add($rec) | Out-Null
            continue
        }
        if ($parsedDate.ToString('yyyy-MM-dd') -ne $c.IstDate) {
            $rec.outcome = 'DATE_MISMATCH'
            $rec.detail = "row DATE1 is $($parsedDate.ToString('yyyy-MM-dd')), candle date is $($c.IstDate)"
            Write-Fail $rec.detail
            Write-Note 'The file does not describe this trading day. Unresolved.'
            $evidence.Add($rec) | Out-Null
            continue
        }
        Write-Ok "row DATE1 agrees with the candle IST date ($($c.IstDate))"

        # -- compare the five fields -------------------------------------------------------
        $nseO  = ConvertTo-InvariantDouble $hit[$idx['OPEN_PRICE']]
        $nseH  = ConvertTo-InvariantDouble $hit[$idx['HIGH_PRICE']]
        $nseL  = ConvertTo-InvariantDouble $hit[$idx['LOW_PRICE']]
        $nseC  = ConvertTo-InvariantDouble $hit[$idx['CLOSE_PRICE']]
        $nseV  = ConvertTo-NormalisedQuantity $hit[$idx['TTL_TRD_QNTY']]

        $rec.nseValues = [ordered]@{ open = $nseO; high = $nseH; low = $nseL; close = $nseC; volume = $nseV }
        $rec.dhanValues = [ordered]@{ open = $c.Open; high = $c.High; low = $c.Low; close = $c.Close; volume = [string]$c.Volume }

        Write-Note ''
        Write-Note (Format-Row 'field' 'NSE' 'DHAN' 'delta' 'result')
        $fields = @(
            @{ Name = 'open';  Nse = $nseO; Dhan = $c.Open },
            @{ Name = 'high';  Nse = $nseH; Dhan = $c.High },
            @{ Name = 'low';   Nse = $nseL; Dhan = $c.Low },
            @{ Name = 'close'; Nse = $nseC; Dhan = $c.Close }
        )
        $allMatch = $true
        foreach ($fl in $fields) {
            $delta = $fl.Nse - $fl.Dhan
            $match = [Math]::Abs($delta) -le $PriceTolerance
            if (-not $match) { $allMatch = $false }
            $rec.comparisons += [ordered]@{
                field = $fl.Name; nse = $fl.Nse; dhan = $fl.Dhan
                delta = [Math]::Round($delta, 6); tolerance = $PriceTolerance; match = $match
            }
            $mark = if ($match) { 'MATCH' } else { 'DIFFERS' }
            Write-Note (Format-Row $fl.Name $fl.Nse $fl.Dhan ([Math]::Round($delta, 4)) $mark)
        }

        $volMatch = ($nseV -eq [string]$c.Volume)
        if (-not $volMatch) { $allMatch = $false }
        $rec.comparisons += [ordered]@{
            field = 'volume'; nse = $nseV; dhan = [string]$c.Volume
            delta = $null; tolerance = 'exact'; match = $volMatch
        }
        Write-Note (Format-Row 'volume' $nseV ([string]$c.Volume) '' $(if ($volMatch) { 'MATCH' } else { 'DIFFERS' }))

        if ($allMatch) {
            $rec.outcome = 'MATCH'
            Write-Ok 'all five fields agree within the stated rules'
        } else {
            $rec.outcome = 'MISMATCH'
            Write-Warn2 'at least one field differs; report the exact values, do not reconcile them'
        }
        $evidence.Add($rec) | Out-Null
    }

    # -- B2 identity cross-check ------------------------------------------------------------
    Write-Head 'B2-identity'
    Write-Note 'The NSE bhavcopy row is selected on SYMBOL=INFY, SERIES=EQ. It carries no ISIN,'
    Write-Note 'so symbol/series alone cannot prove this is ISIN INE009A01021 on Dhan id 1594.'
    Write-Note 'The chain is therefore established from repository artefacts, link by link:'
    Write-Note ''
    Write-Note '  (a) NSE bhavcopy row      : SYMBOL=INFY, SERIES=EQ  [observed this run]'
    Write-Note '      -> NSE cash-equity symbol INFY in series EQ'
    Write-Note '  (b) Dhan scrip master     : NSE + SEM_SERIES=EQ + SEM_TRADING_SYMBOL=INFY'
    Write-Note '      -> SEM_SMST_SECURITY_ID'
    Write-Note '  (c) target-identity.json  : isin INE009A01021 + dhanSecurityId + series EQ'
    Write-Note '      -> the identity the attempt-3 request was scoped to'
    Write-Note ''
    $scripPath = Join-Path $Repo 'evidence\dhan-p7\source\api-scrip-master.csv'
    $idPath = Join-Path $Repo 'evidence\dhan-w17-e4\target-identity.json'
    $chainOk = $false
    if (-not (Test-Path -LiteralPath $scripPath)) {
        Write-Warn2 "scrip master not found: $scripPath"
    } elseif (-not (Test-Path -LiteralPath $idPath)) {
        Write-Warn2 "target identity not found: $idPath"
    } else {
        $ident = Get-Content -LiteralPath $idPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $tgt = Get-OptionalProperty $ident 'target'
        $wantIsin = [string] (Get-OptionalProperty $tgt 'isin')
        $wantId   = [string] (Get-OptionalProperty $tgt 'dhanSecurityId')
        $wantSeg  = [string] (Get-OptionalProperty $tgt 'exchangeSegment')
        $wantSer  = [string] (Get-OptionalProperty $tgt 'series')
        Write-Note "(c) target-identity: isin=$wantIsin dhanSecurityId=$wantId segment=$wantSeg series=$wantSer"

        $scrip = Get-Content -LiteralPath $scripPath -Encoding UTF8
        $hdr = $scrip[0] -split ','
        $si = @{}
        for ($i = 0; $i -lt $hdr.Count; $i++) { $si[$hdr[$i].Trim()] = $i }
        $needCols = @('SEM_EXM_EXCH_ID', 'SEM_SERIES', 'SEM_TRADING_SYMBOL', 'SEM_SMST_SECURITY_ID', 'SEM_EXCH_INSTRUMENT_TYPE')
        $missCols = @($needCols | Where-Object { -not $si.ContainsKey($_) })
        if ($missCols.Count -gt 0) {
            Write-Warn2 "scrip master missing column(s): $($missCols -join ', ')"
        } else {
            $hits = New-Object System.Collections.ArrayList
            for ($j = 1; $j -lt $scrip.Count; $j++) {
                $f = $scrip[$j] -split ','
                if ($f.Count -le $si['SEM_SMST_SECURITY_ID']) { continue }
                if ($f[$si['SEM_EXM_EXCH_ID']].Trim() -ne 'NSE') { continue }
                if ($f[$si['SEM_SERIES']].Trim() -ne $wantSer) { continue }
                if ($f[$si['SEM_TRADING_SYMBOL']].Trim() -ne 'INFY') { continue }
                $hits.Add($f) | Out-Null
            }
            if ($hits.Count -eq 1) {
                $h = $hits[0]
                $gotId = $h[$si['SEM_SMST_SECURITY_ID']].Trim()
                Write-Note "(b) scrip master   : NSE/$($wantSer)/INFY -> SEM_SMST_SECURITY_ID=$gotId"
                if ($gotId -eq $wantId) {
                    Write-Ok "IDENTITY CHAIN ESTABLISHED: NSE bhavcopy INFY/EQ -> Dhan securityId $gotId -> isin $wantIsin"
                    Write-Note '  Limit: the bhavcopy itself supplies no ISIN. This chain rests on the Dhan'
                    Write-Note '  scrip master mapping (b) plus the declared target identity (c). It does'
                    Write-Note '  not prove NSE and Dhan agree internally; it proves they were reconciled'
                    Write-Note '  to the same NSE symbol, series and security id.'
                    $chainOk = $true
                } else {
                    Write-Fail "security id mismatch: scrip master says $gotId, target identity says $wantId"
                }
            } elseif ($hits.Count -eq 0) {
                Write-Warn2 'no NSE/EQ/INFY row in the scrip master; identity chain broken'
            } else {
                Write-Warn2 "$($hits.Count) NSE/EQ/INFY rows in the scrip master; ambiguous, refusing to choose"
            }
        }
    }

    # -- summary ---------------------------------------------------------------------------
    Write-Note ''
    Write-Head 'B3-summary'
    foreach ($r in $evidence) {
        Write-Note ("  {0}  {1,-15} {2}" -f $r['istDate'], $r['outcome'], $r['detail'])
        if ($r['outcome'] -eq 'MATCH' -or $r['outcome'] -eq 'MISMATCH') {
            foreach ($cmp in $r['comparisons']) {
                Write-Note ("      {0,-7} nse={1,-14} dhan={2,-14} {3}" -f $cmp['field'], $cmp['nse'], $cmp['dhan'], $(if ($cmp['match']) { 'MATCH' } else { 'DIFFERS' }))
            }
        }
    }
    Write-Note ''
    $confirmed = @($evidence | Where-Object { $_['outcome'] -eq 'MATCH' -or $_['outcome'] -eq 'MISMATCH' })
    $matched = @($evidence | Where-Object { $_['outcome'] -eq 'MATCH' })
    Write-Note 'EVIDENCE CAPTURED THIS RUN (copy into the record):'
    foreach ($r in $evidence) {
        Write-Note "  $($r['istDate'])  url=$($r['sourceUrl'])"
        Write-Note "      retrievedAtUtc=$($r['retrievedAtUtc'])  httpStatus=$($r['httpStatus'])"
        Write-Note "      fileSha256=$($r['fileSha256'])  fileBytes=$($r['fileBytes'])"
        Write-Note "      columns=$($r['headerColumns'] -join '|')"
        Write-Note "      matchedRow=$($r['matchedRow'])"
    }
    Write-Note ''
    if ($confirmed.Count -eq 2 -and $matched.Count -eq 2 -and $chainOk) {
        Write-Ok 'BOTH dates confirmed: official NSE row found, date agrees, all five fields match, identity chain intact.'
        Write-Note 'C11 becomes MET for both dates. Re-grade through the governed calendar process;'
        Write-Note 'do not edit the calendar snapshot from this script.'
    } elseif ($confirmed.Count -ge 1) {
        Write-Warn2 "$($confirmed.Count) of 2 dates resolved. Do not generalise to the other."
        if (-not $chainOk) { Write-Warn2 'identity chain NOT established: even a MATCH is identity-unresolved.' }
    } else {
        Write-Warn2 'NEITHER date resolved from an official file in this run.'
        Write-Note 'C11 remains NOT_MET. Qualification stays withheld.'
        Write-Note 'An absent row or an access failure is UNRESOLVED, never evidence of no trading.'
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
