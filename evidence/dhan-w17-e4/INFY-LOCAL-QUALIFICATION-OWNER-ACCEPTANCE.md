# Owner acceptance: bounded local INFY daily historical evidence

**Decision: ACCEPTED for the bounded scope below.** The owner accepted option A in the [offline assessment](INFY-LOCAL-QUALIFICATION-OFFLINE-ASSESSMENT.md) for their single-user, local, non-production application. This is an additive decision; it does not rewrite prior observations, source files, frozen comparison results or the historical accepted governance record. No exact acceptance timestamp is asserted.

## Accepted claim

For a local historical-data comparison, the owner accepts the evidence for **Dhan v2 historical daily candles, INFY / NSE_EQ / INE009A01021, Dhan security ID 1594, inclusive 2026-11-25 through 2026-11-27**. This is a bounded owner-accepted qualification for that observed route, listing, interval and window—not provider-wide qualification. The accepted evidence includes:

- R1 **PASS / UNCHANGED**: two separate uncached same-process reads, with independently verified capture and content-digest bindings, as described in the [R1/C10 review](R1-C10-R2-OFFLINE-REVIEW-2026-12-08.md).
- All three returned OHLCV rows match the retained owner-identified NSE rows. For this local decision, the owner accepts the C10 identity and source-provenance limitations described in the assessment. This does not establish an independently documented acquisition, a November 2026 official ISIN master, or a pass under every original strict C10 condition.
- The owner previously accepted the separate Thyrocare short-window R2-V observation as bonus-like for local use; its original strict comparator result is preserved in the [reconciliation](r2v-thyrocare-short-local-ae43a5f1f421425297d89b876c78e1b6/RECONCILIATION.md).

## Scope and non-effects

For **this bounded decision**, the owner narrows the previously accepted R2-I obligation: the 2024 INFY dividend-specific result is outside the accepted claim, not passed or measured. The 2024 provider adjustment basis remains unknown. This acceptance does not cover other date windows, future reads, other instruments/listings/routes/intervals, dividend-crossing or long-horizon adjusted returns, total returns or point-in-time backtests. A future broader qualification requires a separate decision supported by appropriate evidence; the original broad W-17 criteria and provider-wide status are not silently regraded. The previous overall `NOT_VENDOR_QUALIFIED` remains the status for claims beyond this bounded owner-accepted scope.

This is a **manual decision boundary**, not a programmatic guard or a change to application/runtime qualification fields. It does not change or override freshness: the observed responses reported `UNAVAILABLE / MISSING_COVERAGE` with `suppressExecution: true`; no execution readiness is implied. The adapter's `isAdjusted: false` is an unverified default, not evidence of a raw basis. Do not apply a corporate-action factor a second time merely because of that flag.

## Next action

Retain the original R1 package on the operator's Windows host and the recorded evidence. Review and merge the associated evidence PR when ready. No new vendor read, R1 repeat, Thyrocare capture, code change, daemon restart or calendar change is needed to implement this **recorded decision**. If the owner later wants a wider scope or actionable freshness, address those separately; this acceptance itself does not implement either.
