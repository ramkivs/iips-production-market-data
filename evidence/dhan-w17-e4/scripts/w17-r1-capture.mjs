#!/usr/bin/env node
/**
 * W-17 R1 paired-capture preparation. Explicit --execute is required, but this
 * published daemon currently has no process-bound build identity, so the script
 * records the blocker and stops BEFORE vendor egress. It never contacts Dhan itself.
 */
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync, mkdirSync, readdirSync, readFileSync,
} from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HTTP_CAPTURE_ENV, PATHS, TRANSPORT_TOKEN_ENV, assertNoSecretMaterial, correlateRawExchanges,
  importFromPath, readJson, readRawExchanges, sha256, verifyRawExchangeDigests, writeArtifact,
} from './w17-common.mjs';

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((x) => x.startsWith('--')).map((x) => x.slice(2)));
const values = new Map();
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const key = argv[i].slice(2);
  if (['execute'].includes(key)) continue;
  if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`missing value for --${key}`);
  if (values.has(key)) throw new Error(`duplicate --${key}`);
  values.set(key, argv[++i]);
}
const get = (k) => values.get(k);
const fail = (m) => { throw new Error(m); };
const isoDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

function validWindow(from, to) {
  if (!isoDate(from) || !isoDate(to)) return false;
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 + 1;
  return Number.isInteger(days) && days >= 1 && days <= 5;
}

function enumerateInclusiveDates(from, to) {
  if (!validWindow(from, to)) return [];
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); t <= end; t += 86400000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** Diff all candle fields, including every field on inserted/deleted candles. */
export function pairwiseDiff(a, b) {
  const key = (c) => JSON.stringify([c.candleStart ?? '', c.interval ?? '']);
  const leftRows = Array.isArray(a) ? a : [];
  const rightRows = Array.isArray(b) ? b : [];
  const validRows = (rows) => rows.every((c) => c && typeof c === 'object' && typeof c.candleStart === 'string' && c.candleStart && typeof c.interval === 'string' && c.interval);
  if (!validRows(leftRows) || !validRows(rightRows)) return [{ candle: '(invalid candle key)', kind: 'INVALID_DUPLICATE', fields: {} }];
  // The production adapter rejects duplicate/out-of-order canonical candles. Still fail
  // closed here rather than allowing Map overwrite to hide a duplicate in a bad envelope.
  if (new Set(leftRows.map(key)).size !== leftRows.length || new Set(rightRows.map(key)).size !== rightRows.length) {
    return [{ candle: '(duplicate candle key)', kind: 'INVALID_DUPLICATE', fields: {} }];
  }
  const left = new Map(leftRows.map((c) => [key(c), c]));
  const right = new Map(rightRows.map((c) => [key(c), c]));
  const out = [];
  for (const candle of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    const before = left.get(candle), after = right.get(candle);
    const fields = {};
    for (const field of [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].sort()) {
      const oldValue = before?.[field] ?? null;
      const newValue = after?.[field] ?? null;
      if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) fields[field] = { before: oldValue, after: newValue };
    }
    if (Object.keys(fields).length) out.push({ candle, kind: before ? (after ? 'CHANGED' : 'REMOVED') : 'ADDED', fields });
  }
  return out;
}


/** Assert the exact captured Dhan historical request: method, endpoint and full body. */
export function verifyCapturedVendorRequest(doc, { expectedPath, expectedBody }) {
  const errors = [];
  if (doc?.request?.method !== 'POST') errors.push('raw request method is not POST');
  let url;
  try { url = new URL(doc?.request?.url); } catch { errors.push('raw request URL is missing or invalid'); }
  const expectedPathSuffix = typeof expectedPath === 'string' ? expectedPath.replace(/^\/v\d+(?=\/)/, '') : null;
  if (!expectedPathSuffix || doc?.request?.pathSuffix !== expectedPathSuffix || url?.origin !== 'https://api.dhan.co' || url?.pathname !== expectedPath || url?.search || url?.hash) {
    errors.push(`raw request is not the exact ${expectedPath} endpoint (pathSuffix ${expectedPathSuffix ?? '(invalid)'})`);
  }
  let body;
  try { body = JSON.parse(doc?.request?.body ?? ''); } catch { errors.push('raw request body is missing or invalid JSON'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) errors.push('raw request body must be an object');
  else {
    const expectedKeys = Object.keys(expectedBody).sort();
    const actualKeys = Object.keys(body).sort();
    if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) errors.push('raw request body has missing or unexpected fields');
    for (const key of expectedKeys) {
      if (body[key] !== expectedBody[key]) errors.push(`raw request field mismatch: ${key}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

const REQUIRED_VALIDATION_CHECKS = [
  'VL-OUT-01', 'VL-OUT-02', 'VL-OUT-03', 'VL-WIRE-01', 'VL-WIRE-02', 'VL-WIRE-03', 'VL-WIRE-04',
  'VL-STR-00', 'VL-STR-02', 'VL-STR-03', 'VL-STR-04', 'VL-STR-05', 'VL-STR-06', 'VL-STR-07',
  'VL-STR-01', 'VL-RAW-01', 'VL-RAW-02', 'VL-CAL-01', 'VL-CAL-03',
];

/** Require the existing validator's full per-observation result and calendar attribution. */
export function verifyOfflineValidation(observation, validation, expected) {
  const errors = [];
  if (validation?.schemaVersion !== 1 || validation?.recordId !== 'DHAN-W17-E4-VALIDATION') errors.push('validation record schema/recordId mismatch');
  if (validation?.observationId !== observation?.observationId || validation?.correlationId !== observation?.correlationId) errors.push('validation does not identify this exact observation/correlation');
  if (typeof validation?.observationPath !== 'string' || resolve(validation.observationPath) !== resolve(expected.observationPath)) errors.push('validation observation path mismatch');
  if (validation?.interval !== '1D') errors.push('validation interval is not 1D');
  if (validation?.overallStatus !== 'PASS' || validation?.semanticStatus !== 'PASS' || validation?.consistentWithClassification !== true) errors.push('offline validation overall/semantic result is not PASS');
  if (validation?.wireValidation?.verdict !== 'PASS' || validation?.wireValidation?.fail !== 0 || validation?.wireValidation?.blocked !== 0) errors.push('offline wire validation has failure or blocked checks');
  if (validation?.summary?.verdict !== 'PASS' || validation?.summary?.fail !== 0 || validation?.summary?.blocked !== 0) errors.push('validation summary is not a complete PASS');
  const checkRows = Array.isArray(validation?.checks) ? validation.checks : [];
  const checks = new Map(checkRows.map((item) => [item.id, item]));
  for (const id of REQUIRED_VALIDATION_CHECKS) {
    const matching = checkRows.filter((item) => item?.id === id);
    if (matching.length !== 1 || matching[0]?.status !== 'PASS') errors.push(`required offline check must appear exactly once and PASS: ${id}`);
  }
  const attribution = validation?.calendarAttribution;
  const dates = enumerateInclusiveDates(expected.fromDate, expected.toDate);
  const attributionRows = Array.isArray(attribution?.dates) ? attribution.dates : [];
  const attributedDates = attributionRows.map((item) => item.date);
  if (attribution?.status !== 'ATTRIBUTED') errors.push('calendar attribution is not complete ATTRIBUTED');
  if (!attribution?.calendarVersion || !attribution?.calendarPath) errors.push('calendar version/path is missing');
  if (JSON.stringify(attributedDates) !== JSON.stringify(dates)) errors.push('calendar attribution dates do not exactly cover the requested inclusive window');
  if (attributionRows.some((item) => !String(item.attribution ?? '').startsWith('ATTRIBUTED_'))) errors.push('calendar attribution includes an unattributed or invalid date');
  const revalidation = validation?.revalidationProvenance;
  if (revalidation?.mode !== 'OFFLINE_VALIDATION' || revalidation?.vendorRequestIssued !== false || revalidation?.observationPath !== expected.observationPath || revalidation?.observationSha256 !== expected.observationSha256) errors.push('offline validation provenance does not bind to the exact persisted observation and attest zero vendor requests');
  const sent = (() => { try { return JSON.parse(observation?.request?.daemonBoundBody ?? ''); } catch { return null; } })();
  if (sent?.companyId !== expected.companyId || sent?.exchangeSegment !== expected.exchangeSegment || sent?.isin !== expected.isin || sent?.interval !== '1D' ||
      observation?.request?.callerFromDate !== expected.fromDate || observation?.request?.callerToDate !== expected.toDate) errors.push('observation identity/window does not match pair scope');
  const result = observation?.response?.body?.result;
  if (observation?.response?.body?.ok !== true || result?.returnedCandleCount !== result?.candles?.length || !Array.isArray(result?.candles) || result.candles.length === 0) {
    errors.push('observation result is missing candles or returned count is inconsistent');
  }
  if (result?.correlationId !== observation?.correlationId) errors.push('normalized response correlation ID does not match the captured action ID');
  if (result?.provenance?.servedFromCache !== false || typeof result?.provenance?.retrievalTimestamp !== 'string' || !result.provenance.retrievalTimestamp) errors.push('observation lacks uncached retrieval provenance');
  if (observation?.response?.bodySha256 !== sha256(observation?.response?.bodyText ?? '') || observation?.response?.bodyBytes !== Buffer.byteLength(observation?.response?.bodyText ?? '')) errors.push('retained daemon response body digest/length does not match its bytes');
  if (observation?.correlationId !== observation?.rawVendorCapture?.correlationId || observation?.rawVendorCapture?.available !== true || observation?.rawVendorCapture?.exchangeCount !== 1) errors.push('observation raw-capture join is absent or not unique');
  return { ok: errors.length === 0, errors, calendarVersion: attribution?.calendarVersion ?? null, calendarPath: attribution?.calendarPath ?? null };
}

/** Existing build-identity model check. This validates the local artifact only. */
export function verifyBuildIdentityRecord(record, expected) {
  const errors = [];
  if (record?.schema !== 'iips.ipd.build-identity/v1') errors.push('build identity schema mismatch');
  if (record?.sourceCommit !== expected.head || record?.sourceDirty !== false || record?.gitAvailable !== true) errors.push('build identity is not for the clean current source commit');
  if (record?.digestScope !== 'dist/src/**/*.js' || record?.onWire !== false) errors.push('unexpected build identity contract');
  if (record?.emittedFilesDigest !== expected.emittedFilesDigest || record?.fileCount !== expected.fileCount) errors.push('emitted dist digest/count mismatch');
  return { ok: errors.length === 0, errors };
}

/** No capture may start unless the daemon itself reports an identity bound to its process. */
export function canBeginVendorCapture({ localBuildVerified, daemonBuildBound }) {
  return localBuildVerified === true && daemonBuildBound === true;
}

/** R1 result adjudicator; all independent validation/build gates are mandatory. */
export function classifyR1Pair({ reads, sameProcess, localBuildVerified, daemonBuildBound }) {
  const result = { outcome: 'INCONCLUSIVE', classification: 'INCONCLUSIVE', observedRevisionState: null, reasons: [] };
  if (!canBeginVendorCapture({ localBuildVerified, daemonBuildBound })) result.reasons.push('build identity is not bound to the running daemon process');
  if (!sameProcess) result.reasons.push('listener process identity did not remain constant');
  if (!Array.isArray(reads) || reads.length !== 2) result.reasons.push('exactly two complete reads are required');
  if (result.reasons.length) return result;
  const [a, b] = reads;
  const bodyOf = (read) => read.body ?? read.response?.body;
  result.observedRevisionState = b.provenance?.revision?.state ?? null;
  const allReadGates = reads.every((read) => read.request?.forceRefresh === true && read.request?.interval === '1D' &&
    read.response?.httpStatus === 200 && read.rawVendorHttpStatus === 200 && read.rawCaptureVerified &&
    read.vendorRequestVerified && read.contentDigestMatches && read.provenance?.servedFromCache === false &&
    read.offlineValidationVerified && read.resolvedScopeVerified &&
    Array.isArray(bodyOf(read)?.result?.candles) && bodyOf(read).result.candles.length > 0 &&
    typeof read.provenance?.retrievalTimestamp === 'string' && read.provenance.retrievalTimestamp.length > 0);
  const sameScope = JSON.stringify(a.provenance?.observationScope) === JSON.stringify(b.provenance?.observationScope);
  const sameRequest = JSON.stringify(a.request) === JSON.stringify(b.request);
  const chronology = Date.parse(b.startedAtUtc) > Date.parse(a.responseReceivedAtUtc);
  const distinct = typeof a.correlationId === 'string' && typeof b.correlationId === 'string' && a.correlationId !== b.correlationId;
  if (!allReadGates || !sameScope || !sameRequest || !chronology || !distinct) result.reasons.push('read-pair evidence is incomplete, mismatched, reused or not chronologically separate');
  const firstDigest = a.independentContentDigest, secondDigest = b.independentContentDigest;
  const revision = b.provenance?.revision ?? {};
  if (allReadGates && sameScope && sameRequest && chronology && distinct && revision.state === 'UNCHANGED' &&
      firstDigest === secondDigest && revision.contentDigest === secondDigest && revision.priorContentDigest === null) {
    result.classification = 'UNCHANGED';
    result.outcome = 'PASS';
    result.reasons = [];
    return result;
  }
  if (allReadGates && sameScope && sameRequest && chronology && distinct && revision.state === 'REVISED' &&
      firstDigest !== secondDigest && revision.contentDigest === secondDigest && revision.priorContentDigest === firstDigest) {
    result.reconciliation = { status: 'UNSUPPORTED', detail: 'No existing approved structured R1 reconciliation artifact contract was found. The computed field diff is retained, but REVISED cannot pass based on a newly invented format or free-text assertion.' };
    result.reasons.push(result.reconciliation.detail);
  } else if (revision.state !== 'UNCHANGED' && revision.state !== 'REVISED') {
    result.reasons.push(`second-read revision state ${revision.state ?? '(missing)'} is inconclusive`);
  } else {
    result.reasons.push('revision state and independent digest relationship do not satisfy governance');
  }
  return result;
}

function listenerIdentity(port) {
  if (process.platform !== 'win32') fail('process/listener identity proof requires Windows PowerShell and Get-NetTCPConnection');
  const ps = [
    "$ErrorActionPreference='Stop'",
    `$rows=@(Get-NetTCPConnection -State Listen -LocalPort ${port} | Select-Object -ExpandProperty OwningProcess -Unique)`,
    "if($rows.Count -ne 1){throw 'expected exactly one listener process'}",
    "$p=Get-Process -Id ([int]$rows[0])",
    "[pscustomobject]@{pid=[int]$p.Id;startedAtUtc=$p.StartTime.ToUniversalTime().ToString('o')} | ConvertTo-Json -Compress",
  ].join(';');
  const text = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true }).trim();
  const out = JSON.parse(text);
  if (!Number.isInteger(out.pid) || typeof out.startedAtUtc !== 'string') fail('could not independently establish daemon listener PID/start time');
  return out;
}

function collectDistSourceEntries(repoRoot) {
  const root = resolve(repoRoot, 'dist/src');
  const entries = [];
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.js')) entries.push({ path: relative(repoRoot, full).split(sep).join('/'), bytes: readFileSync(full) });
    }
  }
  if (existsSync(root)) walk(root);
  return entries;
}

async function verifyLocalBuild(repoRoot) {
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: repoRoot, encoding: 'utf8' }).trim();
    const identity = readJson(resolve(repoRoot, 'dist/build-identity.json'));
    const model = await importFromPath(resolve(repoRoot, 'dist/src/build/build_identity.js'));
    if (typeof model.computeEmittedFilesDigest !== 'function') return { ok: false, errors: ['compiled build identity helper export missing'] };
    const entries = collectDistSourceEntries(repoRoot);
    const digest = model.computeEmittedFilesDigest(entries);
    const check = verifyBuildIdentityRecord(identity, { head, ...digest });
    if (dirty) check.errors.push('working tree is not clean; build artifact source alignment cannot be established');
    return { ...check, record: identity, verification: { head, workingTreeClean: !dirty, fileCount: digest.fileCount, emittedFilesDigest: digest.emittedFilesDigest } };
  } catch (error) {
    return { ok: false, errors: [`local build identity could not be verified: ${error?.message ?? error}`] };
  }
}

function writePairAndStop(pair, outputDir, message) {
  pair.outcome = 'INCONCLUSIVE';
  pair.classification = 'INCONCLUSIVE';
  pair.reason = message;
  const pairPath = join(outputDir, 'r1-pair.json');
  writeArtifact(pairPath, pair, { label: 'R1 blocked paired evidence' });
  console.error(`[w17-r1-capture] INCONCLUSIVE before vendor egress: ${message}; report: ${pairPath}`);
  process.exitCode = 2;
}

async function main() {
  if (!flags.has('execute')) fail('dry-run only: add --execute for an operator-authorized attempt');
  const companyId = get('company-id'), exchangeSegment = get('exchange-segment'), isin = get('isin');
  const fromDate = get('from'), toDate = get('to');
  if (![companyId, exchangeSegment, isin].every((v) => typeof v === 'string' && v.trim() && v.length <= 100)) fail('supply non-empty --company-id, --exchange-segment, and --isin (each <=100 chars)');
  const identityManifest = readJson(PATHS.targetIdentity);
  const governedTarget = identityManifest.target;
  if (!governedTarget || companyId !== governedTarget.companyId || exchangeSegment !== governedTarget.exchangeSegment || isin !== governedTarget.isin) fail('operator identity does not exactly match the currently governed W-17 target in target-identity.json');
  if (typeof governedTarget.dhanSecurityId !== 'string' || !/^\d+$/.test(governedTarget.dhanSecurityId)) fail('governed target lacks a valid vendor security ID');
  if (!validWindow(fromDate, toDate)) fail('--from/--to must be inclusive ISO dates covering 1–5 calendar days');
  const port = Number(get('daemon-port') ?? '8791');
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('invalid --daemon-port');
  const baseBody = { companyId, exchangeSegment, isin, interval: '1D', fromDate, toDate };
  const runId = randomUUID();
  const outputDir = resolve(get('out') ?? join(PATHS.observationsDir, `r1-${runId}`));
  if (existsSync(outputDir)) fail(`output directory already exists; refusing overwrite: ${outputDir}`);
  const localBuild = await verifyLocalBuild(PATHS.repoRoot);
  mkdirSync(outputDir, { recursive: true });
  const pair = {
    schemaVersion: 1, recordId: 'DHAN-W17-E4-R1-PAIR', runId, generatedAtUtc: new Date().toISOString(),
    repositoryHead: null, outcome: 'INCONCLUSIVE', classification: 'INCONCLUSIVE', reason: null,
    daemon: { baseUrl: `http://127.0.0.1:${port}`, port, processBefore: null, processAfter: null, sameProcess: false },
    buildIdentity: { localArtifact: localBuild, daemonBinding: { status: 'UNAVAILABLE', detail: 'BuildIdentityRecord.onWire is false; ServiceHealth and other existing daemon routes expose no sourceCommit/emittedFilesDigest. PID/start-time evidence cannot bind loaded code to the local dist artifact.' } },
    governedIdentity: { target: governedTarget, resolutionBasis: identityManifest.resolutionBasis ?? null, targetIdentityRevision: identityManifest.revision ?? null },
    requestScope: { ...baseBody, callerWindowSemantics: 'INCLUSIVE' },
    reads: [], classificationEvidence: null, fieldDifferences: [],
  };
  try { pair.repositoryHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: PATHS.repoRoot, encoding: 'utf8' }).trim(); } catch { /* reported below */ }
  pair.buildIdentity.localArtifact = localBuild;
  const daemonBound = false; // No existing on-wire or process-bound build identity contract exists.
  let psIdentity = null;
  try { psIdentity = listenerIdentity(port); } catch (error) { pair.daemon.processIdentityError = String(error?.message ?? error); }
  pair.daemon.processBefore = psIdentity;
  if (!localBuild.ok) {
    writePairAndStop(pair, outputDir, `compiled production digest module/source identity is unverified: ${localBuild.errors.join('; ')}`);
    return;
  }
  if (!canBeginVendorCapture({ localBuildVerified: true, daemonBuildBound: daemonBound })) {
    writePairAndStop(pair, outputDir, pair.buildIdentity.daemonBinding.detail);
    return;
  }

  // The branch is intentionally unreachable with the published daemon build identity
  // contract. If a governed on-wire binding is added, this block must be reviewed before
  // enabling vendor egress; no undocumented response format is guessed here.
  const token = process.env[TRANSPORT_TOKEN_ENV];
  if (typeof token !== 'string' || !token.trim() || token.length < 8) fail(`${TRANSPORT_TOKEN_ENV} must be set and >=8 chars before local transport use`);
  const captureRoot = resolve(get('capture-dir') ?? PATHS.rawExchangeDir);
  if (!existsSync(captureRoot)) fail(`capture directory missing; daemon must be launched with ${HTTP_CAPTURE_ENV} set before capture`);
  const { dhanHistoricalContentDigest } = await importFromPath(PATHS.provenanceModule);
  const validator = await importFromPath(resolve(PATHS.packageDir, 'scripts/w17-validate.mjs'));
  const { buildDhanHistoricalRequestBody } = await importFromPath(resolve(PATHS.repoRoot, 'dist/src/providers/dhan/dhan_historical_dto.js'));
  if (typeof dhanHistoricalContentDigest !== 'function' || typeof validator.validateObservation !== 'function' || typeof buildDhanHistoricalRequestBody !== 'function') fail('required production digest/request-builder or offline validator export unavailable');
  const expectedPath = identityManifest.wireShape?.historicalPath;
  const vendorTo = new Date(Date.parse(`${toDate}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const requestBodyText = JSON.stringify({ ...baseBody, forceRefresh: true });
  const outputReads = [];
  for (let index = 1; index <= 2; index++) {
    if (index === 2) await new Promise((r) => setTimeout(r, 1000));
    const correlationId = randomUUID();
    const startedAtUtc = new Date().toISOString();
    let responseText = '', status = null, responseHeaders = {}, receivedAtUtc = null, transportError = null;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/v1/historical`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json', 'X-IIPS-Trace-Version': '1', 'X-IIPS-Action-Id': correlationId },
        body: requestBodyText, signal: AbortSignal.timeout(90000),
      });
      status = response.status; responseText = await response.text(); receivedAtUtc = new Date().toISOString();
      responseHeaders = { contentType: response.headers.get('content-type') };
    } catch (error) { transportError = String(error?.message ?? error); }
    let body = null;
    try { if (responseText) body = JSON.parse(responseText); } catch { body = { __nonJsonBody: responseText.slice(0, 4000) }; }
    const raw = correlateRawExchanges(readRawExchanges(captureRoot), correlationId);
    const rawChecks = raw.map((item) => ({ ...item, verification: verifyRawExchangeDigests(item) }));
    const expectedRequest = JSON.parse(buildDhanHistoricalRequestBody({ dhanSecurityId: governedTarget.dhanSecurityId, exchangeSegment, interval: '1D', fromDate, toDate }));
    const vendorRequestCheck = rawChecks.length === 1
      ? verifyCapturedVendorRequest(rawChecks[0].doc, { expectedPath, expectedBody: expectedRequest })
      : { ok: false, errors: ['exactly one correlation-matched raw exchange is required'] };
    const rawCaptureVerified = rawChecks.length === 1 && rawChecks[0].parseError === null &&
      rawChecks[0].verification.requestBodyMatches && rawChecks[0].verification.responseBodyMatches &&
      rawChecks[0].doc?.recordId === 'DHAN-HTTP-RAW-EXCHANGE' && rawChecks[0].doc?.outcome === 'RESPONSE_RECEIVED' &&
      rawChecks[0].doc?.response?.httpStatus === 200 && rawChecks[0].doc?.response?.parseableJson === true &&
      ['access-token', 'client-id'].every((name) => rawChecks[0].doc?.request?.redactedHeaderNames?.includes(name));
    const result = body?.ok === true ? body.result : null;
    const provenance = result?.provenance ?? null;
    const independentContentDigest = Array.isArray(result?.candles) ? dhanHistoricalContentDigest(result.candles) : null;
    const observationId = `W17-R1-${correlationId}`;
    const observation = {
      schemaVersion: 1, recordId: 'DHAN-W17-E4-OBSERVATION', observationId, correlationId,
      generatedAtUtc: receivedAtUtc ?? startedAtUtc, repositoryHead: pair.repositoryHead,
      vendorStatus: 'NOT_VENDOR_QUALIFIED',
      invocation: { route: 'POST /v1/historical', daemonBaseUrl: `http://127.0.0.1:${port}`, interval: '1D', authorizationFlag: '--execute', requestsIssued: 1, retried: false },
      request: { identity: { companyId, exchangeSegment, isin, dhanSecurityId: governedTarget.dhanSecurityId }, daemonBoundBody: requestBodyText, daemonBoundBodySha256: sha256(requestBodyText), callerFromDate: fromDate, callerToDate: toDate, vendorExclusiveToDate: vendorTo, boundaryNote: 'R1 forced-refresh service control; daemon applies daily exclusive vendor boundary.' },
      response: { httpStatus: status, contentType: responseHeaders.contentType ?? null, durationMs: null, receivedAtUtc, body, bodyBytes: Buffer.byteLength(responseText), bodySha256: responseText ? sha256(responseText) : null },
      outcome: { classification: body?.ok === true ? 'SUCCESS' : 'EXECUTION_FAILED', ok: body?.ok === true, failureCode: null, failureMessage: transportError, vendorHttpStatus: null },
      rawVendorCapture: { available: rawCaptureVerified, captureRoot, correlationId, exchangeCount: raw.length, exchanges: rawChecks.map((entry) => ({ file: entry.file, fileSha256: entry.sha256, exchangeSequence: entry.doc?.exchangeSequence ?? null, capturedAtUtc: entry.doc?.capturedAtUtc ?? null, outcome: entry.doc?.outcome ?? null, httpStatus: entry.doc?.response?.httpStatus ?? null, requestBody: entry.doc?.request?.body ?? null, requestBodySha256: entry.doc?.request?.bodySha256 ?? null, responseBodySha256: entry.doc?.response?.bodySha256 ?? null, responseBodyBytes: entry.doc?.response?.bodyBytes ?? null, parseableJson: entry.doc?.response?.parseableJson ?? null, redactedHeaderNames: entry.doc?.request?.redactedHeaderNames ?? [], digestVerification: entry.verification, parseError: entry.parseError })), reason: rawCaptureVerified ? null : 'missing or invalid raw vendor exchange' },
      calendarAttribution: { status: 'PENDING', note: 'Recomputed offline by w17-validate.mjs after the observation is written.' },
    };
    const read = {
      sequence: index, correlationId, request: { ...baseBody, forceRefresh: true }, startedAtUtc, responseReceivedAtUtc: receivedAtUtc,
      response: { httpStatus: status, body, bodyText: responseText, bodySha256: observation.response.bodySha256 },
      rawVendorHttpStatus: rawChecks[0]?.doc?.response?.httpStatus ?? null,
      transportError, provenance, independentContentDigest,
      contentDigestMatches: !!independentContentDigest && independentContentDigest === provenance?.revision?.contentDigest,
      rawCaptureVerified, rawDigestVerification: rawChecks.map((entry) => entry.verification),
      vendorRequestVerified: vendorRequestCheck.ok, vendorRequestErrors: vendorRequestCheck.errors,
      resolvedScopeVerified: provenance?.observationScope?.companyId === companyId && provenance?.observationScope?.exchangeSegment === exchangeSegment && provenance?.observationScope?.isin === isin && provenance?.observationScope?.interval === '1d',
      observation,
    };
    const obsPath = join(outputDir, `observation-${index}.json`);
    writeArtifact(obsPath, observation, { label: `R1 observation ${index}` });
    for (let n = 0; n < rawChecks.length; n++) writeArtifact(join(outputDir, `raw-exchange-read-${index}-${n + 1}.json`), rawChecks[n].doc, { label: 'R1 raw exchange' });
    const validation = validator.validateObservation(obsPath, { rawCaptureDir: captureRoot });
    const observationSha256 = sha256(readFileSync(obsPath, 'utf8'));
    validation.revalidationProvenance = { tool: 'w17-validate.mjs validateObservation()', mode: 'OFFLINE_VALIDATION', vendorRequestIssued: false, observationPath: obsPath, observationSha256, rawCaptureDir: captureRoot, correlationId };
    const expectedValidation = { observationPath: obsPath, observationSha256, companyId, exchangeSegment, isin, fromDate, toDate };
    const validationPath = join(outputDir, `validation-${index}.json`);
    writeArtifact(validationPath, validation, { label: `R1 offline validation ${index}` });
    const persistedValidation = readJson(validationPath);
    const validationCheck = verifyOfflineValidation(observation, persistedValidation, expectedValidation);
    read.offlineValidationVerified = validationCheck.ok;
    read.offlineValidationPath = validationPath;
    read.offlineValidation = validationCheck;
    read.rawCapturePath = join(outputDir, `raw-exchange-read-${index}-1.json`);
    writeArtifact(join(outputDir, `read-${index}.json`), read, { label: `R1 read ${index}` });
    outputReads.push(read);
    if (transportError || status !== 200 || body?.ok !== true || !rawCaptureVerified || !vendorRequestCheck.ok || !read.contentDigestMatches || !read.resolvedScopeVerified || !validationCheck.ok || provenance?.servedFromCache !== false) break;
  }
  pair.reads = outputReads;
  pair.daemon.processAfter = listenerIdentity(port);
  pair.daemon.sameProcess = pair.daemon.processBefore.pid === pair.daemon.processAfter.pid && pair.daemon.processBefore.startedAtUtc === pair.daemon.processAfter.startedAtUtc;
  if (outputReads.length === 2) pair.fieldDifferences = pairwiseDiff(outputReads[0].response.body.result?.candles, outputReads[1].response.body.result?.candles);
  const adjudication = classifyR1Pair({ reads: outputReads, sameProcess: pair.daemon.sameProcess, localBuildVerified: localBuild.ok, daemonBuildBound: false });
  pair.classificationEvidence = adjudication;
  pair.classification = adjudication.classification;
  pair.outcome = adjudication.outcome;
  pair.reason = adjudication.reasons.join('; ') || 'accepted R1 pair conditions verified';
  writeArtifact(join(outputDir, 'r1-pair.json'), pair, { label: 'R1 paired evidence' });
  console.error(`[w17-r1-capture] ${pair.outcome}: ${pair.reason}; no R1 pass is available while daemon build identity remains unbound.`);
  process.exitCode = pair.outcome === 'PASS' ? 0 : 2;
}

const direct = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (direct) main().catch((error) => { console.error(`[w17-r1-capture] ${error?.message ?? error}`); process.exitCode = 2; });
