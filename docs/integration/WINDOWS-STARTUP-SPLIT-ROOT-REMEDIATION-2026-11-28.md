# Windows startup split-root remediation — 2026-11-28

## Decision and implementation

The managed startup previously derived both repository paths from `InstallRoot`, so the Windows host's `H:\IIPS` selected the unintended IRR clone `H:\IIPS\iips-review-recovered`. Startup now has independent `IrrRepoRoot` and `IpdRepoRoot` parameters; the defaults preserve the previous colocated install convention. Startup validates each path as its own Git checkout through `Assert-IipsRepositoryRoot` in `Iips-Common.ps1`. IRR services use `IrrRepoRoot\frontend`; IPD IPC and market-data services use `IpdRepoRoot`. Runtime and logs remain derived from `InstallRoot`.

The W06 wrapper now defaults to IRR `C:\tmp\iips-review-recovered`, IPD `H:\IIPS\iips-production-market-data`, and forwards both repositories plus `InstallRoot`, runtime and log paths to managed startup. The IRR commit pin is updated from the superseded pre-PR#660 SHA to authoritative merged commit `b9a71318b1b56a148dbca6c28d1978e353f11bc8`. IPD remains pinned to the documented authoritative baseline `b605a61458a655bb555c6f340332fcf77a85c870`.

## Targeted verification

Run `node --test --experimental-strip-types tests/windows_startup_paths.test.ts`. Its assertions cover distinct repository resolution, IRR/IPD process working-directory inputs, wrapper forwarding, independent Git-root validation, and both commit pins. On the Windows host, run `00-Validate-PowerShell-Syntax.ps1`, then start with:

```powershell
.\03-Start-IipsServers.ps1 -InstallRoot 'H:\IIPS' -IrrRepoRoot 'C:\tmp\iips-review-recovered' -IpdRepoRoot 'H:\IIPS\iips-production-market-data' -RuntimeRoot 'H:\IIPS\runtime' -LogRoot 'H:\IIPS\logs' -StartIpdIpc -StartMarketDataDaemon
```

Confirm the manifest under `H:\IIPS\logs` records the configured install root and four managed service labels. Inspect process command lines/working directories: IRR transport and frontend must use `C:\tmp\iips-review-recovered\frontend`; IPD IPC and daemon must use `H:\IIPS\iips-production-market-data`. Verify HTTP health at `http://127.0.0.1:8787/api/health`, Vite at `http://127.0.0.1:5176/` and proxied `/api/health`, authenticated daemon health on 8791, and the manifest's named-pipe provider. This repository-level test cannot substitute for execution on the native Windows host.

## Follow-up startup hardening review

Review against IRR commit `b9a71318b1b56a148dbca6c28d1978e353f11bc8` confirmed that IRR consumes `IIPS_MARKET_DATA_TRANSPORT_URL` for identity routes, `IIPS_MARKET_DATA_BASE_URL` for quote/history/health/freshness routes, and `IIPS_MARKET_DATA_TRANSPORT_TOKEN` for the server-side bearer credential. Both endpoint variables must be set separately even when they point at the same loopback daemon. Startup now requires the token and forwards all three values to the IRR transport child while preserving existing environment entries and the daemon's own token configuration.

IPC readiness now polls the named-pipe namespace every two seconds within the original 60-second deadline. It narrowly catches errors reading redirected stderr but detects the verified provider messages (`[g3] startup refused at phase ...` and `[g3] startup refused: ...`) with `\[g3\]\s+startup refused\b`; the refusal throw is outside the read catch and cannot be swallowed. Market-data readiness now waits on the listener for up to 120 seconds, then retains the authenticated health request and listener-PID ownership check. Failure log tails are wrapped so locked files do not mask the original exception.
