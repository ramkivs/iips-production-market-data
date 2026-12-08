# Thyrocare R2-V — separately specified three-session candidate

**Status: PRE-REQUEST / NOT EXECUTED.** The owner selected this short candidate, confirmed that the three ZIPs are from NSE, and authorized their publication. The previous 21-session expectation and execution history remain unchanged. No new vendor request, daemon activity, credential access, calendar modification or qualification promotion occurred while preparing this record. The overall provider status remains **`NOT_VENDOR_QUALIFIED`**.

## Source and verification

The ZIPs are byte-for-byte copies of the owner's attached `.zip.txt` files, with the added `.txt` removed; hashes match the owner's local original/copy hashes. The user identified NSE as source. This statement does **not** establish independent retrieval, original HTTP wire bytes, response headers, redirect chain, retrieval timestamp, or exact acquisition path: none was supplied. File contents and ZIP timestamps are not proof of origin or acquisition time. The ZIPs contain one UDiFF CSV each; no extracted duplicate is committed.

| Trade date | ZIP bytes | ZIP SHA-256 | CSV bytes | CSV SHA-256 | Rows |
|---|---:|---|---:|---|---:|
| 2025-11-27 | 179446 | `50cbae105af994e5e386bc0fe2f2b7e49a49edfe0cca582818fea37076923015` | 552721 | `0f2e22cdbef6a9dce9a695bf9328dac217377ced90e8b382bad3a13d69a86986` | 3202 |
| 2025-11-28 | 178829 | `08a8a50ed9e38ae1ef10c4f6512f05a7127c71b3c22f5215302b8bc80b53e32d` | 551216 | `10b4347602771b517dc319aa3193092c566bf63bfb9df3bdb87a7facf594bc08` | 3193 |
| 2025-12-01 | 181133 | `da33465392856db9ceb4bc64f58212e19c4c2b6cc26118f3511676dae008b79f` | 557254 | `efb2d09b77ac144d159b84306b3a0c0e95e3fa47033cfa9c9b4421a0c1101508` | 3228 |

`python verify_udiff.py` verifies file/member hashes and sizes, ZIP CRC and expected member, exact 34-field schema, all trade/business dates, unique ticker and ISIN rows, target segment/series/ID, exact source-value text, OHLCV invariants and previous-close continuity. It reads only, extracts no files and uses no network. `python test_verify_udiff.py` tests the verifier with in-memory synthetic valid and adversarial fixtures. These checks do not independently establish source transport or vendor behavior.

Each retained source row identifies `THYROCARE`, `EQ`, `INE594H01019`, instrument ID `17032`, NSE/CM/STK. `FinInstrmId` is the exchange file's recorded identifier; the governed target and mapping chain are separately retained in `target-identity.json`. The selected values are:

| Date | Open | High | Low | Close | Volume | Previous close |
|---|---:|---:|---:|---:|---:|---:|
| 2025-11-27 | 1500.40 | 1506.80 | 1470.00 | 1475.10 | 190639 | 1495.70 |
| 2025-11-28 | 510.00 | 518.60 | 482.00 | 495.70 | 1099016 | 1475.10 |
| 2025-12-01 | 489.00 | 492.00 | 482.50 | 485.00 | 292805 | 495.70 |

## New candidate and boundaries

[`candidate.json`](candidate.json) separately fixes the identity, inclusive 2025-11-27 through 2025-12-01 window, three scheduled sessions, exclusive vendor end 2025-12-02, supplied source digests, conditional bonus-only price hypothesis and strict full-row reconciliation rules **before any observation of this new candidate**. Weekend days lie inside the caller window and are not treated as sessions. The previously frozen 2025-11-14 through 2025-12-12, 21-session plan and its execution history remain historically intact.

The prior record identifies a candidate 2:1 bonus with 2025-11-28 ex-date and a 1/3 pre-ex price factor. The pre-ex source close divided by three is 491.70; the actual ex-date close was 495.70. Do not infer vendor adjustment from that gap, from adapter `isAdjusted`, or from an invented adjustment toggle. Any comparison to an adjusted hypothesis must account for all applicable actions and basis; otherwise it remains inconclusive. The smaller window cannot establish behavior over the earlier 21-session window or INFY-specific R2-I.

Still needed before a defensible R2-V finding: independently validate the primary event/ex-date/ratio and D04 factor, resolve applicable action/basis and source-provenance limitations, prepare a properly scoped execution path and synthetic tests, retain the vendor-reaching raw capture with independent digests, and compare **every** returned event-window candle. The INFY-only R1 DPAPI wrapper and the older Thyrocare 21-session executor must not be misrepresented as the new short-window executor. User authorization for vendor attempts is separate from proving these evidence prerequisites; this preparation did not execute one.
