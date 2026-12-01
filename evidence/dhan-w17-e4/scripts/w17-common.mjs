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
import { fileURLToPath } from 'node:url';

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
});

/** The transport bearer is read from the environment by NAME only. */
export const TRANSPORT_TOKEN_ENV = 'IIPS_MARKET_DATA_TRANSPORT_TOKEN';

export const DEFAULT_DAEMON_HOST = '127.0.0.1';
export const DEFAULT_DAEMON_PORT = 8791;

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
