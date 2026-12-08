# Dhan `W-12` — quote-qualification preparation (recovered)

**Status: PREPARATION RECOVERED INTO `main`; `W-12` live payload qualification and M2 remain OPEN.**
This document is **not** a completion record. It preserves an owner-attested historical observation and an
offline preparation set that were stranded on an unmerged branch, reconciled here against the current
implementation.

| Field | Value |
|---|---|
| **Document ID** | `DHAN-W12-QUOTE-QUALIFICATION-PREPARATION` (recovered 2026-12-08) |
| **Strand** | **Dhan-track `W-12`** — distinct from W12 governed identity/roster and W12 valuation methodology |
| **Originally authored** | 2026-11-15/16 on branch `arena/9015787b-iips-production-market-data` (tip `3dc8eb45`, 2026-11-16T15:00:10Z) |
| **Original vehicle** | PR **#167** — "W-07 IPD: additive versioned Dhan ServiceHealth (coordinated delivery)"; **closed without merging**, so the preparation never reached `main` |
| **Recovered from** | blob `ec2d675d…` (document, sha256 `da55cd67f46f9c74696e92c5769b8a2afc9e5ea6cde23088dcf3539eed2821d7`), `c6d188fd…` (test, sha256 `c38a5a06…`), `4305d252…` (fixture — recovered **byte-identical**) |
| **Recovery disposition** | **RECOVERED AND RECONCILED** — evidence and fixture preserved verbatim; the single-attempt procedure is **superseded**; test reconciled to current implementation |

## Reconciliation against `main` (2026-12-08)

| # | Original statement | Current fact on `main` | Status |
|---|---|---|---|
| 1 | "Quote refresh now makes **at most one** provider fetch per orchestrated execution… a failed or timed-out request must not be repeated automatically." | The quote path calls `withBoundedRetry` — `src/providers/dhan/dhan_operational_controls.ts:461` — with a **code constant** `maxAttempts = 3` (line 371), exponential backoff + jitter, **transient-failure gated** (`isTransientFailure`, line 378). `DhanMarketDataServiceOptions` no longer exposes a `retry` field at all. | **SUPERSEDED.** The one-attempt rule was reversed by the owner; the procedure below must not be read as the current candidate behaviour. |
| 2 | "…see [retry policy and remaining limitations](DHAN-QUOTE-RETRY-POLICY-WORK-IN-PROGRESS.md)" | That companion document was **never merged**: it exists only on branch `arena/9015787b…` and is absent from `main`. Its claims that the candidate reads `IIPS_DHAN_QUOTE_MAX_ATTEMPTS` (1–10) and serves a `/v1/quotes/batch` endpoint are **not true of `main`**: `DHAN-W11-IPD-DAEMON-CONFIGURATION-AND-OPERATIONS.md:67` records that variable as *"Still unsupported… governed code constant (`maxAttempts = 3`)"*. | **UNMERGED / PARTIALLY INVALID.** Authority for retry behaviour on `main` is the code, not that document. |
| 3 | "the existing **900-second** D01 threshold classifies it `UNAVAILABLE`" | **Still correct.** `DEFAULT_FRESHNESS_CONFIG.D01_QUOTES = 15 * 60` = **900 s** (`src/quality/freshness_evaluator.ts:27`). W-25 adds per-domain overrides (`IIPS_FRESHNESS_THRESHOLD_SECONDS_D01_QUOTES`, `DhanMarketDataService.freshnessThresholds/freshnessEnv`) with a 7-day cap. | **CONFIRMED**, now overridable. The historical `UNAVAILABLE` verdict stands under the default and must not be treated as an immutable property. |
| 4 | Owner-reported Friday closing snapshot and canonical-subset fixture | Endorsed unchanged; the fixture is recovered byte-identically and remains a *transcription of owner-supplied fields*, not a captured vendor DTO. | **VALID — preserved verbatim.** |
| 5 | "W-12 requires a regression based on an appropriately redacted observed raw payload… **W-12 and M2 are not declared complete**" | Unchanged. Roadmap row 19 keeps the **historical leg outstanding**; `BLK-4` (no live historical capability) and `BLK-8` (pin drift) remain. | **CONFIRMED OPEN.** |

Nothing in the recovered text is rewritten; the table above is the authoritative correction. The original text
follows verbatim.

---

## Recovered text (verbatim, 2026-11-15/16)

# W-12 — offline quote-qualification preparation

**Status: preparation complete; W-12 live payload qualification and M2 remain open.** No Dhan request was made in this preparation. W-06 remains COMPLETE — OWNER ATTESTED under [its final attestation](DHAN-W06-FINAL-OWNER-ATTESTATION.md); this work does not reopen it or ask for a repeat to close W-06. The governing IRR [roadmap W-12 and M2 criteria](https://github.com/ramkivs/iips-review-recovered/blob/eea3a93e9a3ce3a8ab2a1b2909cfcec3292d9e3f/docs/integration/DHAN-LIVE-INTEGRATION-IMPLEMENTATION-ROADMAP-2026-11-11.md) remain unchanged.

**Subsequent owner direction:** The single-attempt rule and procedure below are historical, not the current candidate policy. Bounded configurable retries have been restored; see [retry policy and remaining limitations](DHAN-QUOTE-RETRY-POLICY-WORK-IN-PROGRESS.md). This historical one-request procedure must not be used to assume the current candidate sends at most once. W-12 qualification remains open.

## Owner-reported Friday closing snapshot

The owner supplies a successful HTTP 200 canonical D01 snapshot for `EQ_RELIANCE_IN`, `ISIN:INE002A01018:EQ`, `NSE_EQ` and Dhan ID `2885`. Observed canonical fields: LTP 1339.70, open 1336.60, high 1350.70, low 1324.00, close 1339.70, previous close 1339.70, volume 13756247 and VWAP 1338.09 (INR). `asOf` is `2026-11-13T10:29:51.000Z` and `receivedAt` is `2026-11-15T13:35:10.151Z`. The owner reports a Friday closing-period observation retrieved on Sunday when the market was closed. It is valid owner-attested successful closing-snapshot evidence, not a failed retrieval because of the `UNAVAILABLE` freshness classification.

The supplied fields are consistent with the D01 positivity, high/low ordering and integer-volume checks; LTP and open lie within the reported range. The time difference is 183919.151 seconds: the existing 900-second D01 threshold classifies it `UNAVAILABLE` for downstream use. This is a time-based eligibility result, not a statement that the closing observation or its retrieval failed. The supplied previous-close value equals LTP; **do not infer the raw `net_change` value or its meaning**, or assert that the previous-close value has been independently verified. Source/lineage presence is covered by the W-06 attestation, but actual values and a complete envelope were not supplied here.

The regression fixture `tests/fixtures/dhan_w12_owner_reported_canonical_subset.json` transcribes **only the supplied canonical subset**, explicitly omitting unreported fields. It is not a raw vendor response, a complete D01 envelope, an independent source, a live capture or E4 verification. The test checks the given numbers and timestamps and explicitly confirms the partial payload cannot establish full D01 contract validation; it does not invent bid/ask, symbol, change, percentage change or source fields. Existing synthetic tests exercise DTO parsing and normalization but cannot qualify the live vendor shape.

## Requirement and evidence map

| W-12 element | Evidence and current disposition |
|---|---|
| Known identity and successful quote | Owner-attested HTTP 200 and canonical response; exact identity and string registry mapping to numeric outbound ID separately tested offline. Successful retrieval and historic observation are preserved. |
| Field/range/timestamp checks | The supplied canonical subset has plausible listed fields and reported UTC instants. Tests preserve the exact subset, age and `UNAVAILABLE` verdict. Full envelope structure and independently corroborated values are not established by this subset alone. |
| Raw vendor shape and parser assumptions | **Outstanding:** a safely captured/redacted same-interaction vendor request and response compared with `dhan_dto.ts`; verify field names and types, actual trade-time format/timezone, `net_change` presence/sign, `ohlc.close` meaning, volume integrality and depth arrays. No raw DTO is claimed here. |
| Normalization | **Outstanding:** compare actual vendor fields to canonical values and calculations, including `previousClose = last_price - net_change`, rounding and percentage change. Identical reported close, previous close and LTP do not prove that calculation or the provider's semantics. |
| Regression and live confirmation | Synthetic tests and canonical-subset fixture are preparation only. W-12 requires a regression based on an appropriately redacted observed raw payload and a live re-run confirming parsing, plus plausible independently cross-checked values. **W-12 and M2 are not declared complete.** |
| Absent bid/ask | Current `topOfBook` substitutes 0 for missing/invalid depth; this is an existing W-13 issue, not evidence that a real zero was observed. Preserve the roadmap's D-5 decision and W-12/W-13 edit sequencing. |

## Request-attempt boundary and limitations

The explicit quote route validates the canonical identity, resolves the exact mapping, and passes through the coalescer, rate limiter and concurrency limiter before provider access. The client resolves credentials and uses `DhanServerHttpsTransport`, which enforces non-production, HTTPS/origin pinning, TLS checks, timeout and redirect refusal. Previously the orchestrator called `withBoundedRetry` (default three total attempts) for transient quote failures. Quote refresh now makes **at most one** provider fetch per orchestrated execution, including 429, 5xx, transport errors and timeouts. The reusable retry helper is unchanged for other users; quote calls no longer invoke it. Tests count one mocked HTTPS `fetch` invocation through the authenticated HTTP/service/egress path for success and representative failures, with redirects disabled, and verify unauthorized local requests make zero invocations. No credential or transport guard is bypassed.

This is an **application-level at-most-one-attempt** control, not a promise that every request reaches Dhan: validation, credentials, limits or security guards may prevent all egress; coalescing may share an in-flight request; a timeout may occur after the vendor received it. Multiple client submissions, browser refreshes, caller-side retries, separate processes, proxy/runtime behavior and network delivery are outside this single invocation's control. A failed or timed-out request must not be repeated automatically. Actual deployed Windows code and runtime have not been inspected or changed; this candidate must be reviewed, installed by the owner and verified before relying on the control. Do not claim a physical vendor receipt or an exactly-once distributed guarantee from mocks.

## Next trading-session procedure — prepared, not executed

1. Preserve this Friday subset as the reference; do not relabel its freshness or modify its timestamps. Confirm the next eligible trading session and opening time from an appropriate exchange calendar; do not assume a date or immediate opening trade.
2. Before spending a request, the owner confirms the reviewed one-attempt candidate is the running daemon build, the existing authorization covers the exact endpoint, Reliance identity, purpose and count, and client/UI/proxy automatic retries, refreshes and parallel callers are disabled or excluded. For a W-12 raw-payload qualification request, also establish the reviewed same-exchange capture in step 5 first; the current daemon alone cannot supply it. If these prerequisites are not met, **do not spend the request**. Do not print or change credentials or transport tokens. A preflight failure means **zero** requests; a timeout is an uncertain outcome, not permission to retry.
3. **Request 1:** at the confirmed market opening, initiate one canonical Reliance quote request through the governed IPD path. Record the actual single action, time, HTTP/result category, canonical identity, values, timestamps, quality/freshness and evidence provenance. Do not claim an opening observation if the returned trade time predates the session.
4. **Request 2, optional:** only if separately within the owner's explicitly approved request budget, make one later-session observation through the same one-attempt path. Compare LTP, volume, trade and receipt times, and independently checked change calculations with the first observation and the preserved Friday baseline. Differences may be legitimate; do not assume direction or a trade occurred.
5. For W-12 raw-shape evidence, capture the **same** authorized exchange—not a separate hidden vendor call—only through a separately reviewed, secure, single-pass mechanism. The current daemon does not retain or expose the raw vendor response as a W-12 capture artifact. Until such a mechanism or already retained safe evidence is available and reviewed, the raw-payload comparison remains blocked; do not add an unreviewed logging proxy or duplicate the request. Before any publication, remove all credentials, tokens, secret references, account identifiers, headers containing secrets and sensitive paths; restrict and review raw data privately, and publish only permitted redacted fields, provenance, dates and hashes. Follow applicable vendor data-use rights. Never publish raw unreviewed output.
6. Compare the same observed vendor payload with the DTO and canonical envelope, create a clearly identified redacted raw-derived fixture only if permitted, run targeted regressions, and independently cross-check identity, timestamp and values. If raw evidence is unavailable, record the limitation; do not manufacture it or claim M2. A later session request is not a condition for W-06 closure.
