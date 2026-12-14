# W-32 company price: quote-transport wiring — offline fix handoff

> **Update:** [IRR #780](https://github.com/ramkivs/iips-review-recovered/pull/780) merged as `e86d9ddb445807a4f72d4dd5496ccccfb37fb41e` and supersedes the older candidate below. Do **not** apply the older candidate patch: unlike the merged implementation it can request quotes automatically on page visits. See [the merge review](DHAN-W32-PR780-MERGE-REVIEW.md) for the tested scope and a separate W-33 follow-up. Merging is not deployment.

## Outcome and scope

An isolated review of IRR `8ded3d7109c74c08700edc2e767c2e9f9cc550b9` reproduces a W-32 quote-transport composition defect. The relevant four files have the same Git blob identities as the previously reviewed IRR `bef0f27f60d17815b6166599e3a6d4fedf16ebfc`. This is source and synthetic-test evidence, not independent attestation of any running Windows process.

The owner reported that a stored company assessment could be opened after restoring the reports owner context and restarting services. The W-32 section reported resolved issuer/listing identity but `Price unavailable: NOT_CONFIGURED`, with no freshness status. This is an owner-reported observation, not an independently recorded provider request or quote. Private holdings, screen details, credentials and local paths are not included here.

No service was restarted by this review, no application settings were changed, no real assessment or portfolio was read here, and no Dhan API, quote or other live provider request was made. The personal sample remains accepted only within its previous viewing/comparison scope; this result does not establish a current price or provider qualification.

## Root cause

- `frontend/server/executive-transport.ts` invokes `handleCompanyPriceContextRequest(req, res)` without injected dependencies.
- `frontend/server/investment/companyPriceContext.ts` resolves the issuer and listing, qualifies and resolves the identity through the separate identity transport, then passes `deps.quoteDeps` to `consumeQuotes`. The live handler defaults its dependencies to `{}` and supplies no quote transport environment.
- `frontend/server/market-data/quoteConsumptionBoundary.ts` intentionally resolves from `deps.env ?? {}` rather than implicitly reading the ambient process environment. With no explicit quote dependencies, it sees an empty environment, returns `NOT_CONFIGURED`, and marks the quote connection as not attempted. The separate identity transport can therefore succeed while the quote boundary refuses. This behavior matches the observed symptom, but the reported screenshot does not independently attest the code loaded in the running process or other applications' network activity.
- Existing W-32 synthetic fixtures inject an already-resolved fake transport, so their success did not cover the default production composition.

## Proposed IRR patch — not installed

[`patches/w32-quote-transport-runtime-settings-proposal.patch`](patches/w32-quote-transport-runtime-settings-proposal.patch) changes only the W-32 handler and its tests. Patch SHA-256: `f76251d5776378ecc20646b596ecf5a5a4d9a308c22b714671fa167daf137d98`. The patch has zero context lines; `git apply` requires `--unidiff-zero`, and the base files should be checked before applying it.

The candidate supplies the server process environment **at the W-32 HTTP composition boundary** when no explicit quote environment is injected. Explicit test environments and transports remain supported, including an intentionally empty environment. It does not change W-29's global default, calendar or identity policy, freshness evaluation, provider settings, other consumers, or the browser credential boundary. Existing quote/freshness handling and identity mismatch suppression remain in place. The patch was prepared on a temporary source snapshot, not applied to the owner's Windows checkout or an IRR branch.

**Important behavior change / deployment caution:** the existing company page automatically calls the W-32 GET on mount and again when a listing is selected. Once correctly configured, this patch can therefore make a real quote request on those actions, including visits to already-open company pages; it is not limited to one named company. Do not install, restart or revisit such pages merely because tests pass. Before deployment, the owner must choose whether this automatic behavior is acceptable or whether an explicit user-triggered control should be designed and tested instead. A live quote attempt, if subsequently desired, is a separate owner decision. Prevent unplanned retries and never assume actions by other applications are blocked.

W-32's issuer price is not automatically a quote for the venue of a held position: the selected exchange must be checked separately. A successful W-32 display is not a W-33 saved assessment, a corporate-action check, a trading recommendation, or provider-wide qualification.

## Offline verification

- Baseline regression with synthetic server settings and a fake quote transport failed as expected: the real W-32 HTTP handler returned `UNAVAILABLE` instead of the synthetic `CURRENT` result. The synthetic identity and freshness behavior were isolated; no live provider was contacted.
- Candidate: **89/89 tests passed** across the W-32 handler (19 tests), W-29 quote boundary (41), W-32 UI (6) and market-data transport (23). Tests used synthetic payloads/fake fetch; existing tests also used loopback-only servers.
- New handler tests cover configured server settings with a fake quote and freshness read, no credential in browser JSON, an explicitly empty test environment, malformed transport credential, ambiguous listing, and invalid venue. Existing suites cover exact NSE/BSE selection, identity mismatch, stale/unavailable observations and freshness behavior.
- A focused strict TypeScript check of `companyPriceContext.ts` and its imports passed. The full investment-server typecheck did **not** pass in the isolated install because the unrelated NP-04 alias and generated broker-import modules were not installed there. No full application suite, Windows runtime, or live quote is claimed.
- A dry-run of the proposal patch against the matching clean files passed. Dependencies were obtained from the npm registry in an isolated temporary snapshot; the IPD package was built from the clean `cb71d5b5f629aecbe51988bb61e013827e02abea` source. This is not a Windows deployment verification.

## Follow-up for IRR

Review the candidate and its effect on automatic requests before integration. Prefer an explicitly user-triggered request if the owner does not want page visits to consume quote budget; such a change needs its own UI, route and synthetic tests, including no requests on mount, navigation, refresh or listing selection. Preserve the fail-closed identity, venue, freshness and corporate-action protections appropriate to each feature; do not turn off safeguards to obtain a displayed price. Review and integrate in IRR using its normal workflow, with a separate decision before installation or live testing.

A quick source scan suggests some other consumers also pass optional quote dependencies; their production wiring has not been independently tested here. Do not assume this W-32-only patch fixes W-30, W-31, W-35, or any other path. In particular, post-import valuation can request prices and needs separate scope and consent.
