# Thyrocare primary-document attachments — local reconciliation

These two user-supplied attachments were initially retained locally and are included here at the owner's request. The user was asked to obtain the BSE notice attachment and NSE-hosted board filing. Their parsed contents are consistent with those cited sources, but the original retrieval/transport and byte-for-byte identity to the websites have not been independently established. The PDF metadata/signatures have not been cryptographically authenticated. The original site text was viewed via a page-extraction service; the raw website responses are not retained here.

| Supplied PDF | Bytes | SHA-256 | Pages |
|---|---:|---|---:|
| `Reply Letter.pdf` | 579217 | `06caffe0cd2b510500edd08e5020ee9d00333c772ad9c3e9e027176c214b4785` | 2 |
| `THYROCARE_14102025164431_SE_Outcome.pdf` | 9108157 | `f0547d2161985b47376143ce3cbe015c5b2454e60ba6d8480a387afd6eb13128` | 19 |

Both files were parsed locally with pypdf in strict mode. This establishes readability and the extracted contents below, not authenticity or completeness of action history.

- The October 14 board filing, page 1, identifies THYROCARE / BSE 539871. Page 2 recommends two bonus shares per existing share subject to shareholder and other approvals; page 17 repeats the proposed ratio. The document was a **recommendation**, not proof that shares were later allotted.
- The November 17 company letter, page 1, describes a shareholder-approved 2:1 bonus, planned 106,107,794 bonus shares, deemed allotment December 1 and planned trading December 2; its bonus detail table gives ISIN `INE594H01019`. This is a pre-allotment statement and does not alone prove final allotment.
- The separately viewed BSE notice [20251118-44](https://www.bseindia.com/markets/MarketInfo/DispNewNoticesCirculars.aspx?page=20251118-44) describes BSE scrip 539871, a 2:1 bonus and November 28 ex/record date. The attachment letter does **not** itself state the ex-date. This BSE notice is not a retained raw response and does not independently establish the NSE ex-date.
- The existing D04 `calculateBonusFactor(2,1)` was compiled from the checked-in source in an isolated temporary directory and executed: `0.3333333333333333`, equal to JavaScript `1/3`. This checks the calculation's multiplier convention, not actual D02/D04 application or provider adjustment basis.

The PDFs improve the candidate event/identity evidence, but do not establish contemporaneous NSE ex-date evidence, original acquisition provenance, or a complete applicable action history and as-of basis. Subsequently, the separate short-window candidate was captured and independently checked; see `../r2v-thyrocare-short-local-ae43a5f1f421425297d89b876c78e1b6/RECONCILIATION.md` for the owner's pragmatic local R2-V acceptance and the original strict comparison result. The pre-request candidate and the old 21-session frozen record remain unmodified; overall vendor qualification has not been established.
