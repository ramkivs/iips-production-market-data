import { it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

it('W-17 R1 DPAPI wrapper synthetic safeguards are included in the guarded suite', () => {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? '' };
  for (const key of ['SystemRoot', 'WINDIR', 'SystemDrive', 'OS', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'COMSPEC']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const result = spawnSync(process.execPath, ['--test', 'tests/w17_r1_dpapi_wrapper.test.mjs'], {
    // Multiple Windows PowerShell subprocesses each have their own timeout.
    cwd: process.cwd(), encoding: 'utf8', env, timeout: 420000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /# fail 0/);
  assert.match(result.stdout, /# pass [1-9]\d*/);
});
