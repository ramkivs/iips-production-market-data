# DHAN W-17 / E4 — Qualification Governance Reconciliation (PROPOSED)

**Recorded for review:** 2026-12-07
**Status:** **PROPOSED — NOT EFFECTIVE UNTIL ACCEPTED BY THE SOLE PRINCIPAL / PRODUCT OWNER / PROGRAM AUTHORITY**
**Proposed machine-readable twin:** `evidence/dhan-w17-e4/qualification-governance-reconciliation-proposed-2026-12-07.json`
**Current qualification:** **`NOT_VENDOR_QUALIFIED` — preserved**
**Vendor activity for this proposal:** **none**
**Historical evidence altered:** **none**

> This is an additive governance proposal, not an effective decision. It does not amend, delete, or re-grade any execution, acceptance, planning, or scope record. Its proposed precedence and requirement dispositions take effect only after explicit acceptance by the authority identified above.

## 1. Purpose and decision requested

W-17 now has successful INFY daily observations, verified raw captures, and independent exchange corroboration for the two requested sessions. The repository nevertheless has no single current-state record that reconciles the C9/C10 findings, the C12 qualification finding, the Dec. 5 intraday-scope withdrawal, and the planning manifest's broader closure list.

This proposal asks the Principal to accept one coherent, forward-looking qualification basis while preserving all historical records. It proposes:

1. formally recognize C10a as an **accepted provider limitation**;
2. retain C10b as **OPEN**, with specific evidence tests below;
3. preserve the old interval findings in historical C10/C12 records, but treat intraday qualification as **withdrawn from the active obligation** for the declared daily-only deployment;
4. scope any eventual qualification claim to a named provider route, instrument/listing, interval, and demonstrated windows—not to Dhan provider-wide capability;
5. reclassify observation of the vendor's maximum historical request span as W-18/depth work, not an E4 qualification gate, superseding that item in the planning-only closure list if accepted; and
6. retain `NOT_VENDOR_QUALIFIED` until all active substantive gates in §4 are met and an authoritative acceptance is issued.

## 2. Existing governing artifacts and authority

| Artifact | Present authority / use | What this proposal does to it |
|---|---|---|
| `docs/integration/DHAN-W17-E4-ATTEMPT3-ACCEPTANCE-AND-DISPOSITION-2026-12-03.md` and `evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json` | Authoritative Dec. 3 attempt-3 assessment and disposition; supersedes the Dec. 2 disposition, not its history. Records C1–C12, three attempt-level conditions, C10 partial status, C11 status and `NOT_VENDOR_QUALIFIED`. | Preserved byte-for-byte. Its C12 reasons remain historical findings as of that assessment. Later additive records govern forward scope. |
| `evidence/dhan-w17-e4-diagnostic-attempt3-r3/observations/observation-1D-2026-12-04T20-52-45-547Z.json`, its raw exchange, and `.../validation/validation-revalidated-2026-12-04T20-53-21-016Z.json` | Actual Dec. 4 INFY request and validation. HTTP 200, two bars, one correlated raw capture, 23 PASS / 0 FAIL / 0 BLOCKED. These satisfy the wire/capture evidence axis for that bounded observation. `repositoryHead` is `UNRECORDED`. | Preserved. No claim that this observation alone qualifies the vendor or establishes behavior outside INFY/NSE_EQ/1D/Nov. 26–27. |
| `evidence/dhan-w17-e4/nse-post-session-corroboration-2026-12-03.json` and calendar `.6`/`.7` | Official NSE post-session corroboration of INFY/EQ for Nov. 26 and 27, with exact five-field matches; governed calendar grades the rows `DATED_REPORT_ARTIFACT`. | Preserved; meets C11 for those dates only. |
| `docs/integration/DHAN-W17-E4-C9-C10-DAILY-FRESHNESS-AND-COVERAGE-2026-12-03.md` | Technical findings/recommendations: old C9 is not answerable for historical bars; new publication/completeness mechanism; C10 partial and revised acceptance basis; revision and adjustment gaps. | Used as technical basis, subject to the later scope decisions and authority acceptance of this proposal. |
| `docs/integration/DHAN-W17-C12-SCOPE-WITHDRAWAL-2026-12-05.md` and `evidence/dhan-w17-e4/c12-scope-withdrawal-2026-12-05.json` | Principal scope decision: intraday coverage withdrawn from qualification obligation for the stated daily-only, local, single-user, non-production deployment. C12 remains NOT_MET; no vendor request. | Decision reaffirmed. Its overbroad statement about removing an entry from C10 is not relied on. |
| `docs/integration/DHAN-W17-C12-SCOPE-WITHDRAWAL-CORRECTION-2026-12-05.md` and `evidence/dhan-w17-e4/c12-scope-withdrawal-correction-2026-12-05.json` | Additive correction: no C10 historical field is removed; interval coverage is withdrawn from the obligation only. C10 is preserved in full, C10b remains OPEN, C9 assigned to D01, vendor remains unqualified. | Treated as the latest scope/correction authority. Its C10a status and contradictory closure sentence are reconciled in §3.1 below, subject to acceptance of this proposal. |
| `evidence/dhan-w17-e4/request-manifest.json` | Planning record for a separate candidate window; `recordStatus: PLANNING_ONLY_NOT_EXECUTED`, `requestAuthorization.vendorRequestAuthorized: false`. Its `evidenceClosure` contains broad closure criteria, including per-interval observations and observing an effective request limit. | Remains a planning record. This proposal recommends superseding the effective-limit closure item for W-17 E4 only and treating it as W-18/depth work. If accepted, add a cross-reference; do not rewrite the planning values or pretend its candidate window was executed. |
| `docs/integration/DHAN-W17-HISTORICAL-WIRE-QUALIFICATION-EXECUTION-PLAN-2026-12-02.md` | Planning rationale explicitly assigns the effective request limit (`365*5` configured guard versus observed vendor limit) to W-18. | Supports the proposed W-18 classification; does not itself authorize or evidence a request. |

The Dec. 4 O3 THYROCARE/INFY_CONTROL attempts do not count as vendor observations: both were rejected by the local daemon before vendor egress because the script omitted `X-IIPS-Trace-Version`. Their markers and failed artifacts remain valid records of those attempts and must not be deleted or reclassified as vendor responses.

## 3. Reconciliations proposed

### 3.1 C10a — provider-side publication timestamp

Every observed Dhan historical response carries `providerResponseTimestamp: null` with evidence `NOT_DECLARED`. Repeating the same response shape cannot supply a timestamp Dhan does not declare. No vendor-side availability latency may be inferred from IPD retrieval time.

The Dec. 5 correction's §4.1 and machine-readable twin explicitly classify C10a as **`ACCEPTED_PROVIDER_LIMITATION`** and say it is not closable by repeating a request. However, the predecessor withdrawal record's §6 says C10a still requires formal acceptance and “neither” item is delivered. Those statements conflict.

**Proposed resolution:** accept the explicit C10a classification in the correction's §4.1 and machine twin as the operative disposition; treat the predecessor §6 statement as stale and superseded for C10a only. This new record makes that acceptance explicit for the current qualification matrix. This is a risk acceptance, not measured vendor freshness and not an assertion that the timestamp exists. It requires the Principal's acceptance below.

**Consequence:** C10a is not an active evidence blocker after acceptance. If the Principal does not accept this limitation, the qualification remains withheld pending a different provider response shape or an explicit scope decision; repeated identical requests are not a remedy.

### 3.2 C10b — what remains open

C10b remains **OPEN**. It comprises repeat-read behavior (R1) and adjustment basis; the latter is split here into a vendor-level mechanism test (R2-V) and a separately required INFY-specific application test (R2-I).

**R1 — repeat-read / revision behavior.** The code already exposes `response.body.result.provenance.observationScope`, `revision`, `servedFromCache`, `retrievalTimestamp` and `providerResponseTimestamp`, plus the observation-level `correlationId`; the capture/validation record supplies the actual vendor HTTP exchange and digest verification. `revision` is IPD-computed, not a Dhan-supplied revision marker. `dhanHistoricalContentDigest()` hashes the canonical candle series in fixed field order: `companyId`, `symbol`, `interval`, `candleStart`, `candleEnd`, `open`, `high`, `low`, `close`, `volume`, optional `vwap`, optional `tradeCount`, `isAdjusted` as `ADJ`/`UNADJ`, and optional `securityIdentity.securityId`. Retrieval/cache timestamps and transport metadata are excluded.

Acceptance requires two successful, later-separated vendor reads for exactly the same resolved identity/listing, canonical interval and inclusive date window, with the same service process/cache key so the existing in-memory `historicalDigests` comparison is exercised. Both must have `servedFromCache: false`, distinct correlation IDs, successful vendor HTTP responses, and separate raw captures whose request/response hashes verify against their observation records. Retain both full observations, both response bodies and their digests, both raw exchanges, retrieval timestamps, identity-resolution evidence, calendar attribution and offline validation. Independently recompute the canonical content digest from each returned candle array and compare it with each `revision.contentDigest`.

The second read passes as **UNCHANGED** only when `revision.state` is `UNCHANGED` and its digest exactly equals the first read's digest; under the current implementation `priorContentDigest` is correctly `null` for this state. It passes as **REVISED** only when `revision.state` is `REVISED`, the second `priorContentDigest` equals the first digest, the second content digest differs, and a field-level diff identifies every changed candle/field. Independently reconcile all changed values and explain whether each change is a vendor correction or an unresolved discrepancy. `BASELINE` on the second read, a null prior digest, cache hit, new-process reset, pre-egress failure, missing raw capture, or digest mismatch is **INCONCLUSIVE**, not a pass. The Dec. 4 INFY observation (`observation-1D-2026-12-04T20-52-45-547Z.json`) records `revision.state: BASELINE`, `revision.contentDigest: sha256:cb8eb6dcadba77ad22c29c4884e64adc4f47cdc666544cb3ca29d368785b3b29`, `revision.priorContentDigest: null`, `servedFromCache: false`, and `correlationId: 9c561e7f-f8c9-4c67-b5ce-e31e49670efb`; it does not establish R1, and no vendor request is authorized by this proposal.

**R2-V — vendor-level corporate-action adjustment mechanism.** This is a separate mechanism test, not a target-instrument qualification. A governed event on any eligible instrument may support a narrow finding about the Dhan historical **daily endpoint/product path and API version actually observed** if the exact route, API version and interval are the same; the event identity, listing, ratio, ex-date and D04 factor are validated before execution; the covered calendar window includes complete pre-/post-event sessions; the vendor response is successful and raw-captured; and every returned event-window candle is compared with independent exchange evidence using frozen price-ratio expectations. The result is limited to the tested event type (for example, bonus) and observed endpoint/version. No adjustment toggle is assumed: the existing contract has no adjustment parameter, and adapter `isAdjusted: false` is declared, not measured. An FAQ or synthetic test alone is not empirical evidence.

The 2025 THYROCARE 2:1 bonus remains a **candidate only**. Its pre-request expectations are frozen, but execution outcome is `NOT_EXECUTED`; the Dec. 4 attempts stopped before vendor egress. Before it can support R2-V, Principal-approved governed identity/listing resolution, independent validation of the bonus event/ex-date/ratio/factor, a calendar-complete window and successful vendor-reaching raw evidence are still required. Existing candidate artifacts do not by themselves satisfy those gates.

**R2-I — instrument-specific application / qualification.** A successful R2-V result for THYROCARE (or another instrument) does **not** establish that INFY data are adjusted, correctly identified, complete, or safe for returns. INFY requires its own governed identity and any relevant event/data-basis validation; before an INFY qualification claim permits return attribution across corporate actions, evidence must establish the basis of the claimed INFY history and that the actual D02 path either receives correctly adjusted INFY candles or applies validated INFY-specific D04 factors safely without double adjustment. The INFY 2018 bonus is outside the documented retention boundary in the existing record; no in-retention INFY event has been established here. If a suitable INFY event cannot be observed, INFY-specific adjustment applicability remains OPEN even if another instrument establishes R2-V. A cross-instrument mechanism result may inform a later authority decision, but cannot silently close R2-I.

**C10 broader-window gate (>2 sessions).** C10's recorded `windows beyond 2 sessions` remains historical `notMetFor` and is not withdrawn by the Dec. 5 correction. The current successful INFY window has only two sessions. For this proposal, the broader-window gate requires one successful, raw-captured daily request for the claimed canonical identity/listing and route, covering more than two expected sessions; `dailyCompleteness.complete: true`; expected session count equal to returned count; empty `missingDates`, `duplicateDates`, `unexpectedDates`, `unresolvedDates` and malformed timestamps; exactly one bar per expected session; every returned candle within the requested window with correct identity, daily interval/boundary and valid D02 OHLCV; and independent calendar attribution confirming each expected session was scheduled and traded.

**Independent value reconciliation is required for every returned candle** in this C10 acceptance window: for each session, use an independent official exchange daily report, match the correct symbol/series and identity chain (not `securityId` alone), and compare OPEN, HIGH, LOW, CLOSE and volume exactly at the source's stated precision. No representative subset is sufficient to close the full-window C10 gate; a subset may be reported only as sample corroboration and cannot support a complete-window acceptance claim. Any unavailable source row, unresolved identity/date, mismatch, missing/extra bar or digest/capture failure leaves the gate OPEN. This is intentionally stronger than merely sampling values because the proposed claim covers the complete demonstrated window. R1 may share the longer window only if its two reads are separately vendor-reaching and every C10 condition is met for the accepted window.

### 3.3 C12 and historical findings versus active obligations

C12 means **“Vendor qualification attained”**; it is not the name of the interval requirement. The four reasons in the Dec. 3 machine record truthfully describe the status at that time. They remain intact as history.

For the declared deployment, the Dec. 5 decision withdraws intraday interval evidence from the forward qualification obligation. Thus the historical C12 reason “intervals other than 1D have no observed request/response pair” remains true as a past/observed fact but is **not an active blocker** under this scope. Do not delete it from the historical acceptance JSON, C10 `notMetFor`, or C12 `whyStillNotMet`.

The active C12 disposition remains **`NOT_MET`** until the active C10 requirements in §4 are met and a new authoritative acceptance record explicitly changes the status. The scope decision alone is not attainment.

### 3.4 Historical request-window limit — proposed W-18 classification

`DHAN_MAX_HISTORICAL_WINDOW_DAYS = 365*5` (1825 days) is an IPD local **maximum span guard**, not a measured Dhan limit and not a maximum data-age rule. No retained W-17 observation establishes the vendor's effective maximum request span.

There is a real record conflict: `request-manifest.json` lists empirical effective-limit observation in its `evidenceClosure`, while the Dec. 2 execution plan labels the effective vendor request limit as W-18, and the Dec. 5 scope record explicitly says per-request depth-limit work is not expanded or acted upon there.

**Proposed resolution:** effective maximum historical request span/retention boundary is **not an active W-17 E4 vendor-qualification gate**; track it under W-18/depth qualification. The planning manifest remains historically intact and its broad closure sentence is superseded by this proposed scope decision only if accepted by the Principal. Until acceptance, mark this item **governance decision pending**, not measured and not silently passed. This reclassification does not assert that Dhan supports 1825 days, five years, or any other effective limit.

### 3.5 Qualification scope — proposed instrument-specific claim

W-17 has positive vendor-wire evidence for one governed instrument/listing: **INFY / `EQ_INFY_IN` / `INE009A01021` / `NSE_EQ` / Dhan security `1594` / daily `1D`**, on Nov. 26–27, 2026. It has no completed, raw-verified O3 evidence for THYROCARE or another instrument. Therefore provider-wide or all-instrument qualification is unsupported.

**Proposed claim boundary:** any eventual W-17 qualification is **instrument- and route-specific**, for Dhan historical daily data (`1D`) on the explicitly named, governed instrument/listing and the accepted date-window evidence. It does not certify all Dhan instruments, exchanges, intervals, date ranges, plans, quote endpoints, or the provider as a whole. The current evidence does not qualify even that narrow scope because C10b R1, vendor-level R2-V, INFY-specific R2-I and broader-window coverage remain open. Evidence from another instrument can at most support the bounded vendor-mechanism finding; it cannot expand or satisfy the named INFY instrument claim.

This daily-only scope applies only to the documented local, single-user, non-production, long-horizon deployment. A new intraday consumer, shared-host/multi-user deployment, or production deployment voids the interval withdrawal and requires a new scope decision.

### 3.6 C9 — historical freshness and current owner

The old C9 question—whether a completed historical candle's age-based `dailyFreshness` reports `GOOD`—is **superseded**, not pending. It is arithmetic by construction for past bars and does not test whether a due daily bar arrived.

The replacement (`C9-REVISED`) is the session-close publication/presence assessment implemented by `src/quality/daily_bar_freshness.ts`: expected sessions and one bar per session; latest completed session derived from the calendar; no `OVERDUE_ABSENT`; explicit derivation and no invented vendor publication instant. It is implemented/tested offline and emitted on the real Dec. 4 payload, but that historical window cannot measure publication delay for current-day data.

The Dec. 5 decision assigns live freshness/clock-skew acceptance to **D01**. W-17 does not own or block on obtaining a live D01 `GOOD` observation. The six-hour publication tolerance remains a declared operational assumption, not a measured Dhan publication SLA; any replacement measurement belongs to the separately authorized D01/current-day observation.

## 4. Proposed active qualification matrix

| Requirement | Proposed current status | Evidence / acceptance test |
|---|---|---|
| Correct, contract-conforming Dhan historical response; correct identity and daily boundary | **PASS for INFY, Nov. 26–27 only** | Dec. 4 `r3` observation and raw capture; successful envelope; observed daily end-boundary; identity chain. No extrapolation to other instruments/windows. |
| Raw vendor evidence and correlation | **PASS for `r3`** | Correlation `9c561e7f-f8c9-4c67-b5ce-e31e49670efb`, capture `...-e2.json`, request/response digest verification, validation `23/0/0`. |
| Independent traded-session and value reconciliation | **PASS for two dates only** | Official NSE bhavcopy evidence and DATED_REPORT_ARTIFACT calendar rows for Nov. 26/27; exact five-field matches. |
| Daily completeness and identity | **PASS for two-session INFY window only** | Two expected/two returned; no missing/duplicate/unexpected/unresolved; governed NSE/EQ identity. |
| C10a provider-side timestamp | **ACCEPTED PROVIDER LIMITATION — pending explicit acceptance of this proposal** | Dhan response shape says `NOT_DECLARED`; no same-shape retry can close it. Record retrieval time only as IPD retrieval time. |
| C10b R1 repeat-read / revision | **NOT MEASURED — OPEN** | Two successful raw-captured vendor reads of the same resolved identity/window in one service process; `servedFromCache: false`; independently recomputed content digests; second state `UNCHANGED` with equal digest or `REVISED` with prior digest and fully resolved field diff. |
| C10b R2-V vendor adjustment mechanism | **NOT MEASURED — OPEN** | Same Dhan historical daily product path/API version; any eligible instrument only after governed identity/event validation, full pre/post window, raw vendor evidence, decisive pre-registered ratio test and independent exchange reconciliation. Result is limited to tested route/version/event type. |
| C10b R2-I INFY-specific application | **NOT MEASURED — OPEN** | THYROCARE or another instrument cannot qualify INFY. INFY requires its own governed identity and evidence establishing the adjustment basis/safe D02 handling for the INFY history being claimed; no qualifying INFY event is established here. |
| C10 broader window (>2 sessions) | **NOT MEASURED — OPEN under this proposal** | One >2-session daily window, complete and identity-resolved; every expected session calendar-attributed and independently confirmed traded; every returned candle independently reconciled against official exchange OHLCV at source precision. Sampling alone does not close this gate. |
| Intraday intervals | **WITHDRAWN from active scope** | Dec. 5 daily-only scope decision; historical evidence remains unmodified. No intraday support claim. |
| C9 historical age-based freshness | **SUPERSEDED** | Record `CRITERION_SUPERSEDED`; do not make it a W-17 blocker. |
| C9-REVISED current-day freshness | **D01-owned / NOT A W-17 GATE** | New same-day observation only if D01 separately authorizes and needs it. The declared six-hour tolerance is not a measured vendor SLA. |
| Effective maximum historical request span / retention | **PROPOSED W-18, not W-17 E4 gate; authority confirmation pending** | No empirical vendor-limit evidence; local 1825-day guard is not vendor evidence. Preserve this as a separate depth work item. |
| Provider-wide / multi-instrument capability | **NOT CLAIMED** | Current evidence is instrument-specific to INFY/NSE_EQ/1D. Additional instrument qualification requires an explicitly expanded scope and evidence. |

**Gate:** C12 remains `NOT_MET` until C10b R1, the vendor-level R2-V mechanism test, the instrument-specific R2-I evidence required for the named qualification claim, and the exact C10 broader-window gate pass. C10a must be accepted as a limitation; intraday evidence and C9's D01 observation are not gates under this proposed deployment scope. A different instrument may establish R2-V only; it does not close R2-I for INFY. Effective request-depth limits are tracked separately under W-18 if the Principal accepts §3.4.

## 5. Minimum C10b evidence package

For each relevant observation, retain the exact request body, response body, HTTP status, retrieval timestamp, correlation ID, redacted raw exchange, request/response hashes, instrument identity lineage, calendar version, and offline validation output. A response without a matching raw capture is not a raw-evidence pass; a local pre-egress failure is not a vendor observation.

### R1 — repeat-read

- Use the same running service process and resolved request cache key for two separately vendor-reaching reads of the same canonical identity/listing, `1D` interval and exact window. Each read must have `servedFromCache: false`, a distinct correlation ID, successful vendor HTTP response and a separate digest-verified raw capture. Preserve both requests/responses, observation envelopes, hashes, retrieval timestamps, identity lineage, calendar attribution and offline validations.
- Confirm the existing fields at `response.body.result.provenance`: `observationScope`, `revision.state`, `revision.contentDigest`, `revision.priorContentDigest`, `servedFromCache`, `retrievalTimestamp`, `providerResponseTimestamp`; also retain top-level observation `correlationId`, raw capture `requestBodySha256`/`responseBodySha256`, and response `bodySha256`.
- Independently recompute `dhanHistoricalContentDigest()` from each D02 candle array, using its implemented canonical fields: companyId, symbol, interval, candleStart/end, OHLCV, nullable vwap/tradeCount, `isAdjusted` marker, and optional `securityIdentity.securityId`. Verify it equals each reported `revision.contentDigest`.
- For `UNCHANGED`, require the second digest equals the first and `state: UNCHANGED`; `priorContentDigest: null` is expected by the current code. For `REVISED`, require different digests, `state: REVISED`, and second `priorContentDigest` equal to the first digest; record a complete field-level diff and independently resolve each changed value. `BASELINE` on read two means no comparison occurred and is inconclusive.
- The current `historicalDigests` baseline is in-memory and keyed by the resolved request identity; a process restart resets it. A same-process, verified raw vendor response is therefore necessary to test both the repeat read and the existing revision-state implementation. A cache hit, process-reset BASELINE, pre-egress failure, missing capture, or digest mismatch is not a pass.

### R2-V — vendor-level adjustment mechanism

- Before any request, Principal-approved governance must bind the identity/listing and validate the corporate-action event (action type, ex-date, record date as applicable, ratio, D04 factor convention) from accepted sources; freeze the calendar window, expected sessions, raw/adjusted discriminator and tolerance.
- Retain a successful vendor-reaching request, raw request/response and hashes, separate correlation ID, complete pre-/post-event bars, calendar attribution, and independent exchange records that reconcile every returned event-window candle by identity, date, OHLCV and source precision. Determine raw versus adjusted from the returned prices—not `isAdjusted: false`, which the adapter declares, and not vendor documentation.
- Record a positive, negative or inconclusive result with event type, endpoint/product route, API version, interval and instrument tested. A result can support a bounded vendor-mechanism finding only for that observed product path/version/interval and tested event type; it does not establish universal behavior across instruments or event types.
- The 2025 THYROCARE bonus is only a candidate. Existing frozen expectations do not establish final governed identity/event approval or successful vendor behavior. The Dec. 4 attempts were pre-egress and do not count. A future passing THYROCARE observation could establish R2-V for the precise path and bonus behavior tested, not INFY qualification.

### R2-I — instrument-specific adjustment application

- For INFY, separately establish its governed listing/identity and evidence for the basis of the INFY data and corporate-action history covered by the claim. Show either observed adjusted INFY values are correct or a governed INFY-specific D04 factor is applied through D02 with explicit labels, independently checked adjusted values/returns and double-adjustment prevention.
- A THYROCARE/other-instrument R2-V result cannot substitute for this. The 2018 INFY bonus is documented as outside the historical retention boundary, and no suitable in-retention INFY event has been established here. If no eligible INFY event/evidence is available, R2-I remains open and no INFY long-horizon return qualification is made.

One window may support R1 and R2-V only when each test independently meets its own requirements; it cannot erase the distinct instrument-specific R2-I requirement. None of these requirements is authorized for execution by this proposal.

### C10 broader-window evidence package

For the >2-session C10 gate, retain the request and response bytes, raw exchange capture, independent request/response digests, correlation join, canonical identity and listing-resolution lineage, exact inclusive dates, calendar snapshot/version, full `dailyCompleteness` block, per-candle D02 validation and offline validator output. Require all of the following:

1. The request reaches the same claimed Dhan historical route and canonical daily interval, returns HTTP success and is not cache-served.
2. The calendar explicitly covers the full window; every expected session is attributed as scheduled and independently confirmed traded; the returned count equals the expected session count.
3. `dailyCompleteness.complete` is true; missing, duplicate, unexpected, unresolved and malformed timestamp lists are empty; exactly one valid D02 candle maps to each expected local trading date, with no out-of-window candle and correct instrument/listing identity.
4. For **every returned candle**, an independent official exchange daily record confirms the relevant instrument/listing and date and exactly matches open, high, low, close and traded volume at the source precision. Document the exchange artifact, its digest, row-selection key and identity chain for each date. Do not round away a discrepancy or treat a missing official row as a match.
5. A representative sample is **not sufficient** to close full-window C10. If only a sample can be reconciled, report the limited sample result separately and leave the broader-window acceptance gate OPEN.

## 6. Governance inconsistencies and their proposed disposition

1. **C10a contradiction:** explicit `ACCEPTED_PROVIDER_LIMITATION` in the correction versus predecessor §6 saying formal acceptance is outstanding. Proposed: accept and supersede the stale sentence only after Principal approval.
2. **C12 interval reason:** remains in C12 and C10 historical arrays although withdrawn from current obligation. This is intentional historical preservation, not an active blocker. Proposed current matrix carries the scope disposition separately.
3. **Manifest closure criteria:** manifest remains planning-only and includes intervals plus effective request limit. Proposed: intervals are superseded for the declared deployment by the Dec. 5 decision; effective limit is reclassified to W-18, but only this accepted additive decision can resolve that conflict.
4. **C12 status versus C1–C11 results:** attempt-level C1–C8 and C11 can pass while C12 remains `NOT_MET` because C10b has not been satisfied. This is not a reason to auto-promote; C12 requires an explicit new authoritative acceptance after active gates close.
5. **Vendor-mechanism versus instrument claim:** a fully governed different-instrument observation (for example, a future THYROCARE bonus read) may support only a bounded Dhan endpoint/version/interval/event-type mechanism finding. It cannot establish INFY's identity, returned values, adjustment basis or D02 safety; INFY-specific R2-I remains separate.
6. **Provider-wide wording:** current evidence cannot support provider-wide capability. Proposed qualification, if later granted, must be limited to a named instrument/listing, route, interval and demonstrated coverage.
7. **C9 ownership:** the superseded historical age test and D01 ownership are recorded separately; neither changes W-17 qualification status.

## 7. Proposed authority action / acceptance

This draft requests explicit approval from the **Sole Principal / Product Owner / Program Authority** (the authority named by the Dec. 5 scope decision). No lower-level author, test, preflight, or execution record may accept the provider risk or promote the qualification.

To make this proposal effective, the Principal should affirm all of the following (or amend any item before acceptance):

- [ ] C10a is accepted as a standing provider limitation: `providerResponseTimestamp` is not declared, and no vendor-side publication latency is claimed.
- [ ] C10b remains open until R1 repeat-read/revision, R2-V vendor-level adjustment-mechanism evidence, and R2-I instrument-specific adjustment applicability for the named claim pass.
- [ ] A complete window longer than two sessions remains a C10 gate, with independent official exchange OHLCV reconciliation for every returned candle; a representative sample alone is insufficient.
- [ ] Intraday intervals remain withdrawn from qualification for the declared daily-only deployment, without deleting historical C10/C12 findings.
- [ ] Qualification claims are instrument-/listing-/route-/interval-/window-specific, not provider-wide.
- [ ] Effective vendor request-window limit is W-18/depth work, not a W-17 E4 qualification gate; the planning-manifest closure wording is superseded only to that extent.
- [ ] C9 historical age criterion remains superseded; live freshness remains assigned to D01.
- [ ] Overall status remains `NOT_VENDOR_QUALIFIED` until R1, R2-V, R2-I and the agreed C10 coverage gates pass and a later authoritative acceptance is issued.

**Until these boxes are accepted by the Principal, this document is only a proposed reconciliation and the current recorded status remains unchanged.**

## 8. Preservation and no-execution statement

This proposal is additive. It does not modify the attempt-1/2/3 records, the Dec. 4 `r3` observation/capture/validation, NSE corroboration, calendars, the Dec. 5 scope decision/correction, C10/C12 historical arrays, or the planning-manifest values. It authorizes no request, consumes no quota, changes no validator, and does not promote the vendor.

**Proposed disposition:** `NOT_VENDOR_QUALIFIED` — **unchanged pending substantive evidence and authority acceptance**.
