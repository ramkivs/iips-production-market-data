<#
.SYNOPSIS
    IPD Limitation B (peer authenticity) — read-only host evidence collector.

.DESCRIPTION
    Authority: docs/integration/IIPS-W11-DEP1-CAPTURE-EVIDENCE-DISPOSITION-2026-11-13.md
    §5.2 and blocker 3. Performs the four operator peer checks against the running
    IPD Gate-3 IPC named pipe and writes a SANITIZED pass/fail record:

      (a) singleServerInstance        - the pipe exists with exactly one server instance;
      (b) owningProcessIsIpd          - the pipe's server process is the observed IPD
                                        process (command line ends with dist\src\ipc\entrypoint.js);
      (c) sameInteractiveUser         - that process runs as the current interactive user;
      (d) daclRestrictsOtherPrincipals- the effective pipe DACL grants no access to other
                                        non-administrative principals.

    This is OPERATOR EVIDENCE OF THE LOCAL PEER, NOT cryptographic attestation.
    It is read-only: it sends no IPC frame, never modifies the pipe DACL, never
    restarts anything, and never writes portfolio/identity data. It opens one
    transient client connection solely to query the server process id and read the
    pipe DACL, then closes it.

    Publication boundary (contract v1 OC-6 / C6; disposition §5.2): the output
    record contains pass/fail per check plus non-identifying counts only. It NEVER
    publishes the endpoint/pipe name, paths, SIDs, owner or binding identifiers.

    Fail-closed: any check that cannot be evaluated is UNDETERMINED, never PASS.
    overall = PASS only when all four checks are PASS.

    Requires Windows PowerShell 5.1+ on the Windows host. Cannot run in the Linux
    Arena sandbox (no PowerShell runtime); host execution is the operator's step.

.PARAMETER PipeName
    The IPD IPC pipe name (default iips-user-portfolio-v1). Not published.

.PARAMETER IpdRoot
    IPD checkout root (default H:\IIPS\iips-production-market-data). Not published.

.PARAMETER CaptureId
    The capture id this evidence accompanies (binds the record to a capture).

.PARAMETER OutDir
    Directory for the sanitized peer-authenticity-evidence.json.

.EXAMPLE
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Collect-IipsPeerAuthenticityEvidence.ps1 `
      -PipeName 'iips-user-portfolio-v1' -IpdRoot 'H:\IIPS\iips-production-market-data' `
      -CaptureId '<capture-id>' -OutDir 'G:\IIPS-Evidence\limitation-b-c\<capture-id>'

.NOTES
    Exit codes: 0 = overall PASS; 3 = not closed (a check FAIL/UNDETERMINED);
    1 = parameter/setup error. No host verification is fabricated.
#>
[CmdletBinding()]
param(
    [string] $PipeName = 'iips-user-portfolio-v1',
    [Parameter(Mandatory = $true)][string] $CaptureId,
    [Parameter(Mandatory = $true)][string] $OutDir,
    [string] $IpdRoot = 'H:\IIPS\iips-production-market-data',
    [string] $IpdProcessMarker = 'dist\src\ipc\entrypoint.js'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$Schema = 'iips.ipd.peer-authenticity-evidence/v1'

function New-Check([string] $result, [string] $detail) {
    return [ordered]@{ result = $result; detail = $detail }
}

# --- locate the observed IPD process by command-line marker (read-only) --------
$ipdPid = $null
$ipdProcessCount = 0
try {
    $procs = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -and ($_.CommandLine -like "*$IpdProcessMarker*") })
    $ipdProcessCount = $procs.Count
    if ($ipdProcessCount -eq 1) { $ipdPid = [int] $procs[0].ProcessId }
} catch {
    $ipdProcessCount = -1
}

# --- (a) exactly one server instance of the pipe ------------------------------
$instanceCount = -1
try {
    $allPipes = [System.IO.Directory]::GetFiles('\\.\pipe\')
    $instanceCount = @($allPipes | Where-Object { ([System.IO.Path]::GetFileName($_)) -ceq $PipeName }).Count
} catch {
    $instanceCount = -1
}
if ($instanceCount -eq 1) { $checkA = New-Check 'PASS' 'exactly one server instance' }
elseif ($instanceCount -lt 0) { $checkA = New-Check 'UNDETERMINED' 'pipe enumeration failed' }
else { $checkA = New-Check 'FAIL' ("instance count = {0}" -f $instanceCount) }

# --- open one transient client connection; query server PID + DACL ------------
Add-Type -Namespace IpsPeer -Name Native -MemberDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class Native {
    [DllImport("kernel32.dll", SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool GetNamedPipeServerProcessId(SafePipeHandle Pipe, out uint ServerProcessId);
}
'@

$serverPid = $null
$daclEvaluated = $false
$offendingAceCount = -1
$client = $null
try {
    $client = [System.IO.Pipes.NamedPipeClientStream]::new(
        '.', $PipeName, [System.IO.Pipes.PipeDirection]::InOut, [System.IO.Pipes.PipeOptions]::None)
    $client.Connect(5000)

    [uint32] $spid = 0
    if ([IpsPeer.Native]::GetNamedPipeServerProcessId($client.SafePipeHandle, [ref] $spid)) {
        $serverPid = [int] $spid
    }

    # Operator-verified correction (2026-12-04, capture fad04d28): retrieve the pipe
    # ACL via the one-parameter PipesAclExtensions.GetAccessControl(PipeStream) API,
    # called as a static extension method. The two-parameter
    # GetAccessControl(AccessControlSections) instance overload is not reliable
    # across PowerShell/.NET versions; the one-parameter extension returns the full
    # PipeSecurity. This changes only the retrieval API, NOT the acceptance criteria.
    $sec = [System.IO.Pipes.PipesAclExtensions]::GetAccessControl($client)
    $rules = $sec.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
    $currentUserSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    # ACCEPTANCE CRITERIA — DO NOT WEAKEN. The allow-list is the current interactive
    # user plus system/service/administrator principals ONLY. Everyone (S-1-1-0) and
    # ANONYMOUS LOGON (S-1-5-7) are deliberately NOT allowed and must NEVER be added:
    # an Allow ACE for either is an offending ACE and fails check (d). The
    # 2026-12-04 host run (capture fad04d28) found exactly such a permissive default
    # DACL (Everyone + ANONYMOUS LOGON Allow Read/Synchronize) and correctly returned
    # FAIL / NOT_CLOSED. Closing B requires a restrictive pipe DACL, not a looser check.
    $allowedSids = @(
        $currentUserSid,
        'S-1-5-18',      # LocalSystem
        'S-1-5-32-544',  # Administrators
        'S-1-5-19',      # LocalService
        'S-1-5-20',      # NetworkService
        'S-1-3-0',       # CreatorOwner
        'S-1-5-10'       # PrincipalSelf
    )
    $offendingAceCount = 0
    foreach ($rule in $rules) {
        if ($rule.AccessControlType -ne [System.Security.AccessControl.AccessControlType]::Allow) { continue }
        $sid = $rule.IdentityReference.Value
        if ($allowedSids -notcontains $sid) { $offendingAceCount++ }
    }
    $daclEvaluated = $true
} catch {
    # leave serverPid / offendingAceCount as unset; checks below fail closed
} finally {
    if ($client) { $client.Dispose() }
}

# --- (b) owning process is the observed IPD process ---------------------------
if ($null -ne $serverPid -and $null -ne $ipdPid -and $serverPid -eq $ipdPid) {
    $checkB = New-Check 'PASS' 'pipe server process equals observed IPD process'
} elseif ($null -eq $serverPid) {
    $checkB = New-Check 'UNDETERMINED' 'server process id not obtained'
} elseif ($ipdProcessCount -ne 1) {
    $checkB = New-Check 'UNDETERMINED' ("observed IPD process count = {0}" -f $ipdProcessCount)
} else {
    $checkB = New-Check 'FAIL' 'pipe server process is not the observed IPD process'
}

# --- (c) same interactive user ------------------------------------------------
$checkC = New-Check 'UNDETERMINED' 'process owner not resolved'
try {
    if ($null -ne $serverPid) {
        $p = Get-CimInstance -ClassName Win32_Process -Filter ("ProcessId={0}" -f $serverPid)
        $owner = Invoke-CimMethod -InputObject $p -MethodName GetOwner
        $procUser = ('{0}\{1}' -f $owner.Domain, $owner.User)
        $currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
        if ($procUser -ceq $currentUser) { $checkC = New-Check 'PASS' 'server process runs as current interactive user' }
        else { $checkC = New-Check 'FAIL' 'server process user differs from current interactive user' }
    }
} catch {
    $checkC = New-Check 'UNDETERMINED' 'process owner query failed'
}

# --- (d) DACL grants no access to other non-admin principals ------------------
if ($daclEvaluated -and $offendingAceCount -eq 0) {
    $checkD = New-Check 'PASS' 'no allow ACE for other non-administrative principals'
} elseif (-not $daclEvaluated) {
    $checkD = New-Check 'UNDETERMINED' 'pipe DACL not read'
} else {
    $checkD = New-Check 'FAIL' ("allow ACEs for other non-admin principals = {0}" -f $offendingAceCount)
}

$checks = [ordered]@{
    singleServerInstance         = $checkA
    owningProcessIsIpd           = $checkB
    sameInteractiveUser          = $checkC
    daclRestrictsOtherPrincipals = $checkD
}
$allPass = $true
foreach ($k in $checks.Keys) { if ($checks[$k].result -cne 'PASS') { $allPass = $false } }
$overall = if ($allPass) { 'PASS' } else { 'NOT_CLOSED' }

$record = [ordered]@{
    schema                  = $Schema
    captureId               = $CaptureId
    observedAt              = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
    checks                  = $checks
    operatorAttested        = $true
    cryptographicAttestation = $false
    overall                 = $overall
    note                    = 'Operator evidence of the local peer, not cryptographic attestation. No endpoint name, path, SID, owner or binding identifier is published.'
}

try {
    if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
    $outFile = Join-Path $OutDir 'peer-authenticity-evidence.json'
    ($record | ConvertTo-Json -Depth 8) | Set-Content -LiteralPath $outFile -Encoding UTF8
} catch {
    Write-Error ("could not write evidence record: {0}" -f $_)
    exit 1
}

Write-Host ("[peer-authenticity] overall={0}" -f $overall)
foreach ($k in $checks.Keys) { Write-Host ("  {0}: {1}" -f $k, $checks[$k].result) }
Write-Host ("  record: {0}" -f $outFile)
if ($allPass) { exit 0 } else { exit 3 }
