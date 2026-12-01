/**
 * Institutional Investment Platform System (IIPS)
 * Dhan raw HTTP exchange capture (transport-layer evidence)
 *
 * Governed under: AD-01..AD-18 / AD-CHARTER-2026-01 / AD-12
 *
 * WHY THIS EXISTS
 *   The daemon returns CANONICAL results. Everything the vendor actually sent — the
 *   original status line, the original body bytes, the exact request that went out —
 *   is consumed by the adapter and lost. That makes a wire observation unreproducible:
 *   a reviewer cannot re-run the normalization and cannot tell a vendor contract
 *   change from an IPD normalization change.
 *
 *   This module captures the exchange at the transport seam, BEFORE normalization,
 *   and binds it to the normalized observation with a correlation identifier. The
 *   raw exchange and the canonical observation stay SEPARATE artifacts, each with its
 *   own metadata and content digest.
 *
 * WHAT IS AND IS NOT CLAIMED
 *   A capture is a record of what crossed the wire. It is not a qualification, not a
 *   trading-session claim, and not a coverage claim. `vendorStatus` stays
 *   NOT_VENDOR_QUALIFIED on every document this module writes.
 *
 * SECURITY
 *   Credential headers (`access-token`, `client-id`) are present in the request so the
 *   capture can prove they were attached, but their VALUES are replaced with a
 *   fixed redaction marker before the document is serialized. Nothing derived from a
 *   credential is ever written: no token fragment, no digest of a token, no length.
 *   The redaction is applied at construction, not at write time, so a captured
 *   document is safe to hold in memory.
 *
 * FAILURE POSTURE
 *   Capture is diagnostic. Every failure inside it is swallowed and reported as a
 *   status code; it can never change the outcome of the call it observed.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Environment variable naming the directory raw exchanges are written to. */
export const DHAN_HTTP_CAPTURE_ENV = 'IIPS_DHAN_HTTP_CAPTURE_PATH';

/** Document schema version written by the current capture. */
export const DHAN_HTTP_CAPTURE_SCHEMA_VERSION = 1;

/**
 * Header names whose values are replaced before serialization.
 *
 * Lowercase, as `node:http` normalizes them. Kept as an exported constant so a test
 * can assert the redaction list rather than trusting it.
 */
export const DHAN_HTTP_CAPTURE_REDACTED_HEADERS = ['access-token', 'client-id'] as const;

/** Fixed marker written in place of a credential value. */
export const DHAN_HTTP_CAPTURE_REDACTION = '[REDACTED]';

export interface DhanHttpCaptureHeader {
  readonly name: string;
  readonly value: string;
}

export interface DhanHttpCaptureRequest {
  readonly method: 'POST';
  /** Path suffix the client appended to the base URL (for example `/charts/historical`). */
  readonly pathSuffix: string;
  /** Full vendor URL. Contains no credential material: Dhan auth rides in headers. */
  readonly url: string;
  /** Headers as sent, with credential values redacted. Names are always retained. */
  readonly headers: readonly DhanHttpCaptureHeader[];
  /** Names whose values were replaced, so a reader can see redaction happened. */
  readonly redactedHeaderNames: readonly string[];
  /** The exact outbound request body bytes, verbatim. */
  readonly body: string;
  readonly bodyBytes: number;
  readonly bodySha256: string;
  /** Wall-clock instant immediately before the transport was invoked. */
  readonly sentAtUtc: string;
  readonly sentAtEpochMs: number;
}

export interface DhanHttpCaptureResponse {
  /** Wall-clock instant the transport returned. */
  readonly receivedAtUtc: string;
  readonly receivedAtEpochMs: number;
  readonly latencyMs: number;
  /** The ORIGINAL vendor status code, before any IPD mapping. */
  readonly httpStatus: number;
  /** The ORIGINAL vendor body, verbatim, before any adapter normalization. */
  readonly bodyText: string;
  readonly bodyBytes: number;
  readonly bodySha256: string;
  /** Whether the body parsed as JSON. False is evidence, not a capture failure. */
  readonly parseableJson: boolean;
}

export interface DhanHttpCaptureTransportFailure {
  /** Error class name only; messages are already scrubbed by the client. */
  readonly errorClass: string;
  readonly message: string;
}

export interface DhanHttpCaptureDocument {
  readonly schemaVersion: typeof DHAN_HTTP_CAPTURE_SCHEMA_VERSION;
  readonly recordId: 'DHAN-HTTP-RAW-EXCHANGE';
  /**
   * Correlation identifier. This is the W-24 `actionId` when the caller supplied one,
   * which is what makes the raw exchange and the normalized observation correlatable
   * across the daemon boundary. Otherwise it is the client-generated id for this call.
   */
  readonly correlationId: string;
  /**
   * Monotonic 1-based sequence of exchanges captured by this process.
   *
   * Gives a total order over exchanges and keeps the file name unique even when one
   * correlation id spans several attempts (a 401 and its bounded retry).
   */
  readonly exchangeSequence: number;
  readonly capturedAtUtc: string;
  readonly outcome: 'RESPONSE_RECEIVED' | 'TRANSPORT_FAILURE';
  /** Never a qualification claim, on any capture. */
  readonly vendorStatus: 'NOT_VENDOR_QUALIFIED';
  readonly request: DhanHttpCaptureRequest;
  readonly response: DhanHttpCaptureResponse | null;
  readonly transportFailure: DhanHttpCaptureTransportFailure | null;
}

/** SHA-256 of a UTF-8 string, lowercase hex. */
export function captureDigest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Reads the capture root directory, or `undefined` when capture is off. */
export function resolveHttpCapturePath(env: Record<string, string | undefined>): string | undefined {
  const configured = env[DHAN_HTTP_CAPTURE_ENV];
  if (typeof configured !== 'string') return undefined;
  const trimmed = configured.trim();
  return trimmed === '' ? undefined : trimmed;
}

/**
 * Redacts credential header values, preserving the fact that the header was sent.
 *
 * Matching is case-insensitive because header casing is not guaranteed by the type.
 */
export function redactCaptureHeaders(
  headers: Record<string, string>,
  redactedNames: readonly string[] = DHAN_HTTP_CAPTURE_REDACTED_HEADERS
): { readonly headers: readonly DhanHttpCaptureHeader[]; readonly redactedHeaderNames: readonly string[] } {
  const redactedLower = new Set(redactedNames.map((n) => n.toLowerCase()));
  const present: string[] = [];
  const out: DhanHttpCaptureHeader[] = [];
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (redactedLower.has(lower)) {
      present.push(lower);
      out.push(Object.freeze({ name, value: DHAN_HTTP_CAPTURE_REDACTION }));
    } else {
      out.push(Object.freeze({ name, value }));
    }
  }
  return { headers: Object.freeze(out), redactedHeaderNames: Object.freeze(present.sort()) };
}

/**
 * Asserts a serialized capture carries no credential value.
 *
 * Defence in depth: the redaction above should already guarantee this, but a future
 * header added without being listed would leak. Returning a boolean (rather than
 * throwing) keeps the capture path unable to affect a call's outcome.
 */
export function captureIsSecretFree(
  serialized: string,
  secrets: readonly (string | undefined)[]
): boolean {
  for (const secret of secrets) {
    // Ignore empty/very short values: they would match by accident and say nothing
    // about leakage.
    if (typeof secret !== 'string' || secret.length < 8) continue;
    if (serialized.includes(secret)) return false;
  }
  return true;
}

/**
 * Builds the file name for one raw exchange.
 *
 * The correlation id leads so a reviewer can go from an observation record straight to
 * its raw exchange without reading an index.
 *
 * The exchange sequence is part of the name because ONE correlation id can legitimately
 * cover MORE THAN ONE exchange: a 401 rejection and the single D-2 bounded retry that
 * follows it share an actionId. Without a discriminator the retry would overwrite the
 * rejection, silently destroying the most diagnostically valuable exchange of the pair.
 */
export function httpCaptureFileName(correlationId: string, exchangeSequence: number): string {
  return `raw-exchange-${correlationId}-e${exchangeSequence}.json`;
}

export type HttpCaptureWriteResult =
  | { readonly ok: true; readonly writtenPath: string; readonly sha256: string; readonly bytes: number }
  | { readonly ok: false; readonly errorCode: string };

/**
 * Writes one capture document. Best effort and never throws: a failed diagnostic
 * write must not surface as a vendor failure or change a call's classification.
 */
export function writeHttpCapture(rootDir: string, document: DhanHttpCaptureDocument): HttpCaptureWriteResult {
  try {
    const target = join(rootDir, httpCaptureFileName(document.correlationId, document.exchangeSequence));
    const body = `${JSON.stringify(document, null, 2)}\n`;
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, 'utf8');
    return { ok: true, writtenPath: target, sha256: captureDigest(body), bytes: Buffer.byteLength(body) };
  } catch (err: unknown) {
    const rawCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? (err as { code?: unknown }).code
        : undefined;
    const errorCode =
      typeof rawCode === 'string' && /^[A-Z0-9_]{1,32}$/.test(rawCode) ? rawCode : 'UNKNOWN';
    return { ok: false, errorCode };
  }
}
