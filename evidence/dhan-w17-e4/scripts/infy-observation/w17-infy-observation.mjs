#!/usr/bin/env node
// Bounded W-17 observation tool. Only localhost daemon access; never calls Dhan directly.
import http from 'node:http';
import { randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HEAD = 'NOT_VENDOR_QUALIFIED';
const identity = { companyId: 'EQ_INFY_IN', exchangeSegment: 'NSE_EQ', isin: 'INE009A01021', dhanSecurityId: '1594' };
const bodies = {
  quote: { companyId: 'EQ_INFY_IN', securityId: 'ISIN:INE009A01021:EQ', exchangeSegment: 'NSE_EQ' },
  historical: { companyId: 'EQ_INFY_IN', exchangeSegment: 'NSE_EQ', isin: 'INE009A01021', interval: '1D', fromDate: '2024-05-29', toDate: '2024-06-03' },
};
const vendorBodies = {
  quote: { NSE_EQ: [1594] },
  historical: { securityId: '1594', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', expiryCode: 0, fromDate: '2024-05-29', toDate: '2024-06-04' },
};
const hash = (v) => createHash('sha256').update(v).digest('hex');
const parse = (v) => { try { return JSON.parse(v); } catch { return null; } };
const eq = (a, b) => {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => eq(v, b[i]));
  const ak = Object.keys(a).sort(), bk = Object.keys(b).sort();
  return eq(ak, bk) && ak.every((k) => eq(a[k], b[k]));
};
const writeNew = (p, data) => writeFileSync(p, data, { flag: 'wx' });
const asJson = (v) => JSON.stringify(v, null, 2) + '\n';
function request(port, path, token, body, actionId) {
  return new Promise((done) => {
    const h = { Authorization: `Bearer ${token}` };
    if (body !== null) Object.assign(h, { 'Content-Type': 'application/json', 'X-IIPS-Trace-Version': '1', 'X-IIPS-Action-Id': actionId });
    let req;
    try {
      req = http.request({ hostname: '127.0.0.1', port, path, method: body === null ? 'GET' : 'POST', headers: h, timeout: 60000 }, (res) => {
        const chunks = []; let n = 0;
        res.on('data', (b) => { n += b.length; if (n > 20 * 1024 * 1024) req.destroy(); else chunks.push(b); });
        res.on('end', () => done({ status: res.statusCode, contentType: res.headers['content-type'] ?? null, bytes: Buffer.concat(chunks), error: null }));
        res.on('error', () => done({ status: res.statusCode, contentType: null, bytes: null, error: 'RESPONSE_READ_FAILURE' }));
      });
      req.on('timeout', () => req.destroy());
      req.on('error', () => done({ status: null, contentType: null, bytes: null, error: 'TRANSPORT_FAILURE_OR_TIMEOUT' }));
      req.end(body === null ? undefined : body);
    } catch { done({ status: null, contentType: null, bytes: null, error: 'LOCAL_REQUEST_FAILURE' }); }
  });
}
// These are read-only cache projections, not evidence that the daemon loaded particular
// policy bytes or that the exchange was open. Never retain arbitrary response fields.
const freshnessPath = '/v1/freshness?' + new URLSearchParams({ domain: 'D01_QUOTES', companyId: bodies.quote.companyId, exchangeSegment: bodies.quote.exchangeSegment, securityId: bodies.quote.securityId });
const freshnessFields = ['domain', 'cacheState', 'asOf', 'receivedAt', 'evaluatedAt', 'observationEvaluatedAt', 'timestampEvidence', 'thresholdSeconds', 'ageSeconds', 'verdict', 'suppressExecution', 'eligibleForUse', 'calendarMode', 'calendarAssessment', 'calendarIssue', 'calendarVersion', 'sessionState', 'ageBasis', 'basis', 'quotePolicyMode', 'policyContractVersion', 'policyAssessment', 'policyIssue', 'policyVersion'];
async function freshnessSnapshot(port, token) {
  const res = await request(port, freshnessPath, token, null);
  if (res.status !== 200 || !res.bytes || res.bytes.includes(Buffer.from(token))) return { status: 'UNAVAILABLE', httpStatus: res.status, error: res.error ?? 'RESPONSE_NOT_RETAINED' };
  const doc = parse(res.bytes.toString('utf8'));
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || doc.domain !== 'D01_QUOTES') return { status: 'UNAVAILABLE', httpStatus: res.status, error: 'INVALID_FRESHNESS_RESPONSE' };
  const fields = {};
  for (const k of freshnessFields) {
    const value = doc[k];
    if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.length <= 256 && !value.includes(token))) fields[k] = value;
  }
  return { status: 'REPORTED_UNVERIFIED', httpStatus: res.status, fields };
}
function captureFiles(dir) { return readdirSync(dir).filter((x) => /^raw-exchange-.*\.json$/.test(x)).sort(); }
function outsideWindow(c, start, end) {
  const sent = Date.parse(c.sentAtUtc), captured = Date.parse(c.capturedAtUtc);
  return !Number.isFinite(sent) || !Number.isFinite(captured) || sent < start - 5000 || sent > end + 5000 || captured < start - 5000 || captured > end + 5000 || captured < sent;
}
function safeCapture(dir, file, mode, actionId, token) {
  const bytes = readFileSync(join(dir, file));
  if (token && bytes.includes(Buffer.from(token))) throw new Error('Capture contains transport token; preserve securely, do not distribute');
  const doc = parse(bytes.toString('utf8'));
  const errors = [];
  const expectedPath = mode === 'quote' ? '/marketfeed/quote' : '/charts/historical';
  let url; try { url = new URL(doc?.request?.url); } catch { /* invalid */ }
  if (doc?.recordId !== 'DHAN-HTTP-RAW-EXCHANGE' || doc?.request?.method !== 'POST' || doc?.request?.pathSuffix !== expectedPath || url?.origin !== 'https://api.dhan.co' || url?.pathname !== '/v2' + expectedPath || url.search || url.hash) errors.push('VENDOR_ROUTE_MISMATCH');
  if (!eq(parse(doc?.request?.body), vendorBodies[mode])) errors.push('VENDOR_BODY_MISMATCH');
  if (mode === 'historical' && doc?.correlationId !== actionId) errors.push('ACTION_ID_MISMATCH');
  if (mode === 'quote' && !String(doc?.correlationId ?? '').startsWith('local-')) errors.push('QUOTE_CAPTURE_ID_UNEXPECTED');
  const rq = doc?.request;
  if (!Number.isInteger(doc?.exchangeSequence) || doc.exchangeSequence < 1 || !Number.isFinite(Date.parse(rq?.sentAtUtc)) || !Number.isFinite(Date.parse(doc?.capturedAtUtc))) errors.push('CAPTURE_SEQUENCE_OR_TIMESTAMP_INVALID');
  if (typeof rq?.body !== 'string' || hash(rq.body) !== rq.bodySha256 || Buffer.byteLength(rq.body) !== rq.bodyBytes) errors.push('REQUEST_TEXT_HASH_MISMATCH');
  if (!Array.isArray(rq?.redactedHeaderNames) || !['access-token', 'client-id'].every((n) => rq.redactedHeaderNames.map((x) => String(x).toLowerCase()).includes(n))) errors.push('CREDENTIAL_REDACTION_MISSING');
  for (const h of rq?.headers ?? []) if (['access-token', 'client-id'].includes(String(h.name).toLowerCase()) && h.value !== '[REDACTED]') errors.push('CREDENTIAL_HEADER_NOT_REDACTED');
  if (doc?.response && (typeof doc.response.bodyText !== 'string' || hash(doc.response.bodyText) !== doc.response.bodySha256 || Buffer.byteLength(doc.response.bodyText) !== doc.response.bodyBytes)) errors.push('RESPONSE_TEXT_HASH_MISMATCH');
  if (!doc?.response && doc?.outcome !== 'TRANSPORT_FAILURE') errors.push('MISSING_RESPONSE');
  return { file, fileSha256: hash(bytes), correlationId: doc?.correlationId ?? null, sequence: doc?.exchangeSequence ?? null, sentAtUtc: rq?.sentAtUtc ?? null, capturedAtUtc: doc?.capturedAtUtc ?? null, outcome: doc?.outcome ?? null, status: doc?.response?.httpStatus ?? null, requestBodySha256: rq?.bodySha256 ?? null, responseBodySha256: doc?.response?.bodySha256 ?? null, errors };
}
function assess(mode, local, captures, delta) {
  const errors = [];
  if (local.status !== 200 || local.body?.ok !== true) errors.push('LOCAL_RESPONSE_NOT_SUCCESS');
  if (local.responseRetained !== true) errors.push('LOCAL_RESPONSE_NOT_RETAINED');
  if (!Number.isInteger(delta) || delta < 1 || delta > 2 || delta !== captures.length) errors.push('VENDOR_COUNTER_CAPTURE_COUNT_MISMATCH');
  if (captures.some((c) => c.errors.length)) errors.push('CAPTURE_VERIFICATION_FAILED');
  if (new Set(captures.map((c) => c.sequence)).size !== captures.length) errors.push('DUPLICATE_CAPTURE_SEQUENCE');
  if (captures.length > 0 && captures.at(-1).status !== 200) errors.push('FINAL_VENDOR_RESPONSE_NOT_200');
  if (captures.length === 2 && ![401, 403].includes(captures[0].status)) errors.push('SECOND_ATTEMPT_NOT_ACCOUNTED_AS_D2_AUTH_RETRY');
  if (captures.length === 2 && captures[0].sequence >= captures[1].sequence) errors.push('CAPTURE_SEQUENCE_INVALID');
  if (mode === 'historical' && (!Array.isArray(local.body?.result?.candles) || !local.body.result.candles.length || local.body.result.provenance?.servedFromCache !== false)) errors.push('HISTORICAL_EMPTY_OR_CACHE_OR_UNVERIFIED');
  return { status: errors.length ? 'INCONCLUSIVE' : 'CAPTURED_REQUIRES_OFFLINE_REVIEW', errors };
}
async function run(mode, pkg, port) {
  let builderFileSha256 = null;
  if (mode === 'historical') {
    const root = fileURLToPath(new URL('../../../../', import.meta.url));
    const builderPath = join(root, 'dist', 'src', 'providers', 'dhan', 'dhan_historical_dto.js');
    if (!existsSync(builderPath)) throw new Error('Build the historical request builder before execution');
    const builder = await import(pathToFileURL(builderPath).href);
    const built = parse(builder.buildDhanHistoricalRequestBody({ dhanSecurityId: '1594', exchangeSegment: 'NSE_EQ', interval: '1D', fromDate: '2024-05-29', toDate: '2024-06-03' }));
    if (!eq(built, vendorBodies.historical)) throw new Error('Compiled request builder does not match frozen May request');
    builderFileSha256 = hash(readFileSync(builderPath)); // local build only, not proof of running daemon identity
  }
  const token = process.env.IIPS_MARKET_DATA_TRANSPORT_TOKEN;
  const dir = process.env.IIPS_DHAN_HTTP_CAPTURE_PATH;
  if (!token?.trim() || !dir || !existsSync(dir) || !statSync(dir).isDirectory()) throw new Error('Local token or existing capture directory missing');
  const captureDir = resolve(dir);
  const diagnostics = await request(port, '/v1/diagnostics', token, null);
  const d = parse(diagnostics.bytes?.toString('utf8'));
  const before = d?.requestCounters?.vendorRequestsTotal;
  if (diagnostics.status !== 200 || d?.vendorEgressMode !== 'IPD_SERVER_HTTPS' || !Number.isInteger(before)) throw new Error('Local diagnostics/egress/counter not ready; no observation sent');
  if (existsSync(pkg)) throw new Error('Package already exists; never reuse or delete an attempted package');
  mkdirSync(pkg); // atomic fresh package reservation; parent must exist
  const actionId = randomUUID();
  const daemonBody = JSON.stringify(bodies[mode]);
  let repositoryHead = null;
  try { repositoryHead = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* record unknown */ }
  const freshnessBefore = mode === 'quote' ? await freshnessSnapshot(port, token) : null;
  const beforeFiles = new Set(captureFiles(captureDir));
  const startedAtUtc = new Date().toISOString();
  writeNew(join(pkg, 'LIVE_REQUEST_ATTEMPTED.txt'), `mode=${mode}\nactionId=${actionId}\nstartedAtUtc=${startedAtUtc}\nD2Budget=up to 2 vendor attempts (initial plus one 401/403 re-read)\n`);
  const res = await request(port, mode === 'quote' ? '/v1/quotes' : '/v1/historical', token, daemonBody, actionId);
  const endedAtUtc = new Date().toISOString();
  let retained = false;
  if (res.bytes && !res.bytes.includes(Buffer.from(token))) { writeNew(join(pkg, 'daemon-response.bin'), res.bytes); retained = true; }
  const afterRes = await request(port, '/v1/diagnostics', token, null);
  const after = parse(afterRes.bytes?.toString('utf8'))?.requestCounters?.vendorRequestsTotal;
  const delta = afterRes.status === 200 && Number.isInteger(after) ? after - before : null;
  const freshnessAfter = mode === 'quote' ? await freshnessSnapshot(port, token) : null;
  const newFiles = captureFiles(captureDir).filter((f) => !beforeFiles.has(f));
  let captures = []; let captureError = null;
  try { captures = newFiles.map((f) => safeCapture(captureDir, f, mode, actionId, token)).sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)); }
  catch { captureError = 'CAPTURE_READ_OR_SECRET_CHECK_FAILED'; }
  const bodyText = retained ? res.bytes.toString('utf8') : null;
  const parsed = parse(bodyText);
  const verdict = assess(mode, { status: res.status, body: parsed, responseRetained: retained }, captures, delta);
  if (Date.parse(endedAtUtc) < Date.parse(startedAtUtc) || captures.some((c) => outsideWindow(c, Date.parse(startedAtUtc), Date.parse(endedAtUtc)))) {
    verdict.errors.push('CAPTURE_OUTSIDE_OBSERVATION_TIME_WINDOW'); verdict.status = 'INCONCLUSIVE';
  }
  if (captureError) { verdict.errors.push(captureError); verdict.status = 'INCONCLUSIVE'; }
  const durationMs = Math.max(0, Date.parse(endedAtUtc) - Date.parse(startedAtUtc));
  const report = {
    schemaVersion: 1, recordId: mode === 'historical' ? 'DHAN-W17-E4-OBSERVATION' : 'DHAN-W17-INFY-QUOTE-OBSERVATION', observationId: `W17-${mode}-${actionId}`, correlationId: actionId, generatedAtUtc: endedAtUtc, repositoryHead, vendorStatus: HEAD,
    invocation: { route: `POST /v1/${mode === 'quote' ? 'quotes' : 'historical'}`, daemonBaseUrl: `http://127.0.0.1:${port}`, interval: mode === 'historical' ? '1D' : null, requestsIssued: 1, retried: false, note: 'One local POST. D-2 may make one additional vendor attempt after 401/403; budget and evidence below.' },
    localBuilder: mode === 'historical' ? { sha256: builderFileSha256, limitation: 'LOCAL_COMPILED_ARTIFACT_NOT_PROCESS_BOUND_IDENTITY' } : null,
    request: { identity, daemonBoundBody: daemonBody, daemonBoundBodySha256: hash(daemonBody), ...(mode === 'historical' ? { callerFromDate: '2024-05-29', callerToDate: '2024-06-03', vendorExclusiveToDate: '2024-06-04' } : {}) },
    response: { httpStatus: res.status, contentType: res.contentType, durationMs, receivedAtUtc: endedAtUtc, bodyRepresentation: 'DAEMON_RESPONSE_BYTES_IN_SEPARATE_FILE', bodyBytes: retained ? res.bytes.length : null, bodySha256: retained ? hash(res.bytes) : null, body: parsed, error: res.error },
    outcome: { classification: verdict.status === 'CAPTURED_REQUIRES_OFFLINE_REVIEW' ? (mode === 'quote' ? 'PROVISIONAL_CAPTURE_REQUIRES_REVIEW' : 'SUCCESS') : 'EXECUTION_FAILED', ok: verdict.status === 'CAPTURED_REQUIRES_OFFLINE_REVIEW', errors: verdict.errors },
    captureAttribution: mode === 'historical' ? 'ACTION_ID_JOIN' : 'NEW_FILES_ROUTE_BODY_COUNTER_AND_TIME_ONLY_NOT_ACTION_ID_JOIN; REQUIRES_EXCLUSIVE_DAEMON_AND_INDEPENDENT_REVIEW',
    rawVendorCapture: { available: captures.length > 0, captureRoot: captureDir, correlationId: mode === 'historical' ? actionId : null, exchangeCount: captures.length, exchanges: captures },
    vendorAttemptBudget: { maximum: 2, policy: 'D2_W05_ONE_401_OR_403_REREAD', before, after: Number.isInteger(after) ? after : null, observedDelta: delta, operatorAutomaticRetry: false },
    freshnessSnapshots: mode === 'quote' ? { before: freshnessBefore, after: freshnessAfter, limitation: 'READ_ONLY_CACHE_PROJECTIONS_NOT_PROCESS_IDENTITY_OR_PROOF_OF_POLICY_BYTES_SESSION_OR_REQUEST_ATTRIBUTION' } : null,
    calendarAttribution: { status: 'PENDING' }, qualification: HEAD,
  };
  writeNew(join(pkg, 'observation.json'), asJson(report));
  console.log(`Package: ${pkg}\nAction ID: ${actionId}\nResult: ${verdict.status}\nVendor counter delta: ${delta}\nNo automatic operator retry. Qualification: ${HEAD}`);
  return verdict.status === 'CAPTURED_REQUIRES_OFFLINE_REVIEW' ? 0 : 4;
}
function verify(pkg) {
  const report = JSON.parse(readFileSync(join(pkg, 'observation.json'), 'utf8'));
  const mode = report.recordId === 'DHAN-W17-E4-OBSERVATION' ? 'historical' : report.recordId === 'DHAN-W17-INFY-QUOTE-OBSERVATION' ? 'quote' : null;
  if (!mode) throw new Error('Unknown observation record');
  const bytes = readFileSync(join(pkg, 'daemon-response.bin'));
  const captures = report.rawVendorCapture.exchanges.map((c) => {
    if (!/^raw-exchange-[^/\\]+\.json$/.test(c.file)) throw new Error('Invalid capture filename');
    const current = safeCapture(report.rawVendorCapture.captureRoot, c.file, mode, report.correlationId);
    if (current.fileSha256 !== c.fileSha256) current.errors.push('CAPTURE_FILE_HASH_CHANGED');
    return current;
  }).sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
  const issues = assess(mode, { status: report.response.httpStatus, body: parse(bytes.toString('utf8')), responseRetained: true }, captures, report.vendorAttemptBudget.observedDelta);
  if (hash(bytes) !== report.response.bodySha256 || bytes.length !== report.response.bodyBytes || !eq(parse(bytes.toString('utf8')), report.response.body) || !eq(parse(report.request.daemonBoundBody), bodies[mode]) || hash(report.request.daemonBoundBody) !== report.request.daemonBoundBodySha256) issues.errors.push('OBSERVATION_RESPONSE_OR_REQUEST_MISMATCH');
  const marker = readFileSync(join(pkg, 'LIVE_REQUEST_ATTEMPTED.txt'), 'utf8');
  if (!marker.includes(`actionId=${report.correlationId}\n`) || !marker.includes(`mode=${mode}\n`) || report.vendorAttemptBudget.after - report.vendorAttemptBudget.before !== report.vendorAttemptBudget.observedDelta) issues.errors.push('MARKER_OR_COUNTER_MISMATCH');
  const start = Date.parse(marker.match(/startedAtUtc=([^\n]+)/)?.[1]); const end = Date.parse(report.generatedAtUtc);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || captures.some((c) => outsideWindow(c, start, end))) issues.errors.push('CAPTURE_OUTSIDE_OBSERVATION_TIME_WINDOW');
  // Preserve execution-time failures (e.g. a capture that could not be read); a later
  // verifier must never silently turn an inconclusive attempt into a pass.
  if (report.outcome?.ok !== true || !Array.isArray(report.outcome?.errors) || report.outcome.errors.length !== 0) issues.errors.push('EXECUTION_RECORDED_AS_INCONCLUSIVE');
  if (issues.errors.length) { console.error('INCONCLUSIVE:', issues.errors.join(', ')); return 4; }
  console.log(`PASS: local response bytes and ${captures.length} capture(s) rehashed. ${report.captureAttribution}. NOT qualification.`);
  return 0;
}
async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--verify' && args.length === 2) return verify(resolve(args[1]));
  if (args.length !== 4 || args[0] !== '--execute' || !['quote', 'historical'].includes(args[1]) || args[2] !== '--package') throw new Error('Usage: --execute quote|historical --package <fresh-directory> OR --verify <package>');
  const port = Number(process.env.IIPS_MARKET_DATA_DAEMON_PORT ?? 8791);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid daemon port');
  return run(args[1], resolve(args[3]), port);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then((code) => { process.exitCode = code; }).catch((e) => { console.error(`STOP: ${e.message}`); process.exitCode = 2; });
export { assess, safeCapture, bodies, vendorBodies };
