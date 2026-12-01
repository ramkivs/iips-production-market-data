# W-17 daily historical date validation correction — 2026-12-02

**Scope:** Fix and verify the impossible-calendar-date guard identified in D-4 D02/IPD mirror acceptance §6 item 4. This is an adapter-boundary correction only. It preserves the existing Dhan historical adapter architecture and W-17's daily `1D`-only observation scope. No live request was made.

## Finding

`validateDhanHistoricalRequest` in `src/providers/dhan/dhan_historical_dto.ts` previously checked the `YYYY-MM-DD` shape and then used `Date.parse` for ordering and span. V8 normalizes certain impossible dates instead of rejecting them. For example, `2026-02-30T00:00:00.000Z` parses as 2026-03-02. Consequently `fromDate=2026-02-30` and `toDate=2026-03-03` could pass ordering and range checks even though the supplied start date does not exist. The inverse malformed end-bound case could also be accepted. An existing test used an impossible start date with an earlier end date; that happened to fail on ordering and did not expose the rollover case.

## Change

Added a small Gregorian calendar-date predicate at the existing DTO validation boundary. It checks month bounds, month length, and Gregorian leap-year rules before the existing UTC parse, range order and maximum-window checks. Invalid dates continue to return the established typed failure `INVALID_DATE_RANGE`. The adapter, route, request model, interval support and wire builder were not restructured.

Targeted regression in `tests/dhan_daily_request_boundary.test.ts` proves:

- impossible February 30 is rejected as `fromDate` even with a later valid end date;
- impossible February 30 is rejected as `toDate`;
- valid leap day 2024-02-29 remains accepted.

Existing cases in the same suite verify valid same-day and multi-day inclusive requests and the unchanged exclusive vendor `toDate` conversion across month/year rollover and leap-year boundaries (including 2026-12-31 → 2027-01-01 and 2024-02-29 → 2024-03-01). Non-daily provisional interval serialization remains unchanged; W-17 itself remains daily-only.

## Verification

- `npm run build:tsc` — PASS.
- `node --test dist/tests/dhan_daily_request_boundary.test.js dist/tests/dhan_d3c_historical.test.js` — **22 tests passed, 0 failed** (11 in each suite).
- `git diff --check` — PASS.

A direct source-test invocation initially failed because repository tests import compiled `.js` paths; after installing locked dependencies with `npm ci`, the prescribed TypeScript build produced `dist/` and the targeted compiled suites passed. `npm ci` reported 3 dependency audit findings (2 moderate, 1 high); no dependency changes were made.

## Current W-17 position / next technical step

The impossible-date readiness concern is fixed and no longer blocks the local request validator. The next technical step toward a live Dhan historical observation is operator-side preparation against the managed Windows runtime: build/pin the intended IPD revision, confirm the qualified Infosys identity resolves locally, and capture the sanitized daemon/build/mapping preconditions before any observation. Then the already-defined single daily `1D` observation can assess Dhan's actual request acceptance, response schema, timestamp convention and date boundary. The evidence-closure direction remains in force: this record does not authorize a live call or further evidence generation, and no live request should be made unless the owner direction is explicitly changed for that activity. The prepared two-attempt ceiling remains a proposal, not authorization.
