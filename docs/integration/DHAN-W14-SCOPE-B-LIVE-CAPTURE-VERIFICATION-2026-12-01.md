# W-14 / E4 Scope B — Live Capture Verification and Acceptance Reconciliation

**Verification date:** 2026-12-01
**Repository:** `ramkivs/iips-production-market-data`
**Evidence publication commit:** [`4fe844225c9b6dfbd528c02d1344a5d5eea1712e`](https://github.com/ramkivs/iips-production-market-data/commit/4fe844225c9b6dfbd528c02d1344a5d5eea1712e), verified on `origin/main`
**Status:** **W-14 PARTIAL — Scope B capture completed and published; formal E4 acceptance remains blocked by evidence limitations and the stale-ID negative criterion.**
**Scope:** Read-only review of published Git evidence and the controlling W-14 roadmap/readiness records. No service operation or live quote request was performed for this verification.

> This record supersedes the **W-14 status statements only** in the 2026-11-23 readiness assessment, 2026-11-26 BLK-2 assessment, and 2026-11-25 roadmap. Their historical technical findings remain useful where not explicitly reconciled below. It does not accept W-14, change W-12/W-27 status, or assert vendor egress not visible in the evidence.

## 1. Controlling definition and status source

The controlling integration roadmap describes W-14 as **“Live qualification of instrument mappings against the vendor + stale-ID failure signature.”** Its dependency/milestone table says W-14 is the first E4 use, gates **M2** and therefore **M5/M6**, and requires a **stale-ID signature**; it names **W-06** and **W-27** as dependencies. The earlier W-14 readiness and BLK-2 records further define the E4 proof conditions and risks:

- The exact approved sample must be selected and reconciled against the current P7 registry (BLK-2 D1/D2; former G8).
- Each probe needs enough evidence to distinguish a real vendor qualification from a cache hit (O7/G4, identified as **blocking** in the readiness assessment).
- Returned quote identity must be attributable to the requested instrument; the readiness assessment labels the absence of this proof **high severity** (G3), and asks for an independent value source (G5/D6).
- A wrong/stale-ID negative control and its failure signature must be addressed (D3 and the W-14 roadmap criterion). The pre-execution assessment specifically cautions that the safe local wrong-ID control may fail **before** vendor egress and therefore does not prove Dhan’s own failure taxonomy.
- Per-probe evidence and bounded execution evidence are required (O6/O8; prior G6).

The broad program workbook `IIPS_Production_Market_Data_Intelligence_Program_v1.0_TRACKER_INTEGRATION_ALIGNED.xlsx` contains no W-14 entry. For this work item, the Dhan integration roadmap and its W-14/E4 assessments are the tracker/acceptance sources; the W-14 row in the roadmap is updated with this record.

## 2. Published evidence: integrity and completeness

The commit `4fe8442` is present on remote `main`. Its successful run is the timestamped **2026-12-01 04:14:46–04:16:47 UTC (09:44:46–09:46:47 IST)** capture, not the earlier failed attempt in the same evidence folder.

| Verification | Result |
|---|---|
| Scope identity JSON and text | JSON contains 96 instruments; TXT contains 384 lines (four fields per identity); the capture request identity set exactly equals the JSON set. |
| Distribution and uniqueness | 48 `BSE_EQ`, 48 `NSE_EQ`; 48 distinct ISINs; 96 distinct `(companyId, securityId, exchangeSegment)` request identities. |
| Successful-run per-instrument artifacts | Exactly 96 files with timestamp `20261201-041446`; every artifact parses as JSON and matches its aggregate response after normalizing equivalent ISO-8601 UTC timestamp spellings. **0 mismatches.** |
| Aggregate and summary | `w14-live-quotes-20261201-041446.json` has 96 results and reports 96 persisted responses, no evidence-write failures, and complete persistence. The summary reports the same counts and sweep window. |
| Per-result outcome | 96 HTTP 200; 96 `VALID_CURRENT`; all have `freshness=CURRENT`, `qualityState=GOOD`, `sourceClassification=CANONICAL_MARKET_DATA`, and `vendorTier=TIER_2_COMMERCIAL`; 0 stale, HTTP, transport, or invalid outcomes; no 429. |
| Basic secret-indicator review | The 100 latest-run/identity artifacts were scanned for bearer-token-shaped strings, transport-token environment name, and access-token/client-secret assignments; no matches. This is a targeted review, **not** a general reusable artifact scanner. |

Artifact digests at the publication commit:

- Aggregate JSON, 472,174 bytes: SHA-256 `0287b991eb2e6c78a81ae22410395dc766cc2abf19fb1eabf16dcd708f57802b`.
- Summary TXT, 17,176 bytes: SHA-256 `a500747b48c9a2c31024d5b9f262dc2efbdd9da83765d5554a17c8f671d17cf6`.
- Scope identity JSON, 12,300 bytes: SHA-256 `88a5abb6461f7b25e590cbd2cd3e6e5390a0160153639337e25deda473b31239`.
- Scope identity TXT, 8,204 bytes: SHA-256 `b62b54eeee21d0bb7bba1febf210659065b4782459b67a3588e4b9adb42abe26`.

### Publication-package reconciliation

The published folder also retains the earlier `20261201-040404` attempt: 96 per-instrument files, 96 HTTP 502 `STALE_DATA_SUPPRESSED`, aggregate and summary. It is a failed earlier attempt, not part of the successful 041446 capture. One additional `EQ_BEL_IN/BSE_EQ` file at `20261201-035000` is a preliminary fragment with no matching aggregate/summary; it is not counted as part of either complete 96-result run.

The evidence-publication commit **deleted three already-published static reconciliation artifacts** (`e4-sample-reconciliation.json`, `w14-scope-b-batch-payload.json`, and `w14-scope-b-reconciliation-manifest.json`) while adding the capture. Their deletion does not invalidate the 96-result aggregate, but it breaks continuity with the readiness/payload reports and removes reproducible sample-to-P7 evidence from the folder. This verification update restores those exact pre-publication files from the parent revision, byte-identically, so the published evidence pack retains both the sample provenance and the live capture. Their restoration is a publication correction, not a change to the capture. Restored file hashes are: reconciliation JSON 74,924 bytes / SHA-256 `5035654b522ec4eea0fd2e8f4091e2f289885ec49fb57d2b8bdb75373e1db7f5`; batch payload 1,103 bytes / SHA-256 `f7bbccc467d44a00ec483867fe5269edfc3490df770dddac2c3df20910b68c9e`; reconciliation manifest 47,551 bytes / SHA-256 `5866f9a84e9af9245602a361944f2d8e7adf8143c3559dbba5428e60d76c94f0`.

## 3. Acceptance criteria reconciliation

| W-14/E4 item | Status after verification | Evidence / exact limitation |
|---|---|---|
| Scope B identity set: 96 valid request identities, 48/48 venue split, 48 ISINs; corrected company IDs reconcile to current P7 | **COMPLETE for the executed sample** | Scope B JSON/TXT, earlier payload/reconciliation artifacts (restored), preflight record and aggregate request identities agree. This corrects prior W-14 notes that said no live sweep occurred. A separate formal D1/D2 owner-decision document was not located; the published execution demonstrates which sample was used but should not be retroactively described as a separately recorded approval. |
| Live local-daemon capture of all 96 identities in-session | **COMPLETE as an observed local-daemon result** | 96 local requests, 96 HTTP 200, 96 CURRENT/GOOD, complete per-instrument + aggregate + summary evidence. The run was paced at 1,100 ms and finished in 120.581 seconds; 0 local 429. |
| Confirm that each successful response represents a vendor refresh, not a cache hit | **OPEN — blocking E4 proof (G4/O7)** | The envelope says `CANNOT_CONFIRM_FROM_ENVELOPE`; no cold-cache assertion, per-probe vendor attempt ID/diagnostic-ring evidence, or before/after cache diagnostics are in the published capture. `TIER_2_COMMERCIAL` and CURRENT/GOOD provenance do not by themselves distinguish a live refresh from an eligible cached observation. Thus “96 successful live Dhan vendor refreshes” is **not established**. |
| Match each returned quote to the requested security identity | **PARTIAL — high-severity evidence gap (G3/G5)** | Requested `companyId`, `securityId`, and segment are preserved for all 96; returned envelope/payload `companyId` matches. In **all 96** responses, `envelope.securityId` and `payload.securityIdentity` are absent. The script records this limitation and cannot establish the returned security-ID match. No independent second value/identity source is retained (G5/D6). The absence is permitted by the response contract and does not invalidate the local quote validation; it does limit the stronger vendor-mapping claim. |
| Stale-ID / wrong-ID failure signature | **OPEN — not exercised** | The successful run used 96 selected valid identities and contains no negative control. The earlier 96 HTTP 502 responses were stale-data suppression, not stale-ID or vendor mapping failures. The assessment’s proposed non-egress control only proves local fail-closed behavior, not Dhan’s vendor signature; a vendor-level negative probe requires a separately authorized method and must respect D-7 evidence policy. G1 remains relevant: vendor error bodies/codes are intentionally discarded under D-7, so the evidence path may classify status numerically but cannot claim a Dhan-specific code unless a compliant evidence design provides it. G2 also remains: the response contract does not echo a security identity, so a wrong-instrument echo cannot be distinguished from absent identity. |
| Per-probe capture and complete publication | **COMPLETE for local request evidence (O8/G6)** | Each successful result has a per-instrument response file and aggregate request/status/body/validation/provenance/timestamp record; all 96 are semantically consistent. This supersedes the earlier “no per-probe recorder/evidence” status for this run. It does not supply vendor-attempt telemetry. |
| Bounded execution control / owner-authorized vendor request ceiling | **PARTIAL (O6/D4)** | Observed bound is 96 local POSTs, sequential, 1,100-ms minimum delay, 0 local 429. No capture field proves the vendor-attempt count or internal retry count, and no separate pre-run ceiling approval record was found. Do not translate 96 local POSTs into a 96-vendor-request claim. |
| Scope selection / authorization | **PARTIAL (D1/D2)** | The exact corrected Scope B list was executed and published. The repository does not contain a separate formal owner decision record for the previously listed D1/D2 sample-choice/correction decision. Preserve that governance gap rather than treating the execution as proof of a prior approval. |
| Batch-service-path deliverable from the 2026-11-26 payload report | **NOT DEMONSTRATED; scope-dependent** | This successful capture made 96 sequential single-instrument `POST /v1/quotes` calls, not one grouped 96-instrument batch request. The controlling W-14 roadmap wording is live mapping qualification plus stale-ID signature, not an explicit requirement for a batch endpoint; therefore this does not negate the sequential per-identity capture. If the intended acceptance is specifically live batch-service qualification, the batch service path and a batch-response evidence run remain outstanding. |
| Independent cross-check and artifact security controls | **PARTIAL (G5/G7, D6)** | No second independent market-value source was retained. The targeted scan above found no common credential indicators in this bundle, but there is no reusable seeded-canary artifact scanner. |

## 4. Reconciliation of prior statuses and dependencies

- **Roadmap row as of 2026-11-25:** “payload + identities complete; no live request” and “awaiting live batch authorization” is now historically superseded for the D01 sequential Scope B capture. W-14 is no longer “NOT STARTED.” Its current status is **PARTIAL: capture and evidence complete; E4 acceptance not complete**.
- **2026-11-23 readiness / 2026-11-26 BLK-2:** their pre-execution statement that no E4 sweep had occurred is superseded by the successful 041446 capture. G4 remains blocking; G3/G5, the stale-ID control, O6/D4 and D1/D2 documentation remain open. G6/O8 is closed for local per-probe capture. G8 (stale sample) is resolved for the run because the corrected current Scope B identities were used and reconcile to P7.
- **W-12:** the roadmap records the D01 quote leg complete and the historical leg outstanding. The quote-side dependency is met for this D01 W-14 capture; W-12 as a whole remains **PARTIAL** until its separately scoped historical request/response qualification is done. That historical gap gates M3a/history work, not the result of this quote-only capture.
- **W-27:** **COMPLETE/VERIFIED** as a repeatable mapping-expansion pipeline with 4,680 qualified mappings. Scope B’s identity reconciliation is consistent with that current mapping source; no W-27 work is reopened by this capture.
- **W-06 / M1:** the latest W-06 disposition says substantive M1 evidence exists but formal M1 acceptance remains pending owner confirmation of its published zero-secret/zero-location grep. This is a programme dependency for formal M2 progression; W-14’s 96 local responses do not close W-06.

## 5. Overall W-14 decision

**Overall: PARTIAL; not ready for formal W-14/E4 acceptance.** The full local Scope B capture is successful and its response/evidence files are complete and internally consistent. The remaining blockers are substantive to the stated “live qualification against the vendor + stale-ID failure signature” claim: (1) no per-probe vendor-egress/cache-bypass proof, (2) no returned security-ID echo or independent cross-check establishing the requested security mapping, and (3) no approved/recorded stale-ID negative-control result. Formal Scope B and request-ceiling decisions also need an explicit record if they are to be treated as authorization evidence. W-12’s historical leg and W-06 formal M1 status remain external milestone dependencies; W-27 is complete.

No further request is recommended solely to close these gaps without an explicit owner-approved, bounded evidence plan. The no-echo and vendor-body constraints should be resolved through a governed evidence design, not assumed away or bypassed.

## 6. Incremental E4 verification review (commit `39c2a5e`)

**Reviewed publication:** `39c2a5e6198dd978935cdce958e9fa67e1ad9424`, branch `arena/54ff4736-iips-production-market-data`. The four exact artifacts reviewed are:

1. `evidence/dhan-w14-e4/w14-identity-cross-check-20261201-150011.json` — SHA-256 `daf09448edb4fcf9a22b00a4f1e99b4b2228b25a835f23e6cecb85df391fd480`.
2. `evidence/dhan-w14-e4/w14-identity-cross-check-20261201-150011.summary.txt` — SHA-256 `8020293edeb0b18fb56a69498dfc1458073fdf4b307a2ed78d281a86679fe429`.
3. `evidence/dhan-w14-e4/w14-stale-id-negative-control-20261201-153356.json` — SHA-256 `fb1d0f98a8d107a506b772ddcae646a6d63007fa61aacb5b6fe36568dac0acea`.
4. `evidence/dhan-w14-e4/w14-stale-id-negative-control-20261201-153356.summary.txt` — SHA-256 `3b3286e87b653b741c9582d9b5911ab34fe7ea41a19467b6754e48820e5adf7e`.

The JSON cross-check was independently recomputed against the **exact** 96-identity and 041446 capture files at publication commit `4fe844225c9b6dfbd528c02d1344a5d5eea1712e`. Its 96 `(companyId, securityId, exchangeSegment)` records exactly equal both published request sets; all 96 statuses are HTTP 200 / CURRENT; returned company IDs and NSE/BSE venue labels agree with requests; recorded symbols and quote fields match the aggregate response; and all named per-instrument files correspond to the expected request identity. Counts and empty issue list match its text summary. **No independent reference was supplied** (`identityReferenceStatus=NOT_SUPPLIED`), so this validates internal consistency against the published capture, not an independent security-master or market-data source. ISIN and series remain absent from response identity fields; venue labels are not canonical segment echoes. It does not close the G3/G5 identity-proof or independent-value-source gap.

The negative-control JSON and text summary agree: one recorded quote POST was made to loopback with the exact stipulated three-field `EQ_RELIANCE_IN` / `ISIN:INE002A01018:BE` / `NSE_EQ` identity; response HTTP 502, body code `UNRESOLVED_INSTRUMENT`, no transport error; diagnostics show `vendorRequestsTotal` 1 before and 1 after (delta zero). This is **PASS for the local fail-closed, pre-vendor stale/wrong-identity control** and supplies the previously missing local negative-control signature. It does not demonstrate Dhan’s vendor-side stale-ID error taxonomy; the response explicitly states `UNMAPPED_COMPANY_ID` locally and the vendor was not called. No claim of vendor-level stale-ID behavior is made.

### Updated disposition

- **Closed by incremental evidence:** local fail-closed stale/wrong-ID control and its no-vendor-request counter check (D3’s proposed non-egress control, as a tested behavior); identity cross-check artifact consistency against the published Scope B capture.
- **Still open:** D1/D2 formal sample selection and company-ID correction approval record; D4 owner-approved request ceiling/retry budget evidence; positive-probe vendor egress/cache-bypass proof (G4/O7); returned security-ID/series confirmation and independent second-source values (G3/G5/D6); and any specifically required vendor-level stale-ID signature under an authorized, D-7-compliant evidence design.
- **Overall W-14:** **PARTIAL — improved evidence, not ready for formal E4 acceptance.** The negative control is accepted as local fail-closed evidence only. The identity cross-check is internally consistent but not an independent identity/value qualification.
