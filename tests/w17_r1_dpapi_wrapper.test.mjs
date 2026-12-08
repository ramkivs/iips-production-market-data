// Synthetic only. This suite does not read a real credential or call a daemon/vendor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const script = resolve('evidence/dhan-w17-e4/scripts/Invoke-W17R1WithDpapi.ps1');
const source = readFileSync(script, 'utf8');
const synthetic = 'synthetic-r1-credential-5739';

test('R1 helper subprocesses do not inherit transport credentials', async () => {
  const { execFileWithoutTransportToken } = await import('../evidence/dhan-w17-e4/scripts/w17-r1-capture.mjs');
  const env = {
    SystemRoot: process.env.SystemRoot ?? '', PATH: process.env.PATH ?? '',
    IIPS_MARKET_DATA_TRANSPORT_TOKEN: synthetic,
    iips_market_data_transport_token: synthetic,
    W17_SYNTHETIC_MARKER: 'present',
  };
  const output = execFileWithoutTransportToken(process.execPath, ['-e',
    `const keys = Object.keys(process.env).filter(k => k.toUpperCase() === 'IIPS_MARKET_DATA_TRANSPORT_TOKEN');
     process.stdout.write(JSON.stringify({keys, marker: process.env.W17_SYNTHETIC_MARKER}));`
  ], { encoding: 'utf8', env });
  assert.deepEqual(JSON.parse(output), { keys: [], marker: 'present' });
  assert.equal(env.IIPS_MARKET_DATA_TRANSPORT_TOKEN, synthetic);
  assert.equal(env.iips_market_data_transport_token, synthetic);
  const r1 = readFileSync(resolve('evidence/dhan-w17-e4/scripts/w17-r1-capture.mjs'), 'utf8');
  assert.equal((r1.match(/\bexecFileSync\(/g) ?? []).length, 1, 'all R1 subprocesses must use the sanitized helper');
});

test('R1 loopback fetch requests connection closure without changing its request scope', async () => {
  const { makeR1LoopbackFetchOptions } = await import('../evidence/dhan-w17-e4/scripts/w17-r1-capture.mjs');
  const signal = new AbortController().signal;
  const opts = makeR1LoopbackFetchOptions({ token: synthetic, correlationId: 'synthetic-action', body: '{"forceRefresh":true}', signal });
  assert.equal(opts.method, 'POST');
  assert.equal(opts.headers.Authorization, `Bearer ${synthetic}`);
  assert.equal(opts.headers.Connection, 'close');
  assert.equal(opts.headers['X-IIPS-Action-Id'], 'synthetic-action');
  assert.equal(opts.body, '{"forceRefresh":true}');
  assert.equal(opts.redirect, 'error');
  assert.equal(opts.signal, signal);
  const r1 = readFileSync(resolve('evidence/dhan-w17-e4/scripts/w17-r1-capture.mjs'), 'utf8');
  assert.match(r1, /await fetch\(`http:\/\/127\.0\.0\.1:\$\{port\}\/v1\/historical`, makeR1LoopbackFetchOptions\(/);
});

test('R1 loopback failure diagnostics expose only fixed error categories', async () => {
  const { classifyR1LoopbackFailure } = await import('../evidence/dhan-w17-e4/scripts/w17-r1-capture.mjs');
  assert.equal(classifyR1LoopbackFailure({ cause: { code: 'UND_ERR_SOCKET', message: synthetic } }), 'UND_ERR_SOCKET');
  assert.equal(classifyR1LoopbackFailure({ cause: { code: 'ECONNRESET' } }), 'ECONNRESET');
  assert.equal(classifyR1LoopbackFailure({ name: 'TimeoutError', message: synthetic }), 'TIMEOUT');
  assert.equal(classifyR1LoopbackFailure({ name: 'AbortError' }), 'ABORTED');
  assert.equal(classifyR1LoopbackFailure({ code: synthetic, cause: { code: synthetic }, message: synthetic }), 'UNKNOWN');
  assert.equal(classifyR1LoopbackFailure(null), 'UNKNOWN');
});

test('default preflight stops before token access and child execution', () => {
  const main = source.slice(source.indexOf('function Invoke-R1Main'));
  const dry = main.indexOf('if (-not $Execute)');
  const auth = main.indexOf('if (-not $AuthorizeR1Pair)');
  const token = main.indexOf('$token = Get-R1ExistingTransportToken');
  const child = main.indexOf('$exitCode = Invoke-R1NodeChild');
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

test('child args are fixed to the approved candidate, never carry a credential and reject redirects in R1', () => {
  const args = source.slice(source.indexOf('$start.Arguments ='), source.indexOf('$start.EnvironmentVariables.Clear()'));
  assert.match(args, /--execute --company-id EQ_INFY_IN/);
  assert.match(args, /--from 2026-11-25 --to 2026-11-27/);
  assert.doesNotMatch(args, /\$TransportToken|\$token/);
  const r1 = readFileSync(resolve('evidence/dhan-w17-e4/scripts/w17-r1-capture.mjs'), 'utf8');
  assert.match(r1, /redirect: 'error'/);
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
  const root = mkdtempSync(join(tmpdir(), 'w17-r1-mock-'));
  try {
    const tool = join(root, 'evidence', 'dhan-w17-e4', 'scripts', 'w17-r1-capture.mjs');
    const secret = join(root, 'runtime', 'secrets', 'market-data-transport-token.dpapi');
    const capture = join(root, 'capture with space');
    const output = join(root, 'new output');
    mkdirSync(dirname(tool), { recursive: true }); writeFileSync(tool, '// synthetic\n');
    mkdirSync(dirname(secret), { recursive: true }); writeFileSync(secret, 'synthetic protected placeholder');
    if (scenario !== 'missing-capture') mkdirSync(capture);
    if (scenario === 'existing-output') mkdirSync(output);
    const args = scenario === 'dry' ? '' : scenario === 'execute-only' ? '-Execute' :
      scenario === 'auth-only' ? '-AuthorizeR1Pair' : '-Execute -AuthorizeR1Pair';
    const code = String.raw`
$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN = 'parent-synthetic-not-the-child-token'
. '${psQuote(script)}' ${args} -IpdRoot '${psQuote(root)}' -InstallRoot '${psQuote(root)}' -CaptureDir '${psQuote(capture)}' -OutputDir '${psQuote(output)}' -NodeExecutable '${psQuote(process.execPath)}'
function Get-R1ExistingTransportToken {
  param([string]$SecretFile)
  Write-Host 'MOCK_TOKEN_READ'
  if ($env:W17_SCENARIO -eq 'token-error') { throw 'synthetic-r1-credential-5739' }
  if ($env:W17_SCENARIO -eq 'short-token') { return 'short' }
  return 'synthetic-r1-credential-5739'
}
function Invoke-R1NodeChild {
  param($NodePath,$ToolPath,$Root,$CapturePath,$PackagePath,$Port,$TransportToken)
  if ($TransportToken -cne 'synthetic-r1-credential-5739') { throw 'unexpected token' }
  Write-Host 'MOCK_CHILD'
  if ($env:W17_SCENARIO -eq 'child-error') { throw 'synthetic-r1-credential-5739' }
  return 0
}
$rc = Invoke-R1Main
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
  const root = mkdtempSync(join(tmpdir(), 'w17-r1-child-'));
  try {
    const tokenFile = join(root, 'synthetic-protected.txt');
    const childFile = join(root, 'synthetic child.mjs');
    writeFileSync(childFile, `
      import assert from 'node:assert/strict';
      assert.equal(process.env.IIPS_MARKET_DATA_TRANSPORT_TOKEN, ${JSON.stringify(synthetic)});
      assert.equal(process.env.W17_UNRELATED_SECRET, undefined);
      assert.equal(process.env.NODE_OPTIONS, undefined);
      assert.ok(process.argv.includes('--execute'));
      assert.ok(process.argv.includes('2026-11-25'));
      console.log(${JSON.stringify(synthetic)});
      console.error(${JSON.stringify(synthetic)});
    `);
    const code = String.raw`
$ProgressPreference = 'SilentlyContinue'
Write-Host 'MOCK_STAGE=starting'
. '${psQuote(script)}'
Write-Host 'MOCK_STAGE=loaded'
$secured = ConvertTo-SecureString 'synthetic-r1-credential-5739' -AsPlainText -Force
Write-Host 'MOCK_STAGE=secure-string'
try { ConvertFrom-SecureString $secured | Set-Content -LiteralPath '${psQuote(tokenFile)}' -NoNewline } finally { $secured.Dispose() }
Write-Host 'MOCK_STAGE=protected'
$token = Get-R1ExistingTransportToken '${psQuote(tokenFile)}'
Write-Host 'MOCK_STAGE=decrypted'
try {
  if ($token -cne 'synthetic-r1-credential-5739') { throw 'synthetic DPAPI roundtrip failed' }
  $env:W17_UNRELATED_SECRET = 'synthetic-unrelated-should-not-inherit'
  Write-Host 'MOCK_STAGE=launching-child'
  $code = Invoke-R1NodeChild '${psQuote(process.execPath)}' '${psQuote(childFile)}' '${psQuote(root)}' '${psQuote(root)}' '${psQuote(join(root, 'out with space'))}' 8791 $token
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
