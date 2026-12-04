# W-17 E4 O3 — Thyrocare Historical Qualification: Windows Execution Runbook

**Baseline:** `main` @ `da7a376` (PR #253 merged), remediated on `arena/a7540191-iips-production-market-data`
**Prepared:** 2026-12-03 · **Remediated:** 2026-12-01 (gap-closure pass)
**Vendor requests made while preparing or remediating this:** **0**
**Disposition at start: `NOT_VENDOR_QUALIFIED`** · **Reachability: `UNMEASURED`**

> **Status: all four blocking gaps are now CLOSED in the repository.** The preflight that
> previously reported `pass=25 fail=1 blocked=6` (exit 1) now reports **`pass=26 fail=0
> blocked=6` (exit 0)**, and the execution and comparison scripts previously listed as
> "required" now exist and are tested. §0 records what changed and how it was verified; the
> remaining `BLOCKED` gates are the expected off-host environment gates, resolved on Windows.

---

## 0. Blocking findings — all closed, with the verification that closed them

**Before remediation** the preflight on merged `main` returned **`pass=25 fail=1 blocked=6`**,
exit code **1**. **After remediation** it returns **`pass=26 fail=0 blocked=6`**, exit code
**0**. The four gaps and their closure:

| # | Gap | Was | Now | Verified by |
|---|---|---|---|---|
| 1 | Calendar pointer drift | manifest pinned `2026-12-01.5`, tree resolved `.7` → `PF-CAL-02` FAIL | Repointed to `2026-12-03.7` **with a recorded `calendarRepoint` block** | `PF-CAL-02 PASS`; `O3-GAP-1` tests |
| 2 | Stale target identity | `interval":"1D"` template, INFY-only | Corrected `wireShape` (`expiryCode`, no `interval`, exclusive boundary) + `targets.{THYROCARE,INFY_CONTROL}` | `PF-ID-00..05 PASS`; `O3-GAP-2` tests |
| 3 | No execution script | `scripts/thyrocare/` absent | `Invoke-W17E4-Thyrocare.ps1` (both targets) | `O3-GAP-3` tests |
| 4 | No comparison | no compare artifact | `w17-thyrocare-compare.mjs` with `--selftest` | `--selftest PASS (12 assertions)`; `O3-GAP-4` tests |

Remaining non-PASS gates are **environmental only** and are the point of running on Windows:

| Gate | Status | Cause | Resolved at |
|---|---|---|---|
| `PF-CFG-01`, `PF-CRED-01/03/04/05`, `PF-CAP-02` | BLOCKED (6) | No credentials, no daemon, no capture path off-host | §2, §3 on the Windows host |

### 0.1 `PF-CAL-02` — calendar pointer drift — **CLOSED**

The preflight resolves the **newest** snapshot in `calendars/` and compares it to the manifest:

```
[FAIL] PF-CAL-02  Resolved calendar snapshot agrees with the manifest record
       resolved v2026-12-03.7 vs manifest 2026-12-01.5
```

This is *pre-existing drift*, not caused by PR #253 — `request-manifest.json` has pinned
`2026-12-01.5` since before the `.6` re-grade and was deliberately left alone then
(its `crossReference.calendarRegrade.whyThisManifestStillCitesDotFive` explains why for
Attempt 3). But **this run is a different execution** and the manifest must describe it
honestly.

**Applied in the repository:**

- `calendarAssessment.calendarPath` → `calendars/ipd-equity-2026.v2026-12-03.7.json`
- `calendarAssessment.calendarVersion` → `2026-12-03.7`
- `calendarAssessment.calendarAsOf` → `2026-12-04`
- `calendarAssessment.calendarRepoint` → **new**: records `from`, `to`, `why`, and
  `whyDotSixPrecedentDoesNotApply` (the `.6` snapshot kept `.5` because there was executed
  observation provenance to preserve; this window was never executed, so nothing is rewritten)
- `revision` → `2026-12-03.o3-thyrocare.3`

`candidateWindow`, `requestAuthorization` and `recordStatus` were **not** touched.

**Verification:** `PF-CAL-02 PASS` (`resolved v2026-12-03.7 vs manifest 2026-12-03.7`), and
`O3-GAP-1` asserts the pointer is the current snapshot, the referenced file exists, and the
repoint is recorded rather than silent.

> **Side effect you should know about:** three pre-existing suites
> (`dhan_w17_preparation_package`, `dhan_w17_attempt3_acceptance`,
> `dhan_w17_traded_session_evidence`) had hard-coded `.5` as an assertion *because they read
> the manifest pointer*. They in fact describe **historical** facts — the grade of 26/27 Nov
> **as the `.5` snapshot recorded it**. Those assertions were narrowed to the historical
> constant, and a new regression test now pins the `.5` grading specifically, so a future
> repoint cannot silently rewrite the attempt-3 acceptance record. This is a test correction,
> not a weakening: the "never graded from a vendor candle" invariant is now asserted
> explicitly against both grades.

### 0.2 `target-identity.json` is stale after PR #253 — **CLOSED**

**Before:** `wireShape.observedBodyTemplate` still carried `"interval":"1D"` and described
**INFY only**, so `w17-execute.mjs` would have sent an INFY request with an obsolete body.

**Applied in the repository:**

| Field | Now |
|---|---|
| `revision` | `2026-12-03.o3-thyrocare.2` |
| `wireShape.observedBodyTemplate` | `{"securityId":"1594",…,"expiryCode":0,"fromDate":"2025-11-14","toDate":"2025-12-13"}` — **no `interval`, explicit `expiryCode`** |
| `wireShape.documentedFieldSet` | `exchangeSegment, expiryCode, fromDate, instrument, securityId, toDate` |
| `wireShape.fieldsDeliberatelyAbsent` | `interval` — with the reason (separate `/charts/intraday` path) |
| `wireShape.boundary` | `EXCLUSIVE`; `vendorToDate = callerToDate + 1 calendar day` |
| `wireShape.unobservedWarning` | the corrected body has **never** been observed on the wire |
| `targets.THYROCARE` | `EQ_THYROCARE_IN` / `NSE_EQ` / `INE594H01019` / **`17032`** / 2025-11-14..2025-12-12 / excl. `2025-12-13` / 21 expected bars / 2:1 bonus, share ratio 3, D04 factor `0.3333333333333333` / frozen sha256 `c03acf3c…` |
| `targets.INFY_CONTROL` | `EQ_INFY_IN` / `NSE_EQ` / `INE009A01021` / **`1594`** (BSE `500209`) / **same window** |
| `requestBudget` | `historicalRequests: 2` (1 + 1), no retry |
| `noVendorActivityByThisRecord` | `liveRequestPerformed: false`, `quotaConsumed: 0` |
| legacy `target` | **preserved verbatim** (`EQ_INFY_IN`), plus a `supersededBodyTemplate` marker — nothing deleted |

**Verification:** `PF-ID-00`…`PF-ID-05` all PASS; `O3-GAP-2` asserts both identities, the
absence of `interval` in the template, the presence of `expiryCode`, the declared field set,
the preserved legacy block, the 2-request budget and the untouched frozen digest.

### 0.3 `PF-REQ-05` — still PASS, and now guarded by a test

`w17-preflight.mjs:568-585` builds a body for **every** interval including `1m`:

```js
for (const iv of ['1m','5m','15m','1h']) { dto.buildDhanHistoricalRequestBody({..., interval: iv, ...}) }
```

Before #253 those calls produced a body. **After #253 they should still produce a body** — the
guard lives in `validateDhanHistoricalRequest`, not in the builder. If you "fix" the builder to
reject non-daily input, this gate **breaks**. Verify the preflight still shows
`PF-REQ-05 … PASS` after any such change; if it goes FAIL, the guard was misplaced.

**Verified after remediation:** `PF-REQ-04 PASS`, `PF-REQ-05 PASS`, `PF-REQ-06 INFO` — the
guard was not moved. `w17_e4_o3_thyrocare_execution.test.ts` additionally asserts that the
builder still does not emit `interval` and that the `1D` rejection still lives in the DTO
validator, so this property cannot regress silently.

### 0.4 The historical wire body is now **unobserved in its new shape**

PR #253 changed the outbound body to:

```json
{"securityId":"17032","exchangeSegment":"NSE_EQ","instrument":"EQUITY",
 "expiryCode":0,"fromDate":"2025-11-14","toDate":"2025-12-13"}
```

**No request has ever carried `expiryCode` or omitted `interval`.** Every prior observation
(attempts 1–3) used the old shape. Treat `HTTP 400 / DH-905` or Data-API `814 Invalid Request`
on this run as **schema feedback about the new body**, and record it as such — not as an
availability finding.

---

## 1. Windows repository synchronization and build

**Where:** `H:\IIPS\iips-production-market-data` (IPD checkout), admin PowerShell.

### 1.1 Sync to the merged baseline

```powershell
cd H:\IIPS\iips-production-market-data
git fetch origin main
git checkout main
git pull --ff-only origin main
git log --oneline -1
git status --porcelain
```

**Expected**

```
da7a376 Merge pull request #253 from ramkivs/arena/a7540191-iips-production-market-data
```
…and **no output** from `git status --porcelain`.

**Gate:** HEAD must be `da7a376`. Confirm the correction is actually present:

```powershell
Select-String -Path .\src\providers\dhan\dhan_historical_dto.ts -Pattern "expiryCode: DHAN_HISTORICAL_EQUITY_EXPIRY_CODE","request.interval !== '1D'"
```
**Expected:** both patterns match (lines ~214 and ~101). If not, you are on the wrong commit.

> **Do not** use `windows-setup\01-Fresh-Clone-And-Install.ps1` for this. Its commit pin is
> `b605a61458a655bb555c6f340332fcf77a85c870` (`windows-setup\Iips-Common.ps1:35`), which is far
> behind `da7a376`; it would clone an old tree and report drift. Use it only for a brand-new
> machine, and expect its pin check to complain.

### 1.2 Build

```powershell
cd H:\IIPS\iips-production-market-data\windows-setup
powershell -ExecutionPolicy Bypass -File .\07-Prepare-DepthCapture.ps1 -Build
```

**Source:** `windows-setup\07-Prepare-DepthCapture.ps1` (existing). **Expected:** reports the
compiled module present, exits 0.

Equivalent and faster if you prefer: `npm.cmd run build:tsc` in the IPD root. The full
`npm.cmd run build` also works but takes considerably longer.

**Gate:** `dist\src\providers\dhan\dhan_local_daemon.js` and
`dist\src\providers\dhan\dhan_historical_dto.js` both exist and are newer than their sources
(that is preflight `PF-REPO-02/03/04`).

---

## 2. Preflight

### 2.1 Offline structural preflight (run this first, no daemon needed)

```powershell
cd H:\IIPS\iips-production-market-data
node .\evidence\dhan-w17-e4\scripts\w17-preflight.mjs --no-daemon
```

**Source:** `evidence/dhan-w17-e4/scripts/w17-preflight.mjs` (existing, 36 gates).

**Expected on a correctly-prepared host** — everything PASS/INFO, **except** any gate you have
not yet resolved. Today, off-host, it reports:

```
→ FAIL (pass=25 fail=1 blocked=6)
```

Target state before proceeding: **`fail=0`**. The six BLOCKED are environmental and clear on
the Windows host once §3 sets the environment; `PF-CAL-02` clears only after §0.1.

Key gates to read:

| Gate | Expected detail |
|---|---|
| `PF-REPO-01` | `head=da7a376…` |
| `PF-ID-00` … `PF-ID-05` | identity complete, `target-identity.json` agrees with registry |
| `PF-CAL-01` | `IPD-EQUITY-2026-BOUNDED v2026-12-03.7 parsed; 111 explicit day rows` |
| `PF-CAL-02` | **must become PASS** after §0.1 |
| `PF-REQ-01` | `caller … → wire toDate=… (expected …)` |
| `PF-CAP-02` | **PASS** only when `IIPS_DHAN_HTTP_CAPTURE_PATH` is set in the daemon's session |
| `PF-OUT-01/03` | output dirs ready; `capture-template.json` absent by design |

**Artifacts:** `evidence\dhan-w17-e4\preflight\preflight-<stamp>.json` and
`preflight-latest.json`.

### 2.2 Prove the daemon writes captures (existing script, one request when `-Execute`)

```powershell
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-DaemonCaptureConfig.ps1
```

**Expected:** read-only checks, ends `NOT_PROVEN` **by design**. Read the `vendorEgressMode` it
prints — if it is `DISABLED_PRE_ACCESS`, a proof is impossible and the script says
`CAPTURE_UNPROVABLE_BY_THIS_DAEMON`.

```powershell
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\attempt3\Test-W17E4-DaemonCaptureConfig.ps1 -Execute
```

**This spends 1 vendor request** (a quote probe, not historical). Exit 3 = unprovable, no probe
spent.

---

## 3. Environment and daemon start — the critical step

**Where:** `windows-setup`, **in the same window**, in this order. The daemon inherits this
session's environment (`Iips-Common.ps1:922` `Set-Item Env:\` → `:884` `lpEnvironment = NULL`).

```powershell
cd H:\IIPS\iips-production-market-data\windows-setup
powershell -ExecutionPolicy Bypass -File .\06-Stop-IipsServers.ps1
```
**Expected:** `ports released : 4 / 4`

```powershell
$env:IIPS_MARKET_DATA_TRANSPORT_TOKEN = '<your transport token>'
$env:IIPS_DHAN_HTTP_CAPTURE_PATH = 'H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\observations\raw-exchanges'
$env:IIPS_TRADING_CALENDAR_PATH = 'H:\IIPS\iips-production-market-data\calendars\ipd-equity-2026.v2026-12-03.7.json'

powershell -ExecutionPolicy Bypass -File .\03-Start-IipsServers.ps1 -StartMarketDataDaemon
```

**Calendar path:** use **`2026-12-03.7`**, not the `.5` in the old runbook. `.7` is the snapshot
that carries the Thyrocare window; `.5` has **no 2025 rows at all** and the 2025 dates would
attribute as missing coverage.

**Expected:** 3 services started, PID manifest written, port 8791 listening.
**If not:** `H:\IIPS\logs\services-<stamp>\ipd-market-data-daemon.err.log`.

---

## 4. Execution — Thyrocare primary + INFY control

### 4.1 What exists, and why the two new scripts were needed

`Invoke-W17E4-Attempt3.ps1` is the pre-existing script that issues a real historical request, and
it has **exactly one** frozen window slot:

```powershell
CompanyId='EQ_INFY_IN'; Isin='INE009A01021'; SecurityId='1594'
CallerFromDate='2026-11-26'; CallerToDate='2026-11-27'; VendorExclToDate='2026-11-28'
```
*(`Invoke-W17E4-Attempt3.ps1:71-78`, doubled at `:169-174`)*

`w17-execute.mjs` cannot be used either: **`EX-GATE-04` hard-asserts**
`2026-12-02..2026-12-04 → 2026-12-05` (`w17-execute.mjs:138-142`), and it reads identity from
`target-identity.json`. Neither can express a 2025 corporate-action window for a second
instrument, so two scripts were **written and committed** in the gap-closure pass:

| Artifact | Path | State |
|---|---|---|
| Execution | `evidence/dhan-w17-e4/scripts/thyrocare/Invoke-W17E4-Thyrocare.ps1` | **implemented** |
| Comparison | `evidence/dhan-w17-e4/scripts/thyrocare/w17-thyrocare-compare.mjs` | **implemented, selftest green** |

`Invoke-W17E4-Attempt3.ps1` and `w17-execute.mjs`/`w17-validate.mjs`/`w17-revalidate.mjs` are
**untouched** — attempt-3 remains reproducible exactly as it was.

### 4.2 `Invoke-W17E4-Thyrocare.ps1` — implemented

| Property | Value |
|---|---|
| Path | `evidence\dhan-w17-e4\scripts\thyrocare\Invoke-W17E4-Thyrocare.ps1` |
| Parameters | `-Target <THYROCARE\|INFY_CONTROL>` (`ValidateSet`), `-Execute`, `-IpdRoot`, `-PackageRoot`, `-CaptureDir`, `-DaemonHost`, `-DaemonPort`, `-Interval`, `-TimeoutMs` |
| THYROCARE | `EQ_THYROCARE_IN` / `NSE_EQ` / `INE594H01019` / securityId **`17032`** / `2025-11-14` .. `2025-12-12` / vendor-exclusive **`2025-12-13`** / 21 expected bars |
| INFY_CONTROL | `EQ_INFY_IN` / `NSE_EQ` / `INE009A01021` / securityId **`1594`** / **same 2025 window** |
| Package | `$PackageRoot\<Target>\` — one package, and so one one-shot marker, **per target** |
| One-shot marker | `LIVE_REQUEST_ATTEMPTED.txt`, written **before** the POST (step 05, request is step 06); a second `-Execute` in the same package exits **3** |
| Requests | `requestsIssued = 1`, `retried = $false` — one POST, no retry on any outcome |
| Interval guard | `if ($Interval -ne '1D')` → refuse **before** any transport, naming `/charts/intraday` |
| Credential | never read or logged; the daemon owns it |
| Exit codes | `0` ok/dry-run · `2` guard failure · `3` package already used · `4` request failed |

Preserved preflight gates from attempt 3: token presence, PID/health, capture-path writability,
field-by-field body composition, and capture join by `correlationId` (`X-IIPS-Action-Id`).

**Identity is verified, not invented** — both listings are `QUALIFIED` in
`evidence/dhan-p7/qualification-manifest.json` and agree with
`evidence/dhan-p7/source/api-scrip-master-detailed.csv`:

```
EQ_THYROCARE_IN  NSE_EQ  INE594H01019  dhanSecurityId 17032  "THYROCARE TECH LTD"   (BSE 539871)
EQ_INFY_IN       NSE_EQ  INE009A01021  dhanSecurityId 1594                          (BSE 500209)
```

### 4.3 Dry run first (both targets, writes nothing, no egress)

```powershell
cd H:\IIPS\iips-production-market-data
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\thyrocare\Invoke-W17E4-Thyrocare.ps1 -Target THYROCARE
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\thyrocare\Invoke-W17E4-Thyrocare.ps1 -Target INFY_CONTROL
```

**Expected** — the body is the **daemon-bound (caller) payload** and is `interval`-bearing:

```
[02-request]
endpoint      : POST http://127.0.0.1:8791/v1/historical
body          : {"companyId":"EQ_THYROCARE_IN","exchangeSegment":"NSE_EQ","isin":"INE594H01019","interval":"1D","fromDate":"2025-11-14","toDate":"2025-12-12"}
caller window : 2025-11-14 .. 2025-12-12 (inclusive)
vendor bound  : toDate=2025-12-13 (exclusive; the daemon derives this)
[OK]  daemon-bound body matches the authorised body field-for-field
...
[05-one-shot]
[OK]  no marker present -- this package has not been used

[DRY RUN -- nothing sent, nothing written]
```

> **Do not read `interval` in that echo as a contract violation.** The script posts to the
> **daemon**, whose `/v1/historical` payload is the caller-side DTO and legitimately carries
> `interval:"1D"`. The **vendor** body is different: after the `11012c2` correction it gains
> `expiryCode: 0` and drops `interval` entirely, and it is **derived inside the daemon**. The
> script prints that warning itself. Verify the vendor shape in the raw capture (§5.4), never in
> this echo. The `1D`-only guard runs **before** any transport, so no other interval can reach
> the wire from here.

An `INFY_CONTROL` dry run is identical with `EQ_INFY_IN` / `INE009A01021` and the **same**
`2025-11-14 .. 2025-12-12` window.

### 4.4 The two live requests

```powershell
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\thyrocare\Invoke-W17E4-Thyrocare.ps1 -Target THYROCARE -Execute
powershell -ExecutionPolicy Bypass -File .\evidence\dhan-w17-e4\scripts\thyrocare\Invoke-W17E4-Thyrocare.ps1 -Target INFY_CONTROL -Execute
```

**Request count: exactly 2 vendor historical requests.** No retry, on any outcome. If you also
ran §2.2 `-Execute`, the run total is **3**.

**Expected (THYROCARE):** `HTTP 200`, **`returnedCandleCount: 21`**, capture joined.
**Expected (INFY_CONTROL):** `HTTP 200`, a comparable count over the same 21-session window.

The observation records land at:

```
evidence\dhan-w17-e4-o3-thyrocare\THYROCARE\observations\observation-*.json
evidence\dhan-w17-e4-o3-thyrocare\INFY_CONTROL\observations\observation-*.json
```

### 4.5 Compare against the frozen expectations — implemented

`w17-thyrocare-compare.mjs` is committed and its selftest passes. **Run it once, after each
observation**, before drawing any conclusion:

```powershell
cd H:\IIPS\iips-production-market-data

node .\evidence\dhan-w17-e4\scripts\thyrocare\w17-thyrocare-compare.mjs --selftest

node .\evidence\dhan-w17-e4\scripts\thyrocare\w17-thyrocare-compare.mjs ^
  --observation .\evidence\dhan-w17-e4-o3-thyrocare\THYROCARE\observations\<file>.json ^
  --control     .\evidence\dhan-w17-e4-o3-thyrocare\INFY_CONTROL\observations\<file>.json ^
  --out         .\evidence\dhan-w17-e4-o3-thyrocare\comparison
```

`--selftest` must print `[selftest] PASS - 12 assertions`. It exits `0` on completion for any
verdict, `2` on usage/IO error, `1` on selftest failure.

What it does, in order:

1. **Bar coverage** — extracts `result.timestamp` / `result.close`, maps epoch instants to
   exchange-local dates, and reports `bars returned : N of 21 expected`, plus explicit
   `missing`, `duplicates` and `unexpected` date lists. A short series is reported, never padded.
2. **Frozen join** — reads
   `evidence/dhan-w17-e4/corporate-actions/thyrocare-bonus-2025-11-28-frozen-expectations.json`
   (sha256 `c03acf3c…`) and compares the two sanity-band closes rather than restating them.
3. **The discriminator** — computes the ex/cum close ratio across the 2025-11-28 ex-date and
   centres it against the **two distinct quantities**, which it deliberately keeps separate:

   | Quantity | Meaning | Value |
   |---|---|---|
   | **share ratio** | 2:1 bonus → shares triple | **3** |
   | **D04 factor** | applied to *raw* to get *adjusted* | **⅓** (`0.3333333333333333`) |
   | **raw centre** | unadjusted expectation | `1 / shareRatio` = **0.3333** |

   Tolerance `0.15`:

   - ratio ≈ **0.333** → `VENDOR_SERVES_RAW`
   - ratio ≈ **1.0** → `VENDOR_SERVES_ADJUSTED`
   - anything else → `INDETERMINATE` (no vote is cast)

   Conflating `1/factor` with the unadjusted centre was an error earlier in this work item; the
   script names both and the test suite asserts they stay separate.

4. **Disposition** — always prints `disposition : NOT_VENDOR_QUALIFIED`. A successful
   comparison **cannot** upgrade it; only a completed acceptance review can (§7).

---

## 5. Expected results and comparison

### 5.1 Frozen expectations (pre-registered, do not edit)

`evidence\dhan-w17-e4\corporate-actions\thyrocare-bonus-2025-11-28-frozen-expectations.json`
sha256 **`c03acf3c8b6d629713cb1b27e14e923b23f2d7888e2f2f165135be77c62e3221`**

| Quantity | Frozen value |
|---|---|
| Expected sessions / bars | **21 / 21** |
| Expected window | 2025-11-14 .. 2025-12-12, vendor-exclusive 2025-12-13 |
| D04 factor | **0.3333333333333333** (exactly ⅓) |
| Convention | `adjusted = raw × factor` |
| Ex-date / cum-date | 2025-11-28 / 2025-11-27 |
| Portfolio | 13 → **39** shares |

### 5.2 The discriminating comparison

There is **no adjustment toggle** (established in `faf65dc`). One series is returned; its shape
is the test:

| Observation | Unadjusted (raw) | Already adjusted |
|---|---|---|
| 2025-11-27 close | ~₹1,475.10 | ~₹491.70 |
| 2025-11-28 | ~₹491.70 | continuous with prior close |
| One-session return | **≈ −66.6%** | small, order ±1–4% |

Then apply `raw × ⅓` and check the transition flattens. NSE corroboration for 2025-11-27/28 is
in the frozen record and in published exchange data — the vendor bytes must agree with them, not
replace them.

**This is what `w17-thyrocare-compare.mjs` automates (§4.5).** Its `--selftest` proves the
discriminator both ways on synthetic series: a ⅓ step yields `VENDOR_SERVES_RAW`, a continuous
series yields `VENDOR_SERVES_ADJUSTED`, and a 20-of-21 series reports the missing date **and
still reports the verdict** rather than silently passing. Use the script's output as the
recorded result; do not hand-compute and do not edit the frozen JSON.

### 5.3 Verdict table

| If the series shows | Then |
|---|---|
| ~−66.6% step at 2025-11-28 | vendor returns **raw**; D04 must apply ⅓ |
| Continuous transition | vendor returns **adjusted**; D04 must **not** double-apply |
| Neither (e.g. a different step) | the factor or the event is misidentified — stop and re-derive |

---

## 6. Evidence locations and verification

```
evidence\dhan-w17-e4\observations\
├── observation-1D-<stamp>.json              ← normalized record
├── observation-latest.json                  ← stable-name copy
└── raw-exchanges\
    └── raw-exchange-<correlationId>-e1.json ← the vendor's literal bytes
validation\
└── validation-revalidated-<stamp>.json
```

**Verify (existing script, offline):**

```powershell
node .\evidence\dhan-w17-e4\scripts\w17-revalidate.mjs `
  --observation "H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\observations\observation-latest.json" `
  --raw-capture-dir "H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\observations\raw-exchanges" `
  --out "H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\thyrocare-validation"
```

**Expected**

```
classification: SUCCESS
semanticStatus: PASS
overallStatus:  PASS          ← only if the capture was found AND verified
wire verdict:   PASS
qualification:  NOT_VENDOR_QUALIFIED
→ PASS (pass=23 fail=0 blocked=0)
```

**Confirm the new wire shape actually went out** — this is the PR #253 check:

```powershell
$cap = Get-ChildItem .\evidence\dhan-w17-e4\observations\raw-exchanges\*.json | Sort-Object LastWriteTime | Select-Object -Last 1
Get-Content $cap.FullName | Select-String -Pattern '"expiryCode":0','"interval"'
```
**Expected:** `"expiryCode":0` **present**; `"interval"` **absent** from the vendor request body.
If `interval` is present, the daemon is running a pre-#253 build — rebuild (§1.2) and note that
the observation describes the old body.

**Verify frozen evidence is untouched:**

```powershell
Get-FileHash .\evidence\dhan-w17-e4\corporate-actions\thyrocare-bonus-2025-11-28-frozen-expectations.json -Algorithm SHA256
```
**Expected:** `C03ACF3C8B6D629713CB1B27E14E923B23F2D7888E2F2F165135BE77C62E3221`

---

## 7. Post-execution acceptance and failure interpretation

### 7.1 Acceptance checks

| # | Check | Pass condition |
|---|---|---|
| A1 | Both requests returned HTTP 200 | reachability **established** for the window |
| A2 | `returnedCandleCount == 21` | full window served |
| A3 | Every returned date ∈ the 21 expected sessions | no weekend bars; range handling correct |
| A4 | Raw capture present and joined by correlation id | `VL-RAW-01` closes |
| A5 | Raw vendor body carries `expiryCode`, not `interval` | #253 confirmed on the wire |
| A6 | Ex-date shape matches §5.2 | adjustment status determined |
| A7 | `w17-revalidate` → `PASS (pass=23 fail=0 blocked=0)` | offline verification clean |

### 7.2 Failure interpretation — read this before retrying

| Symptom | Meaning | Do **not** conclude |
|---|---|---|
| `HTTP 400` / `DH-905` | new body rejected by vendor schema | that data is unavailable |
| Data API `814 Invalid Request` | documented "invalid request" | that the window is out of retention |
| Data API `811 Invalid Expiry Date` | `expiryCode` semantics rejected | that Thyrocare is unqualified |
| `HTTP 401` | transport token unset in the daemon's session | a credential problem at the vendor |
| `HTTP 500/502` | daemon-side; check the err log | a vendor availability finding |
| `captures matching <uuid>: 0` | historical path did not capture | that the wire was verified |
| `returnedCandleCount != 21` | a different observation — **record it**, do not retry | that the window is wrong |
| `overallStatus: INCOMPLETE`, `VL-RAW-01 BLOCKED` | contract held, raw bytes unverified | a pass |

**Retry policy:** none. The one-shot marker exists per package. A new attempt needs a **new
`-PackageDir`**; never delete a marker.

### 7.3 What each outcome establishes — and what it does not

| Outcome | Establishes | Does **not** establish |
|---|---|---|
| 2× HTTP 200, 21 bars, capture verified | reachability **measured**; wire contract held | vendor qualification |
| Ex-date step ≈ −66.6% | vendor serves **raw** | that D04 is correctly wired end-to-end |
| Continuous transition | vendor serves **adjusted** | that D04 must skip the factor (verify, then decide) |

**Disposition stays `NOT_VENDOR_QUALIFIED` even on a clean pass.** Qualification needs more than
two successful reads; and success of a request is not evidence of adjustment correctness.

---

## 8. Summary — existing vs new

| Step | Artifact | State |
|---|---|---|
| Sync + build | `windows-setup\07-Prepare-DepthCapture.ps1 -Build` | existing, unchanged |
| Preflight (structural) | `evidence\dhan-w17-e4\scripts\w17-preflight.mjs` | existing, **now exit 0 / 26 PASS** |
| Capture proof | `...\attempt3\Test-W17E4-DaemonCaptureConfig.ps1 [-Execute]` | existing, unchanged |
| Env + daemon | `windows-setup\06-Stop-IipsServers.ps1`, `03-Start-IipsServers.ps1` | existing, unchanged |
| **Execution** | `...\scripts\thyrocare\Invoke-W17E4-Thyrocare.ps1` | **NEW — implemented** (§4.2) |
| Observation revalidation | `evidence\dhan-w17-e4\scripts\w17-revalidate.mjs` | existing, unchanged |
| **Comparison** | `...\scripts\thyrocare\w17-thyrocare-compare.mjs` | **NEW — implemented, selftest green** (§4.5) |
| Records | `request-manifest.json`, `target-identity.json` | **edited** (§0.1, §0.2) |
| Tests | `tests/w17_e4_o3_thyrocare_execution.test.ts` | **NEW** (33 assertions) |

Attempt-3 artifacts (`Invoke-W17E4-Attempt3.ps1`, `w17-execute.mjs`, `w17-validate.mjs`,
`w17-revalidate.mjs`) are **untouched**, so attempt 3 remains reproducible exactly as recorded.
Snapshots `.6` and earlier are unmodified; `.7` is only *referenced*, never rewritten.

---

*No vendor request was made and no quota was consumed while preparing or remediating this
runbook. Disposition remains `NOT_VENDOR_QUALIFIED`; reachability and adjustment behaviour
remain `UNMEASURED` until the Windows run in §4 actually executes.*
