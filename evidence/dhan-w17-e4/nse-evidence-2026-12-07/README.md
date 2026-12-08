# W-17 exchange evidence preparation — 2026-12-07

**Incomplete.** These manifests enumerate the required records and preserve the prior two-session INFY corroboration without presenting it as a fresh fetch or a complete, re-verifiable exchange evidence package. They make no acceptance decision. `NOT_VENDOR_QUALIFIED` and the accepted governance remain unchanged; R2-I remains blocked pending an eligible in-retention INFY event.

## Access and provenance

The execution environment permits outbound access only to a limited host list that does not include NSE. A direct HTTPS request for the 26-Nov-2026 archive file failed during TLS setup, before an HTTP response. A separate page-fetch attempt for that URL returned HTTP 500. No other date was individually requested. Neither failure establishes that an exchange record is absent, a security did not trade, or NSE itself is unavailable. Candidate archive URLs in the manifests are untested for all other dates; an alternate official NSE report may be needed if a candidate URL is unavailable.

The repository retains the 26 and 27 November INFY rows, source URLs, retrieval timestamps, sizes and reported digests in `../nse-post-session-corroboration-2026-12-03.json`. The manifests reproduce the **source text** for OHLCV from those previously transcribed rows, not from a new download. The original complete files are not retained here, so their hashes cannot be independently re-computed. The prior verifier hashed UTF-8 encoding of decoded response text; its reported digest must not be silently relabeled as a verified hash of original response bytes. The prior verifier's tolerance is not the broader-window rule: C10 requires exact comparison at source precision for every candle.

The expected symbol, series, ISIN and security ID derive from the existing target identity and prior mapping chain. The prior INFY bhavcopy rows have symbol, series and date, but no ISIN. No fresh official listing-to-ISIN verification was possible here; a security ID alone does not establish an official identity. The source's decimal places shown for the two retained rows are transcribed precision, not a new inspection of the original files. Nothing is inferred for absent rows.

## Missing evidence

- **C10 INFY:** 2026-11-25 has no retained official OHLCV row in this package. All three dates — **2026-11-25, 2026-11-26, 2026-11-27** — lack complete independently re-verifiable source files in this workspace; the latter two have prior transcribed rows only.
- **R2-V THYROCARE:** no exchange OHLCV rows or source files were obtained for **2025-11-14, 2025-11-17, 2025-11-18, 2025-11-19, 2025-11-20, 2025-11-21, 2025-11-24, 2025-11-25, 2025-11-26, 2025-11-27, 2025-11-28, 2025-12-01, 2025-12-02, 2025-12-03, 2025-12-04, 2025-12-05, 2025-12-08, 2025-12-09, 2025-12-10, 2025-12-11, 2025-12-12**. This list is the frozen expected sessions, not a finding that any NSE record is unpublished.

## Completing the exchange side

From an environment with authorized NSE access, retrieve the official dated reports and retain the original response bytes, source URL, retrieval timestamp, HTTP status, byte count and SHA-256 for each. Check the digest again from the retained bytes. Confirm exactly one target row by exchange symbol, EQ series and trade date, inspect the original OHLCV field strings and precision, and independently document official listing-to-ISIN identity evidence; do not claim an ISIN appears in a file that lacks it. A missing, duplicated, mismatched, inaccessible or unparseable row remains unresolved and must be reported by date. Record any difference from the prior INFY transcript or reported digest rather than overwriting it.

For a future authorized reconciliation, compare **every** returned candle by session and listing, OHLCV and source precision, and retain the separate required vendor-side evidence. The exchange manifests alone do not demonstrate adjustment behavior, authorize vendor activity, or close R2-V or broader-window C10. The frozen THYROCARE event expectations and calendar are referenced by hash; no approximate event-window price in those expectations is used as an official OHLCV record.

No Dhan access, vendor requests, captures or governance changes were performed in preparing these manifests.
