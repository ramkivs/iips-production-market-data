import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMarketDataHttpServer } from '../src/providers/dhan/dhan_market_data_http.js';
import { getVerifiedDaemonSnapshot } from '../src/providers/dhan/dhan_verified_process_identity.js';

const bootstrap: any = await import(pathToFileURL(resolve('scripts/w17-verified-daemon-bootstrap.mjs')).href);
const TOKEN = 'synthetic-local-only-token';

/** Exercise the request handler without opening a network socket or calling the service. */
function syntheticRequest(options: { authorization?: string; url?: string; remote?: string } = {}): Promise<{ status: number; body: any; headers: Record<string, string> }> {
  const server = createMarketDataHttpServer({ service: {} as never, token: TOKEN, host: '127.0.0.1', env: {} });
  const handler = server.listeners('request')[0] as (request: IncomingMessage, response: ServerResponse) => void;
  return new Promise((resolveResult) => {
    const headers: Record<string, string> = {};
    let status = 0;
    const req = { method: 'GET', url: options.url ?? '/v1/diagnostics/build-identity',
      headers: options.authorization ? { authorization: options.authorization } : {},
      socket: { remoteAddress: options.remote ?? '127.0.0.1' } } as unknown as IncomingMessage;
    const res = {
      setHeader: (name: string, value: string) => { headers[name.toLowerCase()] = value; },
      writeHead: (code: number, values: Record<string, string>) => { status = code; Object.assign(headers, values); },
      end: (body: string) => resolveResult({ status, body: JSON.parse(body), headers }),
    } as unknown as ServerResponse;
    handler(req, res);
  });
}

describe('W-17 verified process identity diagnostic — offline synthetic only', () => {
  it('fails closed without the trusted bootstrap and requires the existing bearer', async () => {
    assert.equal(getVerifiedDaemonSnapshot(), null);
    assert.equal((await syntheticRequest()).status, 401);
    assert.equal((await syntheticRequest({ authorization: `Bearer ${TOKEN}` })).status, 503);
    assert.equal((await syntheticRequest({ authorization: `Bearer ${TOKEN}`, remote: '10.0.0.10' })).status, 403);
    assert.equal((await syntheticRequest({ authorization: `Bearer ${TOKEN}`, url: '/v1/diagnostics/build-identity?x=1' })).status, 400);
  });

  it('rejects a malformed immutable process declaration without throwing', () => {
    const moduleUrl = new URL('../src/providers/dhan/dhan_verified_process_identity.js', import.meta.url).href;
    const script = `
      import assert from 'node:assert/strict';
      import { getVerifiedDaemonSnapshot } from ${JSON.stringify(moduleUrl)};
      const bad = Object.freeze({ get schema() { throw new Error('malformed'); } });
      Object.defineProperty(globalThis, Symbol.for('iips.w17.verified-daemon-snapshot.v1'), { value: bad });
      assert.equal(getVerifiedDaemonSnapshot(), null);
    `;
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? '' };
    for (const key of ['SystemRoot', 'TEMP', 'TMP', 'HOME']) if (process.env[key]) env[key] = process.env[key];
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
  });

  it('returns only immutable snapshot metadata to an authenticated loopback caller', async () => {
    bootstrap.publishProcessSnapshot({ sourceCommit: 'a'.repeat(40), digest: 'b'.repeat(64), fileCount: 2 });
    const result = await syntheticRequest({ authorization: `Bearer ${TOKEN}` });
    assert.equal(result.status, 200);
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.equal(result.body.pid, process.pid);
    assert.equal(result.body.assurance, 'LOCAL_TRUSTED_BOOTSTRAP_NOT_REMOTE_ATTESTATION');
    assert.equal(result.body.emittedFilesDigest, 'b'.repeat(64));
    assert.equal(JSON.stringify(result.body).includes(TOKEN), false);
    assert.deepEqual(Object.keys(result.body).sort(), ['assurance', 'capturedAtUtc', 'digestScope', 'emittedFilesDigest', 'fileCount', 'instanceId', 'pid', 'schema', 'sourceCommit', 'status'].sort());
    assert.equal((await syntheticRequest()).status, 401);
  });

  it('runs the snapshot and R1 comparison synthetic regressions without network access', () => {
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? '' };
    for (const key of ['SystemRoot', 'TEMP', 'TMP', 'HOME']) {
      if (process.env[key]) env[key] = process.env[key];
    }
    const result = spawnSync(process.execPath, ['--test', 'tests/w17_verified_snapshot.test.mjs', 'tests/w17_r1_snapshot_binding.test.mjs', 'tests/w17_r1_process_continuity.test.mjs', 'tests/w17_r1_offline_validation.test.mjs', 'tests/w17_snapshot_end_to_end.test.mjs'], { cwd: process.cwd(), encoding: 'utf8', env, timeout: 90000 });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /# fail 0/);
    assert.match(result.stdout, /# pass [1-9]\d*/);
  });
});
