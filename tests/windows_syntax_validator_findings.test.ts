import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const persistence = readFileSync('windows-setup/05-Validate-PersistenceRestart.ps1', 'utf8');
const stop = readFileSync('windows-setup/06-Stop-IipsServers.ps1', 'utf8');
const common = readFileSync('windows-setup/Iips-Common.ps1', 'utf8');

describe('PowerShell validator findings stay corrected', () => {
  it('keeps native stderr separate and parses writer PID from emitted JSON', () => {
    assert.doesNotMatch(persistence, /2>&1\s*\|\s*Out-String/);
    assert.doesNotMatch(persistence, /\$writerResults\[[^\]]+\]\.pid/);
    assert.match(persistence, /\$writerResults\[\$c\]\.Output\s*\|\s*ConvertFrom-Json/);
    assert.match(persistence, /-RedirectStandardOutput\s+\$outFile[\s\S]*?-RedirectStandardError\s+\$errFile/);
  });

  it('reports an unresolved port owner without an else clause', () => {
    const portReport = stop.slice(stop.indexOf('$owner = Get-IipsPortOwner -Port $port', stop.indexOf('$releaseDeadline')), stop.indexOf('$held.Add($port)'));
    assert.match(portReport, /if \(\$null -ne \$owner\)/);
    assert.match(portReport, /if \(\$null -eq \$owner\)/);
    assert.doesNotMatch(portReport, /\belse\b/);
  });

  it('does not contain a forceful host-exit API reference in common helpers', () => {
    assert.doesNotMatch(common, /\[Environment\]::Exit/);
    assert.match(common, /function Write-IipsFinalStatus/);
  });
});
