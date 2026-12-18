# IRR W20 current-listing fix — review patch

**Status:** Offline candidate only. Not installed, committed to IRR, merged, or verified against a running Windows service. No market-data request was made during development or testing.

**Target:** IRR main at `282a36193a74848f34deee6a6b9e706403d89259`. The patch is `irr-w20-evidence-policy.patch` (SHA-256 `6582e97c707ac5406bce0db519942d5b2d76cb84e7950ac27ec0195328710abf`). It was checked and applied successfully to a clean copy of that baseline.

## Change

The PowerShell rounds script invokes `frontend/server/investment/cli/w20-gate.ts`; changing the PowerShell script alone would not repair the measurement. The patch:

- Extracts the valuation screen's existing current-listing selection, per-identity dispatch guard, and truthful refusal disclosure into a shared policy; both the screen and W20 use it.
- Requires the W20 process to have an explicitly supplied `IIPS_DATA_DIR` (or the rounds script's new `-DataRoot` parameter), and requires the evidence file in that domain to be usable before a W20 market-data read. A missing, stale, or unusable file stops the run before market data is requested. The loader can create its normal enablement marker alongside the evidence file if it does not already exist.
- Rechecks the evidence during dispatch and observation admission; it never infers a different series or venue and never rewrites holdings. The existing quote freshness and valuation checks remain in place.
- Retains the evidence disclosure with the local W20 measurement and preserves the target diagnostic's correlation between stored and requested identities.

The PowerShell script's existing clean-main gate is unchanged: an uncommitted patch is not a runnable production installation. Do not reset or pull over the owner's unrelated changes or stash. Integrate through the normal IRR review/merge process, then separately verify the actual data domain and evidence validity before any separately authorized market-data read. Do not rerun W20 on this candidate alone.

## Offline verification

Eight focused suites passed: **176 tests**, including synthetic W20 transition, venue isolation, ambiguous/stale/expired evidence, expiry during a quote, evidence preflight, the existing screen transition suite, valuation/freshness readers, diagnostics, and the PowerShell runner contract. A focused strict TypeScript check of the changed production modules and their imports passed. The full IRR typecheck was not clean in this isolated environment because of unrelated existing test type errors and missing materialized package dependencies. Windows execution and real owner data were not tested.

The owner-copied listing record previously reported an expiry of `2026-12-18T10:30:00Z`. It must be checked at the time of any future run; this patch does not extend or renew it.
