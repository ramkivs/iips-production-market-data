# W-17 R1 — experimental daemon JS snapshot binding

**OPTIONAL EXPERIMENT / SYNTHETICALLY TESTED.** For the owner's single-user, local non-production scope, this snapshot is not an R1 prerequisite. This offline work does not authorize deployment, daemon restart, credential use, vendor requests or qualification. R1, R2-V, R2-I and broader C10 remain open; overall `NOT_VENDOR_QUALIFIED`. The original Attempt 3 remains consumed and must not be repeated. Existing process and historical evidence are not altered.

## Problem and scope

`dist/build-identity.json` is a build artifact with `onWire: false`. Rehashing files on disk, comparing the current checkout, or finding a stable PID cannot prove which bytes Node loaded. A startup-time disk digest alone has the same defect: the disk can change between verification and module loading. R1 uses PID/start-time checkpoints for the narrower question of process continuity; the snapshot below is optional and is not needed to establish that narrower observation.

The experimental bootstrap is opt-in; the ordinary launcher and default daemon behavior are not changed. `scripts/w17-verified-daemon-bootstrap.mjs`:

1. Rejects command arguments, Node runtime flags and `NODE_OPTIONS`; requires Node's synchronous module hooks (`node:module.registerHooks`, available in Node 22.15 and later). Unsupported runtimes fail startup. The hooks are experimental and require review against the exact deployment runtime. The bootstrap does not read or print any credential.
2. Requires the existing `iips.ipd.build-identity/v1` artifact to describe a clean, available source commit and a non-empty `dist/src/**/*.js` digest. It rejects missing, dirty, malformed, mismatched or symlinked in-scope trees.
3. Reads the emitted JS bytes into an in-memory snapshot and recomputes the existing aggregate digest. Synchronous resolution and loading hooks supply captured bytes for lexically in-scope `.js` file URLs and relative/absolute path imports; a new or query-qualified in-scope module fails closed rather than being read from disk. Resolution does not rely on a later filesystem symlink or the file remaining present. Synthetic tests alter, remove and (where supported) replace a file with a symlink after snapshot and verify the captured bytes load.
4. Before importing the daemon, installs a frozen, non-replaceable process-instance declaration with source commit, snapshot digest/count, randomly generated instance ID, PID and capture time. After existing bearer authentication and loopback checking, the new Dhan HTTP diagnostic `GET /v1/diagnostics/build-identity` returns an allow-listed declaration or `503 BUILD_IDENTITY_UNAVAILABLE`. It has no vendor or credential access and refuses query parameters. Existing clients and the ordinary launcher do not opt into this bootstrap.

The existing build record stays `onWire: false`. This proposed Dhan local HTTP diagnostic is **not** the separately governed IPC `ipdBuildOnWire` operation or an amendment to its contract. Its availability must not be confused with acceptance of an IPC contract or W-17 qualification.

## Assurance and trust boundaries

The snapshot binds **the lexically in-scope JS bytes supplied by this trusted bootstrap's Node module hooks** to a frozen process-instance declaration and the stamped aggregate digest. It is not a cryptographic remote attestation. It assumes a trustworthy local operator, OS, Node runtime, bootstrap code and build-stamping process. The build stamp is not a signature, and the local HTTP response is self-reported; it must be read through the existing authenticated local transport and independently correlated to the listener's PID/start time. The design does not prove that an untrusted host, malicious bootstrap, injected preloaded code or same-process attacker is honest.

The digest does **not** cover Node itself, `node_modules`, native libraries, non-JS files, environment, calendar bytes, provider configuration, capture-writer state, vendor identity, or HTTP wire bytes. Dynamic imports outside `dist/src/**/*.js`, bare-package aliases resolved outside that lexical tree, `data:` URLs, generated code and code loaded outside Node's intercepted module paths are also outside scope. A stable instance ID is not proof that a memory snapshot or dependency cannot be tampered with. No claim is made about those boundaries. Deployment additionally requires a reviewed build with a clean source identity; do not discard the operator's existing dirty work or infer that a checkout is clean.

## R1 uses process continuity, not this experiment

`compareDaemonSnapshotEvidence` remains an optional pure comparator for snapshot declarations, listener PID/start time and a clean local build. It returns `authorizesVendorCapture: false`; it neither authorizes a request nor proves host integrity. The R1 executor does not call this diagnostic: it checks the listener PID and start time before and after each read and records any local disk build result separately, without treating either as proof of loaded code. See [`R1-CAPTURE.md`](../../evidence/dhan-w17-e4/R1-CAPTURE.md).

The local build verifier reports a dirty working tree as unverified rather than returning `ok: true` with an error. That result is useful disk evidence but is not a prerequisite for R1's same-process test. An owner considering the optional snapshot should understand the trust boundaries above; there is no external committee requirement for this personal non-production scope. Neither use of the snapshot nor this offline implementation authorizes a vendor request. A `REVISED` result still needs actual independent reconciliation of changed values before it can pass.

## Offline verification

The new synthetic tests exercise stamp mismatch/dirty/missing failures, module snapshot loading and disk mutation, missing modules, immutable instance declaration, process/build mismatch, dirty-worktree refusal, and the diagnostic's authentication/loopback/no-query behavior without binding a network socket or using credentials. Synthetic subprocess environments are restricted to ordinary OS variables; no daemon or vendor is contacted. TypeScript was checked without emitting into the runtime `dist/` directory. No Windows deployment or real-process qualification has been verified.
