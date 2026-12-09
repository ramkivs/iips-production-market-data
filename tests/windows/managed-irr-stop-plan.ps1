# Pure mocked process/manifest tests; no process is started or terminated.
$ErrorActionPreference = 'Stop'
$script:fake = @{}
function Get-CimInstance {
  param($ClassName, $Filter, $ErrorAction)
  if ($Filter -notmatch '^ProcessId = (\d+)$') { throw 'unexpected filter' }
  return $script:fake[[int]$Matches[1]]
}
$errors = $null; $tokens = $null
$ast = [Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '../../windows-setup/06-Stop-IipsServers.ps1'), [ref]$tokens, [ref]$errors)
if ($errors.Count -gt 0) { throw "Stop script parser errors: $errors" }
$definition = $ast.Find({ param($a) $a -is [Management.Automation.Language.FunctionDefinitionAst] -and $a.Name -eq 'Get-IipsVerifiedIrrLauncher' }, $true)
if ($null -eq $definition) { throw 'missing planner' }
Invoke-Expression $definition.Extent.Text
$base = [datetime]::SpecifyKind([datetime]'2026-12-09T10:00:00', [DateTimeKind]::Utc)
$root = Join-Path $env:SystemDrive 'iips-test\irr'
function Reset-Fake {
  $script:fake = @{
    101 = [pscustomobject]@{ ProcessId=101; ParentProcessId=99; Name='cmd.exe'; CommandLine='cmd.exe /c npm.cmd run server:dev'; CreationDate=$base }
    102 = [pscustomobject]@{ ProcessId=102; ParentProcessId=101; Name='node.exe'; CommandLine='npm'; CreationDate=$base.AddSeconds(1) }
    103 = [pscustomobject]@{ ProcessId=103; ParentProcessId=102; Name='node.exe'; CommandLine="node $root\frontend\server\executive-transport.ts"; CreationDate=$base.AddSeconds(2) }
  }
  $script:records = @([pscustomobject]@{Label='irr-transport';Pid=101;IrrRoot=$root;ManifestWrittenUtc=$base.AddSeconds(3)})
}
function Assert-Plan([bool]$Expected, [string]$Why) {
  $actual = Get-IipsVerifiedIrrLauncher -ListenerPid 103 -Label 'irr-transport' -Records $script:records
  if (($null -ne $actual) -ne $Expected) { throw "Unexpected plan result: $Why" }
  if ($Expected -and ($actual.Pid -ne 101 -or $actual.ListenerPid -ne 103)) { throw "Wrong process: $Why" }
  Write-Host "PASS $Why"
}
Reset-Fake; Assert-Plan $true 'verified tree'
Reset-Fake; $script:fake[103].ParentProcessId=99; Assert-Plan $false 'recorded PID not ancestor'
Reset-Fake; $script:fake[101].CreationDate=$base.AddSeconds(4); Assert-Plan $false 'reused PID newer than child'
Reset-Fake; $script:records[0].ManifestWrittenUtc=$base.AddSeconds(-1); Assert-Plan $false 'launcher newer than manifest'
Reset-Fake; $script:records[0].IrrRoot=Join-Path $env:SystemDrive 'other'; Assert-Plan $false 'different root'
Reset-Fake; $script:records[0].IrrRoot=$root.Substring(0,$root.Length-1); Assert-Plan $false 'root prefix is not a directory'
Reset-Fake; $script:fake[102].Name='cmd.exe'; $script:fake[102].CommandLine='npm.cmd run server:dev'; $script:records += [pscustomobject]@{Label='irr-transport';Pid=102;IrrRoot=$root;ManifestWrittenUtc=$base.AddSeconds(3)}; Assert-Plan $false 'ambiguous launchers'
Reset-Fake; $script:fake[101].Name='browser.exe'; Assert-Plan $false 'not cmd launcher'
Reset-Fake; $script:fake[101].CommandLine='cmd /c npm.cmd run dev'; Assert-Plan $false 'wrong script'
Reset-Fake; $script:fake[103].CommandLine='node unrelated'; Assert-Plan $false 'wrong listener'
Reset-Fake; $script:records[0].Label='irr-frontend'; Assert-Plan $false 'wrong label'
Reset-Fake; $script:fake[102].CreationDate=$base.AddSeconds(3); Assert-Plan $false 'parent created after child'
Reset-Fake; $script:fake[102].ParentProcessId=102; Assert-Plan $false 'cycle'
Reset-Fake; $script:fake.Remove(102); Assert-Plan $false 'missing intermediate process'
Reset-Fake; $script:fake[101].CommandLine=$null; Assert-Plan $false 'unreadable launcher'
Reset-Fake; $script:fake[103].CommandLine=$null; Assert-Plan $false 'unreadable listener'
Reset-Fake; $script:records += $script:records[0]; Assert-Plan $true 'duplicate same manifest'
Reset-Fake; $script:fake[101].CommandLine='cmd /c npm.cmd run dev -- --host localhost'; $script:fake[103].CommandLine="node $root\frontend\node_modules\vite\bin\vite.js"; $script:records[0].Label='irr-frontend'
$p = Get-IipsVerifiedIrrLauncher -ListenerPid 103 -Label 'irr-frontend' -Records $script:records
if ($null -eq $p -or $p.Pid -ne 101) { throw 'frontend plan failed' }
Write-Host 'PASS frontend plan'
