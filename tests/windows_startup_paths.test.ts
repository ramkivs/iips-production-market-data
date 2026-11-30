import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = process.cwd();
const startup = readFileSync(join(repo, 'windows-setup/03-Start-IipsServers.ps1'), 'utf8');
const common = readFileSync(join(repo, 'windows-setup/Iips-Common.ps1'), 'utf8');
const wrapper = readFileSync(join(repo, 'operator-scripts/Invoke-IipsDhanW06-AGI-DPAPI-Corrected.ps1'), 'utf8');
const stop = readFileSync(join(repo, 'windows-setup/06-Stop-IipsServers.ps1'), 'utf8');

describe('independent Windows startup repository roots', () => {
  it('resolves IRR services from IrrRepoRoot and IPD services from IpdRepoRoot', () => {
    assert.match(startup, /\[string\]\s+\$IrrRepoRoot\s*=\s*''/);
    assert.match(startup, /\[string\]\s+\$IpdRepoRoot\s*=\s*''/);
    assert.match(startup, /\$irrFrontend\s*=\s*Join-Path\s+\$IrrRepoRoot\s+'frontend'/);
    assert.match(startup, /\$ipdRoot\s*=\s*\$IpdRepoRoot/);
    assert.match(startup, /-WorkingDirectory\s+\$irrFrontend/);
    assert.match(startup, /-WorkingDirectory\s+\$ipdRoot/);
    assert.match(startup, /Join-Path\s+\$InstallRoot\s+'runtime'/);
    assert.match(startup, /Join-Path\s+\$InstallRoot\s+'logs'/);
    assert.match(startup, /installRoot\s*=\s*\$InstallRoot/);
  });

  it('recognizes the native detached process launcher and verifies inherited environment', () => {
    assert.ok(wrapper.includes('Start-IipsNativeDetachedProcess'));
    assert.ok(wrapper.includes('CreateProcess\\(app,\\s*mutableCommand'));
  });

  it('passes its configured checkout roots and log root to the nested stop script', () => {
    assert.match(wrapper, /06-Stop-IipsServers\.ps1'\) @\('-IrrRepoRoot',\$IrrRepoRoot,'-IpdRepoRoot',\$IPDRepoRoot,'-LogRoot',\$LogRoot,'-NoPause'\)/);
  });

  it('forwards the host-specific roots from the operator wrapper', () => {
    assert.ok(wrapper.includes("[string]$IrrRepoRoot='C:\\tmp\\iips-review-recovered'"));
    assert.ok(wrapper.includes("[string]$IPDRepoRoot='H:\\IIPS\\iips-production-market-data'"));
    assert.match(wrapper, /-InstallRoot',\$InstallRoot,'-IrrRepoRoot',\$IrrRepoRoot,'-IpdRepoRoot',\$IPDRepoRoot/);
    assert.match(wrapper, /-RuntimeRoot',\(Join-Path\s+\$InstallRoot\s+'runtime'\),'-LogRoot',\$LogRoot/);
  });

  it('forwards the shared transport endpoint and secret to the IRR child', () => {
    assert.match(startup, /\$marketDataBaseUrl\s*=\s*"http:\/\/\$BindAddress`:\$MarketDataPort"/);
    assert.match(startup, /\$marketDataTransportToken\s*=\s*\[string\]\s+\$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN/);
    assert.match(startup, /IsNullOrWhiteSpace\(\$marketDataTransportToken\)/);
    assert.match(startup, /'IIPS_MARKET_DATA_TRANSPORT_URL'\s*=\s*\$marketDataBaseUrl/);
    assert.match(startup, /'IIPS_MARKET_DATA_BASE_URL'\s*=\s*\$marketDataBaseUrl/);
    assert.match(startup, /'IIPS_MARKET_DATA_TRANSPORT_TOKEN'\s*=\s*\$marketDataTransportToken/);
    assert.match(startup, /-Environment\s+\$transportEnv/);
    assert.match(startup, /\$marketHealthHeaders\s*=\s*@\{\s*'Authorization'\s*=\s*"Bearer \$\(\$daemonEnv\['IIPS_MARKET_DATA_TRANSPORT_TOKEN'\]\)"/);
  });

  it('uses named-pipe readiness, preserves refusal errors, and tolerates locked logs', () => {
    assert.match(startup, /\$deadline\s*=\s*\(Get-Date\)\.AddSeconds\(60\)/);
    assert.match(startup, /\$foundPipe\s*=\s*@\(Get-IipsNamedPipes\s+-Filter\s+\$PipeName\)/);
    assert.ok(startup.includes("(?im)\\[g3\\]\\s+startup refused\\b"));
    assert.match(startup, /catch\s*\{\s*# Continue with named-pipe polling when redirected stderr is inaccessible\./);
    assert.match(startup, /Get-Content -LiteralPath \$p\.ErrLog -Tail 15 -ErrorAction Stop/);
    assert.match(startup, /Log is currently locked; original startup failure is preserved\./);
    assert.doesNotMatch(startup, /Get-Content -LiteralPath \$ipc\.ErrLog -Raw -ErrorAction SilentlyContinue/);
  });

  it('waits for the market-data listener before its authenticated health check', () => {
    const listenerAt = startup.indexOf('$marketListen = Wait-IipsPortListening');
    const healthAt = startup.indexOf('$marketHealth = Wait-IipsHttpReady', listenerAt);
    const ownerAt = startup.indexOf('$owner = Get-IipsPortOwner', healthAt);
    assert.ok(listenerAt >= 0 && healthAt > listenerAt && ownerAt > healthAt);
    assert.match(startup.slice(listenerAt, healthAt), /-TimeoutSeconds 120/);
    assert.match(startup.slice(listenerAt, healthAt), /-ExpectedAddress \$BindAddress/);
  });

  it('persists independent checkout roots and uses them when stopping managed services', () => {
    assert.match(startup, /irrRepoRoot\s*=\s*\$IrrRepoRoot/);
    assert.match(startup, /ipdRepoRoot\s*=\s*\$IpdRepoRoot/);
    assert.match(stop, /\$parsed\.PSObject\.Properties\[\$rootProperty\]/);
    assert.match(stop, /trusted repository roots/);
    assert.match(stop, /foreach \(\$root in \$repoRoots\)/);
    assert.match(stop, /\$cmdLower -like "\*\$root\*"/);
    assert.match(stop, /\$releaseDeadline = \(Get-Date\)\.AddSeconds\(\$StopTimeoutSeconds\)/);
    assert.doesNotMatch(stop, /Wait-IipsPortReleased -Port \$port -TimeoutSeconds \$StopTimeoutSeconds/);
  });

  it('validates repository roots independently and keeps pins explicit', () => {
    assert.match(startup, /Assert-IipsRepositoryRoot\s+-RepoDir\s+\$IrrRepoRoot\s+-Label\s+'IRR'/);
    assert.match(startup, /Assert-IipsRepositoryRoot\s+-RepoDir\s+\$IpdRepoRoot\s+-Label\s+'IPD'/);
    assert.match(common, /function\s+Assert-IipsRepositoryRoot/);
    assert.match(common, /function\s+Test-IipsCommitPin/);
    assert.match(common, /\$script:IipsExpectedIrrCommit\s*=\s*'b9a71318b1b56a148dbca6c28d1978e353f11bc8'/);
    assert.match(common, /\$script:IipsExpectedIpdCommit\s*=\s*'b605a61458a655bb555c6f340332fcf77a85c870'/);
  });
});
