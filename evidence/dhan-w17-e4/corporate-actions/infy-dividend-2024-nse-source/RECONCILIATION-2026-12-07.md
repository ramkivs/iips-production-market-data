# INFY 2024 dividend: official-source and bhavcopy reconciliation

**Date:** 2026-12-07. **Status:** event text and selected rows reconciled; earlier archive-hash discrepancy unresolved; original external event/issuer PDF bytes not retained. **R2-I: OPEN; provider: NOT_VENDOR_QUALIFIED.** No Dhan access, vendor request, capture, contract change, or qualification decision.

**Finalization addendum:** [D02/D04 compatibility and source boundary](COMPATIBILITY-ASSESSMENT-2026-12-07.md) documents the later page-fetch, classifies the retained API transcription as secondary rather than original response evidence, records exact rational arithmetic and implementation diagnostics, and identifies acceptance gaps. The later read did not expose original HTTP bytes, status or headers.

## Workspace and lineage

The session started on branch `arena/0cab034e-iips-production-market-data`, HEAD `073db19de5ae0ceb9c81db0e552052dee0494e74`, with two pre-existing untracked preparation artifacts. Commit `35babfcc1eea75af8625114cbab8207abbd473bd` was fetched from the user-specified branch without switching branches. Its diff adds only the four bhavcopy files below; those four files were restored from that commit into the current branch's worktree. The donor commit is not an ancestor of HEAD; unrelated donor-branch changes were not imported. Restored files are not yet committed on the current branch. Their earlier acquisition timestamp and HTTP capture are not contained in that commit; its author/commit timestamp is 2026-12-07T20:57:47+05:30, not an acquisition timestamp.

This is a later additive reconciliation of [the prior preparation](../../infy-dividend-2024-offline-preparation-2026-12-07.md). Its statements that no official ex-date or selected rows were available and that the factor was non-numeric were accurate at that earlier preparation point but are superseded by the evidence below, without editing that earlier record.

## 1. Event and source records

The [NSE corporate-action API](https://www.nseindia.com/api/corporates-corporateActions?index=equities&symbol=INFY&from_date=01-05-2024&to_date=30-06-2024) returned a **single entry** for `INFY`, `EQ`, `INE009A01021`, with `exDate=31-May-2024`, `recDate=31-May-2024`, subject `Annual General Meeting/Special Dividend - Rs 8 Per Share /Dividend - Rs 20 Per Share`. This independently identifies the **exchange ex-date** and shows both amounts in the same event entry. It does **not** specify a factor or establish a vendor's adjustment convention.

The [Infosys board outcome](https://nsearchives.nseindia.com/corporate/INFY_19042024210728_OutcomeofBM.pdf) separately establishes **18 April 2024** recommendation of the ₹20 final and ₹8 special dividends, both with a **31 May 2024 record date**. It is an issuer filing hosted by NSE; its record date is not used as proof of the ex-date. [Infosys audited results](https://www.infosys.com/investors/reports-filings/quarterly-results/2024-2025/q1/documents/q1-fy25-financial-results-auditorsreports.pdf), note 2, state approval at the **26 June 2024** AGM and payment on **1 July 2024**. [NSE/CML/60284](https://nsearchives.nseindia.com/content/circulars/CML60284.pdf), Annexure 6, identifies Infosys `INFY/EQ/INE009A01021`, in a January 2024 circular for a pari passu further issue. The selected bhavcopy rows independently contain that same ISIN.

The event and issuer sources were read through a page-fetch service between **15:30:04Z and 15:30:30Z on 2026-12-07**; the tool exposed no exact timestamp, upstream body bytes, byte count, headers or redirect chain. The API result's final URL was `https://www.nseindia.in/api/corporates-corporateActions?index=equities&symbol=INFY&from_date=01-05-2024&to_date=30-06-2024`; the request began at the `.com` URL above. The original PDFs were parsed for text, not saved as originals. The following **durable transcriptions/excerpts**, locally created from the tool results, are retained; their sizes and digests describe only those local files, not the external HTTP responses or PDFs:

| File | Bytes | SHA-256 |
|---|---:|---|
| `nse-corporate-action-page-fetch-transcription.json` | 340 | `ea24f185f0a3428fa2d89dd2361bc1e7fa8e5ca682fd77ad1b614afcb55dc70c` |
| `official-source-excerpts.md` | 3231 | `64fa3b0671c587c15ba97a902ccde11b975e31e5f1d4449b2233d777e7db6a13` |

The transcription includes a local newline and is not asserted to be the original JSON response bytes. See `official-source-excerpts.md` for source URLs, locations, quotations, and source limitations. Retain original event response/PDFs and acquisition metadata from an exchange-access environment if a byte-for-byte independent archive is required.

## 2. Bhavcopy verification

Original-format ZIP and extracted CSV names, local byte sizes and independently recomputed SHA-256s from the imported commit:

| File | Bytes | SHA-256 |
|---|---:|---|
| `cm30MAY2024bhav.csv.zip` | 102502 | `97ee6510f373236eaf2e71c251549a5f19bd8a285cfb8cd7d32ecf7537eb07ab` |
| `cm30MAY2024bhav.csv` | 253909 | `4e5a44471ab3d9558778c162a22f6b1910e291fde5cff52973df806f70ca21b8` |
| `cm31MAY2024bhav.csv.zip` | 103574 | `485b460621f7af3733a2ea22b296fbd1597d462fdc75a08c4e4bad30a3dfaf1e` |
| `cm31MAY2024bhav.csv` | 256484 | `b19886a96cbbda5f28474bd681bf21753b8ee73638bab880904f3f2ee390e0dc` |

Both ZIPs pass CRC/integrity checks and each contains one CSV whose extracted bytes match the corresponding committed CSV exactly. The check is reproducible with `python evidence/dhan-w17-e4/corporate-actions/infy-dividend-2024-nse-source/verify_bhavcopy.py`; it checks hashes, unique row identity/date, ZIP members and bytes, and computes the factor independently with Decimal. Its SHA-256 is `779b4bf276f1f0408c2893b00743292be2d6f28819efe844234fe183b6a16922` (3233 bytes).

Selector for each CSV: `SYMBOL=INFY`, `SERIES=EQ`, `TIMESTAMP=30-MAY-2024` or `31-MAY-2024`; exactly one row per date, each with `ISIN=INE009A01021`. Values below are the source field strings, **not padded or rounded**:

| Session | OPEN | HIGH | LOW | CLOSE | TOTTRDQTY |
|---|---:|---:|---:|---:|---:|
| 30 May 2024 | `1442.8` | `1449.85` | `1421.55` | `1427.45` | `9663150` |
| 31 May 2024 | `1409.8` | `1436.75` | `1400` | `1406.9` | `37113815` |

The 31 May row's `PREVCLOSE=1427.45` matches the 30 May `CLOSE`. These records support traded sessions and the selected event boundary; retain separate explicit exchange calendar attribution if required by the execution plan.

## 3. Unresolved historical acquisition-manifest discrepancy

The earlier `evidence/d114-legacy/historical-acquisition-manifest.json` and `sha256-manifest.json` report the same legacy NSE URLs, ZIP filenames and byte counts, but different ZIP hashes:

| Date | Prior D114-legacy reported ZIP SHA-256 | Published ZIP recomputed SHA-256 |
|---|---|---|
| 30 May | `4e479a58c50eb2777a913f9906dc2e0896c2470b2421eaa2d75ea2b208fd8694` | `97ee6510f373236eaf2e71c251549a5f19bd8a285cfb8cd7d32ecf7537eb07ab` |
| 31 May | `2cc3819eac5f1dafa13c2eeccd90167815370c41856093f7505c3a6292e2d4be` | `485b460621f7af3733a2ea22b296fbd1597d462fdc75a08c4e4bad30a3dfaf1e` |

Earlier documented URLs are https://nsearchives.nseindia.com/content/historical/EQUITIES/2024/MAY/cm30MAY2024bhav.csv.zip and https://nsearchives.nseindia.com/content/historical/EQUITIES/2024/MAY/cm31MAY2024bhav.csv.zip . Earlier manifests report acquisition 2026-09-20 and HTTP 200; their source files are not present here. No original network response metadata for the newly published files is present in the four-file commit. Equal filename and byte count do **not** prove identical content. Different SHA-256 values prove the archived byte sequences as represented by the two digests differ, assuming the historical records are accurate; ZIP metadata/repackaging, content revision, capture or hashing error are possibilities, **not established causes**. CRC, self-consistency and Git provenance verify the published copy's integrity, not its original NSE transport or equivalence to the prior copy. Do not overwrite either historical record or silently choose one as authoritative.

Reconcile by recovering the prior ZIPs and acquisition logs from the original operator host; recompute both SHA-256s from both copies and compare archive member metadata, decompressed bytes, row counts and every INFY field. Independently retrieve fresh NSE originals and HTTP evidence where authorized, preserving bytes and timestamps. A match to one copy would not erase the mismatch. Until then the provenance discrepancy is **OPEN** and the candidate price basis is conditional, not an independently resolved historical-acquisition equivalence.

## 4. Proposed numerical factor (not an observed vendor result)

The exchange row groups both dividends at one ex-date, and issuer records identify both per share. Under the **proposed**, not exchange-prescribed, combined cash-dividend D04 price-multiplier convention: `P=1427.45`, `D=20.00+8.00=28.00`, `f=(P-D)/P=1399.45/1427.45=0.980384601912501313531121930715611755` (36 significant digits, Decimal). This uses the published copy's cum close and remains conditional on resolving its source provenance and validating the selected convention; it does not demonstrate vendor price basis or D02 application. Do not multiply two factors each computed from the same unchanged P, or apply the combined amount and individual records twice.

Using exact factor and decimal paise rounding, predicted adjusted **30 May** OHLC = `1414.50 / 1421.41 / 1393.67 / 1399.45`. **31 May** OHLC remains unchanged for this event alone. These are modeled reference values, not returned vendor candles. Existing `adjustHistoricalPrice` uses JavaScript `Math.round` and the cumulative helper rounds the factor to six decimals, so test their actual precision separately. Raw ex/cum move is approximately −1.439630%; adjusted-series return is approximately +0.532352%; one-share cash holding return `(1406.9+28)/1427.45−1` is approximately +0.521910%. Different return semantics must not be conflated. No cash-dividend volume multiplier is assumed.

## 5. Next evidence and governance

The prior preparation describes a proposed same-session, field-by-field dividend-specific discriminator, D04-to-D02 gaps and double-adjustment guard requirements. They remain unimplemented and unmeasured. Before making a claim: resolve or explicitly adjudicate the differing exchange ZIP provenance without altering prior evidence; retain source originals as required; verify event coverage and other actions for the claimed history and adjustment endpoint; freeze a precision-aware discriminating method; and demonstrate correct INFY D02 adjusted values or safe factor application and double-adjustment prevention. Separately authorize any future vendor execution. R2-V, R1 and broader C10 are distinct gates; this two-session package does not close them or grant execution authority.
