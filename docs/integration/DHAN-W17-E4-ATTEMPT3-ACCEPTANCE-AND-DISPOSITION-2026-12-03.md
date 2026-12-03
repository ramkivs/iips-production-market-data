# DHAN W-17 / E4 — Attempt 3 Acceptance and Authoritative Disposition

**Recorded:** 2026-12-03
**Supersedes:** the *disposition* (not the history) of [`DHAN-W17-E4-EVIDENCE-RECORD-AND-CONSOLIDATED-STATUS-2026-12-02.md`](./DHAN-W17-E4-EVIDENCE-RECORD-AND-CONSOLIDATED-STATUS-2026-12-02.md)
**Machine-readable twin:** `evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json`
**Correlation ID:** `bfb4b69c-098d-4da5-9878-525a01a4edc8`
**Qualification:** **NOT_VENDOR_QUALIFIED** — unchanged

---

## 0. Bottom line

Historical Attempt 3 executed once, returned HTTP 200, and — for the first time in W-17 — produced a raw vendor capture that joins to its own observation by correlation ID. `VL-RAW-01` moves from `BLOCKED` to `CLOSED`.

The disposition moves from **`OBSERVED — PARTIALLY VERIFIED — NOT VENDOR-QUALIFIED`** to **`OBSERVED — WIRE VERIFIED — PARTIALLY QUALIFIED`**.

Qualification is **withheld**. Two of three conditions are met; the third — independent confirmation that 26 and 27 November 2026 actually *traded* — is not, and this attempt does not improve it. **HTTP 200 and 22/22 are not acceptance.**

---

## 1. What was authorised and what ran

| Field | Authorised | Observed |
|---|---|---|
| Company | `EQ_INFY_IN` | `EQ_INFY_IN` |
| Segment | `NSE_EQ` | `NSE_EQ` |
| ISIN | `INE009A01021` | `INE009A01021` |
| Security ID | `1594` | `1594` |
| Interval | `1D` | `1D` |
| Caller window | `2026-11-26` … `2026-11-27` inclusive | identical |
| Vendor-exclusive end | `2026-11-28` | confirmed by observation, §3 |

The script's `02-request` step asserted the daemon-bound body matched field-for-field, and the correlation ID was fixed **before** the request. One POST, no retry. Exit 0.

The one-shot marker exists and is consumed:

```
evidence\dhan-w17-e4-diagnostic-20261203-attempt3\LIVE_REQUEST_ATTEMPTED.txt
```

---

## 2. Criterion-by-criterion disposition

| # | Criterion | Disposition | What it rests on |
|---|---|---|---|
| C1 | Exactly one request under the marker | **MET** | marker absent at start; written before send; single POST |
| C2 | Daemon body matches the authorised body | **MET** | explicit `[OK]` at `02-request` |
| C3 | HTTP 200, parseable D02 envelope | **MET** | `ok:true`, `domain: D02_OHLCV`, 2050 bytes |
| C4 | Response structurally + semantically valid | **MET** | `semanticStatus: PASS`; OHLC sanity holds on inspection |
| C5 | Daily inclusive→exclusive boundary confirmed by observation | **MET — first time** | 2 candles for a 2-date caller window; none for 28 Nov |
| C6 | `VL-RAW-01` raw exchange recoverable and digest-verified | **CLOSED** | see §4 |
| C7 | Correlation-ID join observation↔capture | **MET** | 1 match, `bfb4b69c…` |
| C8 | Offline revalidation passes, nothing blocked | **MET** | 22/0/0, `overallStatus: PASS` |
| C9 | `dailyFreshness` as a freshness qualification | **NOT MET — by design** | see §5 |
| C10 | Coverage and provenance qualified | **PARTIALLY MET** | `ACCESS_PENDING_UNVERIFIED`; `providerResponseTimestamp` absent |
| C11 | 26 & 27 Nov confirmed as **traded** sessions | **NOT MET** | see §3 |
| C12 | Vendor qualification attained | **NOT MET** | 2 of 3 conditions |

---

## 3. The two candles — what they do and do not establish

```
candle 1  start 2026-11-25T18:30:00Z (= 2026-11-26T00:00 IST)  O 1151.0  H 1185.0  L 1148.3  C 1183.0   16,676,971
candle 2  start 2026-11-26T18:30:00Z (= 2026-11-27T00:00 IST)  O 1179.0  H 1179.0  L 1151.3  C 1151.3   10,015,114
```

**Established.** The vendor honoured the inclusive caller window with exactly one candle per IST trading date. Candle 2 closes at `2026-11-27T18:30:00Z` = `2026-11-28T00:00 IST`, and **no third candle was returned**. That is the documented `callerToDate + 1` exclusive derivation, confirmed by a real response rather than by unit test. `interval` echoes as `1d`; `isAdjusted: false`; `servedFromCache: false`.

**Not established.**

- **That these dates traded.** A vendor returning a candle is the vendor asserting it. `coverageClaim` is `ACCESS_PENDING_UNVERIFIED` on the envelope *and* on every candle — the daemon explicitly declines to certify coverage. Certifying the vendor's dates using the vendor's own bytes is circular.
- **When the vendor produced it.** `providerResponseTimestamp: null` with evidence grade `NOT_DECLARED`. The gap between vendor availability and daemon retrieval is unmeasurable from this evidence.
- **Retention.** `revision.state: BASELINE`, `priorContentDigest: null`, digest `sha256:cb8eb6dc…`. One observation, no prior, no drift statement — the vendor's historical retention behaviour is not tested.
- **Corporate-action correctness.** `isAdjusted: false` is reported, not validated.

The rows in the retained calendar for both dates stay graded `NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION`. For 2026-11-27 the snapshot cites dated 26-Nov-2026 NSE/NCL circulars and dated begin-of-day files — **pre-session** artefacts. They schedule the date; they do not show closing prices. The snapshot's own text says post-close re-confirmation against dated NSE reports "remains outstanding". That is still true after this attempt.

---

## 4. `VL-RAW-01` — decision: **CLOSED**

**Evidence.** During this run the capture directory gained exactly one file:

```
raw-exchange-bfb4b69c-098d-4da5-9878-525a01a4edc8-e2.json
```

Its correlation ID equals the observation's. `w17-revalidate` reported `correlation: bfb4b69c-… → 1 match(es)` and resolved `VL-RAW-01` to `PASS`. The two pre-existing captures (`47763905…`, `local-c56d3857…`) were not matched and **were not re-associated**.

**Why the prior `BLOCKED` was correct and stays in history.** For attempt 2, `IIPS_DHAN_HTTP_CAPTURE_PATH` was absent from the *daemon's* environment, so the seam never armed. It was set for attempt 3; the seam armed and wrote exchange sequence `e2`. The 2026-12-02 finding was correct for its own attempt and is retained verbatim — only a superseding pointer is added.

**Caveat, stated rather than glossed.** The check's own label asserts *digest-verified*, and the harness's PASS is the aggregate. The per-exchange `requestBodyMatches` / `responseBodyMatches` booleans and the capture's `sha256` are in the validation JSON, not in the console output reproduced here — so this record rests on the harness verdict, not on independently re-hashed bytes. Re-quoting those booleans from the execution host is listed as a remaining gap (§7), and does not change the decision.

---

## 5. `dailyFreshness` — `UNAVAILABLE` is expected, and is not a qualification

| Candle (IST date) | completedTradingDays | ageSeconds | quality | suppressExecution |
|---|---|---|---|---|
| 2026-11-26 | 4 | 345600 (= 4 × 86400) | `UNAVAILABLE` | `true` |
| 2026-11-27 | 3 | 259200 (= 3 × 86400) | `UNAVAILABLE` | `true` |

The arithmetic is fully explained: `freshness_evaluator.ts:136` sets D02 age to `completedTradingDays * 86400`, and `:144–146` returns `UNAVAILABLE` with `suppressExecution: true` once age exceeds **twice** the 86400 s nominal threshold. 4× and 3× are both above 2×. For any historical window this is a tautology — an old candle is more than two trading days old because it is historical.

**Operational consequence: none.** `dhan_historical_adapter.ts:189–193` attaches `dailyFreshness` as an **advisory projection only**; nothing on the historical path converts suppression into a call failure. The envelope is `ok:true`. Reading `suppressExecution: true` as "the retrieval was suppressed" would be wrong.

**This is not a freshness qualification**, and it is not evidence about the live quote path. The separate D01 clock-skew defect is unaffected by this result.

**One genuinely new fact.** `calendarVersion: "2026-12-01.5"` appears on both records. `freshness_evaluator.ts:117` emits it from `calendar.version` *inside* the validity gate — so its presence proves the calendar parsed, holds an `OPEN` row for each candle's IST trading date, and completed the trading-day walk. This **resolves the earlier limitation** that `.3` and `.5` were indistinguishable through the diagnostics projection: `.3` declares version `"2026-11-26.3"`, `.5` declares `"2026-12-01.5"`. The loaded snapshot is now pinned by the daemon's own output. It does **not** retroactively prove which snapshot was loaded at any earlier point in time.

---

## 6. Request-manifest reconciliation — cross-reference, not rewrite

The two windows describe two different tools, both correctly.

| | `w17-execute.mjs` | `Invoke-W17E4-Attempt3.ps1` |
|---|---|---|
| Window source | `request-manifest.json` | frozen `$Target` hashtable, lines 70–79 |
| Window | `2026-12-02` … `2026-12-04` → `2026-12-05` | `2026-11-26` … `2026-11-27` → `2026-11-28` |
| Gate | `EX-GATE-04` hard-asserts it (`:138–142`) | no `EX-GATE-04` |
| Purpose | planned candidate-window execution | purpose-written attempt-3 diagnostic |

**The manifest is not wrong.** Its window is correct for the tool it governs, and `EX-GATE-04` reads it. Overwriting the manifest with the November window would falsify a planning record, break that gate, and contradict the tests that pin `recordStatus: PLANNING_ONLY_NOT_EXECUTED` and `requestAuthorization.vendorRequestAuthorized: false`.

**Action taken.** A `crossReference` block was added to the manifest describing attempt 3 — its window, its tool, its artifacts and its disposition — under the manifest's own `additionalProperties: true`. **No existing value was altered, moved or erased**, and `recordStatus` stays `PLANNING_ONLY_NOT_EXECUTED` because the manifest genuinely does not record execution; the acceptance record does that. This preserves traceability in both directions without blurring the two records' responsibilities.

---

## 7. Remaining gaps

| Gap | Blocks qualification? | Closure | Authorisation |
|---|---|---|---|
| 26 & 27 Nov not confirmed **traded** from independent evidence | **Yes** | Dated NSE post-session report for both dates (`MA261126.csv` / `MA271126.csv`, full bhavcopy, or index daily snapshot), then re-grade through the governed calendar process | Read-only retrieval — **no vendor request** |
| Non-1D intervals (`5m`, `1h`, `1d`) unobserved for boundary semantics | **Yes** | Further authorised live intervals, one at a time under the one-shot discipline | **New** authorisation + quota |
| `providerResponseTimestamp: NOT_DECLARED` | No | Standing provenance limitation; not closable by more requests of this shape | None — documentation posture |
| `VL-RAW-01` digest booleans not quoted into this record | No | Read the validation JSON on the execution host and quote `requestBodyMatches` / `responseBodyMatches` and the capture `sha256` | None — local read |

---

## 8. Disposition

> **W-17 E4: `OBSERVED — WIRE VERIFIED — PARTIALLY QUALIFIED`. Qualification: `NOT_VENDOR_QUALIFIED`.**

Qualification requires all three of:

1. an observed, contract-conforming response — **met**;
2. independently verified raw vendor evidence — **met** (was the blocker);
3. dates confirmed as **traded** sessions from independent evidence — **not met**.

**Two of three. Promotion withheld.**

---

## 9. What this record does not do

- It does **not** issue a Dhan request. Attempt 3 is one-shot; its marker exists. **Quota consumed by this record: 0.**
- It does **not** re-run the execution or the offline revalidation; it assesses their recorded output.
- It does **not** fabricate, re-associate or infer a raw capture.
- It does **not** modify the attempt-2 observation, the attempt-1 marker, or the 2026-12-02 evidence record.
- It does **not** upgrade a forward-session grade to a confirmed traded session.
- It does **not** amend the calendar.
- It does **not** promote the result to live-qualified on the strength of HTTP 200.

---

## 10. Evidence references

| Reference | Location | Host |
|---|---|---|
| Observation | `evidence/dhan-w17-e4-diagnostic-20261203-attempt3/observations/observation-1D-2026-12-03T09-18-50-911Z.json` — sha256 `06b1b96f63d01b6d1b2bc9d635c5fa66677359a5cd1766e916d5749a39ea2e59` | Execution host |
| Observation (stable) | `…/observations/observation-latest.json` | Execution host |
| Raw capture | `evidence/dhan-w17-e4/observations/raw-exchanges/raw-exchange-bfb4b69c-098d-4da5-9878-525a01a4edc8-e2.json` | Execution host |
| Validation | `…/validation/validation-revalidated-2026-12-03T09-20-21-765Z.json` | Execution host |
| One-shot marker | `…/LIVE_REQUEST_ATTEMPTED.txt` | Execution host |
| Acceptance record | `evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json` | **This repository** |
| Manifest | `evidence/dhan-w17-e4/request-manifest.json` | This repository |
| Calendar | `calendars/ipd-equity-2026.v2026-12-01.5.json` | This repository |
| Prior evidence record | `docs/integration/DHAN-W17-E4-EVIDENCE-RECORD-AND-CONSOLIDATED-STATUS-2026-12-02.md` | This repository |
| Attempt-3 runbook | `docs/integration/DHAN-W17-E4-ATTEMPT3-RUNBOOK-CORRECTED-2026-12-03.md` | This repository |

## 11. Follow-up review, 2026-12-03 — traded-session evidence searched

A repository-wide search was run for independent NSE confirmation that INFOSYS traded on
2026-11-26 and 2026-11-27, and for a per-security file that could corroborate the returned
candle values. **No Dhan request was made.** Full detail:
`evidence/dhan-w17-e4/traded-session-evidence-status-2026-12-03.json`.

| Found | Does it confirm trading? |
|---|---|
| `sources[NSE-DATED-REPORTS-20261126]` — NSE **published** the 26-Nov-2026 post-session block, naming `sec_bhavdata_full_26112026.csv` | **No.** It records file *names*, not INFY values |
| §2.4 of `IIPS-W06-NSE-1127-CALENDAR-COVERAGE-2026-11-26.md` — the same publication, restated | **No.** Same limit |
| Dated 26-Nov-2026 circulars and begin-of-day files for 27-Nov-2026 | **No.** Pre-session artefacts; they schedule, they do not trade |
| Any `sec_bhavdata_full_*`, `MA*`, or `ind_close_all_*` for either date | **None exists in this repository** |
| Bulk legacy acquisition (`d114`) | **Out of range** — ends 2024-07-07 |

**Conclusion: C11 stays `NOT_MET`.** This is now a *documented* gap rather than an assumed one.
The publication record is genuine and worth having, but a report block existing is not a
per-security price, and nothing at all confirms 27-Nov-2026 traded.

**Why the vendor's own candles cannot close it.** `coverageClaim` is
`ACCESS_PENDING_UNVERIFIED` on the envelope and every candle, and
`providerResponseTimestamp` is `NOT_DECLARED`. Using Dhan's bytes to certify Dhan's dates is
circular.

**Retrieval must happen on Windows.** This analysis environment has no outbound egress to
`nseindia.in` (only GitHub and PyPI resolve), so the two official files cannot be fetched here.
A read-only script was prepared instead:
`evidence/dhan-w17-e4/scripts/attempt3/Test-W17E4-Attempt3Evidence.ps1`. It issues no Dhan
request, writes nothing, and has **not been executed** — it is statically validated only
(pure ASCII, balanced, UTF-8 hashing, column lookup by header name, symbol+ISIN matching).

### 11.1 Two verifier defects found on Windows, and corrected

The read-only verifier exposed two of my own assumptions. Both are now fixed; neither touched the
original observation, raw capture or validation JSON.

**D-1 — searched for a string the wire never contains.** The cross-check looked for the literal
`2026-11-25T18:30:00.000Z` inside the captured body. Dhan sends **Unix epoch seconds**, observed
as `1795631400` and `1795717800`. The literal can never match, so a valid capture would have been
reported as missing. Corrected to convert epoch → instant and compare instants, with the numeric
search anchored so `1795631400` cannot match inside a longer number.

Verified: `1795631400 → 2026-11-25T18:30:00.000Z` and `1795717800 → 2026-11-26T18:30:00.000Z`,
exactly 86400 s apart, both equal to the accepted observation.

**D-2 — required an ISIN column the file does not have.** Both official files downloaded (HTTP
200) but carry no ISIN. Corrected to resolve columns **by name** from the file's own header and
require only `SYMBOL, SERIES, DATE1, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, CLOSE_PRICE,
TTL_TRD_QNTY`. Row selection is `SYMBOL=INFY`, `SERIES=EQ`, and `DATE1` must equal the candle's
IST trading date.

**Identity is now an explicit chain, not an assumption.** Neither the bhavcopy nor the Dhan scrip
master carries an ISIN, so an ISIN match is impossible from those files:

| Link | Artefact | Result |
|---|---|---|
| a | NSE bhavcopy row | `SYMBOL=INFY`, `SERIES=EQ`, date verified |
| b | `evidence/dhan-p7/source/api-scrip-master.csv` | NSE + `EQ` + `INFY` → **exactly one** row, `SEM_SMST_SECURITY_ID=1594` |
| c | `target-identity.json` | isin `INE009A01021`, dhanSecurityId `1594`, series `EQ` |

**The dual-listing hazard is real:** the same ISIN `INE009A01021` also exists on BSE as security
id `500209` (series A). An ISIN-only match would be ambiguous even if a column existed.

The bhavcopy does **not** supply an ISIN, and the record no longer implies it does.

**Comparison rules, stated so the result is not a judgement call:** prices equal when
`|nse − dhan| ≤ 0.005` (half a tick), parsed as invariant doubles; volume equal only on exact
normalised integers. Differences are reported with exact values and deltas, never reconciled.

**Unresolved semantics:** a missing row, an ambiguous row, an access failure or a schema
mismatch all report **UNRESOLVED** for that date. None of them is ever recorded as evidence that
no trading occurred.

**Preserved:** the independent request-body and response-body SHA-256 recomputation is unchanged
and still reported as two separate results. It passed on Windows and was not part of either
defect.

**C11 still `NOT_MET`** — the corrected verifier has not yet been re-run, so no official
per-security row has been captured into the record. The HTTP 200s confirm retrieval, not trading.

### 11.2 First independent corroboration — 2026-11-26 CONFIRMED

The Windows verifier reached the official NSE bhavcopy and produced an **exact five-field match**
for 2026-11-26. This is the first independent, official-source confirmation in W-17 that INFOSYS
actually traded on a requested date, and that the daemon's daily candle agrees with the
exchange's own published values.

| Field | Dhan | NSE | Δ |
|---|---|---|---|
| Open | 1151.00 | 1151.00 | 0.00 |
| High | 1185.00 | 1185.00 | 0.00 |
| Low | 1148.30 | 1148.30 | 0.00 |
| Close | 1183.00 | 1183.00 | 0.00 |
| Volume | 16676971 | 16676971 | exact |

Source: `sec_bhavdata_full_26112026.csv`, HTTP 200. Row selected on `SYMBOL=INFY`, `SERIES=EQ`
with `DATE1` verified against the candle's IST date. Preserved in
`evidence/dhan-w17-e4/nse-post-session-corroboration-2026-12-03.json`.

**2026-11-27 remains `UNRESOLVED`** — no comparison result has been reported for it. That is not
evidence it did not trade.

**C11 moved `NOT_MET` → `PARTIALLY_MET` at this point** (one of two dates confirmed). It has since
advanced to **`MET`** once the second date was confirmed — see §11.4. Qualification still stands
withheld for reasons C11 never covered.

The first run did **not** capture the file hash, byte count or header listing — those were added
to the verifier afterwards. The record marks them `null` rather than reconstructing them, and the
rerun will capture them.

### 11.3 Two further verifier defects

**D-3 — scientific notation defeats every text search.** Dhan emits the timestamp array as
`1.7956314E9` and `1.7957178E9`. JSON parsing resolves these to `1795631400` and `1795717800`,
but **the digits never appear in the raw body**. Both my earlier attempts — a substring search and
then an anchored regex — were structurally incapable of matching. The mechanism had to change,
not the pattern: the body is now parsed as JSON and the numeric `timestamp` array is read, with a
units guard for milli/microsecond values, then compared as instants.

**D-4 — invalid composite format string aborted the output.** `{1,>14}` is not valid .NET;
alignment takes a bare integer, and the `>` prefix throws *Invalid format string*, losing the whole
comparison table. Replaced with an explicit `Format-Row` helper that pads by string operations and
cannot throw on empty, null or culture-formatted input.

Both are now covered by regression tests asserting the epoch/instant mapping, that a text search
provably cannot match the wire form, and that no `>` alignment specifier exists anywhere.

### 11.4 Both dates confirmed — C11 MET, calendar re-graded

The second verification run reached both official files and matched **all ten compared fields**
with zero deltas:

| Date | File | SHA-256 | Result |
|---|---|---|---|
| 2026-11-26 | `sec_bhavdata_full_26112026.csv` (403,413 B, HTTP 200) | `2d3a4b9c…387ab8` | **MATCH** all 5 |
| 2026-11-27 | `sec_bhavdata_full_27112026.csv` (403,571 B, HTTP 200) | `784a7ca6…024497` | **MATCH** all 5 |

The 27-Nov file's `PREV_CLOSE` of `1183.00` equals the 26-Nov file's `CLOSE`, so the two files
describe **consecutive sessions with none intervening** — an independent check on the requested
window and its exclusive upper bound.

**Governed re-grade performed.** `.4` and `.5` both preserved forward rows byte-for-byte because
no row change was authorised. Now one is, and the generator previously had **no way to express
it** — it hard-refuses any prior-row change ("Extensions add, they never rewrite"). Rather than
hand-edit a row and make the change invisible, the generator gained a narrow re-grade path:
advance-only ladder, dated artifact with SHA-256 mandatory, `from` must match the row, every
non-grade field frozen, `--check` reproducible. All six refusals are tested, including a proof
that a downgrade cannot be expressed.

New snapshot `calendars/ipd-equity-2026.v2026-12-03.6.json`: **2 rows changed**, **only**
`evidenceGrade` and `source`, `status`/`sessions`/`dayKind`/coverage byte-identical, 39 sources
preserved and 1 appended. See `IIPS-W06-NSE-1127-POSTSESSION-REGRADE-2026-12-03.md`.

**C11: `PARTIALLY_MET` → `MET`.** Both requested dates are independently confirmed.

**Qualification is still withheld, and this is the important part.** All three *recorded*
qualification conditions are now met, yet the vendor is not qualified, because those three
conditions were never sufficient:

- **C9** — `dailyFreshness` cannot affirmatively qualify a historical window. For a past date the
  verdict is arithmetic (`age = completedTradingDays × 86400`, which exceeds the `2×` suppression
  bound by construction). To turn C9 into an affirmative result the question must change: it needs
  a **live D01 quote-path** observation in an open session returning `GOOD`. That is the D01
  clock-skew acceptance case, not a historical-wire case.
- **C10** — partially met. `providerResponseTimestamp` is `NOT_DECLARED` on every response, so
  vendor-side availability is unmeasurable; `revision.state` is `BASELINE` with no prior digest,
  so retention/restatement is untested; `isAdjusted` is reported but never validated.
- **C12** — vendor qualification additionally requires interval coverage beyond `1D`. None of
  `5m`, `1h`, `1d` has an observed request/response pair.

**Disposition:** `OBSERVED — WIRE VERIFIED — DAILY DATES CORROBORATED`,
`NOT_VENDOR_QUALIFIED`, promotion withheld.

---

The four execution-host artifacts are **not committed** to this repository and never have been; every prior attempt's artifacts live only on the Windows host. This record therefore cites their paths and the one SHA-256 the tooling printed, and marks every other digest as unverified rather than inventing one.
