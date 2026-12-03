/**
 * Institutional Investment Platform System (IIPS)
 * D02 corporate-action adjustment assessment (W-17 E4 / C10)
 *
 * Governed under: D-4.4, AD-12
 *
 * THE QUESTION THIS ANSWERS
 * -------------------------
 * `isAdjusted` on every D02 candle is DECLARED `false` by the adapter and has never been
 * determined. Dhan's historical payload carries no adjustment flag, so the only way to know
 * what the vendor actually returned is to look at the prices across a KNOWN corporate action:
 *
 *   - If the returned series is UNADJUSTED, the raw exchange prices fall by the bonus/split
 *     ratio at the ex-date. A 1:1 bonus halves them: 1434.25 -> ~717.
 *   - If the series is ADJUSTED, the prior prices are already restated on the post-action
 *     share count, so the ratio-adjusted return across the ex-date is a normal-day move
 *     (~a few percent), NOT -50%.
 *
 * Both readings are arithmetic on the prices themselves. Nothing here trusts the vendor, and
 * nothing here fabricates a factor: the factor must come from a governed D04 record.
 *
 * WHY THE DISTINCTION MATTERS COMMERCIALLY
 * ----------------------------------------
 * An unadjusted series shows a 1:1 bonus as a -50% one-day loss. Every multi-year return,
 * CAGR, drawdown and volatility computed from it is wrong, and weekly/monthly aggregation
 * compounds the error. The platform cannot present long-term returns until this is settled.
 */

import type { OHLCVCandle } from '../contracts/d02_ohlcv.js';

/** A corporate action restricted to what the assessment needs. */
export interface AdjustmentEvent {
  /** Ex-date, ISO calendar date. Prices on and after this date are post-action. */
  readonly exDate: string;
  readonly actionType: 'BONUS' | 'SPLIT';
  /** Shares received per share held (1 for a 1:1 bonus). */
  readonly ratioNumerator: number;
  /** Shares already held (1 for a 1:1 bonus). */
  readonly ratioDenominator: number;
  /**
   * The multiplier applied to an UNADJUSTED price to restate it on the post-action share
   * count — the D04 `CorporateActionPayload.adjustmentFactor` convention, where
   * `adjustHistoricalPrice = price * factor` (`src/pit/corporate_actions.ts`).
   *
   * For a bonus of A:B this is B/(A+B), **not** (A+B)/B. A 1:1 bonus therefore carries a
   * multiplier of 0.5. NSE publishes the reciprocal (2) and DIVIDES by it; the two
   * conventions use opposite operations, and mixing them inverts every verdict. MUST come
   * from a validated D04 record; it is never inferred here.
   */
  readonly adjustmentFactor: number;
  /** Provenance of the event, so the verdict can state what it relied on. */
  readonly provenance: string;
}

export type AdjustmentBasis =
  /** Ratio-adjusted move across the ex-date is economically ordinary: pre-ex prices restated. */
  | 'ADJUSTED'
  /** Ratio-adjusted move shows the exact factor step: pre-ex prices are raw exchange prices. */
  | 'UNADJUSTED'
  /** Neither pattern within tolerance — a different defect, or a wrong event. */
  | 'INCONSISTENT'
  /** The evidence needed to decide is absent. */
  | 'INDETERMINATE';

export interface AdjustmentAssessment {
  readonly event: AdjustmentEvent;
  /** The last bar strictly before the ex-date, if held. */
  readonly cumDate: string | null;
  readonly cumClose: number | null;
  /** The first bar on or after the ex-date, if held. */
  readonly exDateFound: string | null;
  readonly exClose: number | null;
  /**
   * `exClose / cumClose` on the RETURNED prices, as-is.
   *
   * This single number is the discriminator, and it is used WITHOUT any rescaling:
   *   ~1            -> the pre-ex close in the series is already restated, so ADJUSTED
   *   ~1/factor     -> the pre-ex close is the raw exchange price, so UNADJUSTED
   * Multiplying it by the factor would invert the test, which is exactly the error this
   * field replaced. Do not reintroduce a rescaled column.
   */
  readonly rawRatio: number | null;
  /** What a series that is CORRECTLY ADJUSTED would show across the ex-date: an ordinary day, ~1. */
  readonly expectedAdjustedRatio: 1;
  /** What an UNADJUSTED series shows: the factor step, 1 / adjustmentFactor. */
  readonly expectedUnadjustedRatio: number | null;
  readonly basis: AdjustmentBasis;
  /** Absolute tolerance on `rawRatio` for the ADJUSTED verdict. */
  readonly tolerance: number;
  readonly reasoning: string;
}

/**
 * Assesses whether a returned daily series is adjusted for a known corporate action.
 *
 * `tolerance` is the band within which the ratio-adjusted return counts as an ordinary move.
 * It is deliberately wide (10%): the question is whether a 2x step is present, not whether the
 * day's return was 0.4% or 1.1%. A tighter band would make the verdict sensitive to ordinary
 * market movement without adding any discrimination — the two hypotheses are a factor of two
 * apart, so the tolerance only needs to separate "ordinary day" from "exact factor step".
 */
export function assessCorporateActionAdjustment(params: {
  candles: readonly OHLCVCandle[];
  event: AdjustmentEvent;
  tolerance?: number;
}): AdjustmentAssessment {
  const { candles, event } = params;
  const tolerance = params.tolerance ?? 0.1;

  const dated = candles
    .map(c => ({ c, ms: Date.parse(c.candleStart) }))
    .filter(x => Number.isFinite(x.ms))
    // Compare on the IST calendar date, matching how the exchange dates a session.
    .map(x => ({ ...x, date: new Date(x.ms + 330 * 60_000).toISOString().slice(0, 10) }))
    .sort((a, b) => a.ms - b.ms);

  const cum = [...dated].reverse().find(x => x.date < event.exDate) ?? null;
  const ex = dated.find(x => x.date >= event.exDate) ?? null;

  const base = {
    event,
    tolerance,
    expectedAdjustedRatio: 1 as const,
    cumDate: cum?.date ?? null,
    cumClose: cum ? cum.c.close : null,
    exDateFound: ex?.date ?? null,
    exClose: ex ? ex.c.close : null,
  };

  if (!cum || !ex) {
    return {
      ...base,
      rawRatio: null,
      expectedUnadjustedRatio: null,
      basis: 'INDETERMINATE',
      reasoning: !cum
        ? 'No bar strictly before the ex-date was returned, so the cum-price side of the comparison is absent. The series does not span the event.'
        : 'No bar on or after the ex-date was returned, so the ex-price side of the comparison is absent. The series does not span the event.',
    };
  }
  if (cum.c.close <= 0 || ex.c.close <= 0) {
    return {
      ...base,
      rawRatio: null,
      expectedUnadjustedRatio: null,
      basis: 'INDETERMINATE',
      reasoning: 'A non-positive close makes the ratio meaningless; this is a data defect, not an adjustment verdict.',
    };
  }

  const rawRatio = ex.c.close / cum.c.close;
  // The D04 factor is a MULTIPLIER applied to the cum price to restate it (price * factor).
  // An UNCHANGED series returns the raw exchange prices, so the ratio it shows across the
  // ex-date is ex/cum, which for a 1:1 bonus is ~0.5 — i.e. the multiplier ITSELF, not its
  // reciprocal. (An ADJUSTED series restates the cum price first, so its ratio is ~1.)
  const expectedUnadjustedRatio = event.adjustmentFactor;

  let basis: AdjustmentBasis;
  let reasoning: string;

  if (Math.abs(rawRatio - 1) <= tolerance) {
    // The series shows an ordinary move across the ex-date. Since we are comparing RAW
    // closes, that is only possible if the pre-ex close was already restated onto the
    // post-action share count — i.e. the vendor adjusted it.
    basis = 'ADJUSTED';
    reasoning =
      `Raw ratio across the ex-date is ${rawRatio.toFixed(6)} (${cum.c.close} -> ${ex.c.close}), within ` +
      `${tolerance} of 1, so this is an ordinary day's move. Comparing raw closes can only produce ~1 if the ` +
      `pre-ex close was ALREADY restated onto the post-action share count. The vendor therefore returns ` +
      `ADJUSTED prices, and the factor step the market itself showed is not present.`;
  } else if (Math.abs(rawRatio - expectedUnadjustedRatio) <= tolerance) {
    // The series shows the factor step itself: these are the untouched exchange prices.
    basis = 'UNADJUSTED';
    reasoning =
      `Raw ratio across the ex-date is ${rawRatio.toFixed(6)} (${cum.c.close} -> ${ex.c.close}), which is the ` +
      `factor step (the D04 multiplier ${event.adjustmentFactor}) = ${expectedUnadjustedRatio.toFixed(6)}. The series therefore ` +
      `carries RAW exchange prices: it is UNADJUSTED, and the ` +
      `-${((1 - expectedUnadjustedRatio) * 100).toFixed(1)}% gap is an artefact of the corporate action, not a ` +
      `market move.`;
  } else {
    basis = 'INCONSISTENT';
    reasoning =
      `Raw ratio across the ex-date is ${rawRatio.toFixed(6)} (${cum.c.close} -> ${ex.c.close}), which is ` +
      `neither ~1 (an adjusted series across this known event) nor ` +
      `~${expectedUnadjustedRatio.toFixed(6)} (an unadjusted series). Possible ` +
      `causes: a different event factor than the governed record, partial adjustment, or a restated series. ` +
      `The event described by the governed record does not explain this series.`;
  }

  return { ...base, rawRatio, expectedUnadjustedRatio, basis, reasoning };
}

export interface ReturnConsistency {
  /** Total return across the event computed naively on the returned prices. */
  readonly naiveReturn: number;
  /** Total return after applying the governed factor to restate pre-ex prices. */
  readonly adjustedReturn: number;
  /** True when the naive return would misstate the holding's performance materially. */
  readonly naiveReturnIsWrong: boolean;
  readonly materialityThreshold: number;
  readonly explanation: string;
}

/**
 * States the economic consequence of using the series as returned.
 *
 * This does not "fix" the series. It quantifies what a consumer would get if it computed a
 * return directly from the candles, so the wrongness is a reported number rather than a
 * warning nobody reads.
 */
export function assessReturnConsistency(params: {
  assessment: AdjustmentAssessment;
  materialityThreshold?: number;
}): ReturnConsistency | null {
  const { assessment } = params;
  const threshold = params.materialityThreshold ?? 0.05;
  if (assessment.cumClose === null || assessment.exClose === null) return null;

  const cumClose = assessment.cumClose;
  const exClose = assessment.exClose;
  const factor = assessment.event.adjustmentFactor;
  if (!Number.isFinite(cumClose) || !Number.isFinite(exClose) || factor <= 0) return null;

  // Applied to the RETURNED series, exactly as a consumer would:
  //   UNCHANGED series -> the closes ARE raw exchange prices, so restate the cum close by the
  //                       D04 multiplier before dividing.
  //   ADJUSTED series  -> both closes are already on the post-action basis, so the naive
  //                       computation IS the correct one and the error is zero by construction.
  const isAdjusted = assessment.basis === 'ADJUSTED';
  const correctCumClose = isAdjusted ? cumClose : cumClose * factor;
  if (correctCumClose <= 0) return null;

  const naiveReturn = exClose / cumClose - 1;
  const adjustedReturn = exClose / correctCumClose - 1;

  return {
    naiveReturn,
    adjustedReturn,
    naiveReturnIsWrong: Math.abs(naiveReturn - adjustedReturn) > threshold,
    materialityThreshold: threshold,
    explanation: `Computing a return straight from the returned candles gives ${(naiveReturn * 100).toFixed(2)}% ` +
      `across the ex-date, whereas the economically correct return is ${(adjustedReturn * 100).toFixed(2)}% — a ` +
      `${Math.abs((naiveReturn - adjustedReturn) * 100).toFixed(2)} percentage point difference attributable to the ` +
      `corporate action${
        Math.abs(naiveReturn - adjustedReturn) > threshold
          ? '. Any multi-year return, CAGR, drawdown or volatility derived from this series would be materially wrong.'
          : ', which is immaterial at the stated threshold.'
      }`,
  };
}

export type ReachabilityVerdict =
  /** The window is inside both the IPD per-request bound and the vendor's documented lookback. */
  | 'REACHABLE'
  /** The window exceeds IPD's own DHAN_MAX_HISTORICAL_WINDOW_DAYS bound: the request is refused before transport. */
  | 'UNREACHABLE_IPD_WINDOW_BOUND'
  /** The window is inside IPD's bound but older than the vendor's documented retention. */
  | 'UNREACHABLE_VENDOR_LOOKBACK'
  /** The window is malformed. */
  | 'INVALID_WINDOW';

export interface ObservationReachability {
  readonly fromDate: string;
  readonly toDate: string;
  readonly ipdMaxWindowDays: number;
  readonly requestedSpanDays: number | null;
  readonly vendorLookbackYears: number;
  readonly vendorLookbackFrom: string | null;
  readonly verdict: ReachabilityVerdict;
  readonly explanation: string;
}

/**
 * Decides whether a proposed historical window can be requested AT ALL.
 *
 * Two independent walls, both of which must be clear:
 *
 *   1. IPD's own bound. `DHAN_MAX_HISTORICAL_WINDOW_DAYS` is 365*5 and is enforced inside
 *      `validateDhanHistoricalRequest`, so a wider window is refused BEFORE any transport
 *      call. This is a repository constant and is therefore exact.
 *   2. The vendor's documented retention. Dhan documents 5 years for its Data APIs. That is
 *      DOCUMENTED, not measured here, so it is applied as a conservative bound and reported
 *      as such.
 *
 * IPD's bound is reported first when both apply, because it is the code-enforced one: the
 * request never leaves the process, so relaxing the vendor's retention alone would not help.
 */
export function assessObservationReachability(params: {
  fromDate: string;
  toDate: string;
  asOfDate: string;
  ipdMaxWindowDays: number;
  vendorLookbackYears?: number;
}): ObservationReachability {
  const lookbackYears = params.vendorLookbackYears ?? 5;
  const fromMs = Date.parse(`${params.fromDate}T00:00:00.000Z`);
  const toMs = Date.parse(`${params.toDate}T00:00:00.000Z`);
  const asOfMs = Date.parse(`${params.asOfDate}T00:00:00.000Z`);

  const base = {
    fromDate: params.fromDate,
    toDate: params.toDate,
    ipdMaxWindowDays: params.ipdMaxWindowDays,
    vendorLookbackYears: lookbackYears,
  };

  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || !Number.isFinite(asOfMs) || fromMs > toMs) {
    return {
      ...base, requestedSpanDays: null, vendorLookbackFrom: null, verdict: 'INVALID_WINDOW',
      explanation: 'The window is not a pair of ordered calendar dates.',
    };
  }

  const spanDays = Math.round((toMs - fromMs) / 86_400_000) + 1;
  // Calendar arithmetic, not 365-day years: the vendor states years, so the cutoff is
  // computed by moving the year back, which is what a reader would understand.
  const lookbackDate = new Date(asOfMs);
  lookbackDate.setUTCFullYear(lookbackDate.getUTCFullYear() - lookbackYears);
  const lookbackFrom = lookbackDate.toISOString().slice(0, 10);

  const spansBeyondIpd = spanDays > params.ipdMaxWindowDays;
  const startsBeforeVendor = params.fromDate < lookbackFrom;

  // IMPORTANT: DHAN_MAX_HISTORICAL_WINDOW_DAYS bounds the SPAN of a single request, not the
  // AGE of the data. A 2018 window of a few days passes it comfortably; what it forbids is
  // one request covering more than five years. Only the vendor's retention limits age.
  const ipdSpanSatisfied =
    `The window spans ${spanDays} day${spanDays === 1 ? '' : 's'}, which is inside IPD's ` +
    `${params.ipdMaxWindowDays}-day per-request bound (DHAN_MAX_HISTORICAL_WINDOW_DAYS). That bound ` +
    `constrains the SPAN of a request, not the age of the data, so it does not block this window on its own.`;

  if (spansBeyondIpd) {
    const earliestAllowed = new Date(toMs - (params.ipdMaxWindowDays - 1) * 86_400_000).toISOString().slice(0, 10);
    return {
      ...base, requestedSpanDays: spanDays, vendorLookbackFrom: lookbackFrom,
      verdict: 'UNREACHABLE_IPD_WINDOW_BOUND',
      explanation:
        `The window spans ${spanDays} days, which exceeds IPD's own per-request maximum of ` +
        `${params.ipdMaxWindowDays} (DHAN_MAX_HISTORICAL_WINDOW_DAYS). validateDhanHistoricalRequest ` +
        `refuses this before any transport call, so no request would be sent. For toDate ${params.toDate} ` +
        `the earliest usable fromDate is ${earliestAllowed}.` +
        (startsBeforeVendor ? ` It also precedes the vendor's documented retention.` : ''),
    };
  }
  if (startsBeforeVendor) {
    return {
      ...base, requestedSpanDays: spanDays, vendorLookbackFrom: lookbackFrom,
      verdict: 'UNREACHABLE_VENDOR_LOOKBACK',
      explanation:
        `The window starts ${params.fromDate}, before ${lookbackFrom}, the ${lookbackYears}-year retention ` +
        `limit Dhan documents for its Data APIs, so the vendor is not expected to hold it. ` +
        ipdSpanSatisfied +
        ` This verdict rests on DOCUMENTED vendor policy, not on a measurement by IIPS: it is why the ` +
        `observation is blocked rather than proven impossible.`,
    };
  }
  return {
    ...base, requestedSpanDays: spanDays, vendorLookbackFrom: lookbackFrom, verdict: 'REACHABLE',
    explanation:
      `The window spans ${spanDays} days, inside both IPD's ${params.ipdMaxWindowDays}-day bound and the ` +
      `vendor's documented ${lookbackYears}-year retention (from ${lookbackFrom}).`,
  };
}
