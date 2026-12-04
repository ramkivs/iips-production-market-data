#!/usr/bin/env node
/**
 * W-17 E4 O3 -- Thyrocare adjustment comparison.
 *
 * Compares returned daily bars against the FROZEN pre-registered expectations, the governed
 * D04 factor, and (where recorded) independent NSE evidence.
 *
 * WHAT IT ANSWERS
 *   The question O3 exists for: does the vendor serve RAW or already-ADJUSTED daily candles
 *   across the 2025-11-28 Thyrocare 2:1 bonus ex-date? There is no adjustment toggle in the
 *   Dhan daily contract, so the only way to answer it is the SHAPE of the returned series.
 *
 * WHY THE COMPARISON RATIO IS NOT THE DISCRIMINATOR
 *   1/event.adjustmentFactor is NOT the centre of the unadjusted expectation -- the bonus
 *   ratio (3 for a 2:1 bonus) is. Conflating the two was an error corrected earlier in this
 *   work item; this script keeps them separate and named.
 *
 * USAGE
 *   node w17-thyrocare-compare.mjs --observation <path> [--out <dir>] [--json]
 *   node w17-thyrocare-compare.mjs --selftest
 *
 * EXIT CODES
 *   0 comparison completed (any verdict)   2 usage/IO error   1 selftest failure
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { exchangeLocalDate } from '../w17-validate.mjs';
import { createHash } from 'node:crypto';
import { resolve, dirname, join } from 'node:path';

const PACKAGE_DIR = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const FROZEN_PATH = resolve(PACKAGE_DIR, 'corporate-actions', 'thyrocare-bonus-2025-11-28-frozen-expectations.json');

/** Session dates of the frozen window, transcribed from the frozen record. */
const EXPECTED_SESSIONS = [
  '2025-11-14', '2025-11-17', '2025-11-18', '2025-11-19', '2025-11-20', '2025-11-21',
  '2025-11-24', '2025-11-25', '2025-11-26', '2025-11-27', '2025-11-28',
  '2025-12-01', '2025-12-02', '2025-12-03', '2025-12-04', '2025-12-05',
  '2025-12-08', '2025-12-09', '2025-12-10', '2025-12-11', '2025-12-12',
];

const CUM_DATE = '2025-11-27';
const EX_DATE = '2025-11-28';

/** Ratio used to centre the expectation. For a 2:1 bonus the share count triples. */
const SHARE_RATIO = 3;

/** Verdict vocabulary. */
const VERDICT = Object.freeze({
  RAW: 'VENDOR_SERVES_RAW',
  ADJUSTED: 'VENDOR_SERVES_ADJUSTED',
  INDETERMINATE: 'INDETERMINATE',
  NO_CROSSING: 'NO_EX_DATE_CROSSING_IN_DATA',
});

export function classifyExDateTransition(cumClose, exClose, shareRatio = SHARE_RATIO) {
  if (!Number.isFinite(cumClose) || !Number.isFinite(exClose) || cumClose <= 0) {
    return { verdict: VERDICT.INDETERMINATE, reason: 'cum-date or ex-date close is missing or non-positive', ratio: null, tolerance: null };
  }
  const ratio = exClose / cumClose;
  const rawCentre = 1 / shareRatio;
  // A raw feed prints ~1/3 of the prior close. An adjusted feed is continuous: ratio ~1.
  // Tolerance is generous because the ex-date itself moves on real trading.
  const tolerance = 0.15;
  const near = (a, b) => Math.abs(a - b) <= tolerance;
  if (near(ratio, rawCentre)) {
    return { verdict: VERDICT.RAW, reason: `ex/cum ratio ${ratio.toFixed(4)} is within ${tolerance} of the raw centre 1/${shareRatio} = ${rawCentre.toFixed(4)}`, ratio, tolerance, rawCentre };
  }
  if (near(ratio, 1)) {
    return { verdict: VERDICT.ADJUSTED, reason: `ex/cum ratio ${ratio.toFixed(4)} is within ${tolerance} of 1.0, i.e. the series is continuous across the ex-date`, ratio, tolerance, rawCentre };
  }
  return { verdict: VERDICT.INDETERMINATE, reason: `ex/cum ratio ${ratio.toFixed(4)} is neither near the raw centre ${rawCentre.toFixed(4)} nor near 1.0`, ratio, tolerance, rawCentre };
}

/** Extract date -> close from an observation record's response body. */
export function extractBars(observation) {
  const body = observation?.response?.body;
  if (!body || typeof body !== 'object') return { ok: false, reason: 'observation.response.body is absent' };
  const result = body.result ?? body;

  // Two representations are legitimate, and they are NEVER mixed.
  //
  //  - NORMALIZED: what the local daemon actually returns (DhanHistoricalNormalizationResult).
  //    `candles[]` of D02 candle objects. This is what every observation produced by
  //    Invoke-W17E4-Thyrocare.ps1 contains. The comparator originally only understood the
  //    columnar shape below, so a successful 21-candle THYROCARE response was reported as
  //    "response body lacks parallel timestamp/close arrays" and reconstructed zero bars —
  //    a comparator defect, not an absence of data.
  //
  //  - COLUMNAR: the raw vendor payload, retained as a fallback for observations captured
  //    before normalization (attempt 1-3) or straight from the transport seam.
  //
  // Precedence is decided once. If `candles` is present but unusable the function fails
  // closed rather than silently falling through to columnar fields, which could otherwise
  // mix a partial candle list with a partial columnar series.
  const hasCandles = result.candles !== undefined && result.candles !== null;
  if (hasCandles) return extractNormalizedBars(result.candles);
  return extractColumnarBars(result);
}

/** Normalized D02 candles. Exchange-local dates come from the one governed helper. */
function extractNormalizedBars(candles) {
  if (!Array.isArray(candles)) {
    return { ok: false, reason: `result.candles is present but not an array (${typeof candles})` };
  }
  if (candles.length === 0) {
    return { ok: false, reason: 'result.candles is an empty array' };
  }
  const bars = [];
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    if (!c || typeof c !== 'object') {
      return { ok: false, reason: `candles[${i}] is not an object` };
    }
    const date = exchangeLocalDate(c.candleStart);
    if (date === null) {
      return { ok: false, reason: `candles[${i}].candleStart is not a parseable instant (${JSON.stringify(c.candleStart)})` };
    }
    const close = c.close;
    if (typeof close !== 'number' || !Number.isFinite(close)) {
      return { ok: false, reason: `candles[${i}].close is not a finite number (${JSON.stringify(close)})` };
    }
    bars.push({ date, close });
  }
  bars.sort((a, b) => a.date.localeCompare(b.date));
  // A repeated date would make the ex/cum lookup ambiguous, so it is rejected here
  // rather than resolved by an arbitrary last-wins rule.
  const duplicateDates = bars.filter((b, i) => i > 0 && b.date === bars[i - 1].date).map((b) => b.date);
  if (duplicateDates.length > 0) {
    return { ok: false, reason: `duplicate exchange-local date(s): ${[...new Set(duplicateDates)].join(', ')}` };
  }
  return { ok: true, bars, representation: 'NORMALIZED_CANDLES' };
}

/** Raw vendor columnar payload — retained fallback, behaviour unchanged. */
function extractColumnarBars(result) {
  const ts = result.timestamp ?? result.timestamps;
  const close = result.close;
  if (!Array.isArray(ts) || !Array.isArray(close)) {
    return { ok: false, reason: 'response body lacks parallel timestamp/close arrays' };
  }
  if (ts.length !== close.length) {
    return { ok: false, reason: `timestamp/close length mismatch (${ts.length} vs ${close.length})` };
  }
  if (ts.length === 0) {
    return { ok: false, reason: 'timestamp/close arrays are empty' };
  }
  const bars = [];
  for (let i = 0; i < ts.length; i += 1) {
    const ms = Number(ts[i]) * (Number(ts[i]) < 1e12 ? 1000 : 1);
    const date = exchangeLocalDate(ms);
    if (date === null) {
      return { ok: false, reason: `timestamp[${i}] is not a parseable instant (${JSON.stringify(ts[i])})` };
    }
    if (typeof close[i] !== 'number' || !Number.isFinite(close[i])) {
      return { ok: false, reason: `close[${i}] is not a finite number (${JSON.stringify(close[i])})` };
    }
    bars.push({ date, close: close[i] });
  }
  bars.sort((a, b) => a.date.localeCompare(b.date));
  return { ok: true, bars, representation: 'RAW_COLUMNAR' };
}

export function compareBarsToFrozen(bars, expectedSessions = EXPECTED_SESSIONS) {
  const expected = new Set(expectedSessions);
  const seen = new Map();
  const duplicates = [];
  for (const b of bars) {
    if (seen.has(b.date)) duplicates.push(b.date);
    seen.set(b.date, b);
  }
  const missing = expectedSessions.filter((d) => !seen.has(d));
  const unexpected = [...seen.keys()].filter((d) => !expected.has(d)).sort();
  return {
    expectedCount: expectedSessions.length,
    returnedCount: bars.length,
    uniqueCount: seen.size,
    missing,
    unexpected,
    duplicates: [...new Set(duplicates)].sort(),
    complete: missing.length === 0 && unexpected.length === 0 && duplicates.length === 0,
  };
}

/** Apply the governed D04 multiplier. adjusted = raw * factor. */
export function applyD04Factor(bars, factor) {
  return bars.map((b) => ({ date: b.date, close: b.close * factor }));
}

export function buildComparison({ observation, frozen, controlObservation = null }) {
  const problems = [];
  const barsResult = extractBars(observation);
  if (!barsResult.ok) problems.push(barsResult.reason);
  const bars = barsResult.ok ? barsResult.bars : [];

  const shape = compareBarsToFrozen(bars);
  const byDate = new Map(bars.map((b) => [b.date, b.close]));
  const cumClose = byDate.get(CUM_DATE) ?? null;
  const exClose = byDate.get(EX_DATE) ?? null;
  const transition = classifyExDateTransition(cumClose, exClose);

  const factor = frozen?.d04Factor?.value ?? 1 / 3;
  const adjustedFromRaw = bars.length > 0 ? applyD04Factor(bars, factor) : [];
  const adjByDate = new Map(adjustedFromRaw.map((b) => [b.date, b.close]));

  // Frozen published expectations, used only as a sanity band, never as the verdict.
  const frozenCum = 1475.10;
  const frozenEx = 491.70;
  const agreesWithRawFrozen = cumClose !== null && Math.abs(cumClose - frozenCum) / frozenCum <= 0.05;
  const agreesWithAdjustedFrozen = cumClose !== null && Math.abs(cumClose - frozenEx) / frozenEx <= 0.05;

  // INFY control, and the gate it feeds.
  //
  // The control exists to corroborate ATTRIBUTION: that the vendor serves this corporate-action
  // window, not merely that it served some 2025 history. It was previously computed and written
  // to the artifact but never consulted — a failed or absent control left `reachability` at
  // MEASURED_FOR_THIS_WINDOW and `problems` empty, so the output could not be distinguished from
  // one backed by a good control. A gate that never gates is not a gate.
  let control = null;
  if (controlObservation) {
    const c = extractBars(controlObservation);
    if (!c.ok) {
      control = { ok: false, supplied: true, usable: false, reason: c.reason, shape: null, bars: [] };
    } else {
      const cs = compareBarsToFrozen(c.bars);
      const usable = c.bars.length > 0 && cs.returnedCount > 0;
      control = {
        ok: usable,
        supplied: true,
        usable,
        reason: usable ? null : 'control observation contains no usable candles',
        representation: c.representation,
        shape: cs,
        bars: c.bars,
      };
    }
    if (!control.usable) {
      // Supplied but unreadable/empty is a FAILED cross-check, not an absence of one.
      problems.push(`control observation unusable: ${control.reason}`);
    }
  }

  // MEASURED_FOR_THIS_WINDOW asserts attribution, so it requires a valid control that actually
  // yielded candles. Anything less is reported as unmeasured, with the reason stated.
  const reachability = (() => {
    if (bars.length === 0) return 'UNMEASURED';
    if (!control) return 'UNMEASURED_NO_CONTROL';
    if (!control.usable) return 'UNMEASURED_CONTROL_INVALID';
    return 'MEASURED_FOR_THIS_WINDOW';
  })();

  const verdict = transition.verdict;
  const d04Guidance =
    verdict === VERDICT.RAW
      ? 'Vendor serves RAW. D04 must apply the factor: adjusted = raw * 0.3333333333333333.'
      : verdict === VERDICT.ADJUSTED
        ? 'Vendor serves ALREADY-ADJUSTED. D04 must NOT apply the factor again, or the adjustment is double-counted.'
        : 'Adjustment behaviour is NOT established by this observation. Record as UNMEASURED; do not infer it from documentation.';

  return {
    schemaVersion: 1,
    recordId: 'DHAN-W17-E4-O3-COMPARISON',
    generatedAtUtc: new Date().toISOString(),
    sourceObservation: {
      path: observation?.__path ?? null,
      correlationId: observation?.correlationId ?? null,
      target: observation?.target ?? null,
      httpStatus: observation?.response?.httpStatus ?? null,
    },
    frozenExpectations: {
      path: 'evidence/dhan-w17-e4/corporate-actions/thyrocare-bonus-2025-11-28-frozen-expectations.json',
      sha256: frozen?.__sha256 ?? null,
      expectedSessions: EXPECTED_SESSIONS.length,
      d04Factor: factor,
      shareRatio: SHARE_RATIO,
      cumDate: CUM_DATE,
      exDate: EX_DATE,
    },
    barShape: shape,
    exDateTransition: {
      cumDate: CUM_DATE,
      exDate: EX_DATE,
      cumClose,
      exClose,
      ratio: transition.ratio,
      rawCentre: transition.rawCentre,
      tolerance: transition.tolerance,
      verdict: transition.verdict,
      reason: transition.reason,
    },
    crossChecks: {
      agreesWithFrozenRawClose: agreesWithRawFrozen,
      agreesWithFrozenAdjustedClose: agreesWithAdjustedFrozen,
      frozenRawClose: frozenCum,
      frozenAdjustedClose: frozenEx,
      note: 'These are published secondary figures used as a sanity band. The verdict comes from the returned series shape, not from agreement with them.',
    },
    d04FactorApplication: {
      factor,
      convention: 'adjusted = raw * factor',
      sample: adjustedFromRaw.slice(0, 3),
      adjustedCumClose: cumClose !== null ? adjByDate.get(EX_DATE) ?? null : null,
      note: 'Adjusted values are derived from the RETURNED series. If the vendor already adjusted, applying this again is wrong -- see d04Guidance.',
    },
    infyControl: control,
    controlGate: {
      supplied: control !== null,
      usable: control?.usable === true,
      reason: control === null
        ? 'no control observation supplied; window attribution is not corroborated'
        : control.reason,
      rule: 'MEASURED_FOR_THIS_WINDOW requires a supplied control that validates and yields at least one candle.',
    },
    problems,
    verdict,
    d04Guidance,
    disposition: 'NOT_VENDOR_QUALIFIED',
    reachability,
    qualificationNote: 'A successful comparison does not qualify the vendor. Disposition stays NOT_VENDOR_QUALIFIED.',
  };
}

// ── selftest ────────────────────────────────────────────────────────────────────────────────
function selftest() {
  const fail = (m) => { console.error(`[selftest] FAIL - ${m}`); process.exit(1); };
  process.stdout.write('[selftest] O3 comparison\n');

  // A raw feed prints ~1/3 of the cum close at the ex-date.
  const raw = classifyExDateTransition(1475.10, 491.70);
  if (raw.verdict !== VERDICT.RAW) fail(`raw transition classified ${raw.verdict}`);

  // An adjusted feed is continuous.
  const adj = classifyExDateTransition(491.70, 495.00);
  if (adj.verdict !== VERDICT.ADJUSTED) fail(`adjusted transition classified ${adj.verdict}`);

  // Too small for a 2:1 bonus -> indeterminate, not silently "adjusted".
  const small = classifyExDateTransition(1475.10, 900.00);
  if (small.verdict !== VERDICT.INDETERMINATE) fail(`0.61 ratio classified ${small.verdict}`);

  // Missing data is never a verdict.
  if (classifyExDateTransition(null, 491.70).verdict !== VERDICT.INDETERMINATE) fail('null cum not indeterminate');

  // Shape detection.
  const full = EXPECTED_SESSIONS.map((d) => ({ date: d, close: 100 }));
  const s1 = compareBarsToFrozen(full);
  if (!s1.complete || s1.missing.length !== 0) fail('complete series reported incomplete');
  const s2 = compareBarsToFrozen(full.slice(0, 20));
  if (s2.complete || s2.missing.length !== 1) fail('missing session not detected');
  const s3 = compareBarsToFrozen([...full, { date: '2025-11-15', close: 1 }]);
  if (s3.unexpected.length !== 1) fail('weekend bar not flagged unexpected');
  const s4 = compareBarsToFrozen([...full, { date: '2025-11-14', close: 1 }]);
  if (s4.duplicates.length !== 1) fail('duplicate not detected');

  // D04 multiplier convention.
  const ap = applyD04Factor([{ date: EX_DATE, close: 1475.10 }], 1 / 3);
  if (Math.abs(ap[0].close - 491.70) > 0.01) fail('factor application wrong');

  // Bar extraction from an observation shape.
  const obs = { response: { body: { result: { timestamp: [1764288000], close: [491.7] } } } };
  const ex = extractBars(obs);
  if (!ex.ok || ex.bars.length !== 1) fail('bar extraction failed');
  if (extractBars({ response: {} }).ok) fail('absent body accepted');

  process.stdout.write('[selftest] PASS - 12 assertions\n');
}

// ── cli ─────────────────────────────────────────────────────────────────────────────────────
function main(argv) {
  const arg = (name, fallback = null) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
  };

  if (argv.includes('--selftest')) { selftest(); return 0; }

  const obsPath = arg('--observation');
  if (!obsPath) {
    console.error('usage: node w17-thyrocare-compare.mjs --observation <path> [--control <path>] [--out <dir>] [--json]');
    console.error('       node w17-thyrocare-compare.mjs --selftest');
    return 2;
  }
  if (!existsSync(obsPath)) { console.error(`[compare] observation not found: ${obsPath}`); return 2; }
  if (!existsSync(FROZEN_PATH)) { console.error(`[compare] frozen expectations not found: ${FROZEN_PATH}`); return 2; }

  const frozenRaw = readFileSync(FROZEN_PATH, 'utf8');
  const frozen = JSON.parse(frozenRaw);
  frozen.__sha256 = createHash('sha256').update(frozenRaw).digest('hex');

  const observation = JSON.parse(readFileSync(obsPath, 'utf8'));
  observation.__path = obsPath;

  const controlPath = arg('--control');
  let controlObservation = null;
  if (controlPath) {
    // A path that was supplied but cannot be read is reported, never downgraded to "absent".
    if (!existsSync(controlPath)) {
      console.error(`error: --control path does not exist: ${controlPath}`);
      return 2;
    }
    controlObservation = JSON.parse(readFileSync(controlPath, 'utf8'));
  }

  const result = buildComparison({ observation, frozen, controlObservation });

  const outDir = resolve(arg('--out', join(PACKAGE_DIR, '..', 'dhan-w17-e4-o3-thyrocare', 'comparison')));
  mkdirSync(outDir, { recursive: true });
  const stamp = result.generatedAtUtc.replace(/[:.]/g, '-');
  const outPath = join(outDir, `comparison-${stamp}.json`);
  writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');

  if (!argv.includes('--json')) {
    process.stdout.write('\n=== W-17 E4 O3 THYROCARE COMPARISON ===\n');
    process.stdout.write(`  observation      : ${obsPath}\n`);
    process.stdout.write(`  correlationId    : ${result.sourceObservation.correlationId ?? '(none)'}\n`);
    process.stdout.write(`  bars returned    : ${result.barShape.returnedCount} of ${result.barShape.expectedCount} expected\n`);
    if (result.barShape.missing.length) process.stdout.write(`  missing          : ${result.barShape.missing.join(', ')}\n`);
    if (result.barShape.unexpected.length) process.stdout.write(`  UNEXPECTED       : ${result.barShape.unexpected.join(', ')}\n`);
    if (result.barShape.duplicates.length) process.stdout.write(`  DUPLICATE        : ${result.barShape.duplicates.join(', ')}\n`);
    process.stdout.write(`  cum ${CUM_DATE} close : ${result.exDateTransition.cumClose ?? '(absent)'}\n`);
    process.stdout.write(`  ex  ${EX_DATE} close : ${result.exDateTransition.exClose ?? '(absent)'}\n`);
    process.stdout.write(`  ex/cum ratio     : ${result.exDateTransition.ratio !== null ? result.exDateTransition.ratio.toFixed(4) : '(n/a)'}\n`);
    process.stdout.write(`  D04 factor       : ${result.frozenExpectations.d04Factor}\n`);
    process.stdout.write(`\n  VERDICT          : ${result.verdict}\n`);
    process.stdout.write(`  ${result.exDateTransition.reason}\n`);
    process.stdout.write(`  ${result.d04Guidance}\n`);
    const ctl = result.infyControl;
    if (!ctl) {
      process.stdout.write(`\n  control (INFY)   : (none supplied)\n`);
    } else if (ctl.usable) {
      process.stdout.write(`\n  control (INFY)   : OK - bars ${ctl.shape.returnedCount} of ${ctl.shape.expectedCount} expected\n`);
      if (ctl.shape.missing.length) process.stdout.write(`  control missing  : ${ctl.shape.missing.join(', ')}\n`);
    } else {
      process.stdout.write(`\n  control (INFY)   : UNUSABLE - ${ctl.reason}\n`);
    }
    if (result.problems.length) process.stdout.write(`\n  PROBLEMS: ${result.problems.join('; ')}\n`);
    process.stdout.write(`\n  reachability     : ${result.reachability}\n`);
    process.stdout.write(`  disposition      : ${result.disposition}\n`);
    process.stdout.write(`  artifact         : ${outPath}\n`);
  } else {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  }
  return 0;
}

// Only run when invoked directly. Importing this module from the regression tests must
// expose the pure helpers without executing a comparison (which would print usage and
// exit 2). Mirrors the guard already used by w17-validate.mjs.
const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  process.exit(main(process.argv.slice(2)));
}
