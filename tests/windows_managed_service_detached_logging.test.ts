import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const common = readFileSync('windows-setup/Iips-Common.ps1', 'utf8');
const startup = readFileSync('windows-setup/03-Start-IipsServers.ps1', 'utf8');
const stop = readFileSync('windows-setup/06-Stop-IipsServers.ps1', 'utf8');

describe('managed Windows service detached logging', () => {
  it('redirects child output directly to persistent files rather than parent-owned pipe pumps', () => {
    const start = common.slice(common.indexOf('function Start-IipsService'), common.indexOf('# Process tree termination'));
    assert.match(start, /Start-Process\s+-FilePath\s+\$startFile/);
    assert.match(start, /-RedirectStandardOutput\s+\$outLog/);
    assert.match(start, /-RedirectStandardError\s+\$errLog/);
    const executableCode = start.replace(/#.*$/gm, '');
    assert.doesNotMatch(executableCode, /CopyToAsync|StandardOutput\.BaseStream|StandardError\.BaseStream/);
    assert.match(start, /return \[pscustomobject\]@\{ Label = \$Label; Pid = \$proc\.Id; OutLog = \$outLog; ErrLog = \$errLog/);
  });

  it('retains startup rollback and explicit PID-tree stop paths', () => {
    assert.match(startup, /Stop-IipsProcessTree\s+-ProcessId\s+\$p\.Pid\s+-Label\s+\$p\.Label/);
    assert.match(stop, /Stop-IipsProcessTree\s+-ProcessId\s+\$t\.Pid/);
    assert.match(common, /function Stop-IipsProcessTree/);
  });

  it('keeps managed daemon readiness and health checks in startup', () => {
    assert.match(startup, /Wait-IipsPortListening[\s\S]*?ExpectedAddress\s+\$BindAddress/);
    assert.match(startup, /marketHealthHeaders/);
    assert.match(startup, /\$marketHealth\s*=\s*Wait-IipsHttpReady/);
  });
});
