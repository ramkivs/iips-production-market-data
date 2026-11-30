import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const monitor = readFileSync('operator-scripts/Invoke-W14WithDaemonMonitor.ps1', 'utf8');

describe('W-14 monitor DPAPI token lifecycle', () => {
  it('loads only the configured existing protected credential without logging its value', () => {
    assert.match(monitor, /TransportTokenPath\s*=\s*'H:\\IIPS\\runtime\\secrets\\market-data-transport-token\.dpapi'/);
    assert.match(monitor, /ConvertTo-SecureString\s+-String\s+\$protectedText/);
    assert.match(monitor, /SecureStringToBSTR/);
    assert.match(monitor, /transportTokenPresent\s*=\s*-not\s+\[string\]::IsNullOrWhiteSpace/);
    assert.match(monitor, /note\s*=\s*'Token value is intentionally not logged\.'/);
    assert.doesNotMatch(monitor, /Write-(?:Host|MonitorRecord).*plainToken/);
  });

  it('injects the token before launching the W-14 child and restores the caller environment in finally', () => {
    const runStart = monitor.indexOf("recordType = 'runStart'");
    const inject = monitor.indexOf('Set-OperatorTransportTokenFromDpapi');
    const launch = monitor.indexOf('Start-Process -FilePath $PowerShellPath');
    const finalRestore = monitor.lastIndexOf('Restore-OperatorTransportTokenEnvironment');
    const finallyBlock = monitor.lastIndexOf('finally {');
    assert.ok(inject > 0 && runStart > inject && launch > runStart);
    assert.ok(finalRestore > finallyBlock && finalRestore < monitor.length);
    assert.match(monitor, /if \(\$script:hadPriorTransportToken\)[\s\S]*?\$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN = \$script:priorTransportToken/);
    assert.match(monitor, /Remove-Item Env:\\IIPS_MARKET_DATA_TRANSPORT_TOKEN/);
  });
});
