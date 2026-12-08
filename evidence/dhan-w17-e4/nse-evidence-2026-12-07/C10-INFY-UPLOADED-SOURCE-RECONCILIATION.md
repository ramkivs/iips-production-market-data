# C10 INFY — uploaded November 2026 exchange-file evidence

**Additive evidence, not qualification.** The operator supplied three CSV files and stated they are from NSE; the operator authorized their publication. Original HTTP response bodies as transmitted, headers, redirect chains, acquisition logs and exact retrieval times for these copies were not supplied. The upload was not an independent exchange retrieval, and the operator's statement is not independent transport verification. Retained byte hashes establish the identity of the uploaded files, not the source of those bytes. No vendor request, capture, daemon restart, runtime configuration change, governance change or acceptance decision occurred for this record. Overall status remains **`NOT_VENDOR_QUALIFIED`**; R1, R2-V, R2-I and broader-window C10 remain separate and open.

This record supplements the historical `README.md` and `c10-infy.json`. Their statements that complete source files were not available accurately described the earlier preparation; file availability is now superseded by the retained uploads below. The old records are not rewritten. It does not change the prior note that independent listing-to-ISIN identity proof and full-window C10 vendor evidence were missing.

## Retained files and bounded checks

The filenames below are relative to this directory. Sizes and SHA-256 values were independently recomputed from the uploaded bytes and checked after retention. The local `.gitattributes` marks these files `-text` to preserve bytes through Git. The validator `verify_c10_infy_uploaded_sources.py` performs read-only checks of byte sizes/digests, CSV structure, row counts, unique INFY/EQ/date rows, listed OHLCV and previous-close continuity; it compares 26/27 source values against the retained prior corroboration report. No network or credentials are used.

| Date | Retained file | Bytes | SHA-256 | Data rows |
|---|---|---:|---|---:|
| 2026-11-25 | `sec_bhavdata_full_25112026.csv` | 404275 | `23c95036d75c48b8b896e4a5b11ea7073e15c40cb62011958c189e623cb9cdca` | 3569 |
| 2026-11-26 | `sec_bhavdata_full_26112026.csv` | 403413 | `2d3a4b9cc4bfff78e95e0a1cbb22529c58bef522fdbfd461804eefe52e387ab8` | 3571 |
| 2026-11-27 | `sec_bhavdata_full_27112026.csv` | 403571 | `784a7ca66cac4c398f8d9f4795f80321de98a5e954c7430e22c53c9ead024497` | 3572 |

The original 26/27 December 3 record, `../nse-post-session-corroboration-2026-12-03.json`, reports HTTP 200 and retrieval times `2026-12-03T10:59:51.647Z` and `2026-12-03T10:59:53.664Z`. Its verifier hashed UTF-8 bytes of decoded response text; the hashes and sizes reported there match the uploaded bytes. This permits rechecking the prior reported digest and values against the newly retained files; it does **not** prove that the prior response's original wire bytes were retained or that these uploads are the same acquisition. The user supplied no separate retrieval time or HTTP record for any uploaded copy. The 25 November file had no comparable prior file digest in the C10 manifest.

## INFY / EQ rows

Each file has exactly one INFY/EQ row for the selected date. The 15-column source contains `SYMBOL`, `SERIES` and `DATE1`, but **no ISIN column**. Thus these checks do not independently prove `INE009A01021` or the Dhan security-ID-to-exchange-listing link.

| Date | OPEN / HIGH / LOW / CLOSE | TTL_TRD_QNTY | PREV_CLOSE |
|---|---|---:|---:|
| 2026-11-25 | 1141.80 / 1151.90 / 1122.40 / 1130.00 | 14498633 | 1103.40 |
| 2026-11-26 | 1151.00 / 1185.00 / 1148.30 / 1183.00 | 16676971 | 1130.00 |
| 2026-11-27 | 1179.00 / 1179.00 / 1151.30 / 1151.30 | 10015114 | 1183.00 |

The 26/27 values match the earlier retained source-row transcriptions and the prior report's recorded Dhan values for all five fields. This is a recheck against the *prior record*, not a new vendor request or independent revalidation of the original vendor capture. The 25 November source row is newly available; no vendor candle for that date is established by this record. Previous-close continuity across the three rows is internal consistency, not independent source corroboration.

The C10 gate requires an appropriately authorized, raw-captured, complete daily window of more than two expected sessions, verified calendar/traded-session attribution, official listing identity, and exact source-precision OHLCV reconciliation for every returned candle, plus its other governed conditions. These files alone do not establish those conditions, settle provider adjustment basis, close the separate R1/R2-V/R2-I gates, or authorize execution. Differences from any future authoritative source or vendor comparison must be reported without overwriting these files or prior records.
