# Bounded quote-risk policy — unapproved offline draft

**DRAFT ONLY — NOT INDEPENDENTLY REVIEWED, NOT APPROVED AND NOT ACTIVATED.** This is a review aid derived from the unactivated calendar proposal and its prior bounded source register, not a fresh exchange-notice review or a trading schedule. The implementation review found blockers: see [review](../calendar-policy-review/README.md). Do not configure, deploy or load this policy. Its name, path and status are **not technical activation guards**: the current parser will accept it if a program supplies it with the matching calendar bytes.

No Dhan call, daemon change, calendar activation, source refresh or independent human review was performed. This draft is not a security-eligibility list, proof that any trade occurred, an assurance of completeness, a 2027 calendar, or a live quote qualification.

## Content and source basis

- File: `risk-policy-DRAFT-NOT-ACTIVATED.json`; SHA-256 `dcf3ff74cd65b72b4fc92d4bffaf169216a1806b808864d43689d6c8d857b0ba`.
- Bound calendar: the existing [draft proposal](../calendar-proposal-2026-12-07/README.md), SHA-256 `9f2b20704a5f6f67c9f5eb4ffd028c68a6d04e67a23a41e5ccb940c07004ccf7`; it is itself unactivated and unreviewed. The generator verifies that hash. Closed/open states are copied from its explicit rows, not independently established by this generator.
- 50 explicit rows: NSE and BSE, each December 7–31 inclusive; 18 OPEN and 7 CLOSED per venue. Earlier dates are deliberately absent and fail `MISSING_POLICY_COVERAGE` when reached. Dates outside calendar coverage, including 2027, fail the original calendar gate. These are proposal rows, not claims of actual trading or exhaustive exceptions.
- Every OPEN day counts `09:15–16:00 IST` as a **risk clock**, including non-trading transitions; observation timestamps `15:38:00–15:45:00 IST` inclusive are blocked, including actual legitimate CAS trades. CLOSED rows contain no intervals. The clock intentionally freezes outside risk intervals; a prior quote may be GOOD after a weekend or holiday.
- The proposal's source register describes the ordinary-day NSE CAS FAQ and BSE `20261117-35` notice: earliest possible matching near 15:38, matching through 15:45, and post-close to 16:00. Those sources support the *reason to review* this bounded candidate, not the risk-clock policy as an exchange-published schedule. The November/December holiday sources support the proposal's holiday model with the caveats in its README. The pinned proposal's source-review cutoff is December 7; no source document bytes or fresh notice list are captured here. The referenced NSE ZIP was not read, BSE exception coverage was not exhaustive, random close and security eligibility remain material, and the generator's historical retrieval metadata caveat remains unresolved. Refresh and independently assess exchange notices, exceptions and security implications before any future decision.
- No fallback is provided for pre-December-7 dates or future years. Special sessions, halts, unscheduled events and changed notices can invalidate a row. No exchange-wide interval proves that every security traded; the generic parser does not certify that the block matches any official notice.

## Checks performed

`generate.py --check` regenerated identical bytes and verified the pinned calendar hash. With fresh compiled sources, `check-draft.mjs` verified both venue counts, parser/superset binding and synthetic examples: `15:20→15:55` UNAVAILABLE/2,100 risk seconds, 15:38/15:40/15:45 blocked, an observation from December 4 failing policy coverage, Christmas-weekend retention GOOD/120 seconds, and 2027 missing calendar coverage. This confirms only deterministic structure and selected synthetic behavior, not source accuracy or deployability. An independent reviewer must inspect both the artifact and its sources after the implementation blockers are resolved.

```sh
python3 evidence/dhan-w17-e4/calendar-policy-draft/generate.py --check
out=$(mktemp -d)
node node_modules/typescript/bin/tsc --outDir "$out" --declaration false --declarationMap false
printf '{"type":"module"}\n' > "$out/package.json"
node evidence/dhan-w17-e4/calendar-policy-draft/check-draft.mjs "$out"
```

No Windows result is claimed for these newly added scripts. Any later deployment, runtime wiring, daemon restart, live provider read or merge requires the user's separate authorization and resolution of the open review findings.
