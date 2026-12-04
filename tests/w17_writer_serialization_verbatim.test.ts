import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

/**
 * W-17 — the observation writers must not re-serialize the daemon's response body.
 *
 * VL-STR-07 failed on the 2026-12-04 THYROCARE run: recorded 57147dff… vs recomputed
 * 0f7afe8f…. The producer emits candle instants via Date.toISOString(), which always carries
 * three fractional digits ("2025-11-13T18:30:00.000Z"). The writers parsed the response with
 * ConvertFrom-Json, stored that object as the body, then serialized the whole observation with
 * ConvertTo-Json — and Windows PowerShell re-emits the same instant WITHOUT the fraction
 * ("2025-11-13T18:30:00Z"). The provenance contentDigest hashes candleStart/candleEnd as
 * literal strings, so the retained observation no longer reproduced the digest recorded over
 * the producer's array. Restoring ".000Z" on the retained series reproduced the recorded
 * digest exactly, which proved the candle values were intact and only the rendering changed.
 *
 * The thyrocare writer was fixed in 1fbdef7. The attempt3 writer carried the identical defect
 * and is fixed here. These tests pin BOTH writers, because fixing only one is exactly how this
 * defect survived the first repair.
 */

const ROOT = resolve(process.cwd());
const THYROCARE = 'evidence/dhan-w17-e4/scripts/thyrocare/Invoke-W17E4-Thyrocare.ps1';
const ATTEMPT3 = 'evidence/dhan-w17-e4/scripts/attempt3/Invoke-W17E4-Attempt3.ps1';

const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');

/**
 * Executable lines only. Both writers' commentary quotes the invalid forms they replaced
 * ("body = $parsedBody", '2025-11-13T18:30:00Z'), so a naive grep over the whole file would
 * match the explanation rather than the code.
 */
const codeOf = (p: string): string =>
  read(p)
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');

const WRITERS = [
  { label: 'thyrocare', path: THYROCARE },
  { label: 'attempt3', path: ATTEMPT3 },
];

// ── The digest itself, exercised across a real serialization boundary ────────────────────

/** The producer's canonicalization, reproduced verbatim from dhan_historical_provenance.ts. */
function contentDigest(candles: readonly Record<string, unknown>[]): string {
  const canonical = candles.map((c) => [
    c.companyId,
    c.symbol,
    c.interval,
    c.candleStart,
    c.candleEnd,
    c.open,
    c.high,
    c.low,
    c.close,
    c.volume,
    (c.vwap as unknown) ?? null,
    (c.tradeCount as unknown) ?? null,
    c.isAdjusted ? 'ADJ' : 'UNADJ',
    (c.securityIdentity as { securityId?: unknown } | undefined)?.securityId ?? null,
  ]);
  return `sha256:${createHash('sha256').update(JSON.stringify(canonical)).digest('hex')}`;
}

/** A producer-faithful candle, built the way dhan_historical_adapter.ts:147-160 builds it. */
function producerCandle(startMs: number, close: number) {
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

function producerSeries(count = 21) {
  const out = [];
  let t = Date.parse('2025-11-13T18:30:00Z');
  for (let i = 0; i < count; i += 1) {
    out.push(producerCandle(t, 521.33 + i));
    t += 86_400_000;
  }
  return out;
}

describe('VL-STR-07: timestamps survive the writing path unchanged', () => {
  it('the producer emits millisecond precision for every candle', () => {
    for (const c of producerSeries()) {
      assert.match(c.candleStart, /\.\d{3}Z$/, 'producer candleStart must carry .000Z');
      assert.match(c.candleEnd, /\.\d{3}Z$/, 'producer candleEnd must carry .000Z');
    }
  });

  it('a verbatim-spliced record reproduces the recorded digest after write → disk → reload', () => {
    const dir = mkdtempSync(join(tmpdir(), 'w17-writer-'));
    try {
      const candles = producerSeries();
      const recorded = contentDigest(candles);

      // Exactly what the corrected writers produce: parsed structure + the original response
      // text spliced in as raw JSON (never as an escaped string).
      const daemonText = JSON.stringify({
        ok: true,
        result: { candles, returnedCandleCount: candles.length, coverageClaim: 'ACCESS_PENDING_UNVERIFIED' },
      });
      const obsPath = join(dir, 'observation.json');
      writeFileSync(
        obsPath,
        `{"correlationId":"x","response":{"httpStatus":200,"body":${daemonText},` +
          `"bodyRepresentation":"DAEMON_RESPONSE_TEXT_VERBATIM"}}`,
        'utf8'
      );

      const reloaded = JSON.parse(readFileSync(obsPath, 'utf8'));
      assert.equal(reloaded.response.bodyRepresentation, 'DAEMON_RESPONSE_TEXT_VERBATIM');
      assert.equal(
        reloaded.response.body.result.candles[0].candleStart,
        '2025-11-13T18:30:00.000Z',
        'the .000Z representation must survive the round-trip'
      );
      assert.equal(
        contentDigest(reloaded.response.body.result.candles),
        recorded,
        'the digest must be recomputable from the retained record'
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the OLD writer behaviour is what broke it — pinned as the negative', () => {
    const candles = producerSeries();
    const recorded = contentDigest(candles);

    // What ConvertFrom-Json → ConvertTo-Json did to every instant.
    const stripped = candles.map((c) => ({
      ...c,
      candleStart: String(c.candleStart).replace('.000Z', 'Z'),
      candleEnd: String(c.candleEnd).replace('.000Z', 'Z'),
    }));
    assert.notEqual(contentDigest(stripped), recorded, 'stripping the fraction must change the digest');

    // The host diagnostic's H1 result: restoring .000Z reproduces the recorded digest exactly.
    const restored = stripped.map((c) => ({
      ...c,
      candleStart: new Date(Date.parse(String(c.candleStart))).toISOString(),
      candleEnd: new Date(Date.parse(String(c.candleEnd))).toISOString(),
    }));
    assert.equal(contentDigest(restored), recorded, 'H1 restore must reproduce the recorded digest');
  });

  it('a genuinely modified candle still fails verification', () => {
    const candles = producerSeries();
    const recorded = contentDigest(candles);
    const tampered = candles.map((c, i) => (i === 5 ? { ...c, close: c.close + 0.01 } : c));
    assert.notEqual(contentDigest(tampered), recorded, 'a real change must still be detected');
  });
});

// ── Both writer paths must use the corrected approach ───────────────────────────────────

describe('VL-STR-07: every observation writer preserves the body verbatim', () => {
  for (const w of WRITERS) {
    describe(w.label, () => {
      it('does not store the re-serialized parsed object as the body', () => {
        const code = codeOf(w.path);
        assert.ok(
          !/^\s+body\s*=\s*\$parsedBody\s*$/m.test(code),
          'the parsed object must never be assigned to response.body — that is the defect'
        );
      });

      it('retains the daemon response text for splicing', () => {
        assert.match(codeOf(w.path), /\$responseBodyJson\s*=/, 'the verbatim response text must be retained');
      });

      it('declares the body representation', () => {
        assert.ok(
          read(w.path).includes("bodyRepresentation = 'DAEMON_RESPONSE_TEXT_VERBATIM'"),
          'the record must state that the body is verbatim daemon text'
        );
      });

      it('splices the body as raw JSON rather than embedding an escaped string', () => {
        const code = codeOf(w.path);
        assert.match(code, /\$obsJson\s*=\s*\$obsJson\.Replace\(/, 'the splice is what keeps the bytes intact');
        assert.match(code, /\$bodyMarker\s*=/, 'a per-run marker makes the replacement unambiguous');
      });

      it('refuses to write an observation whose body is not JSON', () => {
        assert.match(
          codeOf(w.path),
          /refusing to write an observation whose response body is not JSON/,
          'a marker must never reach evidence'
        );
      });

      it('still computes the body digest over the raw text', () => {
        assert.match(codeOf(w.path), /bodySha256/, 'body integrity must remain independently checkable');
      });
    });
  }
});

describe('VL-STR-07: no writer anywhere reintroduces the defect', () => {
  it('no PowerShell writer assigns $parsedBody to a response body', () => {
    for (const w of WRITERS) {
      const code = codeOf(w.path);
      assert.equal(
        /body\s*=\s*\$parsedBody/.test(code),
        false,
        `${w.label} must not re-serialize the parsed body`
      );
    }
  });

  it('both writers are fixed together, so a one-sided repair cannot pass', () => {
    // The original defect survived because only one writer was repaired. This asserts the
    // set, not a single file.
    const splicePresent = WRITERS.map((w) => codeOf(w.path).includes('$obsJson.Replace'));
    assert.deepEqual(splicePresent, [true, true], 'every writer must splice verbatim');
  });
});
