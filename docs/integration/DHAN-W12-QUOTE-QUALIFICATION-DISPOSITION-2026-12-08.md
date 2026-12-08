# Dhan `W-12` — disposition of the stranded quote-qualification preparation

| Field | Value |
|---|---|
| **Document ID** | `DHAN-W12-QUOTE-QUALIFICATION-DISPOSITION-2026-12-08` |
| **Date** | `2026-12-08` |
| **Strand** | **Dhan `W-12`** — not the W12 governed identity/roster strand, not the W12 valuation strand |
| **Subject** | `docs/integration/DHAN-W12-QUOTE-QUALIFICATION-PREPARATION.md`, `tests/dhan_w12_preparation.test.ts`, `tests/fixtures/dhan_w12_owner_reported_canonical_subset.json` |
| **Finding** | **PARTIALLY SUPERSEDED — PRESERVED AND RECONCILED.** Nothing discarded; two assumptions corrected; historical leg still open |
| **Roadmap** | `DHAN-LIVE-INTEGRATION-…ROADMAP-2026-11-25.md` row 19 — remains `PARTIAL` |

## 1. Original requirement

`W-12` asks for the Dhan quote **and** historical request/response to be qualified against the live vendor:
observed payload shape, observed limits, and a regression pinned to a genuine (redacted) response rather than
to a synthetic body. `M2` ("a correct live quote") and `M3`/`M4` (history) sit behind it.

Three legs were confused in earlier reporting, so they are named once here and never merged again:

| Leg | Subject | Status today |
|---|---|---|
| **C1 — quote serialization** | `buildQuoteRequestBody` emits JSON numbers, not strings | **COMPLETE** — IPD #176 `26855625`, one live Reliance HTTP 200 |
| **C2 — credential readiness** | DPAPI child-process ACL independence, no inherited user handle | **COMPLETE** — two pinning tests |
| **C3 — historical qualification** | Live `/charts/historical` + `/charts/intraday` shape, per-interval routing, effective limit | **OUTSTANDING — never executed** |

The stranded preparation set belongs to **C1/C3** as an *offline surrogate*: it formalises one owner-observed
closing snapshot, its freshness arithmetic, and the authenticated HTTP boundary — it is **not** a live capture,
and it qualifies neither the vendor's raw DTO nor any historical endpoint.

## 2. What was stranded, and why

| Artifact | Blob | sha256 |
|---|---|---|
| `DHAN-W12-QUOTE-QUALIFICATION-PREPARATION.md` | `ec2d675d200b9c313cd3fc3d398735c8e637a1c5` | `da55cd67f46f9c74696e92c5769b8a2afc9e5ea6cde23088dcf3539eed2821d7` |
| `tests/dhan_w12_preparation.test.ts` | `c6d188fd78552c5105e679f16d75e6497d397795` | `c38a5a061ab99dce56ce138687acfe297144430e548512b08b23b2262eabc894` |
| `tests/fixtures/dhan_w12_owner_reported_canonical_subset.json` | `4305d25233b38f82f4ca091a9027c51b96d97209` | recovered **byte-identically** |

All three were authored 2026-11-15/16 on branch `arena/9015787b-iips-production-market-data`
(tip `3dc8eb45de7efa83e9aa1b3258e0831841083c04`) and carried by **PR #167** — "W-07 IPD: additive versioned
Dhan ServiceHealth (coordinated delivery)" — which was **closed without merging**. The work therefore never
reached `main`; it was not rejected, it was unmerged, and the branch is not a ref on `main`.

Recovery method: the document and test were read from the branch blob and the fixture was restored from
`git show` and verified blob-for-blob. The document's body is preserved **verbatim** under a new reconciliation
header; the verbatim region's sha256 equals the original (`da55cd67…`), so the historical text is intact and
provably unedited. The test was **reconciled**, not copied (see §4).

## 3. Technical validity against current `main`

| # | Element of the preparation | Verdict | Basis on `main` @ `97c8194` |
|---|---|---|---|
| 1 | Owner-reported Friday closing snapshot: LTP `1339.70`, OHLC `1336.60/1350.70/1324.00/1339.70`, prev close `1339.70`, volume `13,756,247`, VWAP `1338.09` | **VALID** | Internally consistent (LTP and open inside the high–low band, volume integral). Transcribed from an operator observation — it is evidence *of what the owner saw*, not a vendor DTO |
| 2 | `asOf 2026-11-13T10:29:51.000Z` / `receivedAt 2026-11-15T13:35:10.151Z` → age **183,919.151 s** | **VALID** | Arithmetic checked: difference is exactly 183,919.151 s |
| 3 | "the existing 900-second D01 threshold classifies it `UNAVAILABLE`" | **VALID, and now configuration-dependent** | `DEFAULT_FRESHNESS_CONFIG.D01_QUOTES = 15 * 60` = 900 s (`freshness_evaluator.ts:27`); AD-12 band `> 2 × 900` ⇒ `UNAVAILABLE`. W-25 adds per-domain overrides capped at 7 days (`freshness_thresholds.ts:53`) |
| 4 | Canonical-subset fixture, explicitly partial, no invented fields | **VALID** | Recovered byte-identically; the reconciled test proves the subset still fails full `D01` envelope validation on `symbol` — i.e. the gap is real and was not papered over |
| 5 | "Quote refresh now makes **at most one** provider fetch… must not be repeated automatically" | **SUPERSEDED** | `dhan_operational_controls.ts:461` calls `withBoundedRetry(() => this.fetchQuote(scope))`; bound is the code constant `maxAttempts = 3` (`:371`, `maxAttempts ?? 3`), exponential backoff with ≤50 % jitter, gated by `isTransientFailure` (`:354`). `DhanMarketDataServiceOptions` no longer exposes `retry` at all |
| 6 | Companion "retry policy and remaining limitations" doc (`DHAN-QUOTE-RETRY-POLICY-WORK-IN-PROGRESS.md`) | **UNMERGED, PARTIALLY INVALID** | Absent from `main`. Its claims that the candidate reads `IIPS_DHAN_QUOTE_MAX_ATTEMPTS` (1–10) and serves `POST /v1/quotes/batch` are false of `main`: `DHAN-W11-…-OPERATIONS.md:67` records the variable as *"Still unsupported"*, and `v1/quotes/batch` has zero occurrences in `src/` |
| 7 | Test used `retry: { maxAttempts: 1 }` in `DhanMarketDataServiceOptions` | **INVALID — corrected** | The field does not exist (options are calendar/client/security master/registry/caches/limiter/concurrency/coalescer/`now`/freshness/state store/diagnostic ring). Passing it is a TypeScript excess-property error. The attempted behaviour is now tested against `withBoundedRetry` directly |
| 8 | "raw vendor DTO qualification outstanding; `W-12` and `M2` not complete" | **VALID — unchanged** | Row 19 keeps the historical leg outstanding; `BLK-4`, `BLK-8`, `BLK-2` remain |

**Conclusion:** the preparation's *evidence* is sound; one *procedural* claim (single attempt) is obsolete and one
*code-level* mechanism (`retry` option) does not exist. Nothing else required correction.

## 4. Reconciliation performed

1. **Document restored** at `docs/integration/DHAN-W12-QUOTE-QUALIFICATION-PREPARATION.md` with a
   reconciliation header (provenance table, five-row reconciliation table, explicit "not a completion record")
   followed by the original text **verbatim**, sha256-verified.
2. **Fixture restored** byte-identically; the reconciled test asserts its identity block, the eight observed
   canonical fields, the omission notice, and that the subset is *still* not a complete `D01` envelope.
3. **Test rewritten** as `tests/dhan_w12_preparation.test.ts` — same scenarios, corrected mechanisms:
   - fixture provenance + fail-closed envelope check;
   - freshness **both ways** — `UNAVAILABLE` under the 900 s default, `GOOD` under a 7-day override, so the
     historical verdict is never restated as an immutable property;
   - retry behaviour on `main`: three attempts for a transient failure, one for a permanent one, explicit
     bound honoured, stop-on-success;
   - authenticated HTTP boundary: unauthorized local request ⇒ `401` with **zero** vendor egress; authorized
     request ⇒ `200` and exactly one egress. (The original asserted `200` under a clock two days after the
     trade time; on `main` that correctly returns `502 STALE_DATA_SUPPRESSED`, so the test clock is set just
     after the trade time and the suppression behaviour is verified separately in the freshness test.)
4. **Provenance assertions**: the test reads the recovered document and pins the recovery markers and the
   original sha256, so a future edit that silently drops the historical text fails the suite.

Result: **7/7 passing** (`node --test dist/tests/dhan_w12_preparation.test.js`).

## 5. Disposition

**`PARTIALLY SUPERSEDED — PRESERVED AND RECONCILED.`**

- **Preserved:** the owner-reported snapshot, the canonical-subset fixture (byte-identical), the qualification
  gap analysis, and the freshness reasoning — now on `main` with a permanent provenance chain to the
  unmerged branch.
- **Superseded:** the "at most one provider fetch" procedure, the unmerged companion retry document as an
  authority, and the non-existent `retry` service option.
- **Still open:** `W-12` historical leg (C3) and `M2`. The quote leg (C1) and credential readiness (C2) remain
  **complete and separate**; this document does not extend, merge, or qualify them further.

## 6. Non-claims

- Not a live capture. No vendor response was requested, received, or redacted in producing this record.
- Not a raw-DTO qualification, and not a historical-endpoint qualification.
- Not closure of `W-12`, `M2`, `M3`, or `M4`.
- Not a statement that 900 s is the permanent D01 threshold — it is the compiled default, overridable within a
  7-day cap.
- Not a re-litigation of retry policy: the code constant governs; the variable and batch endpoint are not
  implemented.

## 7. Remaining blockers (unchanged by this pass)

| Blocker | Effect on `W-12` |
|---|---|
| `BLK-2` — no bounded live E4 window authorised | No live shape can be captured |
| `BLK-4` — zero live historical capability; `securityId` string; `instrument` hardcoded; all intervals on `/charts/historical` (`G-12`) | Historical leg cannot proceed |
| `BLK-8` — IRR pin drift (`0071980f` is 198 commits behind `97c8194`) | Regression cannot be pinned downstream |

Pinned by `tests/w12_dep2_dep5_closure.test.ts`.
