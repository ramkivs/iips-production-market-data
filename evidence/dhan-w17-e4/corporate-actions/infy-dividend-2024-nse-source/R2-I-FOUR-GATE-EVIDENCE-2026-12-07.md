# W-17 R2-I — four-gate evidence update

**Later status clarification:** the earlier archive label below is historical and superseded by `ARCHIVE_INTEGRITY_VERIFIED_ARTIFACT_CONTENT_MATCH_INDEPENDENCE_AND_TRANSPORT_UNVERIFIED`. See the [current review](INFY-PIT-COVERAGE-AND-INDEPENDENCE-REVIEW-2026-12-07.md); the facts and original wording below are preserved.

**Evidence preparation; not a governance amendment, vendor observation, implementation or qualification.** R2-I remains **OPEN**; overall remains **NOT_VENDOR_QUALIFIED**. The [accepted W-17 decision](../../../../docs/integration/DHAN-W17-QUALIFICATION-GOVERNANCE-RECONCILIATION-ACCEPTANCE-2026-12-07.md), adopted proposal and [approved D02/D04 technical design](D02-D04-DIVIDEND-REMEDIATION-DESIGN-2026-12-07.md) remain unchanged. [Tracker](R2-I-OFFLINE-EVIDENCE-TRACKER-2026-12-07.md) and [deterministic audit](OFFLINE-SOURCE-AUDIT-2026-12-07.json) carry the current state; earlier transcriptions and governance records are preserved.

## A. Event components — corroborated candidate, completeness open

| Component | Per share | NSE ex-date | Record date | Evidence boundary |
|---|---:|---|---|---|
| Final dividend | ₹20.00 | 2024-05-31 | 2024-05-31 | Issuer board outcome calls this **final** and supplies the record date; the separately rendered NSE action row supplies the ex-date and an entry for ₹20. |
| Special dividend | ₹8.00 | 2024-05-31 | 2024-05-31 | The same issuer and NSE statements identify the special component and its dates. |
| Aggregate for this same-date candidate | **₹28.00** | 2024-05-31 | 2024-05-31 | Arithmetic sum, not an additional third action. |

The [source recheck](EVENT-SOURCE-RECHECK-2026-12-07.md) preserves actual URLs, fresh rendered observations, meeting time, source-date limitations and competing secondary timestamp renderings. The issuer board recommendation, later AGM notice and later audited results support the amounts and record date; the NSE API row supports the ex-date. The current rendered issuer and exchange statements were compared independently, but neither is retained as original response/PDF bytes. The 2026 NSE query does not prove completeness for all actions, security mappings, corrections, effective status or the later adjustment endpoint. Multiple publisher URLs containing the same issuer filing do not constitute independent issuer decisions. Preserve final and special component identities; prevent treating the ₹28 aggregate as an additional third dividend or multiplying two factors using the same unchanged previous close.

## B. Historical knowledge boundary — **15 June 2024**

This is a **date-only** cutoff; no intraday time or timezone is invented. The board outcome is dated **18 April 2024** and reports the meeting as 2:00–4:25 p.m. IST; those are meeting times, not an independently verified dissemination instant. The NSE event row's broadcast date is null. The AGM notice's cover date and signing date are document dates, not verified original publication instants. The later issuer results describe shareholder approval at the **26 June 2024** AGM, after the 15 June boundary; the results themselves are dated 18 July. Approval/payment information is retrospective and **must not be introduced into a 15 June knowledge view**.

Available secondary reporting timestamps conflict between search snippet and current page render, as recorded verbatim in the source recheck; neither has been adopted as a verified historical availability time. For the retained primary facts, original source dissemination timestamps and contemporaneous byte snapshots have not been established. Accordingly, the board recommendation and ex-date are historical facts corroborated retrospectively but are not promoted into a proven-as-known action snapshot for this cutoff. The June 26 approval is excluded by occurrence date even if a later source claims an earlier availability. No 2024-cutoff D04 `EFFECTIVE` status is established. The audit's date-only filter quarantines missing availability and same-day timing ambiguity and excludes future occurrence/availability; it is an offline evidence screen, **not production enforcement** or proof of a D04 status. A later claim requires source availability, version/correction history, a governed status rule and complete action coverage.

## C. Archive integrity and transport

**Disposition: `ARCHIVE_INTEGRITY_VERIFIED_CROSS_SOURCE_CORROBORATED_TRANSPORT_UNVERIFIED`.** The independently performed local comparison rehashed the recovered D114 ZIPs against related manifest claims and compared their complete extracted CSV bytes against the separately published retained replacement files for both sessions; the CSV bytes and complete INFY rows match. ZIP bytes differ only in the two unzoned DOS time fields per archive. **Here “cross-source corroborated” is narrowly the independently executed comparison of separately published retained artifacts; independent original acquisition, transport or publisher lineage has not been established.**

The separate `evidence/d114/` UDiFF manifest and related reports claim 2,707 and 2,736 valid rows for those same dates, matching the independently counted legacy CSV rows. That is **reported count corroboration only**: the UDiFF ZIPs and INFY rows are not retained/rehashed, so it is not independent OHLCV or source-byte corroboration. The claims' HTTP 200, hashes, evaluations and schemas are reported, not direct transport observations. Source UDiFF claims are not inferred to be independent acquisitions just because their format differs. Historical archives, replacement archives, manifests and hash conflicts are all retained. Original HTTP response body/headers, redirect chain, retrieval instant and chain of custody remain unverified. See [recovery disposition](R2-I-SOURCE-RECOVERY-DISPOSITION-2026-12-07.md).

## D. Provider basis — four-way decision matrix

No qualifying 2024 INFY provider capture is retained; `isAdjusted:false` is an adapter declaration, not proof. The **current state is UNKNOWN / QUARANTINE**. The 2024 example is retrospective and is not asserted to fall within a future eligible retention window.

| Independently verified basis for the exact listing/route/interval/window | Proposed treatment, subject to accepted design and authorization |
|---|---|
| **RAW** — complete evidence confirms no applicable adjustment | Only after action completeness, status/cutoff, scope, safety and implementation requirements are met, apply the validated factor **once**; preserve inputs and lineage. |
| **FULLY ADJUSTED** — confirmed complete, compatible action set, convention and target endpoint | Pass through with explicit proof and lineage; **no additional factor**. |
| **PARTIAL or incompatible adjustment** | **Quarantine.** Never apply a residual dividend adjustment without independent confirmation and an approved safe method; do not assume partial factors can simply be stacked. The approved design requires rebase from verified original raw data where applicable. |
| **UNKNOWN, ambiguous, mixed or conflicting** | **Quarantine**, no qualifying adjusted series or return; never promote a label or partial match to a basis decision. |

Verification requires immutable capture and provenance, full **same-session OHLC** across the pre/post window and volume under an explicit convention, correct identity/session, complete action scope and endpoint, exact source precision, and independently confirmed provider methodology, product/route/version, conventions and covered action types. Predeclare justified tolerances and require non-overlapping raw and adjusted hypotheses; compare all relevant fields and retain residuals. One matching close, a declared boolean or a 2026 no-event sample is insufficient. Missing or contradictory methodology and partial basis stay quarantined. Vendor execution is separately authorized, not performed here.

## Next step

Acquire or appropriately adjudicate original issuer/exchange event and listing bytes plus their time-specific availability and action coverage; resolve the timestamp conflict, status rule and the chosen cutoff. Establish an eligible INFY provider basis with a separately authorized observation and methodology confirmation, then demonstrate the accepted adjusted-candle or safe D04-through-D02 route with independent value/return checks and double-adjustment prevention. R1, R2-V and broader C10 remain independently OPEN; C10 still needs the 2026-11-25 INFY row and full source bytes for 25–27 November 2026.
