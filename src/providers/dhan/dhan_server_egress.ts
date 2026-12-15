/**
 * Institutional Investment Platform System (IIPS)
 * IPD-Owned Non-Production Server-Side Dhan HTTPS Egress Transport (Stage 1)
 *
 * Governed under: AD-01..AD-18 / AD-CHARTER-2026-01 / AD-17 (Zero-Plaintext)
 *
 * OWNERSHIP & ISOLATION POLICY:
 *  - Exclusively owned by IPD server-side code.
 *  - Deliberately NOT exported from `iips-production-market-data/dhan-server`
 *    (`src/providers/dhan/package.ts`) and NEVER included in browser closures:
 *    external consumers (IRR) may only consume `MarketDataTransportClient` and
 *    must never instantiate Dhan vendor egress transports.
 *  - NOT the default transport on `DhanApiClient` (`PreAccessNoNetworkTransport`
 *    remains the unconditional default).
 *  - Restricted strictly to local, single-user, non-production execution;
 *    production mode is refused fail-closed before any socket is opened.
 *  - Enforces HTTPS-only, origin-pinned egress, intact TLS certificate
 *    verification (`NODE_TLS_REJECT_UNAUTHORIZED !== '0'`), `redirect: 'error'`
 *    (preventing credential header forwarding across redirects), and bounded
 *    request timeouts.
 */

import { performance } from 'node:perf_hooks';
import { DhanQuoteScheduler } from './dhan_quote_scheduler.js';

import {
  DHAN_DEFAULT_BASE_URL,
  DhanEnvSource,
  isDhanProductionEnvironment,
} from './dhan_config.js';
import {
  DhanHttpRequest,
  DhanHttpResponse,
  DhanHttpTransport,
  DhanProductionNotAuthorizedError,
  DhanTransportTimeoutError,
  DhanTransportUnavailableError,
} from './dhan_api_client.js';

// One coordinator per loaded IPD server module, shared by all real transport instances.
let processQuoteScheduler: DhanQuoteScheduler | undefined;
function getProcessQuoteScheduler(): DhanQuoteScheduler {
  if (!processQuoteScheduler) {
    const raw = process.env['IIPS_DHAN_QUOTE_SPACING_MS'];
    if (raw !== undefined && !/^[0-9]+$/.test(raw)) throw new Error('Invalid IIPS_DHAN_QUOTE_SPACING_MS');
    processQuoteScheduler = new DhanQuoteScheduler(raw === undefined ? 1100 : Number(raw));
  }
  return processQuoteScheduler;
}

export interface DhanServerHttpsTransportOptions {
  /** Allowed HTTPS base URL (origin + path prefix); defaults to DHAN_DEFAULT_BASE_URL. */
  readonly allowedBaseUrl?: string;
  /** Optional injected fetch implementation for deterministic unit verification. */
  readonly fetchImpl?: typeof fetch;
  /** Optional environment map override (defaults to process.env). */
  readonly env?: DhanEnvSource;
}

export class DhanServerHttpsTransport implements DhanHttpTransport {
  public readonly tracksRequestStart = true;
  private readonly allowedBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly envOverride?: DhanEnvSource;
  private readonly lifecycle = new AbortController();

  constructor(options: DhanServerHttpsTransportOptions = {}) {
    this.allowedBaseUrl = (options.allowedBaseUrl ?? DHAN_DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
    if (options.env !== undefined) {
      this.envOverride = options.env;
    }
  }

  /** Cancels this transport's queued and in-flight requests, without affecting other instances. */
  public close(): void { this.lifecycle.abort(); }

  public async send(request: DhanHttpRequest): Promise<DhanHttpResponse> {
    const env: DhanEnvSource =
      this.envOverride ?? (typeof process !== 'undefined' && process.env ? process.env : {});

    if (isDhanProductionEnvironment(env)) {
      throw new DhanProductionNotAuthorizedError(
        'Production Dhan vendor egress is not authorized; Stage 1 is restricted to local non-production execution'
      );
    }

    if (env['NODE_TLS_REJECT_UNAUTHORIZED']?.trim() === '0') {
      throw new DhanTransportUnavailableError(
        'TLS certificate verification is disabled (NODE_TLS_REJECT_UNAUTHORIZED=0); refusing Dhan vendor egress'
      );
    }

    let allowedUrl: URL;
    let targetUrl: URL;
    try {
      allowedUrl = new URL(this.allowedBaseUrl);
      targetUrl = new URL(request.url);
    } catch {
      throw new DhanTransportUnavailableError('Dhan vendor egress URL is malformed');
    }

    if (allowedUrl.protocol !== 'https:' || targetUrl.protocol !== 'https:') {
      throw new DhanTransportUnavailableError('Dhan vendor egress requires HTTPS');
    }

    if (targetUrl.username || targetUrl.password || targetUrl.search) {
      throw new DhanTransportUnavailableError(
        'Dhan vendor egress URL must not carry embedded credentials or query strings'
      );
    }

    const allowedPathPrefix = allowedUrl.pathname.replace(/\/+$/, '');
    if (
      targetUrl.origin !== allowedUrl.origin ||
      (allowedPathPrefix !== '' &&
        targetUrl.pathname !== allowedPathPrefix &&
        !targetUrl.pathname.startsWith(`${allowedPathPrefix}/`))
    ) {
      throw new DhanTransportUnavailableError(
        'Dhan vendor egress URL is outside the permitted IPD provider origin boundary'
      );
    }

    try {
      const deadline = performance.now() + request.timeoutMs;
      const signal = AbortSignal.any([
        AbortSignal.timeout(request.timeoutMs), this.lifecycle.signal,
        ...(request.signal ? [request.signal] : []),
      ]);
      const start = () => {
        // If the event loop was suspended, the slot timer may run before an overdue
        // abort timer. Never dispatch an already-expired request in that race.
        if (signal.aborted || performance.now() >= deadline || request.mayStart?.() === false) throw new DhanTransportTimeoutError();
        request.onRequestStart?.();
        return this.fetchImpl(targetUrl.toString(), {
          method: request.method,
          headers: request.headers,
          ...(request.body !== undefined ? { body: request.body } : {}),
          redirect: 'error', signal,
        });
      };
      let decodedPath: string;
      try { decodedPath = decodeURIComponent(targetUrl.pathname); }
      catch { throw new DhanTransportUnavailableError('Dhan vendor egress URL has an invalid path'); }
      const isQuote = /\/marketfeed\/(?:ltp|ohlc|quote)\/?$/i.test(decodedPath);
      if (signal.aborted) throw new DhanTransportTimeoutError();
      const response = await (isQuote ? getProcessQuoteScheduler().run(signal, start) : start());
      const bodyText = await response.text();
      return { status: response.status, bodyText };
    } catch (err: unknown) {
      if (err instanceof DhanTransportTimeoutError || err instanceof DhanTransportUnavailableError) throw err;
      const name = (err as { name?: unknown } | null)?.name;
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new DhanTransportTimeoutError();
      }
      throw new DhanTransportUnavailableError('Dhan HTTPS vendor request failed closed');
    }
  }
}
