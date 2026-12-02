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

import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_DAEMON_HOST,
  DEFAULT_DAEMON_PORT,
  HTTP_CAPTURE_ENV,
  PATHS,
  STATUS,
  TRANSPORT_TOKEN_ENV,
  ensureDir,
  importFromPath,
  makeCheck,
  parseArgs,
  printChecks,
  correlateRawExchanges,
  readGitHead,
  readJson,
  readRawExchanges,
  sha256,
  summariseChecks,
  transportTokenPresent,
  verifyRawExchangeDigests,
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

// Where the daemon writes raw exchanges. The daemon reads this from ITS environment, so
// the value must name the same directory this leg reads afterwards — otherwise capture
// would be silently unavailable exactly when it matters.
const CAPTURE_ROOT = args.get('capture-dir', PATHS.rawExchangeDir);
process.env[HTTP_CAPTURE_ENV] = CAPTURE_ROOT;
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
/** Populated by EX-GATE-05; carried into the observation record. */
let candidateAttribution = null;
/**
 * Gates raised before the send. Persisted so a validator reading the artifact can see
 * that attribution was resolved at SEND time against the same snapshot the daemon used.
 */
const preflightChecks = [];

async function preflightGates() {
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
  // ── calendar-derived candidate attribution ────────────────────────────────
  //
  // This gate previously printed a HARDCODED claim that all three candidate dates were
  // UNKNOWN and would be "UNATTRIBUTED by design". That assertion was written before the
  // coverage extension and was never updated: the published snapshot carries explicit
  // NSE OPEN rows for all three dates, so the gate contradicted the calendar it claimed
  // to describe. A gate that reports a constant rather than a fact is worse than no gate.
  //
  // Resolution and parsing now mirror the preflight exactly: the newest snapshot in
  // `calendars/` (resolved by w17-common), loaded through the governed parser via
  // importFromPath. Nothing is inferred from weekday arithmetic.
  const resolved = await resolveCandidateAttribution(callerFrom, callerTo);
  candidateAttribution = resolved;

  checks.push(
    makeCheck(
      'EX-GATE-05',
      'Candidate dates attributed from the published calendar before sending',
      resolved.verdict,
      resolved.detail
    )
  );

  checks.push(
    makeCheck(
      'EX-GATE-06',
      'Scheduled-session attribution is not treated as traded-session evidence',
      STATUS.PASS,
      resolved.forwardGradedDates.length > 0
        ? `${resolved.forwardGradedDates.length} date(s) rest on a forward-session grade ` +
          `(${resolved.forwardGradedDates.join(', ')}): the calendar confirms the session was SCHEDULED, ` +
          'not that it TRADED. Post-session re-confirmation against dated NSE reports is still required.'
        : 'No date relies on a forward-session grade.'
    )
  );

  preflightChecks.push(...checks);
}

/**
 * Resolves calendar attribution for the caller-requested window.
 *
 * Returns a structured result rather than only a check string, so the observation record
 * carries the same facts the console shows. Every date in the INCLUSIVE caller range is
 * evaluated — the window is enumerated, never inferred from its endpoints.
 *
 * Attribution states, deliberately distinct:
 *   ATTRIBUTED_OPEN                  explicit OPEN row
 *   ATTRIBUTED_OPEN_FORWARD_SESSION  explicit OPEN row graded forward (scheduled, not traded)
 *   ATTRIBUTED_CLOSED                explicit CLOSED row
 *   UNATTRIBUTED                     no explicit row exists; inference is prohibited
 */
async function resolveCandidateAttribution(fromDate, toDate) {
  const dates = enumerateInclusiveDates(fromDate, toDate);
  try {
    const calendarRaw = readJson(PATHS.calendar);
    // Governed parser, and a portable module load (a bare Windows path would be read as
    // a URL scheme by the ESM loader).
    const mod = await importFromPath(PATHS.tradingCalendarModule);
    // Parsed (not just read) so an invalid calendar fails here rather than at request
    // time — the same guarantee the preflight gives.
    mod.parseTradingCalendar(calendarRaw);
    return buildAttribution(dates, calendarRaw);
  } catch (err) {
    // Unresolvable calendar => nothing is attributable. Reported BLOCKED, never PASS.
    return {
      dates: dates.map((date) => ({ date, attribution: 'UNATTRIBUTED', reason: 'calendar not loaded' })),
      calendarId: null,
      calendarVersion: null,
      calendarPath: PATHS.calendar,
      attributableDates: [],
      forwardGradedDates: [],
      unattributedDates: dates,
      verdict: STATUS.BLOCKED,
      resolutionError: String(err?.message ?? err),
      detail: `calendar could not be resolved: ${String(err?.message ?? err)}`,
    };
  }
}

/** Builds the attribution result from a parsed calendar document. */
function buildAttribution(dates, calendarRaw) {
  const rawDays = calendarRaw.days ?? [];
  const rows = dates.map((date) => {
    const raw = rawDays.find((d) => d.exchange === 'NSE' && d.date === date);
    if (!raw) {
      return {
        date,
        attribution: 'UNATTRIBUTED',
        reason: 'no explicit NSE row exists for this date; inference is prohibited',
      };
    }
    const forward = String(raw.evidenceGrade ?? '').includes('FORWARD_SESSION');
    if (raw.status === 'OPEN') {
      return {
        date,
        attribution: forward ? 'ATTRIBUTED_OPEN_FORWARD_SESSION' : 'ATTRIBUTED_OPEN',
        dayKind: raw.dayKind ?? null,
        evidenceGrade: raw.evidenceGrade ?? null,
        confirmsScheduledSession: true,
        confirmsTradedSession: !forward,
        reason: forward
          ? 'explicit OPEN row, forward-session grade: scheduled session confirmed, traded session not yet re-confirmed'
          : 'explicit OPEN row',
      };
    }
    return {
      date,
      attribution: 'ATTRIBUTED_CLOSED',
      dayKind: raw.dayKind ?? null,
      evidenceGrade: raw.evidenceGrade ?? null,
      confirmsScheduledSession: false,
      confirmsTradedSession: false,
      reason: `explicit ${raw.status} row`,
    };
  });

  const unattributedDates = rows.filter((r) => r.attribution === 'UNATTRIBUTED').map((r) => r.date);
  const attributableDates = rows.filter((r) => r.attribution !== 'UNATTRIBUTED').map((r) => r.date);
  const forwardGradedDates = rows
    .filter((r) => r.attribution === 'ATTRIBUTED_OPEN_FORWARD_SESSION')
    .map((r) => r.date);

  // A window that cannot be attributed is reported as BLOCKED, never PASS: the daemon
  // would still issue the request, and the resulting observation must be recorded
  // UNATTRIBUTED rather than silently presented as eligible.
  const verdict = unattributedDates.length === 0 ? STATUS.PASS : STATUS.BLOCKED;
  const detail =
    unattributedDates.length === 0
      ? `all ${dates.length} requested date(s) attributed from ${calendarRaw.id} v${calendarRaw.version} ` +
        `(NSE coverage to ${(calendarRaw.qualification?.continuousCoverage ?? []).find((c) => c.exchange === 'NSE')?.endDate ?? 'n/a'}); ` +
        rows.map((r) => `${r.date}=${r.attribution}`).join(', ')
      : `${unattributedDates.length}/${dates.length} requested date(s) have no explicit NSE row and would be ` +
        `recorded UNATTRIBUTED: ${unattributedDates.join(', ')} ` +
        `(calendar ${calendarRaw.id} v${calendarRaw.version}). ` +
        `Attributed: ${attributableDates.join(', ') || 'none'}.`;

  return {
    dates: rows,
    calendarId: calendarRaw.id,
    calendarVersion: calendarRaw.version,
    calendarPath: PATHS.calendar,
    attributableDates,
    forwardGradedDates,
    unattributedDates,
    verdict,
    resolutionError: null,
    detail,
  };
}

/**
 * Enumerates every date in an INCLUSIVE range as `YYYY-MM-DD`.
 *
 * Used instead of `[fromDate, toDate]` so intermediate dates are never silently dropped
 * from an attribution window.
 */
function enumerateInclusiveDates(fromDate, toDate) {
  if (typeof fromDate !== 'string' || typeof toDate !== 'string') return [];
  const out = [];
  const start = Date.parse(`${fromDate}T00:00:00.000Z`);
  const end = Date.parse(`${toDate}T00:00:00.000Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return out;
  for (let t = start; t <= end; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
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
  // Lowercase UUIDv4, as the W-24 contract requires; randomUUID is exactly that.
  const correlationId = randomUUID();
  const record = {
    schemaVersion: 1,
    recordId: 'DHAN-W17-E4-OBSERVATION',
    observationId: `W17-${stamp.replace(/[:.]/g, '').replace('Z', 'Z')}`,
    /**
     * The join key between this normalized observation and the raw vendor exchange.
     *
     * Sent as the W-24 `X-IIPS-Action-Id`, so the daemon uses it verbatim as the
     * correlation id on the capture it writes at its transport seam. Emitting a separate
     * id here would leave the two artifacts unjoinable.
     */
    correlationId,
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
    // Filled in after the exchange, from the capture the DAEMON wrote at its transport
    // seam. Never synthesized here: if the daemon did not capture, this stays unavailable.
    rawVendorCapture: {
      available: false,
      captureRoot: CAPTURE_ROOT,
      correlationId: null,
      exchangeCount: 0,
      exchanges: [],
      reason: 'not yet attempted',
    },
    // Gates as evaluated before the send (functions do not serialize; the ARRAY does).
    preflightGates: preflightChecks,
    calendarAttribution: {
      // The envelope schema closes this enum to PENDING|UNATTRIBUTED|PARTIALLY_ATTRIBUTED|
      // ATTRIBUTED, so a failed resolution is reported as UNATTRIBUTED (nothing could be
      // attributed) with the cause preserved in `resolutionError` rather than by inventing
      // a fifth state the schema would not accept.
      status: !candidateAttribution
        ? 'UNATTRIBUTED'
        : candidateAttribution.unattributedDates.length === 0
          ? 'ATTRIBUTED'
          : candidateAttribution.unattributedDates.length === candidateAttribution.dates.length
            ? 'UNATTRIBUTED'
            : 'PARTIALLY_ATTRIBUTED',
      resolutionError: candidateAttribution?.resolutionError ?? null,
      // Resolved BEFORE the request is sent, from the same snapshot the daemon loads.
      resolvedByExecuteLeg: true,
      calendarId: candidateAttribution?.calendarId ?? null,
      calendarVersion: candidateAttribution?.calendarVersion ?? null,
      calendarPath: candidateAttribution?.calendarPath ?? null,
      dates: candidateAttribution?.dates ?? [],
      confirmsScheduledSessions: candidateAttribution
        ? candidateAttribution.dates.some((d) => d.confirmsScheduledSession === true)
        : false,
      confirmsTradedSessions:
        candidateAttribution && candidateAttribution.dates.length > 0
          ? candidateAttribution.dates.every((d) => d.confirmsTradedSession === true)
          : false,
      forwardGradedDates: candidateAttribution?.forwardGradedDates ?? [],
      claimsTradingSessionCompleteness: false,
      note:
        'Resolved by the execute leg from the published calendar at send time. Final attribution is ' +
        'recomputed by the validate leg against the returned observation.',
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
        // W-24 trace contract: carrying our own actionId is what makes the daemon's raw
        // capture correlatable with this observation.
        'X-IIPS-Trace-Version': '1',
        'X-IIPS-Action-Id': correlationId,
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

  collectRawCapture(record);
  return record;
}

/**
 * Binds the raw vendor exchange(s) to this observation.
 *
 * Reads what the DAEMON captured at its transport seam and indexes it by the
 * correlation id sent above. Nothing is synthesized: when the daemon had no capture
 * directory configured, the record says so and stays unavailable rather than
 * substituting the daemon's canonical body for the vendor's.
 */
function collectRawCapture(record) {
  const id = record.correlationId;
  const all = readRawExchanges(CAPTURE_ROOT);
  const mine = correlateRawExchanges(all, id).sort(
    (a, b) => (a.doc?.exchangeSequence ?? 0) - (b.doc?.exchangeSequence ?? 0)
  );

  if (mine.length === 0) {
    record.rawVendorCapture = {
      ...record.rawVendorCapture,
      available: false,
      correlationId: id,
      exchangeCount: 0,
      reason:
        all.length === 0
          ? `no raw exchange captured in ${CAPTURE_ROOT}. The daemon captures only when ${HTTP_CAPTURE_ENV} named this ` +
            'directory in ITS OWN environment; set it before starting the daemon, not just before this script.'
          : `${all.length} raw exchange(s) present in ${CAPTURE_ROOT} but none carries correlationId ${id}. ` +
            'The capture is from a different invocation.',
    };
    checks.push(
      makeCheck(
        'EX-CAP-01',
        'Raw vendor exchange captured and correlated',
        STATUS.BLOCKED,
        record.rawVendorCapture.reason
      )
    );
    return;
  }

  const exchanges = mine.map((r) => {
    const digest = verifyRawExchangeDigests(r);
    const doc = r.doc ?? {};
    return {
      file: r.file,
      fileSha256: r.sha256,
      exchangeSequence: doc.exchangeSequence ?? null,
      capturedAtUtc: doc.capturedAtUtc ?? null,
      outcome: doc.outcome ?? null,
      httpStatus: doc.response?.httpStatus ?? null,
      responseBodySha256: doc.response?.bodySha256 ?? null,
      requestBodySha256: doc.request?.bodySha256 ?? null,
      parseableJson: doc.response?.parseableJson ?? null,
      digestVerification: digest,
      parseError: r.parseError,
    };
  });

  const verified = exchanges.every(
    (e) => e.parseError === null && e.digestVerification.requestBodyMatches && e.digestVerification.responseBodyMatches
  );

  record.rawVendorCapture = {
    available: true,
    captureRoot: CAPTURE_ROOT,
    correlationId: id,
    exchangeCount: exchanges.length,
    // The vendor status is now known independently of the daemon's mapping.
    vendorHttpStatusFromCapture: exchanges[exchanges.length - 1]?.httpStatus ?? null,
    exchanges,
  };

  checks.push(
    makeCheck(
      'EX-CAP-01',
      'Raw vendor exchange captured and correlated',
      verified ? STATUS.PASS : STATUS.FAIL,
      `${exchanges.length} exchange(s) for ${id}; ` +
        exchanges.map((e) => `e${e.exchangeSequence}=HTTP ${e.httpStatus}`).join(', ') +
        (verified ? '; digests verified' : '; DIGEST OR PARSE INTEGRITY FAILURE')
    )
  );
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
  await preflightGates();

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

// Only run when invoked directly. Importing this module (e.g. from the regression tests)
// must expose the pure attribution helpers without sending anything or exiting.
const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  main().catch((err) => {
    console.error(`[w17-execute] FATAL: ${err?.message ?? err}`);
    process.exit(2);
  });
}

export { buildAttribution, enumerateInclusiveDates, resolveCandidateAttribution };
