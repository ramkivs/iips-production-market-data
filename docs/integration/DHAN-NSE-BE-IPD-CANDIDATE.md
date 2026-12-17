# IPD: prepare the two NSE BE mapping candidates offline

## What this does

`operator-scripts/Prepare-IipsNseBeCandidate.mjs` reads the historical P7 manifest, your downloaded detailed Dhan master and a private selection of exactly two ISINs. It writes a **separate draft proposal**, not a P7 manifest. It does not change mappings, holdings, settings or services; it makes no network or price requests. The draft has no `records` array and is **not for loading into the daemon**.

For each selected ISIN the script requires one historical qualified NSE EQ mapping and one NSE cash-equity row in the detailed master, now BE with the same symbol and a different numeric provider ID. It checks for conflicting provider IDs in the baseline and between the two proposed mappings. If anything is ambiguous, it writes nothing. The draft records the SHA-256 of both input files. This comparison does not establish exchange listing status, the actual loaded daemon mapping, or the cause of the missing responses.

The inputs, selection and draft contain private identifiers. Keep them on your computer; do not attach them to chat or commit them. The tool prints only a generic success or error code. It works from the script file alone with Node.js 20 or later; it does not require building or installing IPD.

## Optional: prepare the private draft on Windows

The script in the shared workspace is **not automatically installed on your Windows computer**. First download `Prepare-IipsNseBeCandidate.mjs` to your computer. Have available the path to your existing `qualification-manifest.json`, the path to the downloaded **detailed** Dhan CSV, and the two affected ISINs from your previous local check.

The following PowerShell prompts read those values **locally**. They do not send them to this conversation. The commands create a new uniquely named directory under your Windows local app-data directory and do not overwrite existing files.

```powershell
$ErrorActionPreference = 'Stop'
$node = (Get-Command node -ErrorAction Stop).Source
$tool = (Read-Host 'Full path to downloaded Prepare-IipsNseBeCandidate.mjs').Trim().Trim('"')
$baseline = (Read-Host 'Full path to existing P7 qualification-manifest.json').Trim().Trim('"')
$master = (Read-Host 'Full path to downloaded detailed Dhan master CSV').Trim().Trim('"')
$firstIsin = (Read-Host 'First affected ISIN (local only)').Trim()
$secondIsin = (Read-Host 'Second affected ISIN (local only)').Trim()
if (-not (Test-Path -LiteralPath $tool -PathType Leaf)) { throw 'Script file not found.' }
if (-not (Test-Path -LiteralPath $baseline -PathType Leaf)) { throw 'P7 manifest not found.' }
if (-not (Test-Path -LiteralPath $master -PathType Leaf)) { throw 'Detailed master not found.' }
$privateDir = Join-Path $env:LOCALAPPDATA ('IIPS-NSE-BE-candidate-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $privateDir -ErrorAction Stop | Out-Null
$selection = Join-Path $privateDir 'selection.json'
$config = Join-Path $privateDir 'config.json'
$output = Join-Path $privateDir 'candidate.json'
@{ isins = @($firstIsin, $secondIsin) } | ConvertTo-Json -Compress | Set-Content -LiteralPath $selection -Encoding UTF8
@{ baseline = $baseline; selection = $selection; master = $master; output = $output } | ConvertTo-Json -Compress | Set-Content -LiteralPath $config -Encoding UTF8
& $node $tool $config
if ($LASTEXITCODE -ne 0) { throw 'No candidate was written. Share only the generic error code, not the paths or identifiers.' }
'Private candidate created. It has not been installed or used for a valuation.'
```

The files remain in `$privateDir` on your computer. You can tell us whether the script reported success or provide its **generic error code only**. Do not share the JSON or the paths. A success means only that the two local comparisons matched; it is not a successful valuation or proof of the cause.

## Next step after a successful draft

The IPD daemon still needs an appropriate mapping update, and IRR must send the correct series. Those are separate from making this draft. We will confirm the current listing and identify what the daemon uses before deciding how to apply an update. Do not replace the historical manifest, restart a service, request a quote or run a valuation merely because this draft was created.

## Offline verification

The candidate generator passed six synthetic tests covering two proposals, malformed and ambiguous input, wrong series/symbol, provider-ID conflicts, no-overwrite and private console output. Its CSV parser also read the retained historical master offline; fictional targets were absent as expected. The recent Windows master was not available in this workspace and has not been run through this tool.
