# W-17 / E4 — Historical wire observation package

**Status: PREPARED, NOT EXECUTED. W-17 remains NOT VENDOR-QUALIFIED.**

This directory holds the execution package for the first W-17 historical wire
observation. Everything here is preparation: the scripts run, self-test and validate
offline, and **no live Dhan historical request has been made**.

---

## 1. Layout

```
evidence/dhan-w17-e4/
├── README.md                                  this runbook
├── request-manifest.json                      merged candidate-window correction (authoritative dates)
├── target-identity.json                       the one instrument identity this observation is scoped to
├── capture-template.json                      DELIBERATELY ABSENT (see §6)
├── scripts/
│   ├── w17-common.mjs                         shared helpers: paths, secret guard, artifact io
│   ├── w17-preflight.mjs                      read-only prerequisite verification
│   ├── w17-execute.mjs                        one governed request (dry run by default)
│   ├── w17-validate.mjs                       offline wire validation + calendar attribution
│   └── w17-selftest.mjs                       offline proof of the whole chain
├── schemas/
│   └── w17-observation-envelope.schema.json   validation contract for observations/*.json
├── preflight/                                 generated preflight records
├── observations/                              generated raw observations
├── validation/                                generated validation results
├── reports/                                   human-readable summaries
└── selftest/                                  generated self-test run (synthetic, offline)
```

---

## 2. Exact commands

All commands are run from the repository root.

```bash
# 0. build first — the daemon runs from dist/, and preflight fails if dist is stale
npm run build

# 1. prove the package works, with no vendor contact at all
node evidence/dhan-w17-e4/scripts/w17-selftest.mjs

# 2. verify prerequisites (read-only; the only network call is loopback GET /v1/health)
node evidence/dhan-w17-e4/scripts/w17-preflight.mjs

# 3. inspect what WOULD be sent — this sends nothing
node evidence/dhan-w17-e4/scripts/w17-execute.mjs

# 4. AUTHORIZED EXECUTION — exactly one historical request
node evidence/dhan-w17-e4/scripts/w17-execute.mjs --execute

# 5. validate the observation (offline)
node evidence/dhan-w17-e4/scripts/w17-validate.mjs --observation evidence/dhan-w17-e4/observations/observation-latest.json
```

### On the Windows host

The daemon is started by the already-prepared managed wrapper, not by hand:

```powershell
# the managed startup script is the only sanctioned way to start the daemon
powershell -ExecutionPolicy Bypass -File .\windows-setup\03-Start-IipsServers.ps1 `
  -IpdRepoRoot 'H:\IIPS\iips-production-market-data'
```

The wrapper injects `IIPS_MARKET_DATA_TRANSPORT_TOKEN` into the daemon child and
verifies the loopback listener and authenticated `/v1/health` before returning. Run
the five Node commands above in the same session so they inherit that token.

Useful flags:

| Script | Flag | Effect |
|---|---|---|
| preflight | `--no-daemon` | skip the loopback probe (fully offline) |
| preflight | `--daemon-host` / `--daemon-port` | non-default loopback endpoint |
| preflight | `--install-root` | where to look for the DPAPI token file (presence only) |
| execute | `--execute` | **authorize** one request |
| execute | `--interval <1m\|5m\|15m\|1h\|1D>` | which interval to observe (default `1D`) |
| execute | `--out <dir>` | override the observation directory |
| validate | `--all` | validate every observation in `observations/` |
| validate | `--json-only` | suppress the human summary |
| all | `--force` | replace an existing artifact at the same stamp |

---

## 3. Preflight checks prepared

Twenty-five checks across the seven required areas.

| Area | IDs | What is verified |
|---|---|---|
| Repository / build | `PF-REPO-01..04` | git root and HEAD, compiled daemon and DTO present, dist not older than src |
| Configuration | `PF-CFG-01..02` | five non-secret Dhan config keys present (names only), non-production posture |
| Credentials / connectivity | `PF-CRED-01..05` | transport bearer **presence**, DPAPI file **presence**, daemon reachable, daemon-reported credential readiness, live egress state |
| Identity / mapping | `PF-ID-00..05` | target identity artifact complete, P7 registry match, unambiguous NSE_EQ listing, ISIN agreement, canonical D114 security id, declared vendor id agrees with registry |
| Calendar | `PF-CAL-01..04` | governed parser accepts the calendar, file agrees with the manifest, NSE coverage vs candidate dates, per-date attribution classification |
| Request model | `PF-REQ-01..06` | daily inclusive→exclusive conversion, string `securityId`, range inside the 1825-day cap, interval vocabulary, non-daily pass-through, provisional status |
| Outputs / evidence | `PF-OUT-01..03` | output dirs ready, existing observations inventoried, `capture-template.json` left absent |
| Raw capture gap | `PF-CAP-01..03` | raw vendor capture availability, required provider change, digest substitute |

**Credential posture.** The preflight never reads, decrypts, prints or writes a
credential. `IIPS_MARKET_DATA_TRANSPORT_TOKEN` is inspected for presence only. The
DPAPI file is tested for existence and never opened. Vendor credential readiness is
taken from the daemon's own `/v1/health` projection.

---

## 4. Execution and validation scripts prepared

**`w17-execute.mjs`** — one request, one artifact.

- Defaults to **dry run**: prints the exact daemon-bound body and exits 0.
- `--execute` performs exactly **one** `POST /v1/historical`. No retry loop, no
  interval sweep. A second attempt is a deliberate second invocation producing its
  own artifact.
- Records: route, daemon URL, interval, authorization flag, `requestsIssued`,
  `retried: false`, the daemon-bound body and its SHA-256, caller from/to, the
  vendor-exclusive bound, daemon HTTP status, content type, duration, receipt
  instant, the response body, its byte length and SHA-256, and a structured outcome.
- Refuses to overwrite an existing artifact without `--force`.
- Every artifact passes a secret guard before it is written.

**`w17-validate.mjs`** — offline, and separates two questions that must not be merged.

*Wire-level validation* (`VL-OUT-*`, `VL-WIRE-*`, `VL-STR-*`): envelope integrity,
outbound identity, requested dates, interval, candle range containment, canonical
interval, strictly increasing starts, OHLCV finiteness and internal consistency,
non-negative prices, and recomputation of the provenance content digest.

*Calendar attribution* (`VL-CAL-*`): each returned date is attributed **from explicit
calendar rows only**. No weekday inference, no coverage extrapolation, no cross-venue
fallback.

Classification: `SUCCESS`, `EMPTY`, `UNAVAILABLE`, `MALFORMED`, `FAILED`,
`NOT_EXECUTED`. A structurally broken `ok:true` envelope is `MALFORMED`, never
`EMPTY` — an empty result is a legitimate answer, a broken one is a contract breach.

---

## 5. Expected evidence outputs

| File | Produced by | Content |
|---|---|---|
| `preflight/preflight-<stamp>.json` | preflight | all checks, resolved identity, calendar assessment, request model, raw-capture gap |
| `preflight/preflight-latest.json` | preflight | same record, overwritten each run |
| `observations/observation-<interval>-<stamp>.json` | execute `--execute` | the observation envelope (§schema) |
| `observations/observation-latest.json` | execute `--execute` | same record, overwritten each run |
| `validation/validation-<obs>-<stamp>.json` | validate | wire verdict, attribution, classification |
| `selftest/selftest-latest.json` | selftest | synthetic offline proof of all classification paths |

A dry run writes **no** observation artifact.

Following the NSE coverage extension to 2026-12-04
(`calendars/ipd-equity-2026.v2026-12-01.5.json`), the expected validation outcome on a
wire-valid response is `classification: SUCCESS` with
`calendarAttribution.status: ATTRIBUTED`, and each date carrying
`attribution: ATTRIBUTED_OPEN_FORWARD_SESSION`.

Attribution being resolved is **not** a qualification. The three candidate dates are
graded forward sessions: they were authored before the sessions occurred, so the
calendar confirms the session was *scheduled*, not that it *traded*.
`confirmsTradedSessions` therefore stays `false` until post-session re-confirmation
against dated NSE reports, and `claimsTradingSessionCompleteness` is always `false`.

The two axes stay independent, and the validator reports both:

| | wire-level | calendar |
|---|---|---|
| pass | `classification: SUCCESS` | `status: ATTRIBUTED` |
| fail | `UNAVAILABLE` / `MALFORMED` / `FAILED` | `UNATTRIBUTED` / `PARTIALLY_ATTRIBUTED` |

A green wire result does not make a date attributable, and an attributable date does
not make the vendor response valid. Verified end-to-end against the real daemon on
2026-12-01: the pre-access wire path returned `UNAVAILABLE` while attribution
independently returned `ATTRIBUTED`.

---

## 6. Decisions already made

| Question | Resolution |
|---|---|
| Execution route | **Managed daemon** `POST /v1/historical`, started through `windows-setup/03-Start-IipsServers.ps1`. No second direct-provider route; no duplicate historical requests. |
| Candidate window | **2026-12-02 … 2026-12-04** caller-inclusive, vendor-exclusive **2026-12-05**, per the merged correction. |
| Attribution | **Resolved.** NSE coverage was extended to 2026-12-04 in `calendars/ipd-equity-2026.v2026-12-01.5.json`, so all three candidate dates now carry explicit OPEN rows and are attributable. They remain forward-graded, so `confirmsTradedSessions` stays false pending post-session re-confirmation. Wire-level validation is still reported separately from calendar attribution, and no trading-session completeness claim is made. |
| `capture-template.json` | **Left absent**, consistent with the merged W-17 record. The envelope schema lives under `schemas/` instead. |

---

## 7. Open prerequisite: raw vendor response capture

The requirement to "capture the raw Dhan response" is **not satisfiable on the
daemon route as it stands**, and this package does not pretend otherwise.

`DhanHistoricalAdapter.fetchDailyCandles` parses and normalizes the vendor body
inside the adapter. The HTTP surface returns only `{ ok, result }` — canonical
candles plus provenance. The verbatim `/v2/charts/historical` payload never crosses
it, and the daemon's status is `502` for every governed failure, with an optional
`vendorHttpStatus` for a named subset of codes. The existing
`IIPS_DHAN_DEPTH_CAPTURE_*` mechanism is quote/depth-specific and deliberately does
not touch the historical path.

What is retained instead, and why it is defensible: the full canonical candle series
(lossless for OHLCV values, timestamps and ordering), the recursion-stable
`provenance.revision.contentDigest` (SHA-256 over the canonical series), the
retrieval instant, and the daemon's status and failure code. The digest makes a later
byte-level capture cross-checkable against this observation.

**Provider change required for true byte-level capture.** An opt-in hook at the
transport seam — `DhanApiClient.executeJsonPost`, scoped to the historical path and
modelled on `dhan_depth_capture.ts` — writing the raw body to an operator-supplied
path. That is provider code and is **out of scope** for this preparation task. It is
reported here for separate approval and is recorded as `PF-CAP-01` = `BLOCKED` on
every preflight run.

---

## 7a. Calendar snapshot resolution

`w17-common.mjs` resolves the calendar to the **highest version present in
`calendars/`** rather than a pinned filename. A pin rots the moment a coverage
extension lands: the preflight would verify an obsolete snapshot while the daemon
loaded a newer one. The resolved path and version are written into every artifact, so
whichever snapshot was used is explicit.

Ordering is lexicographic on the version date, then numeric on the suffix — so
`2026-12-01.5` is newer than `2026-11-27.4`, and a future `.10` sorts after `.5`.

---

## 8. Invariants this package preserves

- No live historical request is made by preflight, dry run, validation or self-test.
- One invocation of `--execute` issues at most one request.
- No credential value is read into any artifact; a secret guard blocks the write.
- No calendar extension, no new calendar version, no inferred eligibility.
- No trading-session completeness claim is ever made from a returned candle count.
- `capture-template.json` stays absent.

**W-17 remains NOT EXECUTED / NOT VENDOR-QUALIFIED.**
