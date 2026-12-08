// Synthetic only. This suite does not read a real credential or call a daemon/vendor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const script = resolve('evidence/dhan-w17-e4/scripts/thyrocare/Invoke-W17ShortWithDpapi.ps1');
const source = readFileSync(script, 'utf8');
const synthetic = 'synthetic-short-credential-5739';

test('default preflight stops before token access and child execution', () => {
  const main = source.slice(source.indexOf('function Invoke-ShortMain'));
  const dry = main.indexOf('if (-not $Execute)');
  const auth = main.indexOf('if (-not $AuthorizeShortWindow)');
  const token = main.indexOf('$token = Get-ShortExistingTransportToken');
  const child = main.indexOf('$exitCode = Invoke-ShortNodeChild');
  assert.ok(dry >= 0 && dry < auth && auth < token && token < child);
  assert.match(main.slice(dry, auth), /return 0/);
  assert.match(main.slice(auth, token), /CaptureDir[\s\S]*OutputDir[\s\S]*refusing overwrite/);
});

test('DPAPI conversion is transient and child receives only its own credential environment', () => {
  assert.match(source, /ConvertTo-SecureString -String \$protectedText/);
  assert.match(source, /SecureStringToBSTR\(\$secureToken\)/);
  assert.match(source, /ZeroFreeBSTR\(\$tokenPointer\)/);
  assert.match(source, /\$secureToken\.Dispose\(\)/);
  assert.match(source, /\$token = \$null/);
  assert.match(source, /\$start\.EnvironmentVariables\.Clear\(\)/);
  assert.match(source, /EnvironmentVariables\['IIPS_MARKET_DATA_TRANSPORT_TOKEN'\] = \$TransportToken/);
  assert.match(source, /EnvironmentVariables\.Remove\('IIPS_MARKET_DATA_TRANSPORT_TOKEN'\)/);
  assert.doesNotMatch(source, /\$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN\s*=/i);
  assert.doesNotMatch(source, /Write-(?:Host|Output|Error)[^\n]*(?:\$token|\$TransportToken|\$protectedText)/i);
  assert.doesNotMatch(source, /(?:Set-Content|Out-File|WriteAllText|Start-Transcript|Read-Host)/i);
});

test('child args are fixed to the approved candidate, never carry a credential and reject redirects in short-window', () => {
  const args = source.slice(source.indexOf('$start.Arguments ='), source.indexOf('$start.EnvironmentVariables.Clear()'));
  assert.match(args, /--execute --authorize-short-window/);
  assert.doesNotMatch(args, /--company-id|--from|--to/);
  assert.doesNotMatch(args, /\$TransportToken|\$token/);
  const code = readFileSync(resolve('evidence/dhan-w17-e4/scripts/thyrocare/w17-short-window-capture.mjs'), 'utf8');
  assert.match(code, /redirect: 'error'/);
  assert.match(source, /RedirectStandardOutput = \$true/);
  assert.match(source, /RedirectStandardError = \$true/);
  assert.match(source, /ReadToEndAsync\(\)/);
  assert.match(source, /unsupported characters/);
});

const shell = process.platform === 'win32' && process.env.SystemRoot
  ? join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : null;
const windowsPs = shell && existsSync(shell) ? shell : null;
const psQuote = (s) => s.replaceAll("'", "''");
// Use an encoded UTF-16 command, matching the standalone Windows diagnostic.
const psCommand = (code) => ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64')];

function runScenario(scenario) {
  const root = mkdtempSync(join(tmpdir(), 'w17-short-mock-'));
  try {
    const tool = join(root, 'evidence', 'dhan-w17-e4', 'scripts', 'thyrocare', 'w17-short-window-capture.mjs');
    const secret = join(root, 'runtime', 'secrets', 'market-data-transport-token.dpapi');
    const capture = join(root, 'capture with space');
    const output = join(root, 'new output');
    mkdirSync(dirname(tool), { recursive: true }); writeFileSync(tool, '// synthetic\n');
    mkdirSync(dirname(secret), { recursive: true }); writeFileSync(secret, 'synthetic protected placeholder');
    if (scenario !== 'missing-capture') mkdirSync(capture);
    if (scenario === 'existing-output') mkdirSync(output);
    const args = scenario === 'dry' ? '' : scenario === 'execute-only' ? '-Execute' :
      scenario === 'auth-only' ? '-AuthorizeShortWindow' : '-Execute -AuthorizeShortWindow';
    const code = String.raw`
$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN = 'parent-synthetic-not-the-child-token'
. '${psQuote(script)}' ${args} -IpdRoot '${psQuote(root)}' -InstallRoot '${psQuote(root)}' -CaptureDir '${psQuote(capture)}' -OutputDir '${psQuote(output)}' -NodeExecutable '${psQuote(process.execPath)}'
function Get-ShortExistingTransportToken {
  param([string]$SecretFile)
  Write-Host 'MOCK_TOKEN_READ'
  if ($env:W17_SCENARIO -eq 'token-error') { throw 'synthetic-short-credential-5739' }
  if ($env:W17_SCENARIO -eq 'short-token') { return 'short' }
  return 'synthetic-short-credential-5739'
}
function Invoke-ShortNodeChild {
  param($NodePath,$ToolPath,$Root,$CapturePath,$PackagePath,$Port,$TransportToken)
  if ($TransportToken -cne 'synthetic-short-credential-5739') { throw 'unexpected token' }
  Write-Host 'MOCK_CHILD'
  if ($env:W17_SCENARIO -eq 'child-error') { throw 'synthetic-short-credential-5739' }
  return 0
}
$rc = Invoke-ShortMain
if ($env:IIPS_MARKET_DATA_TRANSPORT_TOKEN -cne 'parent-synthetic-not-the-child-token') { throw 'parent environment changed' }
Write-Host ('MOCK_RC=' + $rc)
`;
    const env = { W17_SCENARIO: scenario };
    for (const key of ['SystemRoot', 'WINDIR', 'SystemDrive', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'OS']) {
      if (process.env[key]) env[key] = process.env[key];
    }
    return spawnSync(windowsPs, psCommand(code), { encoding: 'utf8', env, timeout: 30000 });
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test('Windows PowerShell synthetic DPAPI conversion and child-only environment', { skip: !windowsPs && 'Windows PowerShell 5.1 unavailable' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'w17-short-child-'));
  try {
    const tokenFile = join(root, 'synthetic-protected.txt');
    const childFile = join(root, 'synthetic child.mjs');
    writeFileSync(childFile, `
      import assert from 'node:assert/strict';
      assert.equal(process.env.IIPS_MARKET_DATA_TRANSPORT_TOKEN, ${JSON.stringify(synthetic)});
      assert.equal(process.env.W17_UNRELATED_SECRET, undefined);
      assert.equal(process.env.NODE_OPTIONS, undefined);
      assert.ok(process.argv.includes('--execute'));
      assert.ok(process.argv.includes('--authorize-short-window'));
      console.log(${JSON.stringify(synthetic)});
      console.error(${JSON.stringify(synthetic)});
    `);
    const code = String.raw`
$ProgressPreference = 'SilentlyContinue'
Write-Host 'MOCK_STAGE=starting'
. '${psQuote(script)}'
Write-Host 'MOCK_STAGE=loaded'
$secured = ConvertTo-SecureString 'synthetic-short-credential-5739' -AsPlainText -Force
Write-Host 'MOCK_STAGE=secure-string'
try { ConvertFrom-SecureString $secured | Set-Content -LiteralPath '${psQuote(tokenFile)}' -NoNewline } finally { $secured.Dispose() }
Write-Host 'MOCK_STAGE=protected'
$token = Get-ShortExistingTransportToken '${psQuote(tokenFile)}'
Write-Host 'MOCK_STAGE=decrypted'
try {
  if ($token -cne 'synthetic-short-credential-5739') { throw 'synthetic DPAPI roundtrip failed' }
  $env:W17_UNRELATED_SECRET = 'synthetic-unrelated-should-not-inherit'
  Write-Host 'MOCK_STAGE=launching-child'
  $code = Invoke-ShortNodeChild '${psQuote(process.execPath)}' '${psQuote(childFile)}' '${psQuote(root)}' '${psQuote(root)}' '${psQuote(join(root, 'out with space'))}' 8791 $token
  if ($code -ne 0) { throw 'synthetic child failed' }
  Write-Host 'MOCK_CHILD_ENV_OK'
} finally { $token = $null; Remove-Item Env:\W17_UNRELATED_SECRET -ErrorAction SilentlyContinue }
`;
    const env = {};
    for (const key of ['SystemRoot', 'WINDIR', 'SystemDrive', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'COMSPEC', 'OS']) {
      if (process.env[key]) env[key] = process.env[key];
    }
    const r = spawnSync(windowsPs, psCommand(code), { encoding: 'utf8', env, timeout: 60000 });
    const output = `${r.stdout}\n${r.stderr}`;
    assert.equal(r.status, 0, output);
    assert.match(output, /MOCK_CHILD_ENV_OK/);
    assert.ok(!output.includes(synthetic), 'child output must not expose the synthetic credential');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

for (const scenario of ['dry', 'execute-only', 'auth-only', 'missing-capture', 'existing-output', 'token-error', 'short-token', 'child-error', 'authorized-mocked']) {
  test(`Windows PowerShell mocked wrapper: ${scenario}`, { skip: !windowsPs && 'Windows PowerShell 5.1 unavailable' }, () => {
    const r = runScenario(scenario);
    const out = `${r.stdout}\n${r.stderr}`;
    assert.equal(r.status, 0, out);
    assert.ok(!out.includes(synthetic), 'must not expose the synthetic credential');
    if (scenario === 'dry' || scenario === 'auth-only') {
      assert.match(out, /MOCK_RC=0/); assert.doesNotMatch(out, /MOCK_TOKEN_READ|MOCK_CHILD/);
    } else if (['execute-only', 'missing-capture', 'existing-output'].includes(scenario)) {
      assert.match(out, /MOCK_RC=2/); assert.doesNotMatch(out, /MOCK_TOKEN_READ|MOCK_CHILD/);
    } else if (scenario === 'authorized-mocked') {
      assert.match(out, /MOCK_RC=0/); assert.match(out, /MOCK_TOKEN_READ/); assert.match(out, /MOCK_CHILD/);
    } else {
      assert.match(out, /MOCK_RC=2/); assert.match(out, /MOCK_TOKEN_READ/);
      if (scenario === 'child-error') assert.match(out, /MOCK_CHILD/); else assert.doesNotMatch(out, /MOCK_CHILD/);
    }
  });
}
