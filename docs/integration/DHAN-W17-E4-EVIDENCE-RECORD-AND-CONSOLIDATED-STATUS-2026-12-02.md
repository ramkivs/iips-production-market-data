# DHAN W-17 / E4 — Historical Wire Qualification · Evidence Record and Consolidated Status

**Workstream:** W-17 — Qualify the Dhan historical request/response per interval · **Gate:** E4
**Repository:** `ramkivs/iips-production-market-data`
**Record date:** 2026-12-02 · **Supersedes nothing** — this *appends to* `DHAN-W17-HISTORICAL-WIRE-QUALIFICATION-EXECUTION-PLAN-2026-12-02.md`, which remains valid as the planning record.
**Remediation relied upon:** PR #239 (`490cbdd`, merged `6d49554`)
**Machine-readable companions:** `evidence/dhan-w17-e4/request-manifest.json`, `evidence/dhan-w17-e4/target-identity.json`

> **SUPERSEDED IN DISPOSITION ONLY — 2026-12-03.** Historical Attempt 3 subsequently produced a raw vendor
> capture that joins to its own observation by correlation ID, so the `VL-RAW-01` limitation recorded in §2
> below is **closed going forward**. See
> [`DHAN-W17-E4-ATTEMPT3-ACCEPTANCE-AND-DISPOSITION-2026-12-03.md`](./DHAN-W17-E4-ATTEMPT3-ACCEPTANCE-AND-DISPOSITION-2026-12-03.md)
> and `evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json`.
>
> **This record is retained verbatim and is not rewritten.** Its findings were correct for attempt 2 on
> 2026-12-02 and remain the accurate history of that attempt. Qualification is still **NOT_VENDOR_QUALIFIED**,
> because 2026-11-26 and 2026-11-27 are still not confirmed as *traded* sessions from independent evidence —
> the third of the three conditions in §5 remains unmet.

> **Status: OBSERVED — PARTIALLY VERIFIED — NOT VENDOR-QUALIFIED.**
> A historical request **was** made (2026-12-02) and returned a well-formed response. It is **not** a qualification:
> the raw vendor exchange could not be independently verified, and the two requested dates are **not** confirmed traded sessions.
> No new Dhan request was made to produce this record.

---

## 0. Bottom line

| Question | Answer |
|---|---|
| Did a historical request succeed? | **Yes** — HTTP 200, 2 daily candles, semantic validation PASS |
| Is the wire independently verified? | **No** — no raw capture matches this correlation id (`VL-RAW-01` **BLOCKED**) |
| Are 26 & 27 Nov 2026 confirmed traded sessions? | **No** — affirmatively *scheduled*, and not a declared closure; independent post-session confirmation **not obtained** |
| Is W-17 vendor-qualified? | **No.** The three conditions are not jointly met |

These are **four independent axes** and must not be collapsed. The distinction the whole W-17 package exists to preserve is exactly this one: a successful retrieval is not a verified wire, and neither is a vendor qualification.

---

## 1. The actual offline revalidation result

Run against the existing attempt-2 observation. **No Dhan request was made**; this is a re-read of evidence already on disk.

```
classification   SUCCESS          (what the wire did)
semanticStatus   PASS             (returned values survived OHLCV/contract checks)
overallStatus    INCOMPLETE       (aggregate — a blocked check cannot be a pass)
wireValidation   INCOMPLETE
qualification    NOT_VENDOR_QUALIFIED
```

| | |
|---|---|
| **Total checks** | **23** |
| **PASS** | **19** |
| **FAIL** | **0** |
| **BLOCKED** | **1** |
| **INFO** | **3** |

Verified as arithmetically consistent: `19 + 0 + 1 + 3 = 23`, and the 23 check ids are enumerated in §1.3.

**Observation under revalidation**

| Field | Value |
|---|---|
| Correlation ID | `4c982ae1-3bd0-4a0d-a6e5-4f7c15ea1dd9` |
| Observation file | `observations/observation-1D-2026-12-02T13-49-46-374Z.json` (in the attempt-2 package) |
| `observation-latest.json` SHA256 | `779d6aefb9897546729cb1dd1924496515b1eb024c33ba6b06030b4c4cd8b50c` |
| Response body SHA256 | `bcf46edf45dea7fac222091472172c9ec80abcaea68cf6933b3fa43c3819c25e` |
| Content (provenance) digest | `sha256:cb8eb6dcadba77ad22c29c4884e64adc4f47cdc666544cb3ca29d368785b3b29` |
| Response size / duration | 2022 bytes / 2992 ms |
| Daemon route | `POST http://127.0.0.1:8791/v1/historical` — exactly one request, not retried |

**Request (caller + daemon-bound)**

```
caller fromDate 2026-11-26   caller toDate 2026-11-27   vendor-exclusive toDate 2026-11-28
{"companyId":"EQ_INFY_IN","exchangeSegment":"NSE_EQ","isin":"INE009A01021",
 "interval":"1D","fromDate":"2026-11-26","toDate":"2026-11-27"}
```

**Returned candles — read in exchange-local time (`Asia/Kolkata`)**

| # | `candleStart` (UTC) | **Session date (IST)** | Open | High | Low | Close | Volume |
|---|---|---|---|---|---|---|---|
| 1 | `2026-11-25T18:30:00.000Z` | **2026-11-26** | 1151 | 1185 | 1148.3 | 1183.1 | 6,676,971 |
| 2 | `2026-11-26T18:30:00.000Z` | **2026-11-27** | 1179 | 1179 | 1151.3 | 1151.3 | 10,015,114 |

Both instants are 00:00 IST. Reading them in UTC yields 25 & 26 Nov — the defect corrected in PR #239, which is why this record states the dates in exchange-local terms explicitly.

### 1.1 Generated validation output

A fresh, timestamped file — the originals are **not** overwritten:

```
validation-revalidated-<UTC-STAMP>.json
```

written by the revalidation pass, alongside the attempt-2 package. `w17-revalidate.mjs` writes only this name, refuses to overwrite, records the observation digest before and after (they match — the observation was not modified), and stores `revalidationProvenance.vendorRequestIssued: false`.

> **Evidence-location caveat.** The attempt-2 package
> (`evidence/dhan-w17-e4-diagnostic-20261202-attempt2`) and the raw capture directory are **not present in this
> checkout** — they are gitignored and live only on the execution host (`H:\IIPS\iips-production-market-data`).
> The figures above are the revalidation result reported from that host. The harness was verified in this
> checkout against a synthetic fixture built from these same values, and reproduced **23 checks / 19 PASS / 0 FAIL /
> 1 BLOCKED / 3 INFO → INCOMPLETE** exactly. The citation-ready SHA256 values are the ones recorded above.

### 1.2 What each axis means — do not collapse

| Axis | Field | This record |
|---|---|---|
| Daemon HTTP response | `response.httpStatus` | **200** |
| Structural + semantic validation | `semanticStatus` | **PASS** |
| Independent raw vendor evidence | `rawVendorEvidence` / `VL-RAW-01` | **BLOCKED** — unavailable |
| Vendor qualification | `qualification.vendorStatus` | **NOT_VENDOR_QUALIFIED** |

### 1.3 The 23 checks

`VL-OUT-01` `VL-OUT-02` `VL-OUT-03` · `VL-WIRE-01` `VL-WIRE-02` `VL-WIRE-03` `VL-WIRE-04` ·
`VL-STR-00`…`VL-STR-08` · **`VL-RAW-01` (BLOCKED)** · `VL-CAL-01` `VL-CAL-02` `VL-CAL-03` `VL-CAL-05` · `VL-SEM-01`

INFO: `VL-STR-08`, `VL-CAL-04`, `VL-CAL-05`.

---

## 2. Raw capture — `VL-RAW-01` BLOCKED

**Finding.** No raw capture matches correlation ID `4c982ae1-3bd0-4a0d-a6e5-4f7c15ea1dd9`. The only capture present is:

```
raw-exchange-47763905-49f1-4da8-bda9-9e7e92c45422-e1.json
```

| Field | That capture | Attempt 2 |
|---|---|---|
| Correlation ID | `47763905-49f1-4da8-bda9-9e7e92c45422` | `4c982ae1-3bd0-4a0d-a6e5-4f7c15ea1dd9` |
| Request window | caller `2026-12-02` … `2026-12-04` → wire `2026-12-05` | caller `2026-11-26` … `2026-11-27` → wire `2026-11-28` |
| Captured at | `2026-12-02T09:32:53.907Z` | request at `2026-12-02T13:49:46Z` |
| HTTP status | **400** | **200** |
| Vendor code | **`DH-907`** `Data_Error` — "System is unable to fetch data due to incorrect parameters or no data present" | none |
| Candles | none | 2 |

**The available capture belongs to the earlier HTTP 400 / DH-907 request. It is NOT evidence for attempt 2 and must never be presented as such.** `VL-RAW-01` is therefore reported `BLOCKED` — correctly. The validator refuses to substitute an unrelated capture, and this record explicitly declines to fabricate or re-associate one.

**Root cause (recorded in `evidence/dhan-w17-e4/README.md` §7.3a, PR #239).** Capture is armed by `IIPS_DHAN_HTTP_CAPTURE_PATH` in the **daemon's** environment. It was not in effect in the daemon process for attempt 2, so the capability was inert — by design, it never fails a call. This is an **operational omission at daemon start**, not a defect in the capture or correlation path. No code correction was made, and none is warranted.

**Consequence.** Attempt 2's wire evidence is verified only at the level of the daemon's *normalized response*, not the vendor's literal bytes. A `SUCCESS` classification from the normalized layer is not independent proof that Dhan returned those bytes.

---

## 3. Are 26 and 27 November 2026 confirmed traded sessions?

**No — not confirmed.** They are affirmatively **scheduled**, and they are **not** declared closures. Neither is the same thing as a confirmed traded session, and this record will not upgrade one into the other.

### 3.1 What the retained calendar says

`calendars/ipd-equity-2026.v2026-12-01.5.json` (`IPD-EQUITY-2026-BOUNDED`), NSE coverage `2026-11-01`…`2026-12-04`.

| Date | Status | `dayKind` | `evidenceGrade` | `confirmsScheduledSession` | `confirmsTradedSession` |
|---|---|---|---|---|---|
| 2026-11-26 | `OPEN` | `ORDINARY_TRADING_DAY` | `NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION` | **true** | **false** |
| 2026-11-27 | `OPEN` | `ORDINARY_TRADING_DAY` | `NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION` | **true** | **false** |

Both rows were authored **before** the sessions occurred (11-26 at 2026-11-25 16:11 IST; 11-27 at 2026-11-26 23:08 IST). The grade is honest about that: a forward session cannot carry post-session confirmation. Each row's `source` field states that post-session re-confirmation is required after close.

**One dated artefact is already evidenced on the 27-Nov row**: `NSE-PRESESSION-REPORTS-20261127` — begin-of-day files (`C_VAR1_27112026_1.DAT`, `eq_band_changes_27112026.csv`, `sme_bands_complete_27112026.csv`) were published for 27-Nov-2026. That establishes the exchange **prepared** the session; it does not establish that it traded.

### 3.2 Independent sources examined in this record (read-only)

| # | Source | What it establishes | Result |
|---|---|---|---|
| 1 | `nseindia.in/api/holiday-master?type=trading` — `CM` array, 24 entries | Declared 2026 equities closures | **Neither 26 nor 27 Nov present.** Nearest: 24-Nov (Sr. 23), then 25-Dec (Sr. 24). Both dates fall between them |
| 2 | `nseindia.in/resources/exchange-communication-holidays` — "Holidays for the calendar year 2026 – Equities", 16 weekday closures + 4 weekend + Muhurat | Declared closures and the closure model | **Neither 26 nor 27 Nov present** (Sr. 15 = 24-Nov, Sr. 16 = 25-Dec). Page states trading occurs "on all days of the week (except Saturdays and Sundays and holidays declared by the Exchange in advance)" — so a weekday absent from the list is **affirmatively scheduled** |
| 3 | `nseindia.in/all-reports` | The exchange's own dated daily-report inventory | Reports **are** published for 01-Dec and 02-Dec 2026. The page exposes only a recent window and **26/27-Nov are not in it** — not evidence of absence, only of the window's extent |
| 4 | `nsearchives.nseindia.in/archives/equities/mkt/MA271126.csv` and `MA261126.csv` (Market Activity Report) | Would directly evidence a session | **Not retrievable** — HTTP 500 from the fetch path |
| 5 | `nsearchives.nseindia.com/products/content/sec_bhavdata_full_26112026.csv` (full bhavcopy) and `.../content/indices/ind_close_all_26112026.csv` (index daily snapshot) | Would directly evidence traded prices/volumes | **Not retrievable** — HTTP 500 from the fetch path |

### 3.3 Assessment

Sources 1 and 2 are **primary** and conclusive on one point: **26 and 27 November 2026 are not declared NSE equities closures.** That is a *negative* confirmation — it rules out a holiday, and it places both dates inside the ordinary Mon–Fri pattern.

It does **not** establish traded sessions. The confirmatory artefact — a dated post-session report showing actual trades for those dates — was **not obtained**. Sources 4 and 5 are precisely the files that would settle it, and the archive endpoints did not respond from this environment.

**Therefore: `confirmsTradedSessions` remains `false`, and `claimsTradingSessionCompleteness` remains `false`.** Two corroborations point the right way and neither is the required artefact:

1. Dhan returned two candles with non-zero volume (6,676,971 and 10,015,114) for those sessions.
2. The calendar already evidences published begin-of-day files for 27-Nov.

Both are **consistent with** traded sessions. Neither is an NSE post-session report, and the vendor's own response cannot be used to prove the sessions it returned were real without begging the question. Recording either as confirmation would be exactly the inference this package forbids.

**Residual risk if unconfirmed.** A session that was scheduled but did not trade (an unannounced disruption) would still be graded `OPEN` by the calendar. Volume in the vendor response argues against that, but only the exchange can confirm it.

---

## 4. Consolidated W-17 E4 status

| # | Element | State | Evidence |
|---|---|---|---|
| 1 | Planning / candidate window fixed | **DONE** | `...EXECUTION-PLAN-2026-12-02.md`; PR #232 |
| 2 | Preparation package + self-test | **DONE** — 41/41 | `evidence/dhan-w17-e4/`; PR #233 |
| 3 | Calendar coverage for the window | **DONE** | `calendars/...v2026-12-01.5.json`; PR #234 |
| 4 | Raw HTTP capture wired at transport seam | **DONE** | `dhan_http_capture.ts`; PR #235 |
| 5 | Original request executed → HTTP 400 / DH-907 | **RECORDED, INCONCLUSIVE** | correlation `47763905…` |
| 6 | Completed-session diagnostic attempt 1 | **FAILED (transport)** | correlation `a8d43e50…`; `LIVE_REQUEST_ATTEMPTED.txt` preserved |
| 7 | Completed-session diagnostic attempt 2 | **HTTP 200, 2 candles** | correlation `4c982ae1…` |
| 8 | Validation-layer corrections | **DONE** | PR #239 (`6d49554`) |
| 9 | Offline revalidation | **INCOMPLETE** — 19/0/1 | §1 |
| 10 | Raw wire independently verified | **BLOCKED** | §2 — no matching capture |
| 11 | Dates confirmed as traded sessions | **NOT CONFIRMED** | §3 |
| 12 | Vendor qualification | **NOT VENDOR-QUALIFIED** | §5 |

### 4.1 Distinctions preserved

- **Successful retrieval ≠ verified wire.** The HTTP 200 and the two candles are established at the daemon's normalized layer. Without a matching capture, Dhan's literal response bytes are unverified.
- **Verified wire ≠ qualification.** Even a digest-verified capture would leave qualification open, because…
- **`OPEN` ≠ traded.** The calendar confirms sessions were *scheduled*; nothing obtained so far confirms they *traded*.
- **`SUCCESS` ≠ `PASS`.** `classification: SUCCESS` describes the wire only; the aggregate is `INCOMPLETE`.

---

## 5. Final disposition

**W-17 E4: `OBSERVED — PARTIALLY VERIFIED — NOT VENDOR-QUALIFIED`.**

The request/response contract held on the completed-session window: HTTP 200, a well-formed D02 envelope, two candles, all structural and semantic checks clean (`semanticStatus: PASS`). That is a materially better position than the DH-907 rejection, and it is the first positive historical evidence W-17 has had.

It is **not** a qualification. Qualification requires all three of:

1. an observed, contract-conforming response — **met**;
2. independently verified raw vendor evidence — **not met** (`VL-RAW-01` BLOCKED);
3. dates confirmed as **traded** sessions from independent evidence — **not met**.

Two of three are outstanding, so the aggregate is `INCOMPLETE` and the qualification is withheld.

### 5.1 What would close it

| Blocker | Closure action | Authorisation needed |
|---|---|---|
| `VL-RAW-01` BLOCKED | Restart the daemon **with `IIPS_DHAN_HTTP_CAPTURE_PATH` set in the daemon's environment**, then re-issue the historical request; a matching capture can then be joined and digest-verified | **New vendor request** — not authorised by this task |
| `confirmsTradedSessions: false` | Obtain a dated NSE post-session artefact for 26 & 27 Nov 2026 (Market Activity Report `MA261126.csv` / `MA271126.csv`, full bhavcopy `sec_bhavdata_full_*`, or the index daily snapshot) and re-grade the rows — or leave them forward-graded permanently | Read-only retrieval; no vendor request |

Neither action is taken here. Both are recorded so the next authorised step is unambiguous.

---

## 6. What this record does not do

- It does **not** issue a Dhan request, read a credential, or consume quota. **Quota consumed by this record: 0.**
- It does **not** fabricate, re-associate or infer a raw capture. The DH-907 capture stays attached to its own correlation id.
- It does **not** modify the attempt-2 observation, the original observation, or any prior validation output.
- It does **not** upgrade a forward-session grade to a confirmed traded session.
- It does **not** amend the calendar. `2026-11-26`/`2026-11-27` keep their existing forward grade until independent post-session evidence is obtained through the governed calendar process.
- It does **not** supersede the planning record, which stays valid as planning.

---

## 7. Evidence references

| Reference | Location |
|---|---|
| Planning record | `docs/integration/DHAN-W17-HISTORICAL-WIRE-QUALIFICATION-EXECUTION-PLAN-2026-12-02.md` |
| Request manifest | `evidence/dhan-w17-e4/request-manifest.json` |
| Target identity | `evidence/dhan-w17-e4/target-identity.json` |
| Runbook (incl. §7.3a capture finding) | `evidence/dhan-w17-e4/README.md` |
| Envelope schema | `evidence/dhan-w17-e4/schemas/w17-observation-envelope.schema.json` |
| Validator | `evidence/dhan-w17-e4/scripts/w17-validate.mjs` |
| Revalidation harness | `evidence/dhan-w17-e4/scripts/w17-revalidate.mjs` |
| Calendar snapshot | `calendars/ipd-equity-2026.v2026-12-01.5.json` |
| Remediation commit | `490cbdd` — PR #239, merged `6d49554` |
| Attempt-2 observation | `evidence/dhan-w17-e4-diagnostic-20261202-attempt2/observations/observation-1D-2026-12-02T13-49-46-374Z.json` *(execution host)* |
| Attempt-1 marker | `evidence/dhan-w17-e4-diagnostic-20261202/LIVE_REQUEST_ATTEMPTED.txt` *(execution host — preserved unchanged)* |
| Raw capture (DH-907, **not** attempt 2) | `evidence/dhan-w17-e4/observations/raw-exchanges/raw-exchange-47763905-49f1-4da8-bda9-9e7e92c45422-e1.json` *(execution host)* |
