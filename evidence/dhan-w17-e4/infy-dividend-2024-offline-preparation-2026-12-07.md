# W-17 R2-I: INFY 2024 cash dividend — offline preparation

**Prepared:** 2026-12-07. **Disposition:** INCOMPLETE / candidate only. **R2-I: OPEN; overall: NOT_VENDOR_QUALIFIED.** This is evidence preparation, not an acceptance, governance decision, request authorization, or Dhan observation. It changes no contract, code, scope or qualification. No vendor request, capture, or credential access was performed.

The accepted [reconciliation](../../docs/integration/DHAN-W17-QUALIFICATION-GOVERNANCE-RECONCILIATION-ACCEPTANCE-2026-12-07.md) adopts [the proposal](../../docs/integration/DHAN-W17-QUALIFICATION-GOVERNANCE-RECONCILIATION-PROPOSED-2026-12-07.md), including §3.2 and §5. R2-I is INFY-specific and event-type-neutral; a dividend is an eligible candidate, not automatically a suitable or passing test. R2-V, R1, C10 and authoritative qualification acceptance remain separate. The two-session window below is a proposed R2-I event window, not a claim to satisfy the separate >2-session C10 gate, and is not a frozen or approved execution plan.

## 1. Event and identity evidence

| Question | Finding and provenance | Qualification limitation |
|---|---|---|
| Announcement | Infosys's [18 April 2024 board outcome, hosted by NSE](https://nsearchives.nseindia.com/corporate/INFY_19042024210728_OutcomeofBM.pdf), items 7 and 9, recommends final **₹20** plus special **₹8** per equity share. | An issuer filing hosted by NSE, not an exchange-issued corporate-action record. |
| Record date | The same outcome states **31 May 2024** for both dividends. | Do not equate record date with ex-date merely because the dates may coincide. |
| Approval and payment | Infosys's [18 July 2024 audited financial results](https://www.infosys.com/investors/reports-filings/quarterly-results/2024-2025/q1/documents/q1-fy25-financial-results-auditorsreports.pdf), consolidated results note 2, states both were approved at the **26 June 2024 AGM** and paid **1 July 2024**. Thus issuer evidence confirms both events actually took effect; this is not solely an unapproved recommendation. | This does not establish the NSE ex-date or prove the D04 status field was recorded. |
| Ex-date | **31 May 2024**, reported for both payouts by [INDmoney](https://www.indmoney.com/stocks/dividend/infosys-ltd-dividend). | Secondary report only. Official NSE event/ex-date row is **not obtained**; date remains provisional for this test. |
| Listing | [NSE listing circular NSE/CML/60284](https://nsearchives.nseindia.com/content/circulars/CML60284.pdf), 17 January 2024, Annexure item 6, identifies Infosys Limited, symbol **INFY**, series **EQ**, ISIN **INE009A01021**, ₹5 face value, market lot 1; its further issue is admitted from 18 January 2024 and is pari passu. | Direct official NSE listing-to-ISIN evidence from before the event, for a further ESOP allotment. Retain original circular bytes and independently bind its applicable listing to the two selected daily rows before a governed validation. |
| Local mapping | [target-identity.json](target-identity.json) identifies `EQ_INFY_IN`, `NSE_EQ`, `INE009A01021`, series `EQ`, vendor security ID `1594`. | This is local/vendor mapping evidence, not a substitute for the official listing identity. NSE symbol `INFY` is not the target file's display name `INFOSYS LIMITED`. Do not substitute BSE or NYSE ADS. |

The two primary PDFs were read as text through a page-fetch tool; their original bytes were not delivered to this workspace. The links and transcriptions above are not original evidence files, and no source-PDF SHA-256 is asserted. Obtain and retain the original PDFs and verify hashes during handoff. Also obtain an official NSE corporate-action/ex-date row and check for other actions affecting the selected window and the full history being claimed. No conclusion that such records do not exist follows from an unsuccessful retrieval.

## 2. Selected sessions and exchange artifacts

Proposed inclusive window: **2024-05-30 to 2024-05-31**, the purported prior cum session and ex session. This minimal pair does not demonstrate longer-horizon coverage; independent NSE calendar/traded-session attribution and the ex-date remain to be checked. A future plan may choose a wider window, but must acquire and compare every selected session.

The page-fetch attempts for NSE `sec_bhavdata_full_30052024.csv` and `sec_bhavdata_full_31052024.csv` returned HTTP 500. Attempts for both contemporary UDiFF ZIPs below and the 30 May legacy ZIP also returned HTTP 500 through that tool. The execution environment's outbound host allowlist does not include NSE, so the tool's failure is not evidence of an exchange-side absence or a non-trading day.

Earlier operator acquisition records exist in the repository. They report successful acquisition, but **neither session's source ZIP nor extracted INFY row is present in this checkout**, so the historical file digests and prices cannot be independently recomputed here. They are lead information, not freshly verified originals:

| Date | Legacy official archive URL, prior recorded bytes, prior reported SHA-256 | UDiFF official archive URL, prior recorded bytes, prior reported SHA-256 |
|---|---|---|
| 2024-05-30 | [cm30MAY2024bhav.csv.zip](https://nsearchives.nseindia.com/content/historical/EQUITIES/2024/MAY/cm30MAY2024bhav.csv.zip); 102502; `4e479a58c50eb2777a913f9906dc2e0896c2470b2421eaa2d75ea2b208fd8694` | [BhavCopy_NSE_CM_0_0_0_20240530_F_0000.csv.zip](https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_20240530_F_0000.csv.zip); 155528; `19572889e92ed81bc05c7d6e7e6a8bbe227fb07416a078095120126711d4f740` |
| 2024-05-31 | [cm31MAY2024bhav.csv.zip](https://nsearchives.nseindia.com/content/historical/EQUITIES/2024/MAY/cm31MAY2024bhav.csv.zip); 103574; `2cc3819eac5f1dafa13c2eeccd90167815370c41856093f7505c3a6292e2d4be` | [BhavCopy_NSE_CM_0_0_0_20240531_F_0000.csv.zip](https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_20240531_F_0000.csv.zip); 157298; `031fcbecd2f4d029264b51dca50f0e330505e5c30e4da005c13eb55c72bf0cdb` |

Sources: `evidence/d114-legacy/historical-acquisition-manifest.json` and `evidence/d114-legacy/sha256-manifest.json`; `evidence/d114/historical-acquisition-manifest.json` and `evidence/d114/sha256-manifest.json`. The manifests report HTTP 200, `ACQUIRED_VALID` and evaluation on 20 September 2026. The legacy-era reconciliation says acquisition was executed on an operator Windows host under offline-bootstrap restrictions; locate those retained files through the authorized operator. Do not assume an archive is accessible simply because its manifest exists, or that a newly downloaded archive must be byte-identical to a previous publication. If hashes differ, retain both and reconcile provenance rather than overwrite.

**Required row selection:** for legacy CSV select exactly one `SYMBOL=INFY`, `SERIES=EQ`, `TIMESTAMP=30-MAY-2024` or `31-MAY-2024`, as appropriate; for UDiFF select `TckrSymb=INFY`, `SctySrs=EQ`, `TradDt` equal to the relevant ISO date and, where provided, `ISIN=INE009A01021`. Inspect actual header/encoding before applying these names. Verify unique matching rows, proper exchange and trade date; report zero or multiple matches as unresolved. Legacy rows may not contain ISIN: retain the separate NSE identity chain. Preserve the **original strings** for OHLC, close and traded share volume, including decimal places; record field names, source row and selector, original ZIP and inner CSV bytes, byte counts, origin URL, retrieval time/status, and SHA-256 of each. Check ZIP integrity, recompute hashes from files, and retain exact values without normalizing away discrepancies.

**Missing in this package:** official ex-date event record and calendar/session confirmation; original NSE price source bytes, INFY rows, source precision and independently rehashed digests for **both 2024-05-30 and 2024-05-31**. Consequently the verified cum close and factor are not available. The previously reported archive hashes above are not hashes recomputed during this preparation.

## 3. Factor and expected behaviour — conditional, not a measured result

If the official event record confirms both cash dividends apply to the same ex-date and there is no competing event to resolve, define `D = 20.00 + 8.00 = ₹28.00` per share. Let `P` be the verified official last cum-dividend close in INR. P08's price-multiplier convention proposes:

```
f = (P - 28.00) / P    with P > 28.00
pre-ex adjusted OHLC = raw OHLC * f
cum close adjusted = P * f = P - 28.00
on/after ex-date prices are not scaled for this event
```

**Numeric result: BLOCKED — P is not available from retained official source bytes.** Preserve source decimal text; compute the reference factor from exact decimal or rational arithmetic with sufficient precision (e.g. 28 significant decimal digits) and record the unrounded fraction/inputs. Compare against the implementation's IEEE-754 result, not an invented precision. `calculateDividendFactor` does not round; `adjustHistoricalPrice` rounds each result to two decimals with JavaScript `Math.round`, and `computeCumulativeFactor` rounds its product to six decimals. These choices can cause differences; independently quantify any effect and decide acceptable output precision before testing. Do not use a third-party quote as an official input.

Use a single combined factor only if event governance validates combined treatment. If two D04 entries are kept, naive multiplication `(P-20)/P * (P-8)/P` is not equivalent to the combined factor; a consistent sequential basis, e.g. `(P-20)/P * (P-28)/(P-20)`, is algebraically equivalent. Preserve each source event ID and prevent both representations from being applied. This is a proposed convention, not an approved D04 event or evidence that any actual implementation applies it.

A dividend factor restates historical prices; it does not guarantee the market will open or close exactly ₹28 lower. For ex-date close `E`, a factor-based reinvestment-style series gives `E/(P-28)-1`; a one-share cash-distribution holding-period return gives `(E+28)/P-1`. These are distinct conventions and generally differ. State the requested return semantics and do not add dividend cash again to an already dividend-adjusted series. Cash dividends do not change share count: do not use P08's generic inverse-factor volume helper for this event without a separately validated volume convention.

## 4. D04 → D02 trace and gaps

1. `src/contracts/d04_corporate_actions.ts`: `DIVIDEND` has `companyId`, `actionId`, `status`, `exDate`, `recordDate`, `dividendAmount` and positive `adjustmentFactor`; ratios are mandatory only for split/bonus. The validator checks positivity but does not establish listing, event truth, price basis, effective-date semantics, source provenance, or factor correctness.
2. `src/pit/corporate_actions.ts`: `calculateDividendFactor` computes `(P-D)/P`; `adjustHistoricalPrice` multiplies and rounds to paise; `computeCumulativeFactor` multiplies `EFFECTIVE` actions with `exDate <= asOfDate`, rounds to six decimals, and does not take the individual candle date. Its output must **not** be blindly applied uniformly across an event window; correct per-candle selection must include relevant actions after the candle and through a defined adjustment endpoint, with identity and event deduplication. The unit test at `tests/wsb_p08_pit_store.test.ts` covers simple arithmetic, not INFY or the D02 path.
3. `src/providers/dhan/dhan_market_data_service.ts` calls `historical.fetchDailyCandles`; `src/providers/dhan/dhan_historical_adapter.ts` resolves identity, parses the response and `normalizeDhanHistoricalToCandles` copies OHLCV into D02. It sets candle and provenance `isAdjusted: false` as a declaration with unverified basis. The service caches/returns that result. No D04 factor application, governed action lookup or double-adjustment guard was found in this historical path. This is a code-trace finding, not a claim about actual vendor data.
4. D02 `OHLCVCandle` provides only a boolean `isAdjusted`; it does not itself identify adjustment type, event set, as-of endpoint, factor lineage or whether cash is included. `false` is not reliable evidence of rawness until independently verified. A safe future path must bind an evidence-bearing basis and labels to the actual output, identify the event/action set and as-of, distinguish raw, adjusted and unknown, apply eligible factors once to dates strictly before each ex-date, preserve raw inputs, and block or flag ambiguous, mismatched or already-applied events. The boolean alone cannot support those distinctions. How accompanying provenance is implemented is not authorized by this document.
5. Validate the actual path end-to-end: baseline raw data, verified independently adjusted input, and an already-adjusted/double-apply attempt. Show unknown input fails closed; applied event identifiers/factor/as-of are recorded; already-adjusted inputs are not multiplied again; unaffected dates and volume obey the approved convention; independently check output OHLC and returns. This is required behaviour to demonstrate, **not existing functionality**.

## 5. Proposed dividend-specific evaluation — not yet frozen or executed

Existing `src/quality/corporate_action_adjustment.ts` supports only `BONUS | SPLIT`. Its ex/cum ratio heuristic defaults to a 10% band around 1 and around the factor; these overlap for typical dividend factors, and the adjusted branch is checked first. Market movement can conceal a dividend step. It cannot establish this dividend's basis. Its return helper also should not be reused as an unqualified cash-dividend total-return calculation.

**Inputs and prerequisites:** independently rehashed official event/listing, session calendar and every source OHLCV row; checked ₹28 combined treatment and `P`; the complete set of actions affecting the observation's historical basis, factor endpoint, route/version, claimed adjustment convention, and verified observation/capture provenance. Pre-register precision, output rounding and tolerances before viewing candidate returned values. This is a proposed comparison plan, not new accepted governance. If source is incomplete or later actions may affect the basis, classify INCONCLUSIVE, not raw or adjusted.

**Direct same-session hypotheses:** For each original NSE OHLC field `X` on 30 May, compare returned field to `X` (raw hypothesis), `round(X*f, 2)` (once-adjusted hypothesis), and `round(X*f*f, 2)` (double-adjusted diagnostic). On 31 May compare to original exchange OHLC for this event alone. Confirm volume separately according to an explicitly chosen share-volume convention, not by inverse dividend factor. Compare price decimals as exact decimal values. For the proposed two-decimal round-to-nearest output, use an absolute **₹0.01** comparison tolerance per adjusted field (to allow source/output decimal representation and rounding); raw OHLCV reconciliation is exact at original source precision. The ₹0.01 is a proposed fixed threshold, not proof of actual vendor precision. If output representation/precision cannot justify it, freeze a justified tolerance before the read or mark INCONCLUSIVE. For a defensible classification require each raw-vs-once prediction used to distinguish the hypotheses to be separated by **more than twice the applicable tolerance**, and the returned values to satisfy exactly one hypothesis across all selected pre-ex OHLC fields and the applicable post-ex fields. Report all per-field residuals and units. If both hypotheses match, neither matches, values are missing, identities/dates differ, other actions or mixed bases are unresolved, or hypothesis bands overlap, report INCONCLUSIVE/INCONSISTENT with reason; never select the first matching branch.

A match to `f*f` is a **double-adjustment diagnostic**, not by itself proof of where the duplication occurred. Demonstrate detection and prevention on the actual application path using action lineage and controlled replay. Reconcile cash dividend amount, labels, original price basis, and all dates/fields before drawing a bounded conclusion. Vendor-adjusted outputs may include later actions; establish their full basis and independently model them before classifying, or remain inconclusive. No empirical vendor result is asserted here.

**Synthetic arithmetic check only (not INFY evidence):** `P=500.00`, `D=28.00`, `f=0.944`, `E=475.00`; raw/once/twice cum-close predictions are `500.00`, `472.00`, `445.57` after two-decimal output rounding. Once-adjusted return is `475/472 - 1 ≈ 0.635593%`; cash-holding return is `(475+28)/500 - 1 = 0.6%`. A false `isAdjusted` bit alone must not override these price/lineage checks. Do not use this example to set INFY's factor.

## 6. Outstanding work and readiness

1. Through an authorized exchange-access environment or the prior operator, obtain the official **2024-05-30 and 2024-05-31** source ZIPs/CSV and event/ex-date record, plus official calendar/session attribution; retain originals and independently hash, select and inspect the exact INFY/EQ rows and precision. Obtain original primary issuer and NSE listing PDFs too. Verify the event, identity, and all relevant additional actions against the chosen adjustment endpoint.
2. Compute the numeric factor from the verified cum close; document exact inputs, factor, rounding and independent expected per-field/return values. Freeze a discriminating, justified comparison, complete input/action basis and decision rules before any observation. Assess whether this event is actually suitable.
3. Demonstrate an evidence-bearing safe D04-to-D02 path, or independently verify correctly adjusted INFY candles, including double-adjustment prevention. Implement/test any missing capabilities under applicable authority without amending accepted scope or contracts by implication.
4. Acceptance of the reconciliation does not authorize execution. Obtain separate authorization before any vendor request. If also used for R2-V, satisfy its Principal-approved event/listing governance and all separate accepted conditions. R1 and C10 remain independent.

**Readiness:** issuer event amount/approval/payment and NSE listing identity are supported by primary-source text; official ex-date and independent event-window source files are missing, factor is non-numeric, and D02 safety and an empirical observation are unproven. Candidate is suitable for further preparation, **not ready to pass R2-I**. Neither the absence of local files nor inaccessible URLs proves NSE records do not exist.

## 7. Local evidence integrity anchors

SHA-256 computed in this workspace on 2026-12-07 (these are hashes of the repository files named, **not** of unavailable NSE archives or PDFs):

```
ba8450f6231045bf2b99eb528b2e29615ef9c808543ad3e10e18914fa7acf964  evidence/d114-legacy/historical-acquisition-manifest.json
2853df931ab2a3bdb742817dda7e2221c4b00f891215dc2f60c729f9573c2b5b  evidence/d114-legacy/sha256-manifest.json
ed9d0aa10aa903ff5cf01dfa66080e6be2271587992116dfdd649dd5b469ef21  evidence/d114/historical-acquisition-manifest.json
06cd2c8066f06bbb79c6b78bb69bfd3f6e92427706fec411d8949e27e187834a  evidence/d114/sha256-manifest.json
8a66d24496e324c5ebcdc59bdac27b07a297eb2ced4d035defc812f931275b11  docs/integration/DHAN-W17-QUALIFICATION-GOVERNANCE-RECONCILIATION-ACCEPTANCE-2026-12-07.md
5accda3f48b08559f2368dd7fff9ad5cf431df83d981081dfc700a5550d4cdc8  docs/integration/DHAN-W17-QUALIFICATION-GOVERNANCE-RECONCILIATION-PROPOSED-2026-12-07.md
3d4e3a137cde603508afaa97223fe48e793b4ab831751ed31eff382348973ba3  src/contracts/d04_corporate_actions.ts
fa869b799ece5c95961d2edca7a2bb63017640c58ef5017a3ab76aeac131617d  src/contracts/d02_ohlcv.ts
154114cc28910842bb3d38b0df2bf100e1fe3ec5abf915b06b51fc7af247db25  src/pit/corporate_actions.ts
b469323652b11d72378132da83b1fe458e1d698850e195eff68782bb79c1e8f3  src/providers/dhan/dhan_historical_adapter.ts
260f09c96e9800ae9f59ca9c5eab3f8e78cff29d29bedfeea77108934f4a1017  src/providers/dhan/dhan_market_data_service.ts
e6ff49f31c8b0d0db17fd0211aa142ce638605d6c099c2f17a16afd40d5c1f9a  src/quality/corporate_action_adjustment.ts
```
