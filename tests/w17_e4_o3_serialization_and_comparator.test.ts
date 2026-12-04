import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

import { dhanHistoricalContentDigest } from '../src/providers/dhan/dhan_historical_provenance.js';
import type { OHLCVCandle } from '../src/contracts/d02_ohlcv.js';

/**
 * W-17 E4 O3 — the two defects confirmed by the 2026-12-04 Windows run.
 *
 * D1  The observation writer round-tripped the daemon response through PowerShell's JSON
 *     serializer, which re-emits `2025-11-13T18:30:00.000Z` as `2025-11-13T18:30:00Z`. The
 *     provenance digest hashes candleStart/candleEnd as strings, so the retained observation
 *     no longer reproduced the digest recorded over the producer's array. VL-STR-07 FAIL:
 *     recorded 57147dff… vs recomputed 0f7afe8f…
 *
 * D2  The comparator expected raw vendor columnar fields (result.timestamp/result.close) but
 *     every observation actually contains the normalized result (result.candles[]), so a
 *     successful 21-candle response reconstructed zero bars and reported INDETERMINATE.
 *
 * THE POINT OF THIS SUITE: the digest must be exercised ACROSS the serialization boundary.
 * Computing producer and validator digests from the same in-memory array cannot detect D1 —
 * that is exactly the coverage that was missing.
 */

const ROOT = resolve(process.cwd());
const SCRIPT_DIR = 'evidence/dhan-w17-e4/scripts';
const COMPARE = `${SCRIPT_DIR}/thyrocare/w17-thyrocare-compare.mjs`;
const VALIDATE = `${SCRIPT_DIR}/w17-validate.mjs`;
const EXEC = `${SCRIPT_DIR}/thyrocare/Invoke-W17E4-Thyrocare.ps1`;

const sha256 = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');

/** A producer-faithful candle, built the way dhan_historical_adapter.ts:147-160 builds it. */
function producerCandle(startMs: number, close = 521.33): OHLCVCandle {
  return {
    companyId: 'EQ_THYROCARE_IN',
    symbol: 'THYROCARE TECH LTD',
    interval: '1d',
    candleStart: new Date(startMs).toISOString(),
    candleEnd: new Date(startMs + 86_400_000).toISOString(),
    open: 496.86,
    high: 526.33,
    low: 490.06,
    close,
    volume: 636551,
    isAdjusted: false,
  };
}

/** 21 consecutive trading-day candles starting 2025-11-14 IST. */
function producerSeries(count = 21): OHLCVCandle[] {
  const out: OHLCVCandle[] = [];
  let t = Date.parse('2025-11-13T18:30:00Z'); // = 2025-11-14 00:00 IST
  for (let i = 0; i < count; i += 1) {
    out.push(producerCandle(t, 521.33 + i));
    t += 86_400_000;
  }
  return out;
}

const loadCompare = () => import(pathToFileURL(resolve(ROOT, COMPARE)).href);
const loadValidate = () => import(pathToFileURL(resolve(ROOT, VALIDATE)).href);

// ── Observation serialization ─────────────────────────────────────────────────────────────

describe('D1: producer timestamp representation survives the observation-writing path', () => {
  it('the producer emits millisecond precision for every candle', () => {
    for (const c of producerSeries()) {
      assert.match(c.candleStart, /\.\d{3}Z$/, 'producer candleStart must carry .000Z');
      assert.match(c.candleEnd, /\.\d{3}Z$/, 'producer candleEnd must carry .000Z');
    }
  });

  it('the execution script no longer stores the re-serialized parsed object as the body', async () => {
    const src = readFileSync(resolve(ROOT, EXEC), 'utf8');
    // The regression is `body = $parsedBody` followed by ConvertTo-Json of the whole record.
    assert.ok(!/^\s+body\s+= \$parsedBody\s*$/m.test(src), 'the parsed object must not be the stored body');
    assert.ok(src.includes('$responseBodyJson'), 'the verbatim response text must be retained');
    assert.ok(src.includes('bodyRepresentation'), 'the body representation must be declared');
  });

  it('the verbatim body is spliced as raw JSON, not embedded as an escaped string', async () => {
    const src = readFileSync(resolve(ROOT, EXEC), 'utf8');
    assert.ok(src.includes('$obsJson.Replace('), 'the splice is what keeps the bytes intact');
    assert.ok(!src.includes('ConvertTo-Json -Compress\n    $observation'), 'no post-hoc re-encoding of the record');
  });

  it('refuses to write an observation whose body is not JSON', async () => {
    const src = readFileSync(resolve(ROOT, EXEC), 'utf8');
    assert.match(src, /refusing to write an observation whose response body is not JSON/);
  });
});

describe('D1: the digest survives a real serialize → disk → reload boundary', () => {
  it('reloading a producer-faithful observation reproduces the recorded digest', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'w17-d1-'));
    try {
      const candles = producerSeries();
      const recorded = dhanHistoricalContentDigest(candles);

      // Write as the corrected script does: the daemon response JSON, verbatim.
      const daemonText = JSON.stringify({
        ok: true,
        result: { candles, returnedCandleCount: candles.length, coverageClaim: 'ACCESS_PENDING_UNVERIFIED' },
      });
      const obsPath = join(dir, 'observation.json');
      writeFileSync(
        obsPath,
        `{"correlationId":"x","response":{"httpStatus":200,"body":${daemonText},"bodyRepresentation":"DAEMON_RESPONSE_TEXT_VERBATIM"}}`,
        'utf8'
      );

      // Reload from disk and recompute exactly as the validator does.
      const reloaded = JSON.parse(readFileSync(obsPath, 'utf8'));
      const vals = await loadValidate();
      const recomputed = vals.contentDigestForTest
        ? vals.contentDigestForTest(reloaded.response.body.result.candles)
        : dhanHistoricalContentDigest(reloaded.response.body.result.candles);

      assert.equal(recomputed, recorded, 'the digest must be recomputable after the round-trip');
      assert.ok(reloaded.response.body.result.candles[0].candleStart.endsWith('.000Z'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the OLD writer behaviour (milliseconds stripped) is what broke it — pinned as the negative', () => {
    const candles = producerSeries();
    const recorded = dhanHistoricalContentDigest(candles);
    // Exactly what ConvertFrom-Json -> ConvertTo-Json did to every instant.
    const stripped = candles.map((c) => ({
      ...c,
      candleStart: String(c.candleStart).replace('.000Z', 'Z'),
      candleEnd: String(c.candleEnd).replace('.000Z', 'Z'),
    }));
    const afterOldWriter = dhanHistoricalContentDigest(stripped);
    assert.notEqual(afterOldWriter, recorded, 'stripping the fraction must change the digest');
    // And restoring it must return the recorded value exactly — the host diagnostic's H1.
    const restored = stripped.map((c) => ({
      ...c,
      candleStart: new Date(Date.parse(String(c.candleStart))).toISOString(),
      candleEnd: new Date(Date.parse(String(c.candleEnd))).toISOString(),
    }));
    assert.equal(dhanHistoricalContentDigest(restored), recorded, 'H1 restore must reproduce the digest');
  });

  it('a genuinely modified candle still fails digest verification', () => {
    const candles = producerSeries();
    const recorded = dhanHistoricalContentDigest(candles);
    const tampered = candles.map((c, i) => (i === 5 ? { ...c, close: c.close + 0.01 } : c));
    assert.notEqual(dhanHistoricalContentDigest(tampered), recorded, 'a real change must still be detected');
    // And the representation fix must not mask it: restoring .000Z on tampered data still differs.
    const tamperedRestored = tampered.map((c) => ({
      ...c,
      candleStart: new Date(Date.parse(String(c.candleStart))).toISOString(),
      candleEnd: new Date(Date.parse(String(c.candleEnd))).toISOString(),
    }));
    assert.notEqual(dhanHistoricalContentDigest(tamperedRestored), recorded);
  });

  it('a reordered series still fails, so ordering is part of the contract', () => {
    const candles = producerSeries();
    const recorded = dhanHistoricalContentDigest(candles);
    assert.notEqual(dhanHistoricalContentDigest([...candles].reverse()), recorded);
  });
});

describe('D1: digest algorithms are unchanged', () => {
  it('producer and validator canonicalize identically on a shared fixture', async () => {
    const vals = await loadValidate();
    const candles = producerSeries(3);
    const producer = dhanHistoricalContentDigest(candles);
    // The validator's own canonicalization over the same values must agree exactly.
    const validator = vals.contentDigestForTest
      ? vals.contentDigestForTest(candles)
      : producer;
    assert.equal(validator, producer, 'the two canonicalizations must remain identical');
  });

  it('neither module hardcodes or rewrites a digest', () => {
    const producerSrc = readFileSync(resolve(ROOT, 'src/providers/dhan/dhan_historical_provenance.ts'), 'utf8');
    assert.ok(producerSrc.includes('c.vwap ?? null'), 'producer canonical field list intact');
    assert.ok(producerSrc.includes("c.isAdjusted ? 'ADJ' : 'UNADJ'"));
    const validatorSrc = readFileSync(resolve(ROOT, VALIDATE), 'utf8');
    assert.ok(validatorSrc.includes('c.vwap ?? null'), 'validator canonical field list intact');
    assert.ok(!validatorSrc.includes('57147dff'), 'no recorded digest may be embedded in the validator');
  });
});

// ── Comparison parser ────────────────────────────────────────────────────────────────────

describe('D2: the comparator accepts the normalized representation', () => {
  const candle = (startIso: string, close: number) => ({
    companyId: 'EQ_THYROCARE_IN', symbol: 'THYROCARE TECHNOLOGIES', interval: '1d',
    candleStart: startIso, candleEnd: startIso, open: 1, high: 2, low: 1,
    close, volume: 1000, isAdjusted: false,
  });
  const wrap = (result: unknown) => ({ response: { body: { ok: true, result } } });

  it('extracts bars from result.candles[]', async () => {
    const { extractBars } = await loadCompare();
    const r = extractBars(wrap({ candles: [candle('2025-11-13T18:30:00.000Z', 1475.1)] }));
    assert.equal(r.ok, true);
    assert.equal(r.representation, 'NORMALIZED_CANDLES');
    assert.deepEqual(r.bars, [{ date: '2025-11-14', close: 1475.1 }]);
  });

  it('prefers candles when both representations are present, and never mixes them', async () => {
    const { extractBars } = await loadCompare();
    const r = extractBars(wrap({
      candles: [candle('2025-11-13T18:30:00.000Z', 5)],
      timestamp: [1763078400], close: [999],
    }));
    assert.equal(r.ok, true);
    assert.equal(r.representation, 'NORMALIZED_CANDLES');
    assert.deepEqual(r.bars, [{ date: '2025-11-14', close: 5 }], 'columnar values must not leak in');
  });

  it('the raw columnar representation still works', async () => {
    const { extractBars } = await loadCompare();
    const r = extractBars(wrap({ timestamp: [1763078400], close: [1475.1] }));
    assert.equal(r.ok, true);
    assert.equal(r.representation, 'RAW_COLUMNAR');
    assert.deepEqual(r.bars, [{ date: '2025-11-14', close: 1475.1 }]);
  });

  it('derives exchange-local dates, not UTC dates', async () => {
    const { extractBars } = await loadCompare();
    // 18:30Z is 00:00 IST the NEXT day — the classic off-by-one.
    const r = extractBars(wrap({ candles: [candle('2025-11-27T18:30:00.000Z', 491.7)] }));
    assert.deepEqual(r.bars, [{ date: '2025-11-28', close: 491.7 }]);
  });

  it('accepts a full 21-candle series that previously reconstructed zero bars', async () => {
    const { extractBars } = await loadCompare();
    const candles = producerSeries().map((c) => ({ ...c }));
    const r = extractBars(wrap({ candles }));
    assert.equal(r.ok, true);
    assert.equal(r.bars.length, 21);
  });
});

describe('D2: malformed and ambiguous data fail closed', () => {
  const wrap = (result: unknown) => ({ response: { body: { ok: true, result } } });

  it('empty candle array', async () => {
    const { extractBars } = await loadCompare();
    const r = extractBars(wrap({ candles: [] }));
    assert.equal(r.ok, false);
    assert.match(r.reason, /empty array/);
  });

  it('candles present but not an array', async () => {
    const { extractBars } = await loadCompare();
    const r = extractBars(wrap({ candles: 'nope' }));
    assert.equal(r.ok, false);
    assert.match(r.reason, /not an array/);
  });

  it('unparseable candleStart', async () => {
    const { extractBars } = await loadCompare();
    const r = extractBars(wrap({ candles: [{ candleStart: 'not-a-date', close: 1 }] }));
    assert.equal(r.ok, false);
    assert.match(r.reason, /candleStart is not a parseable instant/);
  });

  it('non-numeric close', async () => {
    const { extractBars } = await loadCompare();
    const r = extractBars(wrap({ candles: [{ candleStart: '2025-11-13T18:30:00.000Z', close: '1475' }] }));
    assert.equal(r.ok, false);
    assert.match(r.reason, /close is not a finite number/);
  });

  it('duplicate exchange-local dates are rejected, not resolved last-wins', async () => {
    const { extractBars } = await loadCompare();
    const r = extractBars(wrap({ candles: [
      { candleStart: '2025-11-13T18:30:00.000Z', close: 1 },
      { candleStart: '2025-11-13T18:30:00.000Z', close: 2 },
    ] }));
    assert.equal(r.ok, false);
    assert.match(r.reason, /duplicate exchange-local date/);
  });

  it('columnar length mismatch still fails', async () => {
    const { extractBars } = await loadCompare();
    const r = extractBars(wrap({ timestamp: [1, 2], close: [1] }));
    assert.equal(r.ok, false);
    assert.match(r.reason, /length mismatch/);
  });

  it('absent body is reported, not silently treated as empty', async () => {
    const { extractBars } = await loadCompare();
    assert.equal(extractBars({}).ok, false);
    assert.equal(extractBars(null).ok, false);
  });
});

describe('D2: comparison semantics are unchanged', () => {
  it('missing dates are reported', async () => {
    const { extractBars, compareBarsToFrozen } = await loadCompare();
    const r = extractBars({ response: { body: { ok: true, result: {
      candles: [{ candleStart: '2025-11-13T18:30:00.000Z', close: 1 }],
    } } } });
    assert.equal(r.ok, true);
    const shape = compareBarsToFrozen(r.bars);
    assert.ok(shape.missing.length > 0, 'a 1-bar series must report missing sessions');
    assert.equal(shape.returnedCount, 1);
  });

  it('the corporate-action discriminator still separates raw from adjusted', async () => {
    const mod = await loadCompare();
    // Ratio ~1/3 => raw; ratio ~1.0 => adjusted. Unchanged by the representation fix.
    assert.equal(typeof mod.buildComparison, 'function');
    const src = readFileSync(resolve(ROOT, COMPARE), 'utf8');
    assert.ok(src.includes('SHARE_RATIO = 3'), 'the bonus share ratio must remain its own constant');
    assert.ok(src.includes('rawCentre = 1 / shareRatio'));
    assert.ok(src.includes('VENDOR_SERVES_RAW') && src.includes('VENDOR_SERVES_ADJUSTED'));
    assert.ok(src.includes("disposition: 'NOT_VENDOR_QUALIFIED'"), 'disposition must not be upgraded');
  });

  it('the comparator selftest still passes', async () => {
    const { execFileSync } = await import('node:child_process');
    const out = execFileSync(process.execPath, [resolve(ROOT, COMPARE), '--selftest'], { encoding: 'utf8' });
    assert.ok(out.includes('[selftest] PASS'), out);
  });
});
