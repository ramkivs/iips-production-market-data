# W-17 INFY quote observation: local suppression, 8 December 2026

## Scope and provenance

This record transcribes operator-reported Windows results from the conversation. The Windows checkout, daemon, local response and raw capture were not accessible to this author; file hashes were not independently recomputed here. It is not original transport evidence, an acceptance decision, or permission to rerun the observation. Preserve the original package and raw capture unchanged.

- One local `POST /v1/quotes`, action ID `4d191794-8410-4fe5-aeeb-10e6cf8b752f`, consumed package `quote-20261208-145541-ef22f085`.
- Operator-reported vendor-request counter delta **1**. One new capture, `local-620c88a4-bf60-416b-9f21-22c18f075ca4`, reported vendor HTTP **200**; capture-file rehash was reported to match. The quote capture uses a local random ID, not the action ID. Directory-delta, path, body and timing attribution requires an exclusive daemon and independent review.
- Local response HTTP **502**, `STALE_DATA_SUPPRESSED`, message contains `age Infinitys`; observation `INCONCLUSIVE`, exit 4. No successful local quote or qualification is established. The reported vendor-request counter delta was one.
- Operator reported vendor trade time `08/12/2026 14:55:45` IST (09:25:45.000 UTC), transport capture received `2026-12-08T09:25:44.527Z`, and observation generation `2026-12-08T09:25:44.542Z`. The reported trade instant is respectively 473 ms and 458 ms later.

## Interpretation, not a passed gate

The reviewed `src/providers/dhan/dhan_dto.ts` interprets the trade time as IST; `dhan_market_data_source.ts:133-151` supplies the local receipt instant as evaluation time. `src/quality/freshness_evaluator.ts:108-125` fails a future timestamp closed as `INVALID_OBSERVATION` and sets age to Infinity. `dhan_normalizer.ts:319-325` maps that to `STALE_DATA_SUPPRESSED` using a generic threshold message. With no intervening host wall-clock jump, and assuming the running build matches the reviewed source, the reported timestamp ordering strongly supports this path. Neither the clock source that caused the discrepancy nor the precise running build is proven. Timestamp precision is one second; do not infer actual age or place blame on the vendor or local clock.

The Windows startup wrapper reported a calendar hash `CECE6D8F657617CA157782271782962C90982D0E7235CF3BC482DAD66A50286A`. The operator later reported that the current file did not match that hash and contained no NSE row for 2026-12-08. The published `.7` snapshot also has no such row, and its repository file SHA-256 differs from the reported startup hash. The reported hash exactly matches the repository `.4` snapshot, also missing that NSE row. The available W06 wrapper source hashes its separate `CalendarPath` parameter, whose default is `.4`; the operator reported setting the daemon launch environment to `.7`. This is a plausible explanation for the hash mismatch, not proof of the Windows wrapper version, invocation, or daemon-loaded bytes. Thus the current file is not proven to be the bytes the daemon loaded; attachment reported by D01 does not establish snapshot identity or coverage. If the loaded calendar likewise lacks the relevant date, missing coverage is a separate fail-closed obstacle; it must not be inferred from the current file alone. Future-time validation occurs before coverage evaluation in the reviewed code.

## Local authentication and preflight defects

The operator reported authenticated launcher health 200 and a separate proxy-disabled, redirect-disabled local diagnostics GET using the existing DPAPI transport credential returning 200. A controlled observe-mode run also passed diagnostics and D01 when using that credential with proxy and redirects disabled. Earlier prompted diagnostics and freshness returned 401. These results do not prove the cause of the prompted 401; do not infer a token mismatch. They do not prove capture configuration or historical calendar coverage.

The published preflight incorrectly stated that a 401 proves a different token, and an empty prompt did not prevent local authenticated GETs. The local working-tree correction gates empty/whitespace credentials, preserves the secure prompt and BSTR disposal, drops the managed plaintext reference on exit, and avoids treating a separate shell's capture environment as daemon evidence. Windows execution of the correction remains unverified. Dropping references cannot guarantee immediate erasure of immutable managed strings.

## Next steps and boundaries

1. Preserve the marker, complete local response and capture. Independently rehash and review them on the evidence host; do not overwrite, relabel or delete them. Do not repeat the quote or infer action-ID correlation.
2. Review contemporaneous clock/synchronization evidence and retrieve any retained exact startup calendar bytes or process-bound build identity. A current clock read or current file alone cannot prove the earlier state.
3. Resolve calendar coverage and timestamp behavior through the applicable governance and independently verified evidence. Do not disable freshness, change a calendar, restart a daemon or spend another vendor request as a workaround in this investigation.
4. Validate the preflight fix using synthetic Windows PowerShell tests. Prompted-path 401 root cause remains open. No change to authentication or D-2/W-05 retry is authorized by this record.

W-17 remains `NOT_VENDOR_QUALIFIED`; this record does not close R1, R2-V, R2-I or C10. The May 29 and June 3, 2024 source rows/bytes remain separately outstanding for the historical reconciliation.
