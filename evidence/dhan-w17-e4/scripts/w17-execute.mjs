#!/usr/bin/env node
/**
 * DHAN W-17 / E4 — EXECUTION. Issues exactly ONE governed historical request.
 *
 * DEFAULT MODE IS DRY-RUN. Nothing is sent and no `-AuthorizeLiveRequest` equivalent
 * has been given unless `--execute` is passed. A dry run prints the exact request
 * that *would* be sent and exits 0 with `executed: false`.
 *
 * WHY THE DAEMON
 *   The composed IPD daemon owns credential resolution, the D-2 session budget, the
 *   auth latch, W-24 trace recording and the W-19 observation cache. Calling the
 *   vendor directly would duplicate that governance and create a second egress path,
 *   which is explicitly out of bounds. So this leg speaks ONLY to
 *   POST http://<host>:<port>/v1/historical and treats the daemon's answer as THE
 *   observation.
 *
 * WHY argv IS ECHOED EVEN THOUGH THE RESPONSE FAILS
 *   Node's http server exposes no hook to echo a request body it did not consume.
 *   When the daemon rejects a historical request it is usually a contract or
 *   credential verdict, and the operator is entitled to see exactly what was put on
 *   the wire *to the daemon*. The argv echo below is that record. It is labelled
 *   clearly as the daemon-bound payload and is never represented as the vendor body.
 *
 * BUDGET
 *   One invocation = at most ONE historical request. There is no retry loop and no
 *   interval sweep. Retries are the operator's explicit next invocation, so every
 *   request leaves its own artifact.
 *
 * USAGE
 *   node .../w17-execute.mjs                      # dry run, prints the request
 *   node .../w17-execute.mjs --execute            # AUTHORIZED: sends one request
 *   node .../w17-execute.mjs --execute --interval 5m
 *   node .../w17-execute.mjs --execute --force    # replace an existing artifact for this stamp
 */

import { join } from 'node:path';

import {
  DEFAULT_DAEMON_HOST,
  DEFAULT_DAEMON_PORT,
  PATHS,
  STATUS,
  TRANSPORT_TOKEN_ENV,
  ensureDir,
  makeCheck,
  parseArgs,
  printChecks,
  readGitHead,
  readJson,
  sha256,
  summariseChecks,
  transportTokenPresent,
  writeArtifact,
} from './w17-common.mjs';

const args = parseArgs();
const EXECUTE = args.has('execute');
const FORCE = args.has('force');
const HOST = args.get('daemon-host', DEFAULT_DAEMON_HOST);
const PORT = Number(args.get('daemon-port', String(DEFAULT_DAEMON_PORT)));
const INTERVAL = args.get('interval', '1D');
const TIMEOUT_MS = Number(args.get('timeout-ms', '60000'));

const manifest = readJson(PATHS.requestManifest);
const targetIdentity = readJson(PATHS.targetIdentity);
const window = manifest.candidateWindow ?? {};
const target = targetIdentity.target ?? {};

const callerFrom = window.callerFromDate;
const callerTo = window.callerToDate;
const vendorExclusiveToDate = window.vendorExclusiveToDate;

// The daemon takes the CALLER-inclusive range. The daily exclusive conversion is the
// daemon's job (governed boundary code); this leg must not pre-convert, or the
// conversion would be applied twice.
const requestBody = {
  companyId: target.companyId,
  exchangeSegment: target.exchangeSegment,
  isin: target.isin,
  interval: INTERVAL,
  fromDate: callerFrom,
  toDate: callerTo,
};

const checks = [];

function preflightGates() {
  const token = transportTokenPresent();
  checks.push(
    makeCheck(
      'EX-GATE-01',
      'Authorization flag supplied',
      EXECUTE ? STATUS.PASS : STATUS.BLOCKED,
      EXECUTE ? '--execute given: this invocation may issue ONE historical request' : 'dry run: no request will be sent. Pass --execute to authorize one request.'
    )
  );
  checks.push(
    makeCheck(
      'EX-GATE-02',
      'Loopback transport bearer present',
      token ? STATUS.PASS : STATUS.BLOCKED,
      token ? `${TRANSPORT_TOKEN_ENV} set (value never read)` : `${TRANSPORT_TOKEN_ENV} unset — every route would return 401`
    )
  );
  checks.push(
    makeCheck(
      'EX-GATE-03',
      'Interval is in the governed vocabulary',
      manifest.intervals.some((i) => i.interval === INTERVAL) ? STATUS.PASS : STATUS.FAIL,
      `requested ${INTERVAL}; manifest plans ${manifest.intervals.map((i) => i.interval).join(', ')}`
    )
  );
  checks.push(
    makeCheck(
      'EX-GATE-04',
      'Requested window matches the merged candidate correction',
      callerFrom === '2026-12-02' && callerTo === '2026-12-04' && vendorExclusiveToDate === '2026-12-05'
        ? STATUS.PASS
        : STATUS.FAIL,
      `caller ${callerFrom}..${callerTo} → vendor-exclusive ${vendorExclusiveToDate} (from request-manifest.json)`
    )
  );
  checks.push(
    makeCheck(
      'EX-GATE-05',
      'Candidate dates outside calendar coverage are declared before sending',
      STATUS.INFO,
      'All three candidate dates are UNKNOWN in the published calendar; the observation will be recorded UNATTRIBUTED by design.'
    )
  );
}

/**
 * Performs the single POST and returns a complete, secret-free observation record.
 */
async function executeOnce() {
  const base = `http://${HOST}:${PORT}`;
  const url = `${base}/v1/historical`;
  const token = process.env[TRANSPORT_TOKEN_ENV] ?? '';
  const argvBody = JSON.stringify(requestBody);

  const stamp = new Date().toISOString();
  const record = {
    schemaVersion: 1,
    recordId: 'DHAN-W17-E4-OBSERVATION',
    observationId: `W17-${stamp.replace(/[:.]/g, '').replace('Z', 'Z')}`,
    generatedAtUtc: stamp,
    repositoryHead: readGitHead(),
    vendorStatus: 'NOT_VENDOR_QUALIFIED',
    invocation: {
      route: 'POST /v1/historical',
      daemonBaseUrl: base,
      interval: INTERVAL,
      authorizationFlag: EXECUTE ? '--execute' : '(none, dry run)',
      requestsIssued: EXECUTE ? 1 : 0,
      retried: false,
    },
    request: {
      // Exactly what this process put on the wire to the daemon.
      daemonBoundBody: argvBody,
      daemonBoundBodySha256: sha256(argvBody),
      callerFromDate: callerFrom,
      callerToDate: callerTo,
      vendorExclusiveToDate,
      boundaryNote:
        'The daemon applies the documented exclusive daily conversion. For interval 1D the vendor-bound toDate becomes ' +
        `${vendorExclusiveToDate}; for non-daily intervals the caller toDate ${callerTo} is passed through unchanged.`,
    },
    response: {
      httpStatus: null,
      contentType: null,
      durationMs: null,
      receivedAtUtc: null,
      body: null,
      bodyBytes: null,
      bodySha256: null,
    },
    outcome: {
      classification: 'NOT_EXECUTED',
      ok: false,
      failureCode: null,
      failureMessage: null,
      vendorHttpStatus: null,
    },
    rawVendorCapture: {
      available: false,
      reason:
        'The daemon returns canonical D02 results, not the vendor body. Raw /charts/historical capture requires a provider-code ' +
        'change that is out of scope for W-17 preparation.',
      substitute: 'Canonical candles plus provenance.revision.contentDigest are retained and are recomputable.',
    },
    calendarAttribution: {
      status: 'PENDING',
      note: 'Assigned by the validate leg; candidate dates are expected to be UNATTRIBUTED.',
    },
  };

  if (!EXECUTE) {
    checks.push(makeCheck('EX-RUN-01', 'Send the historical request', STATUS.BLOCKED, 'dry run: request not sent'));
    return record;
  }
  if (!transportTokenPresent()) {
    checks.push(makeCheck('EX-RUN-01', 'Send the historical request', STATUS.BLOCKED, 'not attempted: no transport bearer'));
    return record;
  }

  const startedMs = Date.now();
  let res;
  let text = '';
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: argvBody,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (err) {
    const durationMs = Date.now() - startedMs;
    record.response.durationMs = durationMs;
    record.response.receivedAtUtc = new Date().toISOString();
    record.outcome = {
      classification: 'EXECUTION_FAILED',
      ok: false,
      failureCode: 'TRANSPORT_FAILURE',
      failureMessage: String(err?.message ?? err),
      vendorHttpStatus: null,
    };
    checks.push(
      makeCheck('EX-RUN-01', 'Send the historical request', STATUS.FAIL, `transport failed after ${durationMs} ms: ${record.outcome.failureMessage}`)
    );
    return record;
  }

  const durationMs = Date.now() - startedMs;
  record.response.httpStatus = res.status;
  record.response.contentType = res.headers.get('content-type');
  record.response.durationMs = durationMs;
  record.response.receivedAtUtc = new Date().toISOString();
  record.response.body = safeJson(text);
  record.response.bodyBytes = Buffer.byteLength(text);
  record.response.bodySha256 = sha256(text);

  const parsed = record.response.body;
  if (res.ok && parsed && parsed.ok === true) {
    record.outcome = { classification: 'SUCCESS', ok: true, failureCode: null, failureMessage: null, vendorHttpStatus: null };
  } else if (parsed && parsed.error) {
    // The daemon wraps vendor status separately so it is never confused with the daemon's own.
    record.outcome = {
      classification: res.status === 429 ? 'RATE_LIMITED' : 'GOVERNED_FAILURE',
      ok: false,
      failureCode: parsed.error.code ?? 'UNKNOWN',
      failureMessage: parsed.error.message ?? '',
      vendorHttpStatus: parsed.error.vendorHttpStatus ?? null,
    };
  } else {
    record.outcome = {
      classification: 'MALFORMED_RESPONSE',
      ok: false,
      failureCode: 'MALFORMED_RESPONSE',
      failureMessage: `HTTP ${res.status} with a body that is not a governed outcome`,
      vendorHttpStatus: null,
    };
  }

  checks.push(
    makeCheck(
      'EX-RUN-01',
      'Send the historical request',
      STATUS.PASS,
      `HTTP ${res.status} in ${durationMs} ms → ${record.outcome.classification}` +
        (record.outcome.failureCode ? ` [${record.outcome.failureCode}]` : '')
    )
  );
  return record;
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    // A non-JSON body is evidence too; retain it verbatim but bounded.
    return { __nonJsonBody: String(text).slice(0, 4000) };
  }
}

async function main() {
  preflightGates();

  // A dry run is always safe and always available; only --execute reaches the daemon.
  const record = await executeOnce();

  const summary = printChecks(`W-17 EXECUTION (${EXECUTE ? 'AUTHORIZED - ONE REQUEST' : 'DRY RUN'})`, checks);

  if (!EXECUTE) {
    console.log('\n  request that WOULD be sent to the daemon:');
    console.log(`    POST http://${HOST}:${PORT}/v1/historical`);
    console.log(`    ${JSON.stringify(requestBody)}`);
    console.log('\n  No artifact written for a dry run. Pass --execute to perform the observation.');
    process.exitCode = 0;
    return;
  }

  const outDir = args.get('out') ? args.get('out') : PATHS.observationsDir;
  ensureDir(outDir);
  const fileStamp = record.generatedAtUtc.replace(/[:.]/g, '-');
  const written = writeArtifact(join(outDir, `observation-${INTERVAL}-${fileStamp}.json`), record, {
    force: FORCE,
    label: 'observation record',
  });
  writeArtifact(join(outDir, 'observation-latest.json'), record, { force: true, label: 'observation latest' });

  console.log(`\n  observation: ${written.path}`);
  console.log(`  sha256:      ${written.sha256}`);
  console.log(`  outcome:     ${record.outcome.classification}`);
  console.log('\n  Next: validate it with');
  console.log(`    node evidence/dhan-w17-e4/scripts/w17-validate.mjs --observation ${written.path}`);

  process.exitCode = summary.fail > 0 ? 1 : 0;
}

main().catch((err) => {
  console.error(`[w17-execute] FATAL: ${err?.message ?? err}`);
  process.exit(2);
});
