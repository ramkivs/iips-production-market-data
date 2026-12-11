/** Offline preflight and wrapper wiring: no credentials, services, or vendor requests. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root=process.cwd();
const script=join(root,'scripts/check-local-quote-risk-policy.mjs');
const wrapper=readFileSync(join(root,'operator-scripts/Invoke-IipsDhanW06-AGI-DPAPI-Corrected.ps1'),'utf8');
const at=(h:string)=>`2026-12-08T${h}+05:30`;
const calendar={schemaVersion:1,id:'synthetic',version:'c1',reviewedBy:'test',days:[{exchange:'NSE',date:'2026-12-08',status:'OPEN',source:'synthetic',sessions:[{opensAt:at('09:15:00'),closesAt:at('15:30:00')}]}]};
const bytes=Buffer.from(JSON.stringify(calendar));
const policy={schemaVersion:1,id:'synthetic',version:'p1',calendarSha256:createHash('sha256').update(bytes).digest('hex'),days:[{exchange:'NSE',date:'2026-12-08',status:'OPEN',riskIntervals:[{opensAt:at('09:15:00'),closesAt:at('16:00:00')}],blockedObservations:[{opensAt:at('15:38:00'),closesAt:at('15:45:00')}]}]};

test('preflight uses compiled parsers, handles spaces and rejects bad files and binding offline',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ipd policy preflight '));
 try {
  const c=join(dir,'calendar file.json'),p=join(dir,'policy file.json');
  writeFileSync(c,bytes); writeFileSync(p,JSON.stringify(policy));
  const run=(r=root)=>spawnSync(process.execPath,[script,r,c,p],{encoding:'utf8'});
  let r=run(); assert.equal(r.status,0,r.stderr); const data=JSON.parse(r.stdout);
  assert.equal(data.calendarSha256,policy.calendarSha256); assert.equal(data.policyVersion,'p1');
  assert.deepEqual(Object.keys(data.coverage),['NSE','BSE']); assert.match(data.todayIST,/^\d{4}-\d\d-\d\d$/);
  const calendarOnly=spawnSync(process.execPath,[script,root,c],{encoding:'utf8'});
  assert.equal(calendarOnly.status,0,calendarOnly.stderr); const only=JSON.parse(calendarOnly.stdout);
  assert.equal(only.policySha256,null); assert.equal(only.coverage.NSE.policy,'DISABLED');
  writeFileSync(p,JSON.stringify({...policy,calendarSha256:'0'.repeat(64)}));
  r=run(); assert.notEqual(r.status,0); assert.doesNotMatch(r.stderr,new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  writeFileSync(p,'{bad'); assert.notEqual(run().status,0);
  writeFileSync(p,JSON.stringify(policy)); writeFileSync(c,'{bad'); assert.notEqual(run().status,0);
  assert.notEqual(run(join(dir,'missing-build')).status,0);
 } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('wrapper defaults to inheritance and validates enabled policy before managed stop',()=>{
 assert.match(wrapper,/\[ValidateSet\('INHERIT','DISABLED','ENABLED'\)\]\[string\]\$QuoteRiskMode='INHERIT'/);
 const check=wrapper.indexOf('& $NodeExecutable $policyCheck');
 const apply=wrapper.indexOf('    Set-QuoteRiskLaunchEnvironment\n    RunPs (Join-Path $WindowsSetupRoot');
 const stop=wrapper.indexOf("RunPs (Join-Path $WindowsSetupRoot '06-Stop-IipsServers.ps1')",apply);
 assert.ok(check>=0 && apply>check && stop>apply);
 assert.match(wrapper,/ENABLED requires an explicit -CalendarPath and -RiskPolicyPath/);
 assert.ok(wrapper.indexOf("IPDRepoRoot must be a Git checkout") < apply);
 assert.ok(wrapper.indexOf('    Assert-QuoteRiskLaunchStatus') > stop);
 assert.match(wrapper,/v1\/freshness/);
 assert.match(wrapper,/-CalendarPath alone does not configure the daemon/);
 assert.equal((wrapper.match(/  Restore-QuoteRiskLaunchEnvironment\n  Restore-DhanEgressLaunchEnvironment\n  Restore-OperatorTransportTokenEnvironment/g)??[]).length,2);
});

test('Windows PowerShell launch environment is explicitly set and restored without starting services', {skip:process.platform!=='win32'},()=>{
 const start=wrapper.indexOf('function Set-QuoteRiskLaunchEnvironment {');
 const end=wrapper.indexOf('function Restore-OperatorTransportTokenEnvironment {',start);
 assert.ok(start>=0 && end>start);
 const functions=wrapper.slice(start,end);
 const cal=resolve(root,'synthetic calendar.json').replace(/'/g,"''");
 const pol=resolve(root,'synthetic policy.json').replace(/'/g,"''");
 const wrapperPath=resolve(root,'operator-scripts/Invoke-IipsDhanW06-AGI-DPAPI-Corrected.ps1').replace(/'/g,"''");
 const program=`$ErrorActionPreference='Stop'
$tokens=$null; $errors=$null
[void][System.Management.Automation.Language.Parser]::ParseFile('${wrapperPath}', [ref]$tokens, [ref]$errors)
if ($errors.Count -gt 0) { throw (($errors | ForEach-Object { "line $($_.Extent.StartLineNumber): $($_.Message)" }) -join '; ') }
${functions}
$script:calendarExplicit=$true
$CalendarPath='${cal}'
$RiskPolicyPath='${pol}'
[Environment]::SetEnvironmentVariable('IIPS_TRADING_CALENDAR_PATH','old-calendar','Process')
[Environment]::SetEnvironmentVariable('IIPS_QUOTE_RISK_POLICY_PATH','old-policy','Process')
$QuoteRiskMode='ENABLED'; Set-QuoteRiskLaunchEnvironment
if ($env:IIPS_TRADING_CALENDAR_PATH -ne $CalendarPath -or $env:IIPS_QUOTE_RISK_POLICY_PATH -ne $RiskPolicyPath) { throw 'enabled environment mismatch' }
$child = & (Join-Path $PSHOME 'powershell.exe') -NoProfile -NonInteractive -Command '$env:IIPS_QUOTE_RISK_POLICY_PATH'
if ($LASTEXITCODE -ne 0 -or $child -ne $RiskPolicyPath) { throw 'child inheritance mismatch' }
Restore-QuoteRiskLaunchEnvironment
if ($env:IIPS_TRADING_CALENDAR_PATH -ne 'old-calendar' -or $env:IIPS_QUOTE_RISK_POLICY_PATH -ne 'old-policy') { throw 'enabled restore mismatch' }
$QuoteRiskMode='DISABLED'; Set-QuoteRiskLaunchEnvironment
if ($env:IIPS_QUOTE_RISK_POLICY_PATH -or $env:IIPS_TRADING_CALENDAR_PATH -ne $CalendarPath) { throw 'disabled environment mismatch' }
Restore-QuoteRiskLaunchEnvironment
if ($env:IIPS_QUOTE_RISK_POLICY_PATH -ne 'old-policy' -or $env:IIPS_TRADING_CALENDAR_PATH -ne 'old-calendar') { throw 'disabled restore mismatch' }
$QuoteRiskMode='INHERIT'; Set-QuoteRiskLaunchEnvironment; Restore-QuoteRiskLaunchEnvironment
if ($env:IIPS_QUOTE_RISK_POLICY_PATH -ne 'old-policy' -or $env:IIPS_TRADING_CALENDAR_PATH -ne 'old-calendar') { throw 'inherit mismatch' }
function Record { param($id,$state,$detail) }
function Invoke-RestMethod { param($Uri,$Method,$Headers,$TimeoutSec,$ErrorAction)
  if ($Uri -notlike 'http://127.0.0.1:8791/v1/freshness?*' -or $Method -ne 'Get') { throw 'not local read-only GET' }
  return $script:fakeStatus
}
$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN='synthetic'
$script:verifiedQuotePolicyVersion='p1'
$QuoteRiskMode='ENABLED'
$script:fakeStatus=[pscustomobject]@{domain='D01_QUOTES';quotePolicyMode='BOUNDED_RISK_CONFIGURED';policyVersion='p1';cacheState='MISS'}
Assert-QuoteRiskLaunchStatus
$script:fakeStatus.policyVersion='wrong'
$failed=$false; try { Assert-QuoteRiskLaunchStatus } catch { $failed=$true }
if (-not $failed) { throw 'wrong policy version accepted' }
$QuoteRiskMode='DISABLED'
$script:fakeStatus=[pscustomobject]@{domain='D01_QUOTES';quotePolicyMode='DISABLED';cacheState='MISS'}
Assert-QuoteRiskLaunchStatus
$script:fakeStatus.quotePolicyMode='BOUNDED_RISK_CONFIGURED'
$failed=$false; try { Assert-QuoteRiskLaunchStatus } catch { $failed=$true }
if (-not $failed) { throw 'wrong disabled mode accepted' }
Write-Output 'PASS'
`;
 const ps=join(process.env.SystemRoot ?? 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',program],{encoding:'utf8'});
 assert.equal(r.status,0,`${r.stdout}\n${r.stderr}`); assert.match(r.stdout,/PASS/);
});

test('existing capture marker is checked before stop and again before startup',()=>{
 const stop=wrapper.indexOf("RunPs (Join-Path $WindowsSetupRoot '06-Stop-IipsServers.ps1')");
 const before=wrapper.lastIndexOf('Assert-CaptureStateSafeForStart -TargetPath $CapturePath', stop);
 const after=wrapper.indexOf('Assert-CaptureStateSafeForStart -TargetPath $CapturePath', stop);
 const start=wrapper.indexOf('    Run-ManagedStartupWithIpcReadinessCorrection', stop);
 assert.ok(before>0 && before<stop && after>stop && after<start);
 assert.match(wrapper, /existing marker remains present and untouched/);
 assert.match(wrapper, /marker and capture were preserved/);
});

test('Windows capture guard preserves synthetic marker and fails closed', {skip:process.platform!=='win32'},()=>{
 const start=wrapper.indexOf('function Assert-CaptureStateSafeForStart {');
 const end=wrapper.indexOf('# Temporarily configure only this wrapper',start);
 assert.ok(start>=0 && end>start);
 const dir=mkdtempSync(join(tmpdir(),'ipd marker guard '));
 try {
  const capture=join(dir,'capture.json'); const marker=`${capture}.arm`;
  writeFileSync(marker,'synthetic'); writeFileSync(capture,'prior capture');
  const safe=capture.replace(/'/g,"''");
  const program=`$ErrorActionPreference='Stop'
${wrapper.slice(start,end)}
$path='${safe}'
$blocked=$false; try { Assert-CaptureStateSafeForStart -TargetPath $path -ArmRequested $false } catch { $blocked=$_.Exception.Message -like '*No services were stopped*' }
if (-not $blocked) { throw 'present marker did not block before stop' }
$blocked=$false; try { Assert-CaptureStateSafeForStart -TargetPath $path -ArmRequested $false -AfterStop $true } catch { $blocked=$_.Exception.Message -like '*services may be stopped*' }
if (-not $blocked) { throw 'post-stop marker did not block startup' }
$blocked=$false; try { Assert-CaptureStateSafeForStart -TargetPath $path -ArmRequested $true } catch { $blocked=$true }
if (-not $blocked) { throw 'explicit arm did not block existing marker and capture' }
if (-not (Test-Path -LiteralPath "$path.arm") -or (Get-Content -LiteralPath $path -Raw) -ne 'prior capture') { throw 'guard changed evidence' }
Remove-Item -LiteralPath "$path.arm"
Assert-CaptureStateSafeForStart -TargetPath $path -ArmRequested $false
$blocked=$false; try { Assert-CaptureStateSafeForStart -TargetPath $path -ArmRequested $true } catch { $blocked=$true }
if (-not $blocked) { throw 'explicit arm did not protect prior capture' }
Remove-Item -LiteralPath $path
Assert-CaptureStateSafeForStart -TargetPath $path -ArmRequested $true
[IO.File]::WriteAllText($path,'prior capture')
Write-Output 'PASS'
`;
  const ps=join(process.env.SystemRoot ?? 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',program],{encoding:'utf8'});
  assert.equal(r.status,0,`${r.stdout}\n${r.stderr}`); assert.match(r.stdout,/PASS/);
  assert.equal(readFileSync(capture,'utf8'),'prior capture');
 } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('blocked egress preflight precedes stop and conflicting live operations fail closed',()=>{
 assert.match(wrapper,/\[ValidateSet\('INHERIT','BLOCKED'\)\]\[string\]\$DhanEgressMode='INHERIT'/);
 const check=wrapper.indexOf('& $NodeExecutable $egressProbe');
 const stop=wrapper.indexOf("RunPs (Join-Path $WindowsSetupRoot '06-Stop-IipsServers.ps1')");
 assert.ok(check>0 && check<stop);
 assert.match(wrapper,/\$RotateAccessToken -or \$ArmCapture -or \$AuthorizeLiveQuote/);
 assert.match(wrapper,/SetEnvironmentVariable\('IIPS_DHAN_VAULT_BACKEND','disabled','Process'\)/);
 assert.ok(wrapper.indexOf('Assert-DhanEgressBlockedStatus\n',stop)>stop);
});

test('Windows blocked egress environment and observation checks fail closed', {skip:process.platform!=='win32'},()=>{
 const envStart=wrapper.indexOf('function Set-DhanEgressLaunchEnvironment {');
 const envEnd=wrapper.indexOf('# Preserve pre-existing capture state',envStart);
 const assertStart=wrapper.indexOf('function Assert-DhanEgressBlockedStatus {');
 const assertEnd=wrapper.indexOf('\ntry {\n  Write-Host',assertStart);
 assert.ok(envStart>=0 && envEnd>envStart && assertStart>=0 && assertEnd>assertStart);
 const program=`$ErrorActionPreference='Stop'
${wrapper.slice(envStart,envEnd)}
${wrapper.slice(assertStart,assertEnd)}
[Environment]::SetEnvironmentVariable('IIPS_DHAN_EGRESS_POLICY','DEFAULT','Process')
[Environment]::SetEnvironmentVariable('IIPS_DHAN_VAULT_BACKEND','windows-dpapi','Process')
$DhanEgressMode='BLOCKED'; Set-DhanEgressLaunchEnvironment
if ($env:IIPS_DHAN_EGRESS_POLICY -ne 'BLOCKED' -or $env:IIPS_DHAN_VAULT_BACKEND -ne 'disabled') { throw 'blocked environment mismatch' }
$child = & (Join-Path $PSHOME 'powershell.exe') -NoProfile -NonInteractive -Command '$env:IIPS_DHAN_EGRESS_POLICY; $env:IIPS_DHAN_VAULT_BACKEND'
if ($LASTEXITCODE -ne 0 -or ($child -join '/') -ne 'BLOCKED/disabled') { throw 'child inheritance mismatch' }
Restore-DhanEgressLaunchEnvironment
if ($env:IIPS_DHAN_EGRESS_POLICY -ne 'DEFAULT' -or $env:IIPS_DHAN_VAULT_BACKEND -ne 'windows-dpapi') { throw 'restore mismatch' }
function Record { param($id,$state,$detail) }
function Get-DaemonStartupDiagnosticLine { return $script:line }
function Invoke-RestMethod { param($Uri,$Method,$Headers,$TimeoutSec,$ErrorAction)
 if ($Uri -ne 'http://127.0.0.1:8791/v1/diagnostics' -or $Method -ne 'Get') { throw 'not observation only' }
 return $script:diag
}
$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN='synthetic'
$script:line='[ipd-market-data-daemon] listening on x (vaultBackendSelector=disabled, vendorEgress=DISABLED_PRE_ACCESS, dhanEgressPolicy=BLOCKED, x=y)'
$script:diag=[pscustomobject]@{vendorEgressMode='DISABLED_PRE_ACCESS';liveCredentialResolutionSupported=$false}
Assert-DhanEgressBlockedStatus
$script:diag.vendorEgressMode='IPD_SERVER_HTTPS'
$failed=$false;try { Assert-DhanEgressBlockedStatus } catch { $failed=$true };if(-not $failed){throw 'bad diagnostics accepted'}
$script:diag.vendorEgressMode='DISABLED_PRE_ACCESS';$script:line='old daemon line'
$failed=$false;try { Assert-DhanEgressBlockedStatus } catch { $failed=$true };if(-not $failed){throw 'old daemon accepted'}
Write-Output 'PASS'`;
 const ps=join(process.env.SystemRoot ?? 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',program],{encoding:'utf8'});
 assert.equal(r.status,0,`${r.stdout}\n${r.stderr}`); assert.match(r.stdout,/PASS/);
});
