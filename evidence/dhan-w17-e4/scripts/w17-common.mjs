/**
 * DHAN W-17 / E4 — shared helpers for the historical wire-observation package.
 *
 * Ordinary module, imported by the preflight / execute / validate / selftest legs.
 * It never opens a network connection, never reads a credential value and never
 * writes outside `evidence/dhan-w17-e4/`.
 *
 * SECURITY POSTURE
 *   The only secret in play is IIPS_MARKET_DATA_TRANSPORT_TOKEN (the loopback bearer).
 *   This module exposes its PRESENCE, never its VALUE. Every artifact written by this
 *   package is passed through `assertNoSecretMaterial` before it is persisted, and the
 *   process refuses to write an artifact that contains the token.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ── repository + package locations ────────────────────────────────────────────

/** `<repo>/evidence/dhan-w17-e4/scripts` → repo root. */
export const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const PACKAGE_DIR = resolve(SCRIPT_DIR, '..');
export const REPO_ROOT = resolve(PACKAGE_DIR, '..', '..');

/**
 * Resolves the newest authoritative IPD equity calendar snapshot on disk.
 *
 * Snapshots are `<base>.v<YYYY-MM-DD>.<n>.json`, so ordering is lexicographic on the
 * version segment, then numeric on the suffix — `2026-12-01.5` is newer than
 * `2026-11-27.4`, and a future `.10` sorts after `.5`. Fails closed when none exists.
 */
function resolveLatestCalendar() {
  const dir = resolve(REPO_ROOT, 'calendars');
  const candidates = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => /^ipd-equity-\d{4}\.v\d{4}-\d{2}-\d{2}\.\d+\.json$/.test(f))
        .map((f) => {
          const m = f.match(/^ipd-equity-\d{4}\.v(\d{4}-\d{2}-\d{2})\.(\d+)\.json$/);
          return { file: f, date: m[1], seq: Number(m[2]) };
        })
        .sort((a, b) => (a.date === b.date ? a.seq - b.seq : a.date.localeCompare(b.date)))
    : [];
  if (candidates.length === 0) {
    throw new Error(`[w17] no IPD equity calendar snapshot found in ${dir}`);
  }
  return resolve(dir, candidates[candidates.length - 1].file);
}

export const PATHS = Object.freeze({
  packageDir: PACKAGE_DIR,
  repoRoot: REPO_ROOT,
  requestManifest: resolve(PACKAGE_DIR, 'request-manifest.json'),
  targetIdentity: resolve(PACKAGE_DIR, 'target-identity.json'),
  /**
   * Calendar snapshot is resolved dynamically to the HIGHEST version present in
   * `calendars/`, rather than pinned to a literal filename. A pin silently rots the
   * moment a coverage extension lands — the preflight would then verify an obsolete
   * snapshot while the daemon loads a newer one. The resolved path is always echoed
   * into every artifact, so whichever snapshot was used is explicit and auditable.
   */
  calendar: resolveLatestCalendar(),
  p7Manifest: resolve(REPO_ROOT, 'evidence/dhan-p7/qualification-manifest.json'),
  daemonEntry: resolve(REPO_ROOT, 'dist/src/providers/dhan/dhan_local_daemon.js'),
  historicalDto: resolve(REPO_ROOT, 'dist/src/providers/dhan/dhan_historical_dto.js'),
  tradingCalendarModule: resolve(REPO_ROOT, 'dist/src/quality/trading_calendar.js'),
  provenanceModule: resolve(REPO_ROOT, 'dist/src/providers/dhan/dhan_historical_provenance.js'),
  preflightDir: resolve(PACKAGE_DIR, 'preflight'),
  observationsDir: resolve(PACKAGE_DIR, 'observations'),
  validationDir: resolve(PACKAGE_DIR, 'validation'),
  reportsDir: resolve(PACKAGE_DIR, 'reports'),
  /**
   * Raw vendor exchanges, written BY THE DAEMON at the transport seam. This is the
   * directory `IIPS_DHAN_HTTP_CAPTURE_PATH` must point at. Kept separate from
   * `observationsDir` because the two artifacts answer different questions: what the
   * vendor sent, versus what IPD made of it.
   */
  rawExchangeDir: resolve(PACKAGE_DIR, 'observations/raw-exchanges'),
});

/**
 * Environment variable naming the raw-capture directory.
 *
 * Declared here so the execute and validate legs agree on ONE name rather than each
 * carrying its own copy that can drift.
 */
export const HTTP_CAPTURE_ENV = 'IIPS_DHAN_HTTP_CAPTURE_PATH';

/** The transport bearer is read from the environment by NAME only. */
export const TRANSPORT_TOKEN_ENV = 'IIPS_MARKET_DATA_TRANSPORT_TOKEN';

export const DEFAULT_DAEMON_HOST = '127.0.0.1';
export const DEFAULT_DAEMON_PORT = 8791;

// ── module loading across platforms ───────────────────────────────────────────

/**
 * Loads an ES module from a FILESYSTEM path, portably.
 *
 * `import()` does not take paths — it takes URL specifiers. On POSIX an absolute path
 * such as `/repo/dist/x.js` happens to be parsed as a valid (if sloppy) relative URL, so
 * the mistake stays invisible. On Windows the same code is handed `H:\IIPS\dist\x.js`,
 * whose `H:` is read as a URL SCHEME and rejected outright:
 *
 *   ERR_UNSUPPORTED_ESM_URL_SCHEME: Only URLs with a scheme in: file, data, and node are
 *   supported by the default ESM loader. On Windows, absolute paths must be valid file://
 *   URLs. Received protocol 'h:'
 *
 * `pathToFileURL` is the documented conversion. It is a no-op in spirit on POSIX
 * (`/a/b` → `file:///a/b`) and correct on Windows (`H:\a` → `file:///H:/a`), including
 * percent-encoding spaces and non-ASCII characters in the checkout path.
 *
 * Accepts an already-formed `file:` URL unchanged so a caller that converted on its own
 * is not double-converted.
 */
export function toModuleSpecifier(pathOrUrl) {
  const value = String(pathOrUrl);
  if (value.startsWith('file:')) return value;
  if (value.startsWith('node:') || value.startsWith('data:')) return value;
  return pathToFileURL(value).href;
}

/** `import()` from a filesystem path. The only sanctioned way this package loads one. */
export function importFromPath(pathOrUrl) {
  return import(toModuleSpecifier(pathOrUrl));
}

/**
 * True when `value` would be rejected by the ESM loader as a bare Windows path.
 *
 * Exported so a regression test can assert the CLASSIFICATION rather than merely that
 * one happy path works: a drive letter in the first path segment is exactly what Node
 * misreads as a URL scheme.
 */
export function looksLikeWindowsPath(value) {
  return /^[A-Za-z]:[\\/]/.test(String(value));
}

// ── argument parsing ──────────────────────────────────────────────────────────

/**
 * Minimal `--flag` / `--key value` parser. Deliberately tiny: this is a
 * single-user local tool, not an application framework.
 */
export function parseArgs(argv = process.argv.slice(2)) {
  const flags = new Set();
  const values = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      values.set(key, next);
      i += 1;
    } else {
      flags.add(key);
    }
  }
  return { flags, values, has: (k) => flags.has(k), get: (k, d) => (values.has(k) ? values.get(k) : d) };
}

// ── secret hygiene ────────────────────────────────────────────────────────────

/** True when the environment carries a non-empty transport token. Never returns it. */
export function transportTokenPresent(env = process.env) {
  const v = env[TRANSPORT_TOKEN_ENV];
  return typeof v === 'string' && v.trim() !== '';
}

/**
 * Fails closed if `text` contains the live transport token. Called on every
 * artifact body immediately before it is written to disk.
 *
 * A short token cannot be searched for meaningfully without false positives, so
 * the guard requires the token to be at least 8 characters before it asserts.
 * Anything shorter is reported as "not scannable" rather than silently passing.
 */
export function assertNoSecretMaterial(text, { label = 'artifact', env = process.env } = {}) {
  const token = env[TRANSPORT_TOKEN_ENV];
  if (typeof token !== 'string' || token.trim() === '') return;
  if (token.length < 8) {
    throw new Error(
      `[w17] refusing to persist ${label}: the transport token is too short (<8 chars) to scan for reliably. ` +
        'Rotate to a longer token or write the artifact manually after inspection.'
    );
  }
  if (text.includes(token)) {
    throw new Error(`[w17] SECRET LEAK BLOCKED: ${label} contains the live transport token; nothing was written.`);
  }
}

/** Replaces any occurrence of known secret values with a fixed marker. */
export function redact(text, secrets = []) {
  let out = String(text);
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) out = out.split(secret).join('[REDACTED]');
  }
  return out;
}

// ── artifact io ───────────────────────────────────────────────────────────────

export function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * Writes an artifact after two guards: it must not contain the live token, and
 * (unless `--force`) it must not overwrite an existing file. Refusing to clobber
 * is what keeps one observation from silently destroying another.
 */
export function writeArtifact(path, body, { force = false, label = path, env = process.env } = {}) {
  const text = typeof body === 'string' ? body : `${JSON.stringify(body, null, 2)}\n`;
  assertNoSecretMaterial(text, { label, env });
  if (existsSync(path) && !force) {
    throw new Error(`[w17] refusing to overwrite existing artifact: ${path} (pass --force to replace)`);
  }
  ensureDir(dirname(path));
  writeFileSync(path, text, 'utf8');
  return { path, bytes: Buffer.byteLength(text), sha256: sha256(text) };
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// ── result envelope ───────────────────────────────────────────────────────────

/** Machine-readable check status. `BLOCKED` = cannot be evaluated, not a pass. */
export const STATUS = Object.freeze({
  PASS: 'PASS',
  FAIL: 'FAIL',
  BLOCKED: 'BLOCKED',
  INFO: 'INFO',
});

export function makeCheck(id, title, status, detail, extra = {}) {
  return { id, title, status, detail, ...extra };
}

/** A leg is green only when nothing failed and nothing was left unevaluable. */
export function summariseChecks(checks) {
  const count = (s) => checks.filter((c) => c.status === s).length;
  const fail = count(STATUS.FAIL);
  const blocked = count(STATUS.BLOCKED);
  return {
    total: checks.length,
    pass: count(STATUS.PASS),
    fail,
    blocked,
    info: count(STATUS.INFO),
    verdict: fail > 0 ? 'FAIL' : blocked > 0 ? 'INCOMPLETE' : 'PASS',
  };
}

// ── raw vendor exchange capture ───────────────────────────────────────────────

/**
 * Lists raw exchanges in `dir`, newest capture first.
 *
 * Tolerant by design: a malformed capture document is returned with `parseError` set
 * rather than throwing, because an unreadable capture is itself evidence and must not
 * abort a validation run.
 */
export function readRawExchanges(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const file of readdirSync(dir).filter((f) => f.startsWith('raw-exchange-') && f.endsWith('.json'))) {
    const full = resolve(dir, file);
    try {
      const text = readFileSync(full, 'utf8');
      out.push({ file, path: full, text, sha256: sha256(text), doc: JSON.parse(text), parseError: null });
    } catch (err) {
      out.push({ file, path: full, text: null, sha256: null, doc: null, parseError: String(err?.message ?? err) });
    }
  }
  return out.sort((a, b) => {
    const at = a.doc?.capturedAtUtc ?? '';
    const bt = b.doc?.capturedAtUtc ?? '';
    return bt.localeCompare(at) || b.file.localeCompare(a.file);
  });
}

/**
 * Joins a normalized observation to its raw exchange by correlation id.
 *
 * Returns EVERY matching exchange, not the first: one correlation id can legitimately
 * cover several attempts (a 401 rejection and its bounded retry share an actionId), and
 * collapsing them would hide the exchange that failed.
 */
export function correlateRawExchanges(rawExchanges, correlationId) {
  if (typeof correlationId !== 'string' || correlationId === '') return [];
  return rawExchanges.filter((r) => r.doc?.correlationId === correlationId);
}

/**
 * Recomputes the digest of a captured body and compares it to the recorded digest.
 *
 * This is the check that makes a capture trustworthy evidence: if the file was edited
 * after the fact, the recorded and recomputed digests diverge.
 */
export function verifyRawExchangeDigests(rawExchange) {
  const doc = rawExchange?.doc;
  if (!doc) return { requestBodyMatches: false, responseBodyMatches: false, detail: 'unparseable capture' };
  const requestBodyMatches =
    typeof doc.request?.body === 'string' && sha256(doc.request.body) === doc.request.bodySha256;
  const responseBodyMatches =
    typeof doc.response?.bodyText === 'string' && sha256(doc.response.bodyText) === doc.response.bodySha256;
  return {
    requestBodyMatches,
    responseBodyMatches,
    detail:
      `request ${requestBodyMatches ? 'verified' : 'MISMATCH'}, ` +
      `response ${doc.response ? (responseBodyMatches ? 'verified' : 'MISMATCH') : 'none captured'}`,
  };
}

// ── repo identity ─────────────────────────────────────────────────────────────

/** Best-effort HEAD sha without spawning git; null when unavailable. */
export function readGitHead() {
  try {
    const head = readFileSync(resolve(REPO_ROOT, '.git/HEAD'), 'utf8').trim();
    if (head.startsWith('ref: ')) {
      const refPath = resolve(REPO_ROOT, '.git', head.slice(5));
      if (existsSync(refPath)) return readFileSync(refPath, 'utf8').trim();
      const packed = resolve(REPO_ROOT, '.git/packed-refs');
      if (existsSync(packed)) {
        const line = readFileSync(packed, 'utf8')
          .split('\n')
          .find((l) => l.endsWith(` ${head.slice(5)}`));
        if (line) return line.split(' ')[0].trim();
      }
      return null;
    }
    return head;
  } catch {
    return null;
  }
}

/** Compact console table so an operator can read a leg's outcome at a glance. */
export function printChecks(title, checks) {
  console.log(`\n=== ${title} ===`);
  for (const c of checks) {
    console.log(`  [${c.status.padEnd(7)}] ${c.id}  ${c.title}`);
    if (c.detail) console.log(`             ${c.detail}`);
  }
  const s = summariseChecks(checks);
  console.log(`  → ${s.verdict} (pass=${s.pass} fail=${s.fail} blocked=${s.blocked})`);
  return s;
}

/**
 * Internal-consistency check for the identity a request actually carried.
 *
 * Extracted so it can be regression-tested with negative cases. It deliberately does NOT
 * know which instrument an execution is authorised to use: that is the preflight's job
 * (PF-ID-*), at send time. What it enforces is that the identity recorded in an
 * observation is the identity that was sent — a validator that instead compares against a
 * hardcoded company would fail every correctly-identified non-Infosys request, which is
 * exactly what happened on 2026-12-04 for O3 THYROCARE.
 *
 * @returns {{consistent: boolean, reason: string|null, detail: string}}
 */
export function evaluateSentIdentity(recordedIdentity, sentBody) {
  const fields = ['companyId', 'exchangeSegment', 'isin'];
  const detail =
    `companyId=${sentBody?.companyId ?? '(none)'} ` +
    `exchangeSegment=${sentBody?.exchangeSegment ?? '(none)'} ` +
    `isin=${sentBody?.isin ?? '(none)'}`;
  if (!sentBody || typeof sentBody !== 'object') {
    return { consistent: false, reason: 'NO_SENT_BODY', detail };
  }
  if (!recordedIdentity || typeof recordedIdentity !== 'object') {
    return {
      consistent: false,
      reason: 'NO_RECORDED_IDENTITY',
      detail: `${detail} — observation records no request.identity, so consistency cannot be established`,
    };
  }
  const mismatch = fields.filter(
    (f) => (recordedIdentity[f] ?? null) !== (sentBody[f] ?? null)
  );
  if (mismatch.length > 0) {
    return {
      consistent: false,
      reason: 'IDENTITY_MISMATCH',
      detail: `${detail}; recorded ${fields.map((f) => `${f}=${recordedIdentity[f] ?? '(none)'}`).join(' ')}`,
    };
  }
  return { consistent: true, reason: null, detail };
}
