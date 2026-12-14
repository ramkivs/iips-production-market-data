# W-33 valuation CLI: offline connection fix proposal

**Status: prepared and tested in isolation, NOT installed.** This fixes one connection-composition issue only; it does not make W-33 ready by itself. No owner's runtime code or settings, calendar, source files, holding, portfolio, database or saved assessment was changed, no service was restarted, and no provider or real quote was requested. No actual market observation was repeated or used as test data.

## Problem and narrowly scoped change

At IRR `e86d9ddb445807a4f72d4dd5496ccccfb37fb41e`, W-33 directly calls the W-32 builder with an explicit quote request, bypassing the W-32 HTTP handler that forwards server-owned quote settings. The W-29 quote boundary intentionally treats a missing injected environment as empty. The result can be `NOT_CONFIGURED`, even if the CLI process has suitable settings. The valuation still refuses an unavailable price; it must not be described as a valid quote.

The proposed one-line behavior change passes the CLI's own environment to the quote boundary **at the CLI composition point**. It keeps any explicitly supplied quote environment, including an intentionally empty one; an explicitly injected transport also retains its existing precedence. The change does not alter W-29 defaults, W-32 page controls, listing selection, calendar, freshness, source provenance, corporate-action checks or persistence policy. The default identity transport and the separate running Windows configuration were not established by these fake-identity tests.

- Proposal patch: `patches/w33-cli-quote-environment-proposal.patch`, SHA-256 `ff66ac902d16e8daf62f25fc10e8b754aa3653a11b3c7893ca3f4c715a837552`. This is against the stated IRR merge, **not** the obsolete W-32 automatic-request patch.
- Review-only regression test: `patches/w33-cli-transport-proposal.review.test.ts`, SHA-256 `84a52ab9a16e648ab9900c475938c80978d76af9b27d952ed0dab23e60c15694`. Synthetic fixtures and a fake fetch only; the isolated persistence case creates and removes its own temporary SQLite database.
- The patch passed an isolated `git apply --check`, was applied only to a separate temporary source tree, and the resulting file matched the tested copy. It was not applied to the owner's checkout.

**Important request boundary:** once such a fix is actually deployed, invoking the W-33 CLI with `--quote-valuation` may make a real request. `--dry-run` prevents a store write but does **not** prevent the quote request, which occurs earlier. Do not run either form merely to test installation without a separate owner decision.

## Verification

- Before the fix, the proposed regression suite's relevant tests failed: the configured CLI settings did not reach the fake quote fetch. After the fix, **8/8** new tests passed. They check: the intended fictional quote makes it through with exact venue and time evidence when all fake safeguards are satisfied; CLI process environment fallback; empty or invalid settings; intentionally empty injected quote environment; explicit injected transport precedence; no credential in the returned summary or saved fake payload; refusal of stale, calendar-mismatched and wrong-venue responses; and an isolated fake-database write and repeat without duplication. The fake quote and synthetic coverage are mechanics only, not market evidence.
- Related IRR suites on the changed isolated copy: **99/99** tests across the eight new checks, W-33 assessment CLI, W-33 session-calendar, W-32 price-context, W-29 quote boundary and IPD client transport. These use synthetic inputs; one existing W-33 integration test uses a loopback-only mock IPD server and fake vendor. **17/17** W-33 valuation policy tests also passed. They include age, matching calendar, venue and corporate-action refusals.
- Focused investment-server TypeScript check: **passed** (`tsc -p tsconfig.investment-server.json --noEmit`) after building the pinned IPD, broker-import and persistence dependencies in temporary directories and materializing the pinned broker-import outputs in the isolated tree. This is not a complete app build or full repository test suite. Vitest under the sandbox's Node 22 used a small test-only `node:sqlite` alias shim; the SQLite experimental warning was emitted.

## Reproduction, isolated source only

Use a disposable IRR checkout at the stated merge and build/install its pinned dependencies. Apply the proposal patch there. Copy `patches/w33-cli-transport-proposal.review.test.ts` to `frontend/server/investment/cli/w33CliTransport.review.test.ts`; copy `patches/w33-combined.vitest.config.mjs` and `patches/w33-review-sqlite-shim.mjs` into `frontend/`. Run from `frontend/`: `vitest run --config w33-combined.vitest.config.mjs --pool=forks --maxWorkers=1 --minWorkers=1`; run `tsx --test ../iips-platform/tests/investment/w33QuoteValuation.test.ts` for the policy suite. Do not point these tests at real files, credentials, services or provider endpoints. The earlier unfixed-baseline probe is not part of the after-fix suite.

## Company assessment page presentation

A separately requested usability and visual-consistency brief, including the confirmed coverage-percentage display defect, is documented in [the company assessment presentation handoff](DHAN-IRR-COMPANY-ASSESSMENT-PRESENTATION-HANDOFF.md). It is separate from this CLI wiring fix and preserves the existing quote and identity safeguards.

## Still separate before a real valuation

1. Decide whether and how to deliver the code change; it is not running on the owner's host. Review/retest the actual target version before application.
2. Establish a reviewed, appropriate calendar and matching loaded snapshots for IPD and the W-33 assessment process. The `.8` calendar remains a draft, including the later periods retained for consideration; no activation or late-period eligibility is implied.
3. Verify the exact desired listing/venue, as well as corporate-action coverage, quote freshness and all other W-33 requirements. An NSE observation is not a BSE price. Provider-wide live qualification has not been established.
4. If the owner later chooses a new live request or assessment, obtain that decision separately. A successful observation, timestamp and actual valuation eligibility must be checked at that time; an earlier observation does not remain current indefinitely. Existing assessment history must not be silently replaced.
