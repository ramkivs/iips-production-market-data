# W-17 / E4 — Historical wire observation package

**Status: OBSERVED, PARTIALLY VERIFIED. W-17 remains NOT VENDOR-QUALIFIED.**

## Current personal-use status — updated 2026-12-11

The owner's [personal evidence status](../../docs/integration/DHAN-W17-PERSONAL-EVIDENCE-STATUS-2026-12-11.md) records R1, R2-V and the INFY C10 comparison as complete for their specifically accepted scopes. **Live `RISK_TIME` is the only outstanding check in that personal-use scope.** Broader historical and provider-wide claims remain outside it, not silently passed.

## Current R1 status — updated 2026-12-11

**R1 is complete for the bounded INFY / NSE_EQ daily 25–27 November 2026 scope and is not an outstanding gate for that scope.** See the [R1 completion reconciliation](../../docs/integration/DHAN-W17-R1-COMPLETION-RECONCILIATION-2026-12-11.md). The original governance list below is preserved as its 7 December historical state; later evidence and owner acceptance supersede its statement that R1 was unmeasured. Broader claims and other gates retain the limitations described in the reconciliation.

## Historical governance status — accepted and effective 2026-12-07

The Principal accepted the complete corrected W-17 / E4 qualification-governance reconciliation, including all eight decisions in its §7. The accepted, effective governance record is:

- `docs/integration/DHAN-W17-QUALIFICATION-GOVERNANCE-RECONCILIATION-ACCEPTANCE-2026-12-07.md`
- `evidence/dhan-w17-e4/qualification-governance-reconciliation-2026-12-07.json`

The adopted proposal and its pre-acceptance machine twin remain preserved at their `...-PROPOSED-2026-12-07` paths. The reconciliation is **ACCEPTED / EFFECTIVE**, but vendor qualification remains **`NOT_VENDOR_QUALIFIED`** and promotion is withheld. Its original gate list was R1, R2-V, R2-I and broader-window C10; R1 was subsequently completed for the bounded INFY scope as noted above. The remaining gates depend on the broader historical claim and on the separately accepted local limitations. No vendor request or qualification execution is authorized by the original acceptance.

**R2-I offline evidence work (outside the accepted personal scope):** [source reconciliation tracker](corporate-actions/infy-dividend-2024-nse-source/R2-I-OFFLINE-EVIDENCE-TRACKER-2026-12-07.md) and its [machine-readable audit](corporate-actions/infy-dividend-2024-nse-source/OFFLINE-SOURCE-AUDIT-2026-12-07.json) document the unresolved 30/31 May 2024 ZIP discrepancy, original API-response gap and bounded basis/action findings for a broader dividend-adjusted claim. This is not an additional pending task within the accepted personal scope.

> **Current state lives elsewhere.** This runbook describes how to *prepare and run* an
> observation. The actual W-17 E4 execution outcome — attempt 1 (transport failure),
> attempt 2 (HTTP 200, 2 candles), the revalidation result (23 checks: 19 PASS / 0 FAIL /
> 1 BLOCKED → `INCOMPLETE`), the missing raw-capture finding, and the traded-session
> assessment — is recorded in
> `docs/integration/DHAN-W17-E4-EVIDENCE-RECORD-AND-CONSOLIDATED-STATUS-2026-12-02.md`.
>
> The paragraph below describes the package *as originally written* and is retained for
> historical accuracy. No live request was made while producing the package.

This directory holds the execution package for the first W-17 historical wire
observation. Everything here is preparation: the scripts run, self-test and validate
offline, and **no live Dhan historical request has been made**.

---

## 1. Layout

```
evidence/dhan-w17-e4/
├── README.md                                  this runbook
├── request-manifest.json                      candidate-window PLANNING record (w17-execute.mjs); see crossReference for attempt 3
├── attempt3-acceptance-2026-12-03.json        attempt-3 acceptance assessment and disposition (authoritative for execution)
├── traded-session-evidence-status-2026-12-03.json  what retained evidence does/does not prove about 26 & 27 Nov trading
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

## 1.1 Which record is authoritative for what

Two records govern W-17 E4 and they answer different questions. Do not read one as the other.

| Question | Record |
|---|---|
| What was **planned** for `w17-execute.mjs`, and what window is that tool gated on? | `request-manifest.json` — `recordStatus: PLANNING_ONLY_NOT_EXECUTED` |
| What was **executed** on 2026-12-03, and was it accepted? | `attempt3-acceptance-2026-12-03.json` + `docs/integration/DHAN-W17-E4-ATTEMPT3-ACCEPTANCE-AND-DISPOSITION-2026-12-03.md` |
| What is the **current accepted W-17 governance basis** and active evidence gates? | `docs/integration/DHAN-W17-QUALIFICATION-GOVERNANCE-RECONCILIATION-ACCEPTANCE-2026-12-07.md` + `qualification-governance-reconciliation-2026-12-07.json` |

The manifest's `candidateWindow` (`2026-12-02..2026-12-04` → vendor-exclusive `2026-12-05`) is
**correct for its own tool** and is hard-asserted by `EX-GATE-04` (`w17-execute.mjs:138-142`).
Historical attempt 3 used `scripts/attempt3/Invoke-W17E4-Attempt3.ps1`, which pins
`2026-11-26..2026-11-27` → vendor-exclusive `2026-11-28` in a frozen hashtable and has no
`EX-GATE-04`. **The manifest was not rewritten**; an additive `crossReference` block records the
difference in both directions.

**Attempt 3 disposition:** `OBSERVED — WIRE VERIFIED — PARTIALLY QUALIFIED`,
`VL-RAW-01` **CLOSED**, qualification **`NOT_VENDOR_QUALIFIED`** (2 of 3 conditions met; the
traded-session condition is still open).

---

### 1.2 Open evidence question — one command

`C11` (are 26 and 27 November 2026 confirmed **traded**?) is still `NOT_MET`. A read-only
script re-checks the capture digests and fetches the two official NSE bhavcopy files:

```powershell
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-Attempt3Evidence.ps1
```

Issues **no Dhan request**, writes nothing. `-NoNse` skips the network part.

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
#    Raw capture happens in the DAEMON, so the capture variable must be set in the
#    session that started it (see "On the Windows host" below), not just here.
node evidence/dhan-w17-e4/scripts/w17-execute.mjs --execute

# 5. validate the observation (offline; also re-verifies the raw capture digests)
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

**Raw capture must be enabled in the daemon's environment.** The wrapper deliberately
inherits `IIPS_DHAN_*` variables from the launching session rather than setting them
itself, so that a missing operator variable cannot be masked by a stale default. Set it
before starting the servers:

```powershell
$env:IIPS_DHAN_HTTP_CAPTURE_PATH = 'H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\observations\raw-exchanges'
powershell -ExecutionPolicy Bypass -File .\windows-setup\03-Start-IipsServers.ps1 `
  -IpdRepoRoot 'H:\IIPS\iips-production-market-data'
```

If it is set only in the shell that runs `w17-execute.mjs`, the request still works but
nothing is captured: the observation records `rawVendorCapture.available=false` and
validation reports `VL-RAW-01` = `BLOCKED`. `PF-CAP-02` is the preflight check that
tells you which of those two states you are in.

Useful flags:

| Script | Flag | Effect |
|---|---|---|
| preflight | `--no-daemon` | skip the loopback probe (fully offline) |
| preflight | `--daemon-host` / `--daemon-port` | non-default loopback endpoint |
| preflight | `--install-root` | where to look for the DPAPI token file (presence only) |
| execute | `--execute` | **authorize** one request |
| execute | `--interval <1m\|5m\|15m\|1h\|1D>` | which interval to observe (default `1D`) |
| execute | `--out <dir>` | override the observation directory |
| execute | `--capture-dir <dir>` | where to READ the daemon's raw exchange captures from (default `observations/raw-exchanges`) |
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
| `observations/observation-<interval>-<stamp>.json` | execute `--execute` | the observation envelope (§schema), now carrying `correlationId` and `rawVendorCapture` |
| `observations/observation-latest.json` | execute `--execute` | same record, overwritten each run |
| `observations/raw-exchanges/raw-exchange-<correlationId>-e<n>.json` | **daemon** (transport seam) | the RAW vendor exchange: request body, original status, original body, both instants, correlation id, digests |
| `validation/validation-<obs>-<stamp>.json` | validate | wire verdict, attribution, **classification + semanticStatus + overallStatus**, and `rawVendorEvidence` with recomputed digests |
| `selftest/selftest-latest.json` | selftest | synthetic offline proof of all classification paths |

A dry run writes **no** observation artifact and produces **no** raw exchange.

The raw exchange is written by the *daemon*, not by the execute leg — that is the point
of capturing at the transport seam. If `IIPS_DHAN_HTTP_CAPTURE_PATH` was unset when the
daemon started, no raw exchange exists and both artifacts independently say so rather
than substituting the daemon's canonical body for the vendor's.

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

### Wire classification is not a data-quality verdict

`classification` answers only *what the wire did*. It is **not** approval of the values:

| Field | Answers | Values |
|---|---|---|
| `classification` | what did the wire do? | `SUCCESS` · `EMPTY` · `UNAVAILABLE` · `MALFORMED` · `FAILED` · `NOT_EXECUTED` |
| `semanticStatus` | did the returned values survive validation? | `PASS` · `DEGRADED` · `FAIL` · `NOT_APPLICABLE` |
| `overallStatus` | both, in one word that cannot be misread | `PASS` · `DEGRADED` · `FAIL` · `NOT_OBSERVED` · `NOT_EXECUTED` |

`DEGRADED` is the case that motivated the split. A response can be a perfectly well-formed
`SUCCESS` envelope whose candle values violate an OHLCV invariant (`high < open`). Reporting
only `classification: SUCCESS` for that reads as approval of data the checks rejected. Such
a record is now `classification=SUCCESS` **and** `semanticStatus=DEGRADED` **and**
`overallStatus=DEGRADED`, with `semanticFailures: ["VL-STR-05"]` and
`consistentWithClassification: false`. It is never a pass.

An `EMPTY` series is `semanticStatus: NOT_APPLICABLE` — the OHLCV checks run but
`candles.every(...)` over an empty array is vacuously true, and `PASS` would imply values
were validated when none were returned. `EMPTY` itself is a successful observation, so
`overallStatus` is `PASS`, not `NOT_OBSERVED`.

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

## 7. Raw vendor request/response capture — IMPLEMENTED

Earlier revisions of this package recorded raw capture as an unresolved prerequisite
(`PF-CAP-01` = `BLOCKED`) because the daemon returns canonical results only. That gap is
now closed at the transport seam.

### 7.1 Where it happens

`DhanApiClient.executeJsonPost` calls `captureHttpExchange` **before** status mapping,
timeout classification and JSON parsing. Capturing later would record IPD's
interpretation rather than the vendor's answer, and a non-JSON body — often the most
valuable evidence — is destroyed by parsing.

Both paths are captured: a received response, and a transport failure (where the request
crossed the wire but no response came back). A transport failure document is what makes
the *absence* of a response provable instead of merely asserted.

### 7.2 What is recorded

| Field | Meaning |
|---|---|
| `request.body` (+ `bodyBytes`, `bodySha256`) | The exact outbound request body |
| `request.headers` | Headers as sent, credential VALUES redacted |
| `request.sentAtUtc` / `response.receivedAtUtc` | Both exchange instants |
| `response.httpStatus` | The **original** Dhan status, before any IPD mapping |
| `response.bodyText` (+ `bodyBytes`, `bodySha256`) | The **original** body, before normalization |
| `response.parseableJson` | Whether it parsed — `false` is evidence, not a capture failure |
| `correlationId` | Join key to the normalized observation |
| `exchangeSequence` | Total order over exchanges; makes file names unique |

### 7.3 Correlation

The execute leg generates a lowercase UUIDv4 and sends it as the W-24
`X-IIPS-Action-Id`. The daemon adopts it as the correlation id on the capture, and the
historical adapter echoes it onto the normalized result. One identifier therefore spans
execute → capture → observation → validation.

`exchangeSequence` matters because **one correlation id can cover more than one
exchange**: a 401 rejection and the single D-2 bounded retry that follows it share an
actionId. Without a discriminator the retry would overwrite the rejection, silently
destroying the most diagnostically useful exchange of the pair. Verified by test.

### 7.3a Diagnostic packages: why a successful exchange was not captured

Observed on the W-17 E4 completed-session diagnostic (attempt 2, correlation
`4c982ae1-3bd0-4a0d-a6e5-4f7c15ea1dd9`): the request returned HTTP 200 with two candles,
but no raw capture exists for that correlation id. The only capture present,
`raw-exchange-47763905-...-e1.json`, belongs to the **earlier** `2026-12-02..04` request
that returned HTTP 400 / DH-907. It is not evidence for attempt 2 and must never be
presented as such.

**Why.** Capture is armed by `IIPS_DHAN_HTTP_CAPTURE_PATH` in the *daemon's* own
environment, not the execute leg's. `w17-execute.mjs` sets `process.env` for **itself** —
which matters only because it also reads the capture directory back afterwards. A daemon
started without that variable in effect accepts requests normally and writes **nothing**;
the capability is inert by design and never fails a call. The preflight says so explicitly
(`PF-CAP-02`): *"must also be present in the DAEMON process, not only this shell"*.

**This is not a code defect.** The correlation path is sound: the execute leg generates a
UUIDv4 and sends it as `X-IIPS-Action-Id`; the daemon adopts it as the capture
`correlationId`; the historical adapter echoes it onto the observation. `correlateRawExchanges()`
joins on exactly that id, and `VL-RAW-01` correctly reports `BLOCKED` when nothing matches
rather than substituting an unrelated capture. No correction was made, and none is
warranted — the missing artifact is an **operational** omission at daemon start, not a
fault in the capture or correlation path.

**Consequence for the record.** Attempt 2's wire evidence is verified only at the level of
the *daemon's normalized response*, not the vendor's literal bytes. `VL-RAW-01` therefore
stays `BLOCKED`, and the record reports `INCOMPLETE` rather than any kind of pass.

### 7.4 Separation and digests

The raw exchange and the normalized observation stay **separately identifiable
artifacts**:

- raw → `observations/raw-exchanges/raw-exchange-<correlationId>-e<n>.json`
- normalized → `observations/observation-<interval>-<stamp>.json`

Each carries its own metadata and SHA-256. The validate leg re-reads the capture from
disk and **recomputes** both body digests rather than trusting the observation's own
summary — a record that merely asserted `captured: true` would prove nothing. A
re-normalization test confirms the captured body alone is sufficient to reproduce the
canonical candles exactly.

### 7.5 Security

`access-token` and `client-id` values are replaced with `[REDACTED]` at document
construction, so a captured document is safe to hold in memory. Header names are
retained so a reviewer can see the credential was attached and redacted. The client
additionally re-scans the serialized document before writing and drops it if any live
credential value appears — so a future header added without being listed cannot leak.

### 7.6 Failure posture

Capture is diagnostic and can never change a call's outcome. Write failures are counted
in `getHttpCaptureSummary().captureErrors` and swallowed; a test uses an unwritable
destination to prove a successful vendor call still succeeds.

### 7.7 Why this required a provider-code change

This is the change section 7 previously described as out of scope, now made deliberately
and reported as such. It is additive and inert by default: with
`IIPS_DHAN_HTTP_CAPTURE_PATH` unset, `captureHttpExchange` returns immediately and the
daemon behaves exactly as before.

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

## 7b. Exit codes, and why persistence never crashes a run

Exit codes are part of the contract:

| Code | Meaning |
|---|---|
| 0 | ran to completion, nothing failed |
| 1 | ran to completion, a check failed |
| 2 | the run itself threw and its findings were lost |

A completed preflight must **never** exit 2. Two persistence failures used to do exactly
that, discarding every check the run had already computed:

1. **A transport token shorter than 8 characters.** `assertNoSecretMaterial` refuses to
   scan for a token too short to match reliably, so it throws rather than silently
   passing. Correct refusal, wrong blast radius: the whole run died.
2. **An `--out` directory that cannot be created** (read-only, or a regular file in the
   way).

Both now surface as `PF-PERSIST-01` = `FAIL` alongside the surviving checks, and the run
exits 0 or 1. The console output is explicitly named as the run of record when the
artifact cannot be written, so a lost artifact is never mistaken for a clean run.

`ST-PF-PERSIST-01/02/03` in the self-test cover both scenarios plus the case where the
failure goes unreported.

---

## 7c. Cross-platform module loading

`import()` takes URL specifiers, not filesystem paths. On POSIX an absolute path like
`/repo/dist/x.js` is quietly accepted as a relative URL, so the distinction is invisible.
On Windows the same call receives `H:\IIPS\dist\x.js`, whose `H:` is parsed as a URL
scheme, and the loader refuses it:

```
ERR_UNSUPPORTED_ESM_URL_SCHEME: Only URLs with a scheme in: file, data, and node are
supported by the default ESM loader. On Windows, absolute paths must be valid file://
URLs. Received protocol 'h:'
```

Every filesystem module load therefore goes through `importFromPath()` in
`w17-common.mjs`, which applies `pathToFileURL()` — the documented conversion. It is
correct on both platforms (`/a/b` → `file:///a/b`, `H:\a` → `file:///H:/a`) and
percent-encodes spaces and non-ASCII characters in the checkout path.

Two consequences were worth noting when this was fixed:

- The `historicalDto` load was **not** inside a `try`, so a drive-letter rejection
  escaped to the top-level catch and exited 2 — the same exit code investigated in §7b,
  by a completely different route.
- The `tradingCalendarModule` load **was** inside a `try`, so on Windows the failure was
  swallowed and surfaced as `PF-CAL-01 = FAIL` with the ESM message as its detail. It
  looked like an invalid calendar; it was actually an unloadable module. Only the
  primary crash was reported, but both were broken.

`ST-PF-01` and `ST-PF-PERSIST-01/02/03` all failed on Windows because every one of them
shells out to the preflight script.

---

## 8. Invariants this package preserves

- No live historical request is made by preflight, dry run, validation or self-test.
- One invocation of `--execute` issues at most one request.
- No credential value is read into any artifact; a secret guard blocks the write.
- No calendar extension, no new calendar version, no inferred eligibility.
- No trading-session completeness claim is ever made from a returned candle count.
- `capture-template.json` stays absent.

**W-17 remains NOT EXECUTED / NOT VENDOR-QUALIFIED.**
