import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canBeginVendorCapture, runGuardedReadPair, sameListenerProcess } from '../evidence/dhan-w17-e4/scripts/w17-r1-capture.mjs';

const initial = { pid: 1234, startedAtUtc: '2026-01-01T00:00:00.000Z' };
const validRead = () => ({ response: { httpStatus: 200, body: { ok: true } }, transportError: null,
  rawCaptureVerified: true, vendorRequestVerified: true, contentDigestMatches: true,
  resolvedScopeVerified: true, offlineValidationVerified: true, provenance: { servedFromCache: false } });

async function scenario(identities, options = {}) {
  const attempts = [], waits = [];
  let i = 0;
  const result = await runGuardedReadPair({ initialProcess: options.initial ?? initial,
    observeListener: async () => { const identity = identities[i++]; if (identity instanceof Error) throw identity; return identity; },
    wait: async () => { waits.push(true); },
    read: async (index) => { attempts.push(index); if (options.throwAt === index) throw new Error('synthetic');
      return options.badAt === index ? { ...validRead(), offlineValidationVerified: false } : validRead(); },
  });
  return { ...result, attempts, waits };
}

test('requires explicit execute and a valid independently observed process identity', () => {
  assert.equal(canBeginVendorCapture({ execute: true, processBefore: initial }), true);
  for (const value of [null, {}, { ...initial, pid: 0 }, { ...initial, startedAtUtc: 'invalid' }]) {
    assert.equal(canBeginVendorCapture({ execute: true, processBefore: value }), false);
  }
  assert.equal(canBeginVendorCapture({ execute: false, processBefore: initial }), false);
  assert.equal(sameListenerProcess(initial, { ...initial }), true);
  assert.equal(sameListenerProcess(initial, { ...initial, pid: 1235 }), false);
  assert.equal(sameListenerProcess(initial, { ...initial, startedAtUtc: '2026-01-01T00:00:01.000Z' }), false);
});

test('checks the same PID and start time around both synthetic reads', async () => {
  const result = await scenario([initial, initial, initial, initial]);
  assert.deepEqual(result.attempts, [1, 2]);
  assert.equal(result.waits.length, 1);
  assert.equal(result.sameProcess, true);
  assert.equal(result.stopReason, null);
  assert.deepEqual(result.processChecks.map(({ sequence, stage }) => [sequence, stage]), [[1, 'before'], [1, 'after'], [2, 'before'], [2, 'after']]);
});

test('unknown or changed listeners never start or continue the pair', async () => {
  for (const identity of [null, new Error('unavailable'), { ...initial, pid: 9999 }, { ...initial, startedAtUtc: '2026-01-01T00:00:01.000Z' }]) {
    const beforeFirst = await scenario([identity]);
    assert.deepEqual(beforeFirst.attempts, []);
    assert.equal(beforeFirst.sameProcess, false);
    const afterFirst = await scenario([initial, identity]);
    assert.deepEqual(afterFirst.attempts, [1]);
    assert.equal(afterFirst.sameProcess, false);
    const beforeSecond = await scenario([initial, initial, identity]);
    assert.deepEqual(beforeSecond.attempts, [1]);
    assert.equal(beforeSecond.sameProcess, false);
    const afterSecond = await scenario([initial, initial, initial, identity]);
    assert.deepEqual(afterSecond.attempts, [1, 2]);
    assert.equal(afterSecond.sameProcess, false);
  }
});

test('failed evidence or processing stops before the second request', async () => {
  const validation = await scenario([initial, initial], { badAt: 1 });
  assert.deepEqual(validation.attempts, [1]);
  assert.equal(validation.sameProcess, false);
  const thrown = await scenario([initial], { throwAt: 1 });
  assert.deepEqual(thrown.attempts, [1]);
  assert.equal(thrown.sameProcess, false);
  assert.doesNotMatch(thrown.stopReason, /synthetic/);
});
