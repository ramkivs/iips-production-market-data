# W12 Order / ODR Group 1 — DEP-6 IRR Ingestion Handling: Cross-Repository Merge Verification (2026-12-08)

**Task:** W12 Order / ODR Group 1 · **dependency** DEP-6 — IRR ingestion handling of the governed absence states.
**Repository:** `ramkivs/iips-production-market-data` (IPD) — documentation and cross-repository custody only.
**Outcome: VERIFIED — MERGED ON THE IRR `main` LINEAGE, BYTE-IDENTICAL TO THE PUBLISHED PATCH ARTIFACT.**
The IRR-side definition and its 10-test pin are present at IRR `main` `d0656b0a`, and no test in the
repository's pre-existing baseline changed state because of them (§4).
**DEP-6 itself remains PARTIAL** — what merged is the *definition* of the ingestion handling; the owner
decision on unclassified issuers is untouched and still outstanding (§5).

**What this document is.** The IPD-side custody record for the cross-repository merge of PR #718. It
performs **no vendor request**, touches no credential, changes no configuration, and restarts no daemon.
It reclassifies nothing, reopens nothing and prescribes no classification value.

---

## 1. Merge act and lineage

| Item | Value |
| --- | --- |
| PR | [#718](https://github.com/ramkivs/iips-review-recovered/pull/718) — *test(w12)+docs(w12): define and pin DEP-6 ingestion handling for the governed absence states* |
| State | **MERGED**, `2026-12-08T06:23:26Z`, by `ramkivs` |
| Head branch | `arena/dep6-ingestion-handling-2026-12-08` → `main` |
| Head commit | `65226a94` |
| Base before merge | `d75018b8` (IRR `main`, PR #717) |
| **Merge SHA** | **`d0656b0a4cb01044b57de16ff8253f0b62c0098f`** |
| Changed files | **2** — `+398` / `−0` |
| Diffstat `d75018b8..d0656b0a` | the two DEP-6 paths **only** |

The merge is a two-parent merge of a single-commit branch. The diffstat from the pre-merge `main` to the
merge commit contains nothing but the two DEP-6 paths, so no unrelated change rode along with it.

## 2. Content identity against the published patch artifact

The patches under `docs/integration/patches/` were produced and verified **before** the merge, as the
transport used to apply the change on a local Windows machine. Identity is established by **blob and
content digest**, not by commit SHA: head commit `65226a94` differs from the SHA of the locally rebuilt
commit because the rebuild re-authored the same bytes after a workspace loss. Same bytes, different
commit object — which is exactly what a `format-patch` transport is supposed to make irrelevant.

| Path (IRR) | Blob at IRR `main` | SHA-256 of merged bytes | SHA-256 of patch-applied worktree | Delta |
| --- | --- | --- | --- | --- |
| `iips-platform/tests/investment/w12Dep6IngestionHandling.test.ts` | `bee4ff54edcb85cdac0ab4134933c708d5713dc7` | `9dca2d57680d3196d49e6c94239396df92a8cb938a4ccdd340027bfa2e2fda22` | `9dca2d57680d3196d49e6c94239396df92a8cb938a4ccdd340027bfa2e2fda22` | **none** |
| `docs/integration/W12-DEP6-INGESTION-HANDLING-DEFINITION-2026-12-08.md` | `05f421c79048486b2fb5fed5d95ac860efd406aa` | `f4fab897e4370366e23b78d1bf347c7a0524919d45f3910905f43ee96ffc3acd` | `f4fab897e4370366e23b78d1bf347c7a0524919d45f3910905f43ee96ffc3acd` | **none** |

Method: `git cat-file -p d0656b0a:<path> | sha256sum` against `sha256sum` of the same path in the clone
produced by applying the published patch. Digests are equal in both rows.

## 3. Gates, executed on the merged commit

Run in a clone checked out at **`d0656b0a`** — the merge commit itself, not a stand-in:

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit` | **0 errors** |
| DEP-6 suite | `npx tsx --test tests/investment/w12Dep6IngestionHandling.test.ts` | **10 / 10 pass, 0 fail** |
| Roster lint | `npm run lint:rosters` | **19 checked, 0 failed — PASS** |

## 4. Regression evidence: the patch changed no baseline test's state

A full-suite run on a Windows host reports `1864 / 1783 pass / 71 fail / 10 cancelled`. That number is
**baseline/platform noise and not attributable to DEP-6**, and this was measured rather than assumed.

Controlled A/B — one clone, one machine, one `node_modules`, the **patch as the only variable**:

| Clone state | tests | pass | fail | cancelled | skipped |
| --- | --- | --- | --- | --- | --- |
| pristine `main` (`d75018b8`), patch absent | 1854 | 1765 | **78** | 10 | 1 |
| same clone, patch applied | 1864 | 1775 | **78** | 10 | 1 |
| **delta** | **+10** | **+10** | **0 new** | 0 | 0 |

The sorted set of failing test names was diffed before and after: **identical, empty diff.** The ten
added tests all pass; not one existing test moved from pass to fail. The `10 cancelled` and `1 skipped`
are present in the baseline too, so they are independent of both the patch and the host OS.

The mechanism matters, because it explains the size of the number. On Linux, with **bytes left as LF**
and only `core.autocrlf=true` set in the clone's config, **78 tests across 43 reported suite/subtest
lines** fail — `L-037/38/39`, `W05 ×7`, `WI-5/6/6A/7/8`, `S4-R3 ×4`, `S3-D2`, `W10`, `W11`, `W15`,
`provenance`, `ingest CLI`, `ixAuthorizedPolicy`, `windowsVerifyScript`. These suites pin frozen digests
and inspect checkout semantics; they do not need real CRLF bytes to fall over. On a genuine Windows
checkout the same suites fail the same way, plus the raw-byte digest cases (IRR `.gitattributes` pins
`text eol=lf` for exact paths only — there is no repo-wide line-ending policy) and the Unix-path and
`path.sep` assertions.

The repository's own CI corroborates the disposition: `.github/workflows/windows-test-compatibility.yml`
scopes the Windows job to `frontend/**` and `.ci/**`, and states that the other Windows-hostile baselines
— *"a frozen owner-context digest, a runbook pin row, valuation and provenance fixtures"* — are
*"separately owned and deliberately out of scope here, so this job does not run the full suite and does
not rebaseline anything."* **Full-suite green on Windows is not this project's baseline**, and DEP-6 is
not measured against it. The gates in §3 are the ones that decide DEP-6, together with the blob identity
in §2.

## 5. What the merge does and does not close

**Closed by this merge:** the DEP-6 *definition* of ingestion handling for the two governed absence
states, and its pinned 10-test suite, are on IRR `main`.

**Still open — unchanged by the merge:**

- **DEP-6 = PARTIAL.** The decision required is the owner's, and it is one of two options:
  - **Option A** — assign real sectors to the remaining issuers; this *is* DEP-9, and it requires
    governance approval of the additions to the frozen 13-sector vocabulary.
  - **Option B** — a contract change that admits unmeasurable issuers into valuation coverage with
    explicit disclosure, instead of refusing them.
- **DEP-9 = OPEN.** *(Superseded 2026-12-08: `DEP-9` Option B is **COMPLETE** across both repositories —
  IPD PR #274 `cdbcdb6`, IRR PR #714 `fef7fc8e`; see
  `W12-DEP9-UNMEASURABLE-SECTOR-POPULATION-2026-12-08.md`. The statement below was correct when this
  record was written, and CIN/sector vocabulary findings in it are unchanged.)*
  NSE `Services` has **not** been added to the IRR 13-sector vocabulary. No classification value,
  contract, overlay, report, fixture or test outside the two merged files was changed.
- The frozen 13-sector vocabulary is untouched. The 55 `null` and 4 `UNCLASSIFIED` rows among the 65
  remain exactly as they were, and the two states remain **distinct**: neither is coerced into a real
  sector, anywhere, by anything in this change.

## 6. Status of the patch artifact in this repository

`docs/integration/patches/w12-dep6-irr-ingestion-handling-2026-12-08.patch` (26,924 B, 456 lines, SHA-256
`6e8ec47afa8ad6f2c9803c9943c0ab7f4cf8a5acab9c229791d5b6dbc6b388e4`) is retained **unchanged**. It has
served its purpose as transport and is now historical: its content is reproduced exactly by IRR `main`
`d0656b0a`, per §2. It is kept rather than withdrawn so the pre-merge transport and the post-merge
lineage stay reconcilable from this repository alone.
