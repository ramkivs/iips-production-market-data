import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { assess, bodies, vendorBodies } from '../evidence/dhan-w17-e4/scripts/infy-observation/w17-infy-observation.mjs';
const script = resolve('evidence/dhan-w17-e4/scripts/infy-observation/w17-infy-observation.mjs');
const digest = (s) => createHash('sha256').update(s).digest('hex');
function child(args, env, entry = script) {
  return new Promise((done) => {
    const p = spawn(process.execPath, [entry, ...args], { env: { ...process.env, ...env } });
    let out = '', err = ''; p.stdout.on('data', x => out += x); p.stderr.on('data', x => err += x);
    p.on('close', code => done({ code, out, err }));
  });
}
function syntheticCapture(action, kind, seq, status) {
  const body = JSON.stringify(vendorBodies[kind]); const response = JSON.stringify(status === 200 ? { synthetic: true } : { error: 'auth' });
  const now = new Date().toISOString();
  return {
    recordId: 'DHAN-HTTP-RAW-EXCHANGE', correlationId: kind === 'quote' ? `local-synthetic-${seq}` : action,
    exchangeSequence: seq, capturedAtUtc: now, outcome: 'RESPONSE_RECEIVED',
    request: { method: 'POST', url: `https://api.dhan.co/v2${kind === 'quote' ? '/marketfeed/quote' : '/charts/historical'}`,
      pathSuffix: kind === 'quote' ? '/marketfeed/quote' : '/charts/historical',
      body, bodyBytes: Buffer.byteLength(body), bodySha256: digest(body), sentAtUtc: now,
      headers: [{ name: 'access-token', value: '[REDACTED]' }, { name: 'client-id', value: '[REDACTED]' }], redactedHeaderNames: ['access-token', 'client-id'] },
    response: { httpStatus: status, bodyText: response, bodyBytes: Buffer.byteLength(response), bodySha256: digest(response) },
  };
}
async function fixture(kind, statuses, omitCapture = false, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'w17-synthetic-')); const cap = join(root, 'capture'); mkdirSync(cap);
  let counter = 0, posts = 0; const seen = [];
  const server = createServer((req, res) => {
    if (req.url === '/v1/diagnostics') return res.end(JSON.stringify({ vendorEgressMode: 'IPD_SERVER_HTTPS', requestCounters: { vendorRequestsTotal: counter } }));
    if (req.url.startsWith('/v1/freshness?')) {
      if (options.freshnessUnavailable) { res.statusCode = 503; return res.end(); }
      return res.end(JSON.stringify({ domain: 'D01_QUOTES', cacheState: posts ? 'CURRENT' : 'MISS', quotePolicyMode: 'BOUNDED_RISK_CONFIGURED', policyAssessment: posts ? 'COVERED' : undefined, verdict: posts ? 'GOOD' : 'UNKNOWN', unknownField: options.freshnessIncludesToken ? 'synthetic-only-token' : 'must-not-be-retained' }));
    }
    if (req.url !== (kind === 'quote' ? '/v1/quotes' : '/v1/historical')) { res.statusCode = 404; return res.end(); }
    posts++; let chunks = ''; req.on('data', b => chunks += b); req.on('end', () => {
      seen.push({ body: JSON.parse(chunks), headers: req.headers });
      for (const [index, status] of statuses.entries()) {
        counter++; if (!omitCapture) writeFileSync(join(cap, `raw-exchange-synthetic-${index}.json`), JSON.stringify(syntheticCapture(req.headers['x-iips-action-id'], kind, index + 1, status)));
      }
      if (options.suppressed) { res.statusCode = 502; return res.end(JSON.stringify({ ok: false, failure: { code: 'STALE_DATA_SUPPRESSED' } })); }
      res.end(JSON.stringify(kind === 'quote' ? { ok: true, envelope: { synthetic: true } } : { ok: true, result: { candles: [{ close: 1 }], provenance: { servedFromCache: false } } }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const env = { IIPS_MARKET_DATA_TRANSPORT_TOKEN: 'synthetic-only-token', IIPS_DHAN_HTTP_CAPTURE_PATH: cap, IIPS_MARKET_DATA_DAEMON_PORT: String(server.address().port) };
  return { root, cap, env, seen, getPosts: () => posts, close: async () => { await new Promise(r => server.close(r)); rmSync(root, { recursive: true, force: true }); } };
}

test('frozen request identity and inclusive-to-exclusive end are correct', () => {
  assert.deepEqual(bodies.historical, { companyId: 'EQ_INFY_IN', exchangeSegment: 'NSE_EQ', isin: 'INE009A01021', interval: '1D', fromDate: '2024-05-29', toDate: '2024-06-03' });
  assert.equal(vendorBodies.historical.toDate, '2024-06-04');
  assert.deepEqual(vendorBodies.quote, { NSE_EQ: [1594] });
});

test('historical joined capture, full response and no package replay', async () => {
  const f = await fixture('historical', [200]);
  try {
    const pkg = join(f.root, 'hist'); const r = await child(['--execute', 'historical', '--package', pkg], f.env);
    assert.equal(r.code, 0, r.err); assert.equal(f.getPosts(), 1); assert.deepEqual(f.seen[0].body, bodies.historical);
    assert.equal(f.seen[0].headers['x-iips-trace-version'], '1');
    const obs = JSON.parse(readFileSync(join(pkg, 'observation.json')));
    assert.equal(f.seen[0].headers['x-iips-action-id'], obs.correlationId);
    assert.equal(obs.rawVendorCapture.exchanges[0].correlationId, obs.correlationId);
    assert.match(readFileSync(join(pkg, 'LIVE_REQUEST_ATTEMPTED.txt'), 'utf8'), /D2Budget/);
    const check = await child(['--verify', pkg], {}); assert.equal(check.code, 0, check.err);
    const validationDir = join(f.root, 'validation');
    await child(['--observation', join(pkg, 'observation.json'), '--raw-capture-dir', f.cap, '--out', validationDir], {}, resolve('evidence/dhan-w17-e4/scripts/w17-revalidate.mjs'));
    const records = readdirSync(validationDir); assert.equal(records.length, 1);
    const validation = JSON.parse(readFileSync(join(validationDir, records[0])));
    assert.equal(validation.checks.find((c) => c.id === 'VL-RAW-01').status, 'PASS');
    assert.equal(validation.revalidationProvenance.matchedRawExchanges, 1);
    const again = await child(['--execute', 'historical', '--package', pkg], f.env); assert.notEqual(again.code, 0); assert.equal(f.getPosts(), 1);
    writeFileSync(join(pkg, 'daemon-response.bin'), 'tampered');
    assert.notEqual((await child(['--verify', pkg], {})).code, 0);
  } finally { await f.close(); }
});

test('quote retry is budgeted and attribution explicitly not an action ID join', async () => {
  const f = await fixture('quote', [401, 200]);
  try {
    const pkg = join(f.root, 'quote'); const r = await child(['--execute', 'quote', '--package', pkg], f.env);
    assert.equal(r.code, 0, r.err); assert.equal(f.getPosts(), 1); assert.deepEqual(f.seen[0].body, bodies.quote);
    const obs = JSON.parse(readFileSync(join(pkg, 'observation.json')));
    assert.equal(obs.vendorAttemptBudget.observedDelta, 2); assert.match(obs.captureAttribution, /NOT_ACTION_ID_JOIN/);
    assert.equal(obs.freshnessSnapshots.before.fields.cacheState, 'MISS');
    assert.equal(obs.freshnessSnapshots.after.fields.cacheState, 'CURRENT');
    assert.equal(obs.freshnessSnapshots.after.fields.policyAssessment, 'COVERED');
    assert.equal(obs.freshnessSnapshots.after.fields.unknownField, undefined);
    assert.notEqual(obs.rawVendorCapture.exchanges[0].correlationId, obs.correlationId);
    assert.equal((await child(['--verify', pkg], {})).code, 0);
  } finally { await f.close(); }
});

test('missing capture is inconclusive and cannot trigger repeat', async () => {
  const f = await fixture('historical', [200], true);
  try {
    const pkg = join(f.root, 'missing'); const r = await child(['--execute', 'historical', '--package', pkg], f.env);
    assert.equal(r.code, 4, r.err); assert.equal(f.getPosts(), 1);
    assert.equal(JSON.parse(readFileSync(join(pkg, 'observation.json'))).outcome.ok, false);
    assert.notEqual((await child(['--execute', 'historical', '--package', pkg], f.env)).code, 0); assert.equal(f.getPosts(), 1);
  } finally { await f.close(); }
});

test('counter mismatch, unexpected retries and failed response fail closed', () => {
  const good = { status: 200, body: { ok: true }, responseRetained: true };
  const captures = [{ status: 500, sequence: 1, errors: [] }, { status: 200, sequence: 2, errors: [] }];
  assert.equal(assess('quote', good, captures, 2).status, 'INCONCLUSIVE');
  assert.equal(assess('quote', good, [captures[1]], 0).status, 'INCONCLUSIVE');
  assert.equal(assess('quote', { ...good, status: 500 }, [captures[1]], 1).status, 'INCONCLUSIVE');
});

test('compiled production builder generates the frozen daily body', async () => {
  const { buildDhanHistoricalRequestBody } = await import('../dist/src/providers/dhan/dhan_historical_dto.js');
  const body = buildDhanHistoricalRequestBody({ dhanSecurityId: '1594', exchangeSegment: 'NSE_EQ', interval: '1D', fromDate: '2024-05-29', toDate: '2024-06-03' });
  assert.deepEqual(JSON.parse(body), vendorBodies.historical);
});

test('capture tampering makes offline verification inconclusive', async () => {
  const f = await fixture('quote', [200]);
  try {
    const pkg = join(f.root, 'quote'); assert.equal((await child(['--execute', 'quote', '--package', pkg], f.env)).code, 0);
    const capture = join(f.cap, 'raw-exchange-synthetic-0.json');
    const data = JSON.parse(readFileSync(capture)); data.response.bodyText = 'tampered'; writeFileSync(capture, JSON.stringify(data));
    assert.notEqual((await child(['--verify', pkg], {})).code, 0);
    assert.equal(f.getPosts(), 1);
  } finally { await f.close(); }
});

test('suppressed after-hours quote retains evidence but is not a successful observation', async () => {
  const f = await fixture('quote', [200], false, { suppressed: true });
  try {
    const pkg = join(f.root, 'suppressed');
    assert.equal((await child(['--execute', 'quote', '--package', pkg], f.env)).code, 4);
    assert.equal(f.getPosts(), 1);
    const obs = JSON.parse(readFileSync(join(pkg, 'observation.json')));
    assert.equal(obs.response.httpStatus, 502);
    assert.equal(obs.response.body.failure.code, 'STALE_DATA_SUPPRESSED');
    assert.equal(obs.rawVendorCapture.exchangeCount, 1);
    assert.equal(obs.outcome.ok, false);
    assert.equal((await child(['--verify', pkg], {})).code, 4);
  } finally { await f.close(); }
});

test('offline verification preserves execution-time inconclusive errors', async () => {
  const f = await fixture('quote', [200]);
  try {
    const pkg = join(f.root, 'quote'); assert.equal((await child(['--execute', 'quote', '--package', pkg], f.env)).code, 0);
    const path = join(pkg, 'observation.json'); const obs = JSON.parse(readFileSync(path));
    obs.outcome = { classification: 'EXECUTION_FAILED', ok: false, errors: ['CAPTURE_READ_OR_SECRET_CHECK_FAILED'] };
    writeFileSync(path, JSON.stringify(obs));
    const verified = await child(['--verify', pkg], {});
    assert.equal(verified.code, 4); assert.match(verified.err, /EXECUTION_RECORDED_AS_INCONCLUSIVE/);
    assert.equal(f.getPosts(), 1);
  } finally { await f.close(); }
});

test('unavailable freshness snapshots remain explicit and do not fabricate metadata', async () => {
  const f = await fixture('quote', [200], false, { freshnessUnavailable: true });
  try {
    const pkg = join(f.root, 'quote'); assert.equal((await child(['--execute', 'quote', '--package', pkg], f.env)).code, 0);
    const obs = JSON.parse(readFileSync(join(pkg, 'observation.json')));
    assert.equal(obs.freshnessSnapshots.before.status, 'UNAVAILABLE');
    assert.equal(obs.freshnessSnapshots.after.status, 'UNAVAILABLE');
    assert.equal(f.getPosts(), 1);
  } finally { await f.close(); }
});

test('freshness response containing transport token is not retained', async () => {
  const f = await fixture('quote', [200], false, { freshnessIncludesToken: true });
  try {
    const pkg = join(f.root, 'quote'); assert.equal((await child(['--execute', 'quote', '--package', pkg], f.env)).code, 0);
    const bytes = readFileSync(join(pkg, 'observation.json'), 'utf8');
    const obs = JSON.parse(bytes);
    assert.equal(obs.freshnessSnapshots.before.status, 'UNAVAILABLE');
    assert.equal(obs.freshnessSnapshots.after.status, 'UNAVAILABLE');
    assert.equal(bytes.includes('synthetic-only-token'), false);
    assert.equal(f.getPosts(), 1);
  } finally { await f.close(); }
});

test('verification rejects an out-of-window capture even when its hash matches', async () => {
  const f = await fixture('quote', [200]);
  try {
    const pkg = join(f.root, 'quote'); assert.equal((await child(['--execute', 'quote', '--package', pkg], f.env)).code, 0);
    const path = join(pkg, 'observation.json'); const obs = JSON.parse(readFileSync(path));
    const capture = join(f.cap, obs.rawVendorCapture.exchanges[0].file);
    const data = JSON.parse(readFileSync(capture));
    data.request.sentAtUtc = '2026-01-01T00:00:00.000Z'; data.capturedAtUtc = '2026-01-01T00:00:01.000Z';
    const bytes = JSON.stringify(data); writeFileSync(capture, bytes);
    obs.rawVendorCapture.exchanges[0].fileSha256 = digest(bytes);
    writeFileSync(path, JSON.stringify(obs));
    const verified = await child(['--verify', pkg], {});
    assert.equal(verified.code, 4); assert.match(verified.err, /CAPTURE_OUTSIDE_OBSERVATION_TIME_WINDOW/);
    assert.equal(f.getPosts(), 1);
  } finally { await f.close(); }
});
