#!/usr/bin/env node
/**
 * W-17 experimental, opt-in local daemon bootstrap.
 *
 * Snapshot the stamped dist/src JS bytes, verify the existing build-artifact digest,
 * then have Node load those exact in-memory bytes. No vendor access occurs here.
 * This is NOT cryptographic remote attestation: it trusts the local bootstrap, Node,
 * host and build stamp; node_modules, non-JS files and native dependencies are outside
 * the digest. R1 remains blocked pending explicit contract review and acceptance.
 */
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const IDENTITY_SYMBOL = Symbol.for('iips.w17.verified-daemon-snapshot.v1');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const POSIX = (path) => path.split(sep).join('/');

function requireRegularDirectory(path) {
  const info = lstatSync(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('build directory is missing or not a real directory');
}

/** Purely local collection; exposed for synthetic offline tests. */
export function createVerifiedModuleSnapshot(repoRoot) {
  const root = resolve(repoRoot);
  const dist = join(root, 'dist');
  const src = join(dist, 'src');
  requireRegularDirectory(dist);
  requireRegularDirectory(src);
  const identityPath = join(dist, 'build-identity.json');
  const identityInfo = lstatSync(identityPath);
  if (!identityInfo.isFile() || identityInfo.isSymbolicLink()) throw new Error('build identity is not a regular file');
  const identity = JSON.parse(readFileSync(identityPath, 'utf8'));
  if (identity?.schema !== 'iips.ipd.build-identity/v1' || identity.onWire !== false ||
      identity.gitAvailable !== true || identity.sourceDirty !== false ||
      typeof identity.sourceCommit !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(identity.sourceCommit) ||
      identity.digestScope !== 'dist/src/**/*.js' || !Number.isSafeInteger(identity.fileCount) || identity.fileCount <= 0 ||
      typeof identity.emittedFilesDigest !== 'string' || !/^[0-9a-f]{64}$/.test(identity.emittedFilesDigest)) {
    throw new Error('build identity is malformed, dirty, unavailable, or outside the expected scope');
  }

  const entries = new Map();
  const lines = [];
  function walk(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      // Do not traverse symlinks or silently omit unknown filesystem objects.
      if (entry.isSymbolicLink()) throw new Error('symlinks in the emitted source tree are not supported');
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.js')) {
        const info = lstatSync(full);
        if (!info.isFile() || info.isSymbolicLink()) throw new Error('emitted source is not a regular file');
        const bytes = readFileSync(full);
        const rel = POSIX(relative(root, full));
        entries.set(resolve(full), bytes);
        lines.push(`${rel}:${sha256(bytes)}`);
      } else if (!entry.isFile()) throw new Error('unsupported emitted-tree entry');
    }
  }
  walk(src);
  lines.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const digest = sha256(Buffer.from(lines.join('\n'), 'utf8'));
  if (entries.size !== identity.fileCount || digest !== identity.emittedFilesDigest) {
    throw new Error('build stamp does not match the emitted JS snapshot');
  }
  return { srcRoot: resolve(src), entries, sourceCommit: identity.sourceCommit, digest, fileCount: entries.size };
}

/** Register before importing the daemon; no in-scope JS is read from disk after snapshot. */
export function registerSnapshotLoader(snapshot) {
  if (typeof nodeModule.registerHooks !== 'function') throw new Error('Node synchronous module hooks are unavailable');
  const srcRoot = resolve(snapshot.srcRoot);
  const isScopedJs = (full) => {
    const rel = relative(srcRoot, full);
    return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) && full.endsWith('.js');
  };
  return nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      // Resolve lexical in-scope paths ourselves: Node's default resolver follows
      // symlinks and consults the current filesystem before the load hook runs.
      let target;
      if (specifier.startsWith('file:')) target = new URL(specifier);
      else if ((specifier.startsWith('./') || specifier.startsWith('../') || specifier.startsWith('/')) && context.parentURL?.startsWith('file:')) {
        target = new URL(specifier, context.parentURL);
      }
      if (target?.protocol === 'file:') {
        const full = resolve(fileURLToPath(target));
        if (isScopedJs(full)) {
          if (target.search || target.hash) throw new Error('query or fragment on a snapshotted module is forbidden');
          if (!snapshot.entries.has(full)) throw new Error('in-scope JS module is absent from the verified snapshot');
          return { url: pathToFileURL(full).href, shortCircuit: true };
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (!url.startsWith('file:')) return nextLoad(url, context);
      const parsed = new URL(url);
      const full = resolve(fileURLToPath(parsed));
      if (!isScopedJs(full)) return nextLoad(url, context);
      if (parsed.search || parsed.hash) throw new Error('query or fragment on a snapshotted module is forbidden');
      const bytes = snapshot.entries.get(full);
      if (!bytes) throw new Error('in-scope JS module is absent from the verified snapshot');
      return { format: 'module', source: Buffer.from(bytes), shortCircuit: true };
    },
  });
}

/** Set once before loading the daemon. A trusted process can read, but not replace, this declaration. */
export function publishProcessSnapshot(snapshot) {
  if (Object.prototype.hasOwnProperty.call(globalThis, IDENTITY_SYMBOL)) throw new Error('process snapshot identity already exists');
  const record = Object.freeze({
    schema: 'iips.w17.daemon-js-snapshot/v1',
    status: 'VERIFIED_MODULE_SNAPSHOT',
    sourceCommit: snapshot.sourceCommit,
    emittedFilesDigest: snapshot.digest,
    digestScope: 'dist/src/**/*.js',
    fileCount: snapshot.fileCount,
    instanceId: randomUUID(),
    pid: process.pid,
    capturedAtUtc: new Date().toISOString(),
    assurance: 'LOCAL_TRUSTED_BOOTSTRAP_NOT_REMOTE_ATTESTATION',
  });
  Object.defineProperty(globalThis, IDENTITY_SYMBOL, { value: record, writable: false, configurable: false, enumerable: false });
  return record;
}

async function main() {
  // Preloads/inspectors could run before this verifier; do not pretend those are bound.
  if (process.argv.length !== 2 || process.execArgv.length !== 0 || (process.env.NODE_OPTIONS ?? '').trim() !== '') {
    throw new Error('CLI arguments, Node runtime flags, and NODE_OPTIONS are forbidden for the verified bootstrap');
  }
  const snapshot = createVerifiedModuleSnapshot(ROOT);
  registerSnapshotLoader(snapshot);
  publishProcessSnapshot(snapshot);
  const entry = join(snapshot.srcRoot, 'providers', 'dhan', 'dhan_local_daemon.js');
  if (!snapshot.entries.has(resolve(entry))) throw new Error('daemon entrypoint is not in the verified snapshot');
  const daemon = await import(pathToFileURL(entry).href);
  if (typeof daemon.runMarketDataDaemonCli !== 'function') throw new Error('snapshot has no daemon entrypoint');
  const outcome = await daemon.runMarketDataDaemonCli({ argv: [] });
  if (outcome.exitCode !== 0 || !outcome.handle) { process.exitCode = outcome.exitCode || 1; return; }
  let stopping = false;
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    process.off('SIGINT', onSigInt);
    process.off('SIGTERM', onSigTerm);
    console.error(`[ipd-market-data-daemon] received ${signal}, shutting down cleanly`);
    void outcome.handle.shutdown().finally(() => { console.error('[ipd-market-data-daemon] stopped'); process.exit(0); });
  };
  const onSigInt = () => stop('SIGINT');
  const onSigTerm = () => stop('SIGTERM');
  process.on('SIGINT', onSigInt);
  process.on('SIGTERM', onSigTerm);
}

const direct = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (direct) main().catch(() => { console.error('[w17-verified-daemon] startup failed'); process.exit(1); });
