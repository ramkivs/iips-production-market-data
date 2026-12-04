#!/usr/bin/env node
/**
 * DHAN W-17 / E4 — VALIDATION. Offline. Never contacts the daemon or the vendor.
 *
 * Reads one observation record produced by w17-execute.mjs and answers two
 * SEPARATE questions, deliberately kept apart:
 *
 *   A. WIRE-LEVEL VALIDATION — did the request/response contract hold?
 *      identity, requested dates, interval, candle structure, OHLCV values,
 *      ordering, completeness, and the digest's recomputability.
 *
 *   B. CALENDAR ATTRIBUTION — is each returned date a confirmed eligible session?
 *      Answered from the published calendar ONLY. For the merged 2026-12-02..04
 *      window the answer is UNATTRIBUTED for every date, and that is the CORRECT
 *      result — not a defect. Nothing here claims trading-session completeness.
 *
 * A wire pass and an unattributed calendar do NOT combine into a qualification
 * claim. The report says so explicitly rather than burying it.
 *
 * CLASSIFICATION
 *   SUCCESS            wire contract held and at least one candle returned
 *   EMPTY              wire contract held, zero candles for the range
 *   UNAVAILABLE        governed failure (credentials, provider status, unresolved)
 *   MALFORMED          response body or candle structure violated the contract
 *   FAILED             transport, auth, rate-limit or request rejection
 *   NOT_EXECUTED       the observation leg was a dry run
 *
 * USAGE
 *   node .../w17-validate.mjs                                   # uses observations/observation-latest.json
 *   node .../w17-validate.mjs --observation <path>
 *   node .../w17-validate.mjs --all                             # every observation in observations/
 *   node .../w17-validate.mjs --observation <path> --json-only   # suppress the human summary
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PATHS,
  STATUS,
  correlateRawExchanges,
  ensureDir,
  evaluateSentIdentity,
  makeCheck,
  parseArgs,
  printChecks,
  readJson,
  readRawExchanges,
  sha256,
  summariseChecks,
  verifyRawExchangeDigests,
  writeArtifact,
} from './w17-common.mjs';

const args = parseArgs();
const JSON_ONLY = args.has('json-only');
const FORCE = args.has('force');

/** Recomputed exactly as dhan_historical_provenance.dhanHistoricalContentDigest does. */
function contentDigest(candles) {
  const canonical = candles.map((c) => [
    c.companyId,
    c.symbol,
    c.interval,
    c.candleStart,
    c.candleEnd,
    c.open,
    c.high,
    c.low,
    c.close,
    c.volume,
    c.vwap ?? null,
    c.tradeCount ?? null,
    c.isAdjusted ? 'ADJ' : 'UNADJ',
    c.securityIdentity?.securityId ?? null,
  ]);
  return `sha256:${createHash('sha256').update(JSON.stringify(canonical)).digest('hex')}`;
}

function calendarDay(calendar, exchange, date) {
  return calendar.days.find((d) => d.exchange === exchange && d.date === date);
}

/**
 * Enumerates every date in an INCLUSIVE range as `YYYY-MM-DD`.
 *
 * Attribution must run over the whole requested window. Passing only the two endpoints
 * silently skips interior dates, which is how a 3-date request came to report on 2.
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
 * The exchange's local timezone. NSE trades on Asia/Kolkata (UTC+05:30, no DST).
 */
const EXCHANGE_TIMEZONE = 'Asia/Kolkata';

const exchangeDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: EXCHANGE_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * The calendar date an instant falls on IN THE EXCHANGE TIMEZONE.
 *
 * A daily candle is stamped at the START of its session in exchange-local time, i.e.
 * 00:00 Asia/Kolkata, which is 18:30 UTC on the PREVIOUS calendar day. Slicing the UTC
 * ISO string therefore reports every daily candle one day early:
 *
 *   session 2026-11-26  ->  candleStart 2026-11-25T18:30:00.000Z  ->  slice(0,10) = 2026-11-25
 *   session 2026-11-27  ->  candleStart 2026-11-26T18:30:00.000Z  ->  slice(0,10) = 2026-11-26
 *
 * Both are off by one, so a correct two-candle response for 11-26..11-27 was reported as
 * 11-25..11-26 and failed the requested-range check. The candle data was never wrong;
 * the date extraction was.
 *
 * Returns null for an unparseable instant so callers can fail closed rather than
 * silently attributing a candle to a wrong date.
 */
function exchangeLocalDate(instant) {
  const ms = typeof instant === 'number' ? instant : Date.parse(String(instant ?? ''));
  if (!Number.isFinite(ms)) return null;
  const parts = exchangeDateFormat.formatToParts(new Date(ms));
  const pick = (type) => parts.find((p) => p.type === type)?.value;
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  if (!year || !month || !day) return null;
  return `${year}-${month}-${day}`;
}

/**
 * Attribution is decided per returned date from explicit rows only. No weekday
 * inference, no coverage extrapolation, no cross-venue fallback.
 */
function attributeDates(calendar, coverage, dates, rawDays = []) {
  return dates.map((date) => {
    const day = calendarDay(calendar, 'NSE', date);
    const raw = rawDays.find((d) => d.exchange === 'NSE' && d.date === date);
    const inside = Boolean(coverage && date >= coverage.startDate && date <= coverage.endDate);
    if (!day) {
      return {
        date,
        attribution: 'UNATTRIBUTED',
        reason: inside
          ? 'inside NSE coverage but no explicit row exists — treated as unverified rather than inferred'
          : `outside NSE coverage (ends ${coverage?.endDate ?? 'n/a'}); no explicit row and inference is prohibited`,
      };
    }
    if (day.status === 'OPEN') {
      const forward = String(raw?.evidenceGrade ?? '').includes('FORWARD_SESSION');
      return {
        date,
        attribution: forward ? 'ATTRIBUTED_OPEN_FORWARD_SESSION' : 'ATTRIBUTED_OPEN',
        dayKind: raw?.dayKind ?? null,
        evidenceGrade: raw?.evidenceGrade ?? null,
        // An OPEN row establishes that a session was SCHEDULED. It does not establish
        // that the session traded, and it says nothing about the vendor response.
        confirmsScheduledSession: true,
        confirmsTradedSession: !forward,
        reason: forward
          ? `explicit OPEN row for NSE on ${date}, graded forward session — scheduled session confirmed, traded session still requires post-session re-confirmation`
          : `explicit OPEN row for NSE on ${date}`,
      };
    }
    return { date, attribution: 'ATTRIBUTED_CLOSED', reason: `explicit ${day.status} row for NSE on ${date}` };
  });
}

/**
 * Semantic status: did the returned VALUES survive validation?
 *
 * Orthogonal to `classification`. `DEGRADED` is the case that motivated this field — the
 * wire delivered a contract-conforming SUCCESS envelope whose candle values failed an
 * OHLCV invariant. That is not a pass, and it is not a wire failure either.
 */
function resolveSemanticStatus(classification, semanticCheckCount, semanticFailureCount) {
  // An empty series has no values to judge. The OHLCV checks still RUN and still pass,
  // but `candles.every(...)` over an empty array is vacuously true — reporting PASS there
  // would imply data was validated when none was returned. NOT_APPLICABLE is the honest
  // answer, and it keeps `PASS` meaning "values were checked and were sound".
  if (classification === 'EMPTY') return 'NOT_APPLICABLE';
  if (semanticCheckCount === 0) return 'NOT_APPLICABLE';
  if (semanticFailureCount === 0) return 'PASS';
  // The semantic checks only run for SUCCESS/EMPTY, so a failure there means the wire
  // carried data the validator rejected.
  return classification === 'SUCCESS' ? 'DEGRADED' : 'FAIL';
}

/**
 * Aggregate validation status — collapses the axes AND the check list into one word that
 * cannot be misread on its own.
 *
 * PASS requires the wire contract to hold, the values to be clean, AND nothing to be
 * left unevaluable.
 *
 * The previous implementation derived this from only `classification` and `semanticStatus`,
 * so it could not see the check list at all. That produced the contradiction this function
 * now exists to prevent: a record reporting `wireValidation.verdict: FAIL` with a failed
 * VL-STR-02 also reported `overallStatus: PASS`, because the semantic axis was clean and
 * the failed check was neither a semantic check nor a wire-classification input.
 *
 * The rule is now: the aggregate cannot be stronger than the checks that produced it.
 * Any FAIL anywhere is a FAIL. Any BLOCKED anywhere means the evidence is incomplete, and
 * incompleteness is reported as INCOMPLETE — never folded into PASS. PASS is reserved for
 * a record where nothing failed and nothing was left unevaluable.
 *
 * `wireValidation.verdict` and `overallStatus` are computed from the same summary, so they
 * cannot disagree about whether something failed.
 */
function resolveOverallStatus(classification, semanticStatus, summary) {
  // Nothing was observed at all — no checks can speak, so this outranks everything.
  if (classification === 'NOT_EXECUTED') return 'NOT_EXECUTED';
  if (summary && summary.fail > 0) return 'FAIL';
  if (classification === 'MALFORMED') return 'FAIL';
  if (semanticStatus === 'FAIL') return 'FAIL';
  // No vendor observation was obtained. This must be tested BEFORE the blocked case: a
  // failed observation *necessarily* leaves checks blocked (they had nothing to evaluate),
  // so ordering these the other way would report 'INCOMPLETE' — implying a partial
  // observation exists — when in fact nothing was observed at all.
  if (classification === 'FAILED' || classification === 'UNAVAILABLE') return 'NOT_OBSERVED';
  // A blocked check (e.g. no independently verifiable raw exchange) does not invalidate
  // what was observed, but it does mean the record is not fully established. It must stay
  // visibly incomplete rather than being presented as a verified pass.
  if (summary && summary.blocked > 0) return 'INCOMPLETE';
  if (semanticStatus === 'DEGRADED') return 'DEGRADED';
  // EMPTY is a legitimate, successful observation: the request worked and the answer is
  // "no candles in this range". It is a PASS, not an absence of observation.
  if (classification === 'SUCCESS' && semanticStatus === 'PASS') return 'PASS';
  if (classification === 'EMPTY' && semanticStatus === 'NOT_APPLICABLE') return 'PASS';
  // UNAVAILABLE / FAILED: no vendor observation was obtained, so nothing is qualified.
  return 'NOT_OBSERVED';
}

/**
 * @param obsPath  Path to an observation record. Opened read-only; never modified.
 * @param opts     Optional overrides for OFFLINE revalidation of an existing observation.
 *                 `rawCaptureDir` points the raw-exchange join at a capture store other than
 *                 this checkout's default — needed when the observation was produced by a
 *                 package that keeps its artifacts elsewhere. Nothing else changes.
 */
function validateObservation(obsPath, opts = {}) {
  const checks = [];
  const obs = readJson(obsPath);
  // Raw document retains evidenceGrade/dayKind, which the frozen parser drops.
  const calendarDocument = readJson(PATHS.calendar);
  const calendar = calendarDocument;
  const nseCoverage = (calendar.qualification?.continuousCoverage ?? []).find((c) => c.exchange === 'NSE');

  const body = obs.response?.body ?? null;
  const result = body && body.ok === true ? body.result : null;
  const failure = body && body.error ? body.error : null;
  const candles = Array.isArray(result?.candles) ? result.candles : [];
  const interval = obs.invocation?.interval;
  const reqFrom = obs.request?.callerFromDate;
  const reqTo = obs.request?.callerToDate;
  const vendorExcl = obs.request?.vendorExclusiveToDate;

  // ── transport / outcome ────────────────────────────────────────────────────
  checks.push(
    makeCheck(
      'VL-OUT-01',
      'Observation executed against the daemon',
      obs.invocation?.requestsIssued === 1 ? STATUS.PASS : STATUS.BLOCKED,
      `requestsIssued=${obs.invocation?.requestsIssued ?? 'n/a'}`
    )
  );
  checks.push(
    makeCheck(
      'VL-OUT-02',
      'Daemon HTTP status recorded',
      Number.isInteger(obs.response?.httpStatus) ? STATUS.PASS : STATUS.BLOCKED,
      `httpStatus=${obs.response?.httpStatus ?? 'none'} durationMs=${obs.response?.durationMs ?? 'n/a'}`
    )
  );

  // Body integrity: the retained body must hash to the recorded digest.
  if (typeof obs.response?.body === 'string' || obs.response?.body !== null) {
    const recomputed = sha256(JSON.stringify(obs.response.body));
    // The execute leg hashed the raw text, which is not recoverable from parsed JSON;
    // verify instead that the retained JSON re-serialises deterministically and that
    // the recorded byte length is present.
    checks.push(
      makeCheck(
        'VL-OUT-03',
        'Response body retained with a digest and byte length',
        obs.response?.bodySha256 && Number.isInteger(obs.response?.bodyBytes) ? STATUS.PASS : STATUS.FAIL,
        `bytes=${obs.response?.bodyBytes ?? 'n/a'} bodySha256=${(obs.response?.bodySha256 ?? '').slice(0, 16)}… recomputedCanonicalSha256=${recomputed.slice(0, 16)}…`
      )
    );
  }

  // ── wire-level identity / parameters ──────────────────────────────────────
  const sentBody = (() => {
    try {
      return JSON.parse(obs.request?.daemonBoundBody ?? '{}');
    } catch {
      return null;
    }
  })();
  checks.push(
    makeCheck(
      'VL-WIRE-01',
      'Outbound daemon-bound body captured and parseable',
      sentBody ? STATUS.PASS : STATUS.FAIL,
      sentBody ? JSON.stringify(sentBody) : 'daemonBoundBody is missing or not JSON'
    )
  );

  if (sentBody) {
    // VL-WIRE-02 previously compared the sent identity against a hardcoded `EQ_INFY_IN`
    // literal. That encoded ONE execution's instrument as if it were the platform
    // contract, so any correctly-identified non-Infosys request failed — and failed with a
    // message claiming it "matched the governed Infosys NSE_EQ listing", the exact opposite
    // of what had happened (O3 THYROCARE/INE594H01019/17032, 2026-12-04).
    //
    // The invariant is internal consistency: the identity recorded on the observation's
    // request must be the identity recorded on the body that was sent. Whether that
    // identity is the AUTHORISED one is the preflight's job (PF-ID-*), at send time.
    // A record/body divergence is still a fail — this is not a relaxation.
    const sentIdentity = evaluateSentIdentity(obs.request?.identity ?? null, sentBody);
    checks.push(
      makeCheck(
        'VL-WIRE-02',
        'Sent identity equals the identity recorded in the observation',
        sentIdentity.consistent ? STATUS.PASS : STATUS.FAIL,
        sentIdentity.detail
      )
    );
    checks.push(
      makeCheck(
        'VL-WIRE-03',
        'Daemon-bound window matches the observation request',
        // Checked against the observation's OWN recorded caller window, not against a
        // hardcoded constant. The previous literal ('2026-12-02'/'2026-12-04') encoded the
        // merged candidate window, so any separately-authorised diagnostic that correctly
        // targeted a different range failed this check for doing exactly the right thing.
        // The invariant this check exists for is internal consistency — the body that was
        // sent must equal the body the record says was requested — and that is now what it
        // tests. Whether the window itself was authorised is EX-GATE-04's job, at send time.
        sentBody.fromDate === reqFrom && sentBody.toDate === reqTo ? STATUS.PASS : STATUS.FAIL,
        `daemon-bound fromDate=${sentBody.fromDate} toDate=${sentBody.toDate} (caller-inclusive); ` +
          `recorded request ${reqFrom}..${reqTo}; vendor-exclusive=${vendorExcl}`
      )
    );
    checks.push(
      makeCheck(
        'VL-WIRE-04',
        'Requested interval is the authorized interval',
        sentBody.interval === interval ? STATUS.PASS : STATUS.FAIL,
        `interval=${sentBody.interval}`
      )
    );
  }

  // ── classification ────────────────────────────────────────────────────────
  // A structural envelope check precedes size classification: `ok:true` is not by
  // itself a valid D02 result. `candles: 'not-an-array'` must be MALFORMED, never
  // EMPTY — an empty result is a legitimate answer, a broken one is a contract breach.
  const structurallyValid =
    result !== null &&
    Array.isArray(result.candles) &&
    Number.isInteger(result.returnedCandleCount) &&
    typeof result.coverageClaim === 'string';

  let classification;
  if (!obs.invocation?.requestsIssued) classification = 'NOT_EXECUTED';
  else if (obs.outcome?.classification === 'SUCCESS') {
    classification = !structurallyValid ? 'MALFORMED' : candles.length > 0 ? 'SUCCESS' : 'EMPTY';
  } else if (obs.outcome?.classification === 'GOVERNED_FAILURE') {
    classification = ['CREDENTIALS_UNAVAILABLE', 'CREDENTIALS_EXPIRED', 'PROVIDER_STATUS_FAILURE', 'UNRESOLVED_INSTRUMENT',
      'AUTHENTICATION_FAILURE', 'PRODUCTION_NOT_AUTHORIZED'].includes(obs.outcome.failureCode)
      ? 'UNAVAILABLE'
      : 'FAILED';
  } else if (obs.outcome?.classification === 'RATE_LIMITED') classification = 'FAILED';
  else if (obs.outcome?.classification === 'MALFORMED_RESPONSE') classification = 'MALFORMED';
  else if (obs.outcome?.classification === 'EXECUTION_FAILED') classification = 'FAILED';
  else classification = 'MALFORMED';

  if (obs.invocation?.requestsIssued && obs.outcome?.classification === 'SUCCESS') {
    checks.push(
      makeCheck(
        'VL-STR-00',
        'Result envelope is structurally a valid D02 result',
        structurallyValid ? STATUS.PASS : STATUS.FAIL,
        structurallyValid
          ? 'result.candles is an array, returnedCandleCount is an integer, coverageClaim is a string'
          : `broken envelope: candles=${Array.isArray(result?.candles) ? 'array' : typeof result?.candles} ` +
            `returnedCandleCount=${typeof result?.returnedCandleCount} coverageClaim=${typeof result?.coverageClaim}`
      )
    );
  }

  // ── candle structure (only meaningful when candles exist) ─────────────────
  if (classification === 'SUCCESS' || classification === 'EMPTY') {
    checks.push(makeCheck('VL-STR-01', 'Result envelope carries the D02 contract', result ? STATUS.PASS : STATUS.FAIL,
      result ? `returnedCandleCount=${result.returnedCandleCount} coverageClaim=${result.coverageClaim}` : 'result missing'));

    checks.push(
      makeCheck(
        'VL-STR-02',
        'Returned date range stays inside the requested range',
        candles.every((c) => {
          const d = exchangeLocalDate(c.candleStart);
          return d !== null && d >= reqFrom && d <= reqTo;
        })
          ? STATUS.PASS
          : STATUS.FAIL,
        candles.length > 0
          ? `${candles.length} candle(s) in ${EXCHANGE_TIMEZONE}: ` +
            `${exchangeLocalDate(candles[0].candleStart)} … ${exchangeLocalDate(candles[candles.length - 1].candleStart)} ` +
            `(requested ${reqFrom}..${reqTo})`
          : 'no candles to range-check'
      )
    );

    checks.push(
      makeCheck(
        'VL-STR-03',
        'Every candle carries the requested interval',
        candles.every((c) => c.interval === (interval === '1D' ? '1d' : interval)) ? STATUS.PASS : STATUS.FAIL,
        `expected canonical '${interval === '1D' ? '1d' : interval}'`
      )
    );

    checks.push(
      makeCheck(
        'VL-STR-04',
        'Candles are strictly increasing with no duplicate start',
        (() => {
          const starts = candles.map((c) => Date.parse(c.candleStart));
          return starts.every((s, i) => i === 0 || s > starts[i - 1]);
        })()
          ? STATUS.PASS
          : STATUS.FAIL,
        `${candles.length} start instant(s) checked`
      )
    );

    checks.push(
      makeCheck(
        'VL-STR-05',
        'OHLCV fields present, finite and internally consistent',
        candles.every(
          (c) =>
            ['open', 'high', 'low', 'close', 'volume'].every((k) => typeof c[k] === 'number' && Number.isFinite(c[k])) &&
            c.high >= Math.max(c.open, c.close) &&
            c.low <= Math.min(c.open, c.close) &&
            c.high >= c.low &&
            c.volume >= 0
        )
          ? STATUS.PASS
          : STATUS.FAIL,
        'high >= max(open,close), low <= min(open,close), high >= low, volume >= 0'
      )
    );

    checks.push(
      makeCheck(
        'VL-STR-06',
        'Non-negative prices',
        candles.every((c) => c.open >= 0 && c.high >= 0 && c.low >= 0 && c.close >= 0) ? STATUS.PASS : STATUS.FAIL,
        'open/high/low/close all >= 0'
      )
    );

    // Digest recomputation — proves the retained series is intact and inspectable.
    const recordedDigest = result?.provenance?.revision?.contentDigest ?? null;
    if (recordedDigest && candles.length > 0) {
      const recomputed = contentDigest(candles);
      checks.push(
        makeCheck(
          'VL-STR-07',
          'Provenance content digest is recomputable from the retained candles',
          recomputed === recordedDigest ? STATUS.PASS : STATUS.FAIL,
          recomputed === recordedDigest ? recordedDigest : `recorded ${recordedDigest} vs recomputed ${recomputed}`
        )
      );
    } else {
      checks.push(makeCheck('VL-STR-07', 'Provenance content digest is recomputable from the retained candles', STATUS.BLOCKED,
        'no provenance digest present (empty result or failed observation)'));
    }

    // Completeness is stated as an observed count, never as session coverage.
    checks.push(
      makeCheck(
        'VL-STR-08',
        'Completeness stated as returned count, not session coverage',
        STATUS.INFO,
        `${candles.length} candle(s) returned for a 3-calendar-date request. This is a response size, NOT evidence that every ` +
          'trading session in the range was delivered.'
      )
    );
  }

  // ── calendar attribution (independent of the wire verdict) ────────────────
  // Exchange-local dates: a daily candle's UTC instant is the PREVIOUS evening in IST.
  const returnedDates = [...new Set(candles.map((c) => exchangeLocalDate(c.candleStart)).filter((d) => d !== null))];
  // ── Raw vendor exchange: independent verification of the captured wire evidence ──
  //
  // This leg re-reads the capture from disk and RECOMPUTES its digests. It does not
  // trust the observation record's own summary of the capture: a record that merely
  // asserted "captured: true" would prove nothing.
  // An explicit override wins: revalidating an existing package must join against the real
  // capture store, and the observation's own recorded path may not exist on this host.
  const rawCaptureRoot =
    (typeof opts.rawCaptureDir === 'string' && opts.rawCaptureDir !== '' ? opts.rawCaptureDir : null) ??
    obs.rawVendorCapture?.captureRoot ??
    PATHS.rawExchangeDir;
  const correlationId = obs.correlationId ?? obs.rawVendorCapture?.correlationId ?? null;
  const allRaw = Array.isArray(opts.rawExchanges) ? opts.rawExchanges : readRawExchanges(rawCaptureRoot);
  const matchedRaw = correlateRawExchanges(allRaw, correlationId).sort(
    (a, b) => (a.doc?.exchangeSequence ?? 0) - (b.doc?.exchangeSequence ?? 0)
  );
  let rawEvidence = {
    available: false,
    captureRoot: rawCaptureRoot,
    correlationId,
    exchanges: [],
    note: 'no raw exchange verified',
  };

  if (correlationId === null) {
    checks.push(
      makeCheck(
        'VL-RAW-01',
        'Raw vendor exchange recoverable and digest-verified',
        STATUS.BLOCKED,
        'the observation carries no correlationId, so no raw exchange can be joined to it'
      )
    );
  } else if (matchedRaw.length === 0) {
    checks.push(
      makeCheck(
        'VL-RAW-01',
        'Raw vendor exchange recoverable and digest-verified',
        STATUS.BLOCKED,
        allRaw.length === 0
          ? `no raw exchange present in ${rawCaptureRoot}; the daemon captured nothing, so the wire is unverifiable offline`
          : `${allRaw.length} capture(s) present but none matches ${correlationId}`
      )
    );
  } else {
    const exchanges = matchedRaw.map((r) => {
      const doc = r.doc ?? {};
      const digest = verifyRawExchangeDigests(r);
      return {
        file: r.file,
        fileSha256: r.sha256,
        exchangeSequence: doc.exchangeSequence ?? null,
        capturedAtUtc: doc.capturedAtUtc ?? null,
        outcome: doc.outcome ?? null,
        httpStatus: doc.response?.httpStatus ?? null,
        requestBody: doc.request?.body ?? null,
        requestBodySha256: doc.request?.bodySha256 ?? null,
        responseBodySha256: doc.response?.bodySha256 ?? null,
        responseBodyBytes: doc.response?.bodyBytes ?? null,
        parseableJson: doc.response?.parseableJson ?? null,
        redactedHeaderNames: doc.request?.redactedHeaderNames ?? [],
        digestVerification: digest,
        parseError: r.parseError,
      };
    });

    const ok = exchanges.every(
      (e) =>
        e.parseError === null &&
        e.digestVerification.requestBodyMatches &&
        e.digestVerification.responseBodyMatches
    );
    rawEvidence = {
      available: true,
      captureRoot: rawCaptureRoot,
      correlationId,
      exchangeCount: exchanges.length,
      exchanges,
      note: ok ? 'captured bodies re-hash to their recorded digests' : 'DIGEST MISMATCH',
    };

    checks.push(
      makeCheck(
        'VL-RAW-01',
        'Raw vendor exchange recoverable and digest-verified',
        ok ? STATUS.PASS : STATUS.FAIL,
        `${exchanges.length} exchange(s) joined by ${correlationId}; ` +
          exchanges.map((e) => `e${e.exchangeSequence}=HTTP ${e.httpStatus}`).join(', ') +
          `; ${ok ? 'digests match' : 'RECOMPUTED DIGESTS DO NOT MATCH'}`
      )
    );

    // The vendor's own status must agree with what the daemon reported, or the two
    // artifacts are describing different exchanges.
    const catpuredVendorStatus = exchanges[exchanges.length - 1]?.httpStatus ?? null;
    const reportedVendorStatus = obs.outcome?.vendorHttpStatus ?? null;
    checks.push(
      makeCheck(
        'VL-RAW-02',
        'Captured vendor status agrees with the daemon-reported vendor status',
        reportedVendorStatus === null || catpuredVendorStatus === reportedVendorStatus
          ? STATUS.PASS
          : STATUS.FAIL,
        reportedVendorStatus === null
          ? `capture says HTTP ${catpuredVendorStatus}; the daemon reported no vendor status (a local verdict or a daemon-level failure)`
          : `capture HTTP ${catpuredVendorStatus} vs daemon-reported ${reportedVendorStatus}`
      )
    );

    // Credentials must not have reached disk.
    checks.push(
      makeCheck(
        'VL-RAW-03',
        'Captured exchange carries no credential values',
        exchanges.every((e) => e.redactedHeaderNames.length > 0) ? STATUS.PASS : STATUS.INFO,
        exchanges.every((e) => e.redactedHeaderNames.length > 0)
          ? `credential headers present but redacted: ${[...new Set(exchanges.flatMap((e) => e.redactedHeaderNames))].join(', ')}`
          : 'no credential header was captured (request may have been rejected locally)'
      )
    );
  }

  // ── Four DISTINCT date sets, never collapsed into one signal ───────────────
  //
  //   requestedDates   the full INCLUSIVE caller window — the denominator
  //   returnedDates    dates that actually carried a candle
  //   attribution      per-requested-date calendar row lookup
  //   tradedSession    confirmation that a session actually traded
  //
  // The previous implementation attributed `[reqFrom, reqTo]` whenever no candles came
  // back, so a three-date window was silently reduced to its two endpoints and the
  // interior date was NEVER evaluated. With the 2026-12-02..04 window and an empty
  // series that dropped 2026-12-03 entirely — the window reported as covered while a
  // third of it was never looked at. The window is now enumerated, unconditionally.
  const requestedDates = enumerateInclusiveDates(reqFrom, reqTo);
  const attribution = attributeDates(calendar, nseCoverage, requestedDates, calendar.days ?? []);
  const unattributed = attribution.filter((a) => a.attribution === 'UNATTRIBUTED').length;

  // Requested vs returned is a REPORTING distinction, not an attribution input.
  const undatedCandles = candles.filter((c) => exchangeLocalDate(c.candleStart) === null).length;
  const returnedInWindow = requestedDates.filter((d) => returnedDates.includes(d));
  const missingFromResponse = requestedDates.filter((d) => !returnedDates.includes(d));
  const returnedOutsideWindow = returnedDates.filter((d) => !requestedDates.includes(d));

  checks.push(
    makeCheck(
      'VL-CAL-01',
      'Every requested date attributed from explicit calendar rows',
      unattributed === 0 ? STATUS.PASS : STATUS.FAIL,
      unattributed === 0
        ? `all ${attribution.length} requested date(s) attributed to explicit NSE rows ` +
          `(${requestedDates[0]}..${requestedDates[requestedDates.length - 1]}; coverage to ${nseCoverage?.endDate})`
        : `${unattributed}/${attribution.length} requested date(s) UNATTRIBUTED — no explicit OPEN row covers them ` +
          `(coverage ends ${nseCoverage?.endDate})`
    )
  );

  checks.push(
    makeCheck(
      'VL-CAL-03',
      'Attribution window is the complete inclusive caller range',
      requestedDates.length > 0 && requestedDates[0] === reqFrom && requestedDates.at(-1) === reqTo
        ? STATUS.PASS
        : STATUS.FAIL,
      requestedDates.length > 0
        ? `${requestedDates.length} date(s) enumerated from ${reqFrom}..${reqTo} inclusive: ${requestedDates.join(', ')}`
        : `no enumerable caller window (callerFromDate=${reqFrom}, callerToDate=${reqTo})`
    )
  );

  // Deliberately INFO, and deliberately does NOT feed the attribution verdict: a date
  // missing from the response is a wire observation, not a calendar fact.
  checks.push(
    makeCheck(
      'VL-CAL-04',
      'Requested, returned and attributable dates are reported separately',
      STATUS.INFO,
      `requested ${requestedDates.length} (${requestedDates.join(', ') || 'none'}); ` +
        `returned ${returnedDates.length} (${returnedDates.join(', ') || 'none'}); ` +
        `returned within window ${returnedInWindow.length}; ` +
        `requested but not returned: ${missingFromResponse.join(', ') || 'none'}` +
        (undatedCandles > 0 ? `; ${undatedCandles} candle(s) carried no parseable timestamp` : '') +
        (returnedOutsideWindow.length > 0
          ? `; WARNING returned outside window: ${returnedOutsideWindow.join(', ')}`
          : '')
    )
  );

  checks.push(
    makeCheck(
      'VL-CAL-02',
      'Calendar attribution is reported separately from vendor wire validity',
      STATUS.PASS,
      'A wire pass does not make a date attributable, and an attributable date does not make the vendor response valid. ' +
        'Neither establishes trading-session completeness of the returned series.'
    )
  );

  // Forward-graded dates are attributable but not yet confirmed as traded sessions.
  const forwardOnly = attribution.filter((a) => a.attribution === 'ATTRIBUTED_OPEN_FORWARD_SESSION');
  if (attribution.length > 0) {
    checks.push(
      makeCheck(
        'VL-CAL-05',
        'Forward-session dates flagged as not yet re-confirmed',
        forwardOnly.length === 0 ? STATUS.PASS : STATUS.INFO,
        forwardOnly.length === 0
          ? 'no requested date relies on a forward-session grade'
          : `${forwardOnly.length} date(s) rest on a forward-session grade (${forwardOnly.map((d) => d.date).join(', ')}); ` +
            'the scheduled session is attributed, but a traded session requires post-session re-confirmation against dated NSE reports'
      )
    );
  }

  // ── semantic status: kept STRICTLY separate from wire classification ──────
  //
  // `classification` answers "what did the wire do?" and nothing more. A response can be
  // a perfectly well-formed SUCCESS envelope while its candle VALUES are internally
  // inconsistent, and reporting only `classification: SUCCESS` for that case reads as
  // approval of data the checks actually rejected. So the semantic outcome gets its own
  // field and its own vocabulary, and `overallStatus` combines both so no single word
  // can be quoted out of context.
  const SEMANTIC_CHECKS = ['VL-STR-05', 'VL-STR-06'];
  const semanticChecks = checks.filter((c) => SEMANTIC_CHECKS.includes(c.id));
  const semanticFailures = semanticChecks.filter((c) => c.status === STATUS.FAIL).map((c) => c.id);

  const semanticStatus = resolveSemanticStatus(classification, semanticChecks.length, semanticFailures.length);

  checks.push(
    makeCheck(
      'VL-SEM-01',
      'Wire classification is not presented as a data-quality verdict',
      STATUS.PASS,
      `classification=${classification} (what the wire did) / semanticStatus=${semanticStatus} ` +
        `(whether the returned values survived validation)` +
        (semanticFailures.length > 0
          ? `; failed semantic checks: ${semanticFailures.join(', ')} — this observation is NOT clean`
          : '')
    )
  );

  // Computed AFTER VL-SEM-01 so the counts include every check the record carries.
  const summary = summariseChecks(checks);

  // Derived from the finished summary, so the aggregate cannot contradict the checks.
  const overallStatus = resolveOverallStatus(classification, semanticStatus, summary);

  return {
    schemaVersion: 1,
    recordId: 'DHAN-W17-E4-VALIDATION',
    generatedAtUtc: new Date().toISOString(),
    observationPath: obsPath,
    observationId: obs.observationId ?? null,
    repositoryHead: obs.repositoryHead ?? null,
    interval,
    /**
     * WHAT THE WIRE DID. Deliberately not a data-quality verdict — read it together with
     * `semanticStatus`. `SUCCESS` here means the request/response contract held and
     * candles were returned; it says nothing about whether those candles are sound.
     */
    classification,
    /**
     * WHETHER THE RETURNED VALUES SURVIVED VALIDATION, on its own vocabulary.
     * `DEGRADED` is the important one: a wire SUCCESS whose candle content failed
     * validation. It is not a pass and must never be quoted as one.
     */
    semanticStatus,
    semanticFailures,
    overallStatus,
    /**
     * True only when the two axes agree. False means `classification` alone would be
     * misleading for this record, which is exactly when a reader must look at both.
     */
    consistentWithClassification:
      (classification === 'SUCCESS' && semanticStatus === 'PASS') ||
      (classification !== 'SUCCESS' && semanticStatus !== 'DEGRADED'),
    wireValidation: {
      verdict: summary.verdict,
      pass: summary.pass,
      fail: summary.fail,
      blocked: summary.blocked,
    },
    // The raw exchange is reported as its OWN artifact, not folded into the observation.
    // `correlationId` is echoed at top level so the join key is visible without descending
    // into either artifact.
    correlationId,
    rawVendorEvidence: rawEvidence,
    calendarAttribution: {
      status:
        unattributed === attribution.length
          ? 'UNATTRIBUTED'
          : unattributed > 0
            ? 'PARTIALLY_ATTRIBUTED'
            : 'ATTRIBUTED',
      calendarPath: PATHS.calendar,
      calendarVersion: calendarDocument.version,
      coverage: nseCoverage ?? null,
      dates: attribution,
      confirmsScheduledSessions: attribution.some((a) => a.confirmsScheduledSession === true),
      confirmsTradedSessions: attribution.length > 0 && attribution.every((a) => a.confirmsTradedSession === true),
      claimsTradingSessionCompleteness: false,
    },
    qualification: {
      vendorStatus: 'NOT_VENDOR_QUALIFIED',
      note:
        'Wire validation and calendar attribution are independent axes. A wire-level PASS does not qualify W-17 on its own, ' +
        'and attributable dates do not convert a failed or unobserved wire path into a qualified one. Qualification requires ' +
        'both an observed, contract-conforming response AND dates attributable to explicit calendar rows that are confirmed ' +
        'as traded sessions.',
    },
    summary,
    checks,
  };
}

function main() {
  const paths = [];
  if (args.has('all')) {
    const dir = PATHS.observationsDir;
    if (existsSync(dir)) {
      for (const f of readdirSync(dir).filter((x) => x.startsWith('observation-') && x.endsWith('.json') && x !== 'observation-latest.json')) {
        paths.push(join(dir, f));
      }
    }
  } else {
    const explicit = args.get('observation');
    paths.push(explicit ? resolve(explicit) : join(PATHS.observationsDir, 'observation-latest.json'));
  }

  if (paths.length === 0) {
    console.error('[w17-validate] no observation artifacts found. Run w17-execute.mjs --execute first.');
    process.exit(2);
  }

  const outDir = args.get('out') ? resolve(args.get('out')) : PATHS.validationDir;
  ensureDir(outDir);
  let worst = 0;

  for (const p of paths) {
    if (!existsSync(p)) {
      console.error(`[w17-validate] missing observation: ${p}`);
      process.exit(2);
    }
    const record = validateObservation(p);
    if (!JSON_ONLY) {
      printChecks(`W-17 VALIDATION — ${basename(p)}`, record.checks);
      console.log(`  classification: ${record.classification}   (what the wire did)`);
      console.log(`  semantic:       ${record.semanticStatus}   (whether the returned values survived validation)`);
      if (record.semanticFailures.length > 0) {
        console.log(`  failed checks:  ${record.semanticFailures.join(', ')} — NOT a clean observation`);
      }
      console.log(`  overall:        ${record.overallStatus}`);
      console.log(`  attribution:    ${record.calendarAttribution.status}`);
    }
    const stamp = record.generatedAtUtc.replace(/[:.]/g, '-');
    const written = writeArtifact(join(outDir, `validation-${basename(p, '.json')}-${stamp}.json`), record, {
      force: FORCE,
      label: 'validation record',
    });
    if (!JSON_ONLY) console.log(`  artifact: ${written.path}\n`);
    if (record.summary.fail > 0) worst = 1;
  }

  process.exitCode = worst;
}

// Only run when invoked directly: importing this module from the regression tests must
// expose the pure helpers without re-running a validation.
const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  try {
    main();
  } catch (err) {
    console.error(`[w17-validate] FATAL: ${err?.message ?? err}`);
    process.exit(2);
  }
}

export {
  EXCHANGE_TIMEZONE,
  attributeDates,
  enumerateInclusiveDates,
  exchangeLocalDate,
  resolveOverallStatus,
  resolveSemanticStatus,
  validateObservation,
  // Exported so the regression tests can exercise the REAL canonicalization across a
  // serialization boundary. A test that re-implements this function proves nothing about
  // the digest the validator actually computes.
  contentDigest as contentDigestForTest,
};
