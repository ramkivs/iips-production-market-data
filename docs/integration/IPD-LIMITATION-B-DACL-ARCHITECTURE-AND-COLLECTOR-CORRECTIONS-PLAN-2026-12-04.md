# IPD Limitation B — DACL architecture, collector corrections, and authority plan

**Date:** 2026-12-04
**Workstream:** Snapshot-to-Live (single-user, locally hosted Windows application for personal use).
**Owner (Principal = Product Owner = Program Authority):** @ramkivs.
**IPD issue:** ramkivs/iips-production-market-data#254 · **IRR counterpart:** ramkivs/iips-review-recovered#690.
**Authoritative IPD `main` at authoring:** `204bca5c0513034507e35a3d1fafef22362f8502` (PR #258).
**Companion contract:** [`IPD-LIMITATION-B-C-CLOSURE-CONTRACT-2026-12-03.md`](IPD-LIMITATION-B-C-CLOSURE-CONTRACT-2026-12-03.md).
**Disposition source:** [`IIPS-W11-DEP1-CAPTURE-EVIDENCE-DISPOSITION-2026-11-13.md`](IIPS-W11-DEP1-CAPTURE-EVIDENCE-DISPOSITION-2026-11-13.md) §§5.2, 5.3, 8.

**This record closes nothing.** It (a) records operator-reported host findings, (b) formalizes three operator-verified collector corrections, and (c) assesses the architectural change needed to make the pipe DACL restrictive, with the contract/authority requirements that gate it. No Windows execution or verification is claimed here; the operator performs host verification locally.

## 1. Operator-reported host findings (2026-12-04) — NOT independently verified in this session

Capture ID `fad04d28-59e6-4997-9cfc-da24790c04f6`. The operator collected and verified these locally on the Windows host and supplied them as findings. They are recorded as operator-reported; this session did not run the collectors or read the host.

### Limitation B — peer authenticity: **NOT_CLOSED**

| Check | Result |
|---|---|
| singleServerInstance | PASS |
| owningProcessIsIpd | PASS |
| sameInteractiveUser | PASS |
| **daclRestrictsOtherPrincipals** | **FAIL** |
| **Overall** | **NOT_CLOSED** |

The operator reports the actual effective pipe DACL contains:

| Principal | Access |
|---|---|
| Everyone | Allow Read, Synchronize |
| NT AUTHORITY\ANONYMOUS LOGON | Allow Read, Synchronize |
| NT AUTHORITY\SYSTEM | Allow |
| BUILTIN\Administrators | Allow |
| Current interactive user | Allow |

The collector correctly counted the **Everyone** and **ANONYMOUS LOGON** Allow ACEs as offending and returned FAIL. This is the acceptance criteria working as designed — **not** a collector defect. B is not closed.

### Limitation C — build provenance (interim tier): **PASS**

| Field | Value |
|---|---|
| artifactDigestMatch | PASS |
| noPostStartModification | PASS |
| Overall | PASS |
| bindsRunningProcess | **false** |
| operatorAttested | true |
| cryptographicAttestation | false |

The operator reports PID 21388, running checkout commit `b0052e7ce1f1b484c637822eb660f06bd6e963d1` (the merge of PR #257, a confirmed ancestor of `main`), matching build and recomputed artifact digests, and 221 emitted files. The B and C records carry matching capture IDs.

**This is the interim operator-attested artifact-provenance PASS, not full running-process binding.** `bindsRunningProcess: false` stands; it binds on-disk compiled artifacts, not the executing process, and is not the on-wire `ipdBuildOnWire` value.

## 2. Root cause of B's DACL FAIL (structural, confirmed in source)

- `src/ipc/endpoint.ts` binds the Windows named pipe through Node/libuv `net.Server.listen(pipePath)`. libuv's `pipe_alloc_accept` (libuv `src/win/pipe.c`) calls `CreateNamedPipeW(..., PIPE_UNLIMITED_INSTANCES, ..., NULL)` — **NULL security attributes** — so the creating process token's **default DACL** applies. The application does not supply a security descriptor and cannot narrow it through any supported Node/libuv API.
- The endpoint descriptor honestly reports this: `enforcedByApplication: false`, `platformDefault: 'named-pipe default DACL (libuv binds with NULL security attributes)'`, and lists `effective DACL/SDDL contents` under `notVerifiableHere`. `tests/g3_no_network_listener.test.ts` pins `enforcedByApplication === false`.
- On the operator's host the inherited default DACL grants **Everyone** and **ANONYMOUS LOGON** Read/Synchronize. That is a permissive local-peer surface and fails disposition §5.2 check (d).
- libuv creates the pipe with `WRITE_DAC` in the access mask and creates **multiple pending instances** (and recreates instances as connections are accepted), each with NULL security attributes. Any DACL remedy must therefore cover **every instance the server creates**, not just the first.

## 3. The three collector corrections formalized in this pass (safe, no wire change)

The operator made and verified these corrections on Windows; this pass formalizes them in the repository and pins them with a Node regression test (`tests/limitation_bc_collector_corrections.test.ts`). They change collector robustness/correctness, **not** the acceptance criteria, and do **not** change the B/C outcomes above.

| # | Collector | Correction | Why |
|---|---|---|---|
| 1 | B | Retrieve the pipe ACL via the one-parameter `[System.IO.Pipes.PipesAclExtensions]::GetAccessControl($client)` static extension API (replaces the two-parameter `GetAccessControl(AccessControlSections)` instance overload). | The two-parameter instance overload is not reliable across PowerShell/.NET versions; the one-parameter extension returns the full `PipeSecurity`. |
| 2 | C | Handle CIM `CreationDate` as a `[DateTime]` (only legacy DMTF strings use `ManagementDateTimeConverter`); normalize process start to **UTC** and compare against file `LastWriteTimeUtc`. | `Get-CimInstance` already returns a `DateTime`; the previous local-time comparison could mis-order across timezone/DST boundaries. A `startTimeUtc` ISO field is added for review. |
| 3 | C | Derive the checkout root from the **entrypoint.js argument** path (regex anchored after a quote/whitespace, not crossing a quote, ending in the marker), stripping the `\dist\src\ipc\entrypoint.js` suffix — not from the raw command-line prefix. | The raw prefix also contains the quoted Node executable path; the old parse could include it and compute the wrong root. |

**Guard added:** the B collector now carries an explicit "DO NOT WEAKEN" comment on the DACL allow-list. Everyone (`S-1-1-0`) and ANONYMOUS LOGON (`S-1-5-7`) are deliberately excluded and must never be added; the regression test asserts their absence. Closing B requires a **restrictive pipe DACL**, not a looser check.

**Verification here (Linux sandbox, no PowerShell runtime):** the corrections are pinned by static + logic checks (6 tests pass); the root-parsing regex was validated against four realistic command-line forms (quoted/unquoted Node exe, spaced checkout root, `cmd /d /s /c` wrapper). The collectors themselves were **not** executed here; the operator re-runs them on the host.

## 4. Architectural assessment — creating the pipe with an explicit restrictive DACL

**Goal:** the named pipe's effective DACL grants access only to the current interactive user, SYSTEM, and Administrators — no Everyone, no ANONYMOUS LOGON, no other non-administrative principal — for **every** pipe instance, enforced by the application.

**There is no supported Node/libuv API to pass a security descriptor to `net.Server.listen`.** The realistic options:

### Option A — post-bind DACL hardening (`SetSecurityInfo` on the pipe handle)
- libuv creates the pipe with `WRITE_DAC`, so the creating process may modify the DACL. After bind, a native call (`SetKernelObjectSecurity`/`SetSecurityInfo`) could replace the DACL with a restrictive one.
- **Problems:** (1) Node does not expose the native pipe HANDLE; requires a N-API addon/FFI. (2) A **race window** exists between `CreateNamedPipeW` (permissive default DACL) and hardening. (3) libuv creates **multiple instances and recreates them on accept**, each with NULL SA — hardening one instance does not cover the others. **Not robust** as a standalone remedy.

### Option B — native creation with explicit `SECURITY_ATTRIBUTES` (recommended for correctness)
- A Windows N-API addon creates each pipe instance via `CreateNamedPipeW` with a `SECURITY_ATTRIBUTES` carrying a restrictive DACL, and integrates the HANDLE with libuv/IOCP (e.g. `uv_pipe_open` on Windows accepts a HANDLE). This yields a restrictive DACL **at creation**, with no race window, for every instance.
- **Cost:** significant native code, Windows SDK/node-gyp toolchain, and duplication/replacement of libuv's accept-instance logic; higher maintenance and review burden. This is a genuine architectural change to the endpoint transport.

### Option C — restrict the process token default DACL before bind
- `SetTokenInformation(TokenDefaultDacl)` so NULL-SA objects inherit a restrictive default DACL.
- **Problems:** affects **all** NULL-SA kernel objects the process creates (SQLite file/journal objects, sync objects), not just the pipe; broad side effects; requires native code. Risky for the persistence path.

### Option D — accept the permissive DACL by governance decision — **excluded by constraint**
- The disposition §5.1 option 1 permits accepting a limitation for single-user use, but the standing instruction here is **do not weaken the DACL acceptance criteria or whitelist Everyone/Anonymous Logon**. Accepting the permissive DACL would defeat check (d). **Not permitted.** B stays NOT_CLOSED until the DACL is actually restrictive.

**Assessment:** a correct, application-enforced restrictive DACL requires native Windows code (Option B preferred; Option A is fragile due to multi-instance recreation and the race window; Option C is broad). None is a trivial or wire-neutral edit. All change the endpoint's security posture and the descriptor's honesty claims.

## 5. Contract and authority requirements BEFORE implementing the DACL change

1. **Endpoint security contract revision.** The change flips `windowsPipeDescriptor.enforcedByApplication` from the literal `false` to an enforced posture and rewrites `platformDefault`/`notVerifiableHere`/`gate4EvidenceItems`. This is the endpoint contract cited in `src/ipc/endpoint.ts` (act §4.2 item 12; contract v1 T-1; C1; T-F) and the Gate 4 evidence items (V-1…V-4, Q9). A contract revision requires an **explicit, recorded Program Authority acceptance before it is effective** (disposition V-1/V-4); it cannot be self-granted under the standing grant.
2. **Pinning test update is part of the authorized change.** `tests/g3_no_network_listener.test.ts` asserts `enforcedByApplication === false` and `platformDefault` matching `/default DACL/`. It must be updated **within** the same authorized contract revision, never ahead of it.
3. **OC-6 / C6 unchanged.** The DACL change adds no owner/binding/endpoint/build identifier to the IPC wire; the descriptor remains in-process/host evidence. Owner-binding-on-wire (disposition limitation 1) stays out of scope.
4. **No weakened safeguards.** The restrictive DACL is a strengthened safeguard, but the standing grant still requires recorded authority for the contract revision and prohibits unverified success claims. The collector's check (d) and allow-list must remain unchanged (Everyone/Anonymous never whitelisted).
5. **Native-code governance.** Option B/C introduce a native Windows dependency; the build/toolchain, review, and supply-chain implications need explicit acceptance as part of the same decision.
6. **Evidence before closure.** Even after implementation, B closes only when a host run shows all four checks PASS (including `daclRestrictsOtherPrincipals`), a reviewer reads the sanitized record, and the owner records the disposition. Implementation alone is not closure.

**Authority decision required from the Principal:** choose the DACL approach (recommend Option B), accept the endpoint contract revision + pinning-test update + native dependency, and record it. Only then may the implementation proceed. Until that decision, **no DACL code change is made** and B remains NOT_CLOSED.

## 6. Limitation C — interim vs full distinction (preserved)

- The operator-reported C **PASS is the interim tier**: `artifactDigestMatch` + `noPostStartModification`, `operatorAttested: true`, `bindsRunningProcess: false`. It binds on-disk compiled artifacts to the recorded commit, **not** the running process.
- **Full running-process binding** (the on-wire `ipdBuildOnWire` read operation) remains a **gated contract minor version** requiring recorded PA acceptance (disposition §5.3, V-1/V-4). It is not implemented and not implied by the interim PASS.
- C closure (interim) still requires reviewer sight of both sanitized records and an owner disposition accepting the interim artifact binding (or authorizing the full tier). The interim PASS is evidence toward that decision, not the decision itself.

## 7. Cross-repository status

- IRR #690 owns the W10 62-input authorisation/qualification work; IPD owns B and C (#254). B/C closure does **not** authorize W11 actual execution, which remains gated on IRR W10 sufficiency. **No W11 execution is authorized here.**
- IRR consumes the B/C records per the companion contract §7 (operator-attested; never relabelled as cryptographic attestation or on-wire build identity; bound to the same capture id/revision).

## 8. Next executable step

**Immediate (operator, Windows host):** re-run the two formalized collectors against the running IPD IPC pipe/process in the same interactive session as a capture, to confirm the formalized corrections reproduce the findings (B NOT_CLOSED on the permissive DACL; C interim PASS). Publish only the sanitized JSON.

```powershell
cd H:\IIPS\iips-production-market-data
git pull origin main
npm.cmd run build:tsc        # stamps dist\build-identity.json
cd .\operator-scripts
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Collect-IipsPeerAuthenticityEvidence.ps1 `
  -PipeName 'iips-user-portfolio-v1' -IpdRoot 'H:\IIPS\iips-production-market-data' `
  -CaptureId '<capture-id>' -OutDir 'G:\IIPS-Evidence\limitation-b-c\<capture-id>'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Collect-IipsBuildProvenanceEvidence.ps1 `
  -IpdRoot 'H:\IIPS\iips-production-market-data' `
  -CaptureId '<capture-id>' -OutDir 'G:\IIPS-Evidence\limitation-b-c\<capture-id>'
```

**Gating decision (Principal):** choose and record the DACL architecture/authority decision (§5). Until then B cannot close. After the decision, the DACL implementation proceeds under that authority, followed by host re-verification that check (d) becomes PASS.

## 9. Non-closure statement

**Neither B nor C is closed by this record or its PR.** B is NOT_CLOSED (permissive default DACL; the restrictive-DACL architectural change is assessed but not implemented, pending authority). C is an operator-reported interim artifact-provenance PASS, not full running-process binding, and still awaits reviewer sight and an owner disposition. No Windows execution, verification, or publication confirmation is fabricated. No W11 execution is authorized.

> **Superseded for the declared deployment only (2026-12-04):** the Principal recorded the §5 authority decision as a risk acceptance and closed B and C by deployment-scoped acceptance (§10). The historical non-closure statement above is preserved.

## 10. Addendum (2026-12-04) — Principal decision recorded; §5 authority gate resolved by risk acceptance

The Principal (sole Principal / Product Owner / Program Authority / Administrator) issued an explicit directive on 2026-12-04 accepting the residual risks and closing both limitations for the declared deployment (single-user, local, non-production, exclusively the Principal's current Windows laptop). **Primary record:** [`IPD-LIMITATION-B-C-PRINCIPAL-RISK-ACCEPTANCE-AND-CLOSURE-2026-12-04.md`](IPD-LIMITATION-B-C-PRINCIPAL-RISK-ACCEPTANCE-AND-CLOSURE-2026-12-04.md); **contract amendment:** companion contract §12.

### 10.1 New operator-reported capture (preserved unaltered)

Capture `42166240-1fbc-4719-beed-4e170ac6a8a6` (operator-held at `G:\IIPS-Evidence\limitation-b-c\42166240-1fbc-4719-beed-4e170ac6a8a6`; not independently verified in this session):

- **B: NOT_CLOSED.** `singleServerInstance`, `owningProcessIsIpd`, `sameInteractiveUser` PASS; **`daclRestrictsOtherPrincipals` FAIL** — two allow ACEs for other non-admin principals. Evidence SHA-256 (operator-reported): `65D517865847A1DFDCAB22211674F832BBC92373343E52F69E6D168036F85A1E`. The collector correctly failed check (d); criteria and allow-list unchanged.
- **C: PASS — INTERIM.** `artifactDigestMatch` PASS, `noPostStartModification` PASS, 221 files, `bindsRunningProcess: false`, operator-attested, not cryptographic. Evidence SHA-256 (operator-reported): `A9EE19D767AAF353553EBF234C6F4DDF8DE58C82AC218D30E808BB9794244573`. `buildIdentityCommit 204bca5c0513034507e35a3d1fafef22362f8502` vs `observedCommit 3a8fb107da5753ec8f5e933372a593ef28290554`; PR #259 changed zero `src/` files (GitHub compare `204bca5...3a8fb10` → 5 files, `src_files: []`), so the compiled IPC output is byte-identical and the alignment limitation is accepted. No rebuild required.
- Preserved observation: the operator reported B exit 0, but the merged collector exits 3 on NOT_CLOSED; host-record reconciliation remains open and does not affect the preserved results.

### 10.2 Resolution of the §5 authority gate (narrow supersession)

The §5 gating decision ("choose the DACL approach … only then may the implementation proceed") is **resolved by Principal risk acceptance, not by authorizing the DACL implementation**. For the declared deployment the Principal explicitly determined that native Windows pipe creation, explicit restrictive `SECURITY_ATTRIBUTES`, production-grade restrictive-DACL engineering, endpoint contract redesign solely for the generic DACL requirement, and corresponding pinning-test changes solely for that purpose are **not** prerequisites for closure.

Accordingly, §4 "Option D — excluded by constraint" is superseded **for the declared deployment only**: that exclusion conflated accepting residual risk with weakening check (d). The Principal's pathway accepts the residual risk **while preserving the technical FAIL** and **without** weakening the criteria, the allow-list, or the DO-NOT-WEAKEN guard. The no-weakening constraint (never whitelist Everyone `S-1-1-0` / ANONYMOUS LOGON `S-1-5-7`) remains in force everywhere.

**Option B remains the required path for any expanded deployment.** For any future multi-user, shared-host, or production deployment, §5's contract/authority prerequisites (endpoint contract revision under recorded PA acceptance, coordinated `tests/g3_no_network_listener.test.ts` update within that revision, native-toolchain/supply-chain acceptance) and §6's evidence-before-closure rule apply in full, and B closes only on a host run with all four checks PASS. This acceptance does not carry over.

### 10.3 Recorded dispositions (exact)

- **`B ACCEPTED AND CLOSED — LOCAL SINGLE-USER NON-PRODUCTION SCOPE`**
- **`C ACCEPTED AND CLOSED — INTERIM ARTIFACT PROVENANCE — LOCAL SINGLE-USER NON-PRODUCTION SCOPE`**

C's assurance boundary is preserved exactly: operator-attested artifact provenance; not cryptographic attestation; not full running-process binding; `bindsRunningProcess: false`; not `ipdBuildOnWire`. The gated full tier (§6 of this plan; contract §6.3) remains proposed and gated, not implemented, and is not a prerequisite for this closure.

### 10.4 Non-effects

No endpoint, collector, pinning-test, or `package.json` change; no rebuild, service restart, migration, or re-import; **no W11 execution authorized** (W11 prerequisites and IRR #690 W10 sufficiency unchanged, IRR-owned); OC-6 / C6 and owner-binding-on-wire (limitation 1) unchanged. Issue #254 is closed with the acceptance record; the closure comment carries the merge commit and PR reference.
