import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * W-17 — both observation writers must record the request identity on the observation.
 *
 * VL-WIRE-02 compares the identity RECORDED on `request` against the identity on the
 * daemon-bound body that was actually sent. It fails closed when the record carries no
 * identity at all (evaluateSentIdentity -> NO_RECORDED_IDENTITY), which is how the
 * 2026-12-04 attempt-3 run (correlation d14aff45-114d-4855-a972-66febb25b7a2) ended
 * 22 pass / 1 fail: a correctly-sent INFY request whose identity was never written down.
 *
 * The THYROCARE writer recorded this block; the attempt3 writer did not. That asymmetry
 * is the defect, and these tests pin the SET of writers rather than a single file —
 * per-file assertions are exactly how the earlier verbatim-body defect shipped fixed in
 * one writer and broken in the other.
 *
 * What these tests deliberately do NOT do: derive the recorded identity from
 * `daemonBoundBody`. VL-WIRE-02 exists to compare those two, so computing one from the
 * other would make the check a tautology that can never detect divergence. The writer
 * must record what it asserted, independently.
 */

const ROOT = resolve(process.cwd());
const SCRIPTS = 'evidence/dhan-w17-e4/scripts';
const SCHEMA = 'evidence/dhan-w17-e4/schemas/w17-observation-envelope.schema.json';

const WRITERS = [
  { label: 'thyrocare', path: `${SCRIPTS}/thyrocare/Invoke-W17E4-Thyrocare.ps1` },
  { label: 'attempt3', path: `${SCRIPTS}/attempt3/Invoke-W17E4-Attempt3.ps1` },
];

const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');

/** Executable lines only: commentary quotes forms that must not be matched as code. */
const codeOf = (p: string): string =>
  read(p)
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');

const { evaluateSentIdentity } = (await import(
  pathToFileURL(resolve(ROOT, `${SCRIPTS}/w17-common.mjs`)).href
)) as {
  evaluateSentIdentity: (
    a: unknown,
    b: unknown
  ) => { consistent: boolean; reason: string | null; detail: string };
};

// ── Extract the request.identity block from each writer's source ─────────────────────────

/** The four identity fields, read from the writer's own `identity = [ordered]@{ ... }`. */
function recordedIdentityBlock(path: string): string | null {
  const code = codeOf(path);
  const m = code.match(/identity\s*=\s*\[ordered\]@\{([\s\S]*?)\n\s*\}/);
  return m ? m[1] : null;
}

/** The `$Target` hashtable — the single source of truth the writer builds its body from. */
function targetBlock(path: string): string {
  const code = codeOf(path);
  const m = code.match(/\$Target\s*=\s*@\{([\s\S]*?)\n\}/);
  assert.ok(m, `${path}: could not locate the $Target hashtable`);
  return m[1];
}

function targetValue(path: string, key: string): string {
  const body = targetBlock(path);
  const m = body.match(new RegExp(`${key}\\s*=\\s*'([^']+)'`));
  assert.ok(m, `${path}: $Target.${key} not found`);
  return m[1];
}

// ── Both writers must record all four identity fields ───────────────────────────────────

describe('VL-WIRE-02: every writer records request.identity', () => {
  for (const w of WRITERS) {
    describe(w.label, () => {
      it('emits an identity block on the request', () => {
        const block = recordedIdentityBlock(w.path);
        assert.ok(block !== null, `${w.label} must record request.identity — VL-WIRE-02 fails closed without it`);
      });

      it('records all four identity fields', () => {
        const block = recordedIdentityBlock(w.path);
        assert.ok(block, `${w.label}: no identity block`);
        for (const field of ['companyId', 'exchangeSegment', 'isin', 'dhanSecurityId']) {
          assert.match(
            block,
            new RegExp(`\\b${field}\\b`),
            `${w.label}: identity is missing ${field}`
          );
        }
      });

      it('sources every identity field from $Target, not from a literal or the body', () => {
        const block = recordedIdentityBlock(w.path);
        assert.ok(block, `${w.label}: no identity block`);
        // Each field must be assigned from $Target.<x>; never a hardcoded string and never
        // re-parsed out of the JSON body (which would make VL-WIRE-02 circular).
        for (const field of ['companyId', 'exchangeSegment', 'isin', 'dhanSecurityId']) {
          const m = block.match(new RegExp(`${field}\\s*=\\s*(\\S+)`));
          assert.ok(m, `${w.label}: ${field} is not assigned`);
          assert.match(
            m[1],
            /^\$T(\w+)?\./,
            `${w.label}: ${field} must come from $Target, got ${m[1]}`
          );
        }
        assert.ok(!/ConvertFrom-Json/.test(block), `${w.label}: identity must not be re-parsed from the body`);
      });
    });
  }

  it('the two writers are symmetric, so a one-sided repair cannot pass', () => {
    const present = WRITERS.map((w) => recordedIdentityBlock(w.path) !== null);
    assert.deepEqual(present, [true, true], 'both writers must record identity');
  });
});

// ── attempt3 identity must agree with its daemon-bound body ────────────────────────────

describe('VL-WIRE-02: attempt3 identity matches its daemon-bound request body', () => {
  const ATTEMPT3 = `${SCRIPTS}/attempt3/Invoke-W17E4-Attempt3.ps1`;

  it('the identity the writer records is consistent with the body it builds', () => {
    // Rebuild both sides from the same $Target, exactly as the writer does, then run the
    // REAL validator predicate over them. This proves the recorded identity would satisfy
    // VL-WIRE-02 for the frozen INFY window.
    const identity = {
      companyId: targetValue(ATTEMPT3, 'CompanyId'),
      exchangeSegment: targetValue(ATTEMPT3, 'ExchangeSegment'),
      isin: targetValue(ATTEMPT3, 'Isin'),
      dhanSecurityId: targetValue(ATTEMPT3, 'SecurityId'),
    };

    // $RequestBody is built from $Target: companyId, exchangeSegment, isin, interval,
    // fromDate, toDate. Reproduce that mapping.
    const body = {
      companyId: identity.companyId,
      exchangeSegment: identity.exchangeSegment,
      isin: identity.isin,
      interval: '1D',
      fromDate: targetValue(ATTEMPT3, 'CallerFromDate'),
      toDate: targetValue(ATTEMPT3, 'CallerToDate'),
    };

    const r = evaluateSentIdentity(identity, body);
    assert.equal(r.consistent, true, r.detail);
    assert.equal(r.reason, null);
  });

  it('the frozen INFY identity is the governed one', () => {
    assert.equal(targetValue(ATTEMPT3, 'CompanyId'), 'EQ_INFY_IN');
    assert.equal(targetValue(ATTEMPT3, 'ExchangeSegment'), 'NSE_EQ');
    assert.equal(targetValue(ATTEMPT3, 'Isin'), 'INE009A01021');
    assert.equal(targetValue(ATTEMPT3, 'SecurityId'), '1594');
  });

  it('a divergent identity is still caught — the check is not vacuous', () => {
    const identity = {
      companyId: 'EQ_INFY_IN',
      exchangeSegment: 'NSE_EQ',
      isin: 'INE009A01021',
      dhanSecurityId: '1594',
    };
    const body = { companyId: 'EQ_THYROCARE_IN', exchangeSegment: 'NSE_EQ', isin: 'INE594H01019' };
    const r = evaluateSentIdentity(identity, body);
    assert.equal(r.consistent, false);
    assert.equal(r.reason, 'IDENTITY_MISMATCH');
  });
});

// ── The validator's fail-closed contract is preserved ──────────────────────────────────

describe('VL-WIRE-02: fail-closed behaviour is unchanged', () => {
  const body = { companyId: 'EQ_INFY_IN', exchangeSegment: 'NSE_EQ', isin: 'INE009A01021' };

  it('a missing recorded identity still fails with NO_RECORDED_IDENTITY', () => {
    for (const absent of [null, undefined]) {
      const r = evaluateSentIdentity(absent, body);
      assert.equal(r.consistent, false);
      assert.equal(r.reason, 'NO_RECORDED_IDENTITY');
    }
  });

  it('a non-object recorded identity still fails closed', () => {
    const r = evaluateSentIdentity('EQ_INFY_IN', body);
    assert.equal(r.consistent, false);
    assert.equal(r.reason, 'NO_RECORDED_IDENTITY');
  });

  it('a missing sent body still fails with NO_SENT_BODY', () => {
    const r = evaluateSentIdentity({ companyId: 'EQ_INFY_IN' }, null);
    assert.equal(r.consistent, false);
    assert.equal(r.reason, 'NO_SENT_BODY');
  });

  it('the validator still consults request.identity and the extracted predicate', () => {
    const src = read(`${SCRIPTS}/w17-validate.mjs`);
    assert.ok(src.includes('obs.request?.identity'), 'VL-WIRE-02 must read the recorded identity');
    assert.ok(src.includes('evaluateSentIdentity'), 'the extracted predicate must remain in use');
    assert.ok(
      !src.includes("sentBody.companyId === 'EQ_INFY_IN'"),
      'the hardcoded Infosys literal must not return'
    );
  });
});

// ── The schema declares the identity block without invalidating older records ─────────

describe('observation schema: identity is declared but not required', () => {
  const schema = JSON.parse(read(SCHEMA));
  const request = schema.properties.request;

  it('declares request.identity', () => {
    assert.ok(request.properties.identity, 'request.identity must be declared');
    assert.equal(request.properties.identity.type, 'object');
  });

  it('requires all four identity fields WITHIN the identity object', () => {
    assert.deepEqual(
      [...request.properties.identity.required].sort(),
      ['companyId', 'dhanSecurityId', 'exchangeSegment', 'isin']
    );
  });

  it('does NOT add identity to request.required, so earlier observations stay valid', () => {
    assert.equal(
      request.required.includes('identity'),
      false,
      'adding identity to request.required would invalidate every pre-fix observation'
    );
    assert.deepEqual([...request.required].sort(), [
      'callerFromDate',
      'callerToDate',
      'daemonBoundBody',
      'daemonBoundBodySha256',
      'vendorExclusiveToDate',
    ]);
  });

  it('constrains isin and the security id to non-empty strings', () => {
    const id = request.properties.identity.properties;
    assert.equal(id.companyId.minLength, 1);
    assert.equal(id.exchangeSegment.minLength, 1);
    assert.equal(id.dhanSecurityId.minLength, 1);
    assert.match('INE009A01021', new RegExp(id.isin.pattern));
    assert.doesNotMatch('NOT-AN-ISIN', new RegExp(id.isin.pattern));
  });
});
