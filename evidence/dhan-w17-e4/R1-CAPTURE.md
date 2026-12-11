# W-17 R1 paired capture — single-user, local non-production scope

> **Later status:** R1 passed for the INFY/NSE daily 25–27 November 2026 window and is not an outstanding gate for that scope. See the [completion reconciliation](../../docs/integration/DHAN-W17-R1-COMPLETION-RECONCILIATION-2026-12-11.md). The preparation and open-status language below records the earlier state; do not repeat the completed pair.

This is preparation and validation tooling, not permission to run a capture. **`--execute` can make up to two daemon historical requests, which can reach the vendor.** Use it only after the owner separately authorizes the exact window and request limits. The original Attempt 3 was consumed and must not be repeated. No capture was run as part of this offline change.

## Process continuity and build evidence

R1 tests repeat-read behavior in the same service process because the revision baseline is in memory. On Windows, the tool requires one listener PID and start time before starting, then checks the same identity immediately before and after each read. Missing or changed identity stops the pair; failed first-read capture or validation prevents the second read. These are local checkpoint observations, not continuous monitoring or cryptographic proof.

The current checkout HEAD, working-tree status, build stamp and emitted-JS disk digest are recorded when available. A missing, dirty or mismatched local build is reported as such and is **not** treated as the daemon's loaded-code identity or as an extra R1 pass prerequisite. The actual daemon-loaded bytes, configuration and calendar remain unproven by PID, disk hash and shell environment. The optional experimental snapshot bootstrap is not needed by this workflow and is not used automatically. Required local request-builder, digest and validator modules must still be available for the workflow itself to operate.

## Preserved R1 checks

- The operator selects the currently declared target and an inclusive window of 1–5 calendar days. A unique output directory preserves prior evidence. The tool sends at most two forced-refresh local historical requests, does not retry either, rejects redirects, and stops on any failed gate. Each request asks the loopback server to close the HTTP connection; this reduces stale-idle-connection reuse risk but does not prove or eliminate transport failures. On a fetch failure the evidence records only a whitelisted error category or `UNKNOWN`, not exception text. A missing local response or capture never proves the daemon or vendor did not receive a request.
- Before sending, the local request builder must agree with the expected bounded Dhan daily wire body. Each retained vendor exchange must match the exact method, origin, path and complete body, be uniquely correlated, HTTP 200, parseable and digest-verified, with credential headers redacted. These checks do not claim that the local builder is the daemon's loaded builder.
- Each observation retains the raw daemon response text and its digest and is checked against its parsed response. The existing offline validator is run per observation; the persisted result must identify the exact observation and hash, required checks must pass, and each inclusive window date must be explicitly attributed. A closed date is not claimed as a traded session.
- Both responses must be uncached, same scope and request, chronologically separate, carry distinct correlation IDs and have independently recomputed content digests matching their revision metadata. `UNCHANGED` passes only with the expected second-read state and matching digests. Duplicate/invalid candle keys are rejected. `REVISED` stays `INCONCLUSIVE` until all changed values can be independently reconciled under a suitable recorded method; free text or an invented format does not establish a pass.

The local transport bearer is not included in the artifacts, and existing secret-scanning protections remain in force. A token's presence does not authorize a request. The ordinary daemon launcher and runtime configuration are unchanged.

### Optional DPAPI child wrapper

`Invoke-W17R1WithDpapi.ps1` is an offline-prepared Windows PowerShell 5.1 wrapper for the existing transport credential. Its default preflight checks file presence only: it neither decrypts a credential nor starts a child or makes a request. A future separately authorized run requires both `-Execute` and `-AuthorizeR1Pair`, an existing explicitly identified capture directory and a new output path. The wrapper fixes the candidate window to INFY 25–27 November 2026, passes the credential in the R1 child's environment, omits preload and unrelated credential variables, removes the transport token from R1's Git and PowerShell helper environments, suppresses child output, and restores no parent environment because it never changes it. It does not create or rotate a token. It zeros the BSTR and disposes the SecureString; managed strings cannot be guaranteed erased immediately.

The wrapper's local static tests do not prove Windows behavior; the mocked Windows PowerShell tests must pass on the target platform before considering its use. The separate existing secure preflight prompt remains unchanged. A child error or interrupted run is not permission to repeat a request.

## Historical preparation status and subsequent result

The continuity checks and local build-evidence treatment were initially changed offline for the owner's single-user, local non-production scope. A subsequent separately executed R1 pair **passed** for INFY/NSE daily 25–27 November 2026 and the owner accepted that bounded evidence. No repeat is needed for that scope; see the completion reconciliation above. The original offline preparation made no vendor request, and tooling tests alone were not an R1 observation.

R2-V, R2-I and broader C10 are separate questions, subject to their own bounded acceptances and limitations. The R1 pass alone neither establishes complete C10 reconciliation nor qualifies the provider; W-17 remains **`NOT_VENDOR_QUALIFIED`** for broader claims.
