import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('real compiled diagnostic executes verified snapshot bytes, without opening a socket', () => {
  const root = mkdtempSync(join(tmpdir(), 'w17-real-snapshot-'));
  try {
    const dist = join(root, 'dist');
    const compiler = resolve('node_modules/typescript/bin/tsc');
    const env = { PATH: process.env.PATH ?? '' };
    for (const key of ['SystemRoot', 'TEMP', 'TMP', 'HOME']) if (process.env[key]) env[key] = process.env[key];
    const built = spawnSync(process.execPath, [compiler, '--strict', '--skipLibCheck', '--target', 'ES2022',
      '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--types', 'node', '--rootDir', '.',
      '--outDir', dist, 'src/providers/dhan/dhan_market_data_http.ts'],
    { cwd: process.cwd(), encoding: 'utf8', env, timeout: 60000 });
    assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(root, 'package.json'), '{"type":"module"}\n');
    const entries = [];
    function walk(dir) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && entry.name.endsWith('.js')) {
          entries.push(`${relative(root, full).split(sep).join('/')}:${sha(readFileSync(full))}`);
        }
      }
    }
    walk(join(dist, 'src'));
    entries.sort();
    const digest = sha(entries.join('\n'));
    writeFileSync(join(dist, 'build-identity.json'), JSON.stringify({ schema: 'iips.ipd.build-identity/v1',
      onWire: false, gitAvailable: true, sourceDirty: false, sourceCommit: 'a'.repeat(40),
      digestScope: 'dist/src/**/*.js', fileCount: entries.length, emittedFilesDigest: digest }));
    const bootstrap = pathToFileURL(resolve('scripts/w17-verified-daemon-bootstrap.mjs')).href;
    const httpModule = join(dist, 'src/providers/dhan/dhan_market_data_http.js');
    const program = `
      import assert from 'node:assert/strict';
      import { writeFileSync } from 'node:fs';
      import { pathToFileURL } from 'node:url';
      import { createVerifiedModuleSnapshot, registerSnapshotLoader, publishProcessSnapshot } from ${JSON.stringify(bootstrap)};
      const snapshot = createVerifiedModuleSnapshot(${JSON.stringify(root)});
      writeFileSync(${JSON.stringify(httpModule)}, 'throw new Error("disk bytes were incorrectly loaded");');
      registerSnapshotLoader(snapshot);
      const declaration = publishProcessSnapshot(snapshot);
      const { createMarketDataHttpServer } = await import(pathToFileURL(${JSON.stringify(httpModule)}).href);
      const server = createMarketDataHttpServer({ service: {}, token: 'synthetic-test-token', host: '127.0.0.1', env: {} });
      const handler = server.listeners('request')[0];
      let responseStatus = 0;
      const body = await new Promise((done) => handler(
        { method: 'GET', url: '/v1/diagnostics/build-identity', headers: { authorization: 'Bearer synthetic-test-token' }, socket: { remoteAddress: '127.0.0.1' } },
        { setHeader() {}, writeHead(status) { responseStatus = status; }, end(value) { done(JSON.parse(value)); } }
      ));
      assert.equal(responseStatus, 200);
      assert.equal(body.emittedFilesDigest, ${JSON.stringify(digest)});
      assert.equal(body.instanceId, declaration.instanceId);
      assert.equal(body.pid, process.pid);
      assert.equal(body.assurance, 'LOCAL_TRUSTED_BOOTSTRAP_NOT_REMOTE_ATTESTATION');
      console.log('real-snapshot-diagnostic-ok');
    `;
    const executed = spawnSync(process.execPath, ['--input-type=module', '-e', program], { encoding: 'utf8', env, timeout: 30000 });
    assert.equal(executed.status, 0, `${executed.stdout}\n${executed.stderr}`);
    assert.match(executed.stdout, /real-snapshot-diagnostic-ok/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
