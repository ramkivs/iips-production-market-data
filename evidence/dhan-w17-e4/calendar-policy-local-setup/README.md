# Local non-production quote-risk opt-in

This is an **optional local configuration path**, not an activation. The owner requested a practical single-user setup; independent approval and a multi-consumer production rollout are not prerequisites for that decision. No daemon has been restarted, no files installed on the Windows machine, and no Dhan request has been made as part of this change. PR #295 stays open.

## What changed

- By default `IIPS_QUOTE_RISK_POLICY_PATH` is **absent** and behavior remains policy-disabled. If set, its value is a local JSON policy path and `IIPS_TRADING_CALENDAR_PATH` (or the existing programmatic calendar path) must identify the matching calendar JSON. Files are read once at startup; the policy is checked against the exact calendar bytes. Invalid/empty/unreadable paths, bad JSON, invalid policy, or mismatched calendar bytes produce `CONFIGURATION_INCOMPLETE` before the server binds; there is no policy-disabled fallback. No path is echoed in this new error.
- Enabled status can report `quotePolicyMode=BOUNDED_RISK_CONFIGURED`, `policyContractVersion=1`, `policyVersion`, and, when evaluation actually ran, assessment/issue and `ageBasis`. On a cold cache, `MISS` and no assessment are normal; configured is **not** proof of applicable date coverage or source accuracy. Status does not report the policy file digest. D02 is unaffected.
- A policy can reject legitimate CAS trades; a GOOD quote may remain GOOD across a weekend. Every intervening date requires explicit coverage; an old retained quote may fail closed. The default D01 threshold is 900 seconds (STALE usable through 1,800); 600 was only a synthetic example, not a new default. Any existing configured override now consistently applies even with policy disabled.
- Older clients can reject `RISK_TIME` or drop policy details. In particular, determine what installed IRR package/daemon are actually running; a different checkout/build does not update them. This local setup does not establish compatibility of that installed client.

## Before choosing to enable it

Select a calendar and matching policy whose dates cover the intended use and any retained observations; check the exact files and current exchange notices. The repository's `../calendar-policy-draft/risk-policy-DRAFT-NOT-ACTIVATED.json` is an **unapproved example**, tied to `../calendar-proposal-2026-12-07/proposed-equity-calendar.json`. It covers only December 7–31, 2026 in the policy and is not a current-year policy or approved operating schedule; the file name does not prevent activation. No later-year coverage is supplied. Do not point a live setup at it merely because the parser accepts it. Policy validity is not source certification, and a missing date is fail-closed. Decide whether the changed behavior is acceptable for your own non-production use.

The user's Windows checkout was last observed at `7cf19d8`, not this branch. Building a different temporary checkout or the branch here does not install the code into the actual daemon or IRR. First determine the real managed launcher, its IPD root, existing process, installed client revision and configuration; preserve the existing configuration and persisted state. Do not print tokens or credentials. The existing managed `windows-setup/03-Start-IipsServers.ps1 -StartMarketDataDaemon` and `06-Stop-IipsServers.ps1` procedures may own the daemon; use the actual installed bundle/run manifest, not an assumed PID or path. Process environment variables are inherited only when that environment actually launches the daemon; setting them in another PowerShell window does not update an already running daemon.

## Future operator steps — only after separately deciding to install/enable/restart

These are instructions, not actions performed here. Coordinate stopping consumers before the existing daemon and starting them after it. Back up the existing installation and persistence through the existing managed procedures. Build the exact intended version at the *actual* daemon root with `npm run build` and verify the launcher uses that build; building deletes/replaces generated build output. Don't fast-forward or replace a different branch without checking its status. Use separately reviewed/selected absolute file paths, not the draft paths automatically.

In the **same PowerShell process that will actually launch the daemon**, after selecting matching files:

```powershell
# Replace these by the operator-selected, checked absolute paths.
$calendar = Read-Host 'Absolute path to the chosen calendar JSON'
$policy = Read-Host 'Absolute path to the matching quote-risk policy JSON'
if (-not [IO.Path]::IsPathFullyQualified($calendar) -or -not (Test-Path -LiteralPath $calendar -PathType Leaf)) { throw 'Calendar path invalid' }
if (-not [IO.Path]::IsPathFullyQualified($policy) -or -not (Test-Path -LiteralPath $policy -PathType Leaf)) { throw 'Policy path invalid' }
Get-FileHash -LiteralPath $calendar,$policy -Algorithm SHA256
$env:IIPS_TRADING_CALENDAR_PATH = $calendar
$env:IIPS_QUOTE_RISK_POLICY_PATH = $policy
```

Checking that paths exist and recording hashes does **not** validate schedules or the policy/calendar relationship; startup performs structural/binding validation. Then use the actual machine's approved managed stop/start procedure, ensuring those environment variables are inherited, rather than starting a second daemon on the same port. The standalone command `npm run start:market-data-daemon` is only for an explicitly chosen standalone setup with the existing secure token and provider configuration, **not** an instruction to start it alongside a managed daemon. No tokens on command lines or in chat. Starting a configured application can allow later user requests to contact Dhan; the local startup and `/v1/freshness` read alone do not call Dhan.

After startup, use the existing authenticated, scoped read-only `GET /v1/freshness` diagnostic and verify `quotePolicyMode`, `policyVersion`, `thresholdSeconds` and (only with a retained observation) assessment/basis/verdict. Compare the file hashes with your selected files out of band. Old clients may fail on `RISK_TIME`; do not infer success merely because a quote screen displays a value. No provider quote is needed for the initial configuration check. A `MISS` or absent assessment cannot prove coverage.

To disable in a **future new launch**, remove `IIPS_QUOTE_RISK_POLICY_PATH` from the launching environment and perform a separately authorized managed restart. This can make previously rejected quotes usable; it is not automatically safe. Restored state is reclassified under the then-current configuration, but the operator should inspect/quarantine retained state if necessary and verify the resulting behavior. Clearing a variable in a shell does not reconfigure an existing daemon.

## Offline tests

`tests/dhan_local_quote_risk_policy.test.ts` starts only a synthetic, no-credentials local daemon on ephemeral loopback and verifies disabled/default and enabled status plus invalid/missing/mismatched inputs fail before bind. The existing `tests/dhan_quote_risk_policy.test.ts` exercises synthetic cache, admission, blocked times, status/HTTP, restore and threshold logic. These are not tests of an installed app or live source accuracy.

Local branch verification: `npm run build` passed; focused five-file suite passed **35/35**; full `npm test` executed **3,023**, passed **3,003**, failed **0**, skipped **20**. These include synthetic ephemeral-loopback HTTP tests; no running user daemon, vendor, installed IRR or Windows setup was tested. Windows verification is still to be run by the user.
