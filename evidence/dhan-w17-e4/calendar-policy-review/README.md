# Offline quote-risk implementation and compatibility review

**Disposition: HOLD — do not activate or merge on the basis of this review.** This is a second pass by the same assistant that wrote the implementation, **not** an independent human or external review. It examines PR #295 at implementation `738559dc8b62579da35b38c382d226f966161e7a` plus documentation-only commit `f2f791068012433a71b2e27c66f1bb8a7fd9ea22`; the old consumer check uses main `fa446627c169443f536d74462ffcf11a525f51dd`. All quotes, times, calendar rows, policy rows and provider responses in the probe are synthetic. No daemon, credentials, live request or configuration change was involved. That pinned implementation had no daemon risk-policy activation path; a later local-only opt-in is documented in [local setup](../calendar-policy-local-setup/README.md).

## Remediation update — offline, still on hold

The owner authorized fixes after this review. The working-tree implementation now binds a cache atomically to one service's calendar, risk policy and resolved thresholds before restoring state. Public configuration setters and any second binding fail once owned, including after service stop; ECMAScript-private configuration fields prevent a retained ordinary cache reference from reassigning those fields. A failed initial bind does not claim ownership. Standalone, unbound caches remain configurable. The intended boundary assumes the injected cache implementation/subclass is trusted: arbitrary in-process code that overrides classification or patches methods is not treated as a security sandbox. A previously shared or reused cache now fails service construction instead of sharing, a compatibility/lifecycle change that must be reviewed.

The freshness status has a versioned **optional quote-policy extension** (`policyContractVersion=1` for configured policy). The current validator rejects contradictory verdict/suppression/eligibility/concession, calendar-issue and policy-field combinations; tests include fake transport responses, D02 and no-observation paths. Missing extension fields remain accepted as legacy when no policy mode is asserted, so absence of those fields is **not** proof that the policy was disabled. A previous validator still rejects `RISK_TIME` and discards newer fields for `SESSION_TIME`; the extension marker cannot change an old client. Before any activation, inventory and upgrade all relevant consumers, verify their behavior end-to-end, and choose an explicit rollout/compatibility contract. Do not relabel risk time as session time to mask the incompatibility.

The previous probe below is **historical** and intentionally reproduces the defects on pinned implementation commit `738559d`; it must not be run against the remediated code expecting a PASS. Current synthetic regression coverage includes attempted mutation of injected caches, second-service reuse before and after stop, failed initial binding, traced/untraced service and HTTP paths, and malformed status payloads through a fake transport. Focused Linux tests across eight files passed 148/148; the full local build and guarded suite passed 3,001 of 3,021 tests, with 20 skipped and zero failures. The historical probe also reproduced the original observations on the pinned older commits, and the draft structural checks and 132 comparison assertions passed.

The user subsequently reported an isolated Windows run of the eight focused files at commit `e380b0b5952bf401dfae506c26890e78741e4369`: 148 tests, 15 suites, 148 passed, 0 failed, 0 skipped, followed by `PASS; isolated copy: C:\Users\USER\AppData\Local\Temp\ipd-risk-fix-83dadd6c-ee37-47fc-b8b3-11ea74ae3cf6`. This is user-reported, not an independently inspected log or full Windows suite. GitHub's build and executed-test-count checks passed for that commit. No activation or live provider result is claimed. Independent code/contract review, source verification and owner approval remain necessary; the generic parser still does not independently certify the CAS window, and the separate draft is still not approved.

## Original findings at the pre-remediation commit

### 1. High: externally mutable shared cache can diverge from the service policy

`DhanMarketDataService` accepts an injected cache, configures it with the selected calendar/policy/thresholds, and retains separate policy and threshold state for normalization and status (`dhan_market_data_service.ts`, constructor and `getFreshness`). The caller still holds the cache reference. `DhanBoundedCache.setQuoteFreshnessPolicy` remains public and can change or remove the policy after construction; a second service sharing the cache can also reconfigure it. Cache classification and the service's status evaluator can then use different policy snapshots.

The probe starts a service with a synthetic policy and injected cache, receives a synthetic 15:20 quote, advances to 15:55, then calls `cache.setQuoteFreshnessPolicy(undefined)` to model that retained reference. Before the mutation both cache and status are UNAVAILABLE. After it, the service's status remains `quotePolicyMode=BOUNDED_RISK_CONFIGURED`, `verdict=UNAVAILABLE`, but its cache state is STALE. A **traced service request returns the cached quote as STALE**, with no additional provider call. Under the selected synthetic risk policy its age is 2,100 seconds and is UNAVAILABLE; under the legacy calendar clock its age is 1,320 seconds and STALE. This is an end-to-end in-process synthetic service reproduction, not evidence of a real host, exploit, or normal single-owner daemon configuration.

**Recommended fix:** make a service-owned cache's policy/calendar/effective thresholds immutable for its lifetime, prohibit incompatible cache sharing and later reconfiguration, or remove mutable shared configuration from the classification path. The solution must cover constructor injection, restores, direct setters, same/different service instances, and concurrent requests; a cosmetic diagnostic mismatch check alone is insufficient. Verify traced/untraced and final-read behavior with actual service and HTTP tests. Agree what ownership and backwards compatibility the cache API should guarantee.

### 2. High: previously shipped validator rejects the new age basis or discards policy fields

`FreshnessStatus` now emits `RISK_TIME` plus optional policy mode/assessment/reason/version. The old validator accepts only `SESSION_TIME` and `COMPLETED_TRADING_DAYS`. In the probe, the current validator accepts a real synthetic service status with `RISK_TIME`, while the pre-change validator returns null. `MarketDataTransportClient.getFreshness` maps a rejected payload to `MALFORMED_RESPONSE`. A status whose basis remains `SESSION_TIME` is accepted by the old validator but the new policy fields are dropped from its returned object. This is a compatibility observation for that pinned old validator, not proof about every downstream deployment or how a particular consumer reacts.

**Recommended fix/decision:** establish a versioned contract and explicit rollout/consumer compatibility plan, including old-client and new-client interoperability, not just same-build HTTP tests. Do not interpret missing policy fields as evidence the policy is disabled or satisfied. Review other consumers outside this repository separately; they were not inspected here.

### 3. Medium: status validator accepts contradictory policy verdicts

`validateDhanFreshnessStatus` checks field types and enum values, and ensures a `policyIssue` has `policyAssessment=UNAVAILABLE`, but it does not require suppression or an UNAVAILABLE verdict in that case. The probe creates a synthetic malformed payload containing `policyIssue=CAS_TIMESTAMP_BLOCKED`, `policyAssessment=UNAVAILABLE`, `verdict=GOOD`, `eligibleForUse=true`, `suppressExecution=false`; the current validator accepts it. This is a validator/transport-boundary reproduction. It does **not** demonstrate that the service itself normally emits the contradictory payload, nor that an actual consumer used one. The pre-existing validator already had broader cross-field consistency gaps; the new policy fields add a concrete contradictory case.

**Recommended fix:** define and test cross-field invariants for both policy and existing states, including valid no-observation and D02 cases, fail-closed handling of malformed combinations, and backward compatibility. Exercise the actual transport client with fake responses, not only the validator function.

### 4. Artifact qualification is not enforced by parsing

The policy parser checks binding, dates, intervals and risk-clock superset, but accepts any nonempty blocked interval on an OPEN day. In the probe a synthetic `15:40–15:41` blocked interval parses successfully and a `15:38` timestamp is GOOD. This is expected of a generic, data-driven parser without a trusted source of expected windows; it demonstrates that structural validity is **not** confirmation of the owner's CAS rule. A malformed or unreviewed artifact could silently have insufficient blocking. `policyVersion` is surfaced but a policy-content digest is not reported by the freshness status, so the status alone does not prove the exact loaded artifact. Nor does matching the separate calendar bytes to an in-process calendar's validated fields prove a running daemon loaded those file bytes.

**Recommended gate:** independently validate every artifact's exact content, both venues and all effective rows against reviewed exchange evidence and the accepted policy; bind/attest loaded policy bytes in a separately reviewed observability design. Do not infer currentness from a version label. If an enforced rule is desired, specify its scope and special-session handling before changing the generic parser.

## Draft and source limits

A separate [unapproved draft](../calendar-policy-draft/README.md) was generated only to make the desired rows reviewable. It has **not** been independently reviewed or qualified and is not an operational artifact. The findings and unresolved independent-review, compatibility and source gates continue to block its use. The parser can accept the draft if explicitly supplied; its filename and metadata are not safety guards. Exchange notices were not refreshed during this offline review. The existing source register has a bounded December 7 cutoff, an unread NSE ZIP and non-exhaustive BSE exceptions. Refresh sources immediately before any eventual activation, resolve special sessions and security implications, and separately obtain 2027 coverage.

## Historical reproduction at the vulnerable commit (Linux/macOS, offline)

Requires installed Node/TypeScript, Git and both pinned commits already in the local object database. These commands build the pre-fix implementation and old consumer, not the current worktree. They only compile isolated temporary copies; do not point a daemon at them.

```sh
old=$(mktemp -d)
vulnerable=$(mktemp -d)
git archive fa446627c169443f536d74462ffcf11a525f51dd | tar -x -C "$old"
git archive 738559dc8b62579da35b38c382d226f966161e7a | tar -x -C "$vulnerable"
ln -s "$PWD/node_modules" "$old/node_modules"
ln -s "$PWD/node_modules" "$vulnerable/node_modules"
node node_modules/typescript/bin/tsc --project "$old/tsconfig.json" --outDir "$old/compiled" --declaration false --declarationMap false
node node_modules/typescript/bin/tsc --project "$vulnerable/tsconfig.json" --outDir "$vulnerable/compiled" --declaration false --declarationMap false
node evidence/dhan-w17-e4/calendar-policy-review/review-probe.mjs "$vulnerable/compiled" "$old/compiled"
```

The probe uses assertions to confirm the **historical defects and compatibility differences**, so a PASS means the observations were reproduced on the pre-fix build, not that the implementation is safe. The current regression tests test the fixed paths instead. The script SHA-256 should be obtained from the local file; no Windows result for this new review probe is claimed. The earlier user-reported 101/101 Windows suite applies to the implementation tests at `738559d`, not these newly added review cases.
