# IRR handoff — Dhan W-21 historical range affordance

## Status

IRR PR [#737](https://github.com/ramkivs/iips-review-recovered/pull/737), head `7f8e707fb6c507e79101a6760788cbed89f383fd`, was merged at `f782bd24d84b11ed36ddd6fc81be6bf4c81acf3f`. Its CI and Windows compatibility checks passed. The material below preserves the original implementation handoff and does not assert deployment or vendor qualification.

## Task and baseline

On the current IRR branch, improve the history screen's range and gap messaging for the owner's single-user non-production application. IRR PR [#734](https://github.com/ramkivs/iips-review-recovered/pull/734) is merged at `68db8014938a1f91182ebb3d1ae2adc20fc3c428`; inspect current `main` before editing. Preserve its daily historical projection safeguards, per-series assessments, separately scoped domain freshness, `UNKNOWN_UNVERIFIED` adjustment basis, explicit source choice and no fallback/blending.

No new Dhan request, owner-local capture, restart, pin upgrade or policy activation is needed for the implementation and fixture tests. Accepted personal R1, INFY three-day C10 and short Thyrocare R2-V are complete; do not ask to repeat them. Live quote `RISK_TIME` remains a separate outstanding check within that accepted personal scope.

## Range facts to communicate

- Dhan/IPD's existing **1,825 inclusive calendar days per request** is a **local configured maximum**. It is not an observed or guaranteed Dhan limit, earliest-data depth, complete coverage, or exactly five calendar years in all leap-year intervals. The real vendor maximum remains unmeasured.
- Only daily `1D` is implemented by the pinned Dhan adapter; intraday is not available through it. A request longer than the local cap is rejected; no automatic chunking/pagination exists.
- Specific accepted historical observations cover INFY/NSE, 25–27 November 2026 (three calendar days), and Thyrocare/NSE, 27 November–1 December 2025 (five calendar days including a weekend). These are **instrument- and window-specific observations**, not a universal recommendation or proof that every other 3- or 5-day range works. Do not reduce the product limit to three/five days merely because those examples exist.
- An admitted range can return zero or incomplete data. The known examples do not prove a general historical depth, adjustment basis or execution eligibility.

## Required work

1. In `frontend/src/features/dhan/DhanHistorical.tsx`, make range copy **source-specific**. The current introductory text states a 1,825-day maximum even when `EQUICORE_NSE_EOD` is selected, while the source-selected EquiCore boundary does not apply the Dhan cap. When Dhan is selected, describe 1,825 as the *IPD local per-request cap* and vendor history/coverage as unverified. Do not impose it on EquiCore or assert EquiCore's own depth without evidence. Preserve the user's source selector and existing identity and daily-only restrictions.
2. Keep inclusive date semantics and fail-closed valid-calendar/inverted-range checks. A leap-day-aware inclusive count should be consistent with the Dhan backend: 1,825 days locally admitted, 1,826 rejected before the browser sends a Dhan request. Keep the existing backend check as authority. Avoid labeling this a qualified vendor maximum.
3. Clearly distinguish a returned count from completeness and the local range cap from available history. Render the provider's `coverageClaim` and qualification verbatim when supplied; preserve explicit unknown/malformed assessments. Present requested-window completeness and unresolved/missing/unexpected session information as supplied by IPD, not inferred from bar count. Distinguish per-series suppression from the separate domain freshness and keep `SNAPSHOT` informational.
4. For a zero-candle response say only that no candles were returned; do **not** assume the range consists of holidays or prove absence of trading. For known non-trading dates or calendar gaps, use only the actual assessment, stating unknown when calendar evidence is unavailable. Preserve the explicit unknown adjustment basis and existing no-execution/valuation implications.
5. Ensure malformed dates and over-cap Dhan ranges never issue a request. No silent fallback between Dhan and EquiCore, no fabricated provider limit, and no hidden repeated/chunked vendor calls. Prefer a short clear explanation over displaying raw internal JSON alone, but retain faithful details and don't invent a calendar or assessment.

## Tests and completion report

Cover Dhan versus EquiCore source changes, exact 1,825/1,826 inclusive day boundaries and leap-year windows, impossible and reversed dates, daily-only messaging, returned-zero/unknown calendars, known closed-day assessments, partial/missing-session and complete-window assessments, provider errors and `coverageClaim`, separate domain freshness failures, explicit adjustment uncertainty, and no fallback. Verify invalid ranges generate no transport call; test that EquiCore is not accidentally limited by the Dhan cap. Run focused UI/API/server tests, relevant typechecks/build and CI as feasible; report counts and any limits honestly. Tests are synthetic; do not describe them as live vendor qualification.

This W-21 usability work can proceed without waiting for a measured Dhan maximum. Do not declare broader W-18, W-21, W-39, M3/M4 or provider-wide qualification closed merely because UI copy and local validation pass. IPD's separate historical-validator fix is documented in the companion W-18 record; IRR already rejects impossible dates at its boundary, and this handoff does not require advancing the IPD pin.
