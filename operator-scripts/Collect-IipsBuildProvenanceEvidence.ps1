<#
.SYNOPSIS
    IPD Limitation C (running-process binding / publication) — read-only host
    evidence collector, INTERIM operator-attested tier.

.DESCRIPTION
    Authority: docs/integration/IIPS-W11-DEP1-CAPTURE-EVIDENCE-DISPOSITION-2026-11-13.md
    §5.3 ("Interim operator evidence ... Compare a digest of the compiled output
    the observed process was started from with a clean build of the recorded commit
    on the same host, and confirm the files were not modified after the process
    started. This binds on-disk artifacts, not the running process, and stays
    operator-attested.") and blocker 4.

    Steps (read-only):
      1. Locate the running IPD process (node.exe whose command line ends with
         dist\src\ipc\entrypoint.js); record its PID and start time.
      2. Derive the checkout root the process was started from and recompute the
         emitted-files digest over <root>\dist\src\**\*.js using the SAME algorithm
         as src/build/build_identity.ts.
      3. Compare that digest to the published dist\build-identity.json artifact
         (artifactDigestMatch).
      4. Confirm no emitted file was modified after the process started
         (noPostStartModification).
      5. Record the running checkout commit (git rev-parse HEAD) for comparison.

    HONESTY: bindsRunningProcess = false. This binds ON-DISK ARTIFACTS, not the
    running process. It is operator-attested, NOT cryptographic attestation and
    NOT the on-wire ipdBuildOnWire value (a gated contract minor version).

    Publication boundary: the output record contains the git commit, digests,
    process id/start ticks and pass/fail only. It NEVER publishes the endpoint/pipe
    name, checkout paths, owner or binding identifiers.

    Requires Windows PowerShell 5.1+ on the Windows host. Cannot run in the Linux
    Arena sandbox (no PowerShell runtime); host execution is the operator's step.

.PARAMETER IpdRoot
    IPD checkout root used to find the published build-identity.json artifact.

.PARAMETER CaptureId
    The capture id this evidence accompanies.

.PARAMETER OutDir
    Directory for the sanitized build-provenance-evidence.json.

.EXAMPLE
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Collect-IipsBuildProvenanceEvidence.ps1 `
      -IpdRoot 'H:\IIPS\iips-production-market-data' -CaptureId '<capture-id>' `
      -OutDir 'G:\IIPS-Evidence\limitation-b-c\<capture-id>'

.NOTES
    Exit codes: 0 = overall PASS; 3 = not closed; 1 = parameter/setup error.
    No host verification or publication confirmation is fabricated.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string] $CaptureId,
    [Parameter(Mandatory = $true)][string] $OutDir,
    [string] $IpdRoot = 'H:\IIPS\iips-production-market-data',
    [string] $IpdProcessMarker = 'dist\src\ipc\entrypoint.js',
    [string] $BuildIdentityFile = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$Schema = 'iips.ipd.build-provenance-evidence/v1'

if (-not $BuildIdentityFile) { $BuildIdentityFile = Join-Path $IpdRoot 'dist\build-identity.json' }

function Get-OrdinalSort([string[]] $lines) {
    $arr = [string[]] $lines
    [Array]::Sort($arr, [System.StringComparer]::Ordinal)
    return $arr
}

function Get-Sha256Hex([byte[]] $bytes) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return ([System.BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}

# --- 1. locate the running IPD process ----------------------------------------
$runPid = $null
$startTimeTicks = $null
$runRoot = $null
$processCount = 0
try {
    $procs = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -and ($_.CommandLine -like "*$IpdProcessMarker*") })
    $processCount = $procs.Count
    if ($processCount -eq 1) {
        $runPid = [int] $procs[0].ProcessId
        # Operator-verified correction (2026-12-04, capture fad04d28): Get-CimInstance
        # returns CreationDate already as a [DateTime]; only a legacy DMTF string needs
        # ManagementDateTimeConverter. Normalize the process start to UTC so the
        # comparison against file LastWriteTimeUtc is timezone-consistent (the previous
        # local-time comparison could mis-order across DST/timezone boundaries).
        $creation = $procs[0].CreationDate
        if ($creation -is [datetime]) { $startDate = $creation }
        else { $startDate = [System.Management.ManagementDateTimeConverter]::ToDateTime([string] $creation) }
        $startTimeTicks = $startDate.ToUniversalTime().Ticks
        # Operator-verified correction (2026-12-04): derive the checkout root from the
        # entrypoint.js ARGUMENT path, not the raw command-line prefix (which also
        # contains the quoted Node executable path). Match a drive/UNC path that ends
        # in the marker, anchored after a quote or whitespace and not crossing a quote,
        # then strip the '\dist\src\ipc\entrypoint.js' suffix to obtain the root.
        $cmd = $procs[0].CommandLine
        $escapedMarker = [regex]::Escape($IpdProcessMarker)
        $m = [regex]::Match($cmd, '(?<=["\s])(?:[A-Za-z]:\\|\\\\)[^"]*?' + $escapedMarker, 'IgnoreCase')
        if ($m.Success) {
            $entryPath = $m.Value
            $suffix = '\' + $IpdProcessMarker
            if ($entryPath.EndsWith($suffix, [System.StringComparison]::OrdinalIgnoreCase)) {
                $runRoot = $entryPath.Substring(0, $entryPath.Length - $suffix.Length).TrimEnd('\')
            }
        }
    }
} catch {
    $processCount = -1
}
if (-not $runRoot) { $runRoot = $IpdRoot }

# --- 2. recompute emitted-files digest over <runRoot>\dist\src\**\*.js ---------
$recomputedDigest = $null
$fileCount = 0
$noPostStartModification = 'UNDETERMINED'
$emittedDir = Join-Path $runRoot 'dist\src'
try {
    if (Test-Path -LiteralPath $emittedDir) {
        $files = @(Get-ChildItem -LiteralPath $emittedDir -Recurse -Filter '*.js' -File)
        $fileCount = $files.Count
        $lines = @()
        $latestWriteTicks = 0
        $rootPrefix = ($runRoot.TrimEnd('\') + '\')
        foreach ($f in $files) {
            $rel = $f.FullName
            if ($rel.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
                $rel = $rel.Substring($rootPrefix.Length)
            }
            $rel = $rel -replace '\\', '/'
            $hash = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
            $lines += ('{0}:{1}' -f $rel, $hash)
            # UTC file write time, compared against the UTC-normalized process start.
            if ($f.LastWriteTimeUtc.Ticks -gt $latestWriteTicks) { $latestWriteTicks = $f.LastWriteTimeUtc.Ticks }
        }
        $sorted = Get-OrdinalSort $lines
        $manifest = [string]::Join("`n", $sorted)
        $recomputedDigest = Get-Sha256Hex ([System.Text.Encoding]::UTF8.GetBytes($manifest))
        if ($null -ne $startTimeTicks) {
            if ($latestWriteTicks -le $startTimeTicks) { $noPostStartModification = 'PASS' }
            else { $noPostStartModification = 'FAIL' }
        }
    }
} catch {
    $recomputedDigest = $null
}

# --- 3. compare to the published build-identity artifact ----------------------
$buildIdentityDigest = $null
$buildIdentityCommit = $null
$artifactDigestMatch = 'UNDETERMINED'
try {
    if (Test-Path -LiteralPath $BuildIdentityFile) {
        $bi = Get-Content -LiteralPath $BuildIdentityFile -Raw | ConvertFrom-Json
        $buildIdentityDigest = $bi.emittedFilesDigest
        $buildIdentityCommit = $bi.sourceCommit
        if ($null -ne $recomputedDigest -and $null -ne $buildIdentityDigest) {
            if ($recomputedDigest -ceq $buildIdentityDigest) { $artifactDigestMatch = 'PASS' }
            else { $artifactDigestMatch = 'FAIL' }
        }
    }
} catch {
    $artifactDigestMatch = 'UNDETERMINED'
}

# --- 5. running checkout commit (for comparison; not the binding proof) -------
$observedCommit = $null
try {
    $g = & git -C $runRoot rev-parse HEAD 2>$null
    if ($LASTEXITCODE -eq 0 -and $g) { $observedCommit = ([string] $g).Trim() }
} catch {
    $observedCommit = $null
}

$processIdentified = ($processCount -eq 1 -and $null -ne $runPid)
$allPass = ($processIdentified -and $artifactDigestMatch -ceq 'PASS' -and $noPostStartModification -ceq 'PASS')
$overall = if ($allPass) { 'PASS' } else { 'NOT_CLOSED' }

$record = [ordered]@{
    schema                 = $Schema
    captureId              = $CaptureId
    observedAt             = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
    runningProcess         = [ordered]@{
        pid            = $runPid
        startTimeTicks = $startTimeTicks
        startTimeUtc   = $(if ($null -ne $startTimeTicks) { ([datetime]::new([long] $startTimeTicks, [System.DateTimeKind]::Utc)).ToString('yyyy-MM-ddTHH:mm:ss.fffZ') } else { $null })
        observedCommit = $observedCommit
    }
    buildIdentityCommit    = $buildIdentityCommit
    buildIdentityDigest    = $buildIdentityDigest
    recomputedArtifactDigest = $recomputedDigest
    fileCount              = $fileCount
    artifactDigestMatch    = $artifactDigestMatch
    noPostStartModification = $noPostStartModification
    operatorAttested       = $true
    bindsRunningProcess    = $false
    overall                = $overall
    note                   = 'Interim operator-attested binding of on-disk compiled artifacts, not the running process. Not cryptographic attestation and not on-wire ipdBuildOnWire. No endpoint name, path, owner or binding identifier is published.'
}

try {
    if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
    $outFile = Join-Path $OutDir 'build-provenance-evidence.json'
    ($record | ConvertTo-Json -Depth 8) | Set-Content -LiteralPath $outFile -Encoding UTF8
} catch {
    Write-Error ("could not write evidence record: {0}" -f $_)
    exit 1
}

Write-Host ("[build-provenance] overall={0} artifactDigestMatch={1} noPostStartModification={2}" -f $overall, $artifactDigestMatch, $noPostStartModification)
Write-Host ("  record: {0}" -f $outFile)
if ($allPass) { exit 0 } else { exit 3 }
