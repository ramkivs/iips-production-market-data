import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * W-17 E4 O3 — execution-script safeguard inventory.
 *
 * This suite exists because the script has been revised across several commits and the
 * questions asked of it are always the same: does it still enforce the governed identity,
 * the trace contract, the capture gate, and the two environment lookups? Those answers
 * were previously spread across one large test file and had to be inferred from comments.
 *
 * Each block below corresponds to one required safeguard. If a safeguard is ever removed,
 * exactly one block fails and names it.
 */

const ROOT = resolve(process.cwd());
const SCRIPT = 'evidence/dhan-w17-e4/scripts/thyrocare/Invoke-W17E4-Thyrocare.ps1';
const src = readFileSync(resolve(ROOT, SCRIPT), 'utf8');

/** Executable lines only: the fix's own commentary quotes the invalid forms it replaced. */
const codeLines = src
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'));

describe('S1: governed Company ID ↔ ISIN identity validation', () => {
  it('declares the governed pairing table', () => {
    assert.ok(src.includes('$IsinOwner = @{'));
    assert.ok(src.includes("'EQ_THYROCARE_IN' = 'INE594H01019'"));
    assert.ok(src.includes("'EQ_INFY_IN'      = 'INE009A01021'"));
  });

  it('fails closed when the pairing does not agree', () => {
    assert.ok(src.includes('identity pairing is inconsistent'));
    const idx = src.indexOf('identity pairing is inconsistent');
    const exitIdx = src.indexOf('exit 2', idx);
    assert.ok(exitIdx > idx && exitIdx - idx < 200, 'a broken pairing must abort with exit 2');
  });

  it('fails closed when the company has no recorded pairing at all', () => {
    assert.ok(src.includes('has no governed ISIN pairing on record'));
  });

  it('runs the pairing check before the request is issued', () => {
    const pairIdx = src.indexOf('$IsinOwner = @{');
    const requestIdx = src.indexOf('# -- 06 the request');
    assert.ok(pairIdx > 0 && requestIdx > pairIdx, 'identity must be validated before transport');
  });
});

describe('S2: both mandatory W-24 trace headers', () => {
  it('sends X-IIPS-Trace-Version: 1', () => {
    assert.match(src, /'X-IIPS-Trace-Version'\s*=\s*'1'/);
  });

  it('sends X-IIPS-Action-Id as the correlation id', () => {
    assert.match(src, /'X-IIPS-Action-Id'\s*=\s*\$correlationId/);
  });

  it('sends them in the same header block', () => {
    const versionIdx = src.search(/'X-IIPS-Trace-Version'\s*=\s*'1'/);
    const actionIdx = src.search(/'X-IIPS-Action-Id'\s*=\s*\$correlationId/);
    assert.ok(versionIdx > 0 && actionIdx > 0);
    assert.ok(Math.abs(actionIdx - versionIdx) < 200, 'both headers must be in one hashtable');
  });
});

describe('S3: HTTP error-body capture and failure-origin classification', () => {
  it('handles both PowerShell 5.1 and 7 error response shapes', () => {
    assert.ok(src.includes('GetResponseStream'), 'Windows PowerShell 5.1: HttpWebResponse');
    assert.ok(src.includes('ReadAsStringAsync'), 'PowerShell 7: HttpResponseMessage');
  });

  it('records how the body was obtained', () => {
    for (const method of ['SUCCESS_RESPONSE_CONTENT', 'ERROR_STREAM', 'ERROR_CONTENT', 'ERROR_BODY_UNREADABLE']) {
      assert.ok(src.includes(method), `${method} must be recorded`);
    }
  });

  it('classifies the failure origin rather than leaving it unknown', () => {
    assert.ok(src.includes('DAEMON_PRE_EGRESS'));
    assert.ok(src.includes('VENDOR_RESPONSE'));
    assert.ok(src.includes('$script:daemonFailureOrigin'));
  });

  it('captures the daemon failure code and message', () => {
    assert.ok(src.includes('$script:daemonFailureCode'));
    assert.ok(src.includes('$script:daemonFailureMessage'));
    assert.ok(src.includes('$script:daemonVendorStatus'));
  });
});

describe('S4: repository HEAD recorded in the observation', () => {
  it('resolves the real HEAD', () => {
    assert.ok(src.includes('git -C $IpdRoot rev-parse HEAD'));
    assert.ok(src.includes('repositoryHead = $repoHead'));
  });

  it('does not hardcode the record to UNRECORDED', () => {
    const unrecorded = (src.match(/repositoryHead\s*=\s*'UNRECORDED'/g) ?? []).length;
    assert.equal(unrecorded, 0, 'the constant must only survive as a last-resort fallback value');
  });
});

describe('S5: observation written only after the capture join', () => {
  it('writes the observation after step 08', () => {
    const joinIdx = src.indexOf('# -- 08 capture join');
    const writeIdx = src.indexOf('observation written: $obsPath');
    assert.ok(joinIdx > 0 && writeIdx > joinIdx, 'the record must not precede the join');
  });

  it('carries no step-07 placeholder for the capture block', () => {
    assert.ok(
      !src.includes("available      = $false\n        captureRoot"),
      'the placeholder that contradicted reality must not return'
    );
  });
});

describe('S6: capture-derived fields come from the actual join', () => {
  it('assigns rawVendorCapture from the join result', () => {
    assert.ok(src.includes('$observation.rawVendorCapture = [ordered]@{'));
    assert.ok(src.includes('available      = $captureJoined'));
    assert.ok(src.includes('exchangeCount  = $matching.Count'));
    assert.ok(src.includes('exchanges      = @($matching)'));
  });

  it('records evidenceStatus from the join', () => {
    assert.ok(src.includes('$observation.evidenceStatus = $evidenceStatus'));
    for (const status of ['CAPTURE_JOINED_WITH_CANDLES', 'CAPTURE_JOINED_EMPTY', 'NO_CAPTURE_JOINED']) {
      assert.ok(src.includes(status), `${status} must be reachable`);
    }
  });

  it('derives candleClaimIsAuditable from the join and the candle count', () => {
    assert.match(
      src,
      /\$observation\.candleClaimIsAuditable = \(\$captureJoined -and \$null -ne \$returnedCount -and \$returnedCount -gt 0\)/
    );
  });
});

describe('S7: exit code 5 when a successful request has no joined capture', () => {
  it('emits exit 5 for an uncaptured success', () => {
    assert.ok(src.includes('if (-not $captureJoined) { exit 5 }'));
  });

  it('tests the capture gate after the response gate, so 4 wins for a failed request', () => {
    const exit4 = src.indexOf("if ($classification -ne 'SUCCESS') { exit 4 }");
    const exit5 = src.indexOf('if (-not $captureJoined) { exit 5 }');
    assert.ok(exit4 > 0 && exit5 > exit4, 'a failed request must not be reported as an uncaptured success');
  });

  it('does not offer a re-send to obtain a capture', () => {
    assert.match(src, /do not re-send a request to/);
  });
});

describe('S8: both environment-variable lookups use the host-validated form', () => {
  it('reads the token without a scope argument', () => {
    assert.ok(src.includes('$token = [string] [Environment]::GetEnvironmentVariable($TokenEnv)'));
  });

  it('reads the capture path without a scope argument', () => {
    assert.ok(src.includes('$captureEnv = [string] [Environment]::GetEnvironmentVariable($CaptureEnv)'));
  });

  it('contains no dynamic $env:<expression> reference in executable code', () => {
    const offending = codeLines.filter((line) => /\$env:\$/.test(line));
    assert.deepEqual(offending, [], `dynamic env reference(s): ${offending.join(' | ')}`);
  });

  it('still fails closed if the lookup returns nothing', () => {
    const tokenIdx = src.indexOf('$token = [string] [Environment]::GetEnvironmentVariable($TokenEnv)');
    const guard = src.indexOf('IsNullOrWhiteSpace($token)', tokenIdx);
    assert.ok(guard > tokenIdx && guard - tokenIdx < 300, 'a null token must abort before any request');
  });
});

describe('Reconciliation: the script has one env lookup form, not two', () => {
  it('every GetEnvironmentVariable call uses the reconciled form', () => {
    const calls = (src.match(/GetEnvironmentVariable\(\$[A-Za-z]+(,\s*'[A-Za-z]+')?\)/g) ?? []);
    assert.ok(calls.length >= 3, `expected at least 3 lookups, found ${calls.length}`);
    const scoped = calls.filter((c) => c.includes("'Process'") || c.includes("'User'"));
    assert.deepEqual(scoped, [], `mixed lookup forms found: ${scoped.join(' | ')}`);
  });
});
