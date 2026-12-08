import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyWorkingTreeCleanCheck, canBeginVendorCapture, compareDaemonSnapshotEvidence } from '../evidence/dhan-w17-e4/scripts/w17-r1-capture.mjs';

function fixture() {
  const snapshot = {
    schema: 'iips.w17.daemon-js-snapshot/v1', status: 'VERIFIED_MODULE_SNAPSHOT',
    sourceCommit: 'a'.repeat(40), emittedFilesDigest: 'b'.repeat(64), digestScope: 'dist/src/**/*.js',
    fileCount: 221, instanceId: '12345678-1234-4123-8123-123456789abc', pid: 1234,
    capturedAtUtc: '2026-01-01T00:00:01.000Z', assurance: 'LOCAL_TRUSTED_BOOTSTRAP_NOT_REMOTE_ATTESTATION',
  };
  const process = { pid: 1234, startedAtUtc: '2026-01-01T00:00:00.000Z' };
  const localBuild = { ok: true, verification: { workingTreeClean: true, head: snapshot.sourceCommit,
    emittedFilesDigest: snapshot.emittedFilesDigest, fileCount: snapshot.fileCount } };
  return { before: snapshot, after: { ...snapshot }, processBefore: process, processAfter: { ...process }, localBuild };
}

test('matching process-bound snapshot is advisory and never authorizes capture', () => {
  const result = compareDaemonSnapshotEvidence(fixture());
  assert.equal(result.comparisonOk, true);
  assert.equal(result.authorizesVendorCapture, false);
  assert.equal(canBeginVendorCapture({ execute: true, processBefore: null }), false);
});

test('missing, malformed, changed, wrong-process or wrong-build snapshots fail closed', () => {
  const original = fixture();
  const variants = [
    { ...original, before: null },
    { ...original, after: { ...original.after, instanceId: 'invalid' } },
    { ...original, after: { ...original.after, instanceId: '12345678-1234-4123-8123-123456789abd' } },
    { ...original, after: { ...original.after, capturedAtUtc: 'not-a-date' } },
    { ...original, processAfter: { ...original.processAfter, pid: 1235 } },
    { ...original, processBefore: { ...original.processBefore, pid: 1235 }, processAfter: { ...original.processAfter, pid: 1235 } },
    { ...original, processBefore: { ...original.processBefore, startedAtUtc: '2026-01-01T00:00:02.000Z' }, processAfter: { ...original.processAfter, startedAtUtc: '2026-01-01T00:00:02.000Z' } },
    { ...original, localBuild: { ...original.localBuild, ok: false } },
    { ...original, localBuild: { ...original.localBuild, verification: { ...original.localBuild.verification, workingTreeClean: false } } },
    { ...original, localBuild: { ...original.localBuild, verification: { ...original.localBuild.verification, emittedFilesDigest: '0'.repeat(64) } } },
  ];
  for (const variant of variants) {
    const result = compareDaemonSnapshotEvidence(variant);
    assert.equal(result.comparisonOk, false);
    assert.equal(result.authorizesVendorCapture, false);
  }
});

test('a dirty working tree makes a previously valid local build check fail', () => {
  const clean = { ok: true, errors: [] };
  assert.equal(applyWorkingTreeCleanCheck(clean, false).ok, true);
  const dirty = applyWorkingTreeCleanCheck(clean, true);
  assert.equal(dirty.ok, false);
  assert.match(dirty.errors.join(' '), /working tree is not clean/);
  assert.deepEqual(clean.errors, []);
  assert.equal(applyWorkingTreeCleanCheck({ ok: false, errors: ['invalid'] }, false).ok, false);
});
