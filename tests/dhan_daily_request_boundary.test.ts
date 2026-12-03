import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDhanHistoricalRequestBody,
  validateDhanHistoricalRequest,
  DHAN_HISTORICAL_PATH,
  DHAN_HISTORICAL_EQUITY_EXPIRY_CODE,
} from '../src/providers/dhan/dhan_historical_dto.js';
import { normalizeDhanHistoricalToCandles } from '../src/providers/dhan/dhan_historical_adapter.js';

// Synthetic date labels only: no claim about actual exchange trading dates.
const base = { dhanSecurityId: '123', exchangeSegment: 'NSE_EQ', interval: '1D' as const, fromDate: '2026-01-01' };
const wire = (toDate: string) => JSON.parse(buildDhanHistoricalRequestBody({ ...base, toDate }));

/**
 * The documented POST /charts/historical request field set, transcribed from
 * https://docs.dhanhq.co/api/v2/historical-data/get-daily-historical (retrieved 2026-12-03).
 *
 * These assertions are anchored to the VENDOR schema, not to whatever the implementation
 * happens to emit. A change that reintroduces an undocumented field, or drops a documented
 * one, fails here.
 */
const DOCUMENTED_REQUEST_FIELDS = [
  'securityId',
  'exchangeSegment',
  'instrument',
  'expiryCode',
  'fromDate',
  'toDate',
] as const;

/** A field the vendor documents on a DIFFERENT endpoint (/charts/intraday) and not here. */
const UNDOCUMENTED_ON_DAILY_ENDPOINT = ['interval', 'expiryDate', 'symbol'] as const;

/**
 * Verbatim body from the vendor's published sample for this endpoint:
 *   POST https://api.dhan.co/v2/charts/historical
 *   "Daily candles for Vodafone Idea (14366) from 10 to 12 November 2026 (toDate is not included)."
 * Used as the ground truth our builder must agree with on every shared field.
 */
const VENDOR_SAMPLE_BODY = {
  securityId: '14366',
  exchangeSegment: 'NSE_EQ',
  instrument: 'EQUITY',
  expiryCode: 0,
  oi: 'false',
  fromDate: '2026-11-10',
  toDate: '2026-11-13',
};

describe('Daily inclusive caller range to documented exclusive Dhan end', () => {
  for (const [end, exclusive] of [
    ['2026-09-23', '2026-09-24'],
    ['2026-01-31', '2026-02-01'],
    ['2026-12-31', '2027-01-01'],
    ['2024-02-28', '2024-02-29'],
    ['2024-02-29', '2024-03-01'],
    ['2026-02-28', '2026-03-01'],
  ]) {
    it(`${end} becomes ${exclusive}`, () => {
      const body = wire(end);
      assert.equal(body.toDate, exclusive);
      assert.equal(body.fromDate, base.fromDate);
      assert.equal(body.securityId, base.dhanSecurityId);
      assert.equal(body.exchangeSegment, base.exchangeSegment);
      assert.equal(body.instrument, 'EQUITY');
    });
  }

  it('same-day inclusive request covers that date under the documented exclusive-end model', () => {
    const date = '2026-09-23';
    assert.ok(validateDhanHistoricalRequest({ companyId: 'SYNTH', interval: '1D', fromDate: date, toDate: date }).ok);
    const request = JSON.parse(buildDhanHistoricalRequestBody({ ...base, fromDate: date, toDate: date }));
    const syntheticDates = ['2026-09-22', date, '2026-09-24'];
    assert.deepEqual(syntheticDates.filter(d => d >= request.fromDate && d < request.toDate), [date]);
  });

  it('adjacent non-overlapping caller ranges neither omit the last date nor overlap on the wire model', () => {
    const first = JSON.parse(buildDhanHistoricalRequestBody({ ...base, fromDate: '2026-09-21', toDate: '2026-09-22' }));
    const second = JSON.parse(buildDhanHistoricalRequestBody({ ...base, fromDate: '2026-09-23', toDate: '2026-09-23' }));
    const labels = ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24'];
    const select = (r: {fromDate: string; toDate: string}) => labels.filter(d => d >= r.fromDate && d < r.toDate);
    assert.deepEqual([...select(first), ...select(second)], labels.slice(0, 3));
  });

  it('normalization retains the original inclusive range and daily close, not a manufactured newer observation', () => {
    const result = normalizeDhanHistoricalToCandles({
      dto: { timestamp: [Date.parse('2026-09-23T00:00:00Z') / 1000], open: [100], high: [105], low: [99], close: [104], volume: [1] },
      mapping: { companyId: 'SYNTH', symbol: 'SYNTH', exchange: 'NSE', exchangeSegment: 'NSE_EQ', dhanSecurityId: '123', mappingProvenance: 'SYNTHETIC_PRE_ACCESS_FIXTURE' },
      interval: '1D', fromDate: '2026-09-23', toDate: '2026-09-23',
    });
    assert.ok(result.ok);
    assert.equal(result.value.requestedToDate, '2026-09-23');
    assert.equal(result.value.candles[0].candleStart, '2026-09-23T00:00:00.000Z');
    assert.equal(result.value.candles[0].close, 104);
    assert.equal(result.value.coverageClaim, 'ACCESS_PENDING_UNVERIFIED');
  });
});

// ── Contract conformance against the documented vendor schema ─────────────────
//
// The pre-correction suite asserted only that the implementation produced its own expected
// output, so it stayed green while the body carried an undocumented field and omitted a
// documented one. These tests are anchored to the published request schema instead.

describe('Request body conforms to the documented POST /charts/historical schema', () => {
  it('endpoint path matches the documented daily endpoint', () => {
    assert.equal(DHAN_HISTORICAL_PATH, '/charts/historical');
  });

  it('emits exactly the documented field set, and no others', () => {
    const keys = Object.keys(wire('2026-09-23')).sort();
    assert.deepEqual(keys, [...DOCUMENTED_REQUEST_FIELDS].sort());
  });

  it('sends every documented field', () => {
    const body = wire('2026-09-23');
    for (const field of DOCUMENTED_REQUEST_FIELDS) {
      assert.ok(Object.hasOwn(body, field), `documented field '${field}' is missing from the request body`);
    }
  });

  it('never sends a field the daily endpoint does not document', () => {
    const body = wire('2026-09-23');
    for (const field of UNDOCUMENTED_ON_DAILY_ENDPOINT) {
      assert.ok(
        !Object.hasOwn(body, field),
        `field '${field}' is not documented on POST /charts/historical and must not be sent`
      );
    }
  });

  it('sends the documented equity expiryCode value', () => {
    const body = wire('2026-09-23');
    assert.equal(body.expiryCode, DHAN_HISTORICAL_EQUITY_EXPIRY_CODE);
    assert.equal(body.expiryCode, 0);
    assert.equal(typeof body.expiryCode, 'number', 'expiryCode is documented as an int');
  });

  it('agrees with the vendor published sample body on every shared field', () => {
    const built = JSON.parse(
      buildDhanHistoricalRequestBody({
        dhanSecurityId: VENDOR_SAMPLE_BODY.securityId,
        exchangeSegment: VENDOR_SAMPLE_BODY.exchangeSegment,
        interval: '1D',
        fromDate: VENDOR_SAMPLE_BODY.fromDate,
        // The vendor sample sends toDate 2026-11-13 for a 10-12 Nov range (end is non-inclusive).
        // Our caller passes an inclusive end, so pass 2026-11-12 and expect 2026-11-13 on the wire.
        toDate: '2026-11-12',
      })
    );
    assert.equal(built.securityId, VENDOR_SAMPLE_BODY.securityId);
    assert.equal(built.exchangeSegment, VENDOR_SAMPLE_BODY.exchangeSegment);
    assert.equal(built.instrument, VENDOR_SAMPLE_BODY.instrument);
    assert.equal(built.expiryCode, VENDOR_SAMPLE_BODY.expiryCode);
    assert.equal(built.toDate, VENDOR_SAMPLE_BODY.toDate);
    // `oi` is optional and we do not send it; the study is equity and needs no open interest.
    assert.equal(Object.hasOwn(built, 'oi'), false);
  });

  it('carries no credential material', () => {
    assert.ok(!/token|clientId|client-id|secret/i.test(buildDhanHistoricalRequestBody({ ...base, toDate: '2026-09-23' })));
  });
});

describe('Interval handling — only the implemented daily endpoint is accepted', () => {
  for (const interval of ['1m', '5m', '15m', '1h'] as const) {
    it(`rejects ${interval} and names the unimplemented intraday endpoint`, () => {
      const result = validateDhanHistoricalRequest({
        companyId: 'SYNTH',
        interval,
        fromDate: '2026-09-21',
        toDate: '2026-09-23',
      });
      assert.equal(result.ok, false, `${interval} must not be forwarded to the daily endpoint`);
      if (!result.ok) {
        assert.equal(result.failure.code, 'UNSUPPORTED_INTERVAL');
        assert.match(result.failure.message, /charts\/intraday/);
        assert.match(result.failure.message, /not implemented/i);
      }
    });
  }

  it('still accepts 1D', () => {
    const ok = validateDhanHistoricalRequest({
      companyId: 'SYNTH', interval: '1D', fromDate: '2026-09-21', toDate: '2026-09-23',
    });
    assert.equal(ok.ok, true);
  });
});
