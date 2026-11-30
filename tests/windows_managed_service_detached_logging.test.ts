import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const common = readFileSync('windows-setup/Iips-Common.ps1', 'utf8');
const startup = readFileSync('windows-setup/03-Start-IipsServers.ps1', 'utf8');
const stop = readFileSync('windows-setup/06-Stop-IipsServers.ps1', 'utf8');

describe('managed Windows service detached logging', () => {
  it('uses detached native file handles and null stdin without parent-owned pipe pumps', () => {
    const start = common.slice(common.indexOf('function Start-IipsService'), common.indexOf('# Process tree termination'));
    const native = common.slice(common.indexOf('function Start-IipsNativeDetachedProcess'), common.indexOf('function Start-IipsService'));
    assert.match(start, /Start-IipsNativeDetachedProcess\s+-Executable\s+\$startFile/);
    assert.match(start, /-StdoutPath\s+\$outLog/);
    assert.match(start, /-StderrPath\s+\$errLog/);
    assert.match(native, /CreateFile\("NUL",\s*GENERIC_READ/);
    assert.match(native, /CreateFile\(stdoutPath,\s*GENERIC_WRITE/);
    assert.match(native, /CreateFile\(stderrPath,\s*GENERIC_WRITE/);
    assert.match(native, /CREATE_NO_WINDOW/);
    assert.doesNotMatch(common, /CopyToAsync|StandardOutput\.BaseStream|StandardError\.BaseStream/);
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
