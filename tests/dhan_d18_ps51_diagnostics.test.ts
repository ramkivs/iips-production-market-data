/**
 * Targeted regression suite for the D-18 PowerShell 5.1 diagnostic tooling:
 *   - scripts/Test-D18EnvironmentAndProcess.ps1 (Diagnostic A)
 *   - scripts/Test-D18CapturePath.ps1 (Diagnostic B)
 *   - scripts/Collect-D18DiagnosticEvidence.ps1 (Diagnostic C)
 *
 * Covers the three failures observed on the first Windows host run (2026-11-28):
 *   1. Windows PowerShell 5.1 `Argument types do not match` on `@($list)` over
 *      `New-Object System.Collections.Generic.List[object]` in Diagnostic A
 *      (`[02-port-and-process]`) and Diagnostic C (`[04-summary-and-hashes]`).
 *   2. HTTP 401 from `GET http://127.0.0.1:8791/v1/health` in Diagnostic B:
 *      verifying the strict Bearer authentication contract, token syntax checks,
 *      distinguishing auth rejection vs daemon outage vs foreign listener, and
 *      always persisting structured diagnostic output.
 *   3. Diagnostic C collector completion (`05-summary.txt`, `manifest.json`,
 *      `SHA256SUMS.txt`) under partial failures, HTTP 401, missing PID manifests,
 *      missing/locked logs, and failed Diagnostic A — never reporting partial
 *      bundles as a passing D-18 preflight.
 *
 * Zero vendor network calls are ever made. Native PowerShell 5.1 execution tests
 * run automatically on Windows (`windows-latest` CI via `powershell.exe`).
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { armDepthCapture } from '../src/providers/dhan/dhan_depth_capture.js';
import type {
  DhanCredentialMaterial,
  DhanCredentialResolver,
  DhanProviderConfig,
} from '../src/providers/dhan/dhan_config.js';
import { startMarketDataDaemon } from '../src/providers/dhan/dhan_local_daemon.js';
import type {
  LocalHostVaultBackendReadiness,
  LocalHostVaultDhanCredentialResolver,
} from '../src/providers/dhan/dhan_local_vault_resolver.js';
import type {
  DhanHttpRequest,
  DhanHttpResponse,
  DhanHttpTransport,
} from '../src/providers/dhan/dhan_api_client.js';

const SCRIPT_A = resolve('scripts/Test-D18EnvironmentAndProcess.ps1');
const SCRIPT_B = resolve('scripts/Test-D18CapturePath.ps1');
const SCRIPT_C = resolve('scripts/Collect-D18DiagnosticEvidence.ps1');
const VALIDATOR_PY = resolve('windows-setup/.validate-scripts.py');
const IS_WINDOWS = process.platform === 'win32';
const PS51_EXE = IS_WINDOWS
  ? join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : '';

class ZeroCallTransport implements DhanHttpTransport {
  public readonly calls: DhanHttpRequest[] = [];
  public async send(req: DhanHttpRequest): Promise<DhanHttpResponse> {
    this.calls.push(req);
    throw new Error('ZeroCallTransport must never receive any vendor request during read-only diagnostics');
  }
}

function createSyntheticCredentialResolver(): LocalHostVaultDhanCredentialResolver {
  const readiness: LocalHostVaultBackendReadiness = {
    backendId: 'SYNTHETIC_D18_PS51_VAULT',
    liveResolutionSupported: true,
    prerequisiteSummary: 'SYNTHETIC_TEST_READY',
  };
  const resolver: DhanCredentialResolver & {
    describeBackendReadiness: () => LocalHostVaultBackendReadiness;
    probeBackendReadiness: () => Promise<LocalHostVaultBackendReadiness>;
  } = {
    async resolve(_config: DhanProviderConfig): Promise<DhanCredentialMaterial | null> {
      return {
        clientId: 'TEST_SYNTH_CLIENT_D18',
        accessToken: 'TEST_SYNTH_ACCESS_D18',
      };
    },
    describeBackendReadiness() {
      return readiness;
    },
    async probeBackendReadiness() {
      return readiness;
    },
  };
  return resolver as unknown as LocalHostVaultDhanCredentialResolver;
}

function buildOfflineDaemonEnv(token: string): Record<string, string | undefined> {
  return {
    NODE_ENV: 'test',
    IIPS_MARKET_DATA_TRANSPORT_TOKEN: token,
    IIPS_MARKET_DATA_STATE_PATH: '',
    IIPS_DATA_DIR: '',
    IIPS_DHAN_CLIENT_ID_SECRET_PATH: 'vault://synthetic/dhan/client-id',
    IIPS_DHAN_ACCESS_TOKEN_SECRET_PATH: 'vault://synthetic/dhan/access-token',
    IIPS_DHAN_VAULT_PROVIDER: 'LOCAL_MOCK_VAULT',
    IIPS_DHAN_ACCESS_TOKEN_EXPIRES_AT: '2027-01-01T00:00:00.000Z',
    IIPS_DHAN_VAULT_BACKEND: 'disabled',
  };
}

function sha256File(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function findPythonExe(): string {
  for (const cand of ['python3', 'python']) {
    const r = spawnSync(cand, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return cand;
  }
  return 'python3';
}

function runPs51(args: string[], envOverrides: Record<string, string | undefined> = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) {
      delete env[k];
    } else {
      env[k] = v;
    }
  }
  return spawnSync(PS51_EXE, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], {
    encoding: 'utf8',
    env,
    timeout: 60_000,
  });
}

async function runPs51Async(
  args: string[],
  envOverrides: Record<string, string | undefined> = {},
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) {
      delete env[k];
    } else {
      env[k] = v;
    }
  }
  return await new Promise((resolveRun, rejectRun) => {
    const child = spawn(
      PS51_EXE,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args],
      { env, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      rejectRun(new Error(`runPs51Async timed out after 60s\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
    }, 60_000);
    child.on('error', (err) => {
      clearTimeout(timer);
      rejectRun(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolveRun({ status: code, stdout, stderr });
    });
  });
}

function createSyntheticInstallRoot(baseDir: string, options: {
  includePidManifest?: boolean;
  includeDaemonLogs?: boolean;
  daemonPid?: number;
  includeDpapiTokenFile?: boolean;
  dpapiSentinel?: string;
} = {}) {
  const installRoot = join(baseDir, 'iips');
  const ipdRoot = join(installRoot, 'iips-production-market-data');
  const runtimeRoot = join(installRoot, 'runtime');
  const logRoot = join(installRoot, 'logs');
  const captureDir = join(runtimeRoot, 'dhan-d18-depth-capture');
  const capturePath = join(captureDir, 'agi-depth.json');
  const diagnosticsRoot = join(runtimeRoot, 'dhan-d18-diagnostics');
  const setupDir = join(ipdRoot, 'windows-setup');
  const srcDhanDir = join(ipdRoot, 'src', 'providers', 'dhan');
  const distDhanDir = join(ipdRoot, 'dist', 'src', 'providers', 'dhan');

  mkdirSync(setupDir, { recursive: true });
  mkdirSync(srcDhanDir, { recursive: true });
  mkdirSync(distDhanDir, { recursive: true });
  mkdirSync(logRoot, { recursive: true });
  mkdirSync(captureDir, { recursive: true });

  for (const f of ['03-Start-IipsServers.ps1', '06-Stop-IipsServers.ps1', '07-Prepare-DepthCapture.ps1', 'Iips-Common.ps1']) {
    writeFileSync(join(setupDir, f), '# synthetic tracked setup script\n', 'utf8');
  }
  const srcContent = '// synthetic source\n';
  const distContent =
    '// synthetic compiled module\n' +
    'export const DHAN_DEPTH_CAPTURE_SEGMENT_ENV = "IIPS_DHAN_DEPTH_CAPTURE_SEGMENT";\n' +
    'export const DHAN_DEPTH_CAPTURE_SECURITY_ID_ENV = "IIPS_DHAN_DEPTH_CAPTURE_SECURITY_ID";\n' +
    'export function validateCaptureTargetSelection() { return true; }\n' +
    'export const tag = "[dhan-depth-capture] outcome=";\n';
  for (const mod of ['dhan_depth_capture', 'dhan_api_client', 'dhan_local_daemon']) {
    writeFileSync(join(srcDhanDir, `${mod}.ts`), srcContent, 'utf8');
    writeFileSync(join(distDhanDir, `${mod}.js`), distContent, 'utf8');
  }

  let errLogPath: string | null = null;
  let outLogPath: string | null = null;
  let manifestPath: string | null = null;

  if (options.includeDaemonLogs) {
    const svcDir = join(logRoot, 'services-20261128-000001');
    mkdirSync(svcDir, { recursive: true });
    errLogPath = join(svcDir, 'ipd-market-data-daemon.err.log');
    outLogPath = join(svcDir, 'ipd-market-data-daemon.out.log');
    writeFileSync(
      errLogPath,
      '[dhan-depth-capture] startup enabled=true target=NSE_EQ:1412\n' +
      'Authorization: Bearer SHOULD_BE_REDACTED_LOG_TOKEN_12345\n',
      'utf8',
    );
    writeFileSync(outLogPath, '[dhan-local-daemon] listening on 127.0.0.1:8791\n', 'utf8');
  }

  if (options.includePidManifest) {
    manifestPath = join(logRoot, 'iips-pids-20261128-000001.json');
    writeFileSync(
      manifestPath,
      JSON.stringify(
        {
          startedAtUtc: '2026-11-28T00:00:01.000Z',
          processes: [
            {
              label: 'ipd-market-data-daemon',
              pid: options.daemonPid ?? process.pid,
              errLog: errLogPath ?? '',
              outLog: outLogPath ?? '',
            },
          ],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
  }

  let dpapiPath: string | null = null;
  if (options.includeDpapiTokenFile) {
    const secretsDir = join(runtimeRoot, 'secrets');
    mkdirSync(secretsDir, { recursive: true });
    dpapiPath = join(secretsDir, 'market-data-transport-token.dpapi');
    writeFileSync(dpapiPath, options.dpapiSentinel ?? 'DPAPI_SENTINEL_NEVER_READ_OR_EMITTED_9999\n', 'utf8');
  }

  return {
    installRoot,
    ipdRoot,
    runtimeRoot,
    logRoot,
    captureDir,
    capturePath,
    diagnosticsRoot,
    errLogPath,
    outLogPath,
    manifestPath,
    dpapiPath,
  };
}

function assertSha256SumsValid(bundleDir: string, expectedFiles: string[]): void {
  const shaPath = join(bundleDir, 'SHA256SUMS.txt');
  assert.equal(existsSync(shaPath), true, `SHA256SUMS.txt must exist in ${bundleDir}`);
  const lines = readFileSync(shaPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const byFile = new Map<string, string>();
  for (const line of lines) {
    const m = /^([0-9a-f]{64})\s{2}(.+)$/.exec(line);
    assert.ok(m, `SHA256SUMS line malformed: ${line}`);
    byFile.set(m[2], m[1]);
  }
  for (const f of expectedFiles) {
    const expectedHash = byFile.get(f);
    assert.ok(expectedHash, `SHA256SUMS missing entry for ${f}`);
    const full = join(bundleDir, f);
    assert.equal(existsSync(full), true, `Expected bundle artifact missing: ${f}`);
    assert.equal(sha256File(full), expectedHash, `SHA-256 mismatch for ${f}`);
  }
}

describe('D-18 PowerShell 5.1 diagnostic remediation & regression tests', () => {
  it('D18-PS51-01: structural validator passes all 3 D-18 scripts and rejects @($genericList) regression', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'iips-d18-val-'));
    try {
      for (const s of [SCRIPT_A, SCRIPT_B, SCRIPT_C]) {
        const text = readFileSync(s, 'utf8');
        assert.equal(
          /New-Object\s+System\.Collections\.Generic\.List/.test(text),
          false,
          `${s} must not use New-Object System.Collections.Generic.List (PS 5.1 Argument types do not match hazard)`,
        );
        for (const bad of ['@($owners)', '@($artifactEntries)', '@($preflightBlockers)', '@($script:Findings)']) {
          assert.equal(text.includes(bad), false, `${s} must not embed ${bad}`);
        }
        copyFileSync(s, join(tmpDir, s.split(/[\\/]/).pop()!));
      }

      const py = findPythonExe();
      const passRes = spawnSync(py, [VALIDATOR_PY, tmpDir], { encoding: 'utf8' });
      assert.equal(passRes.status, 0, `Validator must pass D-18 scripts:\n${passRes.stdout}\n${passRes.stderr}`);

      // Negative test: prove Rule 10(H) actively catches `@($owners)` on a Generic.List[object].
      const badDir = mkdtempSync(join(tmpdir(), 'iips-d18-bad-'));
      try {
        writeFileSync(
          join(badDir, 'Bad-ListWrap.ps1'),
          [
            '#Requires -Version 5.1',
            '[CmdletBinding()]',
            'param([switch] $NoPause)',
            'Set-StrictMode -Version Latest',
            "$ErrorActionPreference = 'Stop'",
            'function Write-IipsFinalStatus { param([string]$Message) }',
            'try {',
            '    $owners = New-Object System.Collections.Generic.List[object]',
            '    $arr = @($owners)',
            '    Write-IipsFinalStatus -Message "$($arr.Count)"',
            '    exit 0',
            '} catch {',
            '    exit 1',
            '}',
            '',
          ].join('\n'),
          'utf8',
        );
        const failRes = spawnSync(py, [VALIDATOR_PY, badDir], { encoding: 'utf8' });
        assert.notEqual(failRes.status, 0, 'Rule 10(H) must reject @($owners) on Generic.List[object]');
        assert.match(failRes.stdout, /@\(\$owners\)/, 'Validator output must identify offending @($owners) site');
      } finally {
        rmSync(badDir, { recursive: true, force: true });
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('D18-PS51-06: daemon /v1/health strictly enforces Bearer token contract with zero vendor requests', async () => {
    const token = 'd18_test_valid_token_AaBbCc123456';
    const transport = new ZeroCallTransport();
    const started = await startMarketDataDaemon({
      env: buildOfflineDaemonEnv(token),
      host: '127.0.0.1',
      port: 0,
      transportToken: token,
      credentialResolver: createSyntheticCredentialResolver(),
      providerTransport: transport,
    });
    assert.equal(started.ok, true);
    if (!started.ok) return;

    try {
      const base = started.diagnostics.baseUrl;

      // 1. Missing Authorization header -> 401 UNAUTHENTICATED
      const noAuth = await fetch(`${base}/v1/health`);
      assert.equal(noAuth.status, 401);
      const noAuthJson = (await noAuth.json()) as { error?: { code?: string; message?: string } };
      assert.equal(noAuthJson.error?.code, 'UNAUTHENTICATED');

      // 2. Wrong Bearer token -> 401 UNAUTHENTICATED
      const wrongAuth = await fetch(`${base}/v1/health`, {
        headers: { Authorization: 'Bearer wrong_session_token_value' },
      });
      assert.equal(wrongAuth.status, 401);
      const wrongJson = (await wrongAuth.json()) as { error?: { code?: string } };
      assert.equal(wrongJson.error?.code, 'UNAUTHENTICATED');

      // 3. Wrong auth scheme -> 401 UNAUTHENTICATED
      const badScheme = await fetch(`${base}/v1/health`, {
        headers: { Authorization: `Basic ${token}` },
      });
      assert.equal(badScheme.status, 401);

      // 4. Matching Bearer token -> 200 with IPD health contract and zero vault:// leakage
      const okRes = await fetch(`${base}/v1/health`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(okRes.status, 200);
      const okText = await okRes.text();
      assert.equal(okText.includes('vault://'), false, 'Health response must never leak vault:// references');
      const okJson = JSON.parse(okText) as Record<string, unknown>;
      assert.ok('service' in okJson, 'Health 200 must include service');
      assert.ok('providerConfiguration' in okJson, 'Health 200 must include providerConfiguration');
      assert.ok('liveProviderConnectivity' in okJson, 'Health 200 must include liveProviderConnectivity');

      assert.equal(transport.calls.length, 0, 'Health checks must issue zero vendor requests');
    } finally {
      await started.handle.shutdown();
    }
  });

  it('D18-PS51-02: native Windows PowerShell 5.1 AST parse + List.ToArray() regression proof', { skip: !IS_WINDOWS }, () => {
    const parseCmd = [
      '$ErrorActionPreference = "Stop"',
      `$files = @('${SCRIPT_A.replace(/'/g, "''")}', '${SCRIPT_B.replace(/'/g, "''")}', '${SCRIPT_C.replace(/'/g, "''")}')`,
      'foreach ($f in $files) {',
      '  $tokens = $null; $errs = $null',
      '  $null = [System.Management.Automation.Language.Parser]::ParseFile($f, [ref]$tokens, [ref]$errs)',
      '  if ($errs.Count -gt 0) { throw "Parse errors in $($f): $($errs[0].Message)" }',
      '}',
      '# Verify exact PS 5.1 reproducer vs fixed ToArray() pattern across 0, 1, and 3 elements.',
      '$reproThrew = $false',
      'try { $bad = New-Object System.Collections.Generic.List[object]; $null = @($bad) } catch { if ($_.Exception.Message -match "Argument types do not match") { $reproThrew = $true } }',
      'foreach ($n in @(0, 1, 3)) {',
      '  $good = [System.Collections.Generic.List[object]]::new()',
      '  for ($i = 0; $i -lt $n; $i++) { $good.Add([pscustomobject]@{ idx = $i }) }',
      '  $arr = $good.ToArray()',
      '  if ($arr.Length -ne $n) { throw "Unexpected length $($arr.Length) for n=$n" }',
      '  $null = ([pscustomobject]@{ items = $arr } | ConvertTo-Json -Depth 4)',
      '}',
      'Write-Output "PARSE_OK_REPRO_THREW=$reproThrew"',
    ].join('\n');

    const res = runPs51(['-Command', parseCmd]);
    assert.equal(res.status, 0, `PS 5.1 parse/List test failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
    assert.match(res.stdout, /PARSE_OK_REPRO_THREW=True/, 'Windows PS 5.1 must confirm the New-Object List @() reproducer');
  });

  it('D18-PS51-03: native Windows PowerShell 5.1 Diagnostic A handles 0, 1, 2+ listeners, foreign PID, and DPAPI presence safely', { skip: !IS_WINDOWS }, () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'iips-d18-ps51-a-'));
    try {
      const dpapiSentinel = 'DPAPI_SECRET_BYTES_DO_NOT_READ_A_88421';
      const layout = createSyntheticInstallRoot(tmpDir, {
        includePidManifest: true,
        includeDaemonLogs: true,
        daemonPid: 42001,
        includeDpapiTokenFile: true,
        dpapiSentinel,
      });

      const runDiagAWithMocks = (scenario: 'zero' | 'single' | 'multi' | 'foreign', outFile: string) => {
        const harness = join(tmpDir, `run-diag-a-${scenario}.ps1`);
        const mockTcp =
          scenario === 'zero'
            ? 'return @()'
            : scenario === 'single'
              ? 'return @([pscustomobject]@{ LocalAddress = "127.0.0.1"; LocalPort = $LocalPort; State = "Listen"; OwningProcess = 42001 })'
              : scenario === 'multi'
                ? 'return @([pscustomobject]@{ LocalAddress = "::1"; LocalPort = $LocalPort; State = "Listen"; OwningProcess = 42001 }, [pscustomobject]@{ LocalAddress = "127.0.0.1"; LocalPort = $LocalPort; State = "Listen"; OwningProcess = 42001 })'
                : 'return @([pscustomobject]@{ LocalAddress = "127.0.0.1"; LocalPort = $LocalPort; State = "Listen"; OwningProcess = 49999 })';

        const ipdRootPs = layout.ipdRoot.replace(/'/g, "''");
        const mockCim = [
          'if ($Filter -match "ProcessId = 42001") {',
          `  return [pscustomobject]@{ ProcessId = 42001; ParentProcessId = 41000; Name = 'node.exe'; ExecutablePath = 'C:\\Program Files\\nodejs\\node.exe'; CreationDate = [datetime]::UtcNow.AddMinutes(5); CommandLine = 'node.exe ${ipdRootPs}\\dist\\src\\providers\\dhan\\dhan_local_daemon.js' }`,
          '}',
          'if ($Filter -match "ProcessId = 42002") {',
          `  return [pscustomobject]@{ ProcessId = 42002; ParentProcessId = 41000; Name = 'node.exe'; ExecutablePath = 'C:\\Program Files\\nodejs\\node.exe'; CreationDate = [datetime]::UtcNow.AddMinutes(5); CommandLine = 'node.exe ${ipdRootPs}\\dist\\src\\providers\\dhan\\dhan_local_daemon.js' }`,
          '}',
          'if ($Filter -match "ProcessId = 49999") {',
          "  return [pscustomobject]@{ ProcessId = 49999; ParentProcessId = 1000; Name = 'python.exe'; ExecutablePath = 'C:\\Python312\\python.exe'; CreationDate = [datetime]::UtcNow; CommandLine = 'python.exe -m http.server 8791' }",
          '}',
          'if ($Filter -match "ProcessId = 41000") {',
          "  return [pscustomobject]@{ ProcessId = 41000; ParentProcessId = 1; Name = 'powershell.exe'; ExecutablePath = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'; CreationDate = [datetime]::UtcNow }",
          '}',
          scenario === 'multi'
            ? `if ($Filter -match "node\\.exe") { return @([pscustomobject]@{ ProcessId = 42001; CommandLine = 'node.exe ${ipdRootPs}\\dist\\src\\providers\\dhan\\dhan_local_daemon.js' }, [pscustomobject]@{ ProcessId = 42002; CommandLine = 'node.exe ${ipdRootPs}\\dist\\src\\providers\\dhan\\dhan_local_daemon.js' }) }`
            : scenario === 'single'
              ? `if ($Filter -match "node\\.exe") { return @([pscustomobject]@{ ProcessId = 42001; CommandLine = 'node.exe ${ipdRootPs}\\dist\\src\\providers\\dhan\\dhan_local_daemon.js' }) }`
              : 'return @()',
          'return $null',
        ].join('\n');

        writeFileSync(
          harness,
          [
            `function Get-NetTCPConnection { [CmdletBinding()] param([int]$LocalPort) ${mockTcp} }`,
            `function Get-CimInstance { [CmdletBinding()] param([string]$ClassName, [string]$Filter)\n${mockCim}\n}`,
            `& '${SCRIPT_A.replace(/'/g, "''")}' -InstallRoot '${layout.installRoot.replace(/'/g, "''")}' -RuntimeRoot '${layout.runtimeRoot.replace(/'/g, "''")}' -LogRoot '${layout.logRoot.replace(/'/g, "''")}' -CapturePath '${layout.capturePath.replace(/'/g, "''")}' -MarketDataPort 18791 -OutputFile '${outFile.replace(/'/g, "''")}' -NoPause`,
            'exit $LASTEXITCODE',
          ].join('\n'),
          'utf8',
        );

        return runPs51(['-File', harness], {
          IIPS_MARKET_DATA_TRANSPORT_TOKEN: 'd18_session_token_abc123',
          IIPS_DHAN_DEPTH_CAPTURE_PATH: layout.capturePath,
          IIPS_DHAN_DEPTH_CAPTURE_SEGMENT: 'NSE_EQ',
          IIPS_DHAN_DEPTH_CAPTURE_SECURITY_ID: '1412',
        });
      };

      // Case 1: 0 listeners -> no Argument types do not match, writes JSON, exits 3
      const outZero = join(layout.diagnosticsRoot, 'diag-a-zero.json');
      const rZero = runDiagAWithMocks('zero', outZero);
      assert.equal(rZero.status, 3, `Expected exit 3 for 0 listeners:\n${rZero.stdout}\n${rZero.stderr}`);
      assert.equal(rZero.stdout.includes('Argument types do not match'), false);
      const jZero = JSON.parse(readFileSync(outZero, 'utf8')) as {
        portOwnership: unknown[];
        findings: Array<{ code: string; severity: string }>;
        sessionEnvironment: { transportTokenHealth: { dpapiTransportTokenPresent: boolean } };
      };
      assert.equal(Array.isArray(jZero.portOwnership), true);
      assert.equal(jZero.portOwnership.length, 0);
      assert.ok(jZero.findings.some((f) => f.code === 'DAEMON_PORT_NOT_LISTENING' && f.severity === 'FAIL'));
      assert.equal(jZero.sessionEnvironment.transportTokenHealth.dpapiTransportTokenPresent, true);
      assert.equal(readFileSync(outZero, 'utf8').includes(dpapiSentinel), false, 'DPAPI file must never be read or emitted');

      // Case 2: 1 listener -> IPD daemon PID matches manifest -> exits 0
      const outSingle = join(layout.diagnosticsRoot, 'diag-a-single.json');
      const rSingle = runDiagAWithMocks('single', outSingle);
      assert.equal(rSingle.status, 0, `Expected exit 0 for healthy 1-listener scenario:\n${rSingle.stdout}\n${rSingle.stderr}`);
      const jSingle = JSON.parse(readFileSync(outSingle, 'utf8')) as {
        portOwnership: unknown[];
        findings: Array<{ code: string; severity: string }>;
      };
      assert.equal(jSingle.portOwnership.length, 1);
      assert.ok(jSingle.findings.some((f) => f.code === 'DAEMON_PORT_LISTENING' && f.severity === 'PASS'));
      assert.ok(jSingle.findings.some((f) => f.code === 'MANIFEST_PID_MATCH' && f.severity === 'PASS'));
      assert.ok(jSingle.findings.some((f) => f.code === 'DAEMON_LOG_D18_STARTUP_SEEN' && f.severity === 'PASS'));
      assert.equal(readFileSync(outSingle, 'utf8').includes('SHOULD_BE_REDACTED_LOG_TOKEN_12345'), false);

      // Case 3: 2 listeners + 2 daemon processes -> warns MULTIPLE_DAEMON_PROCESSES, no crash
      const outMulti = join(layout.diagnosticsRoot, 'diag-a-multi.json');
      const rMulti = runDiagAWithMocks('multi', outMulti);
      assert.equal(rMulti.status, 0, `Expected exit 0 (WARN only) for multi-listener scenario:\n${rMulti.stdout}\n${rMulti.stderr}`);
      const jMulti = JSON.parse(readFileSync(outMulti, 'utf8')) as {
        portOwnership: unknown[];
        allDaemonProcesses: unknown[];
        findings: Array<{ code: string; severity: string }>;
      };
      assert.equal(jMulti.portOwnership.length, 2);
      assert.equal(jMulti.allDaemonProcesses.length, 2);
      assert.ok(jMulti.findings.some((f) => f.code === 'MULTIPLE_DAEMON_PROCESSES' && f.severity === 'WARN'));

      // Case 4: foreign non-daemon process on port -> FAIL PORT_OWNED_BY_NON_DAEMON_PROCESS
      const outForeign = join(layout.diagnosticsRoot, 'diag-a-foreign.json');
      const rForeign = runDiagAWithMocks('foreign', outForeign);
      assert.equal(rForeign.status, 3, `Expected exit 3 for foreign port owner:\n${rForeign.stdout}\n${rForeign.stderr}`);
      const jForeign = JSON.parse(readFileSync(outForeign, 'utf8')) as {
        findings: Array<{ code: string; severity: string }>;
      };
      assert.ok(jForeign.findings.some((f) => f.code === 'PORT_OWNED_BY_NON_DAEMON_PROCESS' && f.severity === 'FAIL'));
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('D18-PS51-04: native Windows PowerShell 5.1 Diagnostic B verifies /v1/health auth contract and distinguishes 401 vs outage vs foreign listener', { skip: !IS_WINDOWS }, async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'iips-d18-ps51-b-'));
    const daemonToken = 'd18_daemon_valid_token_99887766';
    const wrongToken = 'd18_wrong_session_token_11223344';
    const transport = new ZeroCallTransport();

    const started = await startMarketDataDaemon({
      env: buildOfflineDaemonEnv(daemonToken),
      host: '127.0.0.1',
      port: 0,
      transportToken: daemonToken,
      credentialResolver: createSyntheticCredentialResolver(),
      providerTransport: transport,
    });
    assert.equal(started.ok, true);
    if (!started.ok) return;

    // Foreign HTTP server 1: returns HTTP 401 without IPD UNAUTHENTICATED JSON
    const foreign401 = createServer((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'text/plain', Server: 'ForeignProxy/1.0' });
      res.end('Unauthorized by foreign service');
    });
    await new Promise<void>((r) => foreign401.listen(0, '127.0.0.1', () => r()));
    const foreign401Port = (foreign401.address() as { port: number }).port;

    // Foreign HTTP server 2: returns HTTP 200 without IPD health fields
    const foreign200 = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', app: 'other-service' }));
    });
    await new Promise<void>((r) => foreign200.listen(0, '127.0.0.1', () => r()));
    const foreign200Port = (foreign200.address() as { port: number }).port;

    // Closed port: bind ephemeral port then immediately close it
    const closedServer = createServer();
    await new Promise<void>((r) => closedServer.listen(0, '127.0.0.1', () => r()));
    const closedPort = (closedServer.address() as { port: number }).port;
    await new Promise<void>((r) => closedServer.close(() => r()));

    try {
      const daemonPort = Number(new URL(started.diagnostics.baseUrl).port);
      const layout = createSyntheticInstallRoot(tmpDir, {
        includeDpapiTokenFile: true,
        dpapiSentinel: 'DPAPI_NEVER_DECRYPTED_B_7711',
      });
      assert.equal(armDepthCapture(layout.capturePath), true);

      const commonArgs = (port: number, outFile: string) => [
        '-File',
        SCRIPT_B,
        '-InstallRoot',
        layout.installRoot,
        '-RuntimeRoot',
        layout.runtimeRoot,
        '-LogRoot',
        layout.logRoot,
        '-CapturePath',
        layout.capturePath,
        '-BindAddress',
        '127.0.0.1',
        '-MarketDataPort',
        String(port),
        '-OutputFile',
        outFile,
        '-NoPause',
      ];

      // 1. Matching Bearer token -> HTTP 200 -> READ_ONLY_PREFLIGHT_READY, exit 0
      const outOk = join(layout.diagnosticsRoot, 'b-ok.json');
      const rOk = await runPs51Async(commonArgs(daemonPort, outOk), { IIPS_MARKET_DATA_TRANSPORT_TOKEN: daemonToken });
      assert.equal(rOk.status, 0, `Expected exit 0 with matching token:\n${rOk.stdout}\n${rOk.stderr}`);
      const okRaw = readFileSync(outOk, 'utf8');
      assert.equal(okRaw.includes(daemonToken), false, 'Output JSON must never leak transport token');
      assert.equal(rOk.stdout.includes(daemonToken), false, 'Stdout must never leak transport token');
      const jOk = JSON.parse(okRaw) as { diagnosis: { code: string }; before: { health: { statusCode: number; isIpdHealthContract200: boolean } } };
      assert.equal(jOk.diagnosis.code, 'READ_ONLY_PREFLIGHT_READY');
      assert.equal(jOk.before.health.statusCode, 200);
      assert.equal(jOk.before.health.isIpdHealthContract200, true);

      // 2. Mismatched Bearer token -> IPD 401 -> HEALTH_AUTH_REJECTED_401, report STILL written, exit 2
      const out401 = join(layout.diagnosticsRoot, 'b-401.json');
      const r401 = await runPs51Async(commonArgs(daemonPort, out401), { IIPS_MARKET_DATA_TRANSPORT_TOKEN: wrongToken });
      assert.equal(r401.status, 2, `Expected exit 2 on HTTP 401:\n${r401.stdout}\n${r401.stderr}`);
      assert.equal(existsSync(out401), true, 'Diagnostic B MUST write -OutputFile even on HTTP 401');
      const raw401 = readFileSync(out401, 'utf8');
      assert.equal(raw401.includes(wrongToken), false, 'Output JSON must never leak rejected session token');
      const j401 = JSON.parse(raw401) as {
        diagnosis: { code: string; detail: string };
        before: { health: { statusCode: number; isIpdUnauthenticated401: boolean; errorCode: string } };
        tokenHealth: { dpapiTransportTokenPresent: boolean };
        credentialSelection: { selectedSource: string; dpapiDecryptionStatus: string };
      };
      assert.equal(j401.diagnosis.code, 'HEALTH_AUTH_REJECTED_401');
      assert.equal(j401.before.health.statusCode, 401);
      assert.equal(j401.before.health.isIpdUnauthenticated401, true);
      assert.equal(j401.before.health.errorCode, 'UNAUTHENTICATED');
      assert.equal(j401.tokenHealth.dpapiTransportTokenPresent, true);
      assert.equal(j401.credentialSelection.selectedSource, 'SESSION_ENV_AFTER_DPAPI_ERROR');
      assert.equal(j401.credentialSelection.dpapiDecryptionStatus, 'DECRYPT_FAILED');
      assert.match(j401.diagnosis.detail, /DPAPI token file at/);

      // 3. Malformed session token (whitespace) -> HEALTH_AUTH_TOKEN_MALFORMED before HTTP send, exit 2
      const outBadTok = join(layout.diagnosticsRoot, 'b-malformed.json');
      const rBadTok = await runPs51Async(commonArgs(daemonPort, outBadTok), { IIPS_MARKET_DATA_TRANSPORT_TOKEN: 'bad token with space' });
      assert.equal(rBadTok.status, 2);
      const jBadTok = JSON.parse(readFileSync(outBadTok, 'utf8')) as {
        diagnosis: { code: string };
        tokenHealth: { validationCode: string };
        before: unknown;
      };
      assert.equal(jBadTok.diagnosis.code, 'HEALTH_AUTH_TOKEN_MALFORMED');
      assert.equal(jBadTok.tokenHealth.validationCode, 'TRANSPORT_TOKEN_WHITESPACE');
      assert.equal(jBadTok.before, null);

      // 4. Closed port -> DAEMON_UNREACHABLE, exit 2
      const outDown = join(layout.diagnosticsRoot, 'b-down.json');
      const rDown = await runPs51Async(commonArgs(closedPort, outDown), { IIPS_MARKET_DATA_TRANSPORT_TOKEN: daemonToken });
      assert.equal(rDown.status, 2);
      const jDown = JSON.parse(readFileSync(outDown, 'utf8')) as { diagnosis: { code: string } };
      assert.equal(jDown.diagnosis.code, 'DAEMON_UNREACHABLE');

      // 5a. Foreign HTTP 401 -> UNEXPECTED_LISTENER_ON_PORT, exit 2
      const outF401 = join(layout.diagnosticsRoot, 'b-foreign-401.json');
      const rF401 = await runPs51Async(commonArgs(foreign401Port, outF401), { IIPS_MARKET_DATA_TRANSPORT_TOKEN: daemonToken });
      assert.equal(rF401.status, 2);
      const jF401 = JSON.parse(readFileSync(outF401, 'utf8')) as { diagnosis: { code: string } };
      assert.equal(jF401.diagnosis.code, 'UNEXPECTED_LISTENER_ON_PORT');

      // 5b. Foreign HTTP 200 without IPD health fields -> UNEXPECTED_LISTENER_ON_PORT, exit 2
      const outF200 = join(layout.diagnosticsRoot, 'b-foreign-200.json');
      const rF200 = await runPs51Async(commonArgs(foreign200Port, outF200), { IIPS_MARKET_DATA_TRANSPORT_TOKEN: daemonToken });
      assert.equal(rF200.status, 2);
      const jF200 = JSON.parse(readFileSync(outF200, 'utf8')) as { diagnosis: { code: string } };
      assert.equal(jF200.diagnosis.code, 'UNEXPECTED_LISTENER_ON_PORT');

      assert.equal(transport.calls.length, 0, 'Diagnostic B read-only checks must issue ZERO vendor requests');
    } finally {
      await started.handle.shutdown();
      await new Promise<void>((r) => foreign401.close(() => r()));
      await new Promise<void>((r) => foreign200.close(() => r()));
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('D18-PS51-05: native Windows PowerShell 5.1 Diagnostic C completes full hashed bundles under 401/degraded, healthy, and Diagnostic-A-failed fallback scenarios', { skip: !IS_WINDOWS }, async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'iips-d18-ps51-c-'));
    const daemonToken = 'd18_collector_valid_token_55443322';
    const wrongToken = 'd18_collector_wrong_token_00112233';
    const transport = new ZeroCallTransport();

    const started = await startMarketDataDaemon({
      env: buildOfflineDaemonEnv(daemonToken),
      host: '127.0.0.1',
      port: 0,
      transportToken: daemonToken,
      credentialResolver: createSyntheticCredentialResolver(),
      providerTransport: transport,
    });
    assert.equal(started.ok, true);
    if (!started.ok) return;

    const expectedBundleFiles = [
      '01-environment-and-process.json',
      '02-capture-path-readonly.json',
      '03-daemon-logs-sanitized.txt',
      '04-newest-pid-manifest.json',
      '05-summary.txt',
      'manifest.json',
    ];

    try {
      const daemonPort = Number(new URL(started.diagnostics.baseUrl).port);

      // Scenario 1: Degraded run — real daemon returns HTTP 401, NO PID manifest, NO logs.
      const layoutDegraded = createSyntheticInstallRoot(join(tmpDir, 'sc1'), {
        includePidManifest: false,
        includeDaemonLogs: false,
      });
      const rDeg = await runPs51Async(
        [
          '-File',
          SCRIPT_C,
          '-InstallRoot',
          layoutDegraded.installRoot,
          '-RuntimeRoot',
          layoutDegraded.runtimeRoot,
          '-LogRoot',
          layoutDegraded.logRoot,
          '-OutputRoot',
          layoutDegraded.diagnosticsRoot,
          '-CapturePath',
          layoutDegraded.capturePath,
          '-MarketDataPort',
          String(daemonPort),
          '-NoPause',
        ],
        { IIPS_MARKET_DATA_TRANSPORT_TOKEN: wrongToken },
      );
      assert.equal(rDeg.status, 3, `Degraded collector run must exit 3 (never 0/PASS):\n${rDeg.stdout}\n${rDeg.stderr}`);
      assert.equal(rDeg.stdout.includes('Argument types do not match'), false);
      const degDirs = readdirSync(layoutDegraded.diagnosticsRoot);
      assert.equal(degDirs.length, 1);
      const degBundle = join(layoutDegraded.diagnosticsRoot, degDirs[0]!);
      assertSha256SumsValid(degBundle, expectedBundleFiles);
      const degManifest = JSON.parse(readFileSync(join(degBundle, 'manifest.json'), 'utf8')) as Record<string, unknown>;
      assert.equal(degManifest['bundleComplete'], true);
      assert.equal(degManifest['preflightReady'], false);
      assert.equal(degManifest['diagnosticPreflightStatus'], 'PREFLIGHT_NOT_READY');
      assert.equal(degManifest['diagnosticBCode'], 'HEALTH_AUTH_REJECTED_401');
      assert.equal(degManifest['pidManifestPresent'], false);
      assert.equal(degManifest['noVendorRequestsIssued'], true);
      const degSummary = readFileSync(join(degBundle, '05-summary.txt'), 'utf8');
      assert.equal(degSummary.includes('  [] :'), false, '05-summary.txt must never emit empty [] finding row');
      assert.equal(degSummary.includes(wrongToken), false, '05-summary.txt must never leak rejected token');

      // Scenario 2: Diagnostic A fails without writing JSON, while PID manifest + daemon logs DO exist in LogRoot.
      const layoutFallback = createSyntheticInstallRoot(join(tmpDir, 'sc2'), {
        includePidManifest: true,
        includeDaemonLogs: true,
      });
      const fakeScriptsDir = join(tmpDir, 'sc2-scripts');
      mkdirSync(fakeScriptsDir, { recursive: true });
      copyFileSync(SCRIPT_C, join(fakeScriptsDir, 'Collect-D18DiagnosticEvidence.ps1'));
      copyFileSync(SCRIPT_B, join(fakeScriptsDir, 'Test-D18CapturePath.ps1'));
      writeFileSync(
        join(fakeScriptsDir, 'Test-D18EnvironmentAndProcess.ps1'),
        [
          'param(',
          '  [string]$InstallRoot, [string]$RuntimeRoot, [string]$LogRoot, [string]$ScriptsRoot,',
          '  [int]$MarketDataPort, [string]$CapturePath, [string]$ExpectedSegment, [string]$ExpectedSecurityId,',
          '  [string]$OutputFile, [switch]$NoPause',
          ')',
          'Write-Host "Simulated Diag A crash"',
          'exit 1',
          '',
        ].join('\n'),
        'utf8',
      );
      const rFb = await runPs51Async(
        [
          '-File',
          join(fakeScriptsDir, 'Collect-D18DiagnosticEvidence.ps1'),
          '-InstallRoot',
          layoutFallback.installRoot,
          '-RuntimeRoot',
          layoutFallback.runtimeRoot,
          '-LogRoot',
          layoutFallback.logRoot,
          '-OutputRoot',
          layoutFallback.diagnosticsRoot,
          '-CapturePath',
          layoutFallback.capturePath,
          '-MarketDataPort',
          String(daemonPort),
          '-NoPause',
        ],
        { IIPS_MARKET_DATA_TRANSPORT_TOKEN: daemonToken },
      );
      assert.equal(rFb.status, 3, `Fallback collector run must exit 3 when Diag A fails:\n${rFb.stdout}\n${rFb.stderr}`);
      const fbDirs = readdirSync(layoutFallback.diagnosticsRoot);
      assert.equal(fbDirs.length, 1);
      const fbBundle = join(layoutFallback.diagnosticsRoot, fbDirs[0]!);
      assertSha256SumsValid(fbBundle, expectedBundleFiles);
      const fbManifest = JSON.parse(readFileSync(join(fbBundle, 'manifest.json'), 'utf8')) as Record<string, unknown>;
      assert.equal(fbManifest['bundleComplete'], true);
      assert.equal(fbManifest['preflightReady'], false);
      assert.equal(fbManifest['diagnosticAReportPresent'], false);
      assert.equal(fbManifest['pidManifestPresent'], true, 'Direct LogRoot fallback must still collect PID manifest');
      const fbLogs = readFileSync(join(fbBundle, '03-daemon-logs-sanitized.txt'), 'utf8');
      assert.match(fbLogs, /\[dhan-depth-capture\] startup/, 'Direct LogRoot fallback must still collect daemon stderr logs');
      assert.equal(fbLogs.includes('SHOULD_BE_REDACTED_LOG_TOKEN_12345'), false, 'Collected logs must be redacted');
      const fbStubA = JSON.parse(readFileSync(join(fbBundle, '01-environment-and-process.json'), 'utf8')) as {
        collectorStub?: boolean;
        exitCode?: number;
      };
      assert.equal(fbStubA.collectorStub, true);
      assert.equal(fbStubA.exitCode, 1);

      // Scenario 3: Healthy read-only preflight (Diag A mocked clean + real daemon + matching token + .arm) -> exit 0!
      const layoutHealthy = createSyntheticInstallRoot(join(tmpDir, 'sc3'), {
        includePidManifest: true,
        includeDaemonLogs: true,
      });
      assert.equal(armDepthCapture(layoutHealthy.capturePath), true);
      const healthyScriptsDir = join(tmpDir, 'sc3-scripts');
      mkdirSync(healthyScriptsDir, { recursive: true });
      copyFileSync(SCRIPT_C, join(healthyScriptsDir, 'Collect-D18DiagnosticEvidence.ps1'));
      copyFileSync(SCRIPT_B, join(healthyScriptsDir, 'Test-D18CapturePath.ps1'));
      writeFileSync(
        join(healthyScriptsDir, 'Test-D18EnvironmentAndProcess.ps1'),
        [
          'param(',
          '  [string]$InstallRoot, [string]$RuntimeRoot, [string]$LogRoot, [string]$ScriptsRoot,',
          '  [int]$MarketDataPort, [string]$CapturePath, [string]$ExpectedSegment, [string]$ExpectedSecurityId,',
          '  [string]$OutputFile, [switch]$NoPause',
          ')',
          `$doc = [pscustomobject]@{`,
          `  schemaVersion = 1; diagnostic = 'D18_ENVIRONMENT_AND_PROCESS';`,
          `  manifest = [pscustomobject]@{ newestManifestPath = '${layoutHealthy.manifestPath!.replace(/'/g, "''")}' };`,
          `  daemonLogs = [pscustomobject]@{ errLogPath = '${layoutHealthy.errLogPath!.replace(/'/g, "''")}'; outLogPath = '${layoutHealthy.outLogPath!.replace(/'/g, "''")}' };`,
          `  repository = [pscustomobject]@{ gitHead = 'abc1234'; gitBranch = 'main'; depthCaptureModule = [pscustomobject]@{ classification = 'INSTRUMENTED'; sizeBytes = 100; sha256 = 'deadbeef' } };`,
          `  findings = @([pscustomobject]@{ severity = 'PASS'; code = 'SYNTH_OK'; message = 'Healthy synthetic audit' });`,
          `  summary = [pscustomobject]@{ failCount = 0; warnCount = 0; outcome = 'NO_FAIL_BLOCKERS_DETECTED' }`,
          `}`,
          `[System.IO.File]::WriteAllText($OutputFile, (($doc | ConvertTo-Json -Depth 6) + "\`n"), (New-Object System.Text.UTF8Encoding($false)))`,
          'exit 0',
        ].join('\n'),
        'utf8',
      );
      const rOk = await runPs51Async(
        [
          '-File',
          join(healthyScriptsDir, 'Collect-D18DiagnosticEvidence.ps1'),
          '-InstallRoot',
          layoutHealthy.installRoot,
          '-RuntimeRoot',
          layoutHealthy.runtimeRoot,
          '-LogRoot',
          layoutHealthy.logRoot,
          '-OutputRoot',
          layoutHealthy.diagnosticsRoot,
          '-CapturePath',
          layoutHealthy.capturePath,
          '-MarketDataPort',
          String(daemonPort),
          '-NoPause',
        ],
        { IIPS_MARKET_DATA_TRANSPORT_TOKEN: daemonToken },
      );
      assert.equal(rOk.status, 0, `Healthy read-only collector run must exit 0:\n${rOk.stdout}\n${rOk.stderr}`);
      const okDirs = readdirSync(layoutHealthy.diagnosticsRoot);
      assert.equal(okDirs.length, 1);
      const okBundle = join(layoutHealthy.diagnosticsRoot, okDirs[0]!);
      assertSha256SumsValid(okBundle, expectedBundleFiles);
      const okManifest = JSON.parse(readFileSync(join(okBundle, 'manifest.json'), 'utf8')) as Record<string, unknown>;
      assert.equal(okManifest['bundleComplete'], true);
      assert.equal(okManifest['preflightReady'], true);
      assert.equal(okManifest['diagnosticPreflightStatus'], 'PREFLIGHT_READY');
      assert.equal(okManifest['diagnosticBCode'], 'READ_ONLY_PREFLIGHT_READY');

      assert.equal(transport.calls.length, 0, 'Diagnostic C collector must issue ZERO vendor requests across all runs');
    } finally {
      await started.handle.shutdown();
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('D18-PS51-07: Diagnostic B & C satisfy read-only DPAPI credential-loading, dual-redaction, and non-mutation invariants', () => {
    const srcB = readFileSync(SCRIPT_B, 'utf8');
    const srcC = readFileSync(SCRIPT_C, 'utf8');

    // Diagnostic B must expose read-only DPAPI decryption mirroring Invoke-IipsDhanW06-AGI-DPAPI-Corrected.ps1
    assert.match(srcB, /function Read-D18ExistingDpapiTransportToken/);
    assert.match(srcB, /ConvertTo-SecureString -String \$protectedText -ErrorAction Stop/);
    assert.match(srcB, /SecureStringToBSTR/);
    assert.match(srcB, /PtrToStringBSTR/);
    assert.match(srcB, /ZeroFreeBSTR/);
    assert.match(srcB, /\$secureToken\.Dispose\(\)/);
    assert.match(srcB, /function Register-D18RedactedSecret/);
    assert.match(srcB, /\$script:ExtraRedactedTokens/);
    assert.match(srcB, /credentialSelection\s*=/);
    assert.match(srcB, /DPAPI_SECRET_FILE/);
    assert.match(srcB, /SESSION_ENV_FALLBACK_AFTER_DPAPI_401/);
    assert.match(srcB, /DPAPI_CREDENTIAL_DECRYPT_FAILED/);

    // Read-D18ExistingDpapiTransportToken must never create, rotate, or overwrite DPAPI files
    const fnStart = srcB.indexOf('function Read-D18ExistingDpapiTransportToken');
    const fnEnd = srcB.indexOf('function Get-D18TransportTokenHealth');
    assert.ok(fnStart >= 0 && fnEnd > fnStart, 'Read-D18ExistingDpapiTransportToken function block must exist');
    const dpapiFnBody = srcB.slice(fnStart, fnEnd);
    for (const forbiddenWrite of ['ConvertFrom-SecureString', 'Set-Content', 'Out-File', 'WriteAllText', 'New-Item']) {
      assert.equal(
        dpapiFnBody.includes(forbiddenWrite),
        false,
        `Read-D18ExistingDpapiTransportToken must be strictly read-only (must not contain ${forbiddenWrite})`,
      );
    }

    // Diagnostic C must allow Diagnostic B when DPAPI token file exists even if session env var is unset
    assert.match(srcC, /market-data-transport-token\.dpapi/);
    assert.match(srcC, /\$hasAuthCredentialSource\s*=\s*\(\$tokenPresent -or \$dpapiTokenPresent\)/);
    assert.match(srcC, /diagnosticBCredentialSource/);
  });

  it('D18-PS51-08: native Windows PowerShell 5.1 DPAPI credential selection authenticates HTTP 200 when session token differs or is unset, reports 401 accurately, preserves 7-artifact bundle, and never leaks plaintext', { skip: !IS_WINDOWS }, async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'iips-d18-ps51-dpapi-'));
    const dpapiLiveToken = 'd18_synth_dpapi_live_cred_AaBb1122';
    const sessionDiffToken = 'd18_synth_session_diff_cred_ZzYy9988';
    const daemonOtherToken = 'd18_synth_daemon_other_cred_MmNn5566';
    const allSyntheticSecrets = [dpapiLiveToken, sessionDiffToken, daemonOtherToken];

    const writeRealDpapiTokenFile = (secretFilePath: string, plaintext: string) => {
      mkdirSync(join(secretFilePath, '..'), { recursive: true });
      const res = runPs51(
        [
          '-Command',
          [
            '$ErrorActionPreference = "Stop"',
            '$sec = ConvertTo-SecureString -String $env:D18_TEST_PROTECT_VALUE -AsPlainText -Force',
            '$blob = ConvertFrom-SecureString -SecureString $sec',
            '[System.IO.File]::WriteAllText($env:D18_TEST_PROTECT_PATH, ($blob + "`n"), (New-Object System.Text.UTF8Encoding($false)))',
          ].join('\n'),
        ],
        {
          D18_TEST_PROTECT_VALUE: plaintext,
          D18_TEST_PROTECT_PATH: secretFilePath,
        },
      );
      assert.equal(res.status, 0, `Failed to write Windows DPAPI test fixture:\n${res.stdout}\n${res.stderr}`);
      const rawFile = readFileSync(secretFilePath, 'utf8');
      assert.equal(rawFile.includes(plaintext), false, 'DPAPI file on disk must contain ciphertext, never plaintext');
    };

    const assertNoPlaintextExposed = (
      contextLabel: string,
      stdout: string,
      stderr: string,
      pathsToScan: string[],
    ) => {
      for (const secret of allSyntheticSecrets) {
        assert.equal(stdout.includes(secret), false, `${contextLabel}: stdout leaked plaintext secret`);
        assert.equal(stderr.includes(secret), false, `${contextLabel}: stderr leaked plaintext secret`);
        for (const p of pathsToScan) {
          const content = readFileSync(p, 'utf8');
          assert.equal(content.includes(secret), false, `${contextLabel}: file ${p} leaked plaintext secret`);
        }
      }
    };

    const assertBundleClean = (bundleDir: string, stdout: string, stderr: string, label: string) => {
      const expectedFiles = [
        '01-environment-and-process.json',
        '02-capture-path-readonly.json',
        '03-daemon-logs-sanitized.txt',
        '04-newest-pid-manifest.json',
        '05-summary.txt',
        'manifest.json',
      ];
      assertSha256SumsValid(bundleDir, expectedFiles);
      const allSeven = [...expectedFiles, 'SHA256SUMS.txt'].map((f) => join(bundleDir, f));
      for (const f of allSeven) {
        assert.equal(existsSync(f), true, `${label}: missing artifact ${f}`);
      }
      assertNoPlaintextExposed(label, stdout, stderr, allSeven);
    };

    const transport1 = new ZeroCallTransport();
    const daemon1 = await startMarketDataDaemon({
      env: buildOfflineDaemonEnv(dpapiLiveToken),
      host: '127.0.0.1',
      port: 0,
      transportToken: dpapiLiveToken,
      credentialResolver: createSyntheticCredentialResolver(),
      providerTransport: transport1,
    });
    assert.equal(daemon1.ok, true);
    if (!daemon1.ok) return;

    const transport2 = new ZeroCallTransport();
    const daemon2 = await startMarketDataDaemon({
      env: buildOfflineDaemonEnv(daemonOtherToken),
      host: '127.0.0.1',
      port: 0,
      transportToken: daemonOtherToken,
      credentialResolver: createSyntheticCredentialResolver(),
      providerTransport: transport2,
    });
    assert.equal(daemon2.ok, true);
    if (!daemon2.ok) {
      await daemon1.handle.shutdown();
      return;
    }

    try {
      const port1 = Number(new URL(daemon1.diagnostics.baseUrl).port);
      const port2 = Number(new URL(daemon2.diagnostics.baseUrl).port);

      const layout = createSyntheticInstallRoot(join(tmpDir, 'host'), {
        includePidManifest: true,
        includeDaemonLogs: true,
      });
      assert.equal(armDepthCapture(layout.capturePath), true);

      const dpapiFilePath = join(layout.runtimeRoot, 'secrets', 'market-data-transport-token.dpapi');
      writeRealDpapiTokenFile(dpapiFilePath, dpapiLiveToken);
      const dpapiOriginalSha = sha256File(dpapiFilePath);

      // Prepare collector scripts directory with clean synthetic Diagnostic A + real Diagnostic B & C
      const scriptsDir = join(tmpDir, 'collector-scripts');
      mkdirSync(scriptsDir, { recursive: true });
      copyFileSync(SCRIPT_C, join(scriptsDir, 'Collect-D18DiagnosticEvidence.ps1'));
      copyFileSync(SCRIPT_B, join(scriptsDir, 'Test-D18CapturePath.ps1'));
      writeFileSync(
        join(scriptsDir, 'Test-D18EnvironmentAndProcess.ps1'),
        [
          'param(',
          '  [string]$InstallRoot, [string]$RuntimeRoot, [string]$LogRoot, [string]$ScriptsRoot,',
          '  [int]$MarketDataPort, [string]$CapturePath, [string]$ExpectedSegment, [string]$ExpectedSecurityId,',
          '  [string]$OutputFile, [switch]$NoPause',
          ')',
          '$doc = [pscustomobject]@{',
          "  schemaVersion = 1; diagnostic = 'D18_ENVIRONMENT_AND_PROCESS';",
          `  manifest = [pscustomobject]@{ newestManifestPath = '${layout.manifestPath!.replace(/'/g, "''")}' };`,
          `  daemonLogs = [pscustomobject]@{ errLogPath = '${layout.errLogPath!.replace(/'/g, "''")}'; outLogPath = '${layout.outLogPath!.replace(/'/g, "''")}' };`,
          "  repository = [pscustomobject]@{ gitHead = 'abc1234'; gitBranch = 'main'; depthCaptureModule = [pscustomobject]@{ classification = 'INSTRUMENTED'; sizeBytes = 100; sha256 = 'deadbeef' } };",
          "  findings = @([pscustomobject]@{ severity = 'PASS'; code = 'SYNTH_OK'; message = 'Healthy synthetic audit' });",
          "  summary = [pscustomobject]@{ failCount = 0; warnCount = 0; outcome = 'NO_FAIL_BLOCKERS_DETECTED' }",
          '}',
          `[System.IO.File]::WriteAllText($OutputFile, (($doc | ConvertTo-Json -Depth 6) + "\`n"), (New-Object System.Text.UTF8Encoding($false)))`,
          'exit 0',
        ].join('\n'),
        'utf8',
      );

      // Case A: Interactive session token DIFFERS from DPAPI token; daemon accepts DPAPI token -> HTTP 200!
      const outBSubA = join(layout.diagnosticsRoot, 'b-dpapi-vs-diff-session.json');
      const rBSubA = await runPs51Async(
        [
          '-File', SCRIPT_B,
          '-InstallRoot', layout.installRoot,
          '-RuntimeRoot', layout.runtimeRoot,
          '-LogRoot', layout.logRoot,
          '-CapturePath', layout.capturePath,
          '-BindAddress', '127.0.0.1',
          '-MarketDataPort', String(port1),
          '-OutputFile', outBSubA,
          '-NoPause',
        ],
        { IIPS_MARKET_DATA_TRANSPORT_TOKEN: sessionDiffToken },
      );
      assert.equal(rBSubA.status, 0, `Case A Diag B must succeed via DPAPI:\n${rBSubA.stdout}\n${rBSubA.stderr}`);
      assertNoPlaintextExposed('Case A Diag B', rBSubA.stdout, rBSubA.stderr, [outBSubA]);
      const jBSubA = JSON.parse(readFileSync(outBSubA, 'utf8')) as {
        diagnosis: { code: string };
        before: { health: { statusCode: number; isIpdHealthContract200: boolean } };
        credentialSelection: {
          selectedSource: string;
          dpapiDecryptionStatus: string;
          sessionDiffersFromDpapi: boolean;
          fallbackUsed: boolean;
          dpapiRejectedWith401: boolean;
        };
      };
      assert.equal(jBSubA.diagnosis.code, 'READ_ONLY_PREFLIGHT_READY');
      assert.equal(jBSubA.before.health.statusCode, 200);
      assert.equal(jBSubA.before.health.isIpdHealthContract200, true);
      assert.equal(jBSubA.credentialSelection.selectedSource, 'DPAPI_SECRET_FILE');
      assert.equal(jBSubA.credentialSelection.dpapiDecryptionStatus, 'DECRYPTED_OK');
      assert.equal(jBSubA.credentialSelection.sessionDiffersFromDpapi, true);
      assert.equal(jBSubA.credentialSelection.fallbackUsed, false);
      assert.equal(jBSubA.credentialSelection.dpapiRejectedWith401, false);

      const outRootCSubA = join(layout.diagnosticsRoot, 'c-subcase-a');
      const rCSubA = await runPs51Async(
        [
          '-File', join(scriptsDir, 'Collect-D18DiagnosticEvidence.ps1'),
          '-InstallRoot', layout.installRoot,
          '-RuntimeRoot', layout.runtimeRoot,
          '-LogRoot', layout.logRoot,
          '-OutputRoot', outRootCSubA,
          '-CapturePath', layout.capturePath,
          '-MarketDataPort', String(port1),
          '-NoPause',
        ],
        { IIPS_MARKET_DATA_TRANSPORT_TOKEN: sessionDiffToken },
      );
      assert.equal(rCSubA.status, 0, `Case A Diag C must exit 0 with DPAPI auth:\n${rCSubA.stdout}\n${rCSubA.stderr}`);
      const subABundle = join(outRootCSubA, readdirSync(outRootCSubA)[0]!);
      assertBundleClean(subABundle, rCSubA.stdout, rCSubA.stderr, 'Case A Diag C');
      const mSubA = JSON.parse(readFileSync(join(subABundle, 'manifest.json'), 'utf8')) as Record<string, unknown>;
      assert.equal(mSubA['bundleComplete'], true);
      assert.equal(mSubA['preflightReady'], true);
      assert.equal(mSubA['diagnosticBCode'], 'READ_ONLY_PREFLIGHT_READY');
      assert.equal(mSubA['diagnosticBCredentialSource'], 'DPAPI_SECRET_FILE');

      // Case B: Interactive session token is completely UNSET; DPAPI file authenticates cleanly via Diagnostic C!
      const outRootCSubB = join(layout.diagnosticsRoot, 'c-subcase-b');
      const rCSubB = await runPs51Async(
        [
          '-File', join(scriptsDir, 'Collect-D18DiagnosticEvidence.ps1'),
          '-InstallRoot', layout.installRoot,
          '-RuntimeRoot', layout.runtimeRoot,
          '-LogRoot', layout.logRoot,
          '-OutputRoot', outRootCSubB,
          '-CapturePath', layout.capturePath,
          '-MarketDataPort', String(port1),
          '-NoPause',
        ],
        { IIPS_MARKET_DATA_TRANSPORT_TOKEN: undefined },
      );
      assert.equal(rCSubB.status, 0, `Case B Diag C (session env unset, DPAPI present) must exit 0:\n${rCSubB.stdout}\n${rCSubB.stderr}`);
      const subBBundle = join(outRootCSubB, readdirSync(outRootCSubB)[0]!);
      assertBundleClean(subBBundle, rCSubB.stdout, rCSubB.stderr, 'Case B Diag C');
      const mSubB = JSON.parse(readFileSync(join(subBBundle, 'manifest.json'), 'utf8')) as Record<string, unknown>;
      assert.equal(mSubB['preflightReady'], true);
      assert.equal(mSubB['diagnosticBCode'], 'READ_ONLY_PREFLIGHT_READY');
      assert.equal(mSubB['diagnosticBCredentialSource'], 'DPAPI_SECRET_FILE');
      const bSubB = JSON.parse(readFileSync(join(subBBundle, '02-capture-path-readonly.json'), 'utf8')) as {
        credentialSelection: { selectedSource: string; sessionEnvSet: boolean; sessionDiffersFromDpapi: unknown };
      };
      assert.equal(bSubB.credentialSelection.selectedSource, 'DPAPI_SECRET_FILE');
      assert.equal(bSubB.credentialSelection.sessionEnvSet, false);
      assert.equal(bSubB.credentialSelection.sessionDiffersFromDpapi, null);

      // Case C: Authentication failure — daemon2 expects daemonOtherToken, rejecting BOTH DPAPI and differing session token with 401!
      const outRootCSubC = join(layout.diagnosticsRoot, 'c-subcase-c');
      const rCSubC = await runPs51Async(
        [
          '-File', join(scriptsDir, 'Collect-D18DiagnosticEvidence.ps1'),
          '-InstallRoot', layout.installRoot,
          '-RuntimeRoot', layout.runtimeRoot,
          '-LogRoot', layout.logRoot,
          '-OutputRoot', outRootCSubC,
          '-CapturePath', layout.capturePath,
          '-MarketDataPort', String(port2),
          '-NoPause',
        ],
        { IIPS_MARKET_DATA_TRANSPORT_TOKEN: sessionDiffToken },
      );
      assert.equal(rCSubC.status, 3, `Case C Diag C must exit 3 when auth fails, while still completing bundle:\n${rCSubC.stdout}\n${rCSubC.stderr}`);
      const subCBundle = join(outRootCSubC, readdirSync(outRootCSubC)[0]!);
      assertBundleClean(subCBundle, rCSubC.stdout, rCSubC.stderr, 'Case C Diag C');
      const mSubC = JSON.parse(readFileSync(join(subCBundle, 'manifest.json'), 'utf8')) as Record<string, unknown>;
      assert.equal(mSubC['bundleComplete'], true);
      assert.equal(mSubC['preflightReady'], false);
      assert.equal(mSubC['diagnosticPreflightStatus'], 'PREFLIGHT_NOT_READY');
      assert.equal(mSubC['diagnosticBCode'], 'HEALTH_AUTH_REJECTED_401');
      const bSubC = JSON.parse(readFileSync(join(subCBundle, '02-capture-path-readonly.json'), 'utf8')) as {
        diagnosis: { code: string; detail: string };
        before: { health: { statusCode: number; isIpdUnauthenticated401: boolean } };
        credentialSelection: { dpapiRejectedWith401: boolean; fallbackUsed: boolean; sessionDiffersFromDpapi: boolean };
      };
      assert.equal(bSubC.diagnosis.code, 'HEALTH_AUTH_REJECTED_401');
      assert.equal(bSubC.before.health.statusCode, 401);
      assert.equal(bSubC.before.health.isIpdUnauthenticated401, true);
      assert.equal(bSubC.credentialSelection.dpapiRejectedWith401, true);
      assert.equal(bSubC.credentialSelection.fallbackUsed, true);
      assert.equal(bSubC.credentialSelection.sessionDiffersFromDpapi, true);
      assert.match(bSubC.diagnosis.detail, /rejected BOTH the DPAPI transport credential/);

      // Case D: Controlled single fallback — daemon2 expects daemonOtherToken, session env holds daemonOtherToken while stale DPAPI holds dpapiLiveToken -> HTTP 200!
      const outBSubD = join(layout.diagnosticsRoot, 'b-fallback-to-session.json');
      const rBSubD = await runPs51Async(
        [
          '-File', SCRIPT_B,
          '-InstallRoot', layout.installRoot,
          '-RuntimeRoot', layout.runtimeRoot,
          '-LogRoot', layout.logRoot,
          '-CapturePath', layout.capturePath,
          '-BindAddress', '127.0.0.1',
          '-MarketDataPort', String(port2),
          '-OutputFile', outBSubD,
          '-NoPause',
        ],
        { IIPS_MARKET_DATA_TRANSPORT_TOKEN: daemonOtherToken },
      );
      assert.equal(rBSubD.status, 0, `Case D Diag B fallback to differing session env must succeed:\n${rBSubD.stdout}\n${rBSubD.stderr}`);
      assertNoPlaintextExposed('Case D Diag B', rBSubD.stdout, rBSubD.stderr, [outBSubD]);
      const jBSubD = JSON.parse(readFileSync(outBSubD, 'utf8')) as {
        diagnosis: { code: string };
        before: { health: { statusCode: number } };
        credentialSelection: {
          selectedSource: string;
          fallbackUsed: boolean;
          dpapiRejectedWith401: boolean;
          sessionDiffersFromDpapi: boolean;
        };
      };
      assert.equal(jBSubD.diagnosis.code, 'READ_ONLY_PREFLIGHT_READY');
      assert.equal(jBSubD.before.health.statusCode, 200);
      assert.equal(jBSubD.credentialSelection.selectedSource, 'SESSION_ENV_FALLBACK_AFTER_DPAPI_401');
      assert.equal(jBSubD.credentialSelection.fallbackUsed, true);
      assert.equal(jBSubD.credentialSelection.dpapiRejectedWith401, true);
      assert.equal(jBSubD.credentialSelection.sessionDiffersFromDpapi, true);

      // Verify DPAPI file on disk was NEVER modified across all runs
      assert.equal(sha256File(dpapiFilePath), dpapiOriginalSha, 'DPAPI secret file must never be mutated by diagnostics');

      // Case E: Corrupted DPAPI file + unset session env -> DPAPI_CREDENTIAL_DECRYPT_FAILED, zero mutation
      const corruptLayout = createSyntheticInstallRoot(join(tmpDir, 'corrupt'), {
        includeDpapiTokenFile: true,
        dpapiSentinel: 'CORRUPT_NON_DPAPI_PAYLOAD_FOR_TEST\n',
      });
      const corruptShaBefore = sha256File(corruptLayout.dpapiPath!);
      const outBCorrupt = join(corruptLayout.diagnosticsRoot, 'b-corrupt-dpapi.json');
      const rBCorrupt = await runPs51Async(
        [
          '-File', SCRIPT_B,
          '-InstallRoot', corruptLayout.installRoot,
          '-RuntimeRoot', corruptLayout.runtimeRoot,
          '-LogRoot', corruptLayout.logRoot,
          '-CapturePath', corruptLayout.capturePath,
          '-BindAddress', '127.0.0.1',
          '-MarketDataPort', String(port1),
          '-OutputFile', outBCorrupt,
          '-NoPause',
        ],
        { IIPS_MARKET_DATA_TRANSPORT_TOKEN: undefined },
      );
      assert.equal(rBCorrupt.status, 2, `Case E corrupt DPAPI with unset session must exit 2:\n${rBCorrupt.stdout}\n${rBCorrupt.stderr}`);
      assert.equal(sha256File(corruptLayout.dpapiPath!), corruptShaBefore, 'Corrupt DPAPI file must not be overwritten or regenerated');
      const jBCorrupt = JSON.parse(readFileSync(outBCorrupt, 'utf8')) as {
        diagnosis: { code: string };
        credentialSelection: { dpapiDecryptionStatus: string };
        before: unknown;
      };
      assert.equal(jBCorrupt.diagnosis.code, 'DPAPI_CREDENTIAL_DECRYPT_FAILED');
      assert.equal(jBCorrupt.credentialSelection.dpapiDecryptionStatus, 'DECRYPT_FAILED');
      assert.equal(jBCorrupt.before, null);

      assert.equal(transport1.calls.length, 0, 'Daemon 1 must receive ZERO vendor requests');
      assert.equal(transport2.calls.length, 0, 'Daemon 2 must receive ZERO vendor requests');
    } finally {
      await daemon1.handle.shutdown();
      await daemon2.handle.shutdown();
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
