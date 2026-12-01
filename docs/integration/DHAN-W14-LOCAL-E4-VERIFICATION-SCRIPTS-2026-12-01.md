# W-14 local E4 verification scripts

These scripts are prepared for the operator's **Windows checkout**. Neither was executed in Arena, and neither performs a request during identity cross-checking.

## 1. Cross-check the published 96-instrument capture

From the IPD repository root in PowerShell 5.1 or PowerShell 7:

```powershell
Set-Location C:\iips-production-market-data
.\scripts\Test-W14IdentityCrossCheck.ps1
```

Optional independent-reference comparison. Supply a JSON file with an `instruments` array or a CSV with `companyId,securityId,exchangeSegment` and optional `symbol` columns:

```powershell
.\scripts\Test-W14IdentityCrossCheck.ps1 -ReferencePath .\path\to\instrument-reference.csv
```

The default reads the Scope B JSON/TXT, aggregate `w14-live-quotes-20261201-041446.json`, and matching timestamped per-instrument files from `evidence\dhan-w14-e4`. It writes timestamped machine-readable JSON and a `.summary.txt` beside the evidence. PASS means counts, uniqueness, requested set, response company/venue checks and aggregate/per-file checks found no issue (plus supplied reference comparison if requested). FAIL exits nonzero and lists the discrepancies. The report explicitly marks requested ISIN/series as **not independently verifiable** because returned `securityId`/`securityIdentity` is absent; returned venue label is not an exchange-segment echo. The optional reference file can independently match requested identity and symbol, but does not create a missing response identity echo.

## 2. One stale-ID negative-control request

Run only when the local daemon is up and the operator is authorized to exercise the negative control. Use the same session token the daemon expects (or the repository's existing DPAPI wrapper to populate the session; do not paste tokens into command history):

```powershell
Set-Location C:\iips-production-market-data
.\scripts\Test-W14StaleIdNegativeControl.ps1
```

This sends exactly **one POST** to `http://127.0.0.1:8791/v1/quotes` with `{ companyId: EQ_RELIANCE_IN, securityId: ISIN:INE002A01018:BE, exchangeSegment: NSE_EQ }`. Two GET `/v1/diagnostics` snapshots bracket the quote POST; the script compares `vendorRequestsTotal`. It writes timestamped JSON and readable summary to the evidence folder. PASS requires HTTP 502, `UNRESOLVED_INSTRUMENT`, and a readable zero vendor-request counter delta. Missing counter evidence, a nonzero delta, a different HTTP status/code, or transport failure is FAIL; it does not claim no vendor request from the quote response alone. The `responseBodyRaw` field records the response body verbatim; the transport token is never written.

The exact default output names are `w14-identity-cross-check-<yyyyMMdd-HHmmss>.json/.summary.txt` and `w14-stale-id-negative-control-<yyyyMMdd-HHmmss>.json/.summary.txt` in `evidence\dhan-w14-e4`. Both scripts accept output-path overrides; the cross-check also accepts `-EvidenceDir`.

## Targeted tests

From repository root (Node.js with TypeScript strip-types support):

```powershell
node --test --experimental-strip-types tests/dhan_w14_local_e4_verification_scripts.test.ts
```

These offline tests assert the evidence inputs, request contract, single-POST limit, expected stale-ID classification, counter-delta verification and explicit identity limitation. They do not execute the PowerShell scripts or make network requests.
