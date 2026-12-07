// Offline diagnostic of the CURRENT implementation, not a qualification test.
// Run `npm run build:tsc` first. No vendor transport is invoked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateDividendFactor, adjustHistoricalPrice, computeCumulativeFactor,
  adjustHistoricalVolume } from '../../../../dist/src/pit/corporate_actions.js';
import { validateCorporateAction } from '../../../../dist/src/contracts/d04_corporate_actions.js';

const event = {
  companyId: 'EQ_INFY_IN', actionId: 'diagnostic-only', actionType: 'DIVIDEND',
  status: 'EFFECTIVE', exDate: '2024-05-31', recordDate: '2024-05-31',
  dividendAmount: 28, adjustmentFactor: calculateDividendFactor(1427.45, 28),
};

test('P08 factor and 30 May paise results agree with independent rational reference', () => {
  // Exact reference f = 27989/28549; integer paise round-half-up, independent of P08.
  const numerator = 27989n, denominator = 28549n;
  const halfUpPaise = paise => Number((2n * paise * numerator + denominator) / (2n * denominator)) / 100;
  assert.equal(validateCorporateAction(event).isValid, true);
  assert.ok(Math.abs(event.adjustmentFactor - Number(numerator) / Number(denominator)) < 1e-15);
  for (const paise of [144280n, 144985n, 142155n, 142745n]) {
    assert.equal(adjustHistoricalPrice(Number(paise) / 100, event.adjustmentFactor), halfUpPaise(paise));
  }
  assert.deepEqual([1442.8, 1449.85, 1421.55, 1427.45].map(p => adjustHistoricalPrice(p, event.adjustmentFactor)),
    [1414.50, 1421.41, 1393.67, 1399.45]);
});

test('cumulative helper rounds to six places and is as-of only, not candle-aware', () => {
  assert.equal(computeCumulativeFactor([event], '2024-05-30'), 1);
  const rounded = computeCumulativeFactor([event], '2024-05-31');
  assert.equal(rounded, 0.980385);
  assert.deepEqual([1442.8, 1449.85, 1421.55, 1427.45].map(p => adjustHistoricalPrice(p, rounded)),
    [1414.50, 1421.41, 1393.67, 1399.45]);
  // Duplicates are compounded rather than rejected: diagnostic of a missing guard.
  assert.equal(computeCumulativeFactor([event, event], '2024-06-01'), 0.961154);
});

test('D04 currently accepts malformed date, unknown status and non-finite dividend values', () => {
  // These assertions document current defects; they are NOT desired acceptance behavior.
  const bad = { ...event, status: 'WRONG', exDate: 'invalid', recordDate: 'invalid',
    adjustmentFactor: NaN, dividendAmount: NaN };
  assert.equal(validateCorporateAction(bad).isValid, true);
  assert.equal(computeCumulativeFactor([{ ...bad, status: 'EFFECTIVE' }], '2024-06-01'), 1);
  assert.ok(Number.isNaN(calculateDividendFactor(NaN, 28)));
});

test('generic inverse-factor volume helper changes volume, so must not be used for cash dividend by assumption', () => {
  assert.equal(adjustHistoricalVolume(9663150, event.adjustmentFactor), 9856489);
  assert.notEqual(adjustHistoricalVolume(9663150, event.adjustmentFactor), 9663150);
});
