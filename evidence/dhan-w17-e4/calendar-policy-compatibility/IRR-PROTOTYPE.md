# IRR quote-policy compatibility prototype — offline only

Do not apply to a live checkout or restart on the basis of this prototype. No IRR installation, lockfile, or running process was changed. The policy remains disabled unless separately activated.

## Finding

The Windows user reported IRR checkout `287e1a1b6253f57caa984ee5c0bf9b7900596885`, an installed IPD `dhan-server` validator without `RISK_TIME`, and a package pin at `97c8194b61a4afd27f54fcdc8ada198ca0891e83`. The installed copies of the IRR quote boundary, market-data transport, and freshness route have the same SHA-256 as those files in GitHub IRR main `7a445763ecfb2fbbab54adfea16079198dd19aee`. The source of the pinned old IPD validator has the same Git blob as the old validator used in the existing matrix. The user executed the six-scenario matrix with the installed IRR package and the `888d2c4` build: it rejects enabled `RISK_TIME`; the new validator accepts it. This is a synthetic test of those files, not proof of what a running process has loaded or all runtime behavior.

IRR's quote boundary joins a supplementary freshness read by default, but an unreadable freshness status is reported as a failure and does not itself reject a quote. IRR's existing freshness projection omits quote-policy metadata, even when the newer validator accepts it. Existing baseline and quote suppression behavior remains owned by IPD.

## Windows patch check

The user ran `git apply --check` against the installed IRR checkout; the two UI files did not apply. Their reported SHA-256 hashes match exactly the GitHub IRR main source with LF converted to CRLF: UI `7da36a41776e9b583f9cf0d6dd20a064870b967517c08ce57eaaec13b57861eb`, test `4fb736f5aac4f3e35356378db33d26a462531c227b7d83b9af20194c45a02814`. No local Git changes were reported for those files. A disposable mixed-line-ending reproduction produced the same two failures; `git apply --ignore-space-change --check` succeeded. Applying with that option in the disposable reproduction yielded content matching the tested prototype after newline normalization, but introduced mixed line endings in the two files. Therefore do not apply it directly to the installed checkout. An isolated archive and build still need verification.

## Windows synthetic integration failure (unresolved)

The user subsequently ran the patched IRR build/tests in a temporary Windows archive. The reported suite result was 80 passed and 37 failed out of 117. Two synthetic-only test files passed, while three files failed: many local HTTP cases returned `TRANSPORT_FAILURE` before the fixture received a request; one source inspection expected LF-only delimiters in a CRLF source file. This is **not** a successful Windows integration test. Root causes of the transport failures are not established; do not assume the line-ending failure explains them. No live services or installed IRR files were changed. Diagnose with an ephemeral loopback-only test before any policy activation.

## Prototype

`irr-quote-policy-prototype.patch` targets the IRR main archive above, not this IPD checkout. It proposes pinning the IRR IPD dependency to code commit `888d2c4328dcc6cf7e43c0ba73610c2a9bd41d30`, propagating the optional policy fields, showing mode/assessment/version/issue and age basis in the freshness panel, and adding synthetic tests. Missing mode is displayed as not reported, not disabled; missing assessment is not treated as covered. No age basis is relabelled. The patch has **not** been applied to the installed IRR copy and has no generated lockfile update. That lockfile must be regenerated and verified against the eventual selected immutable IPD commit before the change can be installed. This code commit is not necessarily the final PR head.

## Bounded offline test

The prototype was applied to a disposable GitHub IRR main archive. The IPD package was compiled from a GitHub archive of `888d2c4`; the dependency was installed only in the disposable IRR copy. A normal locked dependency install failed because this sandbox could not verify the GitHub codeload certificate, so test dependencies were installed from authenticated GitHub archives and npm registry into a temporary copy with a locally regenerated lockfile. They are not the Windows installation nor a lockfile-exact reproduction.

Five focused Vitest files passed: **117 tests**, including five new synthetic tests covering the actual IRR transport and quote boundary, enabled `RISK_TIME`, blocked timestamps, legacy omission, malformed data, and two new UI checks. Fake transport responses were used for new cases; no Dhan access or real data. Existing test files also use synthetic loopback. A direct frontend `tsc --noEmit` also passed after the separately pinned broker-import source was compiled and its output copied into the temporary cache; this bypassed the normal broker materialization/lockfile guard and is not a full clean build. The installed IRR revision and complete runtime remain untested. Full build/typecheck, lockfile generation, local verification and any installation or restart remain to be done; a cold status only proves configuration, not policy coverage.
