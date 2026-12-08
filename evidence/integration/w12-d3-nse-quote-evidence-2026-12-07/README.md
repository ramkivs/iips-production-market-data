# W12 — D3 NSE evidence custody (2026-12-07)

Incorporation of the operator-supplied `w12-d3-raw-captures.zip` into IPD's governed evidence
structure, and a durable, offline-verifiable record for the four W12 D3 issuer-classification
evidence records. This is an **evidence-custody and documentation** change; the classification
implementation is already complete and **no classification value is changed by this bundle**.

## 1. What is stored (verbatim, byte-identical to the archive)

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `w12-d3-raw-captures.zip` | 11,132 | `d22424953ace22912d363e9fd330a50866dd46e5459998c94de531aaa7e9863f` |
| `capture-summary.json` | 9,306 | `2cecdeb1081f441f291ac2351bf4795f97c863b8f94cd03cef5b13debb203cdd` |
| `raw/ECOSMOBLTY.getSymbolData.raw.json` | 2,536 | `e40f814ddd53b854812a874d8459e218f51888ffd62b9cca9c2681a9f481b3bb` |
| `raw/ECOSMOBLTY.getMetaData.raw.json` | 420 | `c8b516de95c0c684ddb2e81c86951e4f1ddff1608079004af39841713f405483` |
| `raw/ECOSMOBLTY.getRegDetails.raw.json` | 120 | `5989798dde16215ce0d38b348635ba839bc2edf616393a4c793077b81b83d96e` |
| `raw/GATEWAY.getSymbolData.raw.json` | 2,494 | `6f8f7d8aa91d5867e01e2de713a3c75cd5057768e6b3fe83d2a8d840efc1c5f3` |
| `raw/GATEWAY.getMetaData.raw.json` | 397 | `1b207dee3d6164211a1e4a6253ed915eefe411cc90527766740dd24db875fd2b` |
| `raw/GATEWAY.getRegDetails.raw.json` | 117 | `172462c2b73de8342df7e910a5e9d1047cb430a97e65df6dd8b382cc953814cd` |
| `raw/GPPL.getSymbolData.raw.json` | 2,739 | `5de91d7e38b65ddd29f09c623c24bb75f81756c58c9454f3437309769882228a` |
| `raw/GPPL.getMetaData.raw.json` | 396 | `cb8eb500d73b680fed6d7fa619b7ae9f9446e2e868bd94b96ac6a0d04061ac46` |
| `raw/GPPL.getRegDetails.raw.json` | 114 | `f9acbf9f46f5904ce89069d2911eff9b3f930f1b3ef78f52b034dd1f69a4d655` |
| `raw/IGIL.getSymbolData.raw.json` | 2,898 | `a62ae0ef068028d337503d3b3a4409a4b24f17a6411a73a0123aef22b060ad58` |
| `raw/IGIL.getMetaData.raw.json` | 407 | `39717ef1b8b7d31bd21ec2dc8351b33d562578ba75f237e6b125d3d55d36f72f` |
| `raw/IGIL.getRegDetails.raw.json` | 175 | `c2f087df3450b3a3d8329ebcc4384f9fd6836851913d6837c0ad43cbda9369e8` |

No JSON normalisation, timestamp rewrite, whitespace alteration or regeneration was applied; the
12 raw bodies are byte-for-byte identical to the archive.

`capture-summary.json` is captured with **CRLF** line endings (201 CRLF, 0 bare LF) and CRLF is part
of the evidence. The repository's root line-ending policy (`*.json text eol=lf`) would otherwise
rewrite it on checkout, so this directory carries its own `.gitattributes` with
`capture-summary.json -text`. Without that file the tracked summary could not stay byte-exact, and
checks A04 and every per-security digest check would fail on a fresh clone.

## 2. Independent re-verification performed before incorporation

Archive re-verified from scratch: fresh extraction, integrity clean, sha256/byte-length
re-derivation 12/12 vs embedded `capture-summary.json`, all bodies JSON-parse, every hints value
re-derived from the raw bodies (51/51 — 12 + 4 + 1 per security), issuer identity consistent across
the three endpoints (symbol / ISIN / series `EQ` / marketType `N` / `Listed` / `Active`), four chains
checked against the NSE Indices July 2023 codebook (sha `8ae58cbd…`).

`manifest.json` is not hand-written: it is produced by a deterministic generator (reads the summary,
the raw bodies and the governed overlay; hard-codes the archive/summary digests; no clock, no
network, no randomness) which was removed after producing the file.

## 3. Classification findings (recorded, not re-decided)

| Symbol | ISIN | L1 | L2 | L3 | L4 (captured `basicIndustry`) | Overlay |
| --- | --- | --- | --- | --- | --- | --- |
| ECOSMOBLTY | INE06HJ01020 | IN09 Services | IN0901 Services | IN090102 Transport Services | IN090102004 Road Transport | MATCH |
| GATEWAY | INE079J01017 | IN09 Services | IN0901 Services | IN090102 Transport Services | IN090102002 Logistics Solution Provider | MATCH |
| GPPL | INE517F01014 | IN09 Services | IN0901 Services | IN090103 Transport Infrastructure | IN090103002 Port & Port services | MATCH |
| IGIL | INE0Q9301021 | IN09 Services | IN0901 Services | IN090104 Commercial Services & Supplies | IN090104004 Diversified Commercial Services | MATCH |

ECOSMOBLTY captured `secInfo.basicIndustry` == `"Road Transport"`; the competing `IN090102006`
(`Transport Related Services`) is contradicted by this capture and is assigned to no record here.
No secondary sources were used. Overlay value stands. NSE Services is not an IRR sector; the four
records remain IRR `UNCLASSIFIED`; DEP-2 untouched; DEP-6 / DEP-9 not closed by this bundle.

## 4. What this bundle establishes vs what it cannot

**Establishes:** archive/file integrity, raw JSON validity, issuer identity, and — as captured
content — the complete NSE L1–L4 chains (codebook- and overlay-consistent).

**Cannot establish / does NOT claim:** HTTP status NOT captured; response headers NOT captured;
content type NOT captured; session init/request procedure NOT documented (no operator attestation;
recorded `UNAVAILABLE`, not invented); endpoint differs from the specified `/api/quote-equity` — the
archive used `https://www.nseindia.in/api/NextApi/apiClient/GetQuoteApi` (NSE get-quotes page
backend); TLS/transport authenticity cannot be established retrospectively from the JSON files;
`capturedUTC` (2026-12-07T20:56:45Z..20:57:10Z) is self-reported; NSE `lastUpdateTime`
`07-Dec-2026 16:00:00`; content is not byte-reproducible on refetch; no live NSE request was made
for or during this incorporation.

Therefore: classification content **CONFIRMED**; archive integrity **PASS**; issuer identity
**PASS**; transport provenance **PARTIAL**; durable IPD custody completes when this bundle is
committed and CI green.

Any later operator attestation or re-capture must **EXTEND** the evidence by reference in an
amendment — never edit this bundle in place.

## 5. Protected artifacts — provably unchanged

The offline verifier re-asserts both on every run:

- governed W12 overlay `evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json`
  sha256 `3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346`
- immutable D05 authenticated universe
  `evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json`
  sha256 `b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4`

No L1–L4 value, TS overlay embedding, IRR mapping, frozen vocabulary, undecided row or DEP artefact
was modified.

## 6. Verify

```
node evidence/integration/w12-d3-nse-quote-evidence-2026-12-07/verify-w12-d3-nse-quote-evidence.mjs
```

Exit 0 = every check passed (104 checks; the recorded run is in `verification-output.txt`). Failures
mean drift — reconcile, do not rely. The verifier reads tracked files only: no network, no writes.
