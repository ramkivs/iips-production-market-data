import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectCapture, createLoopbackResolver, checkIdentities } from '../operator-scripts/Check-IipsW28SavedIdentities.mjs';

const PRIVATE = 'SENTINEL_PRIVATE_PORTFOLIO';
const COMPANY = 'SENTINEL_PRIVATE_COMPANY';
const ISIN = 'IN0000000001';
const SECURITY = `ISIN:${ISIN}:EQ`;
const TOKEN = 'SENTINEL_FAKE_LOCAL_TOKEN';
const ops = ['portfolio.list', 'portfolio.get', 'portfolio.revisions', 'portfolio.get'];
const fakeHolding = (overrides = {}) => ({
  companyId: COMPANY, symbol: 'SENTINEL_PRIVATE_SYMBOL', exchange: 'NSE', active: true,
  identityStatus: 'RESOLVED', resolutionDisposition: 'CANONICAL_P04',
  securityIdentity: { securityId: SECURITY, isin: ISIN, series: 'EQ', isinAuthority: 'NON_AUTHORITATIVE' },
  ...overrides,
});
function fixture(holdings = [fakeHolding()]) {
  const view = { portfolioId: PRIVATE, revision: 5, provenanceDigest: 'PRIVATE_DIGEST',
    holdings, totalHoldingsCount: holdings.length };
  const observation = { firstReadStartedAtUtc: '2026-11-01T00:00:00.000Z', finalReadCompletedAtUtc: '2026-11-01T00:00:01.000Z' };
  const capture = { schema: 'iips.w11-dep1.owner-bound-portfolio-capture.exact/v1',
    captureId: 'PRIVATE_CAPTURE', outcome: 'CONSISTENT_CAPTURE', selection: { portfolioId: PRIVATE },
    consumerObservation: observation, consistency: { consistent: true },
    reads: ops.map((op, i) => ({ sequence: i + 1, operation: op, responseProtocolVersion: 1, wireResult: {} })),
    irrMirror: { firstView: view, secondView: structuredClone(view),
      matchingRevisionEntry: { revision: 5, provenanceDigest: 'PRIVATE_DIGEST', holdingsCount: holdings.length } } };
  const bytes = Buffer.from(JSON.stringify(capture));
  const summary = { schema: 'iips.w11-dep1.owner-bound-portfolio-capture.summary/v1', captureId: capture.captureId,
    outcome: 'CONSISTENT_CAPTURE', exactCapture: { written: true, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') },
    consistency: { consistent: true }, consumerObservation: observation,
    portfolio: { revision: 5, holdingsArrayLength: holdings.length, holdingsCountReported: holdings.length } };
  return { capture, summary, bytes, summaryBytes: Buffer.from(JSON.stringify(summary)) };
}
function serialized(capture, summary) {
  const bytes = Buffer.from(JSON.stringify(capture));
  const updated = { ...summary, exactCapture: { written: true, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') } };
  return [bytes, Buffer.from(JSON.stringify(updated))];
}
const qualified = (row) => ({ status: 'QUALIFIED', companyId: row.companyId, exchange: row.exchange,
  securityIdentity: { securityId: row.securityId, isinAuthority: 'NON_AUTHORITATIVE' } });

test('nested saved identity is checked and output is aggregate-only', async () => {
  const data = fixture([fakeHolding(), fakeHolding({ companyId: 'SECOND' }), fakeHolding({ securityIdentity: null }), fakeHolding({ active: false })]);
  const parsed = inspectCapture(data.bytes, data.summaryBytes);
  let calls = 0;
  const report = await checkIdentities(parsed, async (row) => {
    calls++;
    return row.companyId === COMPANY ? qualified(row) : { status: 'UNRESOLVED', reason: 'MISSING_P04_CORRESPONDENCE', details: PRIVATE };
  });
  assert.equal(calls, 2);
  assert.equal(report.activeHoldings, 3);
  assert.equal(report.inactiveHoldings, 1);
  assert.equal(report.incompleteSavedIdentities, 1);
  assert.equal(report.qualified, 1);
  assert.equal(report.unresolved, 1);
  assert.equal(report.reasonCounts.MISSING_P04_CORRESPONDENCE, 1);
  assert.equal(report.entireRuntimeRegistryEquivalent, false);
  assert.equal(report.providerMappingIdCompared, false);
  for (const secret of [PRIVATE, COMPANY, ISIN, TOKEN, 'PRIVATE_DIGEST', 'SENTINEL_PRIVATE_SYMBOL']) {
    assert.equal(JSON.stringify(report).includes(secret), false);
  }
});

test('bad bytes, summary, views, counts, sequence and timestamps fail before requests', () => {
  const d = fixture();
  assert.throws(() => inspectCapture(Buffer.concat([d.bytes, Buffer.from(' ')]), d.summaryBytes));
  for (const mutate of [
    (c, s) => { s.captureId = 'other'; },
    (c, s) => { s.portfolio.revision = 6; },
    (c) => { c.irrMirror.secondView.holdings[0].exchange = 'BSE'; },
    (c) => { c.irrMirror.matchingRevisionEntry.holdingsCount = 99; },
    (c) => { c.reads[2].operation = 'portfolio.get'; },
    (c) => { c.consumerObservation.firstReadStartedAtUtc = 'invalid'; },
    (c) => { c.consistency.consistent = false; },
  ]) {
    const capture = structuredClone(d.capture); const summary = structuredClone(d.summary); mutate(capture, summary);
    assert.throws(() => inspectCapture(...serialized(capture, summary)));
  }
});

test('conflicting, missing or noncanonical identities are never sent', async () => {
  for (const bad of [
    { isin: 'IN0000000002' }, { identityStatus: 'UNRESOLVED' }, { resolutionDisposition: 'OTHER' },
    { securityIdentity: { securityId: SECURITY, isin: ISIN, series: 'BE', isinAuthority: 'NON_AUTHORITATIVE' } },
    { exchange: 'OTHER' }, { companyId: '' },
  ]) {
    const d = fixture([fakeHolding(bad)]); const parsed = inspectCapture(d.bytes, d.summaryBytes);
    const report = await checkIdentities(parsed, () => { throw new Error('must not be called'); });
    assert.equal(report.incompleteSavedIdentities, 1);
    assert.equal(report.localRequests, 0);
  }
});

test('contradictory qualified response or transport failure aborts without a report', async () => {
  const d = fixture(); const parsed = inspectCapture(d.bytes, d.summaryBytes);
  await assert.rejects(checkIdentities(parsed, async (row) => ({ ...qualified(row), exchange: 'BSE' })));
  await assert.rejects(checkIdentities(parsed, async () => { throw new Error('SENTINEL_SECRET'); }));
  await assert.rejects(checkIdentities(parsed, async () => ({ status: 'UNKNOWN' })));
});

test('loopback transport uses only identity POST and no retry; HTTP failures stop', async () => {
  let calls = 0; let lastBody = null; let status = 200;
  const server = http.createServer((req, res) => {
    calls++;
    assert.equal(req.method, 'POST'); assert.equal(req.url, '/v1/identity/resolve');
    assert.equal(req.headers.authorization, `Bearer ${TOKEN}`);
    let raw = ''; req.on('data', (part) => { raw += part; });
    req.on('end', () => { lastBody = JSON.parse(raw); res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(qualified(lastBody))); });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port; const resolver = createLoopbackResolver(TOKEN, port);
    const row = { companyId: COMPANY, exchange: 'NSE', securityId: SECURITY };
    assert.equal((await resolver(row)).status, 'QUALIFIED');
    assert.deepEqual(lastBody, row);
    status = 500;
    await assert.rejects(resolver(row));
    assert.equal(calls, 2);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('duplicate saved holdings are counted separately and unknown reasons stay generic', async () => {
  const d = fixture([fakeHolding(), fakeHolding()]);
  const report = await checkIdentities(inspectCapture(d.bytes, d.summaryBytes), async () => ({ status: 'AMBIGUOUS', reason: 'SECRET_SENTINEL' }));
  assert.equal(report.localRequests, 2);
  assert.equal(report.ambiguous, 2);
  assert.deepEqual(report.reasonCounts, { OTHER: 2 });
  assert.equal(JSON.stringify(report).includes('SECRET_SENTINEL'), false);
});

test('CLI rejects corrupt capture and unsafe environment without disclosing private input', () => {
  const dir = mkdtempSync(join(tmpdir(), 'w28-fake-'));
  try {
    const d = fixture(); const capturePath = join(dir, 'secret-capture.json'); const summaryPath = join(dir, 'secret-summary.json');
    writeFileSync(capturePath, Buffer.concat([d.bytes, Buffer.from(' ')])); writeFileSync(summaryPath, d.summaryBytes);
    const input = Buffer.from(JSON.stringify({ capturePath, summaryPath, transportToken: TOKEN })).toString('base64');
    const script = fileURLToPath(new URL('../operator-scripts/Check-IipsW28SavedIdentities.mjs', import.meta.url));
    for (const env of [{ ...process.env }, { ...process.env, NODE_USE_ENV_PROXY: '1' }]) {
      const result = spawnSync(process.execPath, [script], { input, encoding: 'utf8', env });
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /STOPPED/);
      for (const secret of [TOKEN, dir, PRIVATE, COMPANY, ISIN, input]) assert.equal(result.stderr.includes(secret), false);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
