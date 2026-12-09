# Offline quote-freshness policy comparison — decision aid, not implementation

**Status:** research only; no policy acceptance, production wiring, daemon changes, live request, or calendar activation. All timestamps and prices are synthetic. This compares D01 quote classification only; D02, security-level trading, loaded daemon state, provider timestamp semantics, and real quote quality are not established. The checked-in 2026 calendar proposal remains unactivated and byte-unchanged.

## Compared policies

All start with the *same original evaluator and proposal calendar gate*: a missing/unknown date, invalid/future observation, or observation outside a permitted interval remains UNAVAILABLE. Quality uses default D01 thresholds of 900 seconds GOOD and 1,800 seconds as the last STALE second; STALE remains usable under the existing concession. The experiment also checks an explicitly supplied 600/1,200-second configuration. No threshold or production contract is changed.

1. **Existing session:** evaluator's sum of overlap with the proposal's intervals. This is the baseline, not elapsed time. The proposal is a venue-level envelope, not proof of a particular security's tradability.
2. **Dual wall:** worst of the baseline verdict and a second 24-hour wall-clock verdict using the same effective thresholds. This provides a strict absolute elapsed-time bound, but intentionally forfeits retained-quote use after ordinary overnight/weekend closures. It still accepts a very recent CAS-window timestamp without proving security eligibility. A longer or differently graded wall cap is a different policy, not demonstrated here.
3. **Bounded-risk clock plus CAS timestamp gate:** worst of the baseline verdict and a second clock counting every second `09:15–16:00 IST` on the proposal's ordinary OPEN days **December 7–31 only**, including auction order-entry and transition/buffer periods. This is a conservative *risk clock*, **not** a representation or claim of actual trading in those periods. Additionally, reject any observation timestamp from `15:38:00` through `15:45:00` inclusive on those days, with synthetic reason `CAS_TIMESTAMP_WITHOUT_SECURITY_EVIDENCE`, even if evaluated later. Existing baseline gate is applied first, preventing the broader risk clock from admitting otherwise invalid observations. The experiment does not examine or implement a security-specific CAS evidence source: this blunt gate rejects valid CAS trades too. Previous snapshot rows before December 7 are deliberately unchanged. Closing gaps in this bounded way does not establish safety for security halts, special sessions, other dates, sudden price changes, after-hours events, or any non-CAS timestamp.

Both hypothetical alternatives are constructed not to return a better quality than the baseline for these inputs, but that alone does not make them universally safe. Their proposed failure reasons and second clock are **not** production contracts or runtime code. The current evaluator, normalizer, cache and status endpoints are unchanged and know nothing about them.

## Observed synthetic results

Ran the pinned draft through the current evaluator, separately for NSE and BSE. The two venues have the same results for these deliberately identical ordinary-day examples; this does not imply their schedules or exceptions are universally interchangeable. In each cell, `G`, `S` and `U` mean GOOD, STALE and UNAVAILABLE; seconds are the respective policy's clock. All times are IST.

| Synthetic scenario | Existing session | Dual wall | Bounded risk + CAS gate |
| --- | --- | --- | --- |
| Dec 8 15:30 → 15:50 | G / 420s | S / 1,200s | S / 1,200s |
| Dec 8 15:20 → 15:55 | S / 1,320s | U / 2,100s | U / 2,100s |
| Dec 8 15:20 → 16:01 | S / 1,620s | U / 2,460s | U / 2,400s (clock stops at 16:00) |
| Dec 8 CAS timestamp 15:40 → 16:30 | G / 900s | U / 3,000s | U / 1,200s; CAS gate |
| Dec 8 15:59 → Dec 9 09:16 | G / 120s | U / 62,220s | G / 120s |
| Dec 11 15:59 → Dec 14 09:16 | G / 120s | U / 235,020s | G / 120s |
| Dec 24 15:59 → Dec 28 09:16 | G / 120s | U / 321,420s | G / 120s |
| Dec 4 15:34 → Dec 7 09:16 | G / 720s | U / 236,520s | G / 720s; earlier envelope retained |

`CAS gate` means hypothetical suppression regardless of eligibility; it does **not** claim the synthetic timestamp was an actual trade. At 15:38 and 15:45 exactly the baseline accepts an observation, while the conservative candidate rejects it. A 15:35 observation is rejected by the original gate in all three policies. Missing or UNKNOWN intermediate date, a future observation, a holiday observation, and a request spanning into 2027 all fail closed under all three. Default 900/901 and 1800/1801-second edges and custom 600-second thresholds were checked.

The old-envelope example is especially important: the bounded candidate intentionally leaves pre-December-7 rows unchanged, including the old venue-level CAS envelope. It is therefore **not** a solution for every historical date or every possible CAS eligibility issue. Across nights and weekends it deliberately keeps the baseline's frozen clock, so a quote can remain GOOD for a long wall-clock time. Whether that behaviour is acceptable remains an owner/product policy decision; GOOD does not mean a live quote, tradability or an official close.

## Recommendation and remaining work

Recommend considering the bounded-risk/CAS-gate alternative for a **separate offline design and test change**, because it targets the demonstrated December daytime gap while preserving the accepted retained-quote approach in these examples. Do not activate or deploy this experiment: owner acceptance must explicitly choose whether to reject all possible CAS timestamps, which after-hours retention policy to use, and how to handle older rows, special sessions, intraday halts, evidence of security eligibility, and clock behaviour when quote status changes.

Before any implementation or activation: renew the exchange-notice/exception review; obtain any necessary owner and contract decisions; design consistent behavior in quote normalization, cache refresh, projection/status and direct evaluator paths without weakening existing fail-closed checks; add boundary, configured-threshold, old-snapshot, daily, overnight, multi-session, missing-date, future-timestamp, and cross-platform tests; then seek separate approval for deployment and daemon restart. Real provider semantics and vendor qualification are outside this offline comparison. A separately sourced 2027 calendar remains needed.

## Reproduction

From the repository root, compile the *current sources* into a fresh temporary directory and run the comparison against those compiled files. The proposal hash is pinned; the compiled directory is supplied explicitly so this does not rebuild the daemon's `dist` directory. Requires local Node.js, TypeScript dependencies, and Python is **not** required for this comparison. These commands were run in the Linux sandbox. The owner also reported running the same comparison on Windows against the prior isolated build and supplied the final `PASS: 132 policy/scenario/exchange assertions` line and scenario results; a separate process exit-code line was not provided. This is user-reported offline evidence, not proof of the daemon's loaded build or calendar.

```sh
out=$(mktemp -d)
node node_modules/typescript/bin/tsc --outDir "$out" --declaration false --declarationMap false
printf '{"type":"module"}\n' > "$out/package.json"
node evidence/dhan-w17-e4/calendar-policy-comparison/compare.mjs "$out"
```

Result: **132 policy/scenario/exchange assertions passed**, with 18 named scenarios, two gap mutations and two configured-threshold checks per exchange across three policies. The comparison is a local synthetic experiment, not a substitute for a full production test suite or a claim about market operation.
