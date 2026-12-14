#!/usr/bin/env node
/**
 * W-23 isolated synthetic file-backed save/restore test.
 *
 * Uses a throwaway OS temporary directory, two new Node processes, a fake
 * security, a fake quote, a fake in-process transport and a fixed test clock.
 * Does not contact the running daemon, open the portfolio, read credentials,
 * change configuration, or invoke a vendor. The test processes block Node's
 * network entry points. This is not an OS-level firewall or a test of the
 * existing daemon's disabled persistence configuration.
 *
 * Exit 0: this synthetic check passed. Exit 1: stopped/failed. No owner data or
 * full exception is printed. Unexpected interruption may leave a temporary
 * directory containing only the synthetic test file.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EXPECTED_DIGEST = '2212341f65b1ea36ee921767c9a4157fb354eb961af3137474b7dcf42407c3cb';
const EXPECTED_COUNT = 228;
const CLOCK = Date.parse('2026-11-25T06:00:00.000Z');
const ownFile = fileURLToPath(import.meta.url);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

function getBuildFingerprint(root) {
  const start = join(root, 'dist', 'src');
  const lines = [];
  function visit(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && entry.name.endsWith('.js')) {
        const path = relative(root, full).split(sep).join('/');
        lines.push(`${path}:${sha(readFileSync(full))}`);
      }
    }
  }
  visit(start);
  lines.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  return { count: lines.length, digest: sha(Buffer.from(lines.join('\n'), 'utf8')) };
}

async function blockNodeNetworking() {
  const net = (await import('node:net')).default;
  const http = (await import('node:http')).default;
  const https = (await import('node:https')).default;
  const http2 = (await import('node:http2')).default;
  const dgram = (await import('node:dgram')).default;
  const dns = (await import('node:dns')).default;
  const { syncBuiltinESMExports } = await import('node:module');
  const denied = () => { throw new Error('SYNTHETIC_TEST_NETWORK_BLOCKED'); };
  net.Socket.prototype.connect = denied;
  net.connect = denied;
  net.createConnection = denied;
  http.request = denied;
  http.get = denied;
  https.request = denied;
  https.get = denied;
  http2.connect = denied;
  dgram.Socket.prototype.send = denied;
  dgram.Socket.prototype.connect = denied;
  dns.lookup = denied;
  globalThis.fetch = denied;
  syncBuiltinESMExports();
  assert.throws(() => net.createConnection({ host: '127.0.0.1', port: 9 }), /SYNTHETIC_TEST_NETWORK_BLOCKED/);
}

async function phase(name, root, directory) {
  if (process.env.IIPS_W23_ISOLATED_CHILD !== '1' || !directory || lstatSync(directory).isSymbolicLink()) {
    throw new Error('invalid test directory');
  }
  const realDir = realpathSync(directory);
  if (dirname(realDir) !== realpathSync(tmpdir()) || !/^iips-w23-synthetic-[A-Za-z0-9]+$/.test(basename(realDir))) {
    throw new Error('invalid test directory');
  }
  if (name === 'save' && existsSync(join(realDir, 'synthetic-state.json'))) throw new Error('test file already exists');
  await blockNodeNetworking();
  const moduleAt = async (name) => import(pathToFileURL(join(root, 'dist', 'src', name)).href);
  const [{ DhanFileStateStore }, { DhanMarketDataService }, { DhanApiClient },
    { resolveDhanProviderConfig }, { DhanInstrumentRegistry }, { SecurityMaster }, { buildD114SecurityIdentity }] = await Promise.all([
    moduleAt('providers/dhan/dhan_file_state_store.js'),
    moduleAt('providers/dhan/dhan_market_data_service.js'),
    moduleAt('providers/dhan/dhan_api_client.js'),
    moduleAt('providers/dhan/dhan_config.js'),
    moduleAt('providers/dhan/dhan_instrument_map.js'),
    moduleAt('identity/security_master.js'),
    moduleAt('contracts/types.js'),
  ]);
  const fakeIsin = 'IN0000000001';
  const identity = buildD114SecurityIdentity(fakeIsin, 'EQ');
  assert.ok(identity, 'synthetic identity must be valid');
  const fakeMapping = {
    companyId: 'SYNTHETIC_COMPANY', isin: fakeIsin, securityId: `ISIN:${fakeIsin}:EQ`,
    exchange: 'NSE', symbol: 'SYNTHETIC', exchangeSegment: 'NSE_EQ', dhanSecurityId: '123456789',
    series: 'EQ', mappingProvenance: 'SYNTHETIC_PRE_ACCESS_FIXTURE', instrumentType: 'EQUITY', active: true,
  };
  let fakeCalls = 0;
  const fakeTransport = {
    async send() {
      fakeCalls += 1;
      return { status: 200, bodyText: JSON.stringify({ status: 'success', data: {
        NSE_EQ: { '123456789': { last_price: 123.45, ohlc: { open: 122, close: 121, high: 124, low: 120 },
          volume: 1000, net_change: 2.45, last_trade_time: '25/11/2026 11:30:00' } },
      } }) };
    },
  };
  const registry = new DhanInstrumentRegistry();
  registry.register(fakeMapping);
  const at = name === 'aged' ? CLOCK + 2 * 60 * 60 * 1000 : CLOCK;
  const client = new DhanApiClient({
    config: resolveDhanProviderConfig({}).config,
    transport: fakeTransport,
    credentialResolver: { resolve: async () => ({ accessToken: 'FAKE_TOKEN', clientId: 'FAKE_CLIENT' }) },
    now: () => at,
  });
  const store = new DhanFileStateStore({ path: join(directory, 'synthetic-state.json') });
  const service = new DhanMarketDataService({
    client, securityMaster: new SecurityMaster(), instrumentRegistry: registry,
    now: () => new Date(at), stateStore: store,
  });
  service.start();
  const query = { companyId: 'SYNTHETIC_COMPANY', securityIdentity: identity, exchangeSegment: 'NSE_EQ' };

  if (name === 'save') {
    const quote = await service.getQuote(query);
    assert.equal(quote.ok, true, 'synthetic transport must return a test quote');
    assert.equal(fakeCalls, 1);
    const before = service.getFreshness({ domain: 'D01_QUOTES', ...query });
    assert.equal(before.cacheState, 'CURRENT');
    assert.equal(before.verdict, 'GOOD');
    assert.equal(before.asOf, '2026-11-25T06:00:00.000Z');
    assert.equal(before.receivedAt, '2026-11-25T06:00:00.000Z');
    const saved = service.persistRetainedState();
    assert.equal(saved.outcome.status, 'SAVED');
    assert.equal(saved.snapshot.quotes.length, 1);
    const serialized = readFileSync(join(directory, 'synthetic-state.json'), 'utf8');
    for (const canary of ['FAKE_TOKEN', 'FAKE_CLIENT', 'accessToken', 'clientId', 'vault://']) {
      assert.equal(serialized.includes(canary), false, 'the synthetic state must not contain credential fields');
    }
    process.stdout.write(JSON.stringify({ phase: name, asOf: before.asOf, receivedAt: before.receivedAt }));
  } else if (name === 'restore') {
    const report = service.getStateRestoreReport();
    assert.equal(report.status, 'LOADED');
    assert.equal(report.quotesRestored, 1);
    const after = service.getFreshness({ domain: 'D01_QUOTES', ...query });
    assert.equal(after.cacheState, 'CURRENT');
    assert.equal(after.verdict, 'GOOD');
    assert.equal(fakeCalls, 0);
    process.stdout.write(JSON.stringify({ phase: name, asOf: after.asOf, receivedAt: after.receivedAt }));
  } else if (name === 'aged') {
    const report = service.getStateRestoreReport();
    assert.equal(report.status, 'LOADED');
    assert.equal(report.quotesRestored, 0);
    assert.equal(report.quotesDroppedAsUnavailable, 1);
    assert.equal(fakeCalls, 0);
    process.stdout.write(JSON.stringify({ phase: name, dropped: report.quotesDroppedAsUnavailable }));
  } else {
    throw new Error('unknown test phase');
  }
}

function childEnv() {
  const names = ['PATH', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'ComSpec', 'COMSPEC', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'LANG'];
  return {
    ...Object.fromEntries(names.filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]])),
    IIPS_W23_ISOLATED_CHILD: '1',
  };
}

function runPhase(name, root, directory) {
  const result = spawnSync(process.execPath, [ownFile, '--phase', name, root, directory], {
    cwd: root, env: childEnv(), encoding: 'utf8', timeout: 30000, maxBuffer: 64 * 1024,
    windowsHide: true,
  });
  if (result.error || result.status !== 0) throw new Error(`${name} phase failed`);
  const value = JSON.parse(result.stdout);
  if (value.phase !== name) throw new Error(`${name} phase invalid`);
  return value;
}

async function main() {
  if (process.argv[2] === '--phase') {
    await phase(process.argv[3], process.argv[4], process.argv[5]);
    return;
  }
  const root = resolve(process.cwd());
  const fingerprint = getBuildFingerprint(root);
  if (fingerprint.count !== EXPECTED_COUNT || fingerprint.digest !== EXPECTED_DIGEST) {
    console.error('W23 SYNTHETIC CHECK STOPPED: compiled IPD files do not match the reviewed build. No state was changed.');
    process.exitCode = 1;
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), 'iips-w23-synthetic-'));
  try {
    const saved = runPhase('save', root, dir);
    const restored = runPhase('restore', root, dir);
    assert.equal(restored.asOf, saved.asOf, 'original observation time must remain unchanged');
    assert.equal(restored.receivedAt, saved.receivedAt, 'original receipt time must remain unchanged');
    const aged = runPhase('aged', root, dir);
    assert.equal(aged.dropped, 1);
    console.log('W23 SYNTHETIC CHECK: PASS');
    console.log('Reviewed compiled IPD files matched: 228.');
    console.log('An artificial quote was saved to a temporary file and restored in a new test process.');
    console.log('Original test timestamps were preserved; an aged test quote was not restored as current.');
    console.log('No real portfolio, running daemon, credentials, or vendor was contacted.');
    console.log('This does not enable or prove persistence for the running Windows service.');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch(() => {
  if (process.argv[2] !== '--phase') console.error('W23 SYNTHETIC CHECK STOPPED: a test or setup step failed. No result established.');
  process.exitCode = 1;
});
