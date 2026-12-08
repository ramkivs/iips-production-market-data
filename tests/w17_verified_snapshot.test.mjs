import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createVerifiedModuleSnapshot, publishProcessSnapshot } from '../scripts/w17-verified-daemon-bootstrap.mjs';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const bootstrap = pathToFileURL(resolve('scripts/w17-verified-daemon-bootstrap.mjs')).href;

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'w17-snapshot-'));
  const src = join(root, 'dist', 'src');
  mkdirSync(join(src, 'providers', 'dhan'), { recursive: true });
  const entries = [
    ['dist/src/providers/dhan/dhan_local_daemon.js', 'export const marker = "snapshot";\n'],
    ['dist/src/a.js', 'export const value = 42;\n'],
  ];
  for (const [name, content] of entries) {
    const path = join(root, name); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, content);
  }
  const lines = entries.map(([name, content]) => `${name}:${sha(content)}`).sort();
  const stamp = {
    schema: 'iips.ipd.build-identity/v1', onWire: false, gitAvailable: true, sourceDirty: false,
    sourceCommit: 'a'.repeat(40), digestScope: 'dist/src/**/*.js', fileCount: entries.length,
    emittedFilesDigest: sha(lines.join('\n')),
  };
  const stampPath = join(root, 'dist', 'build-identity.json');
  writeFileSync(stampPath, JSON.stringify(stamp));
  return { root, src, entries, stamp, stampPath };
}

function usingFixture(fn) {
  const data = fixture();
  try { return fn(data); } finally { rmSync(data.root, { recursive: true, force: true }); }
}

test('snapshot validates the build stamp against captured JS bytes', () => usingFixture(({ root, stamp }) => {
  const snapshot = createVerifiedModuleSnapshot(root);
  assert.equal(snapshot.digest, stamp.emittedFilesDigest);
  assert.equal(snapshot.fileCount, 2);
  assert.equal(snapshot.sourceCommit, stamp.sourceCommit);
}));

test('snapshot rejects dirty, malformed, missing and altered build inputs', () => usingFixture(({ root, src, stamp, stampPath }) => {
  for (const edit of [
    { sourceDirty: true }, { gitAvailable: false }, { onWire: true },
    { sourceCommit: 'invalid' }, { digestScope: 'dist/**/*' }, { fileCount: 0 },
    { emittedFilesDigest: '0'.repeat(64) },
  ]) {
    writeFileSync(stampPath, JSON.stringify({ ...stamp, ...edit }));
    assert.throws(() => createVerifiedModuleSnapshot(root));
  }
  writeFileSync(stampPath, JSON.stringify(stamp));
  writeFileSync(join(src, 'a.js'), 'export const value = 99;\n');
  assert.throws(() => createVerifiedModuleSnapshot(root), /does not match/);
  rmSync(stampPath);
  assert.throws(() => createVerifiedModuleSnapshot(root));
}));

test('registered loader executes captured bytes after disk changes and rejects new in-scope modules', () => usingFixture(({ root, src }) => {
  const entry = join(src, 'providers', 'dhan', 'dhan_local_daemon.js');
  const unlisted = join(src, 'new.js');
  const script = `
    import assert from 'node:assert/strict';
    import { writeFileSync, rmSync, symlinkSync } from 'node:fs';
    import { pathToFileURL } from 'node:url';
    import { createVerifiedModuleSnapshot, registerSnapshotLoader } from ${JSON.stringify(bootstrap)};
    const snapshot = createVerifiedModuleSnapshot(${JSON.stringify(root)});
    writeFileSync(${JSON.stringify(entry)}, 'export const marker = "changed-on-disk";');
    registerSnapshotLoader(snapshot);
    const module = await import(pathToFileURL(${JSON.stringify(entry)}).href);
    assert.equal(module.marker, 'snapshot');
    const second = ${JSON.stringify(join(src, 'a.js'))};
    rmSync(second);
    const outside = ${JSON.stringify(join(root, 'outside.js'))};
    writeFileSync(outside, 'throw new Error("outside bytes loaded");');
    try { symlinkSync(outside, second); } catch (error) { if (!['EPERM', 'EACCES'].includes(error.code)) throw error; }
    assert.equal((await import(pathToFileURL(second).href)).value, 42);
    await assert.rejects(import(pathToFileURL(second).href + '?changed'), /query or fragment/);
    writeFileSync(${JSON.stringify(unlisted)}, 'export const x = 1;');
    await assert.rejects(import(pathToFileURL(${JSON.stringify(unlisted)}).href), /absent from the verified snapshot/);
    console.log('snapshot-loader-ok');
  `;
  const env = { PATH: process.env.PATH ?? '' };
  for (const key of ['SystemRoot', 'TEMP', 'TMP', 'HOME']) if (process.env[key]) env[key] = process.env[key];
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env });
  assert.match(output, /snapshot-loader-ok/);
  assert.match(readFileSync(entry, 'utf8'), /changed-on-disk/);
}));

test('direct bootstrap rejects runtime arguments before opening any listener', () => {
  const env = { PATH: process.env.PATH ?? '' };
  for (const key of ['SystemRoot', 'TEMP', 'TMP', 'HOME']) if (process.env[key]) env[key] = process.env[key];
  const result = spawnSync(process.execPath, [fileURLToPath(bootstrap), '--unexpected'], { encoding: 'utf8', env });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /startup failed/);
});

test('declaration is immutable, process-bound, allow-listed and cannot be replaced', () => usingFixture(({ root }) => {
  const record = publishProcessSnapshot(createVerifiedModuleSnapshot(root));
  assert.equal(record.pid, process.pid);
  assert.equal(record.assurance, 'LOCAL_TRUSTED_BOOTSTRAP_NOT_REMOTE_ATTESTATION');
  assert.equal(Object.isFrozen(record), true);
  assert.throws(() => { record.pid = 1; }, TypeError);
  assert.throws(() => publishProcessSnapshot(createVerifiedModuleSnapshot(root)), /already exists/);
  assert.deepEqual(Object.keys(record).sort(), ['assurance', 'capturedAtUtc', 'digestScope', 'emittedFilesDigest', 'fileCount', 'instanceId', 'pid', 'schema', 'sourceCommit', 'status'].sort());
}));
