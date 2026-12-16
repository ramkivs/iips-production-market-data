/**
 * Bounded deferral for a session-aware quote just ahead of local receipt time.
 * No timestamp is rewritten and no provider request is made here.
 */
export const DHAN_QUOTE_MAX_FUTURE_WAIT_MS = 1_000;
// Date has millisecond resolution and clock reads are not simultaneous. A larger
// disagreement suggests a wall-clock adjustment; smaller jumps are not detectable.
const CLOCK_READ_TOLERANCE_MS = 50;

export interface DhanQuoteTiming {
  readonly monotonicNow: () => number;
  readonly sleep: (ms: number) => Promise<void>;
}

export const defaultDhanQuoteTiming: DhanQuoteTiming = {
  monotonicNow: () => performance.now(),
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
};

/** Finite, non-sensitive reason for an unsuccessful bounded wait. */
export type QuoteWaitFailure = 'INVALID_INPUT' | 'FUTURE_LEAD_EXCEEDS_LIMIT' | 'CLOCK_INVALID' | 'CLOCK_REGRESSED' | 'CLOCK_DISAGREEMENT' | 'WAIT_LIMIT_EXCEEDED' | 'CLOCK_NO_PROGRESS' | 'WAIT_ATTEMPT_LIMIT' | 'WAIT_FAILED';
export type QuoteWaitResult = { evaluatedAt: string; reason: null } | { evaluatedAt: null; reason: QuoteWaitFailure };

/** Re-evaluate only after the real wall clock reaches asOf; never exceed the original limit. */
export async function deferredQuoteEvaluation(
  asOf: string, receivedAt: string, startedMono: number, now: () => Date, timing: DhanQuoteTiming,
): Promise<QuoteWaitResult> {
  const tradeMs = Date.parse(asOf), receivedMs = Date.parse(receivedAt);
  const lead = tradeMs - receivedMs;
  const fail = (reason: QuoteWaitFailure): QuoteWaitResult => ({ evaluatedAt: null, reason });
  if (!Number.isFinite(startedMono) || !Number.isFinite(lead) || lead <= 0) return fail('INVALID_INPUT');
  if (lead > DHAN_QUOTE_MAX_FUTURE_WAIT_MS) return fail('FUTURE_LEAD_EXCEEDS_LIMIT');
  const read = (): { wall: number; mono: number; reason: null } | { wall: null; mono: null; reason: QuoteWaitFailure } => {
    const wall = now().getTime(), mono = timing.monotonicNow();
    const wallElapsed = wall - receivedMs, monoElapsed = mono - startedMono;
    const bad = (reason: QuoteWaitFailure) => ({ wall: null, mono: null, reason });
    if (!Number.isFinite(wall) || !Number.isFinite(mono)) return bad('CLOCK_INVALID');
    if (wallElapsed < 0 || monoElapsed < 0) return bad('CLOCK_REGRESSED');
    if (wallElapsed > DHAN_QUOTE_MAX_FUTURE_WAIT_MS || monoElapsed > DHAN_QUOTE_MAX_FUTURE_WAIT_MS) return bad('WAIT_LIMIT_EXCEEDED');
    if (Math.abs(wallElapsed - monoElapsed) > CLOCK_READ_TOLERANCE_MS) return bad('CLOCK_DISAGREEMENT');
    return { wall, mono, reason: null };
  };
  try {
    let current = read();
    if (current.reason !== null) return fail(current.reason);
    // Guard an injected/broken timer that repeatedly returns early: no unbounded loop.
    let attempts = 0;
    for (; attempts < 16 && current.wall < tradeMs; attempts++) {
      await timing.sleep(tradeMs - current.wall);
      const next = read();
      if (next.reason !== null) return fail(next.reason);
      if (next.wall < current.wall || next.mono < current.mono) return fail('CLOCK_REGRESSED');
      if (next.wall === current.wall && next.mono === current.mono) return fail('CLOCK_NO_PROGRESS');
      current = next;
    }
    if (current.wall < tradeMs) return fail('WAIT_ATTEMPT_LIMIT');
    if (attempts === 0) {
      // Retain the original second clock read even when normalization already
      // took long enough: a clock regression must not be accepted as success.
      const next = read();
      if (next.reason !== null) return fail(next.reason);
      if (next.wall < current.wall || next.mono < current.mono) return fail('CLOCK_REGRESSED');
      current = next;
    }
    return { evaluatedAt: new Date(current.wall).toISOString(), reason: null };
  } catch {
    return fail('WAIT_FAILED');
  }
}

/** Compatibility wrapper: returns only the later instant or null. */
export async function deferredQuoteEvaluationTime(
  asOf: string, receivedAt: string, startedMono: number, now: () => Date, timing: DhanQuoteTiming,
): Promise<string | null> {
  return (await deferredQuoteEvaluation(asOf, receivedAt, startedMono, now, timing)).evaluatedAt;
}
