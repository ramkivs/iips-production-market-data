/** Process-local FIFO gate for actual market quote request starts. No vendor data is retained. */
import { performance } from 'node:perf_hooks';
import { DhanTransportTimeoutError, DhanTransportUnavailableError } from './dhan_api_client.js';

type Timer = ReturnType<typeof setTimeout>;
type Entry = { start: () => void; reject: (error: Error) => void; signal: AbortSignal; abort: () => void };

export class DhanQuoteScheduler {
  private readonly queue: Entry[] = [];
  private lastStart: number | undefined;
  private lastClock = 0;
  private timer: Timer | undefined;
  private closed = false;
  private starting = false;

  constructor(
    private readonly spacingMs = 1100,
    private readonly maxWaiting = 64,
    private readonly clock: () => number = () => performance.now(),
    private readonly setTimer: (fn: () => void, ms: number) => Timer = setTimeout,
    private readonly clearTimer: (timer: Timer) => void = clearTimeout,
  ) {
    if (!Number.isSafeInteger(spacingMs) || spacingMs < 1000 || spacingMs > 60000 ||
        !Number.isSafeInteger(maxWaiting) || maxWaiting < 1 || maxWaiting > 10000) {
      throw new Error('Invalid Dhan quote scheduler configuration');
    }
  }

  /** Starts work synchronously at the granted boundary; work completion never holds a permit. */
  public run<T>(signal: AbortSignal, start: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new DhanTransportUnavailableError('Dhan quote scheduler is shut down'));
    if (signal.aborted) return Promise.reject(new DhanTransportTimeoutError());
    // Existing waiters cannot be overtaken, even when the next slot is due.
    if (this.queue.length >= this.maxWaiting) return Promise.reject(new DhanTransportUnavailableError('Dhan quote scheduler queue is full'));
    return new Promise<T>((resolve, reject) => {
      const entry: Entry = {
        signal, reject,
        start: () => {
          try { resolve(start()); } catch (error) { reject(error); }
        },
        abort: () => {
          const i = this.queue.indexOf(entry);
          if (i !== -1) {
            this.queue.splice(i, 1);
            signal.removeEventListener('abort', entry.abort);
            reject(new DhanTransportTimeoutError());
            this.drain();
          }
        },
      };
      signal.addEventListener('abort', entry.abort, { once: true });
      this.queue.push(entry);
      this.drain();
    });
  }

  public shutdown(): void {
    this.closed = true;
    if (this.timer !== undefined) this.clearTimer(this.timer);
    this.timer = undefined;
    for (const entry of this.queue.splice(0)) {
      entry.signal.removeEventListener('abort', entry.abort);
      entry.reject(new DhanTransportUnavailableError('Dhan quote scheduler is shut down'));
    }
  }

  private drain(): void {
    if (this.timer !== undefined) this.clearTimer(this.timer);
    this.timer = undefined;
    if (this.closed || this.starting || this.queue.length === 0) return;
    const observed = this.clock();
    if (!Number.isFinite(observed)) {
      this.shutdown();
      return;
    }
    // performance.now is monotonic. Clamping also fails safely if an injected clock regresses.
    const now = Math.max(this.lastClock, observed);
    this.lastClock = now;
    const wait = this.lastStart === undefined ? 0 : Math.max(0, this.lastStart + this.spacingMs - now);
    if (wait > 0) {
      this.timer = this.setTimer(() => { this.timer = undefined; this.drain(); }, wait);
      return;
    }
    const entry = this.queue.shift()!;
    entry.signal.removeEventListener('abort', entry.abort);
    if (entry.signal.aborted) {
      entry.reject(new DhanTransportTimeoutError());
    } else {
      this.lastStart = now;
      // No re-entrant caller may start until the initiating callback returns. Record
      // the later clock too: slow synchronous fetch setup can only lengthen spacing.
      this.starting = true;
      try { entry.start(); }
      finally {
        this.starting = false;
        const afterStart = this.clock();
        if (!Number.isFinite(afterStart)) this.shutdown();
        else {
          this.lastClock = Math.max(this.lastClock, afterStart);
          this.lastStart = this.lastClock;
        }
      }
    }
    this.drain();
  }
}
