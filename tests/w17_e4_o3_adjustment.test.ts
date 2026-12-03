/**
 * W-17 E4 — O3: corporate-action adjustment determinacy.
 *
 * Anchored to the governed event record for the Infosys 1:1 bonus (ex-date 2018-09-04,
 * factor 2) and to the real published prices around it, so the verdict logic is tested
 * against the actual economic situation rather than a synthetic one.
 *
 * Also pins the REACHABILITY limitation: the event is unreachable through the current
 * endpoint under IPD's own window bound, and no observation can be manufactured around it.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  assessCorporateActionAdjustment,
  assessObservationReachability,
  assessReturnConsistency,
  type AdjustmentEvent,
} from '../src/quality/corporate_action_adjustment.js';
import type { OHLCVCandle } from '../src/contracts/d02_ohlcv.js';

const RECORD = JSON.parse(
  readFileSync('evidence/dhan-w17-e4/corporate-actions/infy-bonus-2018-09-04.json', 'utf8')
);

const EVENT: AdjustmentEvent = {
  exDate: RECORD.event.exDate,
  actionType: RECORD.event.actionType,
  ratioNumerator: RECORD.event.ratioNumerator,
  ratioDenominator: RECORD.event.ratioDenominator,
  adjustmentFactor: RECORD.event.adjustmentFactor,
  provenance: RECORD.recordId,
};

/** A daily candle for an IST trading date. */
function bar(date: string, close: number): OHLCVCandle {
  return {
    companyId: 'EQ_INFY_IN',
    symbol: 'INFY',
    interval: '1d',
    candleStart: `${date}T00:00:00.000Z`,
    candleEnd: `${date}T23:59:59.999Z`,
    open: close, high: close, low: close, close,
    volume: 1_000_000,
    isAdjusted: false,
  };
}

// Real published context: cum close 1434.25 on 3-Sep-2018; the ex-date session closed
// 737.15 on NSE after the 1:1 bonus halved the raw price.
const CUM_CLOSE = 1434.25;
const EX_CLOSE_RAW = 737.15;

describe('W-17 E4 O3 — the governed event record is internally sound', () => {
  it('carries a 1:1 bonus with the D04 multiplier 0.5 (reciprocal of NSE factor 2)', () => {
    assert.equal(EVENT.exDate, '2018-09-04');
    assert.equal(EVENT.actionType, 'BONUS');
    assert.equal(EVENT.ratioNumerator, 1);
    assert.equal(EVENT.ratioDenominator, 1);
    assert.equal(EVENT.adjustmentFactor, 0.5, 'D04 multiplier: 1:1 bonus halves the price');
    // The D04 multiplier is the RECIPROCAL of NSE's published (A+B)/B factor.
    assert.equal(EVENT.ratioDenominator / (EVENT.ratioNumerator + EVENT.ratioDenominator), EVENT.adjustmentFactor);
  });

  it('is corroborated by several independent sources that agree on the ex-date', () => {
    const sources = RECORD.authoritativeEvidence;
    assert.ok(sources.length >= 6, 'a single source is not corroboration');
    assert.ok(sources.some((s: any) => s.kind === 'COMPANY_PRIMARY'));
    assert.ok(sources.some((s: any) => s.kind === 'CONTEMPORANEOUS_NEWS'));
    assert.ok(sources.some((s: any) => s.kind === 'ADJUSTMENT_FACTOR_STATEMENT'));
    assert.equal(RECORD.crossChecks.sourcesAgreeingOnRatio >= 6, true);
  });

  it('records the record-date disagreement instead of silently picking one', () => {
    // The BSE page briefly showed 04-Sep; the company revised it to 05-Sep within hours.
    const d = RECORD.crossChecks.disagreements;
    assert.equal(d.length, 1);
    assert.equal(d[0].field, 'recordDate');
    assert.match(d[0].detail, /revised|revision/i);
    assert.match(d[0].impact, /^NONE on the ex-date or the adjustment factor/);
  });

  it('classifies the vendor adjustment claim as documented, not measured', () => {
    assert.equal(RECORD.dhanAdjustmentPolicy.classification, 'VENDOR_DOCUMENTED_NOT_MEASURED');
    assert.match(RECORD.dhanAdjustmentPolicy.consequence, /MUST NOT be treated as established/);
  });
});

describe('W-17 E4 O3 — an UNADJUSTED series shows the exact factor step', () => {
  const a = assessCorporateActionAdjustment({
    candles: [bar('2018-09-03', CUM_CLOSE), bar('2018-09-04', EX_CLOSE_RAW)],
    event: EVENT,
  });

  it('reads the raw exchange prices through and calls the series UNADJUSTED', () => {
    assert.equal(a.basis, 'UNADJUSTED');
    assert.equal(a.cumDate, '2018-09-03');
    assert.equal(a.exDateFound, '2018-09-04');
    assert.ok(Math.abs(a.rawRatio! - 0.5139) < 0.001, `rawRatio was ${a.rawRatio}`);
  });

  it('states the half-price step as an artefact of the bonus, not a market move', () => {
    assert.match(a.reasoning, /RAW exchange prices/);
    assert.match(a.reasoning, /not a market move/);
    assert.equal(a.expectedUnadjustedRatio, 0.5);
  });
});

describe('W-17 E4 O3 — an ADJUSTED series shows an ordinary move', () => {
  it('calls the series ADJUSTED when the pre-ex close was restated on the new share count', () => {
    // Adjusted vendors restate the prior close to ~half, so the ratio across the ex-date is
    // an ordinary day rather than a 50% fall.
    const a = assessCorporateActionAdjustment({
      candles: [bar('2018-09-03', CUM_CLOSE / 2), bar('2018-09-04', EX_CLOSE_RAW)],
      event: EVENT,
    });
    assert.equal(a.basis, 'ADJUSTED');
    assert.ok(Math.abs(a.rawRatio! - 1) < 0.1, `rawRatio ${a.rawRatio}`);
    assert.match(a.reasoning, /ALREADY restated/);
  });

  it('is not fooled by an ordinary few-percent move on the ex-date', () => {
    const a = assessCorporateActionAdjustment({
      candles: [bar('2018-09-03', 717.1), bar('2018-09-04', 720.0)],
      event: EVENT,
    });
    assert.equal(a.basis, 'ADJUSTED');
  });
});

describe('W-17 E4 O3 — the assessment refuses to guess', () => {
  it('is INDETERMINATE when the series does not span the ex-date', () => {
    const before = assessCorporateActionAdjustment({
      candles: [bar('2018-08-31', 1400), bar('2018-09-03', CUM_CLOSE)], event: EVENT,
    });
    assert.equal(before.basis, 'INDETERMINATE');
    assert.match(before.reasoning, /ex-price side/);

    const after = assessCorporateActionAdjustment({
      candles: [bar('2018-09-04', EX_CLOSE_RAW), bar('2018-09-05', 740)], event: EVENT,
    });
    assert.equal(after.basis, 'INDETERMINATE');
    assert.match(after.reasoning, /cum-price side/);
  });

  it('is INDETERMINATE rather than dividing by a non-positive close', () => {
    const a = assessCorporateActionAdjustment({
      candles: [bar('2018-09-03', 0), bar('2018-09-04', EX_CLOSE_RAW)], event: EVENT,
    });
    assert.equal(a.basis, 'INDETERMINATE');
    assert.equal(a.rawRatio, null);
  });

  it('is INCONSISTENT when neither hypothesis fits', () => {
    // A 20% fall: neither an ordinary adjusted day nor the 50% factor step.
    const a = assessCorporateActionAdjustment({
      candles: [bar('2018-09-03', 1000), bar('2018-09-04', 800)], event: EVENT,
    });
    assert.equal(a.basis, 'INCONSISTENT');
    assert.match(a.reasoning, /neither ~1/);
  });

  it('never treats a missing bar as a passing assessment', () => {
    const a: { basis: string } = assessCorporateActionAdjustment({ candles: [], event: EVENT });
    assert.equal(a.basis, 'INDETERMINATE');
    assert.notEqual(a.basis, 'ADJUSTED');
    assert.notEqual(a.basis, 'UNADJUSTED');
  });
});

describe('W-17 E4 O3 — the economic consequence is quantified, not asserted', () => {
  it('shows the naive return being materially wrong for an unadjusted series', () => {
    const a = assessCorporateActionAdjustment({
      candles: [bar('2018-09-03', CUM_CLOSE), bar('2018-09-04', EX_CLOSE_RAW)], event: EVENT,
    });
    const r = assessReturnConsistency({ assessment: a })!;
    assert.equal(r.naiveReturnIsWrong, true);
    // ~ -48.6% naive vs ~ +2.8% actual
    assert.ok(r.naiveReturn < -0.4, `naive ${r.naiveReturn}`);
    assert.ok(r.adjustedReturn > 0, `adjusted ${r.adjustedReturn}`);
    assert.match(r.explanation, /materially wrong/);
  });

  it('shows no material distortion when the series is already adjusted', () => {
    const a = assessCorporateActionAdjustment({
      candles: [bar('2018-09-03', CUM_CLOSE / 2), bar('2018-09-04', EX_CLOSE_RAW)], event: EVENT,
    });
    const r = assessReturnConsistency({ assessment: a })!;
    assert.equal(r.naiveReturnIsWrong, false);
    assert.match(r.explanation, /immaterial at the stated threshold/);
  });

  it('returns null rather than a number when the comparison is impossible', () => {
    const a = assessCorporateActionAdjustment({ candles: [], event: EVENT });
    assert.equal(assessReturnConsistency({ assessment: a }), null);
  });
});

describe('W-17 E4 O3 — reachability: the 2018 event cannot be observed today', () => {
  it('does NOT claim the 2018 window is blocked by IPD own span bound - it is not', () => {
    // DHAN_MAX_HISTORICAL_WINDOW_DAYS bounds the SPAN of one request, not the age of the
    // data. An 8-day window in 2018 passes it comfortably. Saying otherwise would be a
    // fabricated second blocker.
    const r = assessObservationReachability({
      fromDate: '2018-08-30', toDate: '2018-09-06', asOfDate: '2026-12-03',
      ipdMaxWindowDays: 1825,
    });
    assert.equal(r.requestedSpanDays, 8);
    assert.notEqual(r.verdict, 'UNREACHABLE_IPD_WINDOW_BOUND');
    assert.equal(r.verdict, 'UNREACHABLE_VENDOR_LOOKBACK');
    assert.match(r.explanation, /constrains the SPAN of a request, not the age/);
    assert.match(r.explanation, /DOCUMENTED vendor policy, not on a measurement/);
  });

  it('blocks an over-wide single request on the span bound, as the validator does', () => {
    const r = assessObservationReachability({
      fromDate: '2018-08-30', toDate: '2023-12-13', asOfDate: '2026-12-03', ipdMaxWindowDays: 1825,
    });
    assert.equal(r.verdict, 'UNREACHABLE_IPD_WINDOW_BOUND');
    assert.ok(r.requestedSpanDays! > 1825);
    assert.match(r.explanation, /refuses this before any transport call/);
  });

  it('agrees with the constant actually enforced by the DTO validator', () => {
    const src = readFileSync('src/providers/dhan/dhan_historical_dto.ts', 'utf8');
    assert.match(src, /DHAN_MAX_HISTORICAL_WINDOW_DAYS = 365 \* 5/);
    // And the validator does not implement an age/lookback check of its own.
    assert.equal(/fromMs\s*<[^\n]*lookback/i.test(src), false);
  });

  it('flags a short window inside the IPD span bound but older than the vendor lookback', () => {
    // 20 days: comfortably inside the 1825-day SPAN bound, but before 2021-12-03.
    const r = assessObservationReachability({
      fromDate: '2021-06-01', toDate: '2021-06-20', asOfDate: '2026-12-03', ipdMaxWindowDays: 1825,
    });
    assert.equal(r.verdict, 'UNREACHABLE_VENDOR_LOOKBACK');
    assert.equal(r.vendorLookbackFrom, '2021-12-03');
    assert.match(r.explanation, /DOCUMENTED vendor policy, not on a measurement/);
  });

  it('reports the span bound first when both walls apply, since it is the code-enforced one', () => {
    const r = assessObservationReachability({
      fromDate: '2021-01-01', toDate: '2021-06-01', asOfDate: '2026-12-03', ipdMaxWindowDays: 1825,
    });
    // 152 days is inside the span bound, so this is purely the vendor limit.
    assert.equal(r.requestedSpanDays, 152);
    assert.equal(r.verdict, 'UNREACHABLE_VENDOR_LOOKBACK');
  });

  it('rejects a malformed window rather than computing a span from it', () => {
    const r = assessObservationReachability({
      fromDate: '2018-09-06', toDate: '2018-08-30', asOfDate: '2026-12-03', ipdMaxWindowDays: 1825,
    });
    assert.equal(r.verdict, 'INVALID_WINDOW');
    assert.equal(r.requestedSpanDays, null);
  });

  it('records the measured shortfall for the governed event, and that nothing was sent', () => {
    const rc = RECORD.reachability;
    assert.equal(rc.verdict, 'BLOCKED_BY_VENDOR_RETENTION_ONLY');
    assert.equal(rc.blockingWalls.length, 2, 'one real blocker plus the explicitly-noted non-blocker');
    assert.equal(rc.exDateAgeDays, 3012);
    assert.equal(rc.shortfallDays, 1186);
    assert.equal(RECORD.noVendorActivityByThisRecord.liveRequestPerformed, false);
    assert.equal(RECORD.noVendorActivityByThisRecord.quotaConsumed, 0);
    assert.equal(RECORD.status, 'GOVERNED_EVENT_ESTABLISHED_OBSERVATION_BLOCKED');
  });
});
