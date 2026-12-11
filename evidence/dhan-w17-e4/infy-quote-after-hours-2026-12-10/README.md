# INFY after-hours quote diagnostic — 10 December 2026

## Scope and provenance

This is a transcription and interpretation of operator-reported Windows output; the author did not access the Windows host, independently inspect the original response/capture or recompute their hashes. Preserve the original local-only package and capture. This is a bounded operational diagnostic for PR #295, not a market-hours live-quote qualification, provider-wide qualification, official-close determination, W06 completion or authorization to merge.

The operator reported the Windows candidate at PR head `0cdb542d886dfc54397993bdb4f5e012146acc00`. The amended INFY observation script passed 10/10 synthetic tests on Windows. The user then reported a successful managed restart (wrapper exit 0) with Dhan egress enabled and the draft risk policy configured; no D-18 marker was armed and the wrapper did not invoke W06. The wrapper's run evidence is `C:\tmp\iips-policy-preflight-evidence\DHW06-20261210T160105734Z-f6913f5d`. The report is not independent proof of the daemon's loaded policy bytes or all traffic initiated by IRR. Egress remains enabled unless changed subsequently.

## Observation

- Local package: `G:\IIPS-Evidence\infy-observation-runs\quote-fa98e75f-fe80-4ea2-a707-9b65981ab953`.
- Capture directory: `G:\IIPS-Evidence\infy-http-captures\57048b91-8261-4d7d-806e-ee47600d71e5`. Raw capture and local response may contain sensitive data; do not publish them.
- Action ID `7c105a15-d118-45bc-a5a8-4f294f761418`; one local quote POST, reported vendor counter delta 1, one newly detected capture with HTTP 200, and local HTTP 200. The tool classified the result `PROVISIONAL_CAPTURE_REQUIRES_REVIEW`. The operator reported offline verification exit 0 and rehash of the response and one capture.
- The quote capture has a generated local correlation ID, not the action ID. Counter, route, body, time and new-file attribution do not rule out competing identical traffic; exclusivity and process continuity are not independently established.
- Selected local-response fields reported `EQ_INFY_IN`, `INFOSYS LIMITED`, `NSE`, quality `GOOD`, and response freshness `CURRENT`. The tool's request specifies `ISIN:INE009A01021:EQ`, NSE_EQ and Dhan security ID 1594; the displayed local-response identity fields alone did not independently establish every element of that mapping.
- The reported freshness snapshot recorded quote `asOf` `2026-12-10T10:29:31Z` (15:59:31 IST), `receivedAt` `2026-12-10T16:10:01.259Z` (21:40:01.259 IST), and snapshot `evaluatedAt` `2026-12-10T16:10:01.314Z`. Wall-clock age at that snapshot was approximately 5 hours 40 minutes 30 seconds.
- After the POST, the read-only freshness projection reported cache `CURRENT`, timestamp evidence `VALID`, calendar and policy `COVERED`, session `CLOSED`, `ageBasis` `SESSION_TIME`, age 29 seconds, threshold 900 seconds, verdict `GOOD`, `suppressExecution: false`, `eligibleForUse: true`, policy mode `BOUNDED_RISK_CONFIGURED`, and policy version `2026-12-07-DRAFT`. The before snapshot was a cache MISS and did not assess coverage. These snapshots are not transaction-bound proof or process-bound file identity.

## Interpretation and limitations

The reported 29 seconds are session-time age, **not** the elapsed wall-clock age or proof of a newly traded price. In the locally reviewed draft calendar, the last modeled NSE session on this day ends at 16:00 IST; for a 15:59:31 observation, 29 seconds of that session remain. The draft risk interval likewise ends at 16:00; in the reviewed evaluator, `SESSION_TIME` remains the basis when risk and session ages tie. This is consistent with, but does not independently verify, the reported runtime result. The clock intentionally freezes outside its configured intervals. The selected timestamp and quote are not independently verified as an official close, proof of an actual trade at that instant, or an executable current price.

The calendar and risk policy are drafts with a bounded December coverage and unresolved source/exception limitations; a reported `COVERED` result means runtime structural coverage, not exchange-source certification. The observation does not demonstrate how the candidate behaves during an open session, establish an update-rate SLA, or close broader W-17 vendor qualification. The previously accepted INFY historical scope remains a separate, narrower owner decision. The separate W06 and after-hours valuation investigations remain parked.

No repeat vendor request is implied by this record. Further analysis can use the retained package and capture offline.
