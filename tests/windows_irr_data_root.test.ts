/** Only synthetic paths and child environments; never starts, stops or contacts services. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const startup=readFileSync(resolve('windows-setup/03-Start-IipsServers.ps1'),'utf8');
const wrapper=readFileSync(resolve('operator-scripts/Invoke-IipsDhanW06-AGI-DPAPI-Corrected.ps1'),'utf8');
test('IRR data-root option preserves default, validates before stop and reaches both launch environments',()=>{
 assert.match(startup,/\[string\]\s+\$IrrDataDir\s*=\s*''/);
 assert.match(wrapper,/\[string\]\$IrrDataDir=''/);
 assert.match(startup,/\$dataDir = Join-Path \$RuntimeRoot 'iips-data'/);
 assert.match(startup,/'IIPS_DATA_DIR'\s*=\s*\$dataDir/g);
 assert.match(startup,/irrDataDir\s*=\s*\$dataDir/);
 const daemon=startup.match(/\$daemonEnv\s*=\s*@\{([\s\S]*?)\}/);
 assert.ok(daemon); assert.doesNotMatch(daemon[1],/IIPS_DATA_DIR/);
 assert.match(wrapper,/\$startupArgs \+= @\('-IrrDataDir',\$IrrDataDir\)/);
 assert.ok(wrapper.indexOf('IrrDataDir must be an existing absolute') < wrapper.indexOf("RunPs (Join-Path $WindowsSetupRoot '06-Stop-IipsServers.ps1')"));
 assert.match(wrapper,/Selected managed startup does not expose the IRR data root option/);
 assert.match(wrapper,/Combined launch plan \(IRR data root is not necessarily the daemon data root\)/);
});

test('Windows PowerShell uses and validates selected synthetic IRR data roots', {skip:process.platform!=='win32'},()=>{
 const dir=mkdtempSync(join(tmpdir(),'irr-data-root-'));
 try {
  const root=join(dir,'selected root'),runtime=join(dir,'runtime'),oldSetup=join(dir,'old-setup'); mkdirSync(root); mkdirSync(runtime); mkdirSync(oldSetup);
  writeFileSync(join(oldSetup,'03-Start-IipsServers.ps1'), startup.replace('[string] $IrrDataDir =', '[string] $OldIrrRoot ='));
  copyFileSync(resolve('windows-setup/Iips-Common.ps1'),join(oldSetup,'Iips-Common.ps1'));
  const esc=(s:string)=>s.replace(/'/g,"''");
  const selectionStart=startup.indexOf("    $dataDir = Join-Path $RuntimeRoot 'iips-data'");
  const selectionEnd=startup.indexOf("    $np04Dir =",selectionStart);
  const envStart=startup.indexOf('    $transportEnv = @{');
  const envEnd=startup.indexOf("    if (Test-Path -LiteralPath $reportsOwnerPath)",envStart);
  const viteStart=startup.indexOf('    $viteEnv = @{');
  const viteEnd=startup.indexOf('    # --host is passed explicitly',viteStart);
  const wrapperStart=wrapper.indexOf('  if (-not [string]::IsNullOrEmpty($IrrDataDir)) {',wrapper.indexOf('  Set-DhanEgressLaunchEnvironment\n'));
  const wrapperEnd=wrapper.indexOf('  # The managed startup script requires',wrapperStart);
  const guardStart=wrapper.indexOf('function Assert-StartupForwardsCapture {');
  const guardEnd=wrapper.indexOf('\nfunction ',guardStart+1);
  assert.ok(selectionStart>=0 && selectionEnd>selectionStart && envStart>=0 && envEnd>envStart && viteStart>=0 && viteEnd>viteStart && wrapperStart>=0 && wrapperEnd>wrapperStart && guardStart>=0 && guardEnd>guardStart);
  const program=`$ErrorActionPreference='Stop'
$tokens=$null; $errors=$null
[void][System.Management.Automation.Language.Parser]::ParseFile('${esc(resolve('windows-setup/03-Start-IipsServers.ps1'))}',[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'startup syntax error'}
[void][System.Management.Automation.Language.Parser]::ParseFile('${esc(resolve('operator-scripts/Invoke-IipsDhanW06-AGI-DPAPI-Corrected.ps1'))}',[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'wrapper syntax error'}
function Write-IipsInfo { param($message) }
function Record { param($id,$state,$message) }
function Need { param($path,$label) if(-not (Test-Path -LiteralPath $path -PathType Leaf)){throw 'missing test source'} }
${wrapper.slice(guardStart,guardEnd)}
function Resolve-TestRoot { param([string]$Requested)
 $IrrDataDir=$Requested; $RuntimeRoot='${esc(runtime)}'
 ${startup.slice(selectionStart,selectionEnd)}
 return $dataDir
}
function Validate-WrapperRoot { param([string]$Requested)
 $IrrDataDir=$Requested
 ${wrapper.slice(wrapperStart,wrapperEnd)}
 return $IrrDataDir
}
$expected='${esc(root)}'
if (-not (Test-Path -LiteralPath $expected -PathType Container)) { throw "Synthetic selected root missing: $expected" }
if ($expected -notmatch '^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+(?:[\\/]|$))') { throw "Synthetic selected root format rejected: $expected" }
$WindowsSetupRoot='${esc(resolve('windows-setup'))}';$IrrDataDir=$expected;$DhanEgressMode='BLOCKED'
Assert-StartupForwardsCapture
$WindowsSetupRoot='${esc(oldSetup)}';$blocked=$false
try { Assert-StartupForwardsCapture } catch { $blocked=$true }; if(-not $blocked){throw 'old launcher accepted'}
if ((Resolve-TestRoot '') -ne (Join-Path '${esc(runtime)}' 'iips-data')) {throw 'default root changed'}
if ((Resolve-TestRoot $expected) -ne $expected) {throw 'selected root mismatch'}
if ((Validate-WrapperRoot $expected) -ne $expected) {throw 'wrapper root mismatch'}
foreach($bad in @('relative-path', 'C:relative', '   ', (Join-Path $expected 'missing'))) {
 $blocked=$false;try { Resolve-TestRoot $bad | Out-Null } catch {$blocked=$true};if(-not $blocked){throw 'startup accepted invalid root'}
 $blocked=$false;try { Validate-WrapperRoot $bad | Out-Null } catch {$blocked=$true};if(-not $blocked){throw 'wrapper accepted invalid root'}
}
$dataDir=Resolve-TestRoot $expected
$TransportPort=8787;$ownerContextPath='synthetic';$marketDataBaseUrl='http://127.0.0.1:8791';$marketDataTransportToken='synthetic'
${startup.slice(envStart,envEnd)}
${startup.slice(viteStart,viteEnd)}
if($transportEnv['IIPS_DATA_DIR'] -ne $expected -or $viteEnv['IIPS_DATA_DIR'] -ne $expected){throw 'IRR launch environment mismatch'}
[Environment]::SetEnvironmentVariable('IIPS_DATA_DIR',$transportEnv['IIPS_DATA_DIR'],'Process')
$child=& (Join-Path $PSHOME 'powershell.exe') -NoProfile -NonInteractive -Command '$env:IIPS_DATA_DIR'
if($LASTEXITCODE -ne 0 -or $child -ne $expected){throw 'child environment mismatch'}
Write-Output 'PASS'`;
  const ps=join(process.env.SystemRoot ?? 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const r=spawnSync(ps,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(program,'utf16le').toString('base64')],{encoding:'utf8'});
  assert.equal(r.status,0,`${r.stdout}\n${r.stderr}`); assert.match(r.stdout,/PASS/);
 } finally {rmSync(dir,{recursive:true,force:true});}
});
