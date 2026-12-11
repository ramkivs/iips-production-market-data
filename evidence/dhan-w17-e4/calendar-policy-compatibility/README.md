# Quote-policy consumer compatibility and review preparation

**HOLD — offline assessment, not independent review or activation authority.** Inventory is bounded to this repository and documentation; installed and external consumers are not inspected. Policy is opt-in and disabled by default. A subsequent local daemon opt-in is documented in [local setup](../calendar-policy-local-setup/README.md); nothing has been activated. There is no wire negotiation. A `DRAFT-NOT-ACTIVATED` filename is not a runtime guard. Do not deploy, restart, contact Dhan, enable a candidate or merge PR #295 on the basis of this note.

## Consumer inventory and compatibility

| Surface / consumer | What was inspected / demonstrated | Compatibility and required action |
|---|---|---|
| `/v1/freshness` + public `./dhan-server` `MarketDataTransportClient.getFreshness` / `validateDhanFreshnessStatus` | Synthetic matrix below uses real validators from old `fa446627c169443f536d74462ffcf11a525f51dd` and this branch; historical `../calendar-policy-review/review-probe.mjs` also exercises the old transport error. | Old producer → new validator accepts a legacy status; absence of extension is **not** proof of policy disabled. New disabled producer → old validator accepts fixture and discards mode. Enabled `RISK_TIME` → old validator rejects; old transport maps malformed status to `MALFORMED_RESPONSE`. Enabled `SESSION_TIME` → old validator may accept `GOOD` while dropping policy metadata. CAS-blocked `UNAVAILABLE` fixture preserves verdict but drops its reason. Do not relabel risk time as session time. Upgrade and qualify each installed client before enabled producer; check missing/unknown versions fail closed where policy assurance is required. |
| In-repo IRR boundary `src/server/market-data/dhanMarketDataRoute.ts`; `src/providers/market_data_route.ts` | Static inspection: quote route consumes quote envelope and maps quality to `CURRENT`/`STALE`/`UNAVAILABLE`, not `getFreshness`. `tests/irr_stage2_market_data_route.test.ts` is synthetic, not enabled-policy qualification. W24 handoff documents IRR package use, including supplementary freshness. | Quote verdict can change under policy or configured D01 threshold even when wire shape does not; quote envelope does not establish policy identity. Installed IRR revision, downstream decisions, use of supplementary freshness and handling of malformed responses are **unknown**; obtain owner inventory and representative tests. |
| `scripts/Collect-IipsStage2Evidence.ps1` | Static: reads scoped status verdict, four times and eligibility; historical D02 reads cache state. It does not retain mode, basis, version or policy assessment. | An evidence `GOOD` cannot distinguish policy-disabled from enabled or prove risk basis/coverage; `UNKNOWN` and partial collection are not approval. Review schema and evidence consumers and version any changes before relying on policy claims. |
| `scripts/Test-D18CapturePath.ps1` | Static: snapshots freshness body, prints cache state/verdict/calendar fields; cache `CURRENT` blocks optional quote mode unless forced. | Its capture diagnostic is not policy qualification. Frozen risk age can prolong `CURRENT`, affecting the preflight decision; the script contains a separately controlled mode capable of a vendor request. Do not execute it here. Review operator instructions and actual consumers. |
| `evidence/dhan-w17-e4/scripts/attempt3/Test-W17E4-DaemonCaptureConfig.ps1` | Static: reads `calendarMode` as the gate; other fields optional, and calendar snapshot/coverage not proven on cold cache. | Calendar attached ≠ policy attached, qualified, or covered. This diagnostic also has an explicitly vendor-requesting mode; do not execute it here. |
| `scripts/Invoke-W14LiveQuotes.ps1` | Static: evaluates quote envelope freshness; it is not a direct freshness-status reader. | Its current-success counts can change with verdicts and do not establish policy identity or vendor activity. Live script is out of scope. |
| Public `DhanBoundedCache` / `DhanMarketDataService` embedders | Source and offline cache tests: one-time ownership binds policy/calendar/thresholds for service lifetime, including after stop; setters and another binding reject; standalone cache remains configurable. | Existing applications reusing/reconfiguring a bound cache may now throw even with policy disabled. Subclass overrides are trusted, not sandboxed. Inventory programmatic embedders, qualify fresh-cache construction, persistence/restore and lifecycle; actual users unknown. |
| Other scripts, dashboards, services, exports and deployed IRR | Search is bounded, not a discovery of installed clients. | Owner must enumerate all consumers and pinned package/daemon versions, actual field projections, alerts and failure handling; no evidence of compatibility for unknown clients. |

D01 effective configured thresholds now propagate consistently through normalization/cache/restore/status **even without policy**; this is an independent behavior change. Default remains 900 seconds and STALE is usable up to twice the threshold; 600 was synthetic, not an approved default. D02 is intended unchanged. A quote may stay GOOD over a weekend when coverage is explicit; missing any intervening policy date fails closed; legitimate trades in the inclusive CAS block are rejected. These are accepted trade-offs, not proof of exchange schedule or product suitability.

## Reproducible offline matrix

`matrix.mjs` constructs synthetic timestamps and calls real old/current compiled status producers and validators. It has six scenarios, no sockets or credentials. It does not execute the PowerShell consumers, deployed IRR, old transport HTTP, or establish source/candidate qualification. The original historical probe demonstrates the old transport mapping and other pre-fix defects. Local run: matrix 6 scenarios PASS; the separate historical timestamp prototype test, whose data-URL loader was repaired for the real policy dependency, **9/9 PASS** on Node 22.22.3. That prototype is an offline thought experiment, not a runtime fix. Prior branch tests and user-reported Windows 148/148 are recorded in `../calendar-policy-review/README.md`.

User-reported Windows result: the isolated archive matrix at new commit `20f1df65c8f795c06b935bcf411d956b2ffa13ce` against old `fa446627c169443f536d74462ffcf11a525f51dd` passed all six scenarios. The previous attempt failed because the old object and current matrix file were absent; its final PASS was invalid because individual interactive commands continued after exceptions. The subsequent isolated run shown by the user produced all six results and PASS. The prototype separately passed 9/9 on Windows. These are user-reported outputs, not independently inspected logs, deployed consumer tests, or activation approval.

Example PowerShell 7: paste the **entire block at once**, from any checkout of this repository. It fetches the pinned Git objects and installs lockfile dependencies in a new temporary directory (GitHub and npm registry access needed); the matrix itself uses no sockets or credentials. No branch switch, daemon, vendor request, or worktree modification. It deliberately tests the pinned code commit, not a later PR head; verify and separately qualify any changes after it.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $expected = '20f1df65c8f795c06b935bcf411d956b2ffa13ce'
    $oldCommit = 'fa446627c169443f536d74462ffcf11a525f51dd'

    git cat-file -e "$expected^{commit}" 2>$null
    if ($LASTEXITCODE -ne 0) {
        git fetch origin $expected
        if ($LASTEXITCODE -ne 0) { throw 'Pinned code commit fetch failed' }
    }
    git cat-file -e "$expected^{commit}"
    if ($LASTEXITCODE -ne 0) { throw 'Pinned code commit is unavailable' }
    git cat-file -e "$oldCommit^{commit}" 2>$null
    if ($LASTEXITCODE -ne 0) {
        git fetch origin $oldCommit
        if ($LASTEXITCODE -ne 0) { throw 'Old commit fetch failed' }
    }
    git cat-file -e "$oldCommit^{commit}"
    if ($LASTEXITCODE -ne 0) { throw 'Old commit is unavailable' }

    $tmp = Join-Path $env:TEMP ("ipd-compat-" + [guid]::NewGuid().ToString('N'))
    $old = Join-Path $tmp 'old'
    $current = Join-Path $tmp 'current'
    $out = Join-Path $tmp 'compiled-current'
    New-Item -ItemType Directory -Path $old, $current, $out | Out-Null

    git archive --format=tar --output="$tmp/old.tar" $oldCommit
    if ($LASTEXITCODE -ne 0) { throw 'Old archive failed' }
    tar -xf "$tmp/old.tar" -C "$old"
    if ($LASTEXITCODE -ne 0) { throw 'Old extraction failed' }
    git archive --format=tar --output="$tmp/current.tar" $expected
    if ($LASTEXITCODE -ne 0) { throw 'Current archive failed' }
    tar -xf "$tmp/current.tar" -C "$current"
    if ($LASTEXITCODE -ne 0) { throw 'Current extraction failed' }

    Push-Location $current
    try {
        npm ci --ignore-scripts --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed' }
        New-Item -ItemType Junction -Path "$old/node_modules" `
            -Target "$current/node_modules" | Out-Null
        node ./node_modules/typescript/bin/tsc --project "$old/tsconfig.json" `
            --outDir "$old/compiled" --declaration false --declarationMap false
        if ($LASTEXITCODE -ne 0) { throw 'Old compilation failed' }
        node ./node_modules/typescript/bin/tsc --outDir "$out" `
            --declaration false --declarationMap false
        if ($LASTEXITCODE -ne 0) { throw 'Current compilation failed' }
        [IO.File]::WriteAllText("$out/package.json", '{"type":"module"}')
        node evidence/dhan-w17-e4/calendar-policy-compatibility/matrix.mjs `
            "$old/compiled" "$out"
        if ($LASTEXITCODE -ne 0) { throw 'Compatibility matrix failed' }
        Write-Host "PASS; isolated outputs retained at $tmp"
    }
    finally { Pop-Location }
}
```

The matrix is pinned to `20f1df6`; later changes need their own qualification. The temporary directory can be removed after review; remove only the explicitly created `$tmp`, never the checkout.

## Staged plan — proposals, not authorization

1. **Inventory and independent review:** name an owner for each deployed daemon, package version, direct HTTP client, collector, alert, quote consumer and cache embedder. Record exact artifacts and compatibility results. Have an independent reviewer inspect the implementation and proposed snapshot against refreshed primary exchange notices including exceptions and the operational coverage horizon. Reviewers separately approve consumer semantics and the threshold; do not equate a passing parser with qualified CAS intervals.
2. **Offline qualification:** repeat matrix and focused/full tests on relevant OS and real pinned consumers using synthetic payloads: old/new producer × old/new consumer, policy absent/disabled/enabled, miss, covered, blocked endpoints, missing/intervening coverage, threshold override, cache restore/reuse and errors. Verify no component promotes UNKNOWN, `UNAVAILABLE`, malformed or omitted evidence to usable or asserts policy from absent metadata. Test timing/alerts across close, weekend and next open. Decide how exact policy bytes/digest are attested out of band because status does not expose the policy content digest.
3. **Consumer-first rollout proposal:** only under separately authorized change control, upgrade and verify consumers first against the still-disabled producer; then verify deployed binaries, resolved threshold and loaded calendar bytes. No enabled rollout while any safety-relevant consumer is old, unknown, strips necessary policy context, or has not accepted changed quote semantics. The later local opt-in is documented separately; this historical staged plan is not a requirement for a single-user non-production machine. Document approved snapshot, exact hashes, coverage and start/end, cache/persistence treatment, observability, owner and abort criteria before requesting activation approval.
4. **Hold/rollback design:** on unknown client behavior, contradictory status, missing coverage, hash mismatch, source exception, unexpected verdict/alert or unauditable configuration, hold activation and stop affected use of quotes. Reverting to policy-disabled/older binaries may make previously rejected CAS observations usable and can reintroduce threshold/cache behavior; it is **not automatically safe**. Review persisted entries and regrade or quarantine/clear by an approved procedure before reuse. Choose a separately approved safe rollback that keeps execution suppressed until fresh configuration and data are verified. Restart/deployment and any vendor requests require their own authorization. No commands for those actions are authorized here.

## Independent reviewer checklist (all OPEN)

- [ ] Identify reviewer independent of implementation and record identity/date, reviewed commit and scope, test evidence, findings and explicit disposition.
- [ ] Check calendar-byte binding, detached immutable snapshot and exact approved artifact/hash, intervals, inclusive CAS endpoints, special sessions/holidays/exceptions and every date through the operating horizon against refreshed official exchange sources. Structural validation and draft name do not certify content.
- [ ] Check calendar-first gate, no baseline improvement, missing coverage and old rows, weekend behavior, legitimate CAS rejection, DST/offset and boundaries; verify expected business risk and threshold owner approval.
- [ ] Check resolved D01 threshold through normalizer, cache, restore, status and concurrent/traced paths, D02 non-regression, service cache ownership and trusted subclass limits.
- [ ] Review status invariants, policy version and missing/unknown metadata, `RISK_TIME`, legacy clients, handling of malformed responses, quote envelopes and evidence projections. Obtain named consumer-owner signoffs, including external/deployed versions.
- [ ] Review rollout/hold/rollback, persistence quarantine/regrade, monitoring and out-of-band digest attestation; document remaining risks and explicitly approve or reject before a separate activation decision.

No item is signed off by this assistant. No independent reviewer, source refresh, deployment, policy activation or merge has been performed.
