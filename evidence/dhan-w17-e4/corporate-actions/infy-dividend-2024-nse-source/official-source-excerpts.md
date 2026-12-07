# INFY 2024 dividend — page-fetch source excerpts

These are manually retained **text excerpts**, not original PDF bytes. The page-fetch tool returned parsed/converted text; its HTTP headers, source-byte length, exact retrieval instant and original bytes were not exposed. Fetches completed between **2026-12-07T15:30:04Z and 2026-12-07T15:30:30Z**. File lengths and SHA-256s in the accompanying reconciliation refer to these retained excerpts/transcription, not to the upstream PDF/HTTP response. The primary source can be independently reread at its URL. Obtain original bytes through an authorized exchange-access environment if byte-level source provenance is needed.

## NSE corporate-actions API

Requested URL: https://www.nseindia.com/api/corporates-corporateActions?index=equities&symbol=INFY&from_date=01-05-2024&to_date=30-06-2024

The page-fetch result reported this final URL: https://www.nseindia.in/api/corporates-corporateActions?index=equities&symbol=INFY&from_date=01-05-2024&to_date=30-06-2024 . Redirect chain and response headers were not exposed. It returned success and rendered a single JSON record reproduced in `nse-corporate-action-page-fetch-transcription.json`. The file is a transcription of the tool-rendered content with an added final newline; it is **not** represented as byte-identical upstream JSON. It says `exDate` and `recDate` are 31-May-2024 and combines special ₹8 and dividend ₹20 in one subject for INFY/EQ/INE009A01021. It does not itself prescribe a historical price adjustment method. Its `caBroadcastDate` is null.

## NSE listing circular

URL: https://nsearchives.nseindia.com/content/circulars/CML60284.pdf

NSE/CML/60284, 17 January 2024, Annexure item 6, identifies Infosys Limited; symbol `INFY`; series `EQ`; ISIN `INE009A01021`; ₹5 face value; market lot 1; additional shares allotted under ESOP on 11 January; admitted to dealings from 18 January; pari passu. This is an exchange-issued listing circular for further issues, not a claim that an ESOP grant was the dividend.

## Infosys board outcome (NSE-hosted issuer filing)

URL: https://nsearchives.nseindia.com/corporate/INFY_19042024210728_OutcomeofBM.pdf

Dated 18 April 2024, items 7 and 9:

> Recommended a final dividend of ₹20/- per equity share for the financial year ended March 31, 2024 and additionally a special dividend of ₹8/- per equity share.
>
> The record date for the purpose of the Annual General Meeting and payment of final dividend and special dividend is May 31, 2024. The dividend will be paid on July 1, 2024.

This issuer notice supplies the recommendation and record date, **not an exchange ex-date**.

## Infosys audited quarterly results

URL: https://www.infosys.com/investors/reports-filings/quarterly-results/2024-2025/q1/documents/q1-fy25-financial-results-auditorsreports.pdf

18 July 2024, consolidated results note 2:

> For financial year 2024, the Board recommended a final dividend of ₹20/- (par value of ₹5/- each) per equity share and additionally a special dividend of ₹8/- (par value of ₹5/- each) per equity share. The same was approved by the shareholders in the Annual General Meeting (AGM) of the Company held on June 26, 2024 and paid on July 1, 2024.
