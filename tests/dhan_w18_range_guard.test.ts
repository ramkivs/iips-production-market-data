import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDhanHistoricalRequestBody,
  DHAN_MAX_HISTORICAL_WINDOW_DAYS,
  validateDhanHistoricalRequest,
} from '../src/providers/dhan/dhan_historical_dto.js';
import { DhanHistoricalAdapter } from '../src/providers/dhan/dhan_historical_adapter.js';
import type { DhanApiClient } from '../src/providers/dhan/dhan_api_client.js';
import type { DhanInstrumentRegistry } from '../src/providers/dhan/dhan_instrument_map.js';

// Offline contract tests of the local guard, not evidence of Dhan's limits or coverage.
const start = '2022-01-01';
const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);
const request = (fromDate: string, toDate: string) => ({ companyId: 'SYNTHETIC', interval: '1D' as const, fromDate, toDate });

describe('W-18 local daily historical request guard (offline, synthetic)', () => {
  it('counts both calendar dates and accepts exactly the configured local cap', () => {
    assert.equal(DHAN_MAX_HISTORICAL_WINDOW_DAYS, 1825);
    for (const span of [1, 1824, 1825]) {
      const result = validateDhanHistoricalRequest(request(start, addDays(start, span - 1)));
      assert.equal(result.ok, true, `inclusive span ${span}`);
      if (result.ok) assert.equal(result.value.spanDays, span);
    }
  });

  it('rejects one calendar day beyond the local cap', () => {
    const result = validateDhanHistoricalRequest(request(start, addDays(start, 1825)));
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.failure.code, 'INVALID_DATE_RANGE');
      assert.match(result.failure.message, /1826 days.*configured per-request maximum of 1825 days/);
    }
  });

  it('accepts real leap days and produces the daily exclusive end', () => {
    const input = request('2024-02-28', '2024-02-29');
    const result = validateDhanHistoricalRequest(input);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.value.spanDays, 2);
    const wire = JSON.parse(buildDhanHistoricalRequestBody({ ...input, dhanSecurityId: '123', exchangeSegment: 'NSE_EQ' }));
    assert.equal(wire.fromDate, '2024-02-28');
    assert.equal(wire.toDate, '2024-03-01');
    assert.equal(Object.hasOwn(wire, 'interval'), false);
  });

  it('rejects impossible calendar dates at either endpoint, even when normalization would leave the range ordered', () => {
    for (const [fromDate, toDate] of [
      ['2026-02-30', '2026-03-05'],
      ['2026-02-01', '2026-02-30'],
      ['2025-02-29', '2025-03-05'],
      ['2024-04-31', '2024-05-10'],
      ['2026-00-01', '2026-01-05'],
    ]) {
      const result = validateDhanHistoricalRequest(request(fromDate, toDate));
      assert.equal(result.ok, false, `${fromDate}..${toDate}`);
      if (!result.ok) assert.equal(result.failure.code, 'INVALID_DATE_RANGE');
    }
  });

  it('rejects a daily end whose exclusive next date cannot use YYYY-MM-DD', () => {
    const lastRepresentable = validateDhanHistoricalRequest(request('9999-12-30', '9999-12-30'));
    assert.equal(lastRepresentable.ok, true);
    const overflow = validateDhanHistoricalRequest(request('9999-12-31', '9999-12-31'));
    assert.equal(overflow.ok, false);
    if (!overflow.ok) assert.equal(overflow.failure.code, 'INVALID_DATE_RANGE');
  });

  it('rejects inverted ranges and unsupported intraday before provider access', () => {
    const inverted = validateDhanHistoricalRequest(request('2026-03-05', '2026-03-04'));
    assert.equal(inverted.ok, false);
    if (!inverted.ok) assert.equal(inverted.failure.code, 'INVALID_DATE_RANGE');
    const intraday = validateDhanHistoricalRequest({ ...request('2026-03-01', '2026-03-02'), interval: '1h' });
    assert.equal(intraday.ok, false);
    if (!intraday.ok) assert.equal(intraday.failure.code, 'UNSUPPORTED_INTERVAL');
  });

  it('refuses invalid or over-limit ranges before identity resolution or transport', async () => {
    let accesses = 0;
    const notCalled = new Proxy({}, { get() { accesses += 1; throw new Error('unexpected identity or provider access'); } });
    const adapter = new DhanHistoricalAdapter({
      client: notCalled as DhanApiClient,
      instrumentRegistry: notCalled as DhanInstrumentRegistry,
    });
    for (const input of [request('2026-02-30', '2026-03-05'), request(start, addDays(start, 1825))]) {
      const result = await adapter.fetchDailyCandles(input);
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.failure.code, 'INVALID_DATE_RANGE');
    }
    assert.equal(accesses, 0);
  });
});
