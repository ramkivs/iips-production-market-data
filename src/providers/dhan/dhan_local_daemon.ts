import { parseTradingCalendar } from '../../quality/trading_calendar.js';
import { parseQuoteRiskPolicy } from '../../quality/quote_risk_policy.js';
import { DhanIdentityApiService } from './dhan_identity_api.js';
/**
 * Institutional Investment Platform System (IIPS)
 * IPD-Owned Local Market-Data HTTP Daemon Launcher (Stage 1 Operational Wiring)
 *
 * Governed under: AD-01..AD-18 / AD-CHARTER-2026-01 / AD-17 (Zero-Plaintext)
 *
 * PURPOSE:
 *  Starts IPD's local, single-user, non-production `createMarketDataHttpServer`
 *  composed with `DhanMarketDataService` and `LocalHostVaultDhanCredentialResolver`.
 *
 * BOUNDARY & SECURITY GUARANTEES:
 *  - IPD-internal only: NOT exported from `iips-production-market-data/dhan-server`
 *    and NEVER included in browser bundles. Keeps `DhanServerHttpsTransport` and
 *    `LocalHostVaultDhanCredentialResolver` strictly internal to IPD.
 *  - Loopback-only listener (`127.0.0.1`, `::1`, `localhost`); external interface
 *    bindings (`0.0.0.0`, `::`, LAN IPs) are refused before opening any socket.
 *  - Requires non-empty `IIPS_MARKET_DATA_TRANSPORT_TOKEN` via server environment.
 *  - Refuses production mode (`NODE_ENV=production` / `IIPS_DEPLOYMENT_ENV=production`).
 *  - Rejects all command-line arguments fail-closed without echoing argument values,
 *    preventing accidental secret leakage through process argv or diagnostic logs.
 *  - Selects the host-vault backend from the allow-listed `IIPS_DHAN_VAULT_BACKEND`
 *    (`disabled` default, `windows-dpapi`); an unrecognised value refuses startup.
 *  - Awaits the backend readiness probe before reporting readiness or enabling egress.
 *  - Keeps outbound Dhan vendor egress disabled (`PreAccessNoNetworkTransport`)
 *    whenever the awaited host-vault readiness reports `liveResolutionSupported === false`.
 *  - Emits D-7-aligned diagnostics that separate LOCAL vault readiness from authenticated
 *    vendor connectivity, and never disclose `vault://` references, carrier paths,
 *    credentials or secret values.
 *  - Deterministic graceful startup failure and bounded idempotent shutdown.
 */

import { existsSync, readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getGovernedBroadSecurityMaster } from '../../identity/governed_fixture_master.js';
import type { SecurityMaster } from '../../identity/security_master.js';
import {
  DhanApiClient,
  DhanHttpTransport,
  PreAccessNoNetworkTransport,
  sanitizeVaultBackendId,
} from './dhan_api_client.js';
import {
  describeDepthCaptureConfig,
  formatDepthCaptureStartupDiagnosticLine,
} from './dhan_depth_capture.js';
import {
  DhanCredentialReadiness,
  DhanEnvSource,
  isDhanProductionEnvironment,
  resolveDhanProviderConfig,
} from './dhan_config.js';
import {
  DhanInstrumentMapping,
  DhanInstrumentRegistry,
} from './dhan_instrument_map.js';
import {
  canonicalListingSeriesByIsin,
  canonicalSeriesAliasForBseMapping,
} from './dhan_p7_canonical_series.js';
import { WindowsDpapiHostVaultBackend } from './dhan_dpapi_vault_backend.js';
import {
  DisabledWindowsHostVaultBackend,
  LocalHostVaultDhanCredentialResolver,
  type LocalHostVaultBackendReadiness,
  type LocalHostVaultSecretBackend,
} from './dhan_local_vault_resolver.js';
import {
  createMarketDataHttpServer,
  isLoopbackTransportHost,
  MARKET_DATA_TRANSPORT_TOKEN_ENV,
  validateTransportToken,
} from './dhan_market_data_http.js';
import { DhanDiagnosticRing, W24_RING_CAPACITY_IPD } from './dhan_diagnostic_ring.js';
import { DhanMarketDataService, type DhanStateRestoreReport } from './dhan_market_data_service.js';
import {
  deriveDhanProviderState,
  type DhanConfigObservation,
  type DhanProviderState,
} from './dhan_provider_state.js';
import { DhanServerHttpsTransport } from './dhan_server_egress.js';
import { DhanFileStateStore } from './dhan_file_state_store.js';
import { NOOP_DHAN_STATE_STORE, type DhanStateSaveOutcome, type DhanStateStorePort } from './dhan_state_store.js';
import { join } from 'node:path';

/** Optional per-launch hard block for this daemon's Dhan transport (not an OS firewall). */
export const DHAN_EGRESS_POLICY_ENV = 'IIPS_DHAN_EGRESS_POLICY';
export type DhanEgressPolicy = 'DEFAULT' | 'BLOCKED';
export function parseDhanEgressPolicy(raw: string | undefined): DhanEgressPolicy | null {
  if (raw === undefined) return 'DEFAULT';
  return raw === 'DEFAULT' || raw === 'BLOCKED' ? raw : null;
}

export const MARKET_DATA_DAEMON_HOST_ENV = 'IIPS_MARKET_DATA_DAEMON_HOST';
export const MARKET_DATA_DAEMON_PORT_ENV = 'IIPS_MARKET_DATA_DAEMON_PORT';
export const DEFAULT_MARKET_DATA_DAEMON_HOST = '127.0.0.1';
export const DEFAULT_MARKET_DATA_DAEMON_PORT = 8791;
export const DEFAULT_DAEMON_SHUTDOWN_TIMEOUT_MS = 5_000;

/**
 * W-03: the vault backend is now an explicit, operator-selectable decision instead of a
 * hard-coded composition detail. The allow-list is exhaustive; anything else refuses startup.
 *
 *  - `disabled` (default)     → `DisabledWindowsHostVaultBackend`. No host vault is consulted;
 *                               vendor egress stays off (`DISABLED_PRE_ACCESS`). This is the
 *                               W-01/W-02 behaviour and remains the default so that an unset
 *                               environment can never enable credential resolution or egress.
 *  - `windows-dpapi`          → `WindowsDpapiHostVaultBackend`. Startup awaits its probe; only a
 *                               supported verdict may enable vendor egress.
 */
/**
 * W-23: where retained market-data state is persisted across restarts.
 *
 * Resolution order: this variable, else `<IIPS_DATA_DIR>/dhan/market-data-state.json`, else
 * NO default at all — persistence is DISABLED. A daemon that invents a write location is
 * worse than one that does not write, because state then lands somewhere nobody intends to
 * inspect or back up, and two deployments can silently share it.
 */
export const MARKET_DATA_STATE_PATH_ENV = 'IIPS_MARKET_DATA_STATE_PATH';
export const IIPS_DATA_DIR_ENV = 'IIPS_DATA_DIR';
/** Relative path appended to `IIPS_DATA_DIR` when the explicit override is unset. */
export const DEFAULT_MARKET_DATA_STATE_RELATIVE_PATH = 'dhan/market-data-state.json';

export const DHAN_VAULT_BACKEND_ENV = 'IIPS_DHAN_VAULT_BACKEND';
export const DHAN_VAULT_BACKEND_DISABLED = 'disabled';
export const DHAN_VAULT_BACKEND_WINDOWS_DPAPI = 'windows-dpapi';

export type DhanVaultBackendSelector =
  | typeof DHAN_VAULT_BACKEND_DISABLED
  | typeof DHAN_VAULT_BACKEND_WINDOWS_DPAPI;

export const DHAN_VAULT_BACKEND_SELECTORS: readonly DhanVaultBackendSelector[] = [
  DHAN_VAULT_BACKEND_DISABLED,
  DHAN_VAULT_BACKEND_WINDOWS_DPAPI,
];

/**
 * Credential-readiness outcome reported by diagnostics (distinct from `providerReadiness`,
 * which is the governed SecretRef readiness, and from the D-7 provider state).
 */
export type DhanCredentialReadinessCode =
  | 'CONFIGURED'
  | 'CREDENTIALS_UNAVAILABLE'
  | 'CREDENTIALS_EXPIRED';

/**
 * Parses the allow-listed selector. Returns `null` for a value that is present but not allowed.
 *
 * Absent and empty/whitespace values resolve to the `disabled` default: an unset or blank
 * environment variable must never select a live backend, and blank is treated as unset rather
 * than as an error so that `IIPS_DHAN_VAULT_BACKEND=` in a launcher script cannot brick startup.
 * Matching is exact and case-sensitive (an allow-list, not a fuzzy parse), and the value is
 * never echoed back in an error message — a mistyped variable could contain credential material.
 */
export function parseDhanVaultBackendSelector(
  raw: string | undefined
): DhanVaultBackendSelector | null {
  if (raw === undefined) return DHAN_VAULT_BACKEND_DISABLED;
  const trimmed = raw.trim();
  if (trimmed === '') return DHAN_VAULT_BACKEND_DISABLED;
  return DHAN_VAULT_BACKEND_SELECTORS.find((candidate) => candidate === trimmed) ?? null;
}

/**
 * Fixed replacement used when a backend's own readiness summary would disclose a location.
 *
 * Every backend shipped by IPD already returns a non-locating summary, and W-02 asserts that. This
 * guard exists for the seam: an injected or future backend must not be able to turn the readiness
 * detail into a disclosure channel, and diagnostics are the one place it is republished.
 */
const WITHHELD_READINESS_DETAIL =
  'Host vault readiness was probed; the backend detail is withheld because it would disclose a location.';

function sanitizeReadinessDetail(
  readiness: LocalHostVaultBackendReadiness,
  carrierDirectory: string | undefined
): string {
  const detail = readiness.prerequisiteSummary;
  const locatesSomething =
    detail.includes('vault://') ||
    /(^|[^A-Za-z])[A-Za-z]:[\\/]/.test(detail) ||
    detail.includes('/IIPS/') ||
    (carrierDirectory !== undefined &&
      carrierDirectory.length > 0 &&
      detail.includes(carrierDirectory));
  return locatesSomething ? WITHHELD_READINESS_DETAIL : detail;
}

/** Builds the backend named by the selector. Injected backends bypass this (test seam only). */
function createVaultBackendForSelector(
  selector: DhanVaultBackendSelector,
  options: StartMarketDataDaemonOptions
): LocalHostVaultSecretBackend {
  if (selector === DHAN_VAULT_BACKEND_WINDOWS_DPAPI) {
    return new WindowsDpapiHostVaultBackend({
      ...(options.vaultCarrierDirectory !== undefined
        ? { carrierDirectory: options.vaultCarrierDirectory }
        : {}),
    });
  }
  return new DisabledWindowsHostVaultBackend();
}

export type MarketDataDaemonStartupPhase = 'validate' | 'configure' | 'bind';

export type MarketDataDaemonFailureCode =
  | 'PRODUCTION_NOT_AUTHORIZED'
  | 'CLI_ARGUMENTS_FORBIDDEN'
  | 'NON_LOOPBACK_HOST_REFUSED'
  | 'INVALID_PORT'
  | 'TRANSPORT_TOKEN_MISSING'
  | 'TRANSPORT_TOKEN_NOT_ASCII'
  | 'TRANSPORT_TOKEN_WHITESPACE'
  | 'VAULT_BACKEND_NOT_ALLOWED'
  | 'DHAN_EGRESS_POLICY_NOT_ALLOWED'
  | 'CONFIGURATION_INCOMPLETE'
  | 'BIND_FAILED';

export interface MarketDataDaemonDiagnostics {
  readonly status: 'LISTENING';
  readonly host: string;
  readonly boundAddress: string;
  readonly port: number;
  readonly baseUrl: string;
  readonly providerReadiness: DhanCredentialReadiness;
  /** Which backend the operator selected (W-03 selector), and the backend's own identifier. */
  readonly vaultBackendSelector: DhanVaultBackendSelector;
  readonly vaultBackendId: string;
  /** Readiness of the LOCAL credential store, from the awaited startup probe (not the vendor). */
  readonly vaultBackendReadiness: 'READY' | 'NOT_READY';
  /** Fixed, non-locating backend message. Never a path, carrier name or credential. */
  readonly vaultBackendReadinessDetail: string;
  readonly liveCredentialResolutionSupported: boolean;
  readonly credentialReadinessCode: DhanCredentialReadinessCode;
  /** D-7 provider state. Local evidence only, therefore never AUTHENTICATED/OPERATIONAL. */
  readonly providerState: DhanProviderState;
  readonly vendorEgressMode: 'DISABLED_PRE_ACCESS' | 'IPD_SERVER_HTTPS' | 'SYNTHETIC_INJECTED';
  /** Startup choice; distinct from whether credentials are provisioned. */
  readonly dhanEgressPolicy: DhanEgressPolicy;
  readonly qualifiedMappingsLoaded: number;
  readonly liveProviderConnectivity: 'NOT_CHECKED_PRE_ACCESS';
  readonly providerQualification: 'SYNTHETIC_ONLY_NOT_LIVE_QUALIFIED';
  /**
   * W-23: whether persistence is configured, which file it uses (or that it is disabled), and
   * what the start-up load admitted. A cold start after a corrupt store and a first-ever cold
   * start are different operational facts; this is where an operator tells them apart.
   */
  readonly statePersistence: MarketDataDaemonStatePersistence;
}

export interface MarketDataDaemonStatePersistence {
  readonly enabled: boolean;
  /** The path the daemon will write, or `null` when persistence is disabled. */
  readonly path: string | null;
  readonly restore: DhanStateRestoreReport;
}

export interface MarketDataDaemonHandle {
  readonly diagnostics: MarketDataDaemonDiagnostics;
  readonly service: DhanMarketDataService;
  readonly server: Server;
  shutdown(): Promise<void>;
  /**
   * W-23: outcome of the save performed by `shutdown()`, or `null` before it has run.
   *
   * Exposed so an operator (and an acceptance test) can tell a clean persist from a store
   * that was disabled, too large or unwritable — without reading a log.
   */
  readonly lastPersistOutcome: DhanStateSaveOutcome | null;
}

/**
 * W-23: resolves the daemon's state store from the environment.
 *
 * Resolution order is fixed by the W-23 contract, and the last branch is DISABLED rather than
 * a default path. Writing state to an unspecified location would mean two deployments could
 * share a store, or that an operator inspecting `IIPS_DATA_DIR` would not find what the
 * daemon wrote.
 *
 * Returns a port in every branch, so the service needs no null-handling.
 */
export function resolveStateStorePath(env: DhanEnvSource): string | null {
  const explicit = env[MARKET_DATA_STATE_PATH_ENV]?.trim();
  if (explicit) return explicit;
  const dataDir = env[IIPS_DATA_DIR_ENV]?.trim();
  if (dataDir) return join(dataDir, DEFAULT_MARKET_DATA_STATE_RELATIVE_PATH);
  return null;
}

export function resolveStateStore(env: DhanEnvSource): DhanStateStorePort {
  const path = resolveStateStorePath(env);
  // When disabled the NOOP singleton is returned so the service sees the canonical
  // NO_STORE state (identity-compared against the singleton) rather than an ABSENT
  // miss from a disabled file stub.
  return path === null ? NOOP_DHAN_STATE_STORE : new DhanFileStateStore({ path });
}

export type MarketDataDaemonStartupOutcome =
  | {
      readonly ok: true;
      readonly handle: MarketDataDaemonHandle;
      readonly diagnostics: MarketDataDaemonDiagnostics;
    }
  | {
      readonly ok: false;
      readonly phase: MarketDataDaemonStartupPhase;
      readonly code: MarketDataDaemonFailureCode;
      readonly error: string;
    };

export interface StartMarketDataDaemonOptions {
  readonly env?: DhanEnvSource;
  readonly argv?: readonly string[];
  readonly host?: string;
  readonly port?: number;
  readonly transportToken?: string;
  readonly requestTimeoutMs?: number;
  readonly shutdownTimeoutMs?: number;
  /**
   * W-23: an explicit state store. Overrides path resolution entirely, so a caller (or a
   * test) can persist to memory or to a chosen location without the daemon guessing.
   */
  readonly stateStore?: DhanStateStorePort;
  /** W-24: bounded diagnostic ring. Overrides default capacity when supplied. */
  readonly diagnosticRing?: DhanDiagnosticRing;
  readonly vaultBackend?: LocalHostVaultSecretBackend;
  /** Test/operator seam for the `windows-dpapi` backend's carrier directory. */
  readonly vaultCarrierDirectory?: string;
  readonly credentialResolver?: LocalHostVaultDhanCredentialResolver;
  /** Controlled test seam only; never used to bypass IPD's egress guard in live operation. */
  readonly providerTransport?: DhanHttpTransport;
  readonly securityMaster?: SecurityMaster;
  readonly instrumentRegistry?: DhanInstrumentRegistry;
  readonly p7ManifestPath?: string;
  /** Explicit local JSON snapshot; never downloaded or generated from weekdays. */
  readonly tradingCalendarPath?: string;
  readonly now?: () => Date;
}

function isVerifiedLoopbackBoundAddress(address: string): boolean {
  const normalized = address.trim().toLowerCase();
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1'
  );
}

function parseEnvPort(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') return DEFAULT_MARKET_DATA_DAEMON_PORT;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const port = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return port;
}

/**
 * Loads the governed P7 qualified instrument mappings from IPD's retained
 * `evidence/dhan-p7/qualification-manifest.json` when available.
 * Never downloads from the network and never infers unverified mappings.
 */
export function loadGovernedP7InstrumentRegistry(explicitManifestPath?: string): DhanInstrumentRegistry {
  const registry = new DhanInstrumentRegistry();
  const candidates: string[] = [];
  if (explicitManifestPath) {
    candidates.push(explicitManifestPath);
  } else {
    candidates.push(resolve(process.cwd(), 'evidence/dhan-p7/qualification-manifest.json'));
    try {
      candidates.push(
        fileURLToPath(new URL('../../../../evidence/dhan-p7/qualification-manifest.json', import.meta.url))
      );
    } catch {
      // ignore URL resolution edge cases
    }
    try {
      candidates.push(
        fileURLToPath(new URL('../../../evidence/dhan-p7/qualification-manifest.json', import.meta.url))
      );
    } catch {
      // ignore URL resolution edge cases
    }
  }

  const manifestFile = candidates.find((p) => existsSync(p));
  if (!manifestFile) {
    return registry;
  }

  const parsed = JSON.parse(readFileSync(manifestFile, 'utf8')) as {
    records?: ReadonlyArray<{
      disposition?: string;
      exchange?: string;
      isin?: string;
      series?: string;
      mapping?: DhanInstrumentMapping;
    }>;
    ownerLocalDraft?: {
      status?: unknown;
      replacedNseMappings?: unknown;
      requiresIpdLoader?: unknown;
      preservedBseAliases?: unknown;
    };
  };
  if (!Array.isArray(parsed.records)) {
    return registry;
  }

  // W06 INFY gap (STL-04-W06-20261130T084608Z): the Dhan master carries the BSE settlement
  // group (A/B) in the SERIES column of BSE rows, so P7 keyed every BSE_EQ mapping by that
  // group label while IIPS listing identities use the canonical listing series evidenced by
  // the same ISIN's NSE row in the same retained master (EQ for cash equity). Register that
  // same-ISIN canonical series as an alias of the one existing BSE row, so exact-identity
  // requests carrying the canonical series resolve to the SAME authoritative mapping
  // (e.g. EQ_INFY_IN|BSE_EQ|ISIN:INE009A01021:EQ -> dhanSecurityId 500209).
  // Pure, deterministic, fail-closed; the published manifest evidence is never altered.
  const canonicalByIsin = canonicalListingSeriesByIsin(parsed.records);

  // A narrowly generated EQ -> BE draft must not silently change an existing
  // BSE alias just because the NSE record changed. Preserve only BSE EQ aliases
  // explicitly captured from the baseline, bound to the exact BSE mapping and
  // the new, unique NSE BE row. Ordinary P7 manifests keep their old behavior.
  if (parsed.ownerLocalDraft !== undefined) {
    const draft = parsed.ownerLocalDraft;
    if (!draft || draft.status !== 'DRAFT_NOT_DEPLOYED_NOT_EXCHANGE_VERIFIED' ||
        draft.replacedNseMappings !== 2 || draft.requiresIpdLoader !== 'NSE_BE_PRESERVE_BSE_EQ_V1' ||
        !Array.isArray(draft.preservedBseAliases) ||
        draft.preservedBseAliases.length > 2) {
      throw new Error('Invalid owner-local P7 draft aliases');
    }
    const seen = new Set<string>();
    for (const value of draft.preservedBseAliases) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid owner-local P7 draft alias');
      const alias = value as Record<string, unknown>;
      if (typeof alias.isin !== 'string' || !/^[A-Z0-9]{12}$/.test(alias.isin) ||
          typeof alias.companyId !== 'string' || !alias.companyId.trim() ||
          typeof alias.securityId !== 'string' || typeof alias.dhanSecurityId !== 'string' ||
          alias.series !== 'EQ' || seen.has(alias.isin) || canonicalByIsin.get(alias.isin) !== 'BE') {
        throw new Error('Invalid owner-local P7 draft alias');
      }
      const nse = parsed.records.filter((r) => r.disposition === 'QUALIFIED' && r.exchange === 'NSE' &&
        r.isin === alias.isin && r.series === 'BE' && r.mapping?.companyId === alias.companyId &&
        r.mapping?.exchangeSegment === 'NSE_EQ' && r.mapping?.securityId === `ISIN:${alias.isin}:BE`);
      const bse = parsed.records.filter((r) => r.disposition === 'QUALIFIED' && r.exchange === 'BSE' &&
        r.isin === alias.isin && r.mapping?.companyId === alias.companyId && r.mapping?.exchangeSegment === 'BSE_EQ' &&
        r.mapping?.securityId === alias.securityId && r.mapping?.dhanSecurityId === alias.dhanSecurityId);
      if (nse.length !== 1 || bse.length !== 1) throw new Error('Invalid owner-local P7 draft alias');
      seen.add(alias.isin);
      canonicalByIsin.set(alias.isin, 'EQ');
    }
  }

  for (const record of parsed.records) {
    if (record.disposition === 'QUALIFIED' && record.mapping) {
      registry.register(record.mapping);
      const alias = canonicalSeriesAliasForBseMapping(record.mapping, canonicalByIsin);
      if (alias) {
        registry.registerCanonicalSeriesAlias(
          record.mapping.companyId,
          record.mapping.exchangeSegment,
          record.mapping.isin ?? '',
          alias,
        );
      }
    }
  }
  return registry;
}

/**
 * Formats an operator-safe startup log line containing zero secret material.
 */
export function formatDaemonStartupLine(diagnostics: MarketDataDaemonDiagnostics): string {
  return (
    `[ipd-market-data-daemon] listening on ${diagnostics.baseUrl} ` +
    `(providerReadiness=${diagnostics.providerReadiness}, ` +
    `vaultBackend=${diagnostics.vaultBackendId}, ` +
    `vaultBackendSelector=${diagnostics.vaultBackendSelector}, ` +
    `vaultBackendReadiness=${diagnostics.vaultBackendReadiness}, ` +
    `liveCredentialResolution=${diagnostics.liveCredentialResolutionSupported}, ` +
    `credentialReadiness=${diagnostics.credentialReadinessCode}, ` +
    `providerState=${diagnostics.providerState}, ` +
    `vendorEgress=${diagnostics.vendorEgressMode}, ` +
    `dhanEgressPolicy=${diagnostics.dhanEgressPolicy}, ` +
    `qualifiedMappings=${diagnostics.qualifiedMappingsLoaded})`
  );
}

/**
 * Starts the local IPD market-data HTTP daemon with fail-closed preflight
 * validation and bounded graceful shutdown.
 */
export async function startMarketDataDaemon(
  options: StartMarketDataDaemonOptions = {}
): Promise<MarketDataDaemonStartupOutcome> {
  const env: DhanEnvSource =
    options.env ?? (typeof process !== 'undefined' && process.env ? process.env : {});
  const argv = options.argv ?? [];
  const now = options.now ?? (() => new Date());

  // 1. Refuse command-line arguments unconditionally without echoing argv values.
  if (argv.length > 0) {
    return {
      ok: false,
      phase: 'validate',
      code: 'CLI_ARGUMENTS_FORBIDDEN',
      error:
        `Command-line arguments are forbidden on the IPD market-data daemon ` +
        `(received ${argv.length} argument(s)); configure via governed environment variables only.`,
    };
  }

  // 2. Refuse production mode before resolving config, credentials, or sockets.
  if (isDhanProductionEnvironment(env)) {
    return {
      ok: false,
      phase: 'validate',
      code: 'PRODUCTION_NOT_AUTHORIZED',
      error:
        'Production market-data daemon startup is not authorized; Stage 1 scope is restricted to local non-production execution.',
    };
  }

  // A malformed explicit policy fails before credentials, transports, or a listener.
  const dhanEgressPolicy = parseDhanEgressPolicy(env[DHAN_EGRESS_POLICY_ENV]);
  if (dhanEgressPolicy === null) {
    return {
      ok: false, phase: 'validate', code: 'DHAN_EGRESS_POLICY_NOT_ALLOWED',
      error: `${DHAN_EGRESS_POLICY_ENV} must be DEFAULT or BLOCKED; supplied value is not echoed.`,
    };
  }

  // 3. Refuse an unrecognised vault backend selector before any vault or socket work.
  const vaultBackendSelector = parseDhanVaultBackendSelector(env[DHAN_VAULT_BACKEND_ENV]);
  if (vaultBackendSelector === null) {
    return {
      ok: false,
      phase: 'validate',
      code: 'VAULT_BACKEND_NOT_ALLOWED',
      error:
        `${DHAN_VAULT_BACKEND_ENV} is not an allowed vault backend selector; ` +
        `supported values are '${DHAN_VAULT_BACKEND_DISABLED}' and ` +
        `'${DHAN_VAULT_BACKEND_WINDOWS_DPAPI}'. The supplied value is not echoed.`,
    };
  }

  // 4. Validate loopback-only listener host & port.
  const host = (options.host ?? env[MARKET_DATA_DAEMON_HOST_ENV] ?? DEFAULT_MARKET_DATA_DAEMON_HOST).trim();
  if (!isLoopbackTransportHost(host)) {
    return {
      ok: false,
      phase: 'validate',
      code: 'NON_LOOPBACK_HOST_REFUSED',
      error:
        `Market-data daemon must bind to local loopback only (127.0.0.1, ::1, or localhost); refusing host '${host}'.`,
    };
  }

  let port: number | null;
  if (options.port !== undefined) {
    port = Number.isInteger(options.port) && options.port >= 0 && options.port <= 65535 ? options.port : null;
  } else {
    port = parseEnvPort(env[MARKET_DATA_DAEMON_PORT_ENV]);
  }
  if (port === null) {
    return {
      ok: false,
      phase: 'validate',
      code: 'INVALID_PORT',
      error: `${MARKET_DATA_DAEMON_PORT_ENV} must be a valid TCP port integer (1..65535).`,
    };
  }

  // 5. Require a present, transmittable server-side transport token.
  //
  // The value is read exactly once, here, and captured for the lifetime of the process: it is
  // never re-read per request, so a token changed after launch is not observed and cannot
  // rescue a running daemon. That is deliberate — a secret that can change under a listener is
  // a secret with two states — and it is why the value is validated for *transmittability*
  // before the socket exists rather than letting every request fail with a uniform 401.
  const transportToken = options.transportToken ?? env[MARKET_DATA_TRANSPORT_TOKEN_ENV];
  const transportTokenProblem = validateTransportToken(transportToken);
  if (transportTokenProblem === 'TRANSPORT_TOKEN_MISSING') {
    return {
      ok: false,
      phase: 'validate',
      code: 'TRANSPORT_TOKEN_MISSING',
      error: `${MARKET_DATA_TRANSPORT_TOKEN_ENV} is not set; refusing to start an unauthenticated market-data daemon.`,
    };
  }
  if (transportTokenProblem !== null) {
    // Same diagnosis the HTTP layer would raise, but at startup and with a typed code, so the
    // operator gets an actionable refusal instead of a listener that rejects everything.
    return {
      ok: false,
      phase: 'validate',
      code: transportTokenProblem,
      error:
        transportTokenProblem === 'TRANSPORT_TOKEN_NOT_ASCII'
          ? `${MARKET_DATA_TRANSPORT_TOKEN_ENV} contains non-ASCII or control characters; an HTTP Authorization header cannot carry them, so no request could ever authenticate. Re-enter the value as plain ASCII. The supplied value is not echoed.`
          : `${MARKET_DATA_TRANSPORT_TOKEN_ENV} contains whitespace (leading, trailing or interior); whitespace is not part of the credential and is not trimmed at request time, so no request could match it. Re-enter the value without it. The supplied value is not echoed.`,
    };
  }

  // 6. Resolve Dhan provider configuration (SecretRef pointers only).
  const cfgResolution = resolveDhanProviderConfig(env, now());
  if (!cfgResolution.ok) {
    if (cfgResolution.failure.code === 'PRODUCTION_NOT_AUTHORIZED') {
      return {
        ok: false,
        phase: 'validate',
        code: 'PRODUCTION_NOT_AUTHORIZED',
        error: cfgResolution.failure.message,
      };
    }
    if (cfgResolution.failure.code === 'CONFIGURATION_INCOMPLETE') {
      return {
        ok: false,
        phase: 'configure',
        code: 'CONFIGURATION_INCOMPLETE',
        error: cfgResolution.failure.message,
      };
    }
    // CREDENTIALS_UNAVAILABLE and CREDENTIALS_EXPIRED are valid pre-access / expired
    // states: the local daemon starts on loopback, reports honest health, and fails
    // closed per quote/historical call with the typed DhanFailureCode.
  }

  // 7. Compose approved IPD-internal vault resolver, transport, registry & service.
  let securityMaster: SecurityMaster;
  let instrumentRegistry: DhanInstrumentRegistry;
  try {
    securityMaster = options.securityMaster ?? getGovernedBroadSecurityMaster();
    instrumentRegistry =
      options.instrumentRegistry ?? loadGovernedP7InstrumentRegistry(options.p7ManifestPath);
  } catch {
    return {
      ok: false,
      phase: 'configure',
      code: 'CONFIGURATION_INCOMPLETE',
      error: 'Failed to initialize governed SecurityMaster or P7 instrument registry.',
    };
  }

  // The selector chooses the backend; an explicitly injected backend is a test seam and wins.
  const resolver =
    options.credentialResolver ??
    new LocalHostVaultDhanCredentialResolver({
      backend: options.vaultBackend ?? createVaultBackendForSelector(vaultBackendSelector, options),
      now,
      env,
    });

  // W-03: AWAIT the probe. The synchronous `describeBackendReadiness()` cannot be trusted here:
  // for a backend that needs a probe it reports "not ready" until one has run, so a provisioned
  // host would silently start with vendor egress disabled and readiness misreported. The egress
  // decision below reads this awaited verdict only, and the verdict stays fail-closed.
  const vaultReadiness: LocalHostVaultBackendReadiness = await resolver.probeBackendReadiness();

  const credentialReadinessCode: DhanCredentialReadinessCode = cfgResolution.ok
    ? 'CONFIGURED'
    : cfgResolution.failure.code === 'CREDENTIALS_EXPIRED'
      ? 'CREDENTIALS_EXPIRED'
      : 'CREDENTIALS_UNAVAILABLE';

  // D-7 state from LOCAL evidence only (E1/E3). No vendor call is made at startup, so this can
  // reach CREDENTIALS_RESOLVED at most and can never report AUTHENTICATED or OPERATIONAL.
  const providerState: DhanProviderState = deriveDhanProviderState({
    config: cfgResolution.config.readiness satisfies DhanConfigObservation,
    vaultReadiness: vaultReadiness.liveResolutionSupported ? 'SUPPORTED' : 'NOT_SUPPORTED',
    credentialsExpired: credentialReadinessCode === 'CREDENTIALS_EXPIRED',
  });

  let providerTransport: DhanHttpTransport;
  let vendorEgressMode: MarketDataDaemonDiagnostics['vendorEgressMode'];
  if (dhanEgressPolicy === 'BLOCKED') {
    // Highest precedence, even over the injected test transport: never opens a vendor socket.
    providerTransport = new PreAccessNoNetworkTransport();
    vendorEgressMode = 'DISABLED_PRE_ACCESS';
  } else if (options.providerTransport !== undefined) {
    providerTransport = options.providerTransport;
    vendorEgressMode = 'SYNTHETIC_INJECTED';
  } else if (vaultReadiness.liveResolutionSupported && cfgResolution.ok) {
    providerTransport = new DhanServerHttpsTransport({
      allowedBaseUrl: cfgResolution.config.baseUrl,
      env,
    });
    vendorEgressMode = 'IPD_SERVER_HTTPS';
  } else {
    providerTransport = new PreAccessNoNetworkTransport();
    vendorEgressMode = 'DISABLED_PRE_ACCESS';
  }

  const apiClient = new DhanApiClient({
    config: cfgResolution.config,
    credentialResolver: resolver,
    transport: providerTransport,
    now: () => now().getTime(),
    ...(options.env !== undefined ? { depthCaptureEnv: options.env } : {}),
  });

  const calendarPath = options.tradingCalendarPath ?? env['IIPS_TRADING_CALENDAR_PATH'];
  // Presence is an explicit opt-in. Blank, unreadable, malformed, mismatched or unbound
  // policy configuration must fail startup, never silently run with policy disabled.
  const policyPath = env['IIPS_QUOTE_RISK_POLICY_PATH'];
  let tradingCalendar: ReturnType<typeof parseTradingCalendar> | undefined;
  let quoteRiskPolicy: { policy: unknown; calendarBytes: Uint8Array } | undefined;
  if (policyPath !== undefined) {
    try {
      if (!policyPath.trim() || !calendarPath || !calendarPath.trim()) throw new Error('INVALID_PATH');
      const calendarBytes = readFileSync(calendarPath);
      tradingCalendar = parseTradingCalendar(JSON.parse(calendarBytes.toString('utf8')));
      const policy: unknown = JSON.parse(readFileSync(policyPath, 'utf8'));
      parseQuoteRiskPolicy(policy, calendarBytes, tradingCalendar);
      quoteRiskPolicy = { policy, calendarBytes };
    } catch {
      return {
        ok: false, phase: 'configure', code: 'CONFIGURATION_INCOMPLETE',
        error: 'Quote risk policy or its trading calendar could not be loaded and validated; daemon not started.',
      };
    }
  } else {
    tradingCalendar = calendarPath ? parseTradingCalendar(JSON.parse(readFileSync(calendarPath, 'utf8'))) : undefined;
  }
  // W-23: resolve the state store. Explicit option wins; otherwise the env variable; otherwise
  // a path under IIPS_DATA_DIR; otherwise persistence is off rather than guessed.
  const stateStore = options.stateStore ?? resolveStateStore(env);
  // Reported separately from the store itself: an injected store has no path to report.
  const stateStorePath = resolveStateStorePath(env);

  // W-24: bounded diagnostic ring — oldest eviction, never persisted
  const diagnosticRing = options.diagnosticRing ?? new DhanDiagnosticRing(W24_RING_CAPACITY_IPD);

  const service = new DhanMarketDataService({
    tradingCalendar,
    ...(quoteRiskPolicy !== undefined ? { quoteRiskPolicy } : {}),
    client: apiClient,
    securityMaster,
    instrumentRegistry,
    now,
    stateStore,
    diagnosticRing,
    // W-25: the daemon resolves the operator's own environment, so a threshold override
    // reaches the served `/v1/freshness` and `/v1/diagnostics` without another config path.
    freshnessEnv: env,
  });
  service.start();

  // 8. Create and bind loopback HTTP server with clean rollback on bind failure.
  let server: Server;
  try {
    server = createMarketDataHttpServer({
      service,
      identityService: new DhanIdentityApiService(securityMaster, instrumentRegistry),
      token: transportToken,
      host,
      ...(options.requestTimeoutMs !== undefined ? { requestTimeoutMs: options.requestTimeoutMs } : {}),
      env,
    });
  } catch (err: unknown) {
    service.stop();
    return {
      ok: false,
      phase: 'bind',
      code: 'BIND_FAILED',
      error: err instanceof Error ? err.message : 'Failed to construct market-data HTTP server',
    };
  }

  const listenHost = host === '[::1]' ? '::1' : host;
  try {
    await new Promise<void>((resolveListen, rejectListen) => {
      const onError = (err: Error): void => {
        server.removeListener('listening', onListening);
        rejectListen(err);
      };
      const onListening = (): void => {
        server.removeListener('error', onError);
        resolveListen();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      try {
        server.listen(port, listenHost);
      } catch (syncErr) {
        server.removeListener('error', onError);
        server.removeListener('listening', onListening);
        rejectListen(syncErr instanceof Error ? syncErr : new Error(String(syncErr)));
      }
    });
  } catch (err: unknown) {
    service.stop();
    try {
      server.close();
    } catch {
      // ignore close on unbound server
    }
    const code = (err as NodeJS.ErrnoException | null)?.code;
    return {
      ok: false,
      phase: 'bind',
      code: 'BIND_FAILED',
      error: `Failed to bind market-data HTTP daemon on ${host}:${port}${code ? ` (${code})` : ''}.`,
    };
  }

  const addr = server.address();
  if (!addr || typeof addr === 'string' || !isVerifiedLoopbackBoundAddress((addr as AddressInfo).address)) {
    service.stop();
    await new Promise<void>((r) => server.close(() => r()));
    return {
      ok: false,
      phase: 'bind',
      code: 'NON_LOOPBACK_HOST_REFUSED',
      error: 'Bound socket address failed post-listen loopback verification; closed immediately.',
    };
  }

  const addressInfo = addr as AddressInfo;
  const formattedHost = addressInfo.family === 'IPv6' ? '[::1]' : '127.0.0.1';
  const diagnostics: MarketDataDaemonDiagnostics = {
    status: 'LISTENING',
    host,
    boundAddress: addressInfo.address,
    port: addressInfo.port,
    baseUrl: `http://${formattedHost}:${addressInfo.port}`,
    providerReadiness: cfgResolution.config.readiness,
    vaultBackendSelector,
    vaultBackendId: sanitizeVaultBackendId(vaultReadiness.backendId),
    vaultBackendReadiness: vaultReadiness.liveResolutionSupported ? 'READY' : 'NOT_READY',
    vaultBackendReadinessDetail: sanitizeReadinessDetail(vaultReadiness, options.vaultCarrierDirectory),
    liveCredentialResolutionSupported: vaultReadiness.liveResolutionSupported,
    credentialReadinessCode,
    providerState,
    vendorEgressMode,
    dhanEgressPolicy,
    qualifiedMappingsLoaded: instrumentRegistry.list().length,
    liveProviderConnectivity: 'NOT_CHECKED_PRE_ACCESS',
    providerQualification: 'SYNTHETIC_ONLY_NOT_LIVE_QUALIFIED',
    statePersistence: {
      enabled: stateStorePath !== null,
      // The path is operator-supplied configuration, not a secret and not a credential
      // location; it is reported so the operator can go and look at the file.
      path: stateStorePath,
      restore: service.getStateRestoreReport(),
    },
  };

  const shutdownTimeoutMs = options.shutdownTimeoutMs ?? DEFAULT_DAEMON_SHUTDOWN_TIMEOUT_MS;
  let shutdownPromise: Promise<void> | null = null;
  /** W-23: the outcome of the shutdown save, surfaced through the handle. */
  let lastPersistOutcome: DhanStateSaveOutcome | null = null;

  const shutdown = (): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = new Promise<void>((resolveShutdown) => {
      // W-23: persist BEFORE stopping, while the cache and recorder still hold this process's
      // observations. A save failure is recorded and reported, never allowed to block shutdown.
      const persisted = service.persistRetainedState();
      lastPersistOutcome = persisted.outcome;
      service.stop();
      if (providerTransport instanceof DhanServerHttpsTransport) providerTransport.close();
      if (!server.listening) {
        resolveShutdown();
        return;
      }
      server.closeIdleConnections?.();
      const forceTimer = setTimeout(() => {
        server.closeAllConnections?.();
        resolveShutdown();
      }, shutdownTimeoutMs);
      forceTimer.unref?.();
      server.close(() => {
        clearTimeout(forceTimer);
        resolveShutdown();
      });
    });
    return shutdownPromise;
  };

  return {
    ok: true,
    handle: {
      diagnostics,
      service,
      server,
      shutdown,
      get lastPersistOutcome() {
        return lastPersistOutcome;
      },
    },
    diagnostics,
  };
}

export interface DaemonCliIo {
  writeStderr(line: string): void;
}

/**
 * CLI runner invoked when `dhan_local_daemon.js` is executed directly by Node.
 * Installs graceful SIGINT/SIGTERM handlers and never writes credentials to logs.
 */
export async function runMarketDataDaemonCli(
  options: {
    readonly env?: DhanEnvSource;
    readonly argv?: readonly string[];
    readonly io?: DaemonCliIo;
  } = {}
): Promise<{ readonly exitCode: number; readonly handle?: MarketDataDaemonHandle }> {
  const io = options.io ?? { writeStderr: (line: string) => console.error(line) };
  const effectiveEnv = options.env ?? process.env;
  const outcome = await startMarketDataDaemon({
    env: effectiveEnv,
    argv: options.argv ?? process.argv.slice(2),
  });

  if (!outcome.ok) {
    io.writeStderr(
      `[ipd-market-data-daemon] startup refused at phase ${outcome.phase} [${outcome.code}]: ${outcome.error}`
    );
    return { exitCode: 1 };
  }

  io.writeStderr(formatDaemonStartupLine(outcome.diagnostics));
  const depthCaptureSummary = describeDepthCaptureConfig(effectiveEnv);
  if (depthCaptureSummary.pathConfigured || depthCaptureSummary.debugEnabled) {
    io.writeStderr(formatDepthCaptureStartupDiagnosticLine(depthCaptureSummary));
  }
  return { exitCode: 0, handle: outcome.handle };
}

const isMain = (): boolean => {
  if (!process.argv[1]) return false;
  return (
    process.argv[1].endsWith('dhan_local_daemon.js') ||
    process.argv[1].endsWith('dhan_local_daemon.ts')
  );
};

if (isMain()) {
  runMarketDataDaemonCli()
    .then((res) => {
      if (res.exitCode !== 0 || !res.handle) {
        process.exit(res.exitCode || 1);
      }
      const activeHandle = res.handle;
      let stopping = false;
      const onSignal = (sig: NodeJS.Signals): void => {
        if (stopping) return;
        stopping = true;
        process.off('SIGINT', onSigInt);
        process.off('SIGTERM', onSigTerm);
        console.error(`[ipd-market-data-daemon] received ${sig}, shutting down cleanly`);
        void activeHandle.shutdown().finally(() => {
          console.error('[ipd-market-data-daemon] stopped');
          process.exit(0);
        });
      };
      const onSigInt = (): void => onSignal('SIGINT');
      const onSigTerm = (): void => onSignal('SIGTERM');
      process.on('SIGINT', onSigInt);
      process.on('SIGTERM', onSigTerm);
    })
    .catch(() => {
      console.error('[ipd-market-data-daemon] startup refused: unexpected internal error');
      process.exit(1);
    });
}
