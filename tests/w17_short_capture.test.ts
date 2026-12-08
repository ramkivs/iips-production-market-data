import { it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

for (const file of ['tests/w17_short_capture.test.mjs', 'tests/w17_short_dpapi_wrapper.test.mjs']) {
  it(`W-17 short-window safeguards are included in the guarded suite: ${file}`, () => {
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? '' };
    for (const key of ['SystemRoot', 'WINDIR', 'SystemDrive', 'OS', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'COMSPEC']) {
      if (process.env[key]) env[key] = process.env[key];
    }
    const result = spawnSync(process.execPath, ['--test', file], {
      cwd: process.cwd(), encoding: 'utf8', env, timeout: 420000,
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /# fail 0/);
    assert.match(result.stdout, /# pass [1-9]\d*/);
  });
}
