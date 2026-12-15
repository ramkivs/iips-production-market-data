/** Internal synchronous deadline check. Timers alone may run late after an event-loop stall. */
const checks = new WeakMap<AbortSignal, () => boolean>();
export function setDhanCancellationCheck(signal: AbortSignal, check: () => boolean): void {
  checks.set(signal, check);
}
export function isDhanCancelled(signal?: AbortSignal): boolean {
  return signal !== undefined && (signal.aborted || (checks.get(signal)?.() ?? false));
}
