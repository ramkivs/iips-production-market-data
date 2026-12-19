import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const wrapper = readFileSync('operator-scripts/Invoke-IipsDhanW06-AGI-DPAPI-Corrected.ps1', 'utf8');
test('EquiCore uses local default and secure input without embedding a credential', () => {
  assert.match(wrapper, /\$EquiCoreBaseUrl='http:\/\/127\.0\.0\.1:8614'/);
  assert.match(wrapper, /\[Security\.SecureString\]\$EquiCoreTransportToken/);
  assert.match(wrapper, /GetEnvironmentVariable\('IIPS_EQUICORE_TRANSPORT_TOKEN','Process'\)/);
  assert.match(wrapper, /\$env:IIPS_EQUICORE_BASE_URL = \$baseUrl/);
  assert.match(wrapper, /\$env:IIPS_EQUICORE_TRANSPORT_TOKEN = \$token/);
  assert.match(wrapper, /ZeroFreeBSTR\(\$pointer\)/);
  assert.doesNotMatch(wrapper, /[a-f0-9]{64}/i);
});
test('EquiCore is configured before service restart and restored on success and error', () => {
  const apply = wrapper.indexOf('  Set-EquiCoreLaunchEnvironment\n');
  assert.ok(apply > 0);
  assert.ok(apply < wrapper.indexOf("RunPs (Join-Path $WindowsSetupRoot '06-Stop-IipsServers.ps1')"));
  assert.equal(wrapper.match(/  Restore-EquiCoreLaunchEnvironment\n/g)?.length, 2);
  assert.match(wrapper, /SetEnvironmentVariable\('IIPS_EQUICORE_TRANSPORT_TOKEN',\$script:priorEquiCoreTransportToken,'Process'\)/);
  assert.match(wrapper, /\(TOKEN\|SECRET\|PASSWORD\|PRIVATE_KEY\|API_KEY\)/);
});
