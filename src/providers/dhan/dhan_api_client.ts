import { isDhanCancelled } from './dhan_operation_cancellation.js';
/**
 * Institutional Investment Platform System (IIPS)
 * Dhan API Client Foundation (DHAN-D1)
 *
 * Governed under: AD-01..AD-18 / AD-CHARTER-2026-01 / AD-17 (Zero-Plaintext)
 * Gate: DHAN-D1 PRE-ACCESS PROVIDER FOUNDATION
 *
 * PRE-ACCESS NOTICE:
 *  This client is credential-READY but performs NO authentication and NO live
 *  Dhan call in this gate. Transport is injected; with the default pre-access
 *  credential resolver every request short-circuits to the deterministic
 *  CREDENTIALS_UNAVAILABLE failure before any transport invocation.
 *
 * SECURITY:
 *  - Credentials are never logged, never placed in error messages and never
 *    returned to callers. The client performs no console output at all.
 *
 * D-2 / W-05 READ POSTURE — deliberate deviation from strict per-request resolution.
 *  Earlier revisions of this client re-resolved credentials on every request. On Windows a
 *  DPAPI read costs a process spawn (~200–500 ms), which is unacceptable per quote, so D-2
 *  replaced per-request resolution with a bounded session. Credential material now lives in
 *  `DhanCredentialSessionHolder` (`dhan_credential_session.ts`), which is the only component
 *  that may call the resolver's `resolve()`.
 *
 *  The deviation is bounded by construction. Exactly four events may cause a vault read, and
 *  the session holder implements them: (a) daemon start, (b) crossing the token `expiresAt`
 *  boundary, (c) exactly ONE bounded re-read following an HTTP 401/403 on a request, and
 *  (d) explicit operator restart. Everything else reuses in-memory material, so repeated
 *  quotes pay no vault read and no process spawn.
 *
 *  On 401/403 the client spends the session's single re-read budget, retries ONCE with the
 *  replacement material, and — if that is rejected too — latches the failed-auth state and
 *  makes no further vendor calls or vault reads until an operator restarts the daemon after
 *  re-provisioning. `CREDENTIALS_EXPIRED` remains a purely local pre-flight verdict with no
 *  vendor call at all.
 */

import { randomUUID } from 'node:crypto';

import {
  DhanCredentialResolver,
  DhanProviderConfig,
  DhanVaultBackendReadinessSummary,
  PreAccessDhanCredentialResolver,
  isDhanProductionEnvironment,
} from './dhan_config.js';
import {
  DhanCredentialSessionHolder,
  DhanCredentialSessionDescriptor,
} from './dhan_credential_session.js';
import {
  DhanExchangeSegment,
  DhanMarketQuoteResponseDto,
  parseDhanMarketQuoteResponse,
} from './dhan_dto.js';
import {
  DHAN_HTTP_CAPTURE_SCHEMA_VERSION,
  DhanHttpCaptureDocument,
  captureDigest,
  captureIsSecretFree,
  redactCaptureHeaders,
  resolveHttpCapturePath,
  writeHttpCapture,
} from './dhan_http_capture.js';
import {
  DHAN_DEPTH_CAPTURE_LABEL_ENV,
  DepthCaptureAttemptDiagnostic,
  captureDhanQuoteDepth,
  claimDepthCaptureSlot,
  classifyDepthCaptureTargetIssue,
  disarmDepthCapture,
  isDepthCaptureArmed,
  isDepthCaptureDebugEnabled,
  isSelectedDepthCaptureRequest,
  publishDepthCaptureAttemptDiagnostic,
  readQuoteRequestInstruments,
  resolveDepthCapturePath,
  resolveDepthCaptureTarget,
  sanitizeDepthCaptureInstrumentToken,
  writeDepthCaptureDetailed,
} from './dhan_depth_capture.js';
import { DhanFailureCode, DhanResult, dhanFailure, dhanOk } from './dhan_failures.js';
import {
  DhanProviderObservedState,
  DhanProviderStateRecorder,
  ProviderVerificationResult,
} from './dhan_provider_state_recorder.js';
import { describeUtcTimestampRejection, parseStrictUtcTimestamp } from './dhan_utc_timestamp.js';

export interface DhanHttpRequest {
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
  /** Cancels queued or in-flight egress when the client deadline expires. */
  signal?: AbortSignal;
  /** Internal send-boundary observation; never includes request data. */
  onRequestStart?: () => void;
  /** Synchronous deadline check at the actual egress boundary. */
  mayStart?: () => boolean;
}

export interface DhanHttpResponse {
  status: number;
  /** Raw response body text; parsed by the client, never by the transport. */
  bodyText: string;
}

/**
 * Injected transport seam. Keeping transport abstract is what allows the entire
 * client to be exercised deterministically without network access or credentials.
 */
export interface DhanHttpTransport {
  readonly tracksRequestStart?: boolean;
  send(request: DhanHttpRequest): Promise<DhanHttpResponse>;
}

/** Transport error classes the client maps into deterministic failure codes. */
export class DhanTransportTimeoutError extends Error {
  constructor(message = 'Dhan transport timed out') {
    super(message);
    this.name = 'DhanTransportTimeoutError';
  }
}

export class DhanTransportUnavailableError extends Error {
  constructor(message = 'Dhan transport is unavailable') {
    super(message);
    this.name = 'DhanTransportUnavailableError';
  }
}

export class DhanProductionNotAuthorizedError extends Error {
  constructor(message = 'Production Dhan egress and credentials are not authorized') {
    super(message);
    this.name = 'DhanProductionNotAuthorizedError';
  }
}

/**
 * Default transport for the pre-access gate.
 * It never opens a socket: it fails closed with TRANSPORT_FAILURE semantics so
 * that no accidental live Dhan call can originate from this gate.
 */
export class PreAccessNoNetworkTransport implements DhanHttpTransport {
  public async send(): Promise<DhanHttpResponse> {
    throw new DhanTransportUnavailableError(
      'Live Dhan transport is disabled in the pre-access gate; inject a transport to execute requests.'
    );
  }
}

export interface DhanQuoteRequestInstrument {
  exchangeSegment: DhanExchangeSegment;
  dhanSecurityId: string;
}

export const DHAN_MARKET_QUOTE_PATH = '/marketfeed/quote';

export type DhanVendorEgressMode =
  | 'DISABLED_PRE_ACCESS'
  | 'IPD_SERVER_HTTPS'
  | 'SYNTHETIC_INJECTED';

export const CUSTOM_INJECTED_VAULT_BACKEND_ID = 'CUSTOM_INJECTED_RESOLVER';
export const UNKNOWN_VAULT_BACKEND_ID = 'UNKNOWN_VAULT_BACKEND';

const GOVERNED_VAULT_BACKEND_ID_PATTERN = /^[A-Z][A-Z0-9_]{1,63}$/;

/**
 * Enforces D-7 §4.1/§4.2 non-locating backend identifier format by construction.
 * Any string containing path separators, URI schemes, punctuation, whitespace,
 * or non-governed characters is coerced fail-closed to `UNKNOWN_VAULT_BACKEND`.
 */
export function sanitizeVaultBackendId(candidate: unknown): string {
  if (typeof candidate === 'string' && GOVERNED_VAULT_BACKEND_ID_PATTERN.test(candidate)) {
    return candidate;
  }
  return UNKNOWN_VAULT_BACKEND_ID;
}

export interface DhanApiClientOptions {
  config: DhanProviderConfig;
  transport?: DhanHttpTransport;
  credentialResolver?: DhanCredentialResolver;
  /** Injected clock for deterministic latency measurement in tests. */
  now?: () => number;
  /** Optional shared W-08 in-process observed state recorder. */
  stateRecorder?: DhanProviderStateRecorder;
  /**
   * Optional pre-constructed D-2 session holder (W-05).
   *
   * Supplied only when several components must share one credential session — or by a test that
   * needs to observe the budget. When omitted the client owns a private holder built over
   * `credentialResolver`, which is the production composition.
   */
  credentialSession?: DhanCredentialSessionHolder;
  /**
   * Optional environment source for D-18 depth-capture evaluation. When omitted (production
   * default), `process.env` is read directly per request.
   */
  depthCaptureEnv?: Record<string, string | undefined>;
  /**
   * Optional environment source for raw HTTP exchange capture. Defaults to `process.env`,
   * so the capability is inert unless `IIPS_DHAN_HTTP_CAPTURE_PATH` is set.
   */
  httpCaptureEnv?: Record<string, string | undefined>;
}

export interface DhanExecuteOptions {
  readonly signal?: AbortSignal;
  /**
   * Internal composition hook allowing higher-level adapters (quote / historical)
   * to complete vendor payload validation before recording a successful interaction.
   */
  readonly deferSuccessRecording?: boolean;
  /**
   * Correlation identifier for raw exchange capture.
   *
   * When the caller already owns a W-24 `actionId`, passing it here is what makes the
   * raw exchange and the normalized observation correlatable across the daemon
   * boundary — the same value travels back on the observation. When absent, the
   * client generates its own id, and correlation is still exact but local to the call.
   */
  readonly correlationId?: string;
}

export interface DhanProbeOnceOptions {
  readonly localOnly?: boolean;
  readonly checkedAt?: string;
  readonly acquireProbePermit?: () => boolean;
}

export interface DhanApiCallMetrics {
  latencyMs: number;
  httpStatus?: number;
}

export interface DhanQuoteCallOutcome {
  dto: DhanMarketQuoteResponseDto;
  metrics: DhanApiCallMetrics;
}

/**
 * Deterministic, credential-ready Dhan HTTP client.
 */
// ---------------------------------------------------------------------------
// Raw HTTP capture helpers (module scope: they must not depend on client state)
// ---------------------------------------------------------------------------

/** Reads an HTTP header value case-insensitively, for redaction defence in depth. */
function credentialValue(headers: Record<string, string>, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value;
  }
  return undefined;
}

/**
 * A short opaque id for a captured exchange when the caller supplied no correlation id.
 *
 * Deliberately NOT derived from the request body or from any credential: §4.6 rule 1
 * forbids deriving identifiers from payload or secret material.
 */
function cryptoRandomId(): string {
  return randomUUID();
}

/** True when the text parses as JSON. A non-JSON body is evidence, not an error. */
function isParseableJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Error class name only.
 *
 * Messages can carry a URL, a carrier path or child-process output, so the class name
 * is the only structurally safe identifier for a transport failure.
 */
function errorClassName(err: unknown): string {
  if (err === null || err === undefined) return 'UNKNOWN';
  const name = (err as { name?: unknown }).name;
  if (typeof name === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(name)) return name;
  return 'UNKNOWN';
}

/**
 * Reduces a transport error to a bounded, non-identifying summary.
 *
 * Node's `fetch`/`http` errors embed hostnames and sometimes paths in `message`, so the
 * capture records the errno code where one exists and otherwise only the class name.
 */
function sanitizeCaptureErrorMessage(err: unknown): string {
  if (err === null || err === undefined) return '';
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string' && /^[A-Z0-9_]{1,32}$/.test(code)) return code;
  return errorClassName(err);
}

export class DhanApiClient {
  private readonly config: DhanProviderConfig;
  private readonly transport: DhanHttpTransport;
  private readonly credentialResolver: DhanCredentialResolver;
  private readonly credentialSession: DhanCredentialSessionHolder;
  private readonly now: () => number;
  private readonly stateRecorder: DhanProviderStateRecorder;
  private readonly depthCaptureEnv?: Record<string, string | undefined>;
  private readonly httpCaptureEnv?: Record<string, string | undefined>;
  private vendorRequestsTotal = 0;
  /** Count of raw exchanges captured this process; observation-only. */
  private httpCapturesWritten = 0;
  /** Errors swallowed by the capture path; observation-only, never surfaced as failures. */
  private httpCaptureErrors = 0;
  /** Monotonic exchange counter; makes capture file names unique per attempt. */
  private httpExchangeSequence = 0;

  constructor(options: DhanApiClientOptions) {
    this.config = options.config;
    this.transport = options.transport ?? new PreAccessNoNetworkTransport();
    this.credentialResolver = options.credentialResolver ?? new PreAccessDhanCredentialResolver();
    this.now = options.now ?? (() => Date.now());
    this.stateRecorder =
      options.stateRecorder ?? new DhanProviderStateRecorder({ now: this.now });
    this.depthCaptureEnv = options.depthCaptureEnv;
    this.httpCaptureEnv = options.httpCaptureEnv;
    // D-2 / W-05: the session is the only caller of `credentialResolver.resolve()`. Nothing is
    // read at construction, so trigger (a) costs a vault read only when the first credentialed
    // request actually arrives.
    this.credentialSession =
      options.credentialSession ??
      new DhanCredentialSessionHolder({
        resolver: this.credentialResolver,
        now: this.now,
      });
  }

  /**
   * Disclosure-safe D-2 session counters (W-05 / D-7 §4.1).
   *
   * Counters, booleans and enumerated codes only — never material, a path or a `vault://`
   * reference. Observation-only: reading this never triggers a vault read or a vendor call.
   */
  public getCredentialSessionDescriptor(): DhanCredentialSessionDescriptor {
    return this.credentialSession.describe();
  }

  public getConfig(): DhanProviderConfig {
    return this.config;
  }

  /** Shared W-08 in-process observed state recorder. */
  public getStateRecorder(): DhanProviderStateRecorder {
    return this.stateRecorder;
  }

  /** Observation-only snapshot of recorded provider state; never triggers I/O or mutates state. */
  public getObservedState(): DhanProviderObservedState {
    return this.stateRecorder.snapshot();
  }

  /**
   * Pure observation-only read of the vault backend identifier and readiness (W-09 / D-7 §4.1).
   * Never resolves secrets, touches carriers, or spawns child processes.
   */
  public describeVaultBackendReadiness(): DhanVaultBackendReadinessSummary {
    if (typeof this.credentialResolver.describeBackendReadiness === 'function') {
      try {
        const described = this.credentialResolver.describeBackendReadiness();
        return Object.freeze({
          backendId: sanitizeVaultBackendId(described?.backendId),
          liveResolutionSupported: described?.liveResolutionSupported === true,
        });
      } catch {
        return Object.freeze({
          backendId: UNKNOWN_VAULT_BACKEND_ID,
          liveResolutionSupported: false,
        });
      }
    }
    return Object.freeze({
      backendId: CUSTOM_INJECTED_VAULT_BACKEND_ID,
      liveResolutionSupported: this.config.readiness === 'CREDENTIAL_REFERENCES_CONFIGURED',
    });
  }

  /** Pure observation-only classification of configured outbound vendor transport mode (D-7 §4.1). */
  public getVendorEgressMode(): DhanVendorEgressMode {
    if (this.transport instanceof PreAccessNoNetworkTransport) {
      return 'DISABLED_PRE_ACCESS';
    }
    if (this.transport.constructor?.name === 'DhanServerHttpsTransport') {
      return 'IPD_SERVER_HTTPS';
    }
    return 'SYNTHETIC_INJECTED';
  }

  /** Total outbound vendor transport invocations attempted in this process lifetime. */
  public getVendorRequestsTotal(): number {
    return this.vendorRequestsTotal;
  }

  public nowIso(): string {
    return new Date(this.now()).toISOString();
  }

  /**
   * Keep registry identifiers as strings; serialize cash-equity IDs as JSON integers at the
   * vendor boundary. Reject non-canonical or unsafe values instead of rounding or guessing.
   */
  public static buildQuoteRequestBody(instruments: readonly DhanQuoteRequestInstrument[]): string {
    const grouped: Partial<Record<DhanExchangeSegment, number[]>> = {};
    for (const instrument of instruments) {
      const id = instrument.dhanSecurityId;
      if (typeof id !== 'string' || !/^[1-9][0-9]*$/.test(id)) {
        throw new TypeError('Dhan quote security ID must be a positive decimal integer');
      }
      const numericId = Number(id);
      if (!Number.isSafeInteger(numericId)) {
        throw new TypeError('Dhan quote security ID exceeds the safe integer range');
      }
      const bucket = grouped[instrument.exchangeSegment] ?? (grouped[instrument.exchangeSegment] = []);
      if (!bucket.includes(numericId)) bucket.push(numericId);
    }
    return JSON.stringify(grouped);
  }

  /**
   * Fetches market quotes for the supplied instruments.
   * Returns a deterministic result; never throws for expected failure modes.
   */
  public async fetchMarketQuotes(
    instruments: readonly DhanQuoteRequestInstrument[],
    options?: DhanExecuteOptions
  ): Promise<DhanResult<DhanQuoteCallOutcome>> {
    if (instruments.length === 0) {
      return dhanFailure('MISSING_REQUIRED_FIELD', 'At least one instrument is required for a Dhan quote request', {
        field: 'instruments',
      });
    }

    let body: string;
    try {
      body = DhanApiClient.buildQuoteRequestBody(instruments);
    } catch {
      return dhanFailure('MALFORMED_INSTRUMENT_MAPPING', 'Dhan quote security ID is not a valid safe positive integer');
    }
    const call = await this.executeJsonPost(DHAN_MARKET_QUOTE_PATH, body, { deferSuccessRecording: true, signal: options?.signal });
    if (!call.ok) return call;

    const parsed = parseDhanMarketQuoteResponse(call.value.json);
    if (!parsed.ok) {
      this.stateRecorder.recordFailure({
        category: parsed.failure.code,
        at: this.nowIso(),
        latencyMs: call.value.metrics.latencyMs,
      });
      return {
        ok: false,
        failure: { ...parsed.failure, httpStatus: call.value.metrics.httpStatus },
      };
    }

    if (!options?.deferSuccessRecording) {
      this.stateRecorder.recordSuccess({
        at: this.nowIso(),
        latencyMs: call.value.metrics.latencyMs,
      });
    }

    return dhanOk({ dto: parsed.value, metrics: call.value.metrics });
  }

  /**
   * Supplies credentials for ONE request attempt (D-2 / W-05 / D-7 V1).
   *
   * Local pre-flight runs first and costs nothing: production refusal, then SecretRef status and
   * `expiresAt` validation, then the resolved token's own deadline. All of those are LOCAL
   * verdicts and produce no vendor call.
   *
   * The vault is consulted only when the D-2 session holder says a permitted trigger applies —
   * `forceReread` (the single bounded 401/403 retry) or the trigger the holder derives itself
   * (start, or the `expiresAt` boundary). Otherwise the material already in memory is returned,
   * so a repeated quote pays no vault read and, on Windows, no DPAPI process spawn.
   *
   * Zero network calls; never logs, echoes or retains credential material.
   */
  private async resolveReadyCredentials(
    nowMs: number,
    forceReread: boolean
  ): Promise<DhanResult<{ accessToken: string; clientId: string; expiresAt?: string }>> {
    const runtimeEnv = typeof process !== 'undefined' && process.env ? process.env : {};
    if (isDhanProductionEnvironment(runtimeEnv)) {
      return dhanFailure(
        'PRODUCTION_NOT_AUTHORIZED',
        'Production Dhan credentials and vendor egress are not authorized'
      );
    }

    for (const ref of [this.config.accessTokenRef, this.config.clientIdRef]) {
      if (!ref) continue;
      if (ref.status === 'EXPIRED' || ref.status === 'REVOKED') {
        return dhanFailure('CREDENTIALS_EXPIRED', 'Dhan credential reference is expired or revoked');
      }
      if (ref.expiresAt !== undefined) {
        // Strict UTC: a zone-less value is refused rather than read as host-local time (W-06).
        const expiry = parseStrictUtcTimestamp(ref.expiresAt);
        if (!expiry.ok) {
          return dhanFailure(
            'CONFIGURATION_INCOMPLETE',
            `Dhan SecretRef expiresAt ${describeUtcTimestampRejection(expiry.reason)}`
          );
        }
        if (expiry.epochMs <= nowMs) {
          // D-2: known expiry is a local pre-flight verdict. The session is left untouched and
          // no vendor call follows.
          return dhanFailure('CREDENTIALS_EXPIRED', 'Dhan credential reference has expired');
        }
      }
    }

    // Decide whether this attempt may use memory. `forceReread` is the bounded 401/403 retry;
    // every other read reason comes from the holder's own view of the D-2 triggers.
    const decision = this.credentialSession.decideForRequest();
    if (decision.failClosed) {
      return dhanFailure(
        'AUTHENTICATION_FAILURE',
        'Dhan authentication is latched after repeated rejections; operator intervention and restart required'
      );
    }

    const readReason =
      forceReread === true ? ('AUTH_REJECTION_REREAD' as const) : decision.readReason;

    if (readReason !== null) {
      let readOk: boolean;
      try {
        readOk = await this.credentialSession.readForTrigger(readReason, this.config);
      } catch (err: unknown) {
        return this.mapCredentialResolutionError(err);
      }
      if (!readOk) {
        return dhanFailure(
          'CREDENTIALS_UNAVAILABLE',
          'Dhan credentials are not available; provider is operating in pre-access mode'
        );
      }
    }

    const credentials = this.credentialSession.currentMaterial();
    if (!credentials || !credentials.accessToken || !credentials.clientId) {
      return dhanFailure(
        'CREDENTIALS_UNAVAILABLE',
        'Dhan credentials are not available; provider is operating in pre-access mode'
      );
    }

    if (credentials.expiresAt !== undefined) {
      // A malformed expiry stays CREDENTIALS_EXPIRED here (pre-existing behaviour): the resolver has
      // already rejected unusable metadata above, so this guard enforces the token's own deadline.
      const expiry = parseStrictUtcTimestamp(credentials.expiresAt);
      if (!expiry.ok || expiry.epochMs <= nowMs) {
        return dhanFailure('CREDENTIALS_EXPIRED', 'Resolved Dhan access token has expired');
      }
    }

    return dhanOk(credentials);
  }

  /**
   * Maps a credential-resolution throw to a governed failure code (D-2 / D-7 §4.2).
   *
   * The vault's own messages are deliberately discarded: a `DhanVaultResolutionError` carries a
   * scrubbed `reason`/`code`, and anything else — a carrier path, child-process output, a stack
   * trace — is reduced to `CREDENTIALS_UNAVAILABLE` rather than echoed.
   */
  private mapCredentialResolutionError(
    err: unknown
  ): DhanResult<{ accessToken: string; clientId: string; expiresAt?: string }> {
    if (err instanceof DhanProductionNotAuthorizedError) {
      return dhanFailure('PRODUCTION_NOT_AUTHORIZED', 'Production Dhan credentials are not authorized');
    }
    const candidate = err as { reason?: unknown; code?: unknown } | null;
    if (
      candidate?.reason === 'EXPIRED' ||
      candidate?.reason === 'REVOKED' ||
      candidate?.code === 'CREDENTIALS_EXPIRED'
    ) {
      return dhanFailure('CREDENTIALS_EXPIRED', 'Dhan credentials are expired or revoked');
    }
    if (candidate?.code === 'PRODUCTION_NOT_AUTHORIZED') {
      return dhanFailure('PRODUCTION_NOT_AUTHORIZED', 'Production Dhan credentials are not authorized');
    }
    if (candidate?.code === 'CONFIGURATION_INCOMPLETE') {
      return dhanFailure('CONFIGURATION_INCOMPLETE', 'Dhan credential configuration is invalid or incomplete');
    }
    // Credential resolution internals are deliberately not echoed.
    return dhanFailure('CREDENTIALS_UNAVAILABLE', 'Dhan credential resolution failed closed');
  }

  /**
   * DHAN-D2 / W-08: shared credential-ready POST execution used by every Dhan endpoint.
   * Performs auth-latch enforcement, credential resolution, header injection, timeout,
   * HTTP status mapping, JSON decoding, and W-08 state recording.
   */
  public async executeJsonPost(
    pathSuffix: string,
    body: string,
    options?: DhanExecuteOptions
  ): Promise<DhanResult<{ json: unknown; metrics: DhanApiCallMetrics }>> {
    // D-2 / D-7 §2.2–§2.3: a latched auth failure blocks further credential reads and vendor
    // calls until operator intervention and restart. Checked before anything else so a latched
    // daemon costs neither a vault read nor a vendor call.
    if (this.stateRecorder.isAuthLatched() || this.credentialSession.isAuthLatched()) {
      return dhanFailure(
        'AUTHENTICATION_FAILURE',
        'Dhan authentication is latched after repeated rejections; operator intervention and restart required'
      );
    }

    // D-2 bounds the whole call to TWO vendor attempts: the original and, at most, the single
    // bounded retry that follows an HTTP 401/403. The loop is written so that bound is a
    // structural property rather than a convention — `attempt` starts at 0, increments exactly
    // once, and `attempt > 0` can never ask for another re-read because the session budget was
    // already spent. There is no `while (true)` and no path that resets `attempt`.
    let attempt = 0;
    let rereadAttempted = false;

    for (;;) {
      if (isDhanCancelled(options?.signal)) return dhanFailure('TIMEOUT', 'Quote operation cancelled');
      const nowMs = this.now();
      const resolved = await this.resolveReadyCredentials(nowMs, rereadAttempted);
      if (!resolved.ok) {
        this.stateRecorder.recordFailure({
          category: resolved.failure.code,
          at: new Date(nowMs).toISOString(),
        });
        // CREDENTIALS_EXPIRED / CREDENTIALS_UNAVAILABLE are LOCAL verdicts: no vendor call was
        // made and none will be (D-2 expired-vs-invalid, W-05 expired pre-flight).
        return resolved;
      }

      if (isDhanCancelled(options?.signal)) return dhanFailure('TIMEOUT', 'Quote operation cancelled');
      const credentials = resolved.value;
      const request: DhanHttpRequest = {
        method: 'POST',
        url: `${this.config.baseUrl}${pathSuffix}`,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          // Credential headers are constructed per attempt and discarded with it.
          'access-token': credentials.accessToken,
          'client-id': credentials.clientId,
        },
        body,
        timeoutMs: this.config.timeoutMs,
      };

      const startedAt = this.now();
      let sendStartedAt = startedAt;
      let dispatched = !this.transport.tracksRequestStart;
      request.onRequestStart = () => {
        dispatched = true;
        sendStartedAt = this.now();
        this.vendorRequestsTotal += 1;
      };
      let response: DhanHttpResponse;
      try {
        if (dispatched && !(this.transport instanceof PreAccessNoNetworkTransport)) this.vendorRequestsTotal += 1;
        response = await this.sendWithTimeout(request, options?.signal);
      } catch (err: unknown) {
        const finishedAt = this.now();
        const latencyMs = Math.max(0, finishedAt - startedAt);
        const at = new Date(finishedAt).toISOString();
        // The real transport reports its actual send boundary. Do not create exchange
        // evidence for a request rejected or cancelled while still in the queue.
        if (dispatched) this.captureHttpExchange(pathSuffix, request, options, {
          startedAt: sendStartedAt,
          finishedAt,
          response: null,
          error: err,
        });
        if (err instanceof DhanProductionNotAuthorizedError) {
          this.stateRecorder.recordFailure({ category: 'PRODUCTION_NOT_AUTHORIZED', at });
          return dhanFailure('PRODUCTION_NOT_AUTHORIZED', 'Production Dhan vendor egress is not authorized');
        }
        if (err instanceof DhanTransportTimeoutError) {
          this.stateRecorder.recordFailure({ category: 'TIMEOUT', at, latencyMs });
          return dhanFailure('TIMEOUT', `Dhan request exceeded the configured timeout of ${this.config.timeoutMs}ms`);
        }
        if (err instanceof DhanTransportUnavailableError) {
          const recordLatency = this.transport instanceof PreAccessNoNetworkTransport ? undefined : latencyMs;
          this.stateRecorder.recordFailure({
            category: 'TRANSPORT_FAILURE',
            at,
            ...(recordLatency !== undefined ? { latencyMs: recordLatency } : {}),
          });
          return dhanFailure('TRANSPORT_FAILURE', 'Dhan transport is unavailable');
        }
        // D-2: a transient failure is NOT a re-read trigger. A re-read keyed on a transient
        // failure code is explicitly prohibited, so this returns without touching the vault.
        this.stateRecorder.recordFailure({ category: 'TRANSPORT_FAILURE', at, latencyMs });
        return dhanFailure('TRANSPORT_FAILURE', 'Dhan transport failed before a response was received');
      }

      const finishedAt = this.now();
      const latencyMs = Math.max(0, finishedAt - startedAt);
      const at = new Date(finishedAt).toISOString();

      // Raw exchange capture happens HERE — before status mapping, before timeout
      // classification and before JSON parsing. Capturing later would mean recording
      // IPD's interpretation of the response rather than the response itself, and a
      // non-JSON body (which parsing destroys) is often the most valuable evidence.
      this.captureHttpExchange(pathSuffix, request, options, {
        startedAt: sendStartedAt,
        finishedAt,
        response,
        error: null,
      });

      const statusFailure = DhanApiClient.mapHttpStatus(response.status);

      if (statusFailure && statusFailure.failure.code === 'AUTHENTICATION_FAILURE') {
        // D-2 trigger (c): exactly one bounded re-read following an HTTP 401/403.
        const mayReread = !rereadAttempted && this.credentialSession.consumeAuthRejectionBudget();
        if (mayReread) {
          // Record the rejection — this is what advances W-08's `consecutiveAuthFailures` — and
          // retry once with replacement material.
          this.stateRecorder.recordFailure({
            category: 'AUTHENTICATION_FAILURE',
            at,
            latencyMs,
          });
          rereadAttempted = true;
          attempt += 1;
          continue;
        }
        // Either this call already retried, or the session's single budget was spent by an
        // earlier request. The material we now hold has been rejected: latch and stop. No
        // further re-read, no further vendor call, no automatic recovery (D-2 / D-7 §2.2–§2.3).
        this.stateRecorder.recordFailure({
          category: 'AUTHENTICATION_FAILURE',
          at,
          latencyMs,
        });
        this.credentialSession.latchAuthFailure();
        return statusFailure;
      }

      if (statusFailure) {
        this.stateRecorder.recordFailure({
          category: statusFailure.failure.code,
          at,
          latencyMs,
        });
        return statusFailure;
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(response.bodyText);
      } catch {
        this.stateRecorder.recordFailure({
          category: 'MALFORMED_RESPONSE',
          at,
          latencyMs,
        });
        return dhanFailure('MALFORMED_RESPONSE', 'Dhan response body is not valid JSON', {
          httpStatus: response.status,
        });
      }

      // TEMPORARY DIAGNOSTIC (D-18 evidence capture). Off unless explicitly
      // configured with a capture path and an explicit instrument target. Purely
      // observational: the parsed body is passed by reference and never mutated,
      // the return value is discarded, and every failure inside the capture is
      // swallowed so it cannot change this call's outcome. Normalisation and D-5
      // validation are untouched.
      this.captureRawDepthIfEnabled(pathSuffix, body, parsedJson, response.status);

      if (!options?.deferSuccessRecording) {
        this.stateRecorder.recordSuccess({ at, latencyMs });
      }

      return dhanOk({ json: parsedJson, metrics: { latencyMs, httpStatus: response.status } });
    }
  }

  /**
   * Raw HTTP exchange capture (transport-layer evidence).
   *
   * Records the outbound request body, the ORIGINAL vendor status, the ORIGINAL vendor
   * body, both timestamps and a correlation id linking this exchange to the normalized
   * observation that follows. Writes one document per exchange under
   * `IIPS_DHAN_HTTP_CAPTURE_PATH`.
   *
   * Placement is deliberate: this runs at the transport seam, so what is recorded is
   * what Dhan actually returned, not what the adapter made of it.
   *
   * Never throws. A capture failure is counted and dropped — evidence collection must
   * not be able to change a call's classification or turn a success into a failure.
   */
  private captureHttpExchange(
    pathSuffix: string,
    request: DhanHttpRequest,
    options: DhanExecuteOptions | undefined,
    observed: {
      startedAt: number;
      finishedAt: number;
      response: DhanHttpResponse | null;
      error: unknown;
    }
  ): void {
    try {
      const runtimeEnv =
        this.httpCaptureEnv ?? (typeof process !== 'undefined' && process.env ? process.env : {});
      const rootDir = resolveHttpCapturePath(runtimeEnv);
      // Undefined path = capture is off. This is the production default.
      if (!rootDir) return;

      // Correlation id: the caller's W-24 actionId when supplied, so the raw exchange
      // and the normalized observation share one identifier end to end.
      const correlationId = options?.correlationId ?? `local-${cryptoRandomId()}`;
      const redacted = redactCaptureHeaders(request.headers);
      const body = request.body ?? '';
      const response = observed.response;

      // Assigned before the write so the ordering reflects attempt order even if a later
      // write fails.
      const exchangeSequence = ++this.httpExchangeSequence;

      const document: DhanHttpCaptureDocument = {
        schemaVersion: DHAN_HTTP_CAPTURE_SCHEMA_VERSION,
        recordId: 'DHAN-HTTP-RAW-EXCHANGE',
        correlationId,
        exchangeSequence,
        capturedAtUtc: new Date(observed.finishedAt).toISOString(),
        outcome: response ? 'RESPONSE_RECEIVED' : 'TRANSPORT_FAILURE',
        vendorStatus: 'NOT_VENDOR_QUALIFIED',
        request: {
          method: 'POST',
          pathSuffix,
          url: request.url,
          headers: redacted.headers,
          redactedHeaderNames: redacted.redactedHeaderNames,
          body,
          bodyBytes: Buffer.byteLength(body, 'utf8'),
          bodySha256: captureDigest(body),
          sentAtUtc: new Date(observed.startedAt).toISOString(),
          sentAtEpochMs: observed.startedAt,
        },
        response: response
          ? {
              receivedAtUtc: new Date(observed.finishedAt).toISOString(),
              receivedAtEpochMs: observed.finishedAt,
              latencyMs: Math.max(0, observed.finishedAt - observed.startedAt),
              httpStatus: response.status,
              bodyText: response.bodyText,
              bodyBytes: Buffer.byteLength(response.bodyText, 'utf8'),
              bodySha256: captureDigest(response.bodyText),
              parseableJson: isParseableJson(response.bodyText),
            }
          : null,
        transportFailure: response
          ? null
          : {
              errorClass: errorClassName(observed.error),
              message: sanitizeCaptureErrorMessage(observed.error),
            },
      };

      // Defence in depth: the redaction above should make this unreachable, but a
      // header added without being listed must not be able to leak a token to disk.
      const serialized = JSON.stringify(document);
      if (!captureIsSecretFree(serialized, [credentialValue(request.headers, 'access-token'), credentialValue(request.headers, 'client-id')])) {
        this.httpCaptureErrors += 1;
        return;
      }

      const written = writeHttpCapture(rootDir, document);
      if (written.ok) {
        this.httpCapturesWritten += 1;
      } else {
        this.httpCaptureErrors += 1;
      }
    } catch {
      // Evidence collection is never allowed to affect the observed call.
      this.httpCaptureErrors += 1;
    }
  }

  /**
   * Observation-only counters for the raw capture path (W-09 MAY-list style).
   *
   * Counters and booleans only: no path, no correlation id, no body. Reading this
   * never touches the filesystem and never triggers a vendor call.
   */
  public getHttpCaptureSummary(): {
    readonly enabled: boolean;
    readonly capturesWritten: number;
    readonly captureErrors: number;
  } {
    const runtimeEnv =
      this.httpCaptureEnv ?? (typeof process !== 'undefined' && process.env ? process.env : {});
    return {
      enabled: resolveHttpCapturePath(runtimeEnv) !== undefined,
      capturesWritten: this.httpCapturesWritten,
      captureErrors: this.httpCaptureErrors,
    };
  }

  /**
   * TEMPORARY DIAGNOSTIC — writes the original `depth` block of one quote
   * response when `IIPS_DHAN_DEPTH_CAPTURE_PATH` is set and an explicit capture
   * target (segment + security ID) is configured. Never throws and never affects
   * the caller.
   *
   * When `IIPS_DHAN_DEPTH_CAPTURE_PATH` is set or `IIPS_DHAN_DEPTH_CAPTURE_DEBUG=1`
   * is enabled, records a strictly sanitized, non-secret gate diagnostic in memory
   * and writes one single-line summary to stderr so silent gate skips/write failures
   * are observable without exposing paths, labels, or credentials.
   */
  private captureRawDepthIfEnabled(
    pathSuffix: string,
    requestBody: string,
    parsedJson: unknown,
    httpStatus: number
  ): void {
    if (pathSuffix !== DHAN_MARKET_QUOTE_PATH) return;
    const runtimeEnv =
      this.depthCaptureEnv ?? (typeof process !== 'undefined' && process.env ? process.env : {});
    const debugEnabled = isDepthCaptureDebugEnabled(runtimeEnv);
    const emitDiagnostic = (record: DepthCaptureAttemptDiagnostic): void => {
      publishDepthCaptureAttemptDiagnostic(record);
    };
    const nowIso = (): string => {
      try {
        return new Date(this.now()).toISOString();
      } catch {
        return '1970-01-01T00:00:00.000Z';
      }
    };

    let targetPath: string | undefined;
    let targetState: 'valid' | 'invalid' = 'invalid';
    let targetSegment: DepthCaptureAttemptDiagnostic['targetSegment'] = null;
    let targetSecurityId: string | null = null;
    let targetIssueCode = classifyDepthCaptureTargetIssue(runtimeEnv);
    let armedAtCheck: boolean | null = null;
    let requestedInstruments: string[] = [];
    let requestInstrumentCount = 0;

    try {
      targetPath = resolveDepthCapturePath(runtimeEnv);
      if (!targetPath) {
        if (debugEnabled) {
          const parsedReq = readQuoteRequestInstruments(DhanApiClient.parseQuoteRequestBodyForCapture(requestBody));
          const targetRes = resolveDepthCaptureTarget(runtimeEnv);
          emitDiagnostic({
            timestampUtc: nowIso(),
            outcome: 'DISABLED_PATH_UNSET',
            targetState: targetRes.state === 'valid' ? 'valid' : 'invalid',
            targetSegment: targetRes.state === 'valid' ? targetRes.target.segment : null,
            targetSecurityId: targetRes.state === 'valid' ? targetRes.target.securityId : null,
            targetIssueCode,
            armedAtCheck: null,
            requestInstrumentCount: parsedReq.length,
            requestedInstruments: parsedReq.map(sanitizeDepthCaptureInstrumentToken),
            httpStatus,
            instrumentsInResponse: null,
            writeErrorCode: null,
            disarmed: false,
          });
        }
        return;
      }

      const instruments = readQuoteRequestInstruments(DhanApiClient.parseQuoteRequestBodyForCapture(requestBody));
      requestInstrumentCount = instruments.length;
      requestedInstruments = instruments.map(sanitizeDepthCaptureInstrumentToken);

      const targetResolution = resolveDepthCaptureTarget(runtimeEnv);
      if (targetResolution.state === 'valid') {
        targetState = 'valid';
        targetSegment = targetResolution.target.segment;
        targetSecurityId = targetResolution.target.securityId;
      }

      // Arming gate: capture only when the sibling `.arm` marker exists. The
      // marker is how one-shot is armed/re-armed without an env change (which a
      // running daemon cannot observe) and without a restart.
      armedAtCheck = isDepthCaptureArmed(targetPath);
      if (!armedAtCheck) {
        emitDiagnostic({
          timestampUtc: nowIso(),
          outcome: 'UNARMED_MARKER_ABSENT',
          targetState,
          targetSegment,
          targetSecurityId,
          targetIssueCode,
          armedAtCheck,
          requestInstrumentCount,
          requestedInstruments,
          httpStatus,
          instrumentsInResponse: null,
          writeErrorCode: null,
          disarmed: false,
        });
        return;
      }

      // TARGET gate: capture target must be explicitly configured. When capture
      // is enabled but target configuration is missing or invalid, fail safe:
      // do not capture, do not claim the slot, and do not select an instrument.
      if (targetResolution.state !== 'valid') {
        emitDiagnostic({
          timestampUtc: nowIso(),
          outcome: 'TARGET_CONFIG_INVALID',
          targetState,
          targetSegment,
          targetSecurityId,
          targetIssueCode,
          armedAtCheck,
          requestInstrumentCount,
          requestedInstruments,
          httpStatus,
          instrumentsInResponse: null,
          writeErrorCode: null,
          disarmed: false,
        });
        return;
      }

      // INSTRUMENT gate: this capture belongs to one selected request — exactly one
      // instrument matching the explicitly configured exchange segment and Dhan
      // security ID. Any other quote (wrong instrument, wrong segment, or a
      // multi-instrument batch) returns here without consuming the slot or touching
      // the arm marker, so it cannot spend the one-shot or leave an empty document
      // behind. A body that cannot be read is also a non-match: the slot survives for
      // the request the operator intended.
      if (!isSelectedDepthCaptureRequest(instruments, targetResolution.target)) {
        emitDiagnostic({
          timestampUtc: nowIso(),
          outcome: 'REQUEST_NOT_SELECTED',
          targetState,
          targetSegment,
          targetSecurityId,
          targetIssueCode,
          armedAtCheck,
          requestInstrumentCount,
          requestedInstruments,
          httpStatus,
          instrumentsInResponse: null,
          writeErrorCode: null,
          disarmed: false,
        });
        return;
      }

      // One-shot: claim the single slot before writing. A second matching quote
      // in the same process can never overwrite the captured evidence.
      if (!claimDepthCaptureSlot(targetPath)) {
        emitDiagnostic({
          timestampUtc: nowIso(),
          outcome: 'SLOT_ALREADY_CLAIMED',
          targetState,
          targetSegment,
          targetSecurityId,
          targetIssueCode,
          armedAtCheck,
          requestInstrumentCount,
          requestedInstruments,
          httpStatus,
          instrumentsInResponse: null,
          writeErrorCode: null,
          disarmed: false,
        });
        return;
      }

      const document = captureDhanQuoteDepth(parsedJson, {
        httpStatus,
        label: runtimeEnv[DHAN_DEPTH_CAPTURE_LABEL_ENV] ?? null,
        capturedAtUtc: nowIso(),
        requestedSecurityIds: instruments.map((instrument) => instrument.securityId),
      });

      const writeOutcome = writeDepthCaptureDetailed(targetPath, document);
      if (!writeOutcome.ok) {
        emitDiagnostic({
          timestampUtc: nowIso(),
          outcome: 'WRITE_FAILED',
          targetState,
          targetSegment,
          targetSecurityId,
          targetIssueCode,
          armedAtCheck,
          requestInstrumentCount,
          requestedInstruments,
          httpStatus,
          instrumentsInResponse: document.instrumentsInResponse,
          writeErrorCode: writeOutcome.errorCode,
          disarmed: false,
        });
        return;
      }

      // Captured: disarm so the next quote needs an explicit re-arm.
      disarmDepthCapture(targetPath);
      emitDiagnostic({
        timestampUtc: nowIso(),
        outcome: 'CAPTURED',
        targetState,
        targetSegment,
        targetSecurityId,
        targetIssueCode,
        armedAtCheck,
        requestInstrumentCount,
        requestedInstruments,
        httpStatus,
        instrumentsInResponse: document.instrumentsInResponse,
        writeErrorCode: null,
        disarmed: true,
      });
    } catch {
      // Diagnostics must never affect quote processing.
      if (targetPath !== undefined || debugEnabled) {
        emitDiagnostic({
          timestampUtc: nowIso(),
          outcome: 'UNEXPECTED_ERROR',
          targetState,
          targetSegment,
          targetSecurityId,
          targetIssueCode,
          armedAtCheck,
          requestInstrumentCount,
          requestedInstruments,
          httpStatus,
          instrumentsInResponse: null,
          writeErrorCode: null,
          disarmed: false,
        });
      }
    }
  }

  /** Parses the outbound request body for the capture gate. Returns `undefined` on any anomaly. */
  private static parseQuoteRequestBodyForCapture(requestBody: string): unknown {
    try {
      return JSON.parse(requestBody);
    } catch {
      return undefined;
    }
  }

  /**
   * D-7 §3 / W-08 single-shot operator verification probe (V1 local check + at most one V2 probe).
   * - Never retries, never loops, never polls, and resolves credentials at most once.
   * - Records V1 expiry and all V2 outcomes in the shared `DhanProviderStateRecorder`.
   */
  public async probeOnce(
    probeInstrument: DhanQuoteRequestInstrument | null,
    options?: DhanProbeOnceOptions
  ): Promise<ProviderVerificationResult> {
    const nowMs = this.now();
    const checkedAt = options?.checkedAt ?? new Date(nowMs).toISOString();

    if (this.stateRecorder.isAuthLatched()) {
      return {
        outcome: 'AUTH_REJECTED',
        probeAttempted: false,
        probeCount: 0,
        failureCategory: 'AUTHENTICATION_FAILURE',
        latencyMs: null,
        checkedAt,
        observedState: this.stateRecorder.snapshot(),
      };
    }

    // V1 static readiness check before invoking credential resolver.
    if (this.config.readiness === 'PRE_ACCESS_CREDENTIALS_UNAVAILABLE') {
      return {
        outcome: 'NOT_ATTEMPTED_NOT_READY',
        probeAttempted: false,
        probeCount: 0,
        failureCategory: 'CREDENTIALS_UNAVAILABLE',
        latencyMs: null,
        checkedAt,
        observedState: this.stateRecorder.snapshot(),
      };
    }

    // V1 local credential check. D-7 §3 rule 2 is explicit that V2 performs NO credential
    // re-read: it uses the material already resolved in memory. Passing `false` means the session
    // holder is consulted normally, so a held session is reused and a cold session performs its
    // single start-up read. A 401/403 on the probe below is deliberately NOT allowed to spend the
    // D-2 re-read budget — D-7 makes V2 narrower than a market-data rejection — so the probe's
    // failure path records the outcome and returns without touching the vault.
    const resolved = await this.resolveReadyCredentials(nowMs, false);
    if (!resolved.ok) {
      if (resolved.failure.code === 'CREDENTIALS_EXPIRED') {
        const observedState = this.stateRecorder.recordFailure({
          category: 'CREDENTIALS_EXPIRED',
          at: checkedAt,
        });
        return {
          outcome: 'EXPIRED_LOCAL',
          probeAttempted: false,
          probeCount: 0,
          failureCategory: 'CREDENTIALS_EXPIRED',
          latencyMs: null,
          checkedAt,
          observedState,
        };
      }
      return {
        outcome: 'NOT_ATTEMPTED_NOT_READY',
        probeAttempted: false,
        probeCount: 0,
        failureCategory: resolved.failure.code,
        latencyMs: null,
        checkedAt,
        observedState: this.stateRecorder.snapshot(),
      };
    }

    if (options?.localOnly === true || probeInstrument === null) {
      this.stateRecorder.recordLocalReadinessVerified();
      return {
        outcome: 'VERIFIED_LOCAL_ONLY',
        probeAttempted: false,
        probeCount: 0,
        failureCategory: null,
        latencyMs: null,
        checkedAt,
        observedState: this.stateRecorder.snapshot(),
      };
    }

    if (this.transport instanceof PreAccessNoNetworkTransport) {
      return {
        outcome: 'NOT_ATTEMPTED_NOT_READY',
        probeAttempted: false,
        probeCount: 0,
        failureCategory: 'TRANSPORT_FAILURE',
        latencyMs: null,
        checkedAt,
        observedState: this.stateRecorder.snapshot(),
      };
    }

    let body: string;
    try {
      body = DhanApiClient.buildQuoteRequestBody([probeInstrument]);
    } catch {
      return {
        outcome: 'NOT_ATTEMPTED_NOT_READY', probeAttempted: false, probeCount: 0,
        failureCategory: 'MALFORMED_INSTRUMENT_MAPPING', latencyMs: null, checkedAt,
        observedState: this.stateRecorder.snapshot(),
      };
    }

    if (options?.acquireProbePermit && !options.acquireProbePermit()) {
      return {
        outcome: 'NOT_ATTEMPTED_NOT_READY',
        probeAttempted: false,
        probeCount: 0,
        failureCategory: 'RATE_LIMITED',
        latencyMs: null,
        checkedAt,
        observedState: this.stateRecorder.snapshot(),
      };
    }

    // V2: single bounded authenticated probe using the already-resolved credentials (zero re-reads, zero retries).
    const credentials = resolved.value;
    const request: DhanHttpRequest = {
      method: 'POST',
      url: `${this.config.baseUrl}${DHAN_MARKET_QUOTE_PATH}`,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'access-token': credentials.accessToken,
        'client-id': credentials.clientId,
      },
      body,
      timeoutMs: this.config.timeoutMs,
    };

    const startedAt = this.now();
    let dispatched = !this.transport.tracksRequestStart;
    request.onRequestStart = () => { dispatched = true; this.vendorRequestsTotal += 1; };
    let response: DhanHttpResponse;
    try {
      if (dispatched) this.vendorRequestsTotal += 1;
      response = await this.sendWithTimeout(request);
    } catch (err: unknown) {
      const finishedAt = this.now();
      const latencyMs = Math.max(0, finishedAt - startedAt);
      const at = new Date(finishedAt).toISOString();
      if (err instanceof DhanProductionNotAuthorizedError) {
        const observedState = this.stateRecorder.recordFailure({
          category: 'PRODUCTION_NOT_AUTHORIZED',
          at,
        });
        return {
          outcome: 'NOT_ATTEMPTED_NOT_READY',
          probeAttempted: false,
          probeCount: 0,
          failureCategory: 'PRODUCTION_NOT_AUTHORIZED',
          latencyMs: null,
          checkedAt: at,
          observedState,
        };
      }
      const category: DhanFailureCode =
        err instanceof DhanTransportTimeoutError ? 'TIMEOUT' : 'TRANSPORT_FAILURE';
      const observedState = this.stateRecorder.recordFailure({ category, at, latencyMs });
      return {
        outcome: dispatched ? 'FAILED_TRANSPORT' : 'NOT_ATTEMPTED_NOT_READY',
        probeAttempted: dispatched,
        probeCount: dispatched ? 1 : 0,
        failureCategory: category,
        latencyMs: dispatched ? latencyMs : null,
        checkedAt: at,
        observedState,
      };
    }

    const finishedAt = this.now();
    const latencyMs = Math.max(0, finishedAt - startedAt);
    const at = new Date(finishedAt).toISOString();
    const statusFailure = DhanApiClient.mapHttpStatus(response.status);
    if (statusFailure) {
      const category = statusFailure.failure.code;
      const observedState = this.stateRecorder.recordFailure({ category, at, latencyMs });
      const outcome =
        category === 'AUTHENTICATION_FAILURE'
          ? 'AUTH_REJECTED'
          : category === 'TIMEOUT'
            ? 'FAILED_TRANSPORT'
            : 'FAILED_VENDOR_RESPONSE';
      return {
        outcome,
        probeAttempted: true,
        probeCount: 1,
        failureCategory: category,
        latencyMs,
        checkedAt: at,
        observedState,
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(response.bodyText);
    } catch {
      const observedState = this.stateRecorder.recordFailure({
        category: 'MALFORMED_RESPONSE',
        at,
        latencyMs,
      });
      return {
        outcome: 'FAILED_VENDOR_RESPONSE',
        probeAttempted: true,
        probeCount: 1,
        failureCategory: 'MALFORMED_RESPONSE',
        latencyMs,
        checkedAt: at,
        observedState,
      };
    }

    const parsedQuote = parseDhanMarketQuoteResponse(parsedJson);
    if (!parsedQuote.ok) {
      const category = parsedQuote.failure.code;
      const observedState = this.stateRecorder.recordFailure({ category, at, latencyMs });
      return {
        outcome: 'FAILED_VENDOR_RESPONSE',
        probeAttempted: true,
        probeCount: 1,
        failureCategory: category,
        latencyMs,
        checkedAt: at,
        observedState,
      };
    }

    const observedState = this.stateRecorder.recordSuccess({
      at,
      latencyMs,
      kind: 'VERIFICATION_PROBE',
    });
    return {
      outcome: 'VERIFIED_VENDOR_ACCEPTED',
      probeAttempted: true,
      probeCount: 1,
      failureCategory: null,
      latencyMs,
      checkedAt: at,
      observedState,
    };
  }

  /**
   * Maps an HTTP status to a deterministic failure, or null when the call succeeded.
   * Error bodies are never echoed back, preventing credential reflection.
   */
  public static mapHttpStatus(status: number): { ok: false; failure: import('./dhan_failures.js').DhanFailure } | null {
    if (status >= 200 && status < 300) return null;
    if (status === 401 || status === 403) {
      return dhanFailure('AUTHENTICATION_FAILURE', 'Dhan rejected the request credentials', { httpStatus: status });
    }
    if (status === 408 || status === 504) {
      return dhanFailure('TIMEOUT', 'Dhan reported a request timeout', { httpStatus: status });
    }
    if (status === 429) {
      return dhanFailure('RATE_LIMITED', 'Dhan rate limit exceeded', { httpStatus: status });
    }
    return dhanFailure('HTTP_ERROR', `Dhan returned a non-success HTTP status (${status})`, { httpStatus: status });
  }

  private sendWithTimeout(request: DhanHttpRequest, operationSignal?: AbortSignal): Promise<DhanHttpResponse> {
    const controller = new AbortController();
    const signal = operationSignal ? AbortSignal.any([controller.signal, operationSignal]) : controller.signal;
    if (signal.aborted || isDhanCancelled(operationSignal)) return Promise.reject(new DhanTransportTimeoutError());
    const timeoutMs = request.timeoutMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new DhanTransportTimeoutError()); }, timeoutMs);
    });
    let abort: (() => void) | undefined;
    const cancelled = new Promise<never>((_resolve, reject) => {
      abort = () => reject(new DhanTransportTimeoutError());
      signal.addEventListener('abort', abort, { once: true });
    });
    let operation: Promise<DhanHttpResponse>;
    try {
      operation = this.transport.send({ ...request, signal, mayStart: () => !isDhanCancelled(operationSignal) });
    } catch (error) {
      if (timer) clearTimeout(timer);
      if (abort) signal.removeEventListener('abort', abort);
      return Promise.reject(error);
    }
    return Promise.race([operation, timeout, cancelled]).finally(() => {
      if (timer) clearTimeout(timer);
      if (abort) signal.removeEventListener('abort', abort);
    });
  }
}
