#!/usr/bin/env node
/**
 * Owner-local W-28 saved-identity check against the running local IPD daemon.
 *
 * Reads one saved capture and companion summary locally, checks their integrity,
 * then asks the local identity-only endpoint about each active complete identity.
 * It does not read the historical manifest, make a new capture, request a quote,
 * contact a vendor, write evidence files, or emit holding identifiers or paths.
 * It receives its private paths and local transport credential as base64-encoded
 * JSON through stdin, never as command-line arguments. It prints aggregate counts
 * only; these can still be private and should be reviewed before sharing.
 *
 * This is a local runtime P04 + P7 identity qualification check for a SAVED
 * capture, not a whole-registry fingerprint, provider-ID equivalence check,
 * current-portfolio check, quote qualification, or capture-origin authentication.
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const EXACT_SCHEMA = 'iips.w11-dep1.owner-bound-portfolio-capture.exact/v1';
const SUMMARY_SCHEMA = 'iips.w11-dep1.owner-bound-portfolio-capture.summary/v1';
const OPS = ['portfolio.list', 'portfolio.get', 'portfolio.revisions', 'portfolio.get'];
const REASONS = new Set([
  'MISSING_ISIN', 'INVALID_ISIN_SYNTAX', 'MISSING_P04_CORRESPONDENCE',
  'INACTIVE_OR_MISSING_LISTING', 'MISSING_SERIES_EVIDENCE', 'MISSING_P7_MAPPING',
  'AMBIGUOUS_PROVIDER_MAPPING', 'CONFLICTING_ISIN', 'CONFLICTING_SERIES',
  'EXCHANGE_MISMATCH', 'STALE_SOURCE_EVIDENCE',
]);

function obj(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_INPUT');
  return value;
}
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}
function sameMultiset(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const left = a.map(canonical).sort(); const right = b.map(canonical).sort();
  return left.every((item, index) => item === right[index]);
}

/** Validates the saved input and returns only private in-memory request tuples. */
export function inspectCapture(bytes, summaryBytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > 16 * 1024 * 1024 ||
      !Buffer.isBuffer(summaryBytes) || summaryBytes.length < 1 || summaryBytes.length > 1024 * 1024) throw new Error('INVALID_INPUT');
  const capture = obj(JSON.parse(bytes.toString('utf8')));
  const summary = obj(JSON.parse(summaryBytes.toString('utf8')));
  const exact = obj(summary.exactCapture); const summaryPortfolio = obj(summary.portfolio);
  const summaryConsistency = obj(summary.consistency); const captureConsistency = obj(capture.consistency);
  const captureObservation = obj(capture.consumerObservation); const summaryObservation = obj(summary.consumerObservation);
  const selection = obj(capture.selection); const mirror = obj(capture.irrMirror);
  const first = obj(mirror.firstView); const second = obj(mirror.secondView); const history = obj(mirror.matchingRevisionEntry);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const holdings = first.holdings;
  const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?Z$/;
  const started = captureObservation.firstReadStartedAtUtc;
  const completed = captureObservation.finalReadCompletedAtUtc;
  if (typeof started !== 'string' || !utc.test(started) || !Number.isFinite(Date.parse(started)) ||
      typeof completed !== 'string' || !utc.test(completed) || !Number.isFinite(Date.parse(completed)) ||
      Date.parse(completed) < Date.parse(started)) throw new Error('INVALID_INPUT');
  if (capture.schema !== EXACT_SCHEMA || summary.schema !== SUMMARY_SCHEMA ||
      capture.outcome !== 'CONSISTENT_CAPTURE' || summary.outcome !== 'CONSISTENT_CAPTURE' ||
      typeof capture.captureId !== 'string' || !capture.captureId || capture.captureId !== summary.captureId ||
      exact.written !== true || exact.bytes !== bytes.length || exact.sha256 !== digest ||
      captureConsistency.consistent !== true || summaryConsistency.consistent !== true ||
      typeof selection.portfolioId !== 'string' || !selection.portfolioId.trim() ||
      first.portfolioId !== selection.portfolioId || second.portfolioId !== selection.portfolioId ||
      !Number.isSafeInteger(first.revision) || first.revision < 0 || second.revision !== first.revision ||
      summaryPortfolio.revision !== first.revision || history.revision !== first.revision ||
      typeof first.provenanceDigest !== 'string' || !first.provenanceDigest ||
      first.provenanceDigest !== second.provenanceDigest || history.provenanceDigest !== first.provenanceDigest ||
      !Array.isArray(holdings) || holdings.length > 1000 || !sameMultiset(holdings, second.holdings) ||
      first.totalHoldingsCount !== holdings.length || second.totalHoldingsCount !== holdings.length ||
      summaryPortfolio.holdingsArrayLength !== holdings.length || summaryPortfolio.holdingsCountReported !== holdings.length ||
      history.holdingsCount !== holdings.length ||
      captureObservation.firstReadStartedAtUtc !== summaryObservation.firstReadStartedAtUtc ||
      captureObservation.finalReadCompletedAtUtc !== summaryObservation.finalReadCompletedAtUtc ||
      !Array.isArray(capture.reads) || capture.reads.length !== OPS.length ||
      capture.reads.some((value, index) => {
        const read = obj(value);
        return read.sequence !== index + 1 || read.operation !== OPS[index] ||
          read.responseProtocolVersion !== 1 || read.wireResult == null;
      })) throw new Error('INVALID_INPUT');

  const rows = []; let inactive = 0;
  for (const value of holdings) {
    const holding = obj(value);
    if (holding.active === false) { inactive++; continue; }
    if (holding.active !== true) throw new Error('INVALID_INPUT');
    const id = holding.securityIdentity;
    const hasId = id !== null && typeof id === 'object' && !Array.isArray(id);
    const securityId = hasId && typeof id.securityId === 'string' ? id.securityId.trim() : '';
    const match = /^ISIN:([A-Z0-9]{12}):([A-Z0-9]+)$/.exec(securityId);
    const topIsinConsistent = !Object.prototype.hasOwnProperty.call(holding, 'isin') ||
      (typeof holding.isin === 'string' && holding.isin.trim() === id?.isin);
    if (holding.identityStatus !== 'RESOLVED' || holding.resolutionDisposition !== 'CANONICAL_P04' ||
        typeof holding.companyId !== 'string' || !holding.companyId.trim() || holding.companyId.trim().length > 100 ||
        (holding.exchange !== 'NSE' && holding.exchange !== 'BSE') || !hasId || !match ||
        id.isin !== match[1] || id.series !== match[2] || id.isinAuthority !== 'NON_AUTHORITATIVE' ||
        !topIsinConsistent || securityId.length > 100) {
      rows.push(null);
      continue;
    }
    rows.push({ companyId: holding.companyId.trim(), exchange: holding.exchange, securityId });
  }
  return { revision: first.revision, total: holdings.length, inactive, rows };
}

/** Local-only transport. The port override is for isolated synthetic tests; CLI uses 8791. */
export function createLoopbackResolver(token, port = 8791) {
  if (typeof token !== 'string' || !/^[\x21-\x7e]+$/.test(token) || token.length > 4096 ||
      !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('INVALID_LOCAL_ACCESS');
  const agent = new http.Agent({ keepAlive: false, proxyEnv: {} });
  return (tuple) => new Promise((resolvePromise, reject) => {
    const body = JSON.stringify(tuple);
    const request = http.request({
      hostname: '127.0.0.1', family: 4, port, path: '/v1/identity/resolve', method: 'POST', agent,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, (response) => {
      if (response.statusCode !== 200) { response.resume(); reject(new Error('LOCAL_READ_FAILED')); return; }
      const chunks = []; let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > 65536) { request.destroy(new Error('LOCAL_READ_FAILED')); return; }
        chunks.push(chunk);
      });
      response.on('error', () => reject(new Error('LOCAL_READ_FAILED')));
      response.on('end', () => {
        try { resolvePromise(obj(JSON.parse(Buffer.concat(chunks).toString('utf8')))); }
        catch { reject(new Error('LOCAL_READ_FAILED')); }
      });
    });
    request.setTimeout(10000, () => request.destroy(new Error('LOCAL_READ_FAILED')));
    request.on('error', () => reject(new Error('LOCAL_READ_FAILED')));
    request.end(body);
  });
}

/** Aggregates only; unexpected/transport failures abort rather than fabricate results. */
export async function checkIdentities(capture, resolver) {
  const report = {
    classification: 'OWNER_LOCAL_AGGREGATES_REVIEW_BEFORE_SHARING',
    comparison: 'SAVED_CAPTURE_VS_LOCAL_IDENTITY_API',
    captureOriginAuthenticated: false, currentPortfolioEstablished: false,
    entireRuntimeRegistryEquivalent: false, providerMappingIdCompared: false,
    vendorRequestsMadeByThisTool: 0, revision: capture.revision, totalHoldings: capture.total,
    inactiveHoldings: capture.inactive, activeHoldings: capture.rows.length,
    incompleteSavedIdentities: 0, localRequests: 0, qualified: 0, unresolved: 0, ambiguous: 0,
    reasonCounts: {},
  };
  for (const row of capture.rows) {
    if (row === null) { report.incompleteSavedIdentities++; continue; }
    const result = obj(await resolver(row));
    report.localRequests++;
    if (result.status === 'QUALIFIED') {
      const identity = obj(result.securityIdentity);
      if (typeof result.companyId !== 'string' || result.companyId.trim().toUpperCase() !== row.companyId.toUpperCase() ||
          result.exchange !== row.exchange || identity.securityId !== row.securityId ||
          identity.isinAuthority !== 'NON_AUTHORITATIVE') throw new Error('LOCAL_READ_FAILED');
      report.qualified++;
    } else if (result.status === 'UNRESOLVED' || result.status === 'AMBIGUOUS') {
      if (result.status === 'UNRESOLVED') report.unresolved++; else report.ambiguous++;
      const reason = typeof result.reason === 'string' && REASONS.has(result.reason) ? result.reason : 'OTHER';
      report.reasonCounts[reason] = (report.reasonCounts[reason] ?? 0) + 1;
    } else throw new Error('LOCAL_READ_FAILED');
  }
  return report;
}

function readBounded(path, max) {
  if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('INVALID_INPUT');
  const stat = statSync(path);
  if (!stat.isFile() || stat.size < 1 || stat.size > max) throw new Error('INVALID_INPUT');
  const bytes = readFileSync(path);
  if (bytes.length < 1 || bytes.length > max) throw new Error('INVALID_INPUT');
  return bytes;
}

async function cli() {
  // Do not enable environment proxying or preloaded code for a credential-bearing local request.
  if (process.env.NODE_OPTIONS || process.env.NODE_USE_ENV_PROXY) throw new Error('INVALID_ENVIRONMENT');
  let input = '';
  for await (const part of process.stdin) {
    input += part;
    if (input.length > 32768) throw new Error('INVALID_INPUT');
  }
  const decoded = Buffer.from(input.trim(), 'base64').toString('utf8');
  const options = obj(JSON.parse(decoded));
  if (Object.keys(options).sort().join(',') !== 'capturePath,summaryPath,transportToken') throw new Error('INVALID_INPUT');
  const capture = inspectCapture(readBounded(options.capturePath, 16 * 1024 * 1024), readBounded(options.summaryPath, 1024 * 1024));
  const report = await checkIdentities(capture, createLoopbackResolver(options.transportToken));
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  cli().catch(() => {
    console.error('W-28 LOCAL CHECK STOPPED: input, local service or response could not be verified. No result was produced.');
    process.exitCode = 1;
  });
}
