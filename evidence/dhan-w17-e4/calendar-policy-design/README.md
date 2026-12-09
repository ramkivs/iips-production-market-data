# D01 bounded-risk and CAS-gate design — review only

**Original design status:** proposed at the time this evidence was written. The owner subsequently accepted the four recommendations for an offline implementation; see the implementation update below. This document is not calendar approval, deployment, request to Dhan, or daemon restart. It builds on the standalone [policy comparison](../calendar-policy-comparison/README.md) and the still-unactivated [2026 calendar proposal](../calendar-proposal-2026-12-07/README.md). The documented decisions below are *recommendations*, not owner decisions. The proposal does not establish vendor qualification, actual tradability, or current host state.

## Offline implementation update — not activated

The owner subsequently approved the three policy decisions and D01 threshold consistency for offline implementation. The working-tree code now has a programmatic, explicitly supplied risk-policy opt-in for synthetic testing; there is **no daemon/environment activation path**, no reviewed policy snapshot, and no production calendar activation. No exchange notice has been refreshed for activation. D01 resolved-threshold propagation applies even with the risk policy disabled; an existing non-default threshold can therefore change quote admission/cache behavior. The runtime code must be reviewed before any merge or deployment. The remainder of this document preserves the original design and does not imply every suggested gate has already passed.

The added parser binds a policy to exact supplied calendar bytes using SHA-256 and verifies that the supplied calendar's validated fields match; it requires explicit per-exchange/date coverage, risk intervals covering the original sessions, and nonempty blocked intervals for an OPEN policy day. UNKNOWN policy rows suppress. The supplied policy content still requires independent source and owner review; nonempty blocked intervals do **not** prove that every relevant CAS timestamp is covered. In the tests, all rows, intervals and quotes are synthetic. No actual risk-policy snapshot or 2027 coverage is created.

The initial synthetic component test now deliberately expects alignment, so the old mismatch probe below is **historical**: on the changed code, its assertion expecting a default-threshold cache is no longer a valid regression test. Its reported Windows PASS describes the pre-implementation build, not this one. The current test suite includes programmatic-policy evaluation, quote admission, cache/status parity, HTTP status validation, future-time no-wait at a blocked instant, and retained-state reclassification; Windows execution of the new code and independent review are still needed. Earlier clients that do not recognize `RISK_TIME` or the new policy fields require compatibility review; do not assume their acceptance.

Local verification: the full build and guarded suite passed 3,015 executed / 2,995 passed / 0 failed / 20 skipped. That build preceded two additional synthetic tests for CAS-state restoration and concurrent coalescing; after adding them, the fresh isolated risk-policy file passed all 13 tests. A subsequent fresh focused run across five files passed 101 tests, and the comparison passed 132 synthetic assertions. None of these is a Windows or live-provider result.

## Decision summary for the owner

1. **CAS observations:** Recommend initially rejecting every observation whose `asOf` falls in the explicitly reviewed possible-CAS matching window, including both endpoints, even for a CAS-eligible security. This avoids silently treating venue-level timing as proof of security-level matching; it **also rejects legitimate trades**, potentially until a new permitted quote arrives. It does not assert that an actual trade occurred or did not occur. Adding an exception later requires a separate trustworthy, timestamped security/session evidence design—not merely an eligibility flag or an assumed random close.
2. **Older dates:** Recommend **fail closed when the enhanced policy lacks evidence for any intervening date**, rather than treating old rows as enhanced or silently reverting to the legacy clock. Preserve existing snapshots unchanged. A quote crossing from December 4 into December 7 would therefore be UNAVAILABLE in a first overlay starting December 7, **unlike the exploratory comparison's GOOD/720s**. This deliberately changes availability relative to the experiment. Additional older dates need independently reviewed policy coverage; do not backfill a rule by inference.
3. **Retained after-hours quotes:** Recommend preserving the existing closed-market pause outside the reviewed risk window for this candidate, subject to explicit acceptance. A Friday close can still be GOOD on Monday under session-age arithmetic; GOOD is not live, official close, or proof of no intervening event. If this risk is unacceptable, choose an independently specified wall-clock cap instead; do not imply this candidate includes one.
4. **Threshold consistency:** Before any candidate is enabled, resolve and test the existing D01 configured-threshold mismatch described below. Applying a new clock while normalizer, cache and status use different thresholds could leave a served quote inconsistent with its diagnostic.

If any of these choices is unacceptable, revise the design before implementation. The current legacy/session behavior should not be changed just by accepting this document.

## Existing behavior and observed prerequisite

`evaluateFreshness` validates offset-qualified timestamps and future instants, requires explicit exchange/date coverage, rejects observation times outside the day’s sessions, visits every intervening day, and accumulates session overlap. For D01 it classifies GOOD at `age <= threshold`, STALE through `2 * threshold` (usable with concession), and UNAVAILABLE thereafter. Observation endpoints are inclusive; `sessionState` is half-open. D02 has separate completed-day behavior and is outside this proposal.

The current `DhanBoundedCache.classify` and quote normalizer call the evaluator without resolved threshold overrides, while `DhanMarketDataService` supplies resolved thresholds to `freshnessStatus`. This was already noted in the prior quote investigation. A **new synthetic component-level probe**, using the unactivated draft and no provider/service, confirms the divergence for both venues: at 12:21 for a 12:00 quote, the cache reports STALE under the 900-second default, while a status projection supplied a 600-second threshold reports UNAVAILABLE and suppresses. This is not an end-to-end service/HTTP test and does not establish what a running daemon uses. The candidate must not assume the reported effective threshold already governs cache or normalization.

One clock, one resolved, validated D01 threshold map, and one policy/calendar snapshot must be used consistently wherever the same quote is assessed. Aligning D01 overrides in actual admission, cache and status would itself be a behavior change when overrides are set and requires explicit authorization, compatibility review and separate synthetic tests; it is not made here. Do not alter D02 or other domains as a side effect.

## Proposed opt-in architecture

The existing `TradingCalendar` only models sessions, and its parser does not validate or deeply freeze arbitrary extra nested metadata. Do **not** smuggle a policy into ignored `qualification`/day properties or use `reviewedBy`/the proposal label as an activation guard. Instead, if this design is later approved, use a separately versioned, typed **quote-risk policy snapshot** with an explicit policy mode; retain today’s behavior by default. The following is a conceptual contract, not a new accepted schema or actual file:

- Policy ID/version, supported schema version, and a SHA-256 binding to the exact calendar **bytes read at startup**. The initial proof-of-concept could be bound to the existing proposal hash only as a test; that draft remains unapproved. Load each file once, calculate the digest from those same bytes, validate, detach and deeply freeze the resulting structures. Do not trust a path, filename, `reviewedBy`, unvalidated metadata or a later re-read as evidence of loaded bytes.
- One explicitly keyed row per exchange and date. Every visited date, including CLOSED weekends/holidays, needs an explicit policy disposition; unknown/missing is unavailable. A reviewed CLOSED calendar date has empty risk/block intervals; an OPEN day has separately reviewed bounded **risk-clock** intervals and observation-block intervals. OPEN/CLOSED/UNKNOWN must agree with the bound calendar. Reject duplicate dates, overlap/order errors, wrong date/timezone, empty OPEN risk intervals, nonempty CLOSED intervals and malformed instants. No runtime weekday inference or cross-exchange fallback.
- For the ordinary sessions tested in the experiment, a proposed risk interval is `[09:15,16:00)` IST for age integration; the CAS observation-block window is `15:38:00` through `15:45:00` **inclusive**. These are risk rules, not an exchange claim that continuous trading occurs throughout. Validate that risk intervals cover all existing ordinary session intervals for a reviewed OPEN date, so the resulting age cannot be less than the original age. Explicitly handle exact session endpoints: interval duration is half-open for elapsed integration, while original observation validity remains inclusive.
- **No future expansion by inference.** The first draft overlay would need explicit reviewed rows for every date in the opted-in range and both venues; special sessions, halts and days whose policy cannot be justified should remain UNKNOWN. The calendar’s forward rows and BSE exception inventory still require renewed notice review. The first supported range and its content are not created or approved by this document.

Opt-in needs a deliberate configuration and independently reviewed artifacts. With the enhanced mode **enabled**, a missing/mismatched policy, calendar/hash mismatch, malformed policy, missing policy day, UNKNOWN day, unsupported special session or missing calendar must fail closed—never silently disable the policy, use elapsed-only mode or borrow another venue’s row. Invalid static configuration should fail startup; missing date/unknown during an assessment should suppress that assessment with a distinguishable reason. With the mode **disabled**, preserve legacy existing behavior, and report that the enhancement is disabled rather than suggesting it is active. Never change existing versioned calendar files in place.

### Candidate evaluation, conceptually

For a D01 quote, with all times real supplied observation/evaluation instants and no timestamps rewritten:

1. Run the existing validation and calendar gate first. Keep any invalid/future observation, missing coverage or invalid calendar result; no later calculation may make it usable.
2. Require matching, explicit policy coverage for **every** calendar date from observation through evaluation, including holidays and weekends. If any date is missing/UNKNOWN, return unavailable. This is the stricter old-row decision above.
3. If the observation instant intersects that date's blocked CAS window, return unavailable with a policy-specific reason, even when reevaluated later or restored from cache. Do not infer CAS eligibility, order matching, random close, security tradability or price finality.
4. Compute both the unchanged session-overlap age and policy risk-clock overlap across all visited dates. Classify each using the same effective D01 threshold; return the worse verdict, never a more permissive one. A risk interval can count minutes in which trades do not occur. Closed days contribute zero to both clocks but require explicit coverage.
5. Preserve timestamps and retain the original calendar-derived session state. Do not present the risk-clock interval as an actual exchange-open state. Any exposed age/basis must identify which clock determined the verdict.

Unknown or halted trading is not solved by a static snapshot: an unscheduled halt, late notice, exceptional session, missing security-level evidence or after-hours event can invalidate assumptions. This candidate is conservative only relative to the baseline in its validated scope, **not a guarantee of market-data safety**.

## Integration and compatibility requirements

- **Single decision function:** All direct evaluator uses and callers must have the same immutable policy, calendar and resolved thresholds. Trace the normalizer, `DhanMarketDataSource`, `DhanBoundedCache.classify/get/peek/restoreEntry` and its diagnostics, service cache-hit/final-read paths, and `freshnessStatus`/HTTP projections. Restored and cached observations are reevaluated, not restamped. At the same input and time, classification and eligibility must agree; a later clock can legitimately produce a different result.
- **Threshold configuration:** Propagate the already resolved D01 thresholds through quote normalization and cache classification, including restored entries and source retry evaluation. Test default and custom, invalid-override fallback and mixed old/new configurations. Do not accidentally change non-D01 domains. Tests must cover the actual composed service/HTTP paths, not only the component probe.
- **Reasons and contracts:** `FreshnessEvaluationResult.calendarIssue` and the HTTP status validator currently accept only three enumerated calendar issues. Do not pass an invented `CAS_*` value as `calendarIssue` or claim `MISSING_COVERAGE` for a covered calendar with missing policy. Define and version an explicit policy assessment/reason, validate it on all producer/consumer surfaces, and make the existing `STALE_DATA_SUPPRESSED` message accurate for a CAS/policy rejection even when age is zero. Agree compatibility and masking before public changes. Preserve existing calendar coverage reporting; policy coverage must be separately distinguishable.
- **Future timestamp handling:** Preserve the merged bounded one-second same-response deferral semantics and clock-jump safeguards. After any permitted wait, re-run all gates on the real later clock. A CAS block, missing policy date or other non-future failure must not become permission to wait, retry the provider, change timestamps, or override a rejection. Add targeted tests because the existing source branches on the broad `STALE_DATA_SUPPRESSED` code plus timestamp comparison.
- **Requests and concurrency:** Introduce no new automatic provider calls, retries, altered auth, budget, rate limits or caching semantics. An initially UNAVAILABLE cached quote may already enter the existing refresh path; describe and test that existing behavior rather than promising zero network calls for every production request. Never return an unavailable entry as CURRENT/STALE. Check traced/untraced, peek→get races, coalesced work, final post-fetch classification and timeouts with synthetic transports only.
- **D02:** Do not apply quote-only risk intervals or CAS blocking to completed-day counting, history adapters or historical assessment. No change to IID rules, close publication/finality or D02 suppression is proposed.
- **Operational observability:** If ever implemented, diagnostics must distinguish configured mode, effective thresholds, policy/calendar identity and validation state without leaking paths, credentials or quote data. A file on disk or a launch-shell variable does not prove which bytes are loaded in a running process. Existing process start/no hot reload and restart requirements remain unchanged until a separately approved runbook.

## Test and approval gates for any later implementation

1. Keep the 132-comparison script as evidence, but do not call it production coverage. Add real unit/contract tests for strict policy parsing, deep freeze/detachment, byte-hash binding, duplicates, bad instants/overlap, risk-clock superset, no cross-venue inference and disabled-mode parity.
2. Test `15:30`, `15:38`, `15:45`, `15:50`, `16:00` and ±1ms, random-close uncertainty, valid CAS trades deliberately rejected, stale/UNAVAILABLE edges, custom thresholds, both venues, covered special days and unknown special days.
3. Explicitly test December 4→7 as unavailable if the overlay starts December 7; midnight, multi-session and multi-day spans, weekend/holiday reopen, missing/UNKNOWN policy and calendar days, beyond-horizon and independently sourced 2027 cases. Compare unchanged original sessions and D02 behavior.
4. Synthetic integration tests for source, normalizer, traced/untraced service, cache admission/eviction and restored state, diagnostic/status/transport validators, concurrent readers, clock boundary/future deferral, and existing retry/request budgets. Assert no unexpected vendor I/O with fake transports. Run full CI and isolated Windows tests.
5. Review actual security/source semantics and operational notice currency, choose and record policy decisions, produce independently reviewed immutable artifacts, then obtain **separate** approval for any deployment/restart and any live provider read. None is authorized by this design.

## Offline evidence and reproduction

Fresh temporary TypeScript compilation plus `threshold-projection-probe.mjs` produced, for both NSE and BSE, `cache=STALE; default status=STALE; 600s status=UNAVAILABLE; age=1260s`, followed by PASS. The separate comparison still passed 132 synthetic assertions. The user subsequently reported Windows output with the same values and the final PASS line for both venues; the first venue label was truncated in the pasted output, and no separate exit-code line was reported. This is a component-level result, not a full service/HTTP or provider test. The prior comparison's Windows PASS is separately user-reported in its notes. All files generated for this design are evidence only.

The following historical probe commands apply to pre-implementation sources (for example commit `338aa4b`); they are not expected to pass against the working-tree implementation:

```sh
out=$(mktemp -d)
node node_modules/typescript/bin/tsc --outDir "$out" --declaration false --declarationMap false
printf '{"type":"module"}\n' > "$out/package.json"
node evidence/dhan-w17-e4/calendar-policy-design/threshold-projection-probe.mjs "$out"
node evidence/dhan-w17-e4/calendar-policy-comparison/compare.mjs "$out"
```

For the current working-tree implementation, run the synthetic focused regression against a fresh isolated compilation:

```sh
out=$(mktemp -d)
node node_modules/typescript/bin/tsc --outDir "$out" --declaration false --declarationMap false
printf '{"type":"module"}\n' > "$out/package.json"
node --test "$out/tests/dhan_quote_risk_policy.test.js" "$out/tests/dhan_quote_future_timing.test.js" "$out/tests/dhan_quote_unavailable_cache.test.js" "$out/tests/dhan_w25_configurable_freshness_thresholds.test.js" "$out/tests/w22_session_freshness.test.js"
```

The scripts expect the fresh build directory explicitly; they do not modify or test the running daemon and do not fetch data. Do not point runtime configuration at either the draft calendar or a hypothetical policy based on these results.
