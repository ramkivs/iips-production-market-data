#!/usr/bin/env node
/** W-17 R2-V short candidate: one loopback read at most. Never contacts vendor directly.
 * Default is read-only; explicit execute + scope gate required. No automatic retry or qualification.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PATHS, TRANSPORT_TOKEN_ENV, assertNoSecretMaterial, correlateRawExchanges,
  importFromPath, readGitHead, readJson, readRawExchanges, sha256, verifyRawExchangeDigests, writeArtifact } from '../w17-common.mjs';
// Do not import w17-r1-capture.mjs here: that module parses process.argv at import
// time, and its R1-specific parser rejects this tool's execution switches.
function loopbackOptions({ token, correlationId, signal }) {
  return { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
    Accept: 'application/json', 'X-IIPS-Trace-Version': '1', 'X-IIPS-Action-Id': correlationId,
    Connection: 'close' }, body: JSON.stringify(BODY), redirect: 'error', signal };
}
function loopbackFailure(error) {
  const allowed = new Set(['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'ABORT_ERR',
    'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']);
  for (const code of [error?.code, error?.cause?.code]) if (typeof code === 'string' && allowed.has(code)) return code;
  if (error?.name === 'TimeoutError') return 'TIMEOUT';
  if (error?.name === 'AbortError') return 'ABORTED';
  return 'UNKNOWN';
}
function capturedVendorRequest(doc) {
  try {
    const req = doc.request, url = new URL(req.url), body = JSON.parse(req.body);
    return req.method === 'POST' && req.pathSuffix === '/charts/historical' && url.origin === 'https://api.dhan.co' &&
      url.pathname === '/v2/charts/historical' && !url.search && !url.hash && body && typeof body === 'object' && !Array.isArray(body) &&
      JSON.stringify(Object.keys(body).sort()) === JSON.stringify(Object.keys(VENDOR_BODY).sort()) &&
      Object.entries(VENDOR_BODY).every(([key, val]) => body[key] === val);
  } catch { return false; }
}

export const CANDIDATE_SHA = 'c2122f9cb403f95bf677b14cfa67476a91ee2f326045a0ed811712724e3be466';
export const TARGET = Object.freeze({ companyId: 'EQ_THYROCARE_IN', exchangeSegment: 'NSE_EQ',
  isin: 'INE594H01019', dhanSecurityId: '17032' });
export const BODY = Object.freeze({ companyId: TARGET.companyId, exchangeSegment: TARGET.exchangeSegment,
  isin: TARGET.isin, interval: '1D', fromDate: '2025-11-27', toDate: '2025-12-01', forceRefresh: true });
export const VENDOR_BODY = Object.freeze({ securityId: '17032', exchangeSegment: 'NSE_EQ',
  instrument: 'EQUITY', expiryCode: 0, fromDate: '2025-11-27', toDate: '2025-12-02' });
const sourceDir = resolve(PATHS.packageDir, 'nse-evidence-2026-12-07/thyrocare-short-window');
const fixedSessions = ['2025-11-27', '2025-11-28', '2025-12-01'];
const fixedZipHashes = [
  '50cbae105af994e5e386bc0fe2f2b7e49a49edfe0cca582818fea37076923015',
  '08a8a50ed9e38ae1ef10c4f6512f05a7127c71b3c22f5215302b8bc80b53e32d',
  'da33465392856db9ceb4bc64f58212e19c4c2b6cc26118f3511676dae008b79f',
];

/** Fail closed on candidate or governed on-disk identity mismatch. No network/secret read. */
export function verifyLocalInputs() {
  const candidateBytes = readFileSync(join(sourceDir, 'candidate.json'));
  if (sha256(candidateBytes) !== CANDIDATE_SHA) throw new Error('candidate hash mismatch');
  const candidate = JSON.parse(candidateBytes.toString('utf8'));
  for (const [key, val] of Object.entries(TARGET)) if (candidate.target?.[key] !== val) throw new Error('candidate identity mismatch');
  if (candidate.status !== 'PRE_REQUEST_NOT_EXECUTED' || candidate.target.interval !== '1D' ||
      candidate.target.callerFromDate !== BODY.fromDate || candidate.target.callerToDate !== BODY.toDate ||
      candidate.target.vendorExclusiveToDate !== VENDOR_BODY.toDate ||
      JSON.stringify(candidate.target.expectedSessions) !== JSON.stringify(fixedSessions)) throw new Error('candidate scope mismatch');
  const rows = candidate.exchangeSource?.rows;
  if (!Array.isArray(rows) || rows.length !== 3) throw new Error('candidate source rows missing');
  for (let i = 0; i < 3; i++) {
    const filename = `BhavCopy_NSE_CM_0_0_0_${fixedSessions[i].replaceAll('-', '')}_F_0000.csv.zip`;
    if (rows[i].date !== fixedSessions[i] || rows[i].zip !== filename || rows[i].zipSha256 !== fixedZipHashes[i] ||
        sha256(readFileSync(join(sourceDir, filename))) !== fixedZipHashes[i]) throw new Error('candidate ZIP hash mismatch');
  }
  for (const binding of Object.values(candidate.bindings ?? {})) {
    if (!binding || typeof binding.path !== 'string' || !/^[a-zA-Z0-9._/-]+$/.test(binding.path) ||
        binding.path.split('/').includes('..') || sha256(readFileSync(resolve(PATHS.repoRoot, binding.path))) !== binding.sha256) {
      throw new Error('candidate dependency hash mismatch');
    }
  }
  const target = readJson(PATHS.targetIdentity)?.targets?.THYROCARE;
  for (const [key, val] of Object.entries(TARGET)) if (target?.[key] !== val) throw new Error('governed target mismatch');
  const p7 = readJson(PATHS.p7Manifest);
  const records = p7.records.filter((r) => r.companyId === TARGET.companyId && r.isin === TARGET.isin && r.mapping?.exchangeSegment === TARGET.exchangeSegment);
  if (records.length !== 1 || records[0].dhanSecurityId !== TARGET.dhanSecurityId || records[0].disposition !== 'QUALIFIED' ||
      records[0].mapping?.dhanSecurityId !== TARGET.dhanSecurityId || records[0].series !== 'EQ') throw new Error('P7 target mapping missing or ambiguous');
  return { candidateSha256: CANDIDATE_SHA, p7ManifestSha256: sha256(readFileSync(PATHS.p7Manifest)),
    targetIdentitySha256: sha256(readFileSync(PATHS.targetIdentity)), zipSha256: fixedZipHashes,
    note: 'Disk artifacts only; not proof of daemon-loaded code, mapping, calendar or capture configuration.' };
}

/** Reject unredacted known sensitive headers; do not echo their contents. */
export function redactedHeaders(doc) {
  const headers = doc?.request?.headers;
  if (!Array.isArray(headers) || !Array.isArray(doc.request?.redactedHeaderNames) || headers.some((h) => !h || typeof h.name !== 'string')) return false;
  const secretNames = new Set(['access-token', 'client-id', 'authorization', 'cookie', 'set-cookie', 'x-api-key']);
  if (headers.some((h) => secretNames.has(h.name.toLowerCase()) && h.value !== '[REDACTED]')) return false;
  return ['access-token', 'client-id'].every((name) => {
    const matches = headers.filter((h) => h.name.toLowerCase() === name);
    return matches.length === 1 && matches[0].value === '[REDACTED]' && doc.request?.redactedHeaderNames?.includes(name);
  });
}

/** Check the exact vendor request, raw body lengths/hashes and explicit header redaction. */
export function inspectRawChain(entries, correlationId) {
  const errors = [];
  const sorted = [...entries].sort((a, b) => (a.doc?.exchangeSequence ?? -1) - (b.doc?.exchangeSequence ?? -1));
  if (sorted.length < 1 || sorted.length > 2) errors.push('expected one exchange or one bounded auth retry');
  const sequences = new Set();
  for (const item of sorted) {
    const d = item.doc;
    const check = verifyRawExchangeDigests(item);
    if (item.parseError || !d || d.recordId !== 'DHAN-HTTP-RAW-EXCHANGE' || d.correlationId !== correlationId ||
        !Number.isSafeInteger(d.exchangeSequence) || d.exchangeSequence < 1 || sequences.has(d.exchangeSequence)) errors.push('invalid or duplicate capture identity');
    sequences.add(d?.exchangeSequence);
    if (!capturedVendorRequest(d)) errors.push('vendor request mismatch');
    if (!check.requestBodyMatches || !check.responseBodyMatches || typeof d?.request?.body !== 'string' || typeof d?.response?.bodyText !== 'string' ||
        d.request.bodyBytes !== Buffer.byteLength(d.request.body) || d.response.bodyBytes !== Buffer.byteLength(d.response.bodyText)) errors.push('raw body hash or length mismatch');
    if (!redactedHeaders(d)) errors.push('credential headers not explicitly redacted');
    if (d?.outcome !== 'RESPONSE_RECEIVED' || !Number.isInteger(d?.response?.httpStatus)) errors.push('raw response absent');
  }
  if (sorted.length === 2 && ![401, 403].includes(sorted[0]?.doc?.response?.httpStatus)) errors.push('extra capture is not a bounded auth retry');
  if (sorted.at(-1)?.doc?.response?.httpStatus !== 200 || sorted.at(-1)?.doc?.response?.parseableJson !== true) errors.push('final vendor response not HTTP 200 JSON');
  return { ok: errors.length === 0, errors, entries: sorted };
}

/** Compare every raw vendor OHLCV/timestamp to its normalized candle, no basis claim. */
export function verifyRawProjection(raw, result) {
  try {
    const dto = JSON.parse(raw.response.bodyText), candles = result.candles;
    if (!Array.isArray(candles) || candles.length !== 3 || result.returnedCandleCount !== 3) return false;
    if (!['open', 'high', 'low', 'close', 'volume', 'timestamp'].every((k) => Array.isArray(dto[k]) && dto[k].length === candles.length)) return false;
    return candles.every((c, i) => c?.companyId === TARGET.companyId && c.interval === '1d' &&
      ['open', 'high', 'low', 'close', 'volume'].every((k) =>
        typeof dto[k][i] === 'number' && Number.isFinite(dto[k][i]) && c[k] === dto[k][i]) &&
      Number.isFinite(dto.timestamp[i]) && Number.isInteger(dto.timestamp[i]) &&
      (i === 0 || dto.timestamp[i] > dto.timestamp[i - 1]) &&
      new Date(dto.timestamp[i] * 1000).toISOString() === c.candleStart &&
      new Date(dto.timestamp[i] * 1000 + 330 * 60000).toISOString().slice(0, 10) === fixedSessions[i]);
  } catch { return false; }
}

/** Dependency-injected exactly-once transport, permitting synthetic tests without sockets. */
export async function readOnce({ send, token, port, correlationId }) {
  const startedAtUtc = new Date().toISOString();
  let status = null, contentType = null, headersReceivedAtUtc = null;
  try {
    const response = await send(`http://127.0.0.1:${port}/v1/historical`, loopbackOptions({ token, correlationId,
      signal: AbortSignal.timeout(90000) }));
    status = response.status;
    headersReceivedAtUtc = new Date().toISOString();
    contentType = response.headers.get('content-type');
    const responseText = await response.text();
    let body = null;
    try { body = JSON.parse(responseText); } catch { /* preserve text, mark unparseable */ }
    return { startedAtUtc, headersReceivedAtUtc, receivedAtUtc: new Date().toISOString(), status,
      contentType, responseText, body, transportError: null };
  } catch (error) {
    return { startedAtUtc, headersReceivedAtUtc, receivedAtUtc: null, status, contentType, responseText: '', body: null,
      transportError: loopbackFailure(error) };
  }
}

function parseArgs(argv) {
  const result = { execute: false, authorize: false, port: 8791, output: null, capture: null };
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!['--execute', '--authorize-short-window', '--capture-dir', '--out', '--daemon-port'].includes(a) || seen.has(a)) throw new Error('invalid or repeated argument');
    seen.add(a);
    if (a === '--execute') result.execute = true;
    else if (a === '--authorize-short-window') result.authorize = true;
    else {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error('missing argument value');
      if (a === '--capture-dir') result.capture = value;
      if (a === '--out') result.output = value;
      if (a === '--daemon-port') result.port = Number(value);
    }
  }
  if (!Number.isInteger(result.port) || result.port < 1 || result.port > 65535) throw new Error('invalid port');
  return result;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const local = verifyLocalInputs();
  if (!args.execute) {
    if (args.authorize) throw new Error('authorization switch without execute');
    console.log('READ-ONLY PREFLIGHT: fixed THYROCARE / NSE_EQ / 2025-11-27..2025-12-01; no credential read, request or artifact.');
    console.log('Candidate, source hashes, and local P7 identity checked; daemon/capture readiness not established.');
    return;
  }
  if (!args.authorize || !args.capture || !args.output) throw new Error('execute requires the scope switch, explicit capture directory and new output directory');
  const captureRoot = resolve(args.capture), output = resolve(args.output);
  if (!existsSync(captureRoot) || !statSync(captureRoot).isDirectory() || existsSync(output) ||
      !existsSync(dirname(output)) || !statSync(dirname(output)).isDirectory()) throw new Error('capture or output path is not ready');
  // Resolve existing parents to catch case and symlink/junction aliases on Windows.
  const captureReal = realpathSync(captureRoot);
  const outputReal = join(realpathSync(dirname(output)), basename(output));
  const normalizeCase = (value) => process.platform === 'win32' ? value.toLowerCase() : value;
  const rel = relative(normalizeCase(captureReal), normalizeCase(outputReal));
  if (rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))) {
    throw new Error('output cannot be inside raw capture directory');
  }
  const token = process.env[TRANSPORT_TOKEN_ENV];
  if (typeof token !== 'string' || !token.trim() || token.length < 8) throw new Error('existing loopback credential unavailable');
  const validator = await importFromPath(resolve(PATHS.packageDir, 'scripts/w17-validate.mjs'));
  const { buildDhanHistoricalRequestBody } = await importFromPath(PATHS.historicalDto);
  if (typeof validator.validateObservation !== 'function' || typeof validator.contentDigestForTest !== 'function' || typeof buildDhanHistoricalRequestBody !== 'function') throw new Error('required offline modules unavailable');
  const built = buildDhanHistoricalRequestBody({ dhanSecurityId: '17032', exchangeSegment: 'NSE_EQ', interval: '1D', fromDate: BODY.fromDate, toDate: BODY.toDate });
  if (!capturedVendorRequest({ request: { method: 'POST', url: 'https://api.dhan.co/v2/charts/historical', pathSuffix: '/charts/historical', body: built } })) throw new Error('local request-builder mismatch');
  const summary = await performCapture({ captureRoot, output, port: args.port, token, local, validator, send: fetch });
  console.log(`Short-window capture ${summary.outcome}; preserve the entire package. No qualification decision.`);
  process.exitCode = summary.outcome === 'CAPTURE_EVIDENCE_RETAINED' ? 0 : 2;
}

/** Shared production orchestration; tests inject a synthetic transport, never a socket. */
export async function performCapture({ captureRoot, output, port, token, local, validator, send }) {
  // New directory and marker are created before transport. A failed/interrupted run
  // leaves evidence and never reuses its path; the marker is not proof of receipt.
  mkdirSync(output);
  const correlationId = randomUUID();
  const marker = { recordId: 'W17-R2V-SHORT-ATTEMPT', correlationId, createdAtUtc: new Date().toISOString(),
    localRequestMayBeAttempted: true, request: BODY, evidence: local, vendorQualification: 'NOT_VENDOR_QUALIFIED' };
  const markerText = `${JSON.stringify(marker, null, 2)}\n`;
  assertNoSecretMaterial(markerText, { label: 'attempt marker' });
  writeFileSync(join(output, 'ATTEMPT.json'), markerText, { encoding: 'utf8', flag: 'wx' });
  const read = await readOnce({ send, token, port, correlationId });
  let entries = [], rawReadFailed = false;
  try { entries = correlateRawExchanges(readRawExchanges(captureRoot), correlationId); }
  catch { rawReadFailed = true; }
  const chain = inspectRawChain(entries, correlationId);
  let copied = 0, copyFailed = false;
  const rawCopies = [];
  for (const entry of chain.entries) {
    // Never reproduce a capture containing unredacted credential headers, or a token.
    try {
      if (!redactedHeaders(entry.doc) || typeof entry.text !== 'string') throw new Error('capture is not safe to copy');
      const copyName = `raw-exchange-${copied + 1}.json`;
      const written = writeArtifact(join(output, copyName), entry.text, { label: 'raw vendor exchange' });
      rawCopies.push({ sourceFile: entry.file, sourceFileSha256: entry.sha256, copyFile: copyName, copySha256: written.sha256 });
      copied++;
    } catch { copyFailed = true; }
  }
  const result = read.body?.ok === true ? read.body.result : null;
  const last = chain.entries.at(-1)?.doc;
  let independentDigest = null;
  try { if (Array.isArray(result?.candles)) independentDigest = validator.contentDigestForTest(result.candles); }
  catch { /* Malformed candles are retained and classified inconclusive. */ }
  const response = { httpStatus: read.status, contentType: read.contentType, durationMs: null,
    headersReceivedAtUtc: read.headersReceivedAtUtc, receivedAtUtc: read.receivedAtUtc,
    body: read.body, bodyText: read.responseText, bodyBytes: Buffer.byteLength(read.responseText),
    bodySha256: read.responseText ? sha256(read.responseText) : null };
  const observation = { schemaVersion: 1, recordId: 'DHAN-W17-E4-OBSERVATION', observationId: `W17-R2V-SHORT-${correlationId}`,
    correlationId, generatedAtUtc: read.receivedAtUtc ?? read.startedAtUtc, repositoryHead: readGitHead(), vendorStatus: 'NOT_VENDOR_QUALIFIED',
    invocation: { route: 'POST /v1/historical', daemonBaseUrl: `http://127.0.0.1:${port}`, interval: '1D', authorizationFlag: '--execute --authorize-short-window', requestsIssued: 1, retried: false },
    request: { identity: TARGET, daemonBoundBody: JSON.stringify(BODY), daemonBoundBodySha256: sha256(JSON.stringify(BODY)),
      callerFromDate: BODY.fromDate, callerToDate: BODY.toDate, vendorExclusiveToDate: VENDOR_BODY.toDate },
    response, outcome: { classification: read.body?.ok === true ? 'SUCCESS' : 'EXECUTION_FAILED', ok: read.body?.ok === true,
      failureCode: null, failureMessage: read.transportError ? 'local loopback fetch failed' : null, loopbackFailureCode: read.transportError, vendorHttpStatus: last?.response?.httpStatus ?? null },
    rawVendorCapture: { available: chain.ok && !rawReadFailed && !copyFailed && copied === entries.length, captureRoot: output, correlationId, exchangeCount: entries.length,
      sourceCaptureRoot: captureRoot, copyFailed, rawReadFailed, note: 'All matched original files remain in the daemon capture directory.' },
    calendarAttribution: { status: 'PENDING', note: 'Offline validator uses a disk calendar, not daemon-loaded calendar proof.' } };
  const obsPath = join(output, 'observation.json');
  writeArtifact(obsPath, observation, { label: 'short-window observation' });
  let validation = null;
  try {
    validation = validator.validateObservation(obsPath, { rawCaptureDir: output });
    validation.revalidationProvenance = { tool: 'w17-validate.mjs', mode: 'OFFLINE_VALIDATION', vendorRequestIssued: false,
      observationPath: obsPath, observationSha256: sha256(readFileSync(obsPath)), rawCaptureDir: output, correlationId };
    writeArtifact(join(output, 'validation.json'), validation, { label: 'short-window validation' });
  } catch { validation = null; /* Preserve prior artifacts; validation was not safely persisted. */ }
  const scope = result?.provenance?.observationScope;
  const scopeOk = scope?.companyId === TARGET.companyId && scope?.exchangeSegment === TARGET.exchangeSegment && scope?.isin === TARGET.isin && scope?.interval === '1d';
  const digestOk = !!independentDigest && independentDigest === result?.provenance?.revision?.contentDigest;
  const rawProjectionOk = !!last && verifyRawProjection(last, result);
  const captureOk = read.status === 200 && read.body?.ok === true && !read.transportError && chain.ok && !rawReadFailed && !copyFailed && copied === entries.length &&
    result?.correlationId === correlationId && result?.provenance?.servedFromCache === false &&
    typeof result?.provenance?.retrievalTimestamp === 'string' && Number.isFinite(Date.parse(result.provenance.retrievalTimestamp)) &&
    scopeOk && digestOk && rawProjectionOk && validation?.recordId === 'DHAN-W17-E4-VALIDATION' &&
    validation?.observationId === observation.observationId && validation?.correlationId === correlationId &&
    validation?.overallStatus === 'PASS' && validation?.summary?.fail === 0 && validation?.summary?.blocked === 0;
  const summary = { recordId: 'W17-R2V-SHORT-CAPTURE', correlationId, outcome: captureOk ? 'CAPTURE_EVIDENCE_RETAINED' : 'INCONCLUSIVE',
    vendorQualification: 'NOT_VENDOR_QUALIFIED', r2v: 'OPEN', r2i: 'OPEN',
    rawChain: { ok: chain.ok && !rawReadFailed, errors: chain.errors, count: entries.length, copied, copyFailed, rawReadFailed, files: rawCopies }, scopeOk, digestOk, independentDigest,
    rawProjectionOk, offlineValidationStatus: validation?.overallStatus ?? 'UNAVAILABLE',
    localRequestAttempts: 1, scriptRetries: 0, upstreamRetryNote: 'Daemon may issue a bounded 401/403 retry; matching exchanges are retained individually.',
    limitations: 'No vendor adjustment basis, complete applicable action history, source provenance, loaded daemon code/calendar or qualification established.' };
  writeArtifact(join(output, 'capture-summary.json'), summary, { label: 'capture summary' });
  return summary;
}

const direct = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (direct) main().catch(() => { console.error('Short-window capture stopped; preserve any partial evidence and investigate before retrying.'); process.exitCode = 2; });
