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

/**
 * `startedMono` is read immediately after `receivedAt`. Returns the actual later
 * evaluation instant, or null when the quote cannot safely be evaluated in time.
 * The one-second bound includes normalization and scheduler delay after receipt.
 */
export async function deferredQuoteEvaluationTime(
  asOf: string,
  receivedAt: string,
  startedMono: number,
  now: () => Date,
  timing: DhanQuoteTiming,
): Promise<string | null> {
  const tradeMs = Date.parse(asOf);
  const receivedMs = Date.parse(receivedAt);
  const lead = tradeMs - receivedMs;
  if (!Number.isFinite(startedMono) || !Number.isFinite(lead) || lead <= 0 || lead > DHAN_QUOTE_MAX_FUTURE_WAIT_MS) return null;

  const read = (): { wall: number; mono: number } | null => {
    const wall = now().getTime();
    const mono = timing.monotonicNow();
    const wallElapsed = wall - receivedMs;
    const monoElapsed = mono - startedMono;
    if (!Number.isFinite(wall) || !Number.isFinite(mono) || wallElapsed < 0 || monoElapsed < 0 ||
        wallElapsed > DHAN_QUOTE_MAX_FUTURE_WAIT_MS || monoElapsed > DHAN_QUOTE_MAX_FUTURE_WAIT_MS ||
        Math.abs(wallElapsed - monoElapsed) > CLOCK_READ_TOLERANCE_MS) return null;
    return { wall, mono };
  };

  try {
    const before = read();
    if (!before) return null;
    if (before.wall < tradeMs) await timing.sleep(tradeMs - before.wall);
    const after = read();
    if (!after || after.wall < before.wall || after.mono < before.mono || after.wall < tradeMs) return null;
    return new Date(after.wall).toISOString();
  } catch {
    return null;
  }
}
