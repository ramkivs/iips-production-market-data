import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';

const root = resolve('evidence/dhan-w17-e4/nse-evidence-2026-12-07/thyrocare-short-window');
const candidate = JSON.parse(readFileSync(resolve(root, 'candidate.json'), 'utf8'));
const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

it('W-17 short Thyrocare candidate binds exact files, scope and pre-request limitations', () => {
  assert.equal(candidate.status, 'PRE_REQUEST_NOT_EXECUTED');
  assert.equal(candidate.vendorRequestsIssuedForThisCandidate, 0);
  assert.equal(candidate.vendorQualification, 'NOT_VENDOR_QUALIFIED');
  assert.equal(candidate.automaticQualificationPromotion, false);
  assert.equal(candidate.r2v, 'OPEN');
  assert.equal(candidate.target.companyId, 'EQ_THYROCARE_IN');
  assert.equal(candidate.target.exchangeSegment, 'NSE_EQ');
  assert.equal(candidate.target.isin, 'INE594H01019');
  assert.equal(candidate.target.dhanSecurityId, '17032');
  assert.equal(candidate.target.callerFromDate, '2025-11-27');
  assert.equal(candidate.target.callerToDate, '2025-12-01');
  assert.equal(candidate.target.vendorExclusiveToDate, '2025-12-02');
  assert.deepEqual(candidate.target.expectedSessions, ['2025-11-27', '2025-11-28', '2025-12-01']);
  assert.equal(candidate.candidateEvent.validation.startsWith('PENDING_'), true);
  assert.equal(candidate.exchangeSource.independentTransport, 'NOT_VERIFIED');
  assert.equal(candidate.exchangeSource.rows.length, 3);
  for (const row of candidate.exchangeSource.rows) {
    assert.equal(hash(resolve(root, row.zip)), row.zipSha256);
  }
  for (const binding of Object.values(candidate.bindings) as Array<{ path: string; sha256: string }>) {
    assert.equal(hash(resolve(binding.path)), binding.sha256);
  }
  assert.match(candidate.frozenComparison.limitations, /neither is established/i);
  assert.match(candidate.frozenComparison.noAdjustmentToggle, /no adjustment-on\/off/i);
});

it('W-17 UDiFF byte verifier and adversarial synthetic tests run without network', (t) => {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'SystemDrive', 'PATHEXT', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const python = (process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python']).find((name) => {
    const p = spawnSync(name, ['--version'], { env, encoding: 'utf8', timeout: 10000 });
    return p.status === 0;
  });
  if (!python) { t.skip('Python unavailable; UDiFF verifier must run in Python-enabled CI'); return; }
  for (const file of ['verify_udiff.py', 'test_verify_udiff.py']) {
    const p: SpawnSyncReturns<string> = spawnSync(python, ['-I', resolve(root, file)], { env, encoding: 'utf8', timeout: 30000 });
    assert.equal(p.status, 0, `${file}: ${p.stdout}\n${p.stderr}`);
    if (file === 'verify_udiff.py') assert.match(p.stdout, /previous-close continuity verified/);
    else assert.match(p.stderr, /Ran 9 tests/);
  }
});

it('W-17 short-window comparator passes synthetic and retained-source checks', (t) => {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'SystemDrive', 'PATHEXT', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const python = (process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python']).find((name) => {
    const p = spawnSync(name, ['--version'], { env, encoding: 'utf8', timeout: 10000 });
    return p.status === 0;
  });
  if (!python) { t.skip('Python unavailable; comparator tests must run in Python-enabled CI'); return; }
  const script = resolve('evidence/dhan-w17-e4/scripts/thyrocare/test_w17_short_window_compare.py');
  const p: SpawnSyncReturns<string> = spawnSync(python, ['-I', script], { env, encoding: 'utf8', timeout: 30000 });
  assert.equal(p.status, 0, `${p.stdout}\n${p.stderr}`);
  assert.match(p.stderr, /Ran 9 tests/);
});
