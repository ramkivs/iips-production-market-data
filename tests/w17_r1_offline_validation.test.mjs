import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contentDigestForTest, validateObservation } from '../evidence/dhan-w17-e4/scripts/w17-validate.mjs';
import { makeObservationResponse, verifyOfflineValidation } from '../evidence/dhan-w17-e4/scripts/w17-r1-capture.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');

test('synthetic R1 response survives the real offline validator and exact-byte verification', () => {
  const dir = mkdtempSync(join(tmpdir(), 'w17-r1-validation-'));
  try {
    const rawDir = join(dir, 'raw'); mkdirSync(rawDir);
    const correlationId = '4c982ae1-3bd0-4a0d-a6e5-4f7c15ea1dd9';
    const requestBody = JSON.stringify({ securityId: '1594', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', expiryCode: 0, fromDate: '2026-11-26', toDate: '2026-11-27' });
    const rawBody = JSON.stringify({ synthetic: true });
    writeFileSync(join(rawDir, 'raw-exchange-synthetic.json'), JSON.stringify({
      recordId: 'DHAN-HTTP-RAW-EXCHANGE', correlationId, exchangeSequence: 1, outcome: 'RESPONSE_RECEIVED',
      request: { body: requestBody, bodySha256: sha(requestBody), redactedHeaderNames: ['access-token', 'client-id'] },
      response: { httpStatus: 200, bodyText: rawBody, bodySha256: sha(rawBody), bodyBytes: Buffer.byteLength(rawBody), parseableJson: true },
    }));
    const candle = { companyId: 'EQ_INFY_IN', symbol: 'INFY', interval: '1d',
      candleStart: '2026-11-25T18:30:00.000Z', candleEnd: '2026-11-26T18:30:00.000Z',
      open: 10, high: 11, low: 9, close: 10, volume: 100, isAdjusted: false,
      securityIdentity: { securityId: 'ISIN:INE009A01021:EQ' } };
    const contentDigest = contentDigestForTest([candle]);
    const body = { ok: true, result: { correlationId, candles: [candle], returnedCandleCount: 1,
      coverageClaim: 'ACCESS_PENDING_UNVERIFIED', provenance: { servedFromCache: false,
        retrievalTimestamp: '2026-12-01T00:00:00.000Z', revision: { contentDigest } } } };
    const identity = { companyId: 'EQ_INFY_IN', exchangeSegment: 'NSE_EQ', isin: 'INE009A01021' };
    const obs = { schemaVersion: 1, recordId: 'DHAN-W17-E4-OBSERVATION', observationId: 'SYNTHETIC-ONLY', correlationId,
      invocation: { route: 'POST /v1/historical', interval: '1D', requestsIssued: 1, retried: false },
      request: { identity, daemonBoundBody: JSON.stringify({ ...identity, interval: '1D', fromDate: '2026-11-26', toDate: '2026-11-26', forceRefresh: true }),
        callerFromDate: '2026-11-26', callerToDate: '2026-11-26', vendorExclusiveToDate: '2026-11-27' },
      response: makeObservationResponse({ status: 200, contentType: 'application/json', receivedAtUtc: '2026-12-01T00:00:00.000Z', body, responseText: JSON.stringify(body) }),
      outcome: { classification: 'SUCCESS', ok: true, vendorHttpStatus: null },
      rawVendorCapture: { available: true, captureRoot: rawDir, correlationId, exchangeCount: 1, exchanges: [] } };
    const observationPath = join(dir, 'observation.json');
    writeFileSync(observationPath, JSON.stringify(obs));
    const observationSha256 = sha(readFileSync(observationPath));
    const validation = validateObservation(observationPath, { rawCaptureDir: rawDir });
    validation.revalidationProvenance = { mode: 'OFFLINE_VALIDATION', vendorRequestIssued: false, observationPath, observationSha256, rawCaptureDir: rawDir, correlationId };
    const expected = { observationPath, observationSha256, ...identity, fromDate: '2026-11-26', toDate: '2026-11-26' };
    const result = verifyOfflineValidation(obs, validation, expected);
    assert.equal(result.ok, true, result.errors.join('; '));
    assert.equal(validation.qualification.vendorStatus, 'NOT_VENDOR_QUALIFIED');
    assert.equal(verifyOfflineValidation({ ...obs, response: { ...obs.response, bodyText: '{}' } }, validation, expected).ok, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
