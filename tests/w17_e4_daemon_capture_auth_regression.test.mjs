// Synthetic-only safeguards for the W-17 E4 capture preflight. Never makes a vendor request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';

const script = resolve('evidence/dhan-w17-e4/scripts/attempt3/Test-W17E4-DaemonCaptureConfig.ps1');
const source = readFileSync(script, 'utf8');
const synthetic = 'w17-synthetic-transport-token-0912';

test('retains the secure prompt and BSTR disposal before using the managed string', () => {
  assert.match(source, /Read-Host[^\n]*-AsSecureString/);
  const conversion = source.indexOf('::PtrToStringBSTR($tokenBstr)');
  const cleanup = source.indexOf('::ZeroFreeBSTR($tokenBstr)', conversion);
  const request = source.indexOf('Authorization = "Bearer $token"', cleanup);
  assert.ok(conversion >= 0 && conversion < cleanup && cleanup < request);
  const between = source.slice(conversion, request);
  assert.match(between, /if \(\[string\]::IsNullOrWhiteSpace\(\$token\)\) \{\s*\$token = \$null/);
  const nullAssignments = [...between.matchAll(/\$token\s*=\s*\$null/g)];
  assert.equal(nullAssignments.length, 1, 'only an empty prompted value is cleared before requests');
  assert.match(source, /\$secureToken\.Dispose\(\)/);
  assert.match(source, /\} finally \{\s*\$token = \$null\s*\}\s*$/);
  assert.doesNotMatch(source, /\$\(\$token\.Length\)/);
});

test('does not claim that an HTTP error proves the token is different', () => {
  assert.doesNotMatch(source, /A 401 means this session holds a different token/);
  assert.match(source, /A 401 alone does not distinguish/);
});

test('no-token diagnostics and freshness are gated before their GETs', () => {
  const diagnostics = source.slice(source.indexOf('$diag = $null'), source.indexOf('$egressMode    = $null'));
  assert.match(diagnostics, /if \(\[string\]::IsNullOrWhiteSpace\(\$token\)\)[\s\S]*?blocked[\s\S]*?\} else \{[\s\S]*?Invoke-WebRequest/);
  const freshness = source.slice(source.indexOf('$calendarMode = $null'), source.indexOf("if ($calendarMode -eq 'LEGACY_ELAPSED_UNQUALIFIED')"));
  assert.match(freshness, /if \(\[string\]::IsNullOrWhiteSpace\(\$token\)\)[\s\S]*?blocked[\s\S]*?\} else \{[\s\S]*?Invoke-WebRequest/);
  assert.match(source, /if \(\$null -ne \$diag -and \$egressMode/);
});

test('capture environment in a different session is not treated as proof of daemon misconfiguration', () => {
  const section = source.slice(source.indexOf('$shellCapture ='), source.indexOf('$token = [string]'));
  assert.doesNotMatch(section, /\$failures\.Add/);
  assert.match(section, /empirically against the validator directory/);
});

test('credentialed local requests do not follow redirects and execute is failure-gated', () => {
  const requests = source.match(/Invoke-WebRequest[^\n]*-MaximumRedirection 0/g) ?? [];
  assert.equal(requests.length, 4);
  const gate = source.indexOf("NOT_PROVEN -- refusing to spend a vendor request");
  const post = source.indexOf('Invoke-WebRequest -Uri $probeUrl -Method POST');
  assert.ok(gate >= 0 && gate < post);
});

test('quote capture attribution stays provisional and retained evidence is not deleted', () => {
  assert.match(source, /PROVISIONAL -- a matching capture appeared/);
  assert.match(source, /Exclusive daemon use and independent review are required/);
  assert.doesNotMatch(source, /Remove-Item -LiteralPath <each path above>/);
});

const winPs = process.platform === 'win32' && process.env.SystemRoot
  ? join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : null;
const shell = winPs && existsSync(winPs) ? winPs : null;
// The runtime tests override every daemon/HTTP call. They never contact an actual listener.
function runScenario(scenario) {
  const quotedScript = script.replaceAll("'", "''");
  const ps = String.raw`
$scenario = $env:W17_TEST_SCENARIO
function global:Read-Host {
  param([string]$Prompt, [switch]$AsSecureString)
  Write-Host 'MOCK_PROMPT'
  if ($scenario -eq 'empty') { return [System.Security.SecureString]::new() }
  if ($scenario -eq 'whitespace') { return (ConvertTo-SecureString '   ' -AsPlainText -Force) }
  return (ConvertTo-SecureString 'w17-synthetic-transport-token-0912' -AsPlainText -Force)
}
function global:Get-NetTCPConnection {
  [CmdletBinding()] param($LocalPort, $State)
  return [pscustomobject]@{ OwningProcess = 4321 }
}
function global:Get-Process {
  [CmdletBinding()] param($Id)
  return [pscustomobject]@{ ProcessName = 'node'; StartTime = (Get-Date) }
}
function global:Get-CimInstance {
  [CmdletBinding()] param($ClassName, $Filter)
  return [pscustomobject]@{ CommandLine = 'node dhan_local_daemon.js' }
}
function global:Invoke-WebRequest {
  [CmdletBinding()] param($Uri, [switch]$UseBasicParsing, $TimeoutSec, $MaximumRedirection, $Headers)
  if ($Headers.Authorization -cne 'Bearer w17-synthetic-transport-token-0912') { throw 'synthetic header mismatch' }
  if ($Uri -match '/v1/diagnostics$') {
    Write-Host 'MOCK_DIAGNOSTICS'
    if ($scenario -eq 'reject') { throw 'synthetic refusal' }
    return [pscustomobject]@{ Content = '{"vendorEgressMode":"IPD_SERVER_HTTPS","providerQualification":"NOT_VENDOR_QUALIFIED","providerState":"CONFIGURED","credentialResolutionOutcome":"CREDENTIALS_RESOLVED","qualifiedMappingsLoaded":1,"requestCounters":{"vendorRequestsTotal":0}}' }
  }
  if ($Uri -match '/v1/freshness\?') {
    Write-Host 'MOCK_FRESHNESS'
    if ($scenario -eq 'reject') { throw 'synthetic refusal' }
    return [pscustomobject]@{ Content = '{"calendarMode":"SESSION_CALENDAR_CONFIGURED"}' }
  }
  throw 'unexpected mocked route; no network permitted'
}
$env:IIPS_DHAN_HTTP_CAPTURE_PATH = if ($scenario -eq 'different-capture') { 'C:\separate-session' } else { 'C:\validator-captures' }
if ($scenario -eq 'environment' -or $scenario -eq 'different-capture') {
  $env:IIPS_MARKET_DATA_TRANSPORT_TOKEN = 'w17-synthetic-transport-token-0912'
} else {
  Remove-Item Env:\IIPS_MARKET_DATA_TRANSPORT_TOKEN -ErrorAction SilentlyContinue
}
& '${quotedScript}' -IpdRoot 'C:\synthetic-ipd' -CaptureDir 'C:\validator-captures'
`;
  const env = { ...process.env, W17_TEST_SCENARIO: scenario };
  delete env.IIPS_MARKET_DATA_TRANSPORT_TOKEN;
  return spawnSync(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ps], { env, encoding: 'utf8', timeout: 30000 });
}
for (const scenario of ['prompt', 'environment', 'different-capture', 'empty', 'whitespace', 'reject']) {
  test(`Windows PowerShell mocked preflight: ${scenario}`, { skip: !shell && 'Windows PowerShell 5.1 unavailable' }, () => {
    const r = runScenario(scenario); const out = `${r.stdout}\n${r.stderr}`;
    assert.equal(r.error, undefined);
    assert.ok(!out.includes(synthetic), 'must not reveal even the synthetic credential');
    assert.ok(!out.includes('A 401 means this session holds a different token'));
    if (scenario === 'empty' || scenario === 'whitespace') {
      assert.equal(r.status, 1, out); assert.match(out, /authenticated daemon checks are blocked/i);
      assert.doesNotMatch(out, /MOCK_DIAGNOSTICS|MOCK_FRESHNESS|unrecognised vendorEgressMode/);
    } else if (scenario === 'reject') {
      assert.equal(r.status, 1, out); assert.match(out, /MOCK_DIAGNOSTICS/); assert.match(out, /MOCK_FRESHNESS/);
      assert.match(out, /cause is not established/);
    } else {
      assert.equal(r.status, 0, out); assert.match(out, /MOCK_DIAGNOSTICS/); assert.match(out, /MOCK_FRESHNESS/);
      if (scenario === 'prompt') assert.match(out, /MOCK_PROMPT/);
      else assert.doesNotMatch(out, /MOCK_PROMPT/);
    }
  });
}
