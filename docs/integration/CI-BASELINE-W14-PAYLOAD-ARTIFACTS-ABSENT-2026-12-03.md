# CI baseline defect — W-14 payload artifacts absent from the repository

**Recorded:** 2026-12-03
**Status:** OPEN — baseline defect, not caused by any current PR
**Affects:** `Test (guarded — zero tests is a failure)` and the `executed test count` job

## Summary

Two W-14 test suites fail on every commit, including `main`, because three fixture files
they read are **not in the repository** and are **not ignored** — they are simply untracked
and were never committed.

23 assertions fail. That number is identical on `main` before the change, on the change
branch, and on the merge commit.

## The missing artifacts

| Path | Purpose | Consumed by |
|---|---|---|
| `evidence/dhan-w14-e4/e4-sample-reconciliation.json` | 96-record approved Scope B source sample | generator input + `dhan_w14_batch_payload.test.ts` |
| `evidence/dhan-w14-e4/w14-scope-b-batch-payload.json` | generated Dhan batch payload | `dhan_w14_batch_payload.test.ts` |
| `evidence/dhan-w14-e4/w14-scope-b-reconciliation-manifest.json` | generated reconciliation manifest | both suites |

First failure:

```
not ok 1 - artifacts exist and are valid JSON with expected counts
  error: "ENOENT: no such file or directory, open
    '.../evidence/dhan-w14-e4/w14-scope-b-batch-payload.json'"
  location: 'dist/tests/dhan_w14_batch_payload.test.js:44:5'
```

## Why regeneration does not work

`scripts/dhan-w14-build-scope-b-payload.mjs` is deterministic and makes no network call, but
it cannot self-heal the gap: its **input** is the missing `e4-sample-reconciliation.json`.

```
Error: ENOENT: no such file or directory, open
  '.../evidence/dhan-w14-e4/e4-sample-reconciliation.json'
  at loadJson (scripts/dhan-w14-build-scope-b-payload.mjs:27:24)
```

The source sample must come from the W-14 owner. It is not derivable from what is committed.

## Evidence that this is baseline

Control test — a worktree at `c6edea3` (the `main` tip **before** the change), which does not
contain any of the change's code:

```
$ git worktree add /tmp/baseline-c6edea3 c6edea3
$ grep -rl CAPTURE_UNPROVABLE_BY_THIS_DAEMON . --include=*.ps1 --include=*.md
(empty — the change is absent from this tree)
$ node --test dist/tests/dhan_w14_batch_payload.test.js \
              dist/tests/dhan_w14_batch_response_reconciliation.test.js
# tests 23
# pass 0
# fail 23
```

Same two suites, same 23 failures, with the change entirely absent. The failure is caused by
missing fixtures, not by any code.

Full-suite comparison, all three trees:

| Tree | Tests | Pass | Fail | Failing suites |
|---|---|---|---|---|
| `c6edea3` (main before) | 2540 | 2497 | 23 | W-14 ×2 |
| `0d11ebf` (change branch) | 2540 | 2497 | 23 | W-14 ×2 |
| `3de8377` (merge commit) | 2540 | 2497 | 23 | W-14 ×2 |

`Typecheck` and `Build (tsc emit + vite bundle)` pass in every case. The change adds no test,
alters no test, and adds no assertion; it ships only two `.ps1` files and one Markdown runbook.

## Consequence

CI cannot go green while these fixtures are absent. Because `main` carries no branch
protection or required-status rulesets, the merge proceeds with `mergeStateStatus: UNSTABLE`
(failing checks) rather than `BLOCKED` (policy denial). Nothing was bypassed: no rule was
overridden and no protection was disabled — there was none to override.

## Owner

**W-14 owner / repository maintainer.** This is an evidence-ownership gap, not a code defect.

## Resolution options

1. **Commit the three fixtures** — the approved sample plus the two deterministic outputs.
   Restores green CI and is the only option that also satisfies the suites' intent, because
   they assert the sample is faithfully represented, which requires the real sample.
2. **Do not reconstruct from the surviving identity list.** `w14-scope-b-96-identities.json`
   carries only part of the schema; deriving the reconciliation sample from it would
   manufacture evidence and is explicitly not a permitted route.

Regenerating after (1) is one command:

```
node scripts/dhan-w14-build-scope-b-payload.mjs
```

## Not affected

The W-17 attempt-3 package does not depend on any W-14 artifact. Its validator
(`w17-revalidate.mjs`), self-test (`w17-selftest.mjs`, 41/41) and package test
(`dhan_w17_preparation_package.test.js`, 67/67) all pass independently.
