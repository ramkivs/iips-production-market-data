/**
 * Institutional Investment Platform System (IIPS)
 * Dhan raw HTTP exchange capture — focused suite
 *
 * Covers the four required scenarios: successful responses, HTTP errors, malformed
 * responses, and capture-to-observation correlation. Everything here is synthetic and
 * offline; no vendor call is made and no credential is real.
 */

import { describe, it } from 'node:test';
import * as assert from 'node:assert';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DhanApiClient,
  DhanHistoricalAdapter,
  DhanHttpCaptureDocument,
  DhanHttpTransport,
  DhanHttpRequest,
  DhanHttpResponse,
  DhanInstrumentMapping,
  DhanInstrumentRegistry,
  DHAN_HTTP_CAPTURE_ENV,
  DHAN_HTTP_CAPTURE_REDACTION,
  captureDigest,
  captureIsSecretFree,
  redactCaptureHeaders,
  resolveHttpCapturePath,
} from '../src/index.js';
import { buildDhanHistoricalRequestBody } from '../src/providers/dhan/dhan_historical_dto.js';

const HISTORICAL_PATH = '/charts/historical';
const ACCESS_TOKEN = 'synthetic-access-token-abcdef123456';
const CLIENT_ID = 'synthetic-client-id-987654';
/**
 * The production client redacts credential headers UNCONDITIONALLY, so capture never
 * changes behaviour. This client applies the same redaction over a full header set,
 * which lets the assertions below prove redaction rather than assume it.
 */
delete (process.env as Record<string, string | undefined>)[DHAN_HTTP_CAPTURE_ENV];

const MAPPING: DhanInstrumentMapping = {
  companyId: 'COMP-SYNTH-A',
  isin: 'INE000SYNTH1',
  securityId: 'ISIN:INE000SYNTH1:EQ',
  exchange: 'NSE',
  symbol: 'SYNTHA',
  exchangeSegment: 'NSE_EQ',
  dhanSecurityId: 'SYNTH-NSE-EQ-1001',
  mappingProvenance: 'SYNTHETIC_PRE_ACCESS_FIXTURE',
  instrumentType: 'EQUITY',
  active: true,
};

const T0 = Date.UTC(2026, 11, 2) / 1000;
const T1 = Date.UTC(2026, 11, 3) / 1000;
const T2 = Date.UTC(2026, 11, 4) / 1000;

/** A synthetic three-candle vendor payload covering the W-17 candidate window. */
const VENDOR_PAYLOAD = {
  timestamp: [T0, T1, T2],
  open: [1500, 1512, 1510],
  high: [1520, 1525, 1518],
  low: [1495, 1508, 1502],
  close: [1512, 1510, 1515],
  volume: [120000, 98000, 105000],
};

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), 'iips-http-capture-'));
}

function registry(): DhanInstrumentRegistry {
  const r = new DhanInstrumentRegistry();
  r.register(MAPPING);
  return r;
}

function makeClient(options: {
  transport: DhanHttpTransport;
  captureRoot?: string;
  now?: () => number;
  /**
   * Supplying an `expiresAt` is what makes the D-2 re-read grant applicable: without one
   * the credential session takes the no-expiry path and never spends its single budget,
   * so a 401 would latch instead of retrying.
   */
  withExpiry?: boolean;
}): DhanApiClient {
  const material = {
    accessToken: ACCESS_TOKEN,
    clientId: CLIENT_ID,
    ...(options.withExpiry ? { expiresAt: '2027-01-01T00:00:00.000Z' } : {}),
  };
  return new DhanApiClient({
    config: {
      baseUrl: 'https://synthetic.invalid',
      timeoutMs: 1000,
      readiness: 'PRE_ACCESS_CREDENTIALS_UNAVAILABLE',
    } as never,
    transport: options.transport,
    credentialResolver: {
      resolve: async () => material,
    } as never,
    httpCaptureEnv:
      options.captureRoot === undefined ? {} : { [DHAN_HTTP_CAPTURE_ENV]: options.captureRoot },
    ...(options.now ? { now: options.now } : {}),
  });
}

function responseTransport(status: number, bodyText: string): DhanHttpTransport {
  return {
    async send(_req: DhanHttpRequest): Promise<DhanHttpResponse> {
      return { status, bodyText };
    },
  };
}

/** Reads the single capture document written under `root`. */
function readCaptures(root: string): DhanHttpCaptureDocument[] {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((f) => f.startsWith('raw-exchange-') && f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(root, f), 'utf8')) as DhanHttpCaptureDocument);
}

// ---------------------------------------------------------------------------

describe('DHAN raw HTTP capture — enabling and redaction', () => {
  it('capture is inert unless the path is configured', () => {
    assert.equal(resolveHttpCapturePath({}), undefined);
    assert.equal(resolveHttpCapturePath({ [DHAN_HTTP_CAPTURE_ENV]: '' }), undefined);
    assert.equal(resolveHttpCapturePath({ [DHAN_HTTP_CAPTURE_ENV]: '   ' }), undefined);
    assert.equal(resolveHttpCapturePath({ [DHAN_HTTP_CAPTURE_ENV]: '/tmp/x' }), '/tmp/x');
  });

  it('credential header values are redacted, names retained, on a case-insensitive match', () => {
    const { headers, redactedHeaderNames } = redactCaptureHeaders({
      'Content-Type': 'application/json',
      'Access-Token': ACCESS_TOKEN,
      'client-id': CLIENT_ID,
    });
    const byName = new Map(headers.map((h) => [h.name.toLowerCase(), h.value]));
    assert.equal(byName.get('content-type'), 'application/json');
    assert.equal(byName.get('access-token'), DHAN_HTTP_CAPTURE_REDACTION);
    assert.equal(byName.get('client-id'), DHAN_HTTP_CAPTURE_REDACTION);
    assert.deepEqual([...redactedHeaderNames], ['access-token', 'client-id']);

    const serialized = JSON.stringify(headers);
    assert.ok(!serialized.includes(ACCESS_TOKEN));
    assert.ok(!serialized.includes(CLIENT_ID));
    assert.ok(captureIsSecretFree(serialized, [ACCESS_TOKEN, CLIENT_ID]));
  });

  it('the secret-free check is a real check, not a formality', () => {
    assert.equal(captureIsSecretFree(JSON.stringify({ v: ACCESS_TOKEN }), [ACCESS_TOKEN]), false);
    // Short values are ignored: they would match by accident and prove nothing.
    assert.equal(captureIsSecretFree('anything', ['abc']), true);
  });

  it('no capture directory is created when capture is disabled', async () => {
    const root = tempRoot();
    try {
      const client = makeClient({ transport: responseTransport(200, JSON.stringify(VENDOR_PAYLOAD)) });
      const res = await client.executeJsonPost(HISTORICAL_PATH, '{}');
      assert.ok(res.ok);
      assert.equal(client.getHttpCaptureSummary().enabled, false);
      assert.equal(client.getHttpCaptureSummary().capturesWritten, 0);
      assert.deepEqual(readCaptures(root), []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('DHAN raw HTTP capture — successful response', () => {
  it('records request body, original status, original body and both timestamps', async () => {
    const root = tempRoot();
    try {
      // A clock that advances so request/response instants are distinguishable.
      let t = Date.UTC(2026, 11, 4, 10, 0, 0);
      const client = makeClient({
        transport: responseTransport(200, JSON.stringify(VENDOR_PAYLOAD)),
        captureRoot: root,
        now: () => (t += 25),
      });
      const requestBody = buildDhanHistoricalRequestBody({
        dhanSecurityId: 'SYNTH-NSE-EQ-1001',
        exchangeSegment: 'NSE_EQ',
        interval: '1D',
        fromDate: '2026-12-02',
        toDate: '2026-12-04',
      });
      const res = await client.executeJsonPost(HISTORICAL_PATH, requestBody, { correlationId: 'corr-success-1' });
      assert.ok(res.ok);

      const captures = readCaptures(root);
      assert.equal(captures.length, 1);
      const doc = captures[0]!;

      assert.equal(doc.schemaVersion, 1);
      assert.equal(doc.recordId, 'DHAN-HTTP-RAW-EXCHANGE');
      assert.equal(doc.correlationId, 'corr-success-1');
      assert.equal(doc.outcome, 'RESPONSE_RECEIVED');
      assert.equal(doc.vendorStatus, 'NOT_VENDOR_QUALIFIED');

      // 1. Actual outbound request body, verbatim, with a matching digest.
      assert.equal(doc.request.body, requestBody);
      assert.equal(doc.request.bodySha256, captureDigest(requestBody));
      assert.equal(doc.request.pathSuffix, HISTORICAL_PATH);
      assert.equal(doc.request.method, 'POST');

      // 2. Original vendor status, before any IPD mapping.
      assert.equal(doc.response!.httpStatus, 200);

      // 3. Original body before adapter normalization — still the columnar vendor shape.
      const original = JSON.parse(doc.response!.bodyText);
      assert.deepEqual(original, VENDOR_PAYLOAD);
      assert.equal(doc.response!.bodySha256, captureDigest(doc.response!.bodyText));
      assert.equal(doc.response!.parseableJson, true);

      // 4. Both timestamps present and ordered.
      assert.ok(Date.parse(doc.request.sentAtUtc) <= Date.parse(doc.response!.receivedAtUtc));
      assert.equal(doc.response!.latencyMs, doc.response!.receivedAtEpochMs - doc.request.sentAtEpochMs);

      // Credentials never reach disk, and the fact of redaction is recorded.
      const onDisk = readFileSync(join(root, 'raw-exchange-corr-success-1-e1.json'), 'utf8');
      assert.ok(!onDisk.includes(ACCESS_TOKEN));
      assert.ok(!onDisk.includes(CLIENT_ID));
      assert.deepEqual([...doc.request.redactedHeaderNames], ['access-token', 'client-id']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('DHAN raw HTTP capture — HTTP error', () => {
  it('preserves the vendor status and the vendor error body verbatim', async () => {
    const root = tempRoot();
    try {
      const vendorError = { errorCode: 'DH-904', errorMessage: 'Rate limit exceeded', status: 'failed' };
      const client = makeClient({
        transport: responseTransport(429, JSON.stringify(vendorError)),
        captureRoot: root,
      });
      const res = await client.executeJsonPost(HISTORICAL_PATH, '{"securityId":"1"}', {
        correlationId: 'corr-http-429',
      });
      assert.ok(!res.ok, 'a 429 must fail closed');

      const doc = readCaptures(root)[0]!;
      // The ORIGINAL status survives even though the client mapped it to a failure code.
      assert.equal(doc.response!.httpStatus, 429);
      assert.equal(doc.outcome, 'RESPONSE_RECEIVED');
      assert.deepEqual(JSON.parse(doc.response!.bodyText), vendorError);
      // The vendor error text is never mistaken for an IPD failure code.
      assert.equal(res.failure.code, 'RATE_LIMITED');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('captures a 401 rejection before the bounded retry replaces the credential material', async () => {
    const root = tempRoot();
    try {
      let call = 0;
      const transport: DhanHttpTransport = {
        async send(_req: DhanHttpRequest): Promise<DhanHttpResponse> {
          call += 1;
          if (call === 1) return { status: 401, bodyText: '{"errorMessage":"bad token"}' };
          return { status: 200, bodyText: JSON.stringify(VENDOR_PAYLOAD) };
        },
      };
      const client = makeClient({ transport, captureRoot: root, withExpiry: true });
      await client.executeJsonPost(HISTORICAL_PATH, '{}', { correlationId: 'corr-401' });

      const captures = readCaptures(root).sort((a, b) => a.exchangeSequence - b.exchangeSequence);
      // ONE correlation id legitimately spans BOTH exchanges, and each attempt gets its
      // own document — the retry must not overwrite the rejection it followed.
      assert.equal(captures.length, 2);
      assert.equal(captures[0]!.correlationId, 'corr-401');
      assert.equal(captures[1]!.correlationId, 'corr-401');
      assert.equal(captures[0]!.exchangeSequence, 1);
      assert.equal(captures[1]!.exchangeSequence, 2);
      assert.equal(captures[0]!.response!.httpStatus, 401);
      assert.equal(captures[1]!.response!.httpStatus, 200);
      // The rejected attempt's body is retained even though the retry succeeded.
      assert.match(captures[0]!.response!.bodyText, /bad token/);
      // Distinct files on disk, so neither exchange was destroyed.
      const files = readdirSync(root).filter((f) => f.startsWith('raw-exchange-'));
      assert.equal(files.length, 2);
      assert.deepEqual(files.sort(), [
        'raw-exchange-corr-401-e1.json',
        'raw-exchange-corr-401-e2.json',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('DHAN raw HTTP capture — malformed response', () => {
  it('retains a non-JSON body verbatim and flags it unparseable', async () => {
    const root = tempRoot();
    try {
      const notJson = '<html><body>502 Bad Gateway</body></html>';
      const client = makeClient({ transport: responseTransport(200, notJson), captureRoot: root });
      const res = await client.executeJsonPost(HISTORICAL_PATH, '{}', { correlationId: 'corr-malformed' });
      assert.ok(!res.ok);
      assert.equal(res.failure.code, 'MALFORMED_RESPONSE');

      const doc = readCaptures(root)[0]!;
      // The exact bytes survive: this is the evidence JSON.parse would otherwise destroy.
      assert.equal(doc.response!.bodyText, notJson);
      assert.equal(doc.response!.bodySha256, captureDigest(notJson));
      assert.equal(doc.response!.parseableJson, false);
      assert.equal(doc.response!.httpStatus, 200);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('retains a truncated JSON body rather than discarding it', async () => {
    const root = tempRoot();
    try {
      const truncated = '{"open":[1,2,3],"high":[';
      const client = makeClient({ transport: responseTransport(200, truncated), captureRoot: root });
      await client.executeJsonPost(HISTORICAL_PATH, '{}', { correlationId: 'corr-truncated' });
      const doc = readCaptures(root)[0]!;
      assert.equal(doc.response!.bodyText, truncated);
      assert.equal(doc.response!.parseableJson, false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('captures a transport failure with the request retained and no response claimed', async () => {
    const root = tempRoot();
    try {
      const transport: DhanHttpTransport = {
        async send(): Promise<DhanHttpResponse> {
          const err = new Error('simulated socket hang up');
          (err as { code?: string }).code = 'ECONNRESET';
          throw err;
        },
      };
      const client = makeClient({ transport, captureRoot: root });
      const res = await client.executeJsonPost(HISTORICAL_PATH, '{"a":1}', { correlationId: 'corr-transport' });
      assert.ok(!res.ok);

      const doc = readCaptures(root)[0]!;
      assert.equal(doc.outcome, 'TRANSPORT_FAILURE');
      assert.equal(doc.response, null);
      // The request still crossed the wire, so it is still evidence.
      assert.equal(doc.request.body, '{"a":1}');
      assert.equal(doc.transportFailure!.errorClass, 'Error');
      assert.equal(doc.transportFailure!.message, 'ECONNRESET');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('DHAN raw HTTP capture — correlation with the normalized observation', () => {
  it('one correlation id spans the raw exchange and the canonical observation', async () => {
    const root = tempRoot();
    try {
      const client = makeClient({
        transport: responseTransport(200, JSON.stringify(VENDOR_PAYLOAD)),
        captureRoot: root,
      });
      const adapter = new DhanHistoricalAdapter({ client, instrumentRegistry: registry() });

      const result = await adapter.fetchDailyCandles(
        { companyId: 'COMP-SYNTH-A', interval: '1D', fromDate: '2026-12-02', toDate: '2026-12-04', exchangeSegment: 'NSE_EQ', isin: 'INE000SYNTH1' },
        { correlationId: 'corr-join-1' }
      );
      assert.ok(result.ok, JSON.stringify(result));

      // The observation carries the id...
      assert.equal(result.value.correlationId, 'corr-join-1');
      // ...and exactly one raw exchange carries the same id.
      const captures = readCaptures(root);
      assert.equal(captures.length, 1);
      assert.equal(captures[0]!.correlationId, result.value.correlationId);

      // The two artifacts are IDENTIFIABLE AND SEPARATE: the raw one keeps the vendor
      // shape, the observation is canonical candles.
      const rawJson = captures[0]!.response!.bodyText;
      assert.match(rawJson, /"timestamp":\[/);
      const normalizedJson = JSON.stringify(result.value.candles);
      assert.ok(!normalizedJson.includes('"timestamp":['));
      assert.match(normalizedJson, /candleStart/);
      assert.equal(result.value.returnedCandleCount, 3);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('the raw body is re-normalizable, proving the capture is sufficient evidence', async () => {
    const root = tempRoot();
    try {
      const client = makeClient({
        transport: responseTransport(200, JSON.stringify(VENDOR_PAYLOAD)),
        captureRoot: root,
      });
      const adapter = new DhanHistoricalAdapter({ client, instrumentRegistry: registry() });
      const direct = await adapter.fetchDailyCandles(
        { companyId: 'COMP-SYNTH-A', interval: '1D', fromDate: '2026-12-02', toDate: '2026-12-04', exchangeSegment: 'NSE_EQ', isin: 'INE000SYNTH1' },
        { correlationId: 'corr-replay' }
      );
      assert.ok(direct.ok);

      // Re-run normalization from the CAPTURED body alone — no transport involved.
      const captured = readCaptures(root)[0]!;
      const replayClient = makeClient({
        transport: responseTransport(200, captured.response!.bodyText),
      });
      const replayAdapter = new DhanHistoricalAdapter({ client: replayClient, instrumentRegistry: registry() });
      const replay = await replayAdapter.fetchDailyCandles({
        companyId: 'COMP-SYNTH-A', interval: '1D', fromDate: '2026-12-02', toDate: '2026-12-04', exchangeSegment: 'NSE_EQ', isin: 'INE000SYNTH1',
      });
      assert.ok(replay.ok);
      assert.deepEqual(replay.value.candles, direct.value.candles);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('an empty vendor series is captured and stays a VALID empty observation', async () => {
    const root = tempRoot();
    try {
      const emptyPayload = { timestamp: [], open: [], high: [], low: [], close: [], volume: [] };
      const client = makeClient({
        transport: responseTransport(200, JSON.stringify(emptyPayload)),
        captureRoot: root,
      });
      const adapter = new DhanHistoricalAdapter({ client, instrumentRegistry: registry() });
      const res = await adapter.fetchDailyCandles(
        { companyId: 'COMP-SYNTH-A', interval: '1D', fromDate: '2026-12-02', toDate: '2026-12-04', exchangeSegment: 'NSE_EQ', isin: 'INE000SYNTH1' },
        { correlationId: 'corr-empty' }
      );
      assert.ok(res.ok);
      assert.equal(res.value.returnedCandleCount, 0);
      const doc = readCaptures(root)[0]!;
      assert.deepEqual(JSON.parse(doc.response!.bodyText), emptyPayload);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('a caller-supplied id is used verbatim; otherwise one is generated', async () => {
    const root = tempRoot();
    try {
      const client = makeClient({
        transport: responseTransport(200, JSON.stringify(VENDOR_PAYLOAD)),
        captureRoot: root,
      });
      await client.executeJsonPost(HISTORICAL_PATH, '{}', { correlationId: 'explicit-id' });
      await client.executeJsonPost(HISTORICAL_PATH, '{}');

      const docs = readCaptures(root).sort((a, b) => a.exchangeSequence - b.exchangeSequence);
      const ids = docs.map((c) => c.correlationId);
      assert.equal(ids.length, 2);
      assert.ok(ids.includes('explicit-id'));
      const generated = ids.find((id) => id !== 'explicit-id')!;
      assert.match(generated, /^local-[0-9a-f-]{36}$/);
      // Ids are distinct and exchanges are totally ordered.
      assert.notEqual(ids[0], ids[1]);
      assert.deepEqual(docs.map((d) => d.exchangeSequence), [1, 2]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('capture cannot change a call outcome when the destination is unwritable', async () => {
    // A path under a regular FILE can never be a directory, so every write fails.
    const root = tempRoot();
    try {
      const blocker = join(root, 'not-a-directory');
      writeFileSync(blocker, 'x');
      const client = makeClient({
        transport: responseTransport(200, JSON.stringify(VENDOR_PAYLOAD)),
        captureRoot: blocker,
      });
      const res = await client.executeJsonPost(HISTORICAL_PATH, '{}', { correlationId: 'corr-broken' });
      // The vendor call still succeeds; only the evidence write failed.
      assert.ok(res.ok);
      const summary = client.getHttpCaptureSummary();
      assert.equal(summary.capturesWritten, 0);
      assert.equal(summary.captureErrors, 1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
