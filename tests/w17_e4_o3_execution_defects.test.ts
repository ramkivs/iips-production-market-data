import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

// The evidence scripts are plain .mjs with no type declarations; the harness loads them
// through pathToFileURL the same way the W-17 scripts do (see fd3eef2).
import { pathToFileURL } from 'node:url';
const { evaluateSentIdentity } = (await import(
  pathToFileURL(resolve(process.cwd(), 'evidence/dhan-w17-e4/scripts/w17-common.mjs')).href
)) as { evaluateSentIdentity: (a: unknown, b: unknown) => { consistent: boolean; reason: string | null; detail: string } };
import {
  createMarketDataHttpServer,
  MARKET_DATA_ROUTES,
} from '../src/providers/dhan/dhan_market_data_http.js';
import { TRACE_HEADER_VERSION, TRACE_HEADER_ACTION } from '../src/providers/dhan/dhan_trace.js';

/**
 * W-17 E4 O3 — the 2026-12-04 Windows execution.
 *
 * Two live historical requests were consumed with HTTP 400, an empty body and no matching
 * raw capture. These tests pin the defects that produced that outcome, so the same request
 * shape cannot silently be sent again.
 */

const ROOT = resolve(process.cwd());
const readText = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const THYROCARE_SCRIPT = 'evidence/dhan-w17-e4/scripts/thyrocare/Invoke-W17E4-Thyrocare.ps1';
const VALIDATOR = 'evidence/dhan-w17-e4/scripts/w17-validate.mjs';
const PREFLIGHT = 'evidence/dhan-w17-e4/scripts/w17-preflight.mjs';

// ── Defect 1: the script omitted the W-24 trace version header ────────────────────────────

describe('O3-RC-1: the execution script satisfies the full trace contract', () => {
  const src = readText(THYROCARE_SCRIPT);

  it('sends X-IIPS-Trace-Version alongside X-IIPS-Action-Id', () => {
    assert.ok(
      src.includes("'X-IIPS-Trace-Version' = '1'"),
      'omitting the version header makes the daemon reject the request with CONTRACT_MISMATCH before transport'
    );
    assert.ok(src.includes("'X-IIPS-Action-Id'     = $correlationId"));
  });

  it('documents that the action id is the capture correlation id', () => {
    assert.match(src, /capture correlation id/);
  });
});

// ── Defect 2: invalid dynamic environment-variable references ─────────────────────────────

describe('O3-RC-2: the script resolves environment variables correctly', () => {
  const src = readText(THYROCARE_SCRIPT);

  it('contains no $env:<expression> dynamic reference', () => {
    // `$env:$TokenEnv` is not valid PowerShell: the env drive does not accept a variable
    // for the variable name, so the token read as $null and the script aborted with
    // "transport token missing" on hosts where the token was present.
    // Ignore comment lines: the fix's own explanation quotes the invalid form.
    const code = src
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    assert.ok(!/\$env:\$/.test(code), 'found a dynamic $env: reference in executable code');
  });

  it('reads the token and capture path through the environment provider', () => {
    // The exact form validated on the Windows host (Windows PowerShell 5.1). The no-scope
    // overload searches Process, then User, then Machine.
    assert.ok(
      src.includes('$token = [string] [Environment]::GetEnvironmentVariable($TokenEnv)'),
      'the token must be read via the provider, in the form exercised on the host'
    );
    assert.ok(
      src.includes('$captureEnv = [string] [Environment]::GetEnvironmentVariable($CaptureEnv)'),
      'the capture path must be read via the provider, in the form exercised on the host'
    );
  });

  it('the resolved token is validated after lookup, so a null read still fails closed', () => {
    const idx = src.indexOf('$token = [string] [Environment]::GetEnvironmentVariable($TokenEnv)');
    const guard = src.indexOf('IsNullOrWhiteSpace($token)', idx);
    assert.ok(idx > 0 && guard > idx, 'a failed lookup must still abort before any request');
  });
});

// ── Defect 3: the diagnostic body was lost on a non-2xx response ──────────────────────────

describe('O3-RC-3: a non-2xx response keeps its diagnostic body', () => {
  const src = readText(THYROCARE_SCRIPT);

  it('handles both PowerShell 5.1 and 7 error response shapes', () => {
    assert.ok(src.includes('GetResponseStream'), 'Windows PowerShell 5.1: HttpWebResponse');
    assert.ok(src.includes('ReadAsStringAsync'), 'PowerShell 7: HttpResponseMessage');
  });

  it('records how the body was captured, and any transport error', () => {
    assert.ok(src.includes('bodyCaptureMethod'));
    assert.ok(src.includes('transportError = $transportError'));
  });

  it('records the daemon failure code, message and origin', () => {
    assert.ok(src.includes('daemonFailureCode'));
    assert.ok(src.includes('DAEMON_PRE_EGRESS'));
    assert.ok(src.includes('VENDOR_RESPONSE'));
  });

  it('no longer swallows the error body in a bare catch', () => {
    // The previous catch had a single `try { ... } catch { }` around the stream read, so a
    // PowerShell 7 response object threw, was swallowed, and the record claimed bodyBytes 0.
    assert.ok(
      !/catch \{ \}\s*\n\s*\}\s*\n\s*\} finally/.test(src),
      'the silent single-shape catch must be gone'
    );
    assert.ok(src.includes('ERROR_BODY_UNREADABLE'), 'an unreadable body must be reported, not silently dropped');
  });
});

// ── Defect 4: the observation could not be traced to an identity or a commit ──────────────

describe('O3-RC-4: the observation records its own identity and HEAD', () => {
  const src = readText(THYROCARE_SCRIPT);

  it('records the identity that was sent', () => {
    assert.ok(src.includes('identity              = [ordered]@{'));
    for (const field of ['companyId', 'exchangeSegment', 'isin', 'dhanSecurityId']) {
      assert.ok(src.includes(`            ${field}`), `request.identity must carry ${field}`);
    }
  });

  it('resolves the real repository HEAD instead of hardcoding UNRECORDED', () => {
    assert.ok(src.includes('git -C $IpdRoot rev-parse HEAD'));
    assert.ok(!src.includes("repositoryHead = 'UNRECORDED'"), 'the constant fallback must not be the only path');
  });

  it('cross-checks the companyId/ISIN pairing before sending', () => {
    assert.ok(src.includes('identity pairing is inconsistent'));
  });
});

// ── Defect 7: the candle claim was not contingent on the capture join ────────────────────

describe('O3-RC-7: no candle claim without a joined raw exchange', () => {
  const src = readText(THYROCARE_SCRIPT);

  it('writes the observation only after the capture join', () => {
    const joinIdx = src.indexOf("# -- 08 capture join");
    const writeIdx = src.indexOf('observation written: $obsPath');
    assert.ok(joinIdx > 0 && writeIdx > joinIdx, 'the observation must be written after step 08');
  });

  it('records the real join outcome instead of a placeholder', () => {
    assert.ok(
      !src.includes("available      = $false\n        captureRoot"),
      'the step-07 placeholder must not survive into the record'
    );
    assert.ok(src.includes('$captureJoined'));
    assert.ok(src.includes('$observation.rawVendorCapture'));
    assert.ok(src.includes('$observation.evidenceStatus'));
  });

  it('distinguishes joined/candles, joined/empty, and not-joined', () => {
    for (const status of ['CAPTURE_JOINED_WITH_CANDLES', 'CAPTURE_JOINED_EMPTY', 'NO_CAPTURE_JOINED']) {
      assert.ok(src.includes(status), `${status} must be recorded`);
    }
  });

  it('marks the candle claim non-auditable when the capture is missing', () => {
    assert.ok(src.includes('candleClaimIsAuditable'));
    assert.match(src, /\$captureJoined -and \$null -ne \$returnedCount/);
  });

  it('exits non-zero when a successful request was not captured', () => {
    assert.ok(src.includes("if (-not $captureJoined) { exit 5 }"), 'an uncaptured success must not exit 0');
    const exit4 = src.indexOf("if ($classification -ne 'SUCCESS') { exit 4 }");
    const exit5 = src.indexOf("if (-not $captureJoined) { exit 5 }");
    assert.ok(exit4 > 0 && exit5 > exit4, 'the capture gate must follow the response gate');
  });

  it('never instructs a re-send to obtain a capture', () => {
    assert.match(src, /do not re-send a request to/);
  });
});

// ── Defect 5: the validator asserted a hardcoded Infosys identity ────────────────────────

describe('O3-RC-5: the validator no longer asserts Infosys for every execution', () => {
  const src = readText(VALIDATOR);

  it('does not compare the sent identity against a literal company id', () => {
    assert.ok(!src.includes("sentBody.companyId === 'EQ_INFY_IN'"), 'the hardcoded Infosys comparison must be gone');
  });

  it('uses the extracted, testable consistency check', () => {
    assert.ok(src.includes('evaluateSentIdentity'));
    assert.ok(src.includes('Sent identity equals the identity recorded in the observation'));
  });
});

describe('O3-RC-5: evaluateSentIdentity — negative cases', () => {
  const thyrocare = {
    companyId: 'EQ_THYROCARE_IN',
    exchangeSegment: 'NSE_EQ',
    isin: 'INE594H01019',
  };
  const body = {
    companyId: 'EQ_THYROCARE_IN',
    exchangeSegment: 'NSE_EQ',
    isin: 'INE594H01019',
    interval: '1D',
  };

  it('accepts a correctly recorded THYROCARE identity (the old gate failed this)', () => {
    assert.equal(evaluateSentIdentity(thyrocare, body).consistent, true);
  });

  it('accepts INFY_CONTROL on the same terms', () => {
    const infy = { companyId: 'EQ_INFY_IN', exchangeSegment: 'NSE_EQ', isin: 'INE009A01021' };
    assert.equal(
      evaluateSentIdentity(infy, { ...infy, interval: '1D' }).consistent,
      true
    );
  });

  it('fails when the sent body carries a different companyId', () => {
    const r = evaluateSentIdentity(thyrocare, { ...body, companyId: 'EQ_INFY_IN' });
    assert.equal(r.consistent, false);
    assert.equal(r.reason, 'IDENTITY_MISMATCH');
  });

  it('fails when the sent body carries a different ISIN', () => {
    const r = evaluateSentIdentity(thyrocare, { ...body, isin: 'INE009A01021' });
    assert.equal(r.consistent, false);
  });

  it('fails when the observation records no identity at all', () => {
    const r = evaluateSentIdentity(null, body);
    assert.equal(r.consistent, false);
    assert.equal(r.reason, 'NO_RECORDED_IDENTITY');
  });

  it('fails when there is no sent body', () => {
    const r = evaluateSentIdentity(thyrocare, null);
    assert.equal(r.consistent, false);
    assert.equal(r.reason, 'NO_SENT_BODY');
  });
});

// ── Defect 6: the preflight never validated the parameterised target set ────────────────

describe('O3-RC-6: the preflight gates every target the script can send', () => {
  const src = readText(PREFLIGHT);

  it('declares the O3 target gates', () => {
    for (const gate of ['PF-ID-06', 'PF-ID-07', 'PF-ID-08']) {
      assert.ok(src.includes(`'${gate}'`), `${gate} must exist`);
    }
  });

  it('validates the union of declared targets, not only the legacy Infosys block', () => {
    assert.ok(src.includes('o3ThyrocareTarget'));
    assert.ok(src.includes('THYROCARE') && src.includes('INFY_CONTROL'));
  });

  it('rejects an ISIN claimed by more than one company', () => {
    assert.match(src, /No ISIN is claimed by more than one company identity/);
  });
});

// ── Defect 8: the preflight can catch RC-1 before a request is authorised ──────────────

describe('O3-RC-8: PF-TRACE gates run before any request is authorised', () => {
  const src = readText(PREFLIGHT);

  it('declares PF-TRACE-01/02/03', () => {
    for (const gate of ['PF-TRACE-01', 'PF-TRACE-02', 'PF-TRACE-03']) {
      assert.ok(src.includes(`'${gate}'`), `${gate} must exist`);
    }
  });

  it('is invoked from the preflight run, not merely defined', () => {
    assert.match(src, /checkExecutionTraceContract\(\);/);
  });

  it('inspects the same script that will spend the request', () => {
    assert.ok(src.includes("scripts/thyrocare/Invoke-W17E4-Thyrocare.ps1"));
  });
});

// ── The daemon behaviour itself: reproduce the exact 400, and prove the fix ──────────────

describe('O3-RC-1: daemon rejects an incomplete trace before any transport', () => {
  let server: ReturnType<typeof createServer>;
  let base: string;
  let transportCalls = 0;
  const token = 'w17-o3-regression-token-0123456789';

  const body = JSON.stringify({
    companyId: 'EQ_THYROCARE_IN',
    exchangeSegment: 'NSE_EQ',
    isin: 'INE594H01019',
    interval: '1D',
    fromDate: '2025-11-14',
    toDate: '2025-12-12',
  });

  before(async () => {
    // The service is a stub: these tests are about the boundary, and a real service would
    // try to resolve identity against a registry this suite does not need.
    const service = {
      getQuote: async () => ({ ok: false, failure: { code: 'UNRESOLVED_INSTRUMENT', message: 'stub' } }),
      getHistorical: async () => {
        transportCalls += 1;
        return { ok: false, failure: { code: 'MALFORMED_REQUEST', message: 'stub reached' } };
      },
      health: async () => ({ service: 'UP' }),
    };
    server = createMarketDataHttpServer({
      service: service as never,
      token,
      host: '127.0.0.1',
      env: {},
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  async function post(headers: Record<string, string>) {
    const res = await fetch(`${base}${MARKET_DATA_ROUTES.historical}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...headers },
      body,
    });
    return { status: res.status, body: (await res.json()) as { error?: { code?: string } } };
  }

  it('action id alone yields HTTP 400 CONTRACT_MISMATCH and never reaches the service', async () => {
    transportCalls = 0;
    const r = await post({ [TRACE_HEADER_ACTION]: '21702b84-daa0-412d-b74d-3fe441ad9695' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error?.code, 'CONTRACT_MISMATCH');
    assert.equal(transportCalls, 0, 'the request must not reach the service');
  });

  it('both trace headers are accepted (the shape the fixed script sends)', async () => {
    transportCalls = 0;
    const r = await post({
      [TRACE_HEADER_VERSION]: '1',
      [TRACE_HEADER_ACTION]: '21702b84-daa0-412d-b74d-3fe441ad9695',
    });
    assert.notEqual(r.status, 400);
    assert.equal(transportCalls, 1, 'the request reaches the service once the contract holds');
  });

  it('a non-uuid action id is still rejected, so the fix did not weaken the contract', async () => {
    transportCalls = 0;
    const r = await post({ [TRACE_HEADER_VERSION]: '1', [TRACE_HEADER_ACTION]: 'not-a-uuid' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error?.code, 'CONTRACT_MISMATCH');
  });

  it('no trace headers at all remains the documented untraced path', async () => {
    transportCalls = 0;
    const r = await post({});
    assert.notEqual(r.status, 400);
    assert.equal(transportCalls, 1);
  });
});
