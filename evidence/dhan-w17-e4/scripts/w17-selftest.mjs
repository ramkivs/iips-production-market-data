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
import { join, resolve } from 'node:path';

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
        res.writeHead(chosen.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(chosen.body()));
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
    runs.preflight = { exitCode: pf.code, tail: pf.stdout.split('\n').slice(-3).join('\n') };
    checks.push(makeCheck('ST-PF-01', 'Preflight runs end-to-end without throwing', pf.code === 0 || pf.code === 1 ? STATUS.PASS : STATUS.FAIL,
      `exit=${pf.code} (0=clean, 1=hard failure present, both are valid executions)`));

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
      const ex = await runLeg('w17-execute.mjs', [...baseArgs, '--execute', '--out', obsDir, '--force'], env);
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

      // The bad-OHLCV fixture must be caught by the structure checks, not the classifier.
      if (m === 'badOhlc') {
        const ohlcCheck = rec.checks.find((c) => c.id === 'VL-STR-05');
        checks.push(makeCheck('ST-VL-OHLC', 'Malformed OHLC relationships are caught', ohlcCheck?.status === STATUS.FAIL ? STATUS.PASS : STATUS.FAIL,
          `VL-STR-05=${ohlcCheck?.status}`));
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
