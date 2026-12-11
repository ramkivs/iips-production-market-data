# Dhan W-18 — daily request range reconciliation

## Disposition

**Partial: the local range guard is specified and tested; Dhan's maximum request span and historical depth remain unmeasured.** The existing IPD rule is a local, inclusive maximum of **1,825 calendar days per request**, not a vendor guarantee, an instrument-coverage claim, or exactly five calendar years in every leap-year interval. IPD currently implements `1D` only and does not split a longer window into chunks. This work does not change the cap or automatically send any vendor requests.

## Evidence, without extrapolation

| Evidence | What it establishes | What it does not establish |
|---|---|---|
| Accepted INFY/NSE observation, 2026-11-25 through 2026-11-27 inclusive | A bounded three-calendar-day daily request and three accepted compared rows | Other instruments, longer spans, earliest available history, or a vendor maximum |
| Accepted Thyrocare/NSE short observation, 2025-11-27 through 2025-12-01 inclusive | A bounded five-calendar-day request, including the weekend, with three returned sessions and the owner's bounded bonus-like R2-V acceptance | Five-day success for every listing/window, provider-wide adjustment basis, or a maximum span |
| `DHAN_MAX_HISTORICAL_WINDOW_DAYS = 365 * 5` in the IPD request DTO | A local validation ceiling of 1,825 inclusive calendar days before provider access | Dhan's actual per-request limit or completeness at that ceiling |
| Offline boundary tests | Correct local date validation, inclusive arithmetic, upper-bound refusal, and daily exclusive-end serialization | Live vendor behavior |

See [personal evidence status](DHAN-W17-PERSONAL-EVIDENCE-STATUS-2026-12-11.md), [R1/C10 review](../../evidence/dhan-w17-e4/R1-C10-R2-OFFLINE-REVIEW-2026-12-08.md), and the [short-window reconciliation](../../evidence/dhan-w17-e4/r2v-thyrocare-short-local-ae43a5f1f421425297d89b876c78e1b6/RECONCILIATION.md). The bounded accepted R1, C10 and Thyrocare R2-V are complete; no repeat is required. The sole outstanding `RISK_TIME` check in the existing personal-use scope is separate from this range work.

**Practical behavior today:** an otherwise valid daily range from 1 through 1,825 inclusive calendar days is *admitted by the local IPD guard*. Only the specifically observed listing/window combinations above have the stated accepted historical evidence. A locally admitted request may still be empty, incomplete, fail at the provider, lack an applicable calendar, or have an unknown adjustment basis. Do not interpret admission as coverage or freshness. A longer range is locally rejected, not automatically split; use a separately selected historical source only when its actual data/coverage is verified, with no silent fallback or blending.

## IPD fix in this workspace

`validateDhanHistoricalRequest` previously checked the date string shape and `Date.parse` but did not round-trip the dates. JavaScript can normalize `2026-02-30` to `2026-03-02`, so an ordered range such as `2026-02-30` to `2026-03-05` could pass the local boundary. The validator now rejects impossible dates on either endpoint before calculating a span or reaching instrument resolution/transport. It also rejects `9999-12-31` as an inclusive end because its exclusive next day cannot be serialized in the required four-digit date format. Valid leap days and the existing inclusive-to-exclusive daily wire conversion are preserved. The 1,825-day ceiling, interval policy, qualification labels, cache, provider behavior and credentials are untouched.

`tests/dhan_w18_range_guard.test.ts` tests 1, 1,824, 1,825 and 1,826 inclusive days; invalid and real leap dates; exclusive-end transformation; unsupported intraday; exclusive-end overflow; and refusal before identity/provider access. On a clean IPD `main` snapshot at `91658be21fc0e7e67d2e9c46f6689d15736386d3` with this fix, test and documentation applied, `npm run build` passed and the W-18, daily-boundary, D3C and W19 targeted tests ran **72 passed, 0 failed, 0 skipped**. As a negative control, restoring the pre-fix parse-only condition in the isolated compiled DTO made two of the six W-18 cases fail, including the ordered impossible date; the fixed artifact was then restored. A full `npm test` attempt reached a 300-second timeout before reporting a suite summary; no full-suite result is claimed. The timed-out verification runner was stopped. No vendor call was performed.

This record does not assert that the IPD fix is deployed. IRR PR [#737](https://github.com/ramkivs/iips-review-recovered/pull/737) was merged at `f782bd24d84b11ed36ddd6fc81be6bf4c81acf3f`; its existing request validation already round-trips its input dates; it does not need an IPD pin change merely to improve W-21 wording. IRR's deployed/running versions remain whatever is installed on the owner's machine.

## Remaining W-18 scope

A true maximum Dhan request span, maximum available depth and per-listing coverage cannot be derived from these two small observations or from the local guard. If wider Dhan history becomes necessary, investigate it as a separate bounded evidence exercise with explicit dates, listing and daily route; verify returned sessions against a suitable calendar and source, detect silent truncation, and retain failure/partial results. Only design bounded chunking if that actual need and observed behavior warrant it; never concatenate sources, silently retry indefinitely, or promote unknown adjustment semantics. This is future W-18 depth work, **not a new pending R1/C10/R2-V check in the accepted personal scope**.

For the IRR work, see [W-21 implementation handoff](DHAN-W21-IRR-RANGE-AFFORDANCE-HANDOFF.md).
