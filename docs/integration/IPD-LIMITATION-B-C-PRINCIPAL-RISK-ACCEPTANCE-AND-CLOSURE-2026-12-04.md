# IPD Limitation B and Limitation C — Principal risk acceptance and deployment-scoped closure record

**Date:** 2026-12-04 (UTC)
**Workstream:** IIPS Snapshot-to-Live
**Authority:** Sole Principal / Product Owner / Program Authority / Administrator — @ramkivs
**IPD issue:** ramkivs/iips-production-market-data#254
**IRR counterpart:** ramkivs/iips-review-recovered#690 (W10 62-input authorisation gap; IRR-owned; **unchanged by this record**)
**Companion contract:** [`IPD-LIMITATION-B-C-CLOSURE-CONTRACT-2026-12-03.md`](IPD-LIMITATION-B-C-CLOSURE-CONTRACT-2026-12-03.md) (§12 is the amendment that permits this closure pathway)
**Architecture plan:** [`IPD-LIMITATION-B-DACL-ARCHITECTURE-AND-COLLECTOR-CORRECTIONS-PLAN-2026-12-04.md`](IPD-LIMITATION-B-DACL-ARCHITECTURE-AND-COLLECTOR-CORRECTIONS-PLAN-2026-12-04.md) (§10 addendum records the resolution of its §5 authority gate)
**Evidence publication layout:** [`evidence/limitation-b-c/README.md`](../../evidence/limitation-b-c/README.md)

This record **is** the Principal's explicit owner disposition for Limitations B and C. It closes both limitations **by documented, deployment-scoped Principal risk acceptance**, at the assurance levels actually evidenced. It does **not** manufacture a technical PASS, does **not** alter collector acceptance logic, and does **not** weaken any safeguard. The actual technical test results are preserved unaltered below and are permanently distinguished from the accepted residual-risk dispositions.

## 1. Declared deployment model (the scope of this acceptance)

The Principal declares the authoritative deployment model, verbatim:

- Single-user personal application.
- Local, non-production deployment.
- Hosted exclusively on my current Windows laptop.
- No shared-host or multi-user deployment.
- No production deployment.
- No external authority or additional approval is required for my risk-acceptance decisions.

**Scope guard.** Every acceptance in this record applies **only** to that declared deployment model. It is **void** for any multi-user, shared-host, or production deployment, and for any host other than the Principal's current Windows laptop. Any change to the deployment model re-opens the generic technical closure requirements of contract §6 in full (including application-enforced restrictive-DACL engineering for B, and full running-process binding for C if stronger assurance is required). Neither acceptance is silently expanded beyond the declared model.

## 2. Principal authority and supersession

The Principal is the sole owner, Product Owner, Program Authority, administrator, and Principal for IIPS, and explicitly exercises that authority to accept the residual risks and assurance limitations recorded here. No external authority or additional approval is required.

This directive **supersedes, for the declared deployment only**:

- the architecture plan §4 "Option D — accept the permissive DACL by governance decision — excluded by constraint" posture, and
- the architecture plan §5 gating decision ("choose the DACL approach … only then may the implementation proceed"), and
- the contract §10 outstanding owner-disposition items for B and C.

The supersession is **narrow and explicit**. The standing no-weakening constraint remains in force everywhere and at all times: the DACL acceptance criteria are **not** weakened, Everyone (`S-1-1-0`) and ANONYMOUS LOGON (`S-1-5-7`) are **never** whitelisted, the collector's check (d) and allow-list are **unchanged**, and the recorded technical FAIL stands. This closure pathway is **acceptance of residual risk with the technical failure preserved**, which is distinct from defeating or relaxing check (d). The plan §4 Option D exclusion conflated those two things; the Principal's directive separates them and authorizes only the former.

In this sole-authority deployment the Principal is both reviewer and owner. The Principal's directive quotes the sanitized check results and the evidence SHA-256 hashes; that constitutes the Principal's own reviewer sight of the sanitized findings **and** the owner disposition. No separate external reviewer exists or is required for this deployment.

## 3. Limitation B — peer authenticity

### 3.1 Actual Windows evidence (operator-reported; preserved unaltered)

- **Capture ID:** `42166240-1fbc-4719-beed-4e170ac6a8a6`
- **Evidence location (operator-held):** `G:\IIPS-Evidence\limitation-b-c\42166240-1fbc-4719-beed-4e170ac6a8a6`
- **Evidence SHA-256 (operator-reported):** `65D517865847A1DFDCAB22211674F832BBC92373343E52F69E6D168036F85A1E`

| Check | Result |
|---|---|
| singleServerInstance | PASS |
| owningProcessIsIpd | PASS |
| sameInteractiveUser | PASS |
| **daclRestrictsOtherPrincipals** | **FAIL** |
| **Overall (technical)** | **NOT_CLOSED** |

**DACL failure detail (preserved):** the effective pipe DACL contains **two allow ACEs for other non-admin principals**. The offending principal identities are recorded in the operator-held sanitized `peer-authenticity-evidence.json` for this capture; per the publication-scope rule they are not reproduced in this repository record (pass/fail per item and non-identifying counts only; never endpoint names, paths, or SIDs). The count (two) and class (other non-admin principals) are preserved exactly as reported.

`operatorAttested: true`, `cryptographicAttestation: false`.

**The technical result remains `NOT_CLOSED`.** The collector correctly failed check (d). Nothing in this record changes that result, the collector source, the allow-list, or the acceptance criteria.

### 3.2 Principal decision (verbatim)

> **I ACCEPT the residual local IPC exposure represented by the two additional allow ACEs for this declared deployment.**

The Principal directs that B be accepted and closed through an explicit, documented, deployment-scoped Principal risk acceptance.

The following are **NOT** prerequisites for closure in this deployment (verbatim):

- Native Windows pipe creation.
- Explicit restrictive SECURITY_ATTRIBUTES implementation.
- Production-grade restrictive-DACL engineering.
- Endpoint security contract redesign solely to satisfy the generic restrictive-DACL requirement.
- Corresponding pinning-test changes solely for that purpose.

### 3.3 Residual risk accepted, and its precise scope

The residual risk is that the local IPC named-pipe endpoint is accessible to the two additional non-administrative principals granted Allow ACEs by the inherited platform-default DACL (libuv binds with NULL security attributes; see plan §2). In the declared single-user, local, non-production deployment on the Principal's own laptop, the practical exposure is limited to code already running as those principals on that same machine. The Principal accepts that exposure **for this deployment only**.

**Retained requirement (verbatim intent):** restrictive-DACL enforcement remains a requirement for **any future multi-user, shared-host, or production deployment**. For any such deployment, contract §6.1 applies in full and the architecture plan §5 authority/contract prerequisites (Option B native creation with explicit `SECURITY_ATTRIBUTES`, or an equivalent application-enforced restrictive DACL, plus the endpoint contract revision and coordinated pinning-test update) must be satisfied before B can close. This acceptance does not carry over.

### 3.4 Required disposition (exact)

**`B ACCEPTED AND CLOSED — LOCAL SINGLE-USER NON-PRODUCTION SCOPE`**

### 3.5 Preserved observation (not resolved by this directive)

The operator reported exit code 0 for the B collector on this capture, but the merged collector exits **3** on `NOT_CLOSED` (`if ($allPass) { exit 0 } else { exit 3 }`). This exit-code/reporting inconsistency is preserved as an open host-record reconciliation item. It does not affect the preserved check results (three PASS, one FAIL, overall NOT_CLOSED) or this acceptance, and no collector code change is made.

## 4. Limitation C — build provenance (interim artifact provenance)

### 4.1 Actual Windows evidence (operator-reported; preserved unaltered)

- **Capture ID:** `42166240-1fbc-4719-beed-4e170ac6a8a6`
- **Evidence location (operator-held):** `G:\IIPS-Evidence\limitation-b-c\42166240-1fbc-4719-beed-4e170ac6a8a6`
- **Evidence SHA-256 (operator-reported):** `A9EE19D767AAF353553EBF234C6F4DDF8DE58C82AC218D30E808BB9794244573`

| Check / field | Result |
|---|---|
| artifactDigestMatch | PASS |
| noPostStartModification | PASS |
| File count | 221 |
| bindsRunningProcess | **false** |
| **Overall (technical)** | **PASS — INTERIM** |

`operatorAttested: true`, `cryptographicAttestation: false`.

**Commit identifiers (both preserved):**

- Running checkout `observedCommit`: `3a8fb107da5753ec8f5e933372a593ef28290554`
- `buildIdentityCommit`: `204bca5c0513034507e35a3d1fafef22362f8502`

### 4.2 Verified commit relationship (the justification for accepting the alignment limitation)

PR #259 merged as `3a8fb10` (parents `204bca5`, `c814ad0`). The comparison `204bca5...3a8fb10` was re-verified read-only via the GitHub API in this session:

- `status: ahead`, `ahead_by: 2`, `behind_by: 0`
- changed files: exactly the five PR #259 paths —
  `docs/integration/IPD-LIMITATION-B-C-CLOSURE-CONTRACT-2026-12-03.md`,
  `docs/integration/IPD-LIMITATION-B-DACL-ARCHITECTURE-AND-COLLECTOR-CORRECTIONS-PLAN-2026-12-04.md`,
  `operator-scripts/Collect-IipsPeerAuthenticityEvidence.ps1`,
  `operator-scripts/Collect-IipsBuildProvenanceEvidence.ps1`,
  `tests/limitation_bc_collector_corrections.test.ts`
- **`src/` changes: none** (`src_files: []`).

Therefore the compiled IPC server output (`dist/src/**/*.js`, the digest scope) is **byte-identical** between `204bca5` and `3a8fb10`. The checkout advanced to the merged commit after the build without a rebuild; the on-disk artifacts the running process executes are unchanged. The commit-identity mismatch is a provenance-record alignment limitation, **not** evidence of a stale or different server build.

### 4.3 Principal decision (verbatim)

> **I ACCEPT the C interim artifact-provenance evidence for this local, single-user, non-production deployment.**

> I explicitly accept the recorded commit alignment limitation because the intervening PR #259 changed no compiled application source and the compiled IPC server output is byte-identical.

A rebuild solely to align the build identity commit with the merged checkout commit is **not required**.

### 4.4 Assurance boundary (preserved exactly; never relabelled)

- Operator-attested artifact provenance.
- **Not** cryptographic attestation (`cryptographicAttestation: false`).
- **Not** full running-process binding.
- `bindsRunningProcess: false`.
- **Not** `ipdBuildOnWire`.

The matching digests establish on-disk artifact binding to the recorded build (`204bca5`); they are **not** represented as proof that the running process was built from the merged commit `3a8fb10`, and they are not running-process binding or an on-wire build identity. C is closed **at the accepted interim assurance level**, with this boundary intact.

### 4.5 Required disposition (exact)

**`C ACCEPTED AND CLOSED — INTERIM ARTIFACT PROVENANCE — LOCAL SINGLE-USER NON-PRODUCTION SCOPE`**

### 4.6 No stronger-assurance work required

No rebuild, service restart, or on-wire implementation is required merely to obtain a stronger assurance label. The gated full tier (contract §6.3: recorded PA contract minor-version acceptance V-1/V-4, a parameterless build read operation, IRR `ipdBuildOnWire`) remains **proposed and gated**, not implemented, and is **not** a prerequisite for this closure. It becomes mandatory only if a future deployment scope requires full running-process binding.

## 5. Publication and reviewer-sight tier for this deployment

- The authoritative evidence tier is the **operator-held host evidence** under `G:\IIPS-Evidence\limitation-b-c\42166240-1fbc-4719-beed-4e170ac6a8a6\`, identified by capture ID and the SHA-256 hashes above. Contract §6.2 already permits publication via "host evidence file"; that tier is satisfied operator-side. The sanitized findings are transcribed into this repository governance record and the issue closure record.
- The exact owner-bound capture (`LOCAL-ONLY-DO-NOT-PUBLISH`) is **never** published, requested, uploaded, or committed. Only sanitized pass/fail findings and non-identifying counts appear here.
- Arena cannot access the Windows host, its services, its database, or the `G:` evidence volume. The check results and SHA-256 hashes above are **operator-reported**; Arena did not independently hash the host files. Arena's own verification was read-only and repository-side (the PR #259 merge facts and the zero-`src/` comparison via the GitHub API).
- Reviewer sight and owner disposition are constituted by the Principal's directive itself (§2), in the sole-authority deployment model.

## 6. Traceability

| Item | Reference |
|---|---|
| Capture (both B and C) | `42166240-1fbc-4719-beed-4e170ac6a8a6` |
| B evidence SHA-256 (operator-reported) | `65D517865847A1DFDCAB22211674F832BBC92373343E52F69E6D168036F85A1E` |
| C evidence SHA-256 (operator-reported) | `A9EE19D767AAF353553EBF234C6F4DDF8DE58C82AC218D30E808BB9794244573` |
| B technical result | NOT_CLOSED (daclRestrictsOtherPrincipals FAIL; two allow ACEs, other non-admin principals) |
| C technical result | PASS — INTERIM (bindsRunningProcess: false; 221 files) |
| buildIdentityCommit | `204bca5c0513034507e35a3d1fafef22362f8502` |
| observedCommit | `3a8fb107da5753ec8f5e933372a593ef28290554` |
| Zero-`src/` justification | GitHub compare `204bca5...3a8fb10` → 5 files, `src_files: []` |
| Contract amendment | contract §12 (this pass) |
| Plan authority-gate resolution | plan §10 addendum (this pass) |
| Evidence layout closure entries | `evidence/limitation-b-c/README.md` (this pass) |
| Issue closure | ramkivs/iips-production-market-data#254 — closure comment carries the merge commit and PR reference for this record |

## 7. Non-effects (explicit)

This record and its repository change:

- make **no** endpoint implementation change (`src/ipc/endpoint.ts` untouched; `enforcedByApplication: false` and `platformDefault` unchanged);
- make **no** collector change (both `.ps1` files, the allow-list, check (d), and the DO-NOT-WEAKEN guard untouched);
- make **no** pinning-test change (`tests/g3_no_network_listener.test.ts`, `tests/limitation_bc_collector_corrections.test.ts` untouched);
- make **no** `package.json` change;
- perform **no** rebuild, **no** service restart, **no** migration, **no** re-import;
- **do not authorize W11 execution** — W11 remains gated on its runbook prerequisites and IRR #690 W10 sufficiency, both unchanged;
- leave IRR #690 and the 62-input W10 work entirely IRR-owned and unchanged;
- leave OC-6 / L-IPC-1 C6 unchanged (no owner/binding/endpoint/build identifier crosses the IPC wire);
- leave owner-binding-on-wire (disposition limitation 1) out of scope and untouched.

## 8. Final statuses

| Limitation | Status |
|---|---|
| **B** | **ACCEPTED AND CLOSED — LOCAL SINGLE-USER NON-PRODUCTION SCOPE** |
| **C** | **ACCEPTED AND CLOSED — INTERIM ARTIFACT PROVENANCE — LOCAL SINGLE-USER NON-PRODUCTION SCOPE** |

Both limitations are closed by explicit Principal risk acceptance at the evidenced assurance levels, scoped to the declared deployment. The technical test results (B NOT_CLOSED; C PASS — INTERIM) are preserved unaltered and are permanently distinguished from these accepted residual-risk dispositions.
