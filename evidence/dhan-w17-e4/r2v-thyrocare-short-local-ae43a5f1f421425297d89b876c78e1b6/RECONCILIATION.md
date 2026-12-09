# W-17 Thyrocare three-session capture — local reconciliation

**Owner's local decision:** The owner considers this observation conclusive and accepts it for the Thyrocare short-window R2-V decision for their single-user, non-production application. **R2-V is locally accepted on a pragmatic, bonus-like interpretation**, not as a pass under the original frozen comparator. The observation strongly supports a 1/3 price pattern; the precise vendor mechanism, rounding and volume policy remain unconfirmed. R1 remains PASS/UNCHANGED; this decision alone does not resolve the separate INFY R2-I or broader C10, and does not establish overall vendor qualification. No follow-up vendor call was made during this review.

## Custody and bounded validation

The operator retained the original Windows package `H:\IIPS\iips-production-market-data\evidence\dhan-w17-e4\observations\r2v-thyrocare-short-ae43a5f1f421425297d89b876c78e1b6` and supplied five files. The local copies here match the operator-reported hashes byte-for-byte; the operator also reports that the original daemon raw file and package copy match. These files are included in the repository at the owner's request.

| File | SHA-256 |
|---|---|
| `ATTEMPT.json` | `522f9beae249a31ebb6d4cc0aa1cc1cdc59bd6bfc07e56eaf60466497ccdd286` |
| `capture-summary.json` | `f4071d91c89a79c61961f4232a3a0bf7c6a5724db0bb95d6ca3ff3b396012350` |
| `observation.json` | `c1fee57a1c8a3b603512ac41040fbf61daa7bbbbbf8642c972001bdf98466282` |
| `raw-exchange-1.json` | `fc4821666db5d4f4d3f5f4dd7593fac6fea522262c91126f29971987ab3446ad` |
| `validation.json` | `e20459aa78c6fcad682df91d16c7a59d5ae03f353b2dbc1b856da5c1815aeaef` |

All five records bind to correlation `381ea50b-4eb1-4d3b-a91f-5d4f1d793309`. The daemon-bound forced-refresh identity and inclusive window match the separate candidate. Independently checked the retained raw request: `POST https://api.dhan.co/v2/charts/historical`, exact JSON fields `securityId=17032`, `exchangeSegment=NSE_EQ`, `instrument=EQUITY`, `expiryCode=0`, `fromDate=2025-11-27`, exclusive `toDate=2025-12-02`. Request and both response bodies' byte lengths and hashes recompute; both captured vendor and daemon HTTP statuses are 200; the two required credential headers are redacted. The raw file hash matches both its summary copy binding and the operator's reported original-file hash. The normalized response text parses exactly to the saved body, is reported uncached, and resolves the requested scope. Each of the three vendor raw timestamps and all raw OHLCV values matches the corresponding normalized candle. There is one correlated raw exchange in this supplied package; this does not establish absence of unrelated requests elsewhere.

The canonical field array was independently constructed and hashed with SHA-256, giving `sha256:9e7134c0c8c195bd23b3cb637fef809d51359962b8857c6dafdd32472ad91022`, equal to the `BASELINE` revision digest. Baseline is not a repeat-read or revision result; accepted R1 is the separate INFY pair. The recorded validation binds to the exact observation hash. Independently running the existing offline validator against the supplied files produced **23 PASS, 2 INFO, 0 FAIL/BLOCKED**, identical individual check statuses and one matching raw exchange. Its `PASS` is a wire/semantic/calendar result, not a corporate-action-basis verdict.

## Every returned candle against retained NSE rows

The separate pre-request candidate's conditional rule compares pre-ex OHLC to the raw NSE price / 3 with absolute tolerance INR 0.005, and ex/post OHLC to the unscaled source at source precision. Volumes are reported against source, with no assumed bonus volume adjustment. All source ZIP bytes were rechecked by the existing verifier. Source origin is owner-confirmed NSE; independent acquisition/transport is not established.

| Session | Field | NSE source | Vendor raw / normalized | Conditional comparison |
|---|---|---:|---:|---|
| Nov 27 pre-ex | Open | 1500.40 | 500.13 | 1500.40 / 3 = 500.133333…; difference -0.003333…; within 0.005 |
| Nov 27 pre-ex | High | 1506.80 | 502.26 | 1506.80 / 3 = 502.266666…; difference -0.006666…; **outside 0.005** |
| Nov 27 pre-ex | Low | 1470.00 | 490.00 | 1470.00 / 3 = 490.00; exact |
| Nov 27 pre-ex | Close | 1475.10 | 491.70 | 1475.10 / 3 = 491.70; exact |
| Nov 27 pre-ex | Volume | 190639 | 190639 | exact source volume |
| Nov 28 ex | OHLC | 510.00 / 518.60 / 482.00 / 495.70 | 510.00 / 518.60 / 482.00 / 495.70 | all exact unscaled |
| Nov 28 ex | Volume | 1099016 | 1099016 | exact source volume |
| Dec 1 post | OHLC | 489.00 / 492.00 / 482.50 / 485.00 | 489.00 / 492.00 / 482.50 / 485.00 | all exact unscaled |
| Dec 1 post | Volume | 292805 | 292805 | exact source volume |

The unmodified comparator returned `fullRawOhlcvMatch=false` and `conditionalBonusOnlyPriceMatch=false`. The high differs from the mathematical bonus-only hypothesis by roughly 0.006667 rupee, exceeding the **pre-frozen** 0.005 tolerance. The owner has accepted the practical result despite this discrepancy; that decision does not change the original rule or its result. Truncation to two decimals is one possible explanation, not a verified vendor rule; an upstream rounding convention, another action/basis, source differences, or other causes remain unestablished. The observation is strong evidence of a bonus-like pre-event price pattern while ex/post prices and all volumes match the source, but it does not prove the vendor's mechanism, comprehensive adjusted basis, or a full raw/bonus-only match.

The returned candles and provenance both say `isAdjusted: false`. The checked-in Dhan adapter sets this field to `false` as an unverified default; it is not an established provider adjustment declaration or proof of the actual daemon-loaded code. In light of this observation, do not infer that the returned series is safely raw or apply the same factor a second time merely because the flag is false. The legacy close-transition helper is not a substitute for the frozen all-field comparison; no claim that it was used by this observation is made.

## Freshness and status

The response reports `dailyCompleteness.complete=true`, three returned and expected sessions, with no missing/duplicate/unexpected dates. The saved offline calendar attribution covers every requested calendar date; its aggregate `confirmsTradedSessions` is false, and the calendar extension's weekday schedule does not independently prove trades. The retained NSE per-security rows separately support that the three selected sessions traded. The on-disk validator/calendar do not prove daemon-loaded bytes.

All three `dailyFreshness` entries report `UNAVAILABLE`, `MISSING_COVERAGE` and `suppressExecution=true`; `LATEST_BAR_OVERDUE` is separately reported as of December 9. These fields do not prove a vendor failure or identify the root cause; preserve suppression.

A subsequent online search found an NSE-hosted [May 7, 2026 company board filing](https://nsearchives.nseindia.com/corporate/THYROCARE_07052026175752_Outcome.pdf) recommending a Rs 7 final dividend, subject to approval and with record date to be announced. A [secondary dividend chronology](https://www.indmoney.com/stocks/dividend/thyrocare-technologies-ltd-dividend) reports June 23, 2026 as ex/record date; that date and the actual action status remain candidates requiring primary verification. The web tool returned text, not retained original PDF or independently verified acquisition; neither source proves the complete applicable action set or how Dhan treats cash dividends.

**Next:** preserve the capture, the original comparison and the owner's local acceptance. Treat this observed Thyrocare series as bonus-like for this local decision and avoid applying a second bonus factor solely because `isAdjusted` says false. Separately consider the INFY-specific R2-I and the existing freshness suppression when relevant. Further vendor documentation or action-history research is optional for this accepted local decision; no repeat capture is needed.
