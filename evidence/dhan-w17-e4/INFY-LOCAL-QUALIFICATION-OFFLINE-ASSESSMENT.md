# INFY daily data: practical offline qualification assessment

**Subsequent decision:** The owner accepted option A; see the additive [bounded local acceptance](INFY-LOCAL-QUALIFICATION-OWNER-ACCEPTANCE.md). The assessment below retains its original proposed wording as the basis for that decision.

**Scope:** single-user, local, non-production. This is a recommendation for the owner, not a new acceptance or a change to a runtime gate. No network or vendor request, live capture, daemon change, calendar change or adjustment implementation was made for this assessment. It reviews existing retained evidence and source code; the previous R1 checks and source verifiers were not rerun. Historical records and the original thresholds remain unchanged.

## What is established for the observed 2026 window

R1 passed as **UNCHANGED** for two uncached same-process reads of INFY `EQ_INFY_IN` / `NSE_EQ` / `INE009A01021`, Dhan security `1594`, daily, inclusive **2026-11-25 through 2026-11-27**. The [R1/C10 review](R1-C10-R2-OFFLINE-REVIEW-2026-12-08.md) records independent checks of the supplied observations and raw captures, including both content digests. The original R1 package remains on the operator's Windows host; this repository retains its analysis, not that package.

All 15 OHLCV fields in each read matched the three retained, owner-identified NSE rows exactly. Prices below are INR; volumes are shares.

| Session | Open | High | Low | Close | Volume |
|---|---:|---:|---:|---:|---:|
| 2026-11-25 | 1141.80 | 1151.90 | 1122.40 | 1130.00 | 14498633 |
| 2026-11-26 | 1151.00 | 1185.00 | 1148.30 | 1183.00 | 16676971 |
| 2026-11-27 | 1179.00 | 1179.00 | 1151.30 | 1151.30 | 10015114 |

The [retained November files and hashes](nse-evidence-2026-12-07/C10-INFY-UPLOADED-SOURCE-RECONCILIATION.md) have one INFY/EQ row per date, but no ISIN column. The owner confirmed that the files came from NSE; their original acquisition is not independently documented. Other retained evidence links INFY/EQ/INE009A01021 in January and May 2024, and the Dhan mapping identifies 1594; this is useful supporting identity evidence, not an independently verified November 2026 listing master. The prior 26/27 report's decoded-text digests match the uploaded files; this does not establish independent transport or acquisition of their original bytes.

**Practical C10 recommendation:** the owner may accept these three exact field-by-field matches and the existing identity links for a *bounded local* decision. That would be an explicit owner acceptance of the remaining identity/provenance limitations, not proof of independent acquisition or a finding that every original strict C10 condition passed. No longer window is implied. The owner has not made this C10 decision yet.

## What the 2024 dividend material shows—and does not show

The retained [event-source recheck](corporate-actions/infy-dividend-2024-nse-source/EVENT-SOURCE-RECHECK-2026-12-07.md) supports a ₹20 final plus ₹8 special dividend, with 31 May 2024 ex/record date as a retrospective candidate. The [four-session exchange-format records](corporate-actions/infy-dividend-2024-nse-source/FOUR-SESSION-UPLOAD-RECONCILIATION.md) give the following same-listing values:

| Session | Open / High / Low / Close | Volume |
|---|---|---:|
| 2024-05-30 | 1442.80 / 1449.85 / 1421.55 / 1427.45 | 9663150 |
| 2024-05-31 | 1409.80 / 1436.75 / 1400.00 / 1406.90 | 37113815 |

The documented **conditional, retrospective** reference assumes these raw exchange inputs, only the combined ₹28 distribution, adjustment endpoint 31 May and a cash-dividend price-factor convention. Its exact multiplier is `(1427.45 - 28) / 1427.45 = 27989/28549 ≈ 0.9803846019`; the 30 May conditional adjusted OHLC is **1414.50 / 1421.41 / 1393.67 / 1399.45**, and 31 May remains unchanged for this event. Under that convention, cash dividends alone do not change the share volumes. The [reference vector](corporate-actions/infy-dividend-2024-nse-source/INFY-DIVIDEND-REFERENCE-2026-12-07.json) is arithmetic on exchange rows, **not a Dhan observation or demonstrated application result**. Source completeness and a 2024 point-in-time status remain unestablished; the June 26 shareholder approval cannot be treated as known at the June 15 cutoff.

The reviewed W-17 evidence contains no matched 2024 Dhan INFY observation spanning this dividend. The 2026 exact matches and the accepted Thyrocare bonus-like result do not establish whether 2024 INFY Dhan candles were cash-dividend adjusted. The actual basis remains **UNKNOWN**. The existing bonus/split close-ratio helper does not establish a dividend basis; its broad tolerance and ordinary market movement make that inference especially unsafe for a roughly 1.96% dividend factor.

## Current implementation boundaries

- [`dhan_historical_adapter.ts`](../../src/providers/dhan/dhan_historical_adapter.ts) copies returned OHLCV and assigns `isAdjusted: false` to candles and provenance; that boolean is a default, not proof of raw basis. The reviewed normalization path does not implement an INFY dividend adjustment or a double-adjustment check.
- [`corporate_actions.ts`](../../src/pit/corporate_actions.ts) supplies a scalar dividend factor, but its cumulative helper does not take a candle date and rounds to six decimal places. Its generic volume helper divides by the price factor, which is not appropriate by assumption for a cash dividend. Do not use those helpers as a proven end-to-end dividend-adjustment pipeline.
- The corporate-action export describes its empty action array as absence of recorded data, not proof that no action occurred ([source](../../src/identity/irr_identity_source_export.ts)). The [previous technical review](corporate-actions/infy-dividend-2024-nse-source/D02-D04-DIVIDEND-TECHNICAL-REVIEW-2026-12-07.md) describes the remaining actual-path gaps; a design is not an implemented safeguard.
- The observed daily freshness reports `UNAVAILABLE / MISSING_COVERAGE` and `suppressExecution: true`. A local historical-evidence acceptance would not clear that suppression or demonstrate current execution readiness.

## Smallest practical decision for the owner

**Recommended option A: narrowly accept the existing evidence** for Dhan v2 daily INFY/NSE_EQ on the observed **25–27 November 2026** window, as a local historical-data comparison. Accept the C10 identity/provenance limitations explicitly. Keep the 2024 dividend-specific R2-I and any long-horizon, adjusted-return, total-return, PIT backtest or other date-window claim **outside this acceptance**, rather than presenting them as passed. R2-V is already locally accepted by the owner for the separate Thyrocare bonus observation; R1 is already passed. Under this option the owner would also be explicitly narrowing the previously accepted R2-I obligation for this bounded decision, not demonstrating that it passed. This is a proposed scope change and requires the owner's decision; overall status remains `NOT_VENDOR_QUALIFIED` until that decision and corresponding record are made.

This is a **manual scope boundary**, not a code-enforced guard. Do not rely on the `isAdjusted` flag or calculate adjusted/total returns across corporate actions from this acceptance, and do not override existing freshness suppression. It does not qualify Dhan provider-wide, future windows, other instruments or intraday data.

**Option B: include INFY dividend-crossing/long-horizon adjusted data.** Keep R2-I open, choose an eligible INFY event/window and endpoint, obtain a matching actual provider observation when not restricted to offline work, reconcile its same-session OHLCV with exchange values and an explicit adjusted hypothesis, and either establish suitable provider-adjusted values or implement and test a safe one-time adjustment with action provenance and basis handling. The existing 2024 reference is a useful starting point but does not prove the vendor outcome or current retention eligibility. Some source/PIT limitations may be accepted by the owner for local use; missing provider data and absent double-adjustment protection must not be presented as measured or implemented. Do not repeat R1 or the Thyrocare capture.

If the owner chooses option A, the next action is a short additive decision record describing the bounded scope and exceptions; no new vendor call is needed for that decision. If option B is chosen, first prepare a simple concrete observation/implementation plan, with no automatic execution while the current request is offline-only.
