/**
 * IPD Limitation C (interim tier) — build-identity model unit tests.
 *
 * Pins the build-time build-identity contract used by scripts/stamp-build-identity.mjs:
 *   - deterministic, ordering-independent emitted-files digest;
 *   - content/path sensitivity;
 *   - honest git-absence fallback (null commit, never fabricated);
 *   - the record is a build artifact only (onWire:false) and carries no owner,
 *     binding or endpoint identifier (contract v1 OC-6 / C6 boundary).
 *
 * Authority: docs/integration/IIPS-W11-DEP1-CAPTURE-EVIDENCE-DISPOSITION-2026-11-13.md §5.3.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  BUILD_IDENTITY_SCHEMA,
  DIGEST_SCOPE,
  computeEmittedFilesDigest,
  buildIdentityRecord,
  type EmittedFileEntry,
} from '../src/build/build_identity.js';

const emptySha256 = createHash('sha256').update(Buffer.from('', 'utf8')).digest('hex');

const sampleEntries: EmittedFileEntry[] = [
  { path: 'dist/src/ipc/entrypoint.js', bytes: 'console.log("entrypoint");\n' },
  { path: 'dist/src/ipc/endpoint.js', bytes: 'export const x = 1;\n' },
  { path: 'dist/src/build/build_identity.js', bytes: 'export const schema = "v1";\n' },
];

test('schema and digest scope are the published contract constants', () => {
  assert.equal(BUILD_IDENTITY_SCHEMA, 'iips.ipd.build-identity/v1');
  assert.equal(DIGEST_SCOPE, 'dist/src/**/*.js');
});

test('digest is deterministic and independent of entry order', () => {
  const a = computeEmittedFilesDigest(sampleEntries);
  const b = computeEmittedFilesDigest([...sampleEntries].reverse());
  assert.equal(a.emittedFilesDigest, b.emittedFilesDigest);
  assert.equal(a.fileCount, 3);
  assert.equal(b.fileCount, 3);
  assert.match(a.emittedFilesDigest, /^[0-9a-f]{64}$/);
});

test('digest changes when file content changes', () => {
  const a = computeEmittedFilesDigest(sampleEntries);
  const changed = sampleEntries.map((e, i) => (i === 0 ? { ...e, bytes: 'different bytes' } : e));
  const b = computeEmittedFilesDigest(changed);
  assert.notEqual(a.emittedFilesDigest, b.emittedFilesDigest);
});

test('digest changes when a relative path changes', () => {
  const a = computeEmittedFilesDigest(sampleEntries);
  const renamed = sampleEntries.map((e, i) => (i === 0 ? { ...e, path: 'dist/src/ipc/renamed.js' } : e));
  const b = computeEmittedFilesDigest(renamed);
  assert.notEqual(a.emittedFilesDigest, b.emittedFilesDigest);
});

test('empty scope yields fileCount 0 and the SHA-256 of the empty manifest', () => {
  const r = computeEmittedFilesDigest([]);
  assert.equal(r.fileCount, 0);
  assert.equal(r.emittedFilesDigest, emptySha256);
});

test('git-available record carries commit, dirty flag and artifact-only markers', () => {
  const rec = buildIdentityRecord({
    gitInfo: { commit: 'da7a37677847bd0c63adc8bcadc47027c0342f95', dirty: false, available: true },
    entries: sampleEntries,
    generatedAt: '2026-12-03T00:00:00.000Z',
    nodeVersion: 'v22.0.0',
    buildCommand: 'npm run build:tsc',
  });
  assert.equal(rec.schema, BUILD_IDENTITY_SCHEMA);
  assert.equal(rec.sourceCommit, 'da7a37677847bd0c63adc8bcadc47027c0342f95');
  assert.equal(rec.sourceDirty, false);
  assert.equal(rec.gitAvailable, true);
  assert.equal(rec.gitReason, null);
  assert.equal(rec.fileCount, 3);
  assert.equal(rec.digestScope, DIGEST_SCOPE);
  assert.equal(rec.onWire, false);
  assert.match(rec.note, /gated contract minor version/);
});

test('git-unavailable record is honest: null commit/dirty, never fabricated', () => {
  const rec = buildIdentityRecord({
    gitInfo: { commit: null, dirty: null, available: false, reason: 'git rev-parse HEAD failed' },
    entries: sampleEntries,
    generatedAt: '2026-12-03T00:00:00.000Z',
    nodeVersion: 'v22.0.0',
    buildCommand: 'build',
  });
  assert.equal(rec.sourceCommit, null);
  assert.equal(rec.sourceDirty, null);
  assert.equal(rec.gitAvailable, false);
  assert.equal(rec.gitReason, 'git rev-parse HEAD failed');
  // The digest still binds the emitted artifacts even when git is unavailable.
  assert.equal(rec.fileCount, 3);
  assert.match(rec.emittedFilesDigest, /^[0-9a-f]{64}$/);
});

test('record carries no owner, binding or endpoint identifier (OC-6 / C6 boundary)', () => {
  const rec = buildIdentityRecord({
    gitInfo: { commit: 'abc', dirty: true, available: true },
    entries: sampleEntries,
    generatedAt: '2026-12-03T00:00:00.000Z',
    nodeVersion: 'v22.0.0',
    buildCommand: 'build',
  });
  const keys = Object.keys(rec);
  const forbidden = [
    'applicationUserId', 'tenantId', 'endpointId', 'owner', 'binding', 'endpoint',
    'pipeName', 'path', 'ownerBindingRef', 'applicationPrincipal',
  ];
  for (const f of forbidden) {
    assert.ok(!keys.includes(f), `record must not carry forbidden key: ${f}`);
  }
  const serialized = JSON.stringify(rec);
  assert.ok(!serialized.includes('\\\\.\\pipe'), 'record must not contain a pipe path');
});

test('dirty flag is preserved verbatim when git is available', () => {
  const rec = buildIdentityRecord({
    gitInfo: { commit: 'abc', dirty: true, available: true },
    entries: [],
    generatedAt: '2026-12-03T00:00:00.000Z',
    nodeVersion: 'v22.0.0',
    buildCommand: 'build',
  });
  assert.equal(rec.sourceDirty, true);
  assert.equal(rec.fileCount, 0);
});
