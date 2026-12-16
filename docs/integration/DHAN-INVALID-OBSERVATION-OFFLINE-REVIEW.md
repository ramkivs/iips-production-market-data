# Dhan future-time deferral: offline review

## Finding and scope

An early timer wake can cause the existing one-shot deferral to reject a just-future quote even though its trade time is within the allowed one-second window. This is established with fictional clocks and quote responses. The rejected observations from the reported valuation were not retained; this defect is **not proven** to be their cause, and no claim is made that every `INVALID_OBSERVATION` is repaired. The two known mapping omissions are outside this change.

The deferral reuses the same quote, rechecks actual wall and monotonic time, and waits only the remaining time when a timer wakes early. It retains the 1,000 ms post-receipt bound, 50 ms clock-disagreement limit, and second clock check when no sleep is needed. Clock regression, non-finite clocks, no clock progress, timer exceptions, excessive repeated wakes (16 attempts), and excessive elapsed time fail closed. No quote timestamp is modified, no extra provider request is made, and all ordinary freshness, session, identity and policy checks still apply. An unsettled timer promise is not interrupted by this loop; existing higher-level timeout/cancellation remains responsible for the caller.

The public code remains `STALE_DATA_SUPPRESSED`. Fixed message reasons distinguish future timestamps, exceeding the wait, clock/timer failure, closed session days and outside-session quotes. They do not include identifiers, prices, raw timestamps or clock readings. Because future time is checked before the session, a session problem may only appear after successful wait and re-evaluation. Existing missing-coverage and invalid-calendar classifications remain unchanged.

## Cross-application synthetic regression

The companion `patches/dhan-invalid-observation-irr-synthetic-test.patch` is a **test-only IRR patch**, not applied to IRR by this PR. It is based on IRR commit `bce779af1b971d37002d2f2a5ed2b495adb05809`. Apply it only to an appropriate clean IRR checkout for a reproducible review; it adds four cases to the existing incident suite. The tests connect the actual IPD service and HTTP handler to IRR's actual in-process readers, valuation engine and route, with fictional holdings, a fake IPD client, fixed synthetic clocks and a synthetic calendar. They assert the unchanged failure code, the specific reason in the valuation JSON, and one fake-client invocation per case. Nothing contacts Dhan.

An isolated local run used the IRR snapshot above and this IPD candidate's compiled package linked in place of IRR's pinned IPD dependency. All eight cases in that IRR incident file passed: its four existing cases plus the four added future-lead, frozen-clock, closed-day and outside-session cases. It used a minimal Node-environment Vitest configuration and separately installed registry test dependencies; this is not IRR's full CI or proof of a running deployment. The IRR test patch itself has not been committed to the IRR repository.

No runtime installation, service restart, live quote, historical request, valuation, or change to user holdings was performed. A subsequent integration/deployment would require the reviewed IPD change, an appropriate IRR dependency pin and normal checks; it must not be inferred from this offline result.

## IPD checks

On Node 22 in a clean isolated checkout, locked dependencies were installed with lifecycle scripts disabled. `npx tsc --noEmit`, `npm run build`, and `npm run test:package-consumer` passed. The guarded `npm test` completed with 3,136 tests: 3,112 passed, none failed and 24 skipped. The separate synthetic observation-tool suite passed all 12 tests. PowerShell was unavailable in this sandbox, so its skipped runtime checks are not represented as passed here. CI remains a separate check.
