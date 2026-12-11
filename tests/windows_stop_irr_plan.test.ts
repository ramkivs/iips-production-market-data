import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const stop = readFileSync('windows-setup/06-Stop-IipsServers.ps1', 'utf8');
test('IRR launcher plan is required and revalidated before stopping', () => {
  const plan = stop.indexOf('$irrPlans = New-Object');
  const initial = stop.indexOf('Recheck every planned tree before stopping anything', plan);
  const stopping = stop.indexOf('Stop-IipsProcessTree -ProcessId $t.Pid', initial);
  assert.ok(plan > 0 && initial > plan && stopping > initial);
  assert.match(stop.slice(plan, stopping), /Cannot prove the .*launcher tree/);
  assert.match(stop.slice(plan, stopping), /remaining processes were not stopped/);
  assert.match(stop.slice(plan, stopping), /ListenerCreation/);
  assert.doesNotMatch(stop, /Log\s+"\s*\$cmd"/);
});
