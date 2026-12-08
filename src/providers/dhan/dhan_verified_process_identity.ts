/**
 * W-17 experimental verified-module snapshot declaration.
 *
 * This is a local Dhan-daemon diagnostic, not the separately governed IPC
 * ipdBuildOnWire contract and not cryptographic remote attestation. The opt-in
 * bootstrap installs the immutable record before importing daemon JS. No token,
 * filesystem path, environment value or vendor credential belongs in it.
 */
export interface VerifiedDaemonSnapshotIdentity {
  readonly schema: 'iips.w17.daemon-js-snapshot/v1';
  readonly status: 'VERIFIED_MODULE_SNAPSHOT';
  readonly sourceCommit: string;
  readonly emittedFilesDigest: string;
  readonly digestScope: 'dist/src/**/*.js';
  readonly fileCount: number;
  readonly instanceId: string;
  readonly pid: number;
  readonly capturedAtUtc: string;
  readonly assurance: 'LOCAL_TRUSTED_BOOTSTRAP_NOT_REMOTE_ATTESTATION';
}

const SNAPSHOT_SYMBOL = Symbol.for('iips.w17.verified-daemon-snapshot.v1');
const HEX_COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const HEX_DIGEST = /^[0-9a-f]{64}$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Fail closed; return only allow-listed fields, never the ambient object itself. */
export function getVerifiedDaemonSnapshot(): VerifiedDaemonSnapshotIdentity | null {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, SNAPSHOT_SYMBOL);
    if (!descriptor || descriptor.writable !== false || descriptor.configurable !== false ||
        !descriptor.value || typeof descriptor.value !== 'object' || !Object.isFrozen(descriptor.value)) return null;
    const value = descriptor.value as Record<string, unknown>;
    if (value.schema !== 'iips.w17.daemon-js-snapshot/v1' || value.status !== 'VERIFIED_MODULE_SNAPSHOT' ||
        typeof value.sourceCommit !== 'string' || !HEX_COMMIT.test(value.sourceCommit) ||
        typeof value.emittedFilesDigest !== 'string' || !HEX_DIGEST.test(value.emittedFilesDigest) ||
        value.digestScope !== 'dist/src/**/*.js' || !Number.isSafeInteger(value.fileCount) || Number(value.fileCount) <= 0 ||
        typeof value.instanceId !== 'string' || !UUID_V4.test(value.instanceId) ||
        value.pid !== process.pid || typeof value.capturedAtUtc !== 'string' ||
        !Number.isFinite(Date.parse(value.capturedAtUtc)) || new Date(value.capturedAtUtc).toISOString() !== value.capturedAtUtc ||
        value.assurance !== 'LOCAL_TRUSTED_BOOTSTRAP_NOT_REMOTE_ATTESTATION') return null;
    return {
      schema: 'iips.w17.daemon-js-snapshot/v1', status: 'VERIFIED_MODULE_SNAPSHOT',
      sourceCommit: value.sourceCommit, emittedFilesDigest: value.emittedFilesDigest,
      digestScope: 'dist/src/**/*.js', fileCount: Number(value.fileCount), instanceId: value.instanceId,
      pid: process.pid, capturedAtUtc: value.capturedAtUtc,
      assurance: 'LOCAL_TRUSTED_BOOTSTRAP_NOT_REMOTE_ATTESTATION',
    };
  } catch {
    // A malformed or hostile same-process value is never a valid declaration.
    return null;
  }
}
