import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { pairwiseDiff, verifyCapturedVendorRequest, verifyOfflineValidation, verifyBuildIdentityRecord, canBeginVendorCapture, classifyR1Pair } = await import(
  pathToFileURL(resolve('evidence/dhan-w17-e4/scripts/w17-r1-capture.mjs')).href,
);
const { createHash } = await import('node:crypto');
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const candle = { candleStart: '2026-01-01T00:00:00.000Z', interval: '1D', open: 10, high: 10, low: 10, close: 10, volume: 1 };
const pairDigests = { first: `sha256:${'a'.repeat(64)}`, second: `sha256:${'b'.repeat(64)}` };

describe('W-17 R1 false-pass regressions', () => {
  it('detects duplicate and invalid candle keys rather than allowing map overwrite', () => {
    assert.equal(pairwiseDiff([candle, candle], [{ ...candle, close: 11 }])[0].kind, 'INVALID_DUPLICATE');
    assert.equal(pairwiseDiff([{ ...candle, candleStart: '' }], [candle])[0].kind, 'INVALID_DUPLICATE');
    assert.equal(pairwiseDiff([candle], [{ ...candle, close: 11 }])[0].fields.close.after, 11);
  });

  it('requires exact raw method, full endpoint and exact vendor body', () => {
    const expectedBody = { securityId: '17032', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', expiryCode: 0, fromDate: '2026-01-01', toDate: '2026-01-02' };
    const doc = { request: { method: 'POST', pathSuffix: '/charts/historical', url: 'https://api.dhan.co/v2/charts/historical', body: JSON.stringify(expectedBody) } };
    assert.equal(verifyCapturedVendorRequest(doc, { expectedPath: '/v2/charts/historical', expectedBody }).ok, true);
    assert.equal(verifyCapturedVendorRequest({ request: { ...doc.request, body: JSON.stringify({ ...expectedBody, interval: '1D' }) } }, { expectedPath: '/v2/charts/historical', expectedBody }).ok, false);
    assert.equal(verifyCapturedVendorRequest({ request: { ...doc.request, method: 'GET' } }, { expectedPath: '/v2/charts/historical', expectedBody }).ok, false);
    assert.equal(verifyCapturedVendorRequest({ request: { ...doc.request, url: `${doc.request.url}?extra=1` } }, { expectedPath: '/v2/charts/historical', expectedBody }).ok, false);
    assert.equal(verifyCapturedVendorRequest({ request: { ...doc.request, pathSuffix: '/historical' } }, { expectedPath: '/v2/charts/historical', expectedBody }).ok, false);
    assert.equal(verifyCapturedVendorRequest({ request: { ...doc.request, url: 'https://attacker.example/v2/charts/historical' } }, { expectedPath: '/v2/charts/historical', expectedBody }).ok, false);
  });

  it('requires the persisted offline-validation result and complete exact calendar attribution', () => {
    const responseBody = { ok: true, result: { returnedCandleCount: 1, candles: [{}], correlationId: 'corr', provenance: { servedFromCache: false, retrievalTimestamp: '2026-01-01T00:00:00Z' } } };
    const bodyText = JSON.stringify(responseBody);
    const observation: any = {
      observationId: 'obs', correlationId: 'corr',
      request: { daemonBoundBody: JSON.stringify({ companyId: 'EQ_X', exchangeSegment: 'NSE_EQ', isin: 'INE000A01000', interval: '1D' }), callerFromDate: '2026-01-01', callerToDate: '2026-01-01' },
      response: { body: responseBody, bodyText, bodySha256: sha256(bodyText), bodyBytes: Buffer.byteLength(bodyText) },
      rawVendorCapture: { available: true, exchangeCount: 1, correlationId: 'corr' },
    };
    const ids = ['VL-OUT-01', 'VL-OUT-02', 'VL-OUT-03', 'VL-WIRE-01', 'VL-WIRE-02', 'VL-WIRE-03', 'VL-WIRE-04', 'VL-STR-00', 'VL-STR-02', 'VL-STR-03', 'VL-STR-04', 'VL-STR-05', 'VL-STR-06', 'VL-STR-07', 'VL-STR-01', 'VL-RAW-01', 'VL-RAW-02', 'VL-CAL-01', 'VL-CAL-03'];
    const expected: any = { observationPath: '/tmp/obs.json', observationSha256: 'f'.repeat(64), companyId: 'EQ_X', exchangeSegment: 'NSE_EQ', isin: 'INE000A01000', fromDate: '2026-01-01', toDate: '2026-01-01' };
    const validation: any = {
      schemaVersion: 1, recordId: 'DHAN-W17-E4-VALIDATION', observationId: 'obs', correlationId: 'corr', observationPath: expected.observationPath, interval: '1D',
      overallStatus: 'PASS', semanticStatus: 'PASS', consistentWithClassification: true,
      wireValidation: { verdict: 'PASS', fail: 0, blocked: 0 }, summary: { verdict: 'PASS', fail: 0, blocked: 0 },
      checks: ids.map((id) => ({ id, status: 'PASS' })),
      calendarAttribution: { status: 'ATTRIBUTED', calendarVersion: 'v1', calendarPath: 'calendar.json', dates: [{ date: '2026-01-01', attribution: 'ATTRIBUTED_OPEN', confirmsTradedSession: true }] },
      revalidationProvenance: { mode: 'OFFLINE_VALIDATION', vendorRequestIssued: false, observationPath: expected.observationPath, observationSha256: expected.observationSha256 },
    };
    assert.equal(verifyOfflineValidation(observation, validation, expected).ok, true);
    const otherBodyText = '{"ok":true}';
    assert.equal(verifyOfflineValidation({ ...observation, response: { ...observation.response, bodyText: otherBodyText, bodySha256: sha256(otherBodyText), bodyBytes: Buffer.byteLength(otherBodyText) } }, validation, expected).ok, false);
    assert.equal(verifyOfflineValidation(observation, { ...validation, checks: [...validation.checks, { id: 'VL-CAL-01', status: 'FAIL' }] }, expected).ok, false);
    assert.equal(verifyOfflineValidation(observation, { ...validation, checks: validation.checks.filter((c: any) => c.id !== 'VL-RAW-02') }, expected).ok, false);
    assert.equal(verifyOfflineValidation(observation, { ...validation, calendarAttribution: { ...validation.calendarAttribution, dates: [] } }, expected).ok, false);
    assert.equal(verifyOfflineValidation(observation, { ...validation, calendarAttribution: { ...validation.calendarAttribution, status: 'PARTIALLY_ATTRIBUTED' } }, expected).ok, false);
    assert.equal(verifyOfflineValidation(observation, { ...validation, revalidationProvenance: { ...validation.revalidationProvenance, vendorRequestIssued: true } }, expected).ok, false);
    assert.equal(verifyOfflineValidation(observation, { ...validation, revalidationProvenance: { ...validation.revalidationProvenance, observationSha256: '0'.repeat(64) } }, expected).ok, false);
  });

  it('permits UNCHANGED only for the same process and does not pass an unreconciled REVISED pair', () => {
    const buildRecord = { schema: 'iips.ipd.build-identity/v1', sourceCommit: 'a'.repeat(40), sourceDirty: false, gitAvailable: true, digestScope: 'dist/src/**/*.js', onWire: false, emittedFilesDigest: 'b'.repeat(64), fileCount: 221 };
    assert.equal(verifyBuildIdentityRecord(buildRecord, { head: 'a'.repeat(40), emittedFilesDigest: 'b'.repeat(64), fileCount: 221 }).ok, true);
    assert.equal(verifyBuildIdentityRecord({ ...buildRecord, sourceCommit: 'c'.repeat(40) }, { head: 'a'.repeat(40), emittedFilesDigest: 'b'.repeat(64), fileCount: 221 }).ok, false);
    assert.equal(verifyBuildIdentityRecord({ ...buildRecord, emittedFilesDigest: '0'.repeat(64) }, { head: 'a'.repeat(40), emittedFilesDigest: 'b'.repeat(64), fileCount: 221 }).ok, false);
    assert.equal(verifyBuildIdentityRecord({ ...buildRecord, onWire: true }, { head: 'a'.repeat(40), emittedFilesDigest: 'b'.repeat(64), fileCount: 221 }).ok, false);
    const listener = { pid: 1234, startedAtUtc: '2026-01-01T00:00:00.000Z' };
    assert.equal(canBeginVendorCapture({ execute: true, processBefore: listener }), true);
    assert.equal(canBeginVendorCapture({ execute: false, processBefore: listener }), false);
    assert.equal(canBeginVendorCapture({ execute: true, processBefore: null }), false);
    const reads: any[] = [1, 2].map((sequence) => ({
      request: { forceRefresh: true, interval: '1D' }, response: { httpStatus: 200, body: { ok: true, result: { candles: [candle] } } }, rawVendorHttpStatus: 200,
      rawCaptureVerified: true, vendorRequestVerified: true, contentDigestMatches: true, offlineValidationVerified: true, resolvedScopeVerified: true,
      provenance: { servedFromCache: false, retrievalTimestamp: `2026-01-0${sequence}T00:00:00Z`, revision: { state: 'UNCHANGED', contentDigest: pairDigests.first, priorContentDigest: null }, observationScope: { a: 1 } },
      independentContentDigest: pairDigests.first, correlationId: `00000000-0000-4000-8000-00000000000${sequence}`,
      startedAtUtc: `2026-01-0${sequence}T00:00:00Z`, responseReceivedAtUtc: `2026-01-0${sequence}T00:01:00Z`,
    }));
    assert.equal(classifyR1Pair({ reads, sameProcess: true, localBuildVerified: true, daemonBuildBound: true }).outcome, 'PASS');
    assert.equal(classifyR1Pair({ reads: [{ ...reads[0], request: { ...reads[0].request, forceRefresh: false } }, reads[1]], sameProcess: true, localBuildVerified: true, daemonBuildBound: true }).outcome, 'INCONCLUSIVE');
    // A local disk mismatch is not process proof and does not change R1 classification.
    assert.equal(classifyR1Pair({ reads, sameProcess: true, localBuildVerified: false, daemonBuildBound: false }).outcome, 'PASS');
    assert.equal(classifyR1Pair({ reads, sameProcess: false }).outcome, 'INCONCLUSIVE');
    assert.equal(classifyR1Pair({ reads, sameProcess: undefined }).outcome, 'INCONCLUSIVE');
    assert.equal(classifyR1Pair({ reads: [null, null], sameProcess: true }).outcome, 'INCONCLUSIVE');
    assert.equal(classifyR1Pair({ reads: reads.map((r) => ({ ...r, independentContentDigest: null })), sameProcess: true }).outcome, 'INCONCLUSIVE');
    assert.equal(classifyR1Pair({ reads: [{ ...reads[0], rawVendorHttpStatus: 500 }, reads[1]], sameProcess: true, localBuildVerified: true, daemonBuildBound: true }).outcome, 'INCONCLUSIVE');
    const revised = reads.map((read, idx) => ({ ...read, response: { ...read.response, body: { ok: true, result: { candles: [{ ...candle, close: idx ? 11 : 10 }] } } }, independentContentDigest: idx ? pairDigests.second : pairDigests.first, provenance: { ...read.provenance, revision: idx ? { state: 'REVISED', contentDigest: pairDigests.second, priorContentDigest: pairDigests.first } : { state: 'UNCHANGED', contentDigest: pairDigests.first, priorContentDigest: null } } }));
    const revisedResult = classifyR1Pair({ reads: revised, sameProcess: true, localBuildVerified: true, daemonBuildBound: true, reconciliation: { allChangesResolved: true } });
    assert.equal(revisedResult.outcome, 'INCONCLUSIVE');
    assert.match(revisedResult.reasons.join(' '), /No existing approved structured/);
  });
});
