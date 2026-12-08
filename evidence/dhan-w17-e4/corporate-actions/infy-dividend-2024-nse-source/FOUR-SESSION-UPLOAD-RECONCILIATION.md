# INFY four-session D114 archive recovery — additive record

**Evidence only; not a qualification decision.** R1, R2-I, R2-V and C10 remain separately open and overall `NOT_VENDOR_QUALIFIED`. No vendor request, capture, runtime change or governance change was made for this record. This record supplements rather than overwrites prior evidence.

## Custody and limits

The operator reported that the uploaded files were sourced systematically during the D114 NSE 10-year historical-engine work. They were copied from the operator's Windows staging folder, uploaded as byte-preserving `.zip.txt` attachments, and read as ZIP bytes. The operator had independently reported the 29 May and 3 June ZIP sizes and SHA-256 values before upload; the uploaded bytes match those values and the D114 legacy manifest. This is operator-reported custody, not independently verified acquisition history. In particular, the local 30/31 May uploads are the **replacement** ZIPs, not the recovered legacy-digest ZIPs: their relationship to any historical D114 acquisition is not established merely by the general custody statement.

The D114 manifest reports NSE URLs, HTTP 200, validity and `evaluatedAt`; those are report claims. Its `evaluatedAt` is not independently proven to be the retrieval time. Original HTTP bodies, response headers, redirect chains, and contemporaneous transport logs were not supplied. Matching a report digest confirms artifact consistency with that report, not exchange origin or independent acquisition. ZIP member timestamps are unzoned metadata, not acquisition timestamps. No fresh exchange retrieval was performed.

## Uploaded archives and stored copies

All paths below are relative to this directory. SHA-256, size, CRC, one expected member, member bytes and target rows were independently checked from the uploaded bytes. The verification script `verify_four_session_recovery.py` repeats checks against the retained repository files, including the distinct previously recovered 30/31 May legacy archives. It uses Python's standard library and makes no network requests.

| Date | Uploaded archive size / SHA-256 | Published path and status |
|---|---|---|
| 2024-05-29 | 102770 / `fc05aed8294acb8062d31cf3f555331b55adf2625e324a8c3ff3c9457f50ae0e` | `legacy-d114-original/cm29MAY2024bhav.csv.zip` — new, matches `evidence/d114-legacy/sha256-manifest.json` and historical acquisition report |
| 2024-05-30 | 102502 / `97ee6510f373236eaf2e71c251549a5f19bd8a285cfb8cd7d32ecf7537eb07ab` | `cm30MAY2024bhav.csv.zip` — upload byte-identical to existing replacement; no duplicate added |
| 2024-05-31 | 103574 / `485b460621f7af3733a2ea22b296fbd1597d462fdc75a08c4e4bad30a3dfaf1e` | `cm31MAY2024bhav.csv.zip` — upload byte-identical to existing replacement; no duplicate added |
| 2024-06-03 | 106028 / `11e0532056f92aa4ac9f7126035771012deb82e8d679d9be2e2b8f9307b866e5` | `legacy-d114-original/cm03JUN2024bhav.csv.zip` — new, matches the D114 legacy reports |

The separately retained D114-reported-digest ZIPs for 30 and 31 May remain at `legacy-d114-original/cm30MAY2024bhav.csv.zip` and `legacy-d114-original/cm31MAY2024bhav.csv.zip`, with hashes `4e479a58c50eb2777a913f9906dc2e0896c2470b2421eaa2d75ea2b208fd8694` and `2cc3819eac5f1dafa13c2eeccd90167815370c41856093f7505c3a6292e2d4be`. The distinct archives remain intact. For each date their complete CSV bytes equal the replacement member, but the ZIP bytes differ in the DOS time fields. The cause and independent transport remain unverified; see `R2-I-SOURCE-RECOVERY-DISPOSITION-2026-12-07.md` and `INFY-PIT-COVERAGE-AND-INDEPENDENCE-REVIEW-2026-12-07.md`.

## Extracted content and continuity

Extracted member hashes below were computed from complete decompressed bytes; the new CSVs are not separately published. Each archive has one expected CSV member and passes the ZIP CRC check. Each CSV has the reported data-row count and exactly one `INFY`/`EQ` row with `ISIN=INE009A01021` and the expected session date.

| Session | CSV bytes / SHA-256 | Data rows | INFY OPEN / HIGH / LOW / CLOSE | Quantity | PREVCLOSE |
|---|---|---:|---|---:|---:|
| 29 May | 254812 / `40c8d043ce03a918774ab9326f0dd3a5e889d3c9c2e48e6eaa398a84a7b7760e` | 2719 | 1465.4 / 1465.5 / 1450 / 1450.95 | 7401634 | 1467.05 |
| 30 May | 253909 / `4e5a44471ab3d9558778c162a22f6b1910e291fde5cff52973df806f70ca21b8` | 2707 | 1442.8 / 1449.85 / 1421.55 / 1427.45 | 9663150 | 1450.95 |
| 31 May | 256484 / `b19886a96cbbda5f28474bd681bf21753b8ee73638bab880904f3f2ee390e0dc` | 2736 | 1409.8 / 1436.75 / 1400 / 1406.9 | 37113815 | 1427.45 |
| 3 June | 262272 / `3017c1beb2ef272aef131630e1f89d15ffe05820f7b9509da13ec56f33cee2b2` | 2806 | 1440 / 1440 / 1404 / 1405.9 | 10589244 | 1406.9 |

Each subsequent session's `PREVCLOSE` equals the preceding listed session's `CLOSE`. This is internal consistency, not independent market-source corroboration. The 29 May and 3 June counts agree with the related UDiFF report claims; UDiFF source bytes and INFY rows remain unverified. This four-session exchange-format package is not a vendor candle comparison, evidence of vendor adjustment basis, complete action coverage, PIT availability, C10 closure, or execution authorization. Source independence and original transport remain unverified; November source files remain separate outstanding evidence.
