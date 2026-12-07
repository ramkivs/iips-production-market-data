#Requires -Version 5.1
<#
.SYNOPSIS
  W12 Order 8 - strictly read-only, fail-closed local IRR preflight (65-holding identity handoff).
.DESCRIPTION
  Zero filesystem writes, zero temp files, zero installs, zero git mutations, no --execute,
  no --report, TSX_DISABLE_CACHE=1 / --no-cache. Leaves result in $global:W12Order8IrrPreflight.
  Exit codes: 0 = PASS | 1 = FAIL | 2 = BLOCKED-PRECONDITION.
#>
[CmdletBinding()]
param(
  [string] $IrrRoot = 'C:\tmp\iips-review-recovered',
  [string] $IpdRoot = 'H:\IIPS\iips-production-market-data',
  [string] $HandoffRelativePath = 'evidence\integration\w12-order8-identity-handoff-2026-12-06\identity',
  [string] $DataRoot = 'C:\iips-data',
  [string] $AsOf = '2026-12-06',
  [string] $ExpectedIrrBranch = 'arena/89059f91-iips-review-recovered',
  [string] $ExpectedIrrCommit = '639f4a4f593e371f1f77760f8e999e8918bd7532',
  [string] $ExpectedIpdCommit = 'd3ed592e4fc74a15e77275f5a1703bc90b754aee',
  [string] $ExpectedManifestSha256 = 'e5c81b47079c203cbbd31c91d3f9479e4708c82980cb894dc500660d7d317c12',
  [string] $NodeExe = 'node',
  [string] $GitExe = 'git',
  [ValidateRange(10, 600)][int] $TimeoutSeconds = 120
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:Checks = New-Object System.Collections.ArrayList
$script:PreconditionBlocked = $false
$script:Result = 'FAIL'
$script:ExitCode = 1
$script:CliExitCode = $null; $script:CliStdout = ''; $script:CliStderr = ''
$script:ProbeExitCode = $null; $script:ProbeStdout = ''; $script:ProbeStderr = ''; $script:ProbeResult = $null
$script:Layer1Digests = @{}; $script:ManifestDigests = @{}

function Select-Text([bool]$Cond, [string]$WhenTrue, [string]$WhenFalse) {
  if ($Cond) { return $WhenTrue }
  return $WhenFalse
}

function Show-Val($Value, [string]$Fallback) {
  if ($null -eq $Value) { return $Fallback }
  $s = [string]$Value
  if ($s -eq '') { return $Fallback }
  return $s
}

function Add-Check([string]$Id, [bool]$Ok, [string]$Detail, [string]$Class = 'check') {
  [void]$script:Checks.Add([pscustomobject]@{ Id = $Id; Ok = $Ok; Class = $Class; Detail = $Detail })
  $mark = Select-Text $Ok 'PASS' 'FAIL'
  if ($Class -eq 'info') { $mark = 'INFO' }
  if ($Class -eq 'precondition' -and (-not $Ok)) { $mark = 'BLOCK'; $script:PreconditionBlocked = $true }
  Write-Host ('  [{0}] {1}' -f $mark, $Id)
  Write-Host ('         {0}' -f $Detail)
}

function Write-Section([string]$Title) {
  Write-Host ''
  Write-Host ('--- {0} ---' -f $Title)
}

function Get-Prop($Obj, [string]$Name) {
  if ($null -eq $Obj) { return $null }
  $m = @($Obj.PSObject.Properties.Match($Name))
  if ($m.Count -eq 0) { return $null }
  return $m[0].Value
}

function Get-Sha256([string]$Path) {
  return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Get-ByteFlags([string]$Path) {
  $b = [System.IO.File]::ReadAllBytes($Path)
  $bom = ($b.Length -ge 3 -and $b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF)
  $crlf = $false
  for ($i = 0; $i -lt ($b.Length - 1); $i++) {
    if ($b[$i] -eq 0x0D -and $b[$i + 1] -eq 0x0A) { $crlf = $true; break }
  }
  return [pscustomobject]@{ Length = [int64]$b.Length; HasBom = $bom; HasCrlf = $crlf }
}

function Norm-Path([string]$Path) {
  if ([string]::IsNullOrWhiteSpace($Path)) { return '' }
  $full = $Path
  try { $full = [System.IO.Path]::GetFullPath($Path) }
  catch { $full = $Path }
  return $full.Replace('/', '\').TrimEnd('\').ToLowerInvariant()
}

function Quote-Arg([string]$Value) {
  if ($Value -eq '') { return '""' }
  if ($Value -match '^[A-Za-z0-9_.:=\\/-]+$') { return $Value }
  return ('"{0}"' -f (($Value -replace '(\\*)"', '$1$1\"') -replace '(\\+)$', '$1$1'))
}

function Invoke-BoundedProcess {
  param(
    [string]$FilePath, [string[]]$ArgumentList, [string]$WorkingDirectory, [int]$TimeoutMs,
    [string]$StdinText = '', [bool]$UseStdin = $false, [hashtable]$Env = $null
  )
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $FilePath
  $psi.Arguments = (@($ArgumentList | ForEach-Object { Quote-Arg $_ }) -join ' ')
  $psi.WorkingDirectory = $WorkingDirectory
  $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.RedirectStandardInput = $UseStdin
  $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
  $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
  if ($null -ne $Env) {
    foreach ($k in @($Env.Keys)) { $psi.EnvironmentVariables[[string]$k] = [string]$Env[$k] }
  }
  $child = New-Object System.Diagnostics.Process; $child.StartInfo = $psi
  $res = [pscustomobject]@{ ExitCode = -1; Stdout = ''; Stderr = ''; TimedOut = $false; Error = '' }
  try {
    $null = $child.Start()
    $outT = $child.StandardOutput.ReadToEndAsync()
    $errT = $child.StandardError.ReadToEndAsync()
    if ($UseStdin) { $child.StandardInput.Write($StdinText); $child.StandardInput.Flush(); $child.StandardInput.Close() }
    $done = $child.WaitForExit($TimeoutMs)
    if (-not $done) {
      try { $child.Kill() }
      catch { $null = $_ }
      $res.TimedOut = $true; $res.Error = ('timed out after {0} ms' -f $TimeoutMs)
    }
    if ($done) {
      if ($outT.Wait(5000)) { $res.Stdout = [string]$outT.GetAwaiter().GetResult() }
      if ($errT.Wait(5000)) { $res.Stderr = [string]$errT.GetAwaiter().GetResult() }
      $res.ExitCode = [int]$child.ExitCode
    }
  }
  catch { $res.ExitCode = -1; $res.Error = $_.Exception.Message }
  try { $child.Dispose() }
  catch { $null = $_ }
  return $res
}

function Get-TargetSnapshot([string]$TargetDir) {
  $exists = Test-Path -LiteralPath $TargetDir -PathType Container
  $stg = Test-Path -LiteralPath ($TargetDir + '.iips-staging')
  $prev = Test-Path -LiteralPath ($TargetDir + '.iips-previous')
  $items = New-Object System.Collections.ArrayList
  if ($exists) {
    foreach ($e in @(Get-ChildItem -LiteralPath $TargetDir -Force | Sort-Object Name)) {
      if ($e.PSIsContainer) { [void]$items.Add('DIR|' + $e.Name) }
      if (-not $e.PSIsContainer) { [void]$items.Add(('FILE|{0}|{1}|{2}' -f $e.Name, $e.Length, (Get-Sha256 $e.FullName))) }
    }
  }
  return [pscustomobject]@{
    Exists = $exists; StagingMarker = $stg; PreviousMarker = $prev; FileCount = @($items).Count
    Signature = ('exists={0};staging={1};previous={2};items={3}' -f $exists, $stg, $prev, (@($items) -join ','))
  }
}

function Get-MachineBlock([string[]]$Lines) {
  $start = -1
  for ($i = 0; $i -lt $Lines.Count; $i++) {
    if ($Lines[$i] -ceq '--- machine-readable ---') { $start = $i + 1 }
  }
  if ($start -lt 0 -or $start -ge $Lines.Count) { return @() }
  return @($Lines[$start..($Lines.Count - 1)])
}

function Get-MachineLines([string[]]$Lines, [string]$Key) {
  $pat = '^' + [regex]::Escape($Key) + '\s'
  return @($Lines | Where-Object { $_ -cmatch $pat })
}

function Get-MachineVal([string[]]$Lines, [string]$Key) {
  $found = @(Get-MachineLines $Lines $Key)
  if ($found.Count -eq 0) { return '' }
  return ($found[0] -creplace ('^' + [regex]::Escape($Key) + '\s+'), '')
}

function Assert-Resolution {
  param([string]$Id, $Res, [string]$ExpState, [string]$ExpBasis, $ExpListing, $ExpVariant, $ExpFailure)
  $st = Get-Prop $Res 'state'; $ba = Get-Prop $Res 'resolutionBasis'
  $li = Get-Prop $Res 'listingId'; $sv = Get-Prop $Res 'seriesVariantUsed'
  $hk = [bool](Get-Prop $Res 'hasSeriesVariantUsedKey'); $fr = Get-Prop $Res 'failureReason'
  $svOk = (($null -eq $ExpVariant) -and ($null -eq $sv)) -or (($null -ne $ExpVariant) -and ([string]$sv -ceq [string]$ExpVariant))
  $baOk = ($ExpBasis -eq '') -or ([string]$ba -ceq $ExpBasis)
  $liOk = ($null -eq $ExpListing) -or ([string]$li -ceq [string]$ExpListing)
  $frOk = (($null -eq $ExpFailure) -and ($null -eq $fr)) -or (($null -ne $ExpFailure) -and ([string]$fr -ceq [string]$ExpFailure))
  $ok = ($null -ne $Res) -and ([string]$st -ceq $ExpState) -and $baOk -and $liOk -and $hk -and $svOk -and $frOk
  Add-Check $Id $ok ('state={0} basis={1} listingId={2} seriesVariantUsed={3} failure={4}' -f (Show-Val $st 'null'), (Show-Val $ba 'null'), (Show-Val $li 'null'), (Show-Val $sv 'null'), (Show-Val $fr 'none'))
}

try {
  $timeoutMs = $TimeoutSeconds * 1000
  $reqFiles = @('eligible-roster.json', 'listing-map.json', 'corporate-actions.json')

  Write-Host ''
  Write-Host '=============================================================================='
  Write-Host '  W12 Order 8 - Local IRR Identity Provisioning Preflight (READ-ONLY)'
  Write-Host '=============================================================================='
  Write-Host ('  PowerShell : {0} ({1})' -f $PSVersionTable.PSVersion, $PSVersionTable.PSEdition)
  Write-Host ('  Started    : {0}' -f (Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK'))
  Write-Host ('  IRR / IPD  : {0}  |  {1}' -f $IrrRoot, $IpdRoot)
  Write-Host ('  Handoff    : {0}' -f $HandoffRelativePath)
  Write-Host ('  Data / AsOf: {0}  |  {1}' -f $DataRoot, $AsOf)

  # 0. Arguments, toolchain & governed target guard
  Write-Section '0. Arguments, Toolchain & Governed Target Guard'

  $asOfOk = ($AsOf -cmatch '^\d{4}-\d{2}-\d{2}$')
  if ($asOfOk) {
    try { $asOfOk = ([datetime]::ParseExact($AsOf, 'yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture).ToString('yyyy-MM-dd') -ceq $AsOf) }
    catch { $asOfOk = $false }
  }
  Add-Check 'arg-as-of-valid' $asOfOk ('-AsOf="{0}" (YYYY-MM-DD)' -f $AsOf) 'precondition'

  $handoffRelNorm = $HandoffRelativePath.Replace('/', '\').TrimEnd('\')
  $relOk = ((Split-Path -Leaf $handoffRelNorm).ToLowerInvariant() -ceq 'identity') -and (-not [System.IO.Path]::IsPathRooted($handoffRelNorm))
  Add-Check 'arg-handoff-rel-shape' $relOk ('-HandoffRelativePath="{0}" (relative, ends in \identity)' -f $HandoffRelativePath) 'precondition'

  $irrExists = Test-Path -LiteralPath $IrrRoot -PathType Container
  $ipdExists = Test-Path -LiteralPath $IpdRoot -PathType Container
  Add-Check 'irr-root-exists' $irrExists $IrrRoot 'precondition'
  Add-Check 'ipd-root-exists' $ipdExists $IpdRoot 'precondition'

  $gitPath = ''; $gitOk = $false
  try { $gitPath = (Get-Command -Name $GitExe -ErrorAction Stop).Source; $gitOk = $true }
  catch { $gitOk = $false }
  Add-Check 'git-available' $gitOk (Select-Text $gitOk $gitPath ('missing "' + $GitExe + '" on PATH')) 'precondition'

  $nodePath = ''; $nodeVer = ''; $nodeOk = $false
  try {
    $nodePath = (Get-Command -Name $NodeExe -ErrorAction Stop).Source
    $vr = Invoke-BoundedProcess $nodePath @('--version') $PWD.Path 15000
    if ($vr.ExitCode -eq 0) { $nodeVer = $vr.Stdout.Trim(); $nodeOk = $true }
  }
  catch { $nodeOk = $false }
  Add-Check 'node-available' $nodeOk (Select-Text $nodeOk ($nodePath + ' (' + $nodeVer + ')') ('missing "' + $NodeExe + '" on PATH')) 'precondition'

  $platformDir = Join-Path $IrrRoot 'iips-platform'
  $cliScript   = Join-Path $platformDir 'src\investment\cli\provision-identity.ts'
  $sourcesTs   = Join-Path $platformDir 'src\investment\identity\sources.ts'
  $resolverTs  = Join-Path $platformDir 'src\investment\identity\resolver.ts'
  $typesTs     = Join-Path $platformDir 'src\investment\identity\types.ts'
  $tsxCli      = Join-Path $platformDir 'node_modules\tsx\dist\cli.mjs'
  $tsxCjs      = Join-Path $platformDir 'node_modules\tsx\dist\cjs\index.cjs'

  $cliOk = Test-Path -LiteralPath $cliScript -PathType Leaf
  $srcOk = Test-Path -LiteralPath $sourcesTs -PathType Leaf
  $resOk = Test-Path -LiteralPath $resolverTs -PathType Leaf
  $typOk = Test-Path -LiteralPath $typesTs -PathType Leaf
  $tsxCliOk = Test-Path -LiteralPath $tsxCli -PathType Leaf
  $tsxCjsOk = Test-Path -LiteralPath $tsxCjs -PathType Leaf

  Add-Check 'irr-provision-cli-present' $cliOk $cliScript 'precondition'
  Add-Check 'irr-sources-ts-present' $srcOk $sourcesTs 'precondition'
  Add-Check 'irr-resolver-ts-present' $resOk $resolverTs 'precondition'
  Add-Check 'irr-types-ts-present' $typOk $typesTs 'precondition'
  Add-Check 'irr-tsx-cli-present' $tsxCliOk ($tsxCli + ' (if absent: run "npm ci" in iips-platform)') 'precondition'
  Add-Check 'irr-tsx-cjs-present' $tsxCjsOk ($tsxCjs + ' (CJS register hook; zero temp files)') 'precondition'

  $targetDir = Join-Path (Join-Path $DataRoot 'investment') 'identity'
  $tSlash = $targetDir.Replace('\', '/').TrimEnd('/').ToLowerInvariant()
  $targetOk = $tSlash.EndsWith('/investment/identity') -and (-not $tSlash.Contains('/iips/')) -and (-not $tSlash.EndsWith('/investment/dataset'))
  Add-Check 'target-is-governed-identity-dir' $targetOk ($targetDir + ' (read-only; never written)') 'precondition'

  $targetBefore = Get-TargetSnapshot $targetDir
  Add-Check 'target-existing-state' $true ('exists={0} entries={1} staging={2} previous={3}' -f $targetBefore.Exists, $targetBefore.FileCount, $targetBefore.StagingMarker, $targetBefore.PreviousMarker) 'info'
  Add-Check 'no-preexisting-publication-markers' (-not ($targetBefore.StagingMarker -or $targetBefore.PreviousMarker)) ('staging={0} previous={1}' -f $targetBefore.StagingMarker, $targetBefore.PreviousMarker)

  # 1. Verify IRR branch, commit & seriesVariants validator
  Write-Section '1. IRR Branch, Commit & seriesVariants Validator'

  if ($irrExists -and $gitOk) {
    $brRun = Invoke-BoundedProcess $gitPath @('-C', $IrrRoot, 'rev-parse', '--abbrev-ref', 'HEAD') $IrrRoot 15000
    $irrBranch = $brRun.Stdout.Trim()
    Add-Check 'irr-branch-matches' (($brRun.ExitCode -eq 0) -and ($irrBranch -ceq $ExpectedIrrBranch)) ('observed="{0}" expected="{1}" (main ignores seriesVariants)' -f (Show-Val $irrBranch '<err>'), $ExpectedIrrBranch)

    $hdRun = Invoke-BoundedProcess $gitPath @('-C', $IrrRoot, 'rev-parse', 'HEAD') $IrrRoot 15000
    $irrCommit = $hdRun.Stdout.Trim()
    Add-Check 'irr-commit-matches' (($hdRun.ExitCode -eq 0) -and ($irrCommit -ceq $ExpectedIrrCommit)) ('observed={0} expected={1}' -f (Show-Val $irrCommit '<err>'), $ExpectedIrrCommit)

    $idSt = Invoke-BoundedProcess $gitPath @('-C', $IrrRoot, 'status', '--porcelain', '--', 'iips-platform/src/investment/identity', 'iips-platform/src/investment/cli/provision-identity.ts') $IrrRoot 15000
    $idDirty = $idSt.Stdout.Trim()
    Add-Check 'irr-identity-code-clean' (($idSt.ExitCode -eq 0) -and ($idDirty -eq '')) (Select-Text ($idDirty -eq '') 'clean under investment/identity and cli/provision-identity.ts' ('modified: ' + ($idDirty -replace "`r?`n", '; ')))

    $allSt = Invoke-BoundedProcess $gitPath @('-C', $IrrRoot, 'status', '--porcelain') $IrrRoot 15000
    $dirtyN = @($allSt.Stdout -split "`r?`n" | Where-Object { $_.Trim() -ne '' }).Count
    Add-Check 'irr-worktree-overall' $true ('porcelain entries=' + $dirtyN) 'info'

    $hSrc = Invoke-BoundedProcess $gitPath @('-C', $IrrRoot, 'show', 'HEAD:iips-platform/src/investment/identity/sources.ts') $IrrRoot 15000
    $hSrcOk = ($hSrc.ExitCode -eq 0) -and ($hSrc.Stdout -cmatch 'INVALID_SERIES_VARIANTS') -and ($hSrc.Stdout -cmatch 'record\.seriesVariants') -and ($hSrc.Stdout -cmatch 'seriesVariants\s*=\s*cleaned')
    Add-Check 'irr-head-has-series-variants-validator' $hSrcOk 'HEAD:sources.ts carries INVALID_SERIES_VARIANTS validator'

    $hRes = Invoke-BoundedProcess $gitPath @('-C', $IrrRoot, 'show', 'HEAD:iips-platform/src/investment/identity/resolver.ts') $IrrRoot 15000
    $hResOk = ($hRes.ExitCode -eq 0) -and ($hRes.Stdout -cmatch 'declaredVariantCandidates') -and ($hRes.Stdout -cmatch 'seriesVariantUsed')
    Add-Check 'irr-head-has-series-variant-resolver' $hResOk 'HEAD:resolver.ts carries declaredVariantCandidates and seriesVariantUsed'
  }
  if ($srcOk) {
    $t = Get-Content -LiteralPath $sourcesTs -Raw -Encoding UTF8
    Add-Check 'irr-worktree-sources-validator' (($t -cmatch 'INVALID_SERIES_VARIANTS') -and ($t -cmatch 'record\.seriesVariants') -and ($t -cmatch 'seriesVariants\s*=\s*cleaned')) 'working-tree sources.ts validates seriesVariants'
  }
  if ($resOk) {
    $t = Get-Content -LiteralPath $resolverTs -Raw -Encoding UTF8
    Add-Check 'irr-worktree-resolver-support' (($t -cmatch 'declaredVariantCandidates') -and ($t -cmatch 'seriesVariantUsed')) 'working-tree resolver.ts emits seriesVariantUsed'
  }
  if ($typOk) {
    $t = Get-Content -LiteralPath $typesTs -Raw -Encoding UTF8
    Add-Check 'irr-worktree-types-fields' (($t -cmatch 'seriesVariants\?\s*:\s*readonly\s+string\[\]') -and ($t -cmatch 'seriesVariantUsed\s*:\s*string\s*\|\s*null')) 'working-tree types.ts declares seriesVariants and seriesVariantUsed'
  }

  # 2. Verify IPD commit & all three handoff file hashes against manifest.json
  Write-Section '2. IPD Commit & Handoff Manifest / SHA-256 Integrity'

  $handoffDir = Join-Path $IpdRoot $handoffRelNorm
  $handoffRoot = Split-Path -Parent $handoffDir
  $handoffRootGit = (Split-Path -Parent $handoffRelNorm).Replace('\', '/')
  $manifestPath = Join-Path $handoffRoot 'manifest.json'

  $hDirOk = Test-Path -LiteralPath $handoffDir -PathType Container
  $mfExists = Test-Path -LiteralPath $manifestPath -PathType Leaf
  Add-Check 'handoff-identity-dir-exists' $hDirOk $handoffDir 'precondition'
  Add-Check 'handoff-manifest-exists' $mfExists $manifestPath 'precondition'

  if ($ipdExists -and $gitOk) {
    $ib = Invoke-BoundedProcess $gitPath @('-C', $IpdRoot, 'rev-parse', '--abbrev-ref', 'HEAD') $IpdRoot 15000
    Add-Check 'ipd-branch' $true ('observed="' + (Show-Val $ib.Stdout.Trim() '<err>') + '"') 'info'

    $ih = Invoke-BoundedProcess $gitPath @('-C', $IpdRoot, 'rev-parse', 'HEAD') $IpdRoot 15000
    $ipdCommit = $ih.Stdout.Trim()
    Add-Check 'ipd-commit-matches' (($ih.ExitCode -eq 0) -and ($ipdCommit -ceq $ExpectedIpdCommit)) ('observed={0} expected={1}' -f (Show-Val $ipdCommit '<err>'), $ExpectedIpdCommit)

    $is = Invoke-BoundedProcess $gitPath @('-C', $IpdRoot, 'status', '--porcelain', '--', $handoffRootGit) $IpdRoot 15000
    $iDirty = $is.Stdout.Trim()
    Add-Check 'ipd-handoff-dir-clean' (($is.ExitCode -eq 0) -and ($iDirty -eq '')) (Select-Text ($iDirty -eq '') ('clean under ' + $handoffRootGit) ('modified: ' + ($iDirty -replace "`r?`n", '; ')))
  }

  $manifest = $null
  if ($mfExists) {
    $mSha = Get-Sha256 $manifestPath; $mFl = Get-ByteFlags $manifestPath
    $mHint = Select-Text $mFl.HasCrlf ' [CRLF detected; expected LF]' ''
    if ($ExpectedManifestSha256 -ne '') {
      Add-Check 'handoff-manifest-sha256-pin' ($mSha -ceq $ExpectedManifestSha256.ToLowerInvariant()) ('observed={0} ({1} B) expected={2}{3}' -f $mSha, $mFl.Length, $ExpectedManifestSha256.ToLowerInvariant(), $mHint)
    }
    try {
      $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
      Add-Check 'handoff-manifest-json-valid' ($null -ne $manifest) $manifestPath
    }
    catch { Add-Check 'handoff-manifest-json-valid' $false ('JSON parse error: ' + $_.Exception.Message); $manifest = $null }
  }

  if ($null -ne $manifest) {
    $ms = [string](Get-Prop $manifest 'schemaVersion'); $mm = [string](Get-Prop $manifest 'mappingVersion')
    $md = [string](Get-Prop $manifest 'deliveryScope'); $mcRaw = Get-Prop $manifest 'holdingCount'
    [int]$mcInt = 0; $mcOk = ($null -ne $mcRaw) -and [int]::TryParse([string]$mcRaw, [ref]$mcInt)
    $mPropC = [string](Get-Prop (Get-Prop $manifest 'irrProposalReference') 'commit')
    Add-Check 'manifest-metadata-contract' (($ms -ceq 'IPD_W12_ORDER8_IDENTITY_HANDOFF_MANIFEST_V1') -and ($mm -ceq 'IPD-IRR-IDENTITY-EXPORT-MAPPING-2') -and ($md -ceq 'PORTFOLIO_SUBSET') -and $mcOk -and ($mcInt -eq 65)) ('schema={0} mapping={1} scope={2} holdingCount={3}' -f $ms, $mm, $md, (Show-Val $mcRaw 'null'))
    Add-Check 'manifest-irr-proposal-commit' ($mPropC -ceq $ExpectedIrrCommit) ('observed={0} expected={1}' -f (Show-Val $mPropC 'null'), $ExpectedIrrCommit)

    $hfObj = Get-Prop $manifest 'handoffFiles'
    $actKeys = @()
    if ($null -ne $hfObj) { $actKeys = @($hfObj.PSObject.Properties | ForEach-Object { $_.Name } | Sort-Object) }
    $expKeys = @('identity/corporate-actions.json', 'identity/eligible-roster.json', 'identity/listing-map.json')
    Add-Check 'manifest-handoff-file-keys-exact' (($actKeys -join ',') -ceq ($expKeys -join ',')) ('keys=[' + ($actKeys -join ', ') + ']')

    foreach ($fn in $reqFiles) {
      $me = Get-Prop $hfObj ('identity/' + $fn); $fp = Join-Path $handoffDir $fn
      if (-not (Test-Path -LiteralPath $fp -PathType Leaf)) { Add-Check ('handoff-file ' + $fn) $false ('MISSING: ' + $fp) 'precondition'; continue }
      $fl = Get-ByteFlags $fp; $sha = Get-Sha256 $fp
      $script:Layer1Digests[$fn] = [pscustomobject]@{ Path = $fp; PathKey = (Norm-Path $fp); Bytes = $fl.Length; Sha256 = $sha }
      if ($null -eq $me) { Add-Check ('handoff-file ' + $fn) $false 'missing entry in manifest.handoffFiles'; continue }
      $eSha = ([string](Get-Prop $me 'sha256')).ToLowerInvariant()
      [int64]$eLen = 0; $eLenOk = [int64]::TryParse([string](Get-Prop $me 'byteLength'), [ref]$eLen)
      $script:ManifestDigests[$fn] = [pscustomobject]@{ Bytes = $eLen; Sha256 = $eSha }
      $hint = (Select-Text $fl.HasBom ' [UTF-8 BOM]' '') + (Select-Text $fl.HasCrlf ' [CRLF; expected LF]' '')
      Add-Check ('handoff-file ' + $fn) ($eLenOk -and ($sha -ceq $eSha) -and ($fl.Length -eq $eLen) -and (-not $fl.HasBom)) ('bytes={0}/{1} sha256={2} manifest={3}{4}' -f $fl.Length, $eLen, $sha, $eSha, $hint)
    }

    $mIn = Get-Prop $manifest 'inputs'
    $comps = @(
      @{ Id = 'companion-provisioning-report'; Obj = (Get-Prop $manifest 'provisioningReport') },
      @{ Id = 'companion-scope-65-isins'; Obj = (Get-Prop $mIn 'scopeIsins') },
      @{ Id = 'companion-listing-variant-supplement'; Obj = (Get-Prop $mIn 'listingVariantSupplement') }
    )
    foreach ($sp in $comps) {
      $rp = [string](Get-Prop $sp.Obj 'path')
      if ($null -eq $sp.Obj -or [string]::IsNullOrWhiteSpace($rp)) { Add-Check $sp.Id $false 'missing in manifest.json'; continue }
      $eSha = ([string](Get-Prop $sp.Obj 'sha256')).ToLowerInvariant()
      [int64]$eLen = 0; $eLenOk = [int64]::TryParse([string](Get-Prop $sp.Obj 'byteLength'), [ref]$eLen)
      $ap = Join-Path $IpdRoot ($rp -replace '/', '\')
      if (-not (Test-Path -LiteralPath $ap -PathType Leaf)) { Add-Check $sp.Id $false ('MISSING: ' + $ap); continue }
      $cf = Get-ByteFlags $ap; $cs = Get-Sha256 $ap
      Add-Check $sp.Id ($eLenOk -and ($cs -ceq $eSha) -and ($cf.Length -eq $eLen)) ('{0} bytes={1}/{2} sha256={3}' -f $rp, $cf.Length, $eLen, $cs)
    }
  }

  $allThree = $hDirOk
  foreach ($fn in $reqFiles) {
    $fp = Join-Path $handoffDir $fn; $ex = Test-Path -LiteralPath $fp -PathType Leaf
    if (-not $ex) { $allThree = $false }
    if ($ex -and (-not $script:Layer1Digests.ContainsKey($fn))) {
      $fl = Get-ByteFlags $fp
      $script:Layer1Digests[$fn] = [pscustomobject]@{ Path = $fp; PathKey = (Norm-Path $fp); Bytes = $fl.Length; Sha256 = (Get-Sha256 $fp) }
    }
  }
  if ($hDirOk) {
    $df = @(Get-ChildItem -LiteralPath $handoffDir -File | ForEach-Object { $_.Name } | Sort-Object)
    Add-Check 'handoff-dir-holds-exactly-three-files' (($df -join ',') -ceq ((@($reqFiles | Sort-Object)) -join ',')) ('found=[' + ($df -join ', ') + ']')
  }

  # 3. Invoke existing IRR provision-identity.ts --preflight CLI
  Write-Section '3. IRR provision-identity.ts --preflight & Digest / Count Cross-Check'

  $canCli = $nodeOk -and $irrExists -and $cliOk -and $tsxCliOk -and $allThree -and $asOfOk -and $targetOk
  if (-not $canCli) { Add-Check 'cli-executed' $false 'skipped due to failed precondition(s) above' 'precondition' }

  if ($canCli) {
    $cliArgs = @($tsxCli, '--no-cache', $cliScript, '--preflight', '--source', $handoffDir, '--data-root', $DataRoot, '--as-of', $AsOf)
    Write-Host ('  Invoking: {0} {1}' -f $nodePath, (@($cliArgs | ForEach-Object { Quote-Arg $_ }) -join ' '))
    $cr = Invoke-BoundedProcess $nodePath $cliArgs $IrrRoot $timeoutMs '' $false @{ 'TSX_DISABLE_CACHE' = '1' }
    $script:CliExitCode = $cr.ExitCode; $script:CliStdout = $cr.Stdout; $script:CliStderr = $cr.Stderr

    Add-Check 'cli-not-timed-out' (-not $cr.TimedOut) (Select-Text $cr.TimedOut $cr.Error ('completed within ' + $TimeoutSeconds + 's'))
    Add-Check 'cli-exit-code-zero' ($cr.ExitCode -eq 0) ('exitCode=' + $cr.ExitCode + (Select-Text ($cr.Error -ne '') (' error=' + $cr.Error) ''))

    $m = @(Get-MachineBlock @($cr.Stdout -split "`r?`n"))
    Add-Check 'cli-machine-trailer-present' ($m.Count -gt 0) ($m.Count.ToString() + ' line(s) after "--- machine-readable ---"')

    $cRes = Get-MachineVal $m 'result'; $cMode = Get-MachineVal $m 'mode'; $cGov = Get-MachineVal $m 'governed'
    $cTgt = Get-MachineVal $m 'target'; $cSc = Get-MachineVal $m 'source.count'
    $cCls = @(Get-MachineLines $m 'source.class')
    $cMa = Get-MachineVal $m 'merge.attempted'; $cMo = Get-MachineVal $m 'merge.ok'
    $cIss = Get-MachineVal $m 'merge.issuers'; $cSec = Get-MachineVal $m 'merge.securities'
    $cLst = Get-MachineVal $m 'merge.listings'; $cAct = Get-MachineVal $m 'merge.actions'
    $cRc = Get-MachineVal $m 'refusal.count'; $cRl = @(Get-MachineLines $m 'refusal')
    $cAtt = Get-MachineVal $m 'attestation'

    Add-Check 'cli-result-pass' ($cRes -ceq 'PASS') ('result=' + (Show-Val $cRes '<missing>'))
    Add-Check 'cli-mode-preflight' ($cMode -ceq 'PREFLIGHT') ('mode=' + (Show-Val $cMode '<missing>'))
    Add-Check 'cli-governed-true' ($cGov -ceq 'true') ('governed=' + (Show-Val $cGov '<missing>'))
    Add-Check 'cli-target-agrees' ((Norm-Path $cTgt) -ceq (Norm-Path $targetDir)) ('cliTarget={0} expected={1}' -f (Show-Val $cTgt '<missing>'), $targetDir)
    Add-Check 'cli-source-count-1' ($cSc -ceq '1') ('source.count=' + (Show-Val $cSc '<missing>'))
    Add-Check 'cli-source-class-operator-supplied' (($cCls.Count -eq 1) -and ($cCls[0] -cmatch '^source\.class OPERATOR_SUPPLIED\s')) (Select-Text ($cCls.Count -gt 0) ($cCls -join '; ') '<missing>')
    Add-Check 'cli-refusals-zero' (($cRc -ceq '0') -and ($cRl.Count -eq 0)) ('refusal.count={0} lines={1}' -f (Show-Val $cRc '<missing>'), $cRl.Count)
    Add-Check 'cli-attestation-read-only' ($cAtt -ceq 'READ_ONLY') ('attestation=' + (Show-Val $cAtt '<missing>'))
    Add-Check 'cli-merge-ok' (($cMa -ceq 'true') -and ($cMo -ceq 'true')) ('attempted={0} ok={1}' -f (Show-Val $cMa '<missing>'), (Show-Val $cMo '<missing>'))
    Add-Check 'cli-merge-counts-65-65-65-0' (($cIss -ceq '65') -and ($cSec -ceq '65') -and ($cLst -ceq '65') -and ($cAct -ceq '0')) ('issuers={0}/65 securities={1}/65 listings={2}/65 actions={3}/0' -f (Show-Val $cIss '<missing>'), (Show-Val $cSec '<missing>'), (Show-Val $cLst '<missing>'), (Show-Val $cAct '<missing>'))

    $sdLines = @(Get-MachineLines $m 'source.digest')
    Add-Check 'cli-source-digest-line-count-3' ($sdLines.Count -eq 3) ('reported ' + $sdLines.Count + ' source.digest line(s); expected 3')

    $seen = New-Object System.Collections.ArrayList
    foreach ($dl in $sdLines) {
      $p = $dl -split '\s+', 4
      if ($p.Count -lt 4) { Add-Check 'cli-crosscheck-source-malformed' $false ('unparseable: ' + $dl); continue }
      $cSha = $p[1].ToLowerInvariant(); $cBy = $p[2]; $cPath = $p[3]; $leaf = Split-Path -Leaf $cPath
      [void]$seen.Add($leaf)
      $l1 = $null; if ($script:Layer1Digests.ContainsKey($leaf)) { $l1 = $script:Layer1Digests[$leaf] }
      $mf = $null; if ($script:ManifestDigests.ContainsKey($leaf)) { $mf = $script:ManifestDigests[$leaf] }
      $l1Txt = 'NONE'; if ($null -ne $l1) { $l1Txt = ('{0} ({1} B)' -f $l1.Sha256, $l1.Bytes) }
      $mfTxt = 'UNAVAILABLE'; if ($null -ne $mf) { $mfTxt = $mf.Sha256 }
      $xOk = ($null -ne $l1) -and ($null -ne $mf) -and ((Norm-Path $cPath) -ceq $l1.PathKey) -and ($cBy -ceq $l1.Bytes.ToString()) -and ($cSha -ceq $l1.Sha256) -and ($cSha -ceq $mf.Sha256)
      Add-Check ('cli-crosscheck ' + $leaf) $xOk ('cli={0} ({1} B) layer1={2} manifest={3}' -f $cSha, $cBy, $l1Txt, $mfTxt)
    }
    $uniq = @($seen | Sort-Object -Unique)
    Add-Check 'cli-crosscheck-all-three-covered' (($uniq -join ',') -ceq ((@($reqFiles | Sort-Object)) -join ',')) ('covered=[' + ($uniq -join ', ') + ']')

    foreach ($cl in @(Get-MachineLines $m 'candidate.digest')) {
      Add-Check 'cli-candidate-digest' $true ($cl + ' (canonicalized candidate; differs from source.digest by design)') 'info'
    }
    Add-Check 'cli-publication-plan' $true ('wouldChange={0} actions=[{1}]' -f (Show-Val (Get-MachineVal $m 'plan.wouldChange') '<none>'), (@(Get-MachineLines $m 'plan.action') -join '; ')) 'info'

    if ($cRl.Count -gt 0) { Write-Host '  CLI refusals:'; foreach ($r in $cRl) { Write-Host ('    ! ' + $r) } }
    if ($cr.Stderr.Trim() -ne '') { Write-Host '  CLI stderr:'; foreach ($e in @($cr.Stderr -split "`r?`n")) { if ($e -ne '') { Write-Host ('    ! ' + $e) } } }
  }

  # 4. Candidate-side ASKAUTOLTD (INE491J01022, series B) resolution probe via IRR resolver.ts
  Write-Section '4. Candidate-Side ASKAUTOLTD (INE491J01022 / series B) Resolution Probe'

  $canProbe = $nodeOk -and $irrExists -and $srcOk -and $resOk -and $tsxCjsOk -and $allThree -and $asOfOk
  if (-not $canProbe) { Add-Check 'probe-executed' $false 'skipped due to failed precondition(s) above' 'precondition' }

  if ($canProbe) {
    $probeJs = @'
'use strict';
const fs = require('node:fs');
const path = require('node:path');
function out(obj, code) { process.stdout.write(JSON.stringify(obj) + '\n'); process.exit(code); }
try {
  const sm = require(process.env.IIPS_PROBE_SOURCES_PATH);
  const rm = require(process.env.IIPS_PROBE_RESOLVER_PATH);
  const dir = process.env.IIPS_PROBE_IDENTITY_DIR;
  const asOf = process.env.IIPS_PROBE_AS_OF;
  if (typeof sm.loadIdentitySourcesFromDir !== 'function' || typeof sm.loadIdentitySources !== 'function') {
    out({ loaded: false, stage: 'exports', error: 'missing loadIdentitySourcesFromDir / loadIdentitySources' }, 0);
  }
  if (typeof rm.resolveIdentity !== 'function' || typeof rm.buildBinding !== 'function' || typeof rm.identityInputOf !== 'function') {
    out({ loaded: false, stage: 'exports', error: 'missing resolveIdentity / buildBinding / identityInputOf' }, 0);
  }
  const loaded = sm.loadIdentitySourcesFromDir(dir);
  if (!loaded || loaded.available !== true) {
    out({ loaded: false, stage: 'loadIdentitySourcesFromDir', issues: (loaded && loaded.issues) ? loaded.issues : [] }, 0);
  }
  const sources = loaded.sources;
  const entries = sources.listingMap.entries;
  const varEntries = entries.filter(function (e) { return Array.isArray(e.seriesVariants) && e.seriesVariants.length > 0; });
  const ask = entries.find(function (e) { return e.listingId === 'IN:NSE:ASKAUTOLTD:EQ:EQUITY'; }) || null;
  const ctx = { sources: sources, asOf: asOf };
  const obs = {
    observationId: 'w12-order8-preflight:askautoltd:isin:B', source: 'HOLDING', portfolioId: 'DHAN_PORTFOLIO',
    displayName: null, quantity: null, upstreamStatus: null, raw: { securityId: 'ISIN:INE491J01022:B' },
    isin: 'INE491J01022', symbol: 'ASKAUTOLTD', exchange: 'NSE', series: 'B', cin: null, companyIdHint: null,
  };
  function pick(r) {
    const hk = Object.prototype.hasOwnProperty.call(r, 'seriesVariantUsed');
    return {
      state: r.state, issuerId: r.issuerId, securityId: r.securityId, listingId: r.listingId,
      resolutionBasis: r.resolutionBasis, hasSeriesVariantUsedKey: hk,
      seriesVariantUsed: hk ? r.seriesVariantUsed : '__ABSENT__',
      failureReason: r.failure ? r.failure.reason : null,
    };
  }
  const resB = rm.resolveIdentity(rm.identityInputOf(obs), ctx);
  const bindB = rm.buildBinding(obs, resB, ctx);
  const resOnlyB = rm.resolveIdentity(rm.identityInputOf(Object.assign({}, obs, { symbol: null, exchange: null })), ctx);
  const resEq = rm.resolveIdentity(rm.identityInputOf(Object.assign({}, obs, { series: 'EQ' })), ctx);
  const resZ = rm.resolveIdentity(rm.identityInputOf(Object.assign({}, obs, { series: 'Z' })), ctx);
  const resSymB = rm.resolveIdentity(rm.identityInputOf(Object.assign({}, obs, { isin: null })), ctx);
  const rosterTxt = fs.readFileSync(path.join(dir, 'eligible-roster.json'), 'utf8');
  const mapTxt = fs.readFileSync(path.join(dir, 'listing-map.json'), 'utf8');
  const actTxt = fs.readFileSync(path.join(dir, 'corporate-actions.json'), 'utf8');
  const stripped = JSON.parse(mapTxt);
  let strippedCount = 0;
  for (const it of stripped.entries) {
    if (it && it.listingId === 'IN:NSE:ASKAUTOLTD:EQ:EQUITY' && Object.prototype.hasOwnProperty.call(it, 'seriesVariants')) {
      delete it.seriesVariants; strippedCount += 1;
    }
  }
  const ctrlLoaded = sm.loadIdentitySources({ roster: rosterTxt, listingMap: JSON.stringify(stripped), corporateActions: actTxt });
  const ctrlRes = (ctrlLoaded && ctrlLoaded.available === true)
    ? pick(rm.resolveIdentity(rm.identityInputOf(obs), { sources: ctrlLoaded.sources, asOf: asOf })) : null;
  const badMap = JSON.parse(mapTxt);
  for (const it of badMap.entries) {
    if (it && it.listingId === 'IN:NSE:ASKAUTOLTD:EQ:EQUITY') { it.seriesVariants = ['EQ']; }
  }
  const badLoaded = sm.loadIdentitySources({ roster: rosterTxt, listingMap: JSON.stringify(badMap), corporateActions: actTxt });
  const badCodes = (badLoaded && badLoaded.available === false && Array.isArray(badLoaded.issues))
    ? badLoaded.issues.map(function (i) { return i.code; }) : [];
  const bhk = Object.prototype.hasOwnProperty.call(bindB, 'seriesVariantUsed');
  out({
    loaded: true, rosterDataClass: sources.rosterDataClass,
    counts: {
      issuers: sources.roster.issuers.length, securities: sources.roster.securities.length,
      listings: entries.length, actions: sources.corporateActionTable.actions.length,
    },
    variantListingCount: varEntries.length,
    variantListingIds: varEntries.map(function (e) { return e.listingId; }),
    askEntry: ask ? {
      listingId: ask.listingId, securityId: ask.securityId, issuerId: ask.issuerId, series: ask.series,
      seriesVariants: Object.prototype.hasOwnProperty.call(ask, 'seriesVariants') ? ask.seriesVariants : null,
      sourceRefHasBrokerLineage: typeof ask.sourceRef === 'string' && ask.sourceRef.indexOf('ISIN:INE491J01022:B') !== -1,
    } : null,
    isinSeriesB: pick(resB),
    bindingIsinSeriesB: {
      status: bindB.status, listingId: bindB.listingId, resolutionBasis: bindB.resolutionBasis,
      assessable: bindB.assessable, hasSeriesVariantUsedKey: bhk,
      seriesVariantUsed: bhk ? bindB.seriesVariantUsed : '__ABSENT__',
      bindingIdPresent: typeof bindB.bindingId === 'string' && bindB.bindingId.length > 0,
    },
    isinOnlySeriesB: pick(resOnlyB), isinExactSeriesEq: pick(resEq),
    isinUndeclaredSeriesZ: pick(resZ), symbolPathSeriesB: pick(resSymB),
    controlWithoutDeclaration: { available: !!(ctrlLoaded && ctrlLoaded.available), strippedCount: strippedCount, resolution: ctrlRes },
    validatorRejectsOwnSeries: { rejected: !!(badLoaded && badLoaded.available === false), issueCodes: badCodes },
  }, 0);
} catch (err) {
  out({ loaded: false, stage: 'exception', error: (err && err.message) ? err.message : String(err) }, 1);
}
'@
    $pEnv = @{
      'TSX_DISABLE_CACHE' = '1'; 'IIPS_PROBE_SOURCES_PATH' = $sourcesTs
      'IIPS_PROBE_RESOLVER_PATH' = $resolverTs; 'IIPS_PROBE_IDENTITY_DIR' = $handoffDir; 'IIPS_PROBE_AS_OF' = $AsOf
    }
    $pr = Invoke-BoundedProcess $nodePath @('--require', $tsxCjs) $platformDir $timeoutMs ($probeJs + "`n") $true $pEnv
    $script:ProbeExitCode = $pr.ExitCode; $script:ProbeStdout = $pr.Stdout; $script:ProbeStderr = $pr.Stderr

    Add-Check 'probe-not-timed-out' (-not $pr.TimedOut) (Select-Text $pr.TimedOut $pr.Error ('completed within ' + $TimeoutSeconds + 's'))
    Add-Check 'probe-process-exit-zero' ($pr.ExitCode -eq 0) ('exitCode=' + $pr.ExitCode + (Select-Text ($pr.Error -ne '') (' error=' + $pr.Error) ''))

    $pj = $null
    if ($pr.Stdout.Trim() -ne '') {
      try { $pj = $pr.Stdout.Trim() | ConvertFrom-Json }
      catch { $pj = $null }
    }
    $script:ProbeResult = $pj
    Add-Check 'probe-json-output-valid' ($null -ne $pj) (Select-Text ($null -ne $pj) 'parsed structured JSON from IRR resolver probe' 'invalid or empty JSON stdout')

    if ($null -ne $pj) {
      $pLoaded = [bool](Get-Prop $pj 'loaded')
      Add-Check 'probe-loader-accepted-candidate' $pLoaded (Select-Text $pLoaded ('accepted as ' + [string](Get-Prop $pj 'rosterDataClass')) ('stage={0} error={1}' -f [string](Get-Prop $pj 'stage'), (Show-Val (Get-Prop $pj 'error') 'available=false')))
      if ($pLoaded) {
        $pc = Get-Prop $pj 'counts'; $cls = [string](Get-Prop $pj 'rosterDataClass')
        $pi = [int](Get-Prop $pc 'issuers'); $ps = [int](Get-Prop $pc 'securities'); $pl = [int](Get-Prop $pc 'listings'); $pa = [int](Get-Prop $pc 'actions')
        Add-Check 'probe-loaded-counts-65-65-65-0' (($cls -ceq 'OPERATOR_SUPPLIED') -and ($pi -eq 65) -and ($ps -eq 65) -and ($pl -eq 65) -and ($pa -eq 0)) ('dataClass={0} issuers={1} securities={2} listings={3} actions={4}' -f $cls, $pi, $ps, $pl, $pa)

        $vc = [int](Get-Prop $pj 'variantListingCount')
        $vIds = @(Get-Prop $pj 'variantListingIds' | Where-Object { $null -ne $_ })
        Add-Check 'probe-sole-variant-listing-is-askautoltd' (($vc -eq 1) -and ($vIds.Count -eq 1) -and ([string]$vIds[0] -ceq 'IN:NSE:ASKAUTOLTD:EQ:EQUITY')) ('count={0} ids=[{1}]' -f $vc, ($vIds -join ', '))

        $ae = Get-Prop $pj 'askEntry'; $aeV = @(Get-Prop $ae 'seriesVariants' | Where-Object { $null -ne $_ }); $aeL = [bool](Get-Prop $ae 'sourceRefHasBrokerLineage')
        $aeOk = ($null -ne $ae) -and ([string](Get-Prop $ae 'listingId') -ceq 'IN:NSE:ASKAUTOLTD:EQ:EQUITY') -and ([string](Get-Prop $ae 'securityId') -ceq 'IN:ISIN:INE491J01022') -and ([string](Get-Prop $ae 'issuerId') -ceq 'IN:CIN:L34300DL1988PLC030342') -and ([string](Get-Prop $ae 'series') -ceq 'EQ') -and ($aeV.Count -eq 1) -and ([string]$aeV[0] -ceq 'B') -and $aeL
        Add-Check 'probe-askautoltd-entry-variant-and-lineage' $aeOk ('series={0} seriesVariants=[{1}] lineageISIN:INE491J01022:B={2}' -f (Show-Val (Get-Prop $ae 'series') 'null'), ($aeV -join ','), $aeL)

        $rB = Get-Prop $pj 'isinSeriesB'
        $rBIdsOk = ([string](Get-Prop $rB 'issuerId') -ceq 'IN:CIN:L34300DL1988PLC030342') -and ([string](Get-Prop $rB 'securityId') -ceq 'IN:ISIN:INE491J01022')
        $rBFullOk = ($null -ne $rB) -and $rBIdsOk -and ([string](Get-Prop $rB 'state') -ceq 'RESOLVED') -and ([string](Get-Prop $rB 'resolutionBasis') -ceq 'ISIN') -and ([string](Get-Prop $rB 'listingId') -ceq 'IN:NSE:ASKAUTOLTD:EQ:EQUITY') -and ([bool](Get-Prop $rB 'hasSeriesVariantUsedKey')) -and ([string](Get-Prop $rB 'seriesVariantUsed') -ceq 'B') -and ($null -eq (Get-Prop $rB 'failureReason'))
        Add-Check 'probe-askautoltd-isin-series-B' $rBFullOk ('state={0} basis={1} issuerId={2} securityId={3} listingId={4} seriesVariantUsed={5} failure={6}' -f (Show-Val (Get-Prop $rB 'state') 'null'), (Show-Val (Get-Prop $rB 'resolutionBasis') 'null'), (Show-Val (Get-Prop $rB 'issuerId') 'null'), (Show-Val (Get-Prop $rB 'securityId') 'null'), (Show-Val (Get-Prop $rB 'listingId') 'null'), (Show-Val (Get-Prop $rB 'seriesVariantUsed') 'null'), (Show-Val (Get-Prop $rB 'failureReason') 'none'))

        $bB = Get-Prop $pj 'bindingIsinSeriesB'
        $bBOk = ($null -ne $bB) -and ([string](Get-Prop $bB 'status') -ceq 'RESOLVED') -and ([string](Get-Prop $bB 'listingId') -ceq 'IN:NSE:ASKAUTOLTD:EQ:EQUITY') -and ([string](Get-Prop $bB 'resolutionBasis') -ceq 'ISIN') -and ([bool](Get-Prop $bB 'assessable')) -and ([bool](Get-Prop $bB 'hasSeriesVariantUsedKey')) -and ([string](Get-Prop $bB 'seriesVariantUsed') -ceq 'B') -and ([bool](Get-Prop $bB 'bindingIdPresent'))
        Add-Check 'probe-askautoltd-binding-series-B' $bBOk ('status={0} assessable={1} seriesVariantUsed={2} bindingIdPresent={3}' -f (Show-Val (Get-Prop $bB 'status') 'null'), (Show-Val (Get-Prop $bB 'assessable') 'null'), (Show-Val (Get-Prop $bB 'seriesVariantUsed') 'null'), (Show-Val (Get-Prop $bB 'bindingIdPresent') 'false'))

        Assert-Resolution 'probe-askautoltd-isin-only-series-B' (Get-Prop $pj 'isinOnlySeriesB') 'RESOLVED' 'ISIN' 'IN:NSE:ASKAUTOLTD:EQ:EQUITY' 'B' $null
        Assert-Resolution 'probe-askautoltd-exact-series-EQ-control' (Get-Prop $pj 'isinExactSeriesEq') 'RESOLVED' 'ISIN' 'IN:NSE:ASKAUTOLTD:EQ:EQUITY' $null $null
        Assert-Resolution 'probe-askautoltd-undeclared-series-Z-refused' (Get-Prop $pj 'isinUndeclaredSeriesZ') 'AMBIGUOUS_LISTING' '' $null $null 'MULTIPLE_SECURITIES_SHARE_LISTING'
        Assert-Resolution 'probe-askautoltd-symbol-path-series-B' (Get-Prop $pj 'symbolPathSeriesB') 'RESOLVED' 'EXCHANGE_SYMBOL' 'IN:NSE:ASKAUTOLTD:EQ:EQUITY' 'B' $null

        $ctrl = Get-Prop $pj 'controlWithoutDeclaration'; $ctrlR = Get-Prop $ctrl 'resolution'
        $ctrlOk = ($null -ne $ctrl) -and ([bool](Get-Prop $ctrl 'available')) -and ([int](Get-Prop $ctrl 'strippedCount') -eq 1) -and ([string](Get-Prop $ctrlR 'state') -ceq 'AMBIGUOUS_LISTING') -and ([string](Get-Prop $ctrlR 'failureReason') -ceq 'MULTIPLE_SECURITIES_SHARE_LISTING') -and ($null -eq (Get-Prop $ctrlR 'seriesVariantUsed'))
        Add-Check 'probe-askautoltd-without-variant-refused' $ctrlOk ('stripped={0} state={1} reason={2}' -f (Show-Val (Get-Prop $ctrl 'strippedCount') '0'), (Show-Val (Get-Prop $ctrlR 'state') 'null'), (Show-Val (Get-Prop $ctrlR 'failureReason') 'null'))

        $vrj = Get-Prop $pj 'validatorRejectsOwnSeries'; $vcodes = @(Get-Prop $vrj 'issueCodes' | Where-Object { $null -ne $_ })
        Add-Check 'probe-runtime-validator-rejects-own-series' (($null -ne $vrj) -and ([bool](Get-Prop $vrj 'rejected')) -and ($vcodes -ccontains 'INVALID_SERIES_VARIANTS')) ('rejected={0} issueCodes=[{1}]' -f (Show-Val (Get-Prop $vrj 'rejected') 'false'), ($vcodes -join ', '))
      }
    }
    if ($pr.Stderr.Trim() -ne '') { Write-Host '  Probe stderr:'; foreach ($e in @($pr.Stderr -split "`r?`n")) { if ($e -ne '') { Write-Host ('    ! ' + $e) } } }
  }

  # 5. Read-only target integrity & fail-closed summary
  Write-Section '5. Read-Only Target Integrity & Summary'

  $targetAfter = Get-TargetSnapshot $targetDir
  $same = ($targetAfter.Signature -ceq $targetBefore.Signature)
  Add-Check 'target-unchanged-after-preflight' $same (Select-Text $same 'governed target dir and markers byte-identical to pre-run state' ('CHANGED: before=[' + $targetBefore.Signature + '] after=[' + $targetAfter.Signature + ']'))

  $failed = @($script:Checks | Where-Object { (-not $_.Ok) -and ($_.Class -ne 'info') })
  $passed = @($script:Checks | Where-Object { $_.Ok -and ($_.Class -ne 'info') })
  $infos  = @($script:Checks | Where-Object { $_.Class -eq 'info' })

  if ($failed.Count -eq 0 -and (-not $script:PreconditionBlocked)) { $script:Result = 'PASS'; $script:ExitCode = 0 }
  if ($failed.Count -gt 0 -and (-not $script:PreconditionBlocked)) { $script:Result = 'FAIL'; $script:ExitCode = 1 }
  if ($script:PreconditionBlocked) { $script:Result = 'BLOCKED-PRECONDITION'; $script:ExitCode = 2 }

  Write-Host ''
  Write-Host '=============================================================================='
  Write-Host ('  RESULT    : {0}  (exit code {1})' -f $script:Result, $script:ExitCode)
  Write-Host ('  CHECKS    : {0} passed, {1} failed/blocked, {2} informational' -f $passed.Count, $failed.Count, $infos.Count)
  Write-Host ('  CLI EXIT  : {0}' -f (Show-Val $script:CliExitCode 'not run'))
  Write-Host ('  PROBE EXIT: {0}' -f (Show-Val $script:ProbeExitCode 'not run'))
  Write-Host ('  TARGET    : {0} (read-only; nothing published)' -f $targetDir)
  Write-Host '=============================================================================='
  if ($failed.Count -gt 0) {
    Write-Host '  Blockers / Failed checks:'
    foreach ($fc in $failed) { Write-Host ('    - [{0}] {1}: {2}' -f $fc.Class.ToUpperInvariant(), $fc.Id, $fc.Detail) }
    Write-Host ''
  }

  $global:W12Order8IrrPreflight = [pscustomobject]@{
    Tool = 'Test-W12Order8IrrPreflight'; Result = $script:Result; ExitCode = $script:ExitCode
    IrrRoot = $IrrRoot; IpdRoot = $IpdRoot; HandoffDir = $handoffDir; DataRoot = $DataRoot
    TargetDir = $targetDir; AsOf = $AsOf; Passed = $passed.Count; Failed = $failed.Count
    Informational = $infos.Count; PreconditionBlocked = $script:PreconditionBlocked
    Checks = @($script:Checks); Layer1Digests = $script:Layer1Digests
    CliExitCode = $script:CliExitCode; CliStdout = $script:CliStdout; CliStderr = $script:CliStderr
    ProbeExitCode = $script:ProbeExitCode; ProbeResult = $script:ProbeResult; ProbeStderr = $script:ProbeStderr
    CompletedAt = (Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK')
  }
}
catch {
  $script:Result = 'FAIL'; $script:ExitCode = 1
  Write-Host ''
  Write-Host '=============================================================================='
  Write-Host '  RESULT    : FAIL  (exit code 1 - unhandled exception)'
  Write-Host ('  ERROR     : {0}' -f $_.Exception.Message)
  if ($null -ne $_.InvocationInfo) { Write-Host ('  LOCATION  : line {0}: {1}' -f $_.InvocationInfo.ScriptLineNumber, $_.InvocationInfo.Line.Trim()) }
  Write-Host '=============================================================================='
  Write-Host '  This script contains no write operations; nothing was provisioned or modified.'
  $global:W12Order8IrrPreflight = [pscustomobject]@{
    Tool = 'Test-W12Order8IrrPreflight'; Result = 'FAIL'; ExitCode = 1
    Error = $_.Exception.Message; Checks = @($script:Checks); CompletedAt = (Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK')
  }
}

exit $script:ExitCode
