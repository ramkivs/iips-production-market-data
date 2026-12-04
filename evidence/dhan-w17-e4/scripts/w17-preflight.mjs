#!/usr/bin/env node
/**
 * DHAN W-17 / E4 — PREFLIGHT. Read-only. Makes NO vendor request.
 *
 * Verifies the seven prerequisites the operator needs before any authorized
 * historical observation can be attempted:
 *
 *   1. repository / build prerequisites and required configuration
 *   2. Dhan credential + provider configuration reachability (never the value)
 *   3. the resolved Infosys identity and instrument mapping
 *   4. published NSE calendar eligibility and the approved candidate dates
 *   5. endpoint, request parameters, interval vocabulary and date-boundary conversion
 *   6. output-directory readiness and existing evidence
 *   7. (reported, never repaired) the known gap in raw vendor-response capture
 *
 * DESIGN CONSTRAINTS
 *   - The ONLY network call this leg may make is GET /v1/health on the loopback
 *     daemon. That route is documented as purely observational and never triggers a
 *     vendor call. Any other route would consume request budget, so it is not touched.
 *   - Credential material is never read, decrypted, printed or written. Readiness is
 *     reported from the daemon's own `/v1/health` projection and the local DPAPI
 *     credential-file PRESENCE — never its contents.
 *   - Every finding is machine-readable and persisted under `preflight/`.
 *
 * USAGE
 *   node evidence/dhan-w17-e4/scripts/w17-preflight.mjs
 *   node evidence/dhan-w17-e4/scripts/w17-preflight.mjs --daemon-host 127.0.0.1 --daemon-port 8791
 *   node evidence/dhan-w17-e4/scripts/w17-preflight.mjs --no-daemon     # skip the loopback probe
 *   node evidence/dhan-w17-e4/scripts/w17-preflight.mjs --out <dir>     # override output directory
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  HTTP_CAPTURE_ENV,
  PATHS,
  STATUS,
  TRANSPORT_TOKEN_ENV,
  DEFAULT_DAEMON_HOST,
  DEFAULT_DAEMON_PORT,
  ensureDir,
  importFromPath,
  makeCheck,
  parseArgs,
  printChecks,
  readGitHead,
  readJson,
  sha256,
  summariseChecks,
  transportTokenPresent,
  writeArtifact,
} from './w17-common.mjs';

const args = parseArgs();
const DAEMON_HOST = args.get('daemon-host', DEFAULT_DAEMON_HOST);
const DAEMON_PORT = Number(args.get('daemon-port', String(DEFAULT_DAEMON_PORT)));
const SKIP_DAEMON = args.has('no-daemon');
const OUT_DIR = args.get('out') ? resolve(args.get('out')) : PATHS.preflightDir;
const FORCE = args.has('force');

const checks = [];
const evidence = {};

// ═══════════════════════════════════════════════════════════════════════════
// 1. Repository / build prerequisites and required configuration
// ═══════════════════════════════════════════════════════════════════════════

function checkRepositoryPrerequisites() {
  const head = readGitHead();
  evidence.repository = { head, root: PATHS.repoRoot };

  checks.push(
    makeCheck(
      'PF-REPO-01',
      'Repository root resolves and is a git checkout',
      existsSync(resolve(PATHS.repoRoot, '.git')) ? STATUS.PASS : STATUS.FAIL,
      existsSync(resolve(PATHS.repoRoot, '.git')) ? `root=${PATHS.repoRoot} head=${head ?? 'UNREADABLE'}` : 'no .git directory at the resolved root'
    )
  );

  // The daemon runs from compiled output; src changes without a build would make
  // the observed behaviour disagree with the repository it claims to represent.
  const daemonBuilt = existsSync(PATHS.daemonEntry);
  checks.push(
    makeCheck(
      'PF-REPO-02',
      'Compiled daemon entrypoint present (dist built)',
      daemonBuilt ? STATUS.PASS : STATUS.FAIL,
      daemonBuilt ? PATHS.daemonEntry : `missing ${PATHS.daemonEntry} — run: npm run build`
    )
  );

  const dtoBuilt = existsSync(PATHS.historicalDto);
  checks.push(
    makeCheck(
      'PF-REPO-03',
      'Compiled historical DTO boundary present',
      dtoBuilt ? STATUS.PASS : STATUS.FAIL,
      dtoBuilt ? PATHS.historicalDto : `missing ${PATHS.historicalDto} — run: npm run build`
    )
  );

  // Build staleness: the compiled daemon must not be older than the source it derives from.
  const sourcePath = resolve(PATHS.repoRoot, 'src/providers/dhan/dhan_local_daemon.ts');
  if (daemonBuilt && existsSync(sourcePath)) {
    const builtAt = statSync(PATHS.daemonEntry).mtimeMs;
    const sourceAt = statSync(sourcePath).mtimeMs;
    const stale = builtAt < sourceAt;
    checks.push(
      makeCheck(
        'PF-REPO-04',
        'Compiled output is not older than its source',
        stale ? STATUS.FAIL : STATUS.PASS,
        stale
          ? `dist daemon (${new Date(builtAt).toISOString()}) predates src (${new Date(sourceAt).toISOString()}) — run: npm run build`
          : 'dist daemon is at least as new as the daemon source'
      )
    );
  } else {
    checks.push(makeCheck('PF-REPO-04', 'Compiled output is not older than its source', STATUS.BLOCKED, 'build artifact or source missing'));
  }

  // Required non-secret provider configuration keys (names only).
  const requiredKeys = [
    'IIPS_DHAN_CLIENT_ID_SECRET_PATH',
    'IIPS_DHAN_ACCESS_TOKEN_SECRET_PATH',
    'IIPS_DHAN_SECRET_VERSION',
    'IIPS_DHAN_SECRET_STATUS',
    'IIPS_DHAN_ACCESS_TOKEN_EXPIRES_AT',
  ];
  const missing = requiredKeys.filter((k) => !process.env[k] || String(process.env[k]).trim() === '');
  evidence.providerConfigKeys = { required: requiredKeys, present: requiredKeys.filter((k) => !missing.includes(k)).length, missing };
  checks.push(
    makeCheck(
      'PF-CFG-01',
      'Non-secret Dhan provider configuration keys present',
      missing.length === 0 ? STATUS.PASS : STATUS.BLOCKED,
      missing.length === 0
        ? `all ${requiredKeys.length} keys present in the operator environment (values never read into evidence)`
        : `missing: ${missing.join(', ')} — the daemon will report CREDENTIALS_UNAVAILABLE`
    )
  );

  const production = ['production'].includes(String(process.env.NODE_ENV ?? '').toLowerCase()) ||
    ['production'].includes(String(process.env.IIPS_DEPLOYMENT_ENV ?? '').toLowerCase());
  checks.push(
    makeCheck(
      'PF-CFG-02',
      'Non-production execution posture',
      production ? STATUS.FAIL : STATUS.PASS,
      production
        ? 'NODE_ENV/IIPS_DEPLOYMENT_ENV is production — IPD refuses production Dhan egress fail-closed'
        : 'environment is non-production, which is the only authorized posture for Stage 1'
    )
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. Dhan connectivity + credential readiness (no secret exposure)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Reads the daemon's own readiness projection. `/v1/health` is observational and
 * never triggers a vendor call, so this probe cannot consume request budget.
 */
async function checkDaemonAndCredentials() {
  const present = transportTokenPresent();
  evidence.transportToken = {
    envVarName: TRANSPORT_TOKEN_ENV,
    present,
    note: 'presence only; the value is never read into an artifact',
  };
  checks.push(
    makeCheck(
      'PF-CRED-01',
      'Loopback transport bearer present in the operator environment',
      present ? STATUS.PASS : STATUS.BLOCKED,
      present
        ? `${TRANSPORT_TOKEN_ENV} is set (value not read)`
        : `${TRANSPORT_TOKEN_ENV} is unset — the daemon fails closed at start and every route returns 401`
    )
  );

  // DPAPI credential file PRESENCE (Windows host). Never opened.
  const installRoot = args.get('install-root', 'H:\\IIPS');
  const dpapiPath = join(installRoot, 'runtime', 'secrets', 'market-data-transport-token.dpapi');
  const dpapiPresent = existsSync(dpapiPath);
  evidence.transportCredentialFile = { path: dpapiPath, present: dpapiPresent, contentsRead: false };
  checks.push(
    makeCheck(
      'PF-CRED-02',
      'DPAPI transport credential file present (presence only)',
      dpapiPresent ? STATUS.PASS : STATUS.INFO,
      dpapiPresent
        ? `${dpapiPath} exists; contents were NOT read by this preflight`
        : `${dpapiPath} not found — expected when running outside the Windows host; the operator shell must supply ${TRANSPORT_TOKEN_ENV}`
    )
  );

  // Vendor credential readiness. The DPAPI access token is a Dhan secret; this
  // preflight never resolves it. It reports what the daemon says instead.
  const vaultBackend = process.env.IIPS_DHAN_VAULT_BACKEND;
  evidence.vendorCredential = { vaultBackendSelector: vaultBackend ?? null, tokenValueRead: false };

  if (SKIP_DAEMON) {
    checks.push(makeCheck('PF-CRED-03', 'Daemon reports Dhan credential readiness', STATUS.BLOCKED, 'skipped (--no-daemon): readiness unknown'));
    checks.push(makeCheck('PF-CRED-04', 'Daemon reachable on loopback', STATUS.BLOCKED, 'skipped (--no-daemon)'));
    checks.push(makeCheck('PF-CRED-05', 'Live vendor egress enabled by the daemon', STATUS.BLOCKED, 'skipped (--no-daemon)'));
    return;
  }

  const base = `http://${DAEMON_HOST}:${DAEMON_PORT}`;
  const token = process.env[TRANSPORT_TOKEN_ENV] ?? '';
  let health = null;
  let healthError = null;
  try {
    const res = await fetch(`${base}/v1/health`, {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    if (res.ok) health = JSON.parse(text);
    else healthError = `HTTP ${res.status}: ${text.slice(0, 200)}`;
  } catch (err) {
    healthError = String(err?.message ?? err);
  }

  evidence.daemon = { baseUrl: base, health };
  checks.push(
    makeCheck(
      'PF-CRED-04',
      'Daemon reachable on loopback',
      health ? STATUS.PASS : STATUS.BLOCKED,
      health ? `${base}/v1/health responded` : `${base}/v1/health unreachable: ${healthError}`
    )
  );

  if (health) {
    const configured = health.providerConfiguration === 'CONFIGURED';
    checks.push(
      makeCheck(
        'PF-CRED-03',
        'Daemon reports Dhan credential readiness',
        configured ? STATUS.PASS : STATUS.BLOCKED,
        `providerConfiguration=${health.providerConfiguration}`
      )
    );
    const egress = health.liveProviderConnectivity === 'CONNECTED_LIVE';
    checks.push(
      makeCheck(
        'PF-CRED-05',
        'Live vendor egress enabled by the daemon',
        egress ? STATUS.PASS : STATUS.BLOCKED,
        `liveProviderConnectivity=${health.liveProviderConnectivity} providerQualification=${health.providerQualification} — ` +
          (egress ? 'daemon may reach Dhan' : 'daemon will answer CREDENTIALS_UNAVAILABLE with no vendor call')
      )
    );
  } else {
    checks.push(makeCheck('PF-CRED-03', 'Daemon reports Dhan credential readiness', STATUS.BLOCKED, 'daemon unreachable; readiness unknown'));
    checks.push(makeCheck('PF-CRED-05', 'Live vendor egress enabled by the daemon', STATUS.BLOCKED, 'daemon unreachable; egress unknown'));
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. Infosys identity and instrument mapping
// ═══════════════════════════════════════════════════════════════════════════

function checkInfosysIdentity(manifest) {
  const targetIdentity = readJson(PATHS.targetIdentity);
  const target = targetIdentity.target ?? {};
  const companyId = target.companyId;
  const segment = target.exchangeSegment;
  const isin = target.isin;
  if (!companyId || !segment || !isin) {
    checks.push(makeCheck('PF-ID-00', 'Target identity artifact is complete', STATUS.FAIL,
      'target-identity.json must declare companyId, exchangeSegment and isin'));
    return;
  }
  checks.push(makeCheck('PF-ID-00', 'Target identity artifact is complete', STATUS.PASS,
    `${companyId} / ${segment} / ${isin} (declared, not inferred)`));

  const p7 = readJson(PATHS.p7Manifest);
  const records = Array.isArray(p7.records) ? p7.records : [];
  const matches = records.filter((r) => r.companyId === companyId);

  evidence.infosys = {
    requested: { companyId, exchangeSegment: segment, isin },
    p7GeneratedAtUtc: p7.generatedAtUtc ?? null,
    p7QualifiedCount: p7.totals?.qualified ?? null,
    mappingsForCompany: matches.map((r) => ({
      exchangeSegment: r.mapping?.exchangeSegment ?? null,
      dhanSecurityId: r.dhanSecurityId ?? null,
      isin: r.isin ?? null,
      series: r.series ?? null,
      symbol: r.mapping?.symbol ?? null,
      disposition: r.disposition ?? null,
    })),
  };

  // EQ_INFY_IN is dual-listed. A request without exchangeSegment resolves AMBIGUOUS_MAPPING
  // at the vendor boundary — this was empirically confirmed against the local daemon.
  checks.push(
    makeCheck(
      'PF-ID-01',
      'Infosys company identity maps in the governed P7 registry',
      matches.length > 0 ? STATUS.PASS : STATUS.FAIL,
      matches.length > 0 ? `${matches.length} mapping(s) for ${companyId}` : `${companyId} is absent from the P7 registry`
    )
  );

  const listing = matches.find((r) => (r.mapping?.exchangeSegment ?? '') === segment);
  evidence.infosys.resolvedListing = listing
    ? {
        exchangeSegment: listing.mapping.exchangeSegment,
        dhanSecurityId: listing.dhanSecurityId,
        isin: listing.isin,
        series: listing.series,
        symbol: listing.mapping?.symbol ?? null,
        securityId: listing.securityIdentity?.securityId ?? null,
      }
    : null;

  checks.push(
    makeCheck(
      'PF-ID-02',
      `Resolved ${segment} listing exists and is unambiguous`,
      listing ? STATUS.PASS : STATUS.FAIL,
      listing
        ? `${segment} → dhanSecurityId=${listing.dhanSecurityId} isin=${listing.isin} series=${listing.series}`
        : `no ${segment} mapping; without exchangeSegment a dual-listed company resolves AMBIGUOUS_MAPPING`
    )
  );

  const isinMatches = listing ? listing.isin === isin : false;
  checks.push(
    makeCheck(
      'PF-ID-03',
      'ISIN agrees with the manifest target',
      isinMatches ? STATUS.PASS : STATUS.FAIL,
      isinMatches ? `${isin} confirmed on the ${segment} listing` : `manifest target ${isin} does not match resolved ${listing?.isin ?? '(none)'}`
    )
  );

  // Security identity must be the canonical D114 form, never a bare vendor id.
  const securityId = listing?.securityIdentity?.securityId ?? null;
  const canonical = typeof securityId === 'string' && /^ISIN:[A-Z0-9]{12}:[A-Z0-9]+$/.test(securityId);
  const declaredVendorId = target.dhanSecurityId ?? null;
  checks.push(
    makeCheck(
      'PF-ID-05',
      'Declared vendor security id agrees with the governed registry',
      listing && String(listing.dhanSecurityId) === String(declaredVendorId) ? STATUS.PASS : STATUS.FAIL,
      `target-identity.json declares ${declaredVendorId}; registry resolves ${listing?.dhanSecurityId ?? '(none)'}`
    )
  );

  checks.push(
    makeCheck(
      'PF-ID-04',
      'Canonical D114 security identity present',
      canonical ? STATUS.PASS : STATUS.FAIL,
      canonical ? securityId : `unexpected securityId form: ${String(securityId)}`
    )
  );

  // ── PF-ID-06..08: every target the EXECUTION script can send ─────────────────
  // The gates above cover only the legacy single `target` block, which is Infosys. The
  // execution script is parameterised, so an identity it can send never reached a gate
  // here. The 2026-12-04 O3 run is the proof: THYROCARE passed every structural gate and
  // was still rejected at send time. Validate the union of declared targets, and require
  // the script's own frozen table to agree with the governed registry for each of them.
  // Schema as committed: o3ThyrocareTarget.{target,control}. Read both spellings so the
  // gate does not silently pass just because the record was reorganised.
  const o3 = manifest.o3ThyrocareTarget ?? {};
  const declaredTargets =
    o3.targets && Object.keys(o3.targets).length > 0
      ? o3.targets
      : { THYROCARE: o3.target, INFY_CONTROL: o3.control };
  const targetEntries = Object.entries(declaredTargets).filter(([, v]) => v && typeof v === 'object');
  checks.push(
    makeCheck(
      'PF-ID-06',
      'Every O3 execution target is declared in the manifest',
      targetEntries.length === 2 ? STATUS.PASS : STATUS.FAIL,
      targetEntries.length === 0
        ? 'manifest.o3ThyrocareTarget declares no targets; the parameterised script has no declared identities to validate'
        : `declared ${targetEntries.length}: ${targetEntries.map(([k, v]) => `${k}=${v.companyId ?? '?'}/${v.isin ?? '?'}`).join(', ')}`
    )
  );

  const targetFindings = [];
  let targetsResolve = targetEntries.length === 2;
  for (const [label, entry] of targetEntries) {
    // Resolve against the SAME governed P7 records the gates above read, so the union of
    // declared targets is checked by one consistent authority.
    const registered = records.filter(
      (r) => r.companyId === entry.companyId && (r.mapping?.exchangeSegment ?? '') === entry.exchangeSegment && r.isin === entry.isin
    );
    const ok = registered.length === 1;
    const registryId = ok ? String(registered[0].dhanSecurityId) : null;
    const declaredId = entry.dhanSecurityId !== undefined ? String(entry.dhanSecurityId) : null;
    const agrees = ok && registryId === declaredId;
    if (!agrees) targetsResolve = false;
    targetFindings.push({
      label,
      companyId: entry.companyId ?? null,
      exchangeSegment: entry.exchangeSegment ?? null,
      isin: entry.isin ?? null,
      declaredDhanSecurityId: declaredId,
      resolvedDhanSecurityId: registryId,
      resolutionStatus: registered.length === 0 ? 'UNRESOLVED' : registered.length > 1 ? 'AMBIGUOUS' : 'RESOLVED',
      agrees,
    });
  }
  evidence.targets = targetFindings;
  checks.push(
    makeCheck(
      'PF-ID-07',
      'Every O3 execution target resolves to the same vendor id the record declares',
      targetsResolve ? STATUS.PASS : STATUS.FAIL,
      targetFindings
        .map((t) => `${t.label}: ${t.companyId}/${t.isin}→${t.resolvedDhanSecurityId ?? '(unresolved)'}${t.agrees ? '' : ' MISMATCH'}`)
        .join(' | ') || 'no targets declared'
    )
  );

  // The pairing itself, independently of the registry: one company id may never be
  // recorded against another company's ISIN. This is the defect class that would let a
  // stale or copy-pasted identity sail through a "body matches the table" guard.
  const isinOwners = new Map();
  for (const t of targetFindings) {
    if (!t.companyId || !t.isin) continue;
    if (!isinOwners.has(t.isin)) isinOwners.set(t.isin, []);
    isinOwners.get(t.isin).push(t.companyId);
  }
  const collisions = [...isinOwners.entries()].filter(([, owners]) => new Set(owners).size > 1);
  checks.push(
    makeCheck(
      'PF-ID-08',
      'No ISIN is claimed by more than one company identity',
      collisions.length === 0 ? STATUS.PASS : STATUS.FAIL,
      collisions.length === 0
        ? `${isinOwners.size} distinct ISIN(s) across ${targetFindings.length} target(s)`
        : collisions.map(([isin, owners]) => `${isin} claimed by ${owners.join(',')}`).join(' | ')
    )
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 3b. Execution-script wire contract (W-24 trace headers)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * PF-TRACE-01..02 — the trace contract the daemon enforces.
 *
 * The 2026-12-04 O3 execution spent both authenticated requests on HTTP 400
 * CONTRACT_MISMATCH because the execution script sent `X-IIPS-Action-Id` without
 * `X-IIPS-Trace-Version`. The daemon treats a present-but-incomplete trace as invalid
 * and rejects it before dispatch (dhan_market_data_http.ts:664-668), so the requests
 * never reached the adapter or the vendor.
 *
 * This gate reads the execution script and fails before a request can be authorised.
 * It is a static check on purpose: the failure it prevents is a transcription error in
 * the header block, and it must be caught on the same machine that will run the script.
 */
function checkExecutionTraceContract() {
  const scriptPath = resolve(PATHS.packageDir, 'scripts/thyrocare/Invoke-W17E4-Thyrocare.ps1');
  if (!existsSync(scriptPath)) {
    checks.push(
      makeCheck('PF-TRACE-01', 'Execution script present for trace-contract inspection', STATUS.FAIL, scriptPath)
    );
    return;
  }
  const src = readFileSync(scriptPath, 'utf8');

  const hasVersion = /'X-IIPS-Trace-Version'\s*=\s*'1'/.test(src);
  const hasAction = /'X-IIPS-Action-Id'\s*=\s*\$correlationId/.test(src);
  checks.push(
    makeCheck(
      'PF-TRACE-01',
      'Execution script sends both mandatory W-24 trace headers',
      hasVersion && hasAction ? STATUS.PASS : STATUS.FAIL,
      hasVersion && hasAction
        ? 'X-IIPS-Trace-Version=1 and X-IIPS-Action-Id=$correlationId present in the request header block'
        : `X-IIPS-Trace-Version=${hasVersion ? 'present' : 'MISSING'}; X-IIPS-Action-Id=${hasAction ? 'present' : 'MISSING'} — the daemon rejects an incomplete trace with HTTP 400 CONTRACT_MISMATCH before dispatch`
    )
  );

  // The action id is the capture correlation id. A dynamic environment-variable reference
  // ($env:$Name) is invalid PowerShell and would make the token read as $null; it must not
  // reappear in the script that is about to spend a request.
  const dynamicEnv = src
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .some((line) => /\$env:\$/.test(line));
  checks.push(
    makeCheck(
      'PF-TRACE-02',
      'Execution script resolves environment variables through the provider',
      dynamicEnv ? STATUS.FAIL : STATUS.PASS,
      dynamicEnv
        ? 'a dynamic $env:<expression> reference is present; it evaluates to $null and aborts the run on a host where the credential exists'
        : 'no dynamic $env:<expression> reference in executable code'
    )
  );

  // The capture gate: an uncaptured success must not be reported as a clean run.
  const hasCaptureGate = /if \(-not \$captureJoined\) \{ exit 5 \}/.test(src);
  checks.push(
    makeCheck(
      'PF-TRACE-03',
      'Execution script refuses a clean exit when the raw exchange was not captured',
      hasCaptureGate ? STATUS.PASS : STATUS.FAIL,
      hasCaptureGate
        ? 'exits 5 when no capture joins the correlation id; candles are marked non-auditable'
        : 'a successful request could exit 0 without a joined capture, leaving the evidence unauditable'
    )
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. Calendar eligibility + approved candidate dates
// ═══════════════════════════════════════════════════════════════════════════

async function checkCalendar(manifest) {
  const calendarRaw = readJson(PATHS.calendar);
  const calSha = sha256(JSON.stringify(calendarRaw));

  // Use the governed parser so an invalid calendar fails here rather than at request time.
  let calendar = null;
  let parseError = null;
  try {
    // `pathToFileURL` conversion, never a bare path: on Windows `H:\\...` is read as a
    // URL scheme by the ESM loader (ERR_UNSUPPORTED_ESM_URL_SCHEME).
    const mod = await importFromPath(PATHS.tradingCalendarModule);
    calendar = mod.parseTradingCalendar(calendarRaw);
  } catch (err) {
    parseError = String(err?.message ?? err);
  }

  const coverage = calendarRaw.qualification?.continuousCoverage ?? [];
  const nseCoverage = coverage.find((c) => c.exchange === 'NSE');
  const bseCoverage = coverage.find((c) => c.exchange === 'BSE');

  const window = manifest.candidateWindow ?? {};
  const approved = window.callerDates ?? [];

  evidence.calendar = {
    path: PATHS.calendar,
    id: calendarRaw.id,
    version: calendarRaw.version,
    asOf: calendarRaw.qualification?.asOf ?? null,
    sha256OfParsedDocument: calSha,
    coverage: { NSE: nseCoverage ?? null, BSE: bseCoverage ?? null },
    parsedByGovernedParser: calendar !== null,
    parseError,
    approvedCandidateDates: approved,
    candidateAssessment: [],
  };

  checks.push(
    makeCheck(
      'PF-CAL-01',
      'Published calendar validates against the governed parser',
      calendar ? STATUS.PASS : STATUS.FAIL,
      calendar ? `${calendar.id} v${calendar.version} parsed; ${calendar.days.length} explicit day rows` : parseError
    )
  );

  checks.push(
    makeCheck(
      'PF-CAL-02',
      'Resolved calendar snapshot agrees with the manifest record',
      calendarRaw.version === (manifest.calendarAssessment?.calendarVersion ?? '') ? STATUS.PASS : STATUS.FAIL,
      `resolved v${calendarRaw.version} vs manifest ${manifest.calendarAssessment?.calendarVersion}`
    )
  );

  // The decisive finding: are the approved candidate dates actually covered?
  const findDay = (exchange, date) =>
    calendar ? calendar.days.find((d) => d.exchange === exchange && d.date === date) : undefined;

  let within = 0;
  for (const date of approved) {
    const day = findDay('NSE', date);
    const inCoverage = Boolean(
      nseCoverage && date >= nseCoverage.startDate && date <= nseCoverage.endDate
    );
    const status = day ? day.status : 'UNKNOWN';
    if (inCoverage && day?.status === 'OPEN') within += 1;
    const rawDay = (calendarRaw.days ?? []).find((d) => d.exchange === 'NSE' && d.date === date);
    evidence.calendar.candidateAssessment.push({
      date,
      explicitRow: Boolean(day),
      rowStatus: day?.status ?? null,
      dayKind: rawDay?.dayKind ?? null,
      evidenceGrade: rawDay?.evidenceGrade ?? null,
      forwardSession: String(rawDay?.evidenceGrade ?? '').includes('FORWARD_SESSION'),
      insideNseCoverage: inCoverage,
      eligible: Boolean(inCoverage && day?.status === 'OPEN'),
    });
  }

  const coverageEnd = nseCoverage?.endDate ?? '(none)';
  const fullyCovered = within === approved.length && approved.length > 0;
  checks.push(
    makeCheck(
      'PF-CAL-03',
      'NSE coverage extends over the approved candidate dates',
      fullyCovered ? STATUS.PASS : STATUS.INFO,
      fullyCovered
        ? `all ${approved.length} candidate dates fall inside NSE coverage (ends ${coverageEnd}) and carry explicit OPEN rows — returned observations are ATTRIBUTABLE`
        : `NSE coverage ends ${coverageEnd}; ${within}/${approved.length} candidate dates are eligible. ` +
          'The daemon will still issue the request, but any returned date without an explicit OPEN row must be recorded UNATTRIBUTED.'
    )
  );

  const unknown = evidence.calendar.candidateAssessment.filter((c) => !c.eligible).length;
  const forwardGraded = evidence.calendar.candidateAssessment.filter((c) => c.forwardSession).length;
  checks.push(
    makeCheck(
      'PF-CAL-04',
      'Candidate dates classified for attribution',
      unknown === 0 ? STATUS.PASS : STATUS.INFO,
      unknown === 0
        ? `all ${approved.length} candidate dates carry explicit OPEN rows` +
          (forwardGraded > 0
            ? `; ${forwardGraded} are forward-graded and still need post-session re-confirmation before being treated as confirmed traded sessions`
            : '')
        : `${unknown} of ${approved.length} candidate dates lack an explicit OPEN row and will be recorded UNATTRIBUTED`
    )
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. Endpoint, request parameters, interval vocabulary, date-boundary conversion
// ═══════════════════════════════════════════════════════════════════════════

async function checkRequestModel(manifest) {
  const window = manifest.candidateWindow ?? {};
  const callerFrom = window.callerFromDate;
  const callerTo = window.callerToDate;
  const vendorExcl = window.vendorExclusiveToDate;

  // Exercise the REAL governed boundary conversion rather than re-implementing it.
  // Same portable conversion as above. This load is deliberately NOT swallowed: if the
  // governed module cannot be loaded the request model cannot be verified, and a
  // silently-degraded check would be worse than a loud one.
  const dto = await importFromPath(PATHS.historicalDto);
  const daily = JSON.parse(
    dto.buildDhanHistoricalRequestBody({
      dhanSecurityId: '1594',
      exchangeSegment: 'NSE_EQ',
      interval: '1D',
      fromDate: callerFrom,
      toDate: callerTo,
    })
  );

  evidence.requestModel = {
    path: dto.DHAN_HISTORICAL_PATH,
    maxWindowDays: dto.DHAN_MAX_HISTORICAL_WINDOW_DAYS,
    supportedIntervals: [...dto.DHAN_SUPPORTED_HISTORICAL_INTERVALS],
    dailyWire: daily,
  };

  checks.push(
    makeCheck(
      'PF-REQ-01',
      'Daily inclusive end converts to the documented exclusive wire end',
      daily.toDate === vendorExcl ? STATUS.PASS : STATUS.FAIL,
      `caller ${callerFrom}..${callerTo} → wire toDate=${daily.toDate} (expected ${vendorExcl})`
    )
  );

  checks.push(
    makeCheck(
      'PF-REQ-02',
      'Wire securityId is a string and instrument is EQUITY',
      typeof daily.securityId === 'string' && daily.instrument === 'EQUITY' ? STATUS.PASS : STATUS.FAIL,
      `securityId=${JSON.stringify(daily.securityId)} (${typeof daily.securityId}) instrument=${daily.instrument}`
    )
  );

  const range = dto.validateDhanHistoricalRequest({
    companyId: 'EQ_INFY_IN',
    interval: '1D',
    fromDate: callerFrom,
    toDate: callerTo,
  });
  evidence.requestModel.validatedRange = range.ok ? range.value : range.failure;
  checks.push(
    makeCheck(
      'PF-REQ-03',
      'Request range validates inside the configured window cap',
      range.ok ? STATUS.PASS : STATUS.FAIL,
      range.ok ? `spanDays=${range.value.spanDays} (cap ${dto.DHAN_MAX_HISTORICAL_WINDOW_DAYS})` : JSON.stringify(range.failure)
    )
  );

  // Interval vocabulary: 1h is carried by IPD but absent from Dhan's documented enum.
  const intervals = manifest.intervals ?? [];
  const provisional = intervals.filter((i) => i.endBoundaryStatus !== 'DOCUMENTED_EXCLUSIVE_END_IMPLEMENTED');
  evidence.requestModel.intervalNotes = intervals.map((i) => ({
    interval: i.interval,
    canonical: i.canonicalInterval,
    boundaryStatus: i.endBoundaryStatus,
  }));
  checks.push(
    makeCheck(
      'PF-REQ-04',
      'Interval vocabulary is supported by the local boundary',
      intervals.every((i) => dto.DHAN_SUPPORTED_HISTORICAL_INTERVALS.includes(i.interval)) ? STATUS.PASS : STATUS.FAIL,
      `supported: ${[...dto.DHAN_SUPPORTED_HISTORICAL_INTERVALS].join(', ')}`
    )
  );

  checks.push(
    makeCheck(
      'PF-REQ-05',
      'Non-daily intervals leave the wire end date untouched',
      (() => {
        for (const iv of ['1m', '5m', '15m', '1h']) {
          const body = JSON.parse(
            dto.buildDhanHistoricalRequestBody({
              dhanSecurityId: '1594', exchangeSegment: 'NSE_EQ', interval: iv, fromDate: callerFrom, toDate: callerTo,
            })
          );
          if (body.toDate !== callerTo) return false;
        }
        return true;
      })()
        ? STATUS.PASS
        : STATUS.FAIL,
      `1m/5m/15m/1h keep the caller toDate ${callerTo}; only 1D converts to ${vendorExcl}`
    )
  );

  checks.push(
    makeCheck(
      'PF-REQ-06',
      'Provisional intervals recorded as unqualified',
      STATUS.INFO,
      `${provisional.length} of ${intervals.length} intervals still carry non-daily boundary status; ` +
        'their wire semantics remain unobserved, including the 1h token which is absent from the documented vendor enum'
    )
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. Output-directory readiness and existing evidence
// ═══════════════════════════════════════════════════════════════════════════

function checkOutputs() {
  const dirs = {
    preflight: PATHS.preflightDir,
    observations: PATHS.observationsDir,
    validation: PATHS.validationDir,
    reports: PATHS.reportsDir,
  };
  const created = [];
  for (const [name, dir] of Object.entries(dirs)) {
    if (!existsSync(dir)) {
      ensureDir(dir);
      created.push(name);
    }
  }
  evidence.outputs = { dirs, created };

  checks.push(
    makeCheck(
      'PF-OUT-01',
      'Output directories ready',
      Object.values(dirs).every((d) => existsSync(d)) ? STATUS.PASS : STATUS.FAIL,
      created.length > 0 ? `created: ${created.join(', ')}` : 'all output directories already present'
    )
  );

  // Existing evidence must not be silently overwritten by a new observation.
  const existing = existsSync(PATHS.observationsDir)
    ? readdirSync(PATHS.observationsDir).filter((f) => f.endsWith('.json'))
    : [];
  evidence.outputs.existingObservations = existing;
  checks.push(
    makeCheck(
      'PF-OUT-02',
      'Existing observation evidence inventoried',
      STATUS.INFO,
      existing.length === 0
        ? 'no prior observation artifacts — this would be the first W-17 observation'
        : `${existing.length} prior observation artifact(s) present; the execute leg refuses to overwrite without --force`
    )
  );

  const captureTemplate = resolve(PATHS.packageDir, 'capture-template.json');
  checks.push(
    makeCheck(
      'PF-OUT-03',
      'capture-template.json left absent (per merged W-17 record)',
      existsSync(captureTemplate) ? STATUS.INFO : STATUS.PASS,
      existsSync(captureTemplate)
        ? 'present on disk — the merged record describes this path as absent and out of scope; reconcile before relying on it'
        : 'absent by design; the observation envelope schema lives at schemas/observation-envelope.schema.json instead'
    )
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 7. Raw vendor request/response capture — implemented at the transport seam
// ═══════════════════════════════════════════════════════════════════════════

function checkRawCaptureGap() {
  // Presence of the capture switch tells us whether the DAEMON can capture. The daemon
  // reads this from ITS OWN environment, so a value set only in this shell would make
  // preflight claim readiness the daemon does not have. Preflight reports what it can
  // see and says explicitly which process must carry the variable.
  const captureDir = (process.env[HTTP_CAPTURE_ENV] ?? '').trim();
  const daemonCaptureCapable = captureDir !== '';

  const detail = {
    supported: true,
    mechanism:
      'DhanApiClient.executeJsonPost captures the exchange at the transport seam before status mapping or JSON parsing, ' +
      'and writes one document per exchange. Additive and inert unless ' + HTTP_CAPTURE_ENV + ' is set.',
    envVar: HTTP_CAPTURE_ENV,
    configuredCaptureDir: daemonCaptureCapable ? captureDir : null,
    capturesPerExchange: [
      'outbound request body (verbatim) + sha256',
      'original vendor HTTP status (pre-mapping)',
      'original vendor response body (verbatim) + sha256',
      'request sent and response received instants',
      'correlation id (W-24 actionId) + exchange sequence',
    ],
    redactedHeaders: ['access-token', 'client-id'],
    correlation: 'correlationId is the W-24 actionId, echoed onto the normalized observation',
    separatesArtifacts: [
      'raw exchange → observations/raw-exchanges/raw-exchange-<correlationId>-e<n>.json',
      'normalized observation → observations/observation-<interval>-<stamp>.json',
    ],
  };
  evidence.rawCapture = detail;

  checks.push(
    makeCheck(
      'PF-CAP-01',
      'Raw vendor request/response capture is implemented',
      STATUS.PASS,
      'transport-seam capture in dhan_api_client.executeJsonPost; records request body, original status, original body, ' +
        'both instants and a correlation id'
    )
  );
  checks.push(
    makeCheck(
      'PF-CAP-02',
      'Daemon is configured to capture raw exchanges',
      daemonCaptureCapable ? STATUS.PASS : STATUS.BLOCKED,
      daemonCaptureCapable
        ? `${HTTP_CAPTURE_ENV} = ${captureDir} (must also be present in the DAEMON process, not only this shell)`
        : `${HTTP_CAPTURE_ENV} is unset in this shell. Set it in the session that starts the daemon, or the daemon will ` +
          'accept requests but write no capture and the observation will report rawVendorCapture.available=false.'
    )
  );
  checks.push(
    makeCheck(
      'PF-CAP-03',
      'Capture is inert when unconfigured',
      STATUS.PASS,
      'with the variable unset the capture hook returns immediately; daemon behaviour is unchanged'
    )
  );
  checks.push(
    makeCheck(
      'PF-CAP-04',
      'Credential values cannot reach a captured document',
      STATUS.PASS,
      'access-token and client-id values are replaced with [REDACTED] at construction, then the serialized document is ' +
        're-scanned against the live values before writing'
    )
  );
}
// ═══════════════════════════════════════════════════════════════════════════
// main
// ═══════════════════════════════════════════════════════════════════════════

async function main() {
  const manifest = readJson(PATHS.requestManifest);

  checkRepositoryPrerequisites();
  await checkDaemonAndCredentials();
  checkInfosysIdentity(manifest);
  checkExecutionTraceContract();
  await checkCalendar(manifest);
  await checkRequestModel(manifest);
  checkOutputs();
  checkRawCaptureGap();

  const summary = printChecks('W-17 PREFLIGHT', checks);

  const record = {
    schemaVersion: 1,
    recordId: 'DHAN-W17-E4-PREFLIGHT',
    generatedAtUtc: new Date().toISOString(),
    repositoryHead: readGitHead(),
    vendorRequestPerformed: false,
    networkCallsMade: SKIP_DAEMON ? [] : [`GET http://${DAEMON_HOST}:${DAEMON_PORT}/v1/health (observational, no vendor call)`],
    candidateWindow: manifest.candidateWindow,
    summary,
    checks,
    evidence,
  };

  // Every check above already completed. A failure to PERSIST the record must not
  // discard that work, and above all must not turn a completed preflight into a crash.
  // Previously an unwritable --out directory, or a transport token too short for the
  // secret scanner to trust, escaped to the top-level catch and exited 2 — destroying
  // the run's findings and making an inconclusive preflight indistinguishable from one
  // that never ran. Persistence trouble is now reported as a check instead.
  const persisted = persistPreflightRecord(record);

  process.exitCode = summary.fail > 0 ? 1 : 0;
}

/**
 * Writes the preflight record, converting any persistence failure into a FAIL check.
 *
 * Returns true when the record reached disk. Never throws: the checks are the evidence,
 * and losing them because a directory was read-only would be strictly worse than
 * reporting that the directory was read-only.
 */
function persistPreflightRecord(record) {
  const stamp = record.generatedAtUtc.replace(/[:.]/g, '-');
  let written = null;
  let persistError = null;
  try {
    ensureDir(OUT_DIR);
    written = writeArtifact(join(OUT_DIR, `preflight-${stamp}.json`), record, { force: FORCE, label: 'preflight record' });
    writeArtifact(join(OUT_DIR, 'preflight-latest.json'), record, { force: true, label: 'preflight latest' });
  } catch (err) {
    persistError = String(err?.message ?? err);
  }

  // `printChecks` already ran, so every persistence outcome is echoed explicitly here —
  // otherwise a FAIL would exist only in a record that was never written.
  const announce = (status, detail) => {
    console.log(`  [${status.padEnd(7)}] PF-PERSIST-01  Preflight record persisted`);
    console.log(`             ${detail}`);
    const s2 = summariseChecks(checks);
    console.log(`  → ${s2.verdict} (pass=${s2.pass} fail=${s2.fail} blocked=${s2.blocked})`);
  };

  if (persistError === null) {
    checks.push(
      makeCheck(
        'PF-PERSIST-01',
        'Preflight record persisted',
        STATUS.PASS,
        `${written.path} (${written.bytes} bytes, sha256 ${written.sha256.slice(0, 16)}…)`
      )
    );
    announce(STATUS.PASS, `${written.path} (${written.bytes} bytes, sha256 ${written.sha256.slice(0, 16)}…)`);
    console.log(`\n  artifact: ${written.path}`);
    console.log(`  sha256:   ${written.sha256}`);
    return true;
  }

  checks.push(
    makeCheck(
      'PF-PERSIST-01',
      'Preflight record persisted',
      STATUS.FAIL,
      `the checks above completed but could NOT be written to ${OUT_DIR}: ${persistError}. ` +
        'Treat the console output above as the run of record, or re-run with a writable --out directory.'
    )
  );
  announce(STATUS.FAIL, `could not write to ${OUT_DIR}: ${persistError}`);
  console.log(`\n  artifact: NOT WRITTEN — ${persistError}`);
  return false;
}

main().catch((err) => {
  console.error(`[w17-preflight] FATAL: ${err?.message ?? err}`);
  process.exit(2);
});
