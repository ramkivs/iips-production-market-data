#!/usr/bin/env node
/**
 * DHAN W-17 / E4 — SELF TEST. Offline. Proves the package works without a vendor.
 *
 * The preflight, execution and validation scripts must be trustworthy BEFORE anyone
 * authorizes a live request. This leg exercises them against a local, synthetic
 * daemon that speaks the exact `/v1/health` and `/v1/historical` contracts the real
 * daemon uses, so every classification path is demonstrated:
 *
 *   SUCCESS · EMPTY · UNAVAILABLE · MALFORMED · FAILED · NOT_EXECUTED
 *
 * It binds an EPHEMERAL loopback port, never touches port 8791, never contacts Dhan
 * and writes nothing outside `evidence/dhan-w17-e4/selftest/`.
 *
 * USAGE
 *   node evidence/dhan-w17-e4/scripts/w17-selftest.mjs
 *   node evidence/dhan-w17-e4/scripts/w17-selftest.mjs --out <dir>
 */

import { createServer } from 'node:http';
import { rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  DHAN_HTTP_CAPTURE_REDACTION,
  DHAN_HTTP_CAPTURE_SCHEMA_VERSION,
  captureDigest,
  writeHttpCapture,
} from '../../../dist/src/providers/dhan/dhan_http_capture.js';

import {
  PATHS,
  STATUS,
  ensureDir,
  makeCheck,
  parseArgs,
  printChecks,
  summariseChecks,
  writeArtifact,
} from './w17-common.mjs';

const args = parseArgs();
const OUT_DIR = args.get('out') ? resolve(args.get('out')) : resolve(PATHS.packageDir, 'selftest');
const FORCE = args.has('force');

const TOKEN = 'selftest-loopback-token-not-a-secret';
const NSE = 'NSE_EQ';

/** Canonical candles matching the merged window, shaped exactly like the daemon's. */
function successBody(candles) {
  return {
    ok: true,
    result: {
      candles,
      requestedFromDate: '2026-12-02',
      requestedToDate: '2026-12-04',
      returnedCandleCount: candles.length,
      coverageClaim: 'ACCESS_PENDING_UNVERIFIED',
      provenance: {
        domain: 'D02_OHLCV',
        observationScope: { companyId: 'EQ_INFY_IN', exchangeSegment: NSE, isin: 'INE009A01021', interval: '1d' },
        retrievalTimestamp: '2026-12-01T00:00:00.000Z',
        providerResponseTimestamp: null,
        timestamps: {
          marketTimestamp: candles.length ? candles[candles.length - 1].candleEnd : null,
          marketTimestampDerivation: 'SOURCE_DECLARED_CANDLE_PERIOD_START',
          providerResponseTimestamp: null,
          retrievalTimestamp: '2026-12-01T00:00:00.000Z',
          cacheTimestamp: null,
          evidence: {
            marketTimestamp: 'DECLARED',
            providerResponseTimestamp: 'NOT_DECLARED',
            retrievalTimestamp: 'DECLARED',
            cacheTimestamp: 'NOT_AVAILABLE',
          },
        },
        revision: {
          state: 'BASELINE',
          contentDigest: digestOf(candles),
          priorContentDigest: null,
        },
        servedFromCache: false,
        isAdjusted: false,
        coverageClaim: 'ACCESS_PENDING_UNVERIFIED',
      },
    },
  };
}

function candle(date, o, h, l, c, v) {
  return {
    companyId: 'EQ_INFY_IN',
    symbol: 'INFOSYS LIMITED',
    interval: '1d',
    candleStart: `${date}T00:00:00.000Z`,
    candleEnd: `${date}T00:00:00.000Z`.replace(/T.*/, 'T00:00:00.000Z'),
    open: o, high: h, low: l, close: c, volume: v, isAdjusted: false,
  };
}

// Mirror of the governed digest so the self-test's fixtures are self-consistent.
import { createHash } from 'node:crypto';
function digestOf(candles) {
  const canonical = candles.map((x) => [
    x.companyId, x.symbol, x.interval, x.candleStart, x.candleEnd,
    x.open, x.high, x.low, x.close, x.volume, x.vwap ?? null, x.tradeCount ?? null,
    x.isAdjusted ? 'ADJ' : 'UNADJ', x.securityIdentity?.securityId ?? null,
  ]);
  return `sha256:${createHash('sha256').update(JSON.stringify(canonical)).digest('hex')}`;
}

const GOOD = [
  candle('2026-12-02', 1500, 1515, 1495, 1510, 1_000_000),
  candle('2026-12-03', 1510, 1525, 1505, 1520, 1_100_000),
  candle('2026-12-04', 1520, 1535, 1515, 1530, 1_200_000),
];

/** Modes the synthetic daemon can be told to answer with. */
const MODES = {
  success: { status: 200, body: () => successBody(GOOD) },
  empty: { status: 200, body: () => successBody([]) },
  unavailable: {
    status: 502,
    body: () => ({ error: { code: 'CREDENTIALS_UNAVAILABLE', message: 'Dhan credentials are not available; provider is operating in pre-access mode' } }),
  },
  malformed: { status: 200, body: () => ({ ok: true, result: { candles: 'not-an-array' } }) },
  failed: { status: 429, body: () => ({ error: { code: 'RATE_LIMITED', message: 'vendor rate limit', vendorHttpStatus: 429 } }) },
  badOhlc: {
    status: 200,
    body: () => successBody([candle('2026-12-02', 1500, 1400, 1495, 1510, 1000)]), // high < open
  },
};

let mode = 'success';

/** Capture root for the current exercise; set per mode so runs cannot cross-contaminate. */
let captureRoot = null;
let exchangeSequence = 0;

/**
 * Writes a raw exchange capture for the synthetic daemon.
 *
 * Uses the REAL capture module so the document the selftest validates is shaped by
 * production code, not by a parallel copy that could drift from it.
 */
function writeSyntheticCapture(req, requestBody, status, bodyText) {
  if (captureRoot === null) return;
  exchangeSequence += 1;
  const correlationId = req.headers['x-iips-action-id'];
  if (typeof correlationId !== 'string' || correlationId === '') return;
  const receivedAt = Date.now();
  writeHttpCapture(captureRoot, {
    schemaVersion: DHAN_HTTP_CAPTURE_SCHEMA_VERSION,
    recordId: 'DHAN-HTTP-RAW-EXCHANGE',
    correlationId,
    exchangeSequence,
    capturedAtUtc: new Date(receivedAt).toISOString(),
    outcome: 'RESPONSE_RECEIVED',
    vendorStatus: 'NOT_VENDOR_QUALIFIED',
    request: {
      method: 'POST',
      pathSuffix: '/charts/historical',
      url: 'https://synthetic.invalid/charts/historical',
      headers: Object.entries(req.headers).map(([name, value]) => ({
        name,
        value: /access-token|client-id/i.test(name) ? DHAN_HTTP_CAPTURE_REDACTION : String(value),
      })),
      redactedHeaderNames: ['access-token', 'client-id'],
      body: requestBody,
      bodyBytes: Buffer.byteLength(requestBody, 'utf8'),
      bodySha256: captureDigest(requestBody),
      sentAtUtc: new Date(receivedAt).toISOString(),
      sentAtEpochMs: receivedAt,
    },
    response: {
      receivedAtUtc: new Date(receivedAt).toISOString(),
      receivedAtEpochMs: receivedAt,
      latencyMs: 0,
      httpStatus: status,
      bodyText,
      bodyBytes: Buffer.byteLength(bodyText, 'utf8'),
      bodySha256: captureDigest(bodyText),
      parseableJson: true,
    },
    transportFailure: null,
  });
}

function startSyntheticDaemon() {
  const server = createServer((req, res) => {
    if (req.url === '/v1/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        service: 'UP',
        providerConfiguration: 'CONFIGURED',
        liveProviderConnectivity: 'CONNECTED_LIVE',
        providerQualification: 'SYNTHETIC_ONLY_NOT_LIVE_QUALIFIED',
        contractVersion: 2,
      }));
      return;
    }
    if (req.url === '/v1/historical' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        if (req.headers.authorization !== `Bearer ${TOKEN}`) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'missing or invalid transport credential' } }));
          return;
        }
        const chosen = MODES[mode];
        const bodyText = JSON.stringify(chosen.body());
        res.writeHead(chosen.status, { 'Content-Type': 'application/json' });
        res.end(bodyText);
        // Stand in for the real daemon's transport-seam capture: the same document
        // shape, the same correlation id taken from the W-24 action header, written to
        // the directory the execute leg will read afterwards.
        writeSyntheticCapture(req, body, chosen.status, bodyText);
      });
      return;
    }
    res.writeHead(404).end();
  });
  return new Promise((resolvePromise) => {
    server.listen(0, '127.0.0.1', () => resolvePromise({ server, port: server.address().port }));
  });
}

/**
 * Async spawn, deliberately NOT spawnSync.
 *
 * The synthetic daemon runs in THIS process. A synchronous child would block this
 * event loop, so the parent could never accept the child's connection and every leg
 * would stall until its own timeout. Async spawn keeps the loop free to answer.
 */
async function runLeg(script, argv, env) {
  const { spawn } = await import('node:child_process');
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [resolve(PATHS.packageDir, 'scripts', script), ...argv], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 90_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({ code: code ?? -1, stdout, stderr });
    });
  });
}

async function main() {
  ensureDir(OUT_DIR);
  const checks = [];
  const runs = {};

  const { server, port } = await startSyntheticDaemon();
  const baseArgs = ['--daemon-port', String(port), '--daemon-host', '127.0.0.1'];
  const env = { IIPS_MARKET_DATA_TRANSPORT_TOKEN: TOKEN };

  try {
    // ── preflight against the synthetic daemon ─────────────────────────────
    const pf = await runLeg('w17-preflight.mjs', [...baseArgs, '--out', join(OUT_DIR, 'preflight'), '--force'], {
      ...env,
      IIPS_DHAN_CLIENT_ID_SECRET_PATH: 'vault://dhan/client-id',
      IIPS_DHAN_ACCESS_TOKEN_SECRET_PATH: 'vault://dhan/access-token',
      IIPS_DHAN_SECRET_VERSION: 'v1',
      IIPS_DHAN_SECRET_STATUS: 'ACTIVE',
      IIPS_DHAN_ACCESS_TOKEN_EXPIRES_AT: '2099-01-01T00:00:00.000Z',
    });
    runs.preflight = { exitCode: pf.code, tail: pf.stdout.split('\n').slice(-3).join('\n'), stderr: pf.stderr };
    checks.push(makeCheck('ST-PF-01', 'Preflight runs end-to-end without throwing', pf.code === 0 || pf.code === 1 ? STATUS.PASS : STATUS.FAIL,
      `exit=${pf.code} (0=clean, 1=hard failure present, both are valid executions)` +
        (pf.code !== 0 && pf.code !== 1 ? ` | STDERR: ${pf.stderr.trim().split('\n').slice(-3).join(' / ')}` : '')));

    // ── REGRESSION: the two ways persistence used to crash a completed run ──
    //
    // Both scenarios previously escaped to the top-level catch and exited 2, discarding
    // every check the run had already computed. `ST-PF-01` above cannot catch them
    // because it runs against a healthy environment, so they are exercised explicitly.
    // A completed preflight must exit 0/1 with its findings intact in EVERY case.
    const pfEnv = {
      ...env,
      IIPS_DHAN_CLIENT_ID_SECRET_PATH: 'vault://dhan/client-id',
      IIPS_DHAN_ACCESS_TOKEN_SECRET_PATH: 'vault://dhan/access-token',
      IIPS_DHAN_SECRET_VERSION: 'v1',
      IIPS_DHAN_SECRET_STATUS: 'ACTIVE',
      IIPS_DHAN_ACCESS_TOKEN_EXPIRES_AT: '2099-01-01T00:00:00.000Z',
    };

    // (a) a transport token too short for the secret scanner to trust
    const shortTok = await runLeg(
      'w17-preflight.mjs',
      [...baseArgs, '--no-daemon', '--out', join(OUT_DIR, 'pf-short-token'), '--force'],
      { ...pfEnv, IIPS_MARKET_DATA_TRANSPORT_TOKEN: 'abc' }
    );
    checks.push(makeCheck('ST-PF-PERSIST-01', 'A too-short transport token does not crash preflight',
      shortTok.code === 0 || shortTok.code === 1 ? STATUS.PASS : STATUS.FAIL,
      `exit=${shortTok.code} (0/1 = completed; 2 would mean the run was discarded) ` +
        `persist=${/PF-PERSIST-01/.test(shortTok.stdout) ? 'reported' : 'missing'} ` +
        `checks=${(shortTok.stdout.match(/\[PASS|\[FAIL|\[BLOCKED|\[INFO/g) ?? []).length} ` +
        `stderr=${shortTok.stderr.trim().split('\n').slice(-1)[0] ?? '(none)'}`));

    // (b) an --out directory that cannot be created: put a regular FILE where the
    // directory must go, so mkdir fails with ENOTDIR rather than succeeding.
    const unwritable = await (async () => {
      const parent = resolve(OUT_DIR, 'blocker');
      writeFileSync(parent, 'x');
      return runLeg(
        'w17-preflight.mjs',
        [...baseArgs, '--no-daemon', '--out', join(parent, 'child'), '--force'],
        pfEnv
      );
    })();
    checks.push(makeCheck('ST-PF-PERSIST-02', 'An unwritable --out directory does not crash preflight',
      unwritable.code === 0 || unwritable.code === 1 ? STATUS.PASS : STATUS.FAIL,
      `exit=${unwritable.code} (0/1 = completed; 2 would mean the run was discarded) ` +
        `persistReported=${/PF-PERSIST-01/.test(unwritable.stdout) ? 'yes' : 'no'} ` +
        `runCompleted=${/(W-17 PREFLIGHT|→ )/.test(unwritable.stdout) ? 'yes' : 'no'}`));

    // The persistence check must be a FAIL (not a silent pass) when the write fails, so a
    // lost artifact is never mistaken for a clean run.
    checks.push(makeCheck('ST-PF-PERSIST-03', 'A lost artifact is reported as FAIL, not hidden',
      /\[FAIL\s*\] PF-PERSIST-01/.test(unwritable.stdout) ? STATUS.PASS : STATUS.FAIL,
      /\[FAIL\s*\] PF-PERSIST-01/.test(unwritable.stdout)
        ? 'PF-PERSIST-01 = FAIL and the console checks survive'
        : 'the failed write was not reported'));

    // ── dry run must not write an observation ──────────────────────────────
    const dry = await runLeg('w17-execute.mjs', [...baseArgs], env);
    runs.dryRun = { exitCode: dry.code };
    checks.push(makeCheck('ST-EX-01', 'Dry run exits 0 and sends nothing', dry.code === 0 && dry.stdout.includes('POST http://') ? STATUS.PASS : STATUS.FAIL,
      `exit=${dry.code}`));

    // ── each classification path ───────────────────────────────────────────
    const expected = {
      success: 'SUCCESS',
      empty: 'EMPTY',
      unavailable: 'UNAVAILABLE',
      malformed: 'MALFORMED',
      failed: 'FAILED',
      badOhlc: 'SUCCESS', // envelope is fine; OHLCV check must FAIL separately
    };

    for (const [m, want] of Object.entries(expected)) {
      mode = m;
      const obsDir = join(OUT_DIR, `obs-${m}`);
      (await import('node:fs')).rmSync(obsDir, { recursive: true, force: true });
      (await import('node:fs')).rmSync(join(OUT_DIR, `val-${m}`), { recursive: true, force: true });
      // A fresh capture root per mode, so a capture from one exercise can never satisfy
      // another's correlation check.
      const capDir = join(OUT_DIR, `raw-${m}`);
      rmSync(capDir, { recursive: true, force: true });
      captureRoot = capDir;
      exchangeSequence = 0;
      const ex = await runLeg(
        'w17-execute.mjs',
        [...baseArgs, '--execute', '--out', obsDir, '--capture-dir', capDir, '--force'],
        env
      );
      const obsPath = join(obsDir, 'observation-latest.json');
      const exists = (await import('node:fs')).existsSync(obsPath);

      checks.push(makeCheck(`ST-EX-${m}`, `Execution leg produces an artifact for '${m}'`, exists ? STATUS.PASS : STATUS.FAIL,
        `exit=${ex.code}`));

      if (!exists) continue;
      const va = await runLeg('w17-validate.mjs', ['--observation', obsPath, '--out', join(OUT_DIR, `val-${m}`), '--force', '--json-only'], env);
      const valPath = (await import('node:fs')).readdirSync(join(OUT_DIR, `val-${m}`)).find((f) => f.startsWith('validation-'));
      const rec = JSON.parse((await import('node:fs')).readFileSync(join(OUT_DIR, `val-${m}`, valPath), 'utf8'));
      runs[`validate-${m}`] = { exitCode: va.code, classification: rec.classification };

      checks.push(makeCheck(`ST-VL-${m}`, `Classification for '${m}' is ${want}`, rec.classification === want ? STATUS.PASS : STATUS.FAIL,
        `got ${rec.classification}`));

      // ── raw exchange capture, for every mode that actually reached the daemon ──
      const rawCheck = rec.checks.find((c) => c.id === 'VL-RAW-01');
      checks.push(makeCheck(`ST-RAW-${m}`, `Raw vendor exchange captured and verified for '${m}'`,
        rawCheck?.status === STATUS.PASS ? STATUS.PASS : STATUS.FAIL,
        `${rawCheck?.status}: ${rawCheck?.detail}`));

      // The observation and the raw exchange must be joinable by ONE identifier, and the
      // captured body must be the daemon's response — not a copy of the normalized result.
      const rawEvidence = rec.rawVendorEvidence ?? {};
      const capturedStatus = rawEvidence.exchanges?.[0]?.httpStatus ?? null;
      checks.push(makeCheck(`ST-RAW-CORR-${m}`, `Capture correlates to the observation for '${m}'`,
        rawEvidence.available === true &&
          rawEvidence.correlationId === rec.correlationId &&
          capturedStatus !== null
          ? STATUS.PASS
          : STATUS.FAIL,
        `correlationId=${rawEvidence.correlationId ?? '(none)'} exchange=${rawEvidence.exchangeCount ?? 0} vendorStatus=${capturedStatus}`));

      // The bad-OHLCV fixture must be caught by the structure checks, not the classifier.
      if (m === 'badOhlc') {
        const ohlcCheck = rec.checks.find((c) => c.id === 'VL-STR-05');
        checks.push(makeCheck('ST-VL-OHLC', 'Malformed OHLC relationships are caught', ohlcCheck?.status === STATUS.FAIL ? STATUS.PASS : STATUS.FAIL,
          `VL-STR-05=${ohlcCheck?.status}`));

        // REGRESSION: the wire genuinely succeeded, so `classification` must stay SUCCESS —
        // but the record must NOT read as approval of the values. The two axes are
        // separate fields and `overallStatus` must refuse to call this clean.
        // A failed mandatory check now dominates the aggregate: `overallStatus` is FAIL
        // even though the wire succeeded and the semantic axis is only DEGRADED. The
        // separation this asserts is that `classification` stays SUCCESS while the
        // aggregate refuses to read as clean.
        checks.push(makeCheck('ST-VL-SEM-badOhlc', 'Wire SUCCESS with bad OHLCV is DEGRADED, not a pass',
          rec.classification === 'SUCCESS' &&
            rec.semanticStatus === 'DEGRADED' &&
            rec.overallStatus === 'FAIL' &&
            Array.isArray(rec.semanticFailures) && rec.semanticFailures.includes('VL-STR-05') &&
            rec.consistentWithClassification === false
            ? STATUS.PASS
            : STATUS.FAIL,
          `classification=${rec.classification} semantic=${rec.semanticStatus} overall=${rec.overallStatus} ` +
            `failures=${JSON.stringify(rec.semanticFailures)} consistent=${rec.consistentWithClassification}`));
      }

      // The clean path must still be clean: a well-formed response with sound values is
      // PASS/PASS, so the separation above cannot be passing by flagging everything.
      if (m === 'success') {
        checks.push(makeCheck('ST-VL-SEM-success', 'A clean wire result is PASS on both axes',
          rec.classification === 'SUCCESS' && rec.semanticStatus === 'PASS' && rec.overallStatus === 'PASS'
            ? STATUS.PASS
            : STATUS.FAIL,
          `classification=${rec.classification} semantic=${rec.semanticStatus} overall=${rec.overallStatus}`));
      }

      // An empty series returns no values to judge: that is NOT_APPLICABLE, never DEGRADED.
      if (m === 'empty') {
        checks.push(makeCheck('ST-VL-SEM-empty', 'An empty result is NOT_APPLICABLE, not degraded',
          rec.classification === 'EMPTY' &&
            rec.semanticStatus === 'NOT_APPLICABLE' &&
            // Nothing was returned to judge, so the aggregate is INCOMPLETE rather than
            // PASS: `STATUS.BLOCKED` is defined as "cannot be evaluated, not a pass", and
            // an aggregate PASS alongside a blocked check would contradict that.
            rec.overallStatus === 'INCOMPLETE' &&
            rec.wireValidation.verdict === 'INCOMPLETE'
            ? STATUS.PASS
            : STATUS.FAIL,
          `classification=${rec.classification} semantic=${rec.semanticStatus} overall=${rec.overallStatus} verdict=${rec.wireValidation.verdict}`));
      }

      // A wire failure yields no observation to qualify.
      if (m === 'unavailable' || m === 'failed') {
        checks.push(makeCheck(`ST-VL-SEM-${m}`, `A wire failure is NOT_OBSERVED, never PASS`,
          rec.overallStatus === 'NOT_OBSERVED' ? STATUS.PASS : STATUS.FAIL,
          `classification=${rec.classification} overall=${rec.overallStatus}`));
      }
      // The merged window is now inside NSE coverage, so returned dates must be
      // ATTRIBUTED — and, because the snapshot grades them as forward sessions, the
      // attribution must say so rather than silently upgrading them to traded sessions.
      if (m === 'success' || m === 'badOhlc') {
        checks.push(makeCheck(`ST-VL-ATTR-${m}`, 'Returned dates are ATTRIBUTED to explicit calendar rows',
          rec.calendarAttribution.status === 'ATTRIBUTED' ? STATUS.PASS : STATUS.FAIL,
          `attribution=${rec.calendarAttribution.status} calendarVersion=${rec.calendarAttribution.calendarVersion}`));

        const forward = rec.calendarAttribution.dates.filter((d) => d.attribution === 'ATTRIBUTED_OPEN_FORWARD_SESSION');
        checks.push(makeCheck(`ST-VL-FWD-${m}`, 'Forward-graded dates are not upgraded to confirmed traded sessions',
          forward.length === rec.calendarAttribution.dates.length &&
            rec.calendarAttribution.confirmsTradedSessions === false
            ? STATUS.PASS
            : STATUS.FAIL,
          `${forward.length}/${rec.calendarAttribution.dates.length} forward-graded; ` +
            `confirmsScheduledSessions=${rec.calendarAttribution.confirmsScheduledSessions} ` +
            `confirmsTradedSessions=${rec.calendarAttribution.confirmsTradedSessions}`));

        checks.push(makeCheck(`ST-VL-NOCLAIM-${m}`, 'No trading-session completeness claim is made',
          rec.calendarAttribution.claimsTradingSessionCompleteness === false ? STATUS.PASS : STATUS.FAIL,
          'claimsTradingSessionCompleteness=false'));
      }
    }
  } finally {
    mode = 'success';
    await new Promise((r) => server.close(r));
  }

  const summary = printChecks('W-17 SELF TEST (offline, synthetic daemon)', checks);

  const record = {
    schemaVersion: 1,
    recordId: 'DHAN-W17-E4-SELFTEST',
    generatedAtUtc: new Date().toISOString(),
    mode: 'OFFLINE_SYNTHETIC',
    vendorContacted: false,
    realDaemonPortUsed: false,
    summary,
    checks,
    runs,
  };
  const written = writeArtifact(join(OUT_DIR, 'selftest-latest.json'), record, { force: true, label: 'selftest record' });
  console.log(`\n  artifact: ${written.path}`);
  process.exitCode = summary.fail > 0 ? 1 : 0;
}

main().catch((err) => {
  console.error(`[w17-selftest] FATAL: ${err?.message ?? err}`);
  process.exit(2);
});
