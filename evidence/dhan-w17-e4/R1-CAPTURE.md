# W-17 R1 paired-capture workflow — blocked pending daemon identity

This is preparation and validation tooling, not capture authorization. The currently published daemon has no process-bound build-identity contract: the existing `BuildIdentityRecord` is an artifact-only record (`onWire: false`), and `ServiceHealth` does not identify the source commit or emitted-code digest loaded by the running process. PID and start-time stability cannot prove which code the daemon loaded.

Accordingly, `w17-r1-capture.mjs --execute` verifies the local compiled artifact first, writes an `INCONCLUSIVE` blocker report, and exits **before reading the transport bearer or making any daemon/vendor request**. Do not use it to attempt R1 capture until the repository has a governed, accepted daemon build-identity binding. No on-wire field or replacement identity contract is defined by this workflow.

## Corrections in the prepared workflow

- The local build check uses the existing build-identity model and emitted-file digest helper; it does not infer daemon identity from the local `dist/` directory or process metadata.
- If the daemon identity blocker is resolved under an accepted contract, the capture path enforces the production historical DTO body, exact Dhan origin/path/method/body, exactly one digest-verified raw exchange, uncached forced-refresh reads, and source-scope matching.
- It invokes the existing `w17-validate.mjs` offline validator once per written observation, records the validator's result and zero-vendor-request provenance, writes `validation-<n>.json`, reopens that artifact, and verifies the exact observation hash, validator checks, inclusive requested dates, and calendar attribution. Missing, duplicate, failed, partial, invalid, or unattributed dates fail the gate; an explicitly attributed closed date remains a valid calendar attribution and does not claim a traded session.
- Duplicate/invalid candle keys are rejected and all candle fields are diffed. An `UNCHANGED` classification requires matching independent digests and the expected revision metadata. `REVISED` remains `INCONCLUSIVE`: inspection found no existing approved structured R1 reconciliation artifact contract. The workflow will not convert free text or a newly invented format into a pass. Governance must establish/reuse an accepted reconciliation contract before revised values can be accepted.

## Existing build and validation tooling

The repository build command is `npm run build`. The existing offline validator is `evidence/dhan-w17-e4/scripts/w17-validate.mjs`; it consumes saved observation and raw-capture files and does not make vendor requests. The capture utility does not add an on-wire build-identity field, change the daemon, or implement a new identity endpoint. The documented Dhan request builder is `buildDhanHistoricalRequestBody()` in `src/providers/dhan/dhan_historical_dto.ts`.

## Current disposition

No capture was run and no vendor request or qualification run was made. R1 remains OPEN and W-17 remains `NOT_VENDOR_QUALIFIED`. Actual operator evidence, independent acceptance, and any future build-identity contract require separate governed action.
