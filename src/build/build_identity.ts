/**
 * Build-identity record model (IPD Limitation C — interim tier).
 *
 * Authority: docs/integration/IIPS-W11-DEP1-CAPTURE-EVIDENCE-DISPOSITION-2026-11-13.md
 * §5.3 and blocker 4. Pure, side-effect-free helpers used by the build-time
 * stamping script (`scripts/stamp-build-identity.mjs`) and unit tests.
 *
 * Boundaries:
 *   - This module produces a BUILD ARTIFACT model only. It adds no IPC wire field
 *     or read operation. The on-wire `ipdBuildOnWire` tier is a contract minor
 *     version requiring recorded Program Authority acceptance (V-1/V-4) and is
 *     deliberately not implemented here.
 *   - The record carries no owner, binding, endpoint name or path — only a source
 *     commit, a dirty flag and a digest over compiled output.
 *
 * Digest definition (reproducible by the host collector):
 *   For every emitted file in scope, compute the lowercase hex SHA-256 of its raw
 *   bytes. Form one line per file `<relativePathPosix>:<fileSha256Hex>`, sort the
 *   lines by relativePathPosix using ordinal (code-unit) comparison, join with a
 *   single "\n" (no trailing newline), and take the lowercase hex SHA-256 of the
 *   UTF-8 bytes of that joined string.
 */
import { createHash } from 'node:crypto';
import { sep } from 'node:path';

export const BUILD_IDENTITY_SCHEMA = 'iips.ipd.build-identity/v1';
/** Compiled IPC server output — the code the running IPD Gate-3 process executes. */
export const DIGEST_SCOPE = 'dist/src/**/*.js';

export interface EmittedFileEntry {
  /** Relative POSIX path used in the manifest line (e.g. `dist/src/ipc/entrypoint.js`). */
  readonly path: string;
  /** Raw file content; a string is hashed as UTF-8. */
  readonly bytes: Uint8Array | string;
}

export interface GitInfo {
  readonly commit: string | null;
  readonly dirty: boolean | null;
  readonly available: boolean;
  readonly reason?: string;
}

export interface BuildIdentityRecord {
  readonly schema: string;
  readonly sourceCommit: string | null;
  readonly sourceDirty: boolean | null;
  readonly gitAvailable: boolean;
  readonly gitReason: string | null;
  readonly emittedFilesDigest: string;
  readonly digestScope: string;
  readonly fileCount: number;
  readonly generatedAt: string;
  readonly nodeVersion: string;
  readonly buildCommand: string;
  readonly onWire: false;
  readonly note: string;
}

const sha256Hex = (bytes: Uint8Array | string): string =>
  createHash('sha256').update(typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : bytes).digest('hex');

/** Deterministic, ordering-independent digest over emitted files. */
export function computeEmittedFilesDigest(
  entries: ReadonlyArray<EmittedFileEntry>,
): { emittedFilesDigest: string; fileCount: number } {
  const lines = entries
    .map((e) => `${String(e.path).split(sep).join('/')}:${sha256Hex(e.bytes)}`)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const manifest = lines.join('\n');
  return { emittedFilesDigest: sha256Hex(Buffer.from(manifest, 'utf8')), fileCount: entries.length };
}

export interface BuildIdentityInput {
  readonly gitInfo: GitInfo;
  readonly entries: ReadonlyArray<EmittedFileEntry>;
  readonly generatedAt: string;
  readonly nodeVersion: string;
  readonly buildCommand: string;
}

/** Pure record builder (no filesystem or git access). */
export function buildIdentityRecord(input: BuildIdentityInput): BuildIdentityRecord {
  const { gitInfo, entries, generatedAt, nodeVersion, buildCommand } = input;
  const { emittedFilesDigest, fileCount } = computeEmittedFilesDigest(entries);
  return {
    schema: BUILD_IDENTITY_SCHEMA,
    sourceCommit: gitInfo.available ? gitInfo.commit : null,
    sourceDirty: gitInfo.available ? gitInfo.dirty : null,
    gitAvailable: gitInfo.available,
    gitReason: gitInfo.available ? null : (gitInfo.reason ?? 'git unavailable'),
    emittedFilesDigest,
    digestScope: DIGEST_SCOPE,
    fileCount,
    generatedAt,
    nodeVersion,
    buildCommand,
    onWire: false,
    note:
      'Build artifact only. No IPC wire field or read operation is added. On-wire ' +
      'ipdBuildOnWire is a gated contract minor version requiring Program Authority acceptance.',
  };
}
