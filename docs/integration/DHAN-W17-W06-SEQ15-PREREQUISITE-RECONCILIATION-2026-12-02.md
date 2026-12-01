# W-17 prerequisite reconciliation — W-06 M1 and sequence-15 E4 authorization

**Date:** 2026-12-02
**Repository:** IPD (`ramkivs/iips-production-market-data`)
**Scope:** Reconcile committed IPD authority/status records only. No vendor call, credential access, live evidence generation, new approval, or owner confirmation was made or inferred.

## Current status after standing-scope reconciliation

**This document's original determination below is a historical snapshot and is superseded for governance/acceptance status by `IIPS-CURRENT-PORTFOLIO-EXECUTION-ROADMAP.md` and the 2026-12-01 PA/PO direction recorded in `DHAN-W14-SCOPE-B-LIVE-CAPTURE-VERIFICATION-2026-12-01.md` §7.** The standing decision establishes one principal, removes ordinary separate-approver/owner-confirmation loops, makes existing published evidence final, and declines further evidence generation for the single-user, local, personal-use, non-production application. Thus W-06's extra M1 confirmation and W-17's additional evidence/authorization gates are not open governance actions; no new evidence run is authorized or needed. W-17 remains **not executed / not vendor-qualified**, and its proposed 1D test package is not authorization. Historical D-4 `NOT AUTHORIZED` remains an accurate record of that earlier probe decision, but it is not a request to reopen an evidence or approval loop under the current product-scope closure.

## Historical determination at publication time (superseded)

**W-17 cannot commence live observation.** The then-reviewed records showed (a) W-06 M1 substantively achieved but formally pending one owner confirmation, and (b) sequence 15 as an owner decision gate, not a standing authorization for W-17. The separate D-4 D02/IPD acceptance record explicitly marked a bounded historical E4 probe **NOT AUTHORIZED**. The old BLK-2 `96 expected / 288 ceiling` concerns the quote E4 proposal; it neither authorized historical requests nor transferred to W-17.

The W-14 scope-bounded closure is not a W-17 authorization. Its PA/PO direction also states that no further evidence-generation activity is authorized and the existing W-14 evidence is final. No later committed authorization lifting that restriction for W-17 was found. Therefore the only action supported by the existing record is documentary reconciliation/preparation; no W-17 vendor request is supported.

## 1. W-06 formal M1

| State | Authoritative record | Meaning for W-17 |
|---|---|---|
| BLK-3 record blocker | `docs/integration/DHAN-W06-BLK3-ATTESTATION-GREP-DISPOSITION-2026-11-26.md` says BLK-3 was resolved by publishing a named IPD disposition and reproducible grep. | The documentation/publication defect is closed; it does not make M1 formally accepted. |
| M1 substantive result | Same disposition records one authenticated D01 HTTP 200 at `26855625`; it distinguishes M1 substantive success from formal M1 acceptance. | Prior D01 success is not a historical `/charts/historical` observation and grants no E4 permission. |
| M1 formal status | Disposition §4.2 and §7; `docs/integration/DHAN-W06-BLK3-IRR-HANDOFF-2026-11-26.md` §1 and §4: **pending owner confirmation of the published grep**, including acceptance of the historical-console limitation statement. The complete historical console capture is not retained; the limitation is disclosed rather than reconstructed. | This is the specific remaining owner act. It has not been supplied by the present request, which asks to identify/reconcile it but does not state acceptance of the grep or limitation. No confirmation is invented. |
| M2a / M2 | M2a is recorded observed/operator-reported; M2 was not achieved. | Neither status authorizes D02 history. |

**Required confirmation if M1 is to be made formal:** an explicit owner statement accepting the published zero-secret/zero-location grep and the documented historical-console limitation as the M1 evidence disposition. No additional vendor request is needed for that confirmation; it is an owner decision, not a test result. Until the owner supplies it, record M1 as **substantively achieved; formally pending**.

## 2. Sequence-15 E4 authorization and applicability to W-17

- The consolidated roadmap's sequence 15 is expressly an **E4 owner authorization gate**; sequence 16 is W-14; sequence 17 is W-17 and must be serialized after W-14. The same roadmap's BLK-2 row requires a bounded authorization record and identifies W-14 and W-17 as affected work items.
- The bounded W-14 sample/budget (96 expected, 288 quote retry ceiling) is expressly quote-specific. It is not an authorization for a one-instrument daily historical request and cannot be treated as satisfying sequence 15 for W-17.
- `docs/integration/D-4-D02-D114-PIT-MIRROR-ACCEPTANCE-2026-11-23.md` §6, item 5 specifically lists a bounded single-request historical E4 probe under “Operator + owner authorization” and marks it **NOT AUTHORIZED**. Its §9 says the next historical qualification remains separately owner-authorized.
- The revised W-17 plan proposes one unique 1D request plus one transient-failure retry (two attempts total), but explicitly labels that number **proposed, not authorized**. No W-17-specific owner act, session window, baseline, reviewer, or request ceiling is in the reviewed IPD records.
- W-14's final PA/PO disposition (roadmap lead and W-14 assessment §7) closes W-14 only within local personal-use scope, waives its vendor-qualification objective and declines further evidence generation. Nothing in that disposition converts the historical probe's `NOT AUTHORIZED` status into permission. On the available record, it reinforces that no further evidence generation is authorized unless PA/PO explicitly changes that direction.

**Sequence conclusion:** sequence 15 is applicable to W-17 because it is the explicit shared E4 execution authorization gate; its existence as a roadmap row is not an authorization. Sequence 16 is recorded closed only as W-14 scope-bounded work, with vendor qualification not verified. It does not provide W-17 evidence or authority. The ordering condition can be reported as sequenced administratively, but the E4 authorization and W-06 formal M1 conditions remain unsatisfied.

## 3. Action completed and current W-17 disposition

Completed within existing authority: this reconciliation, the daily-only manifest/plan update, and the published evidence-preparation template. **No live observation, retry, credential action, code change, or new test was performed.** The existing authorization supports no further action against Dhan.

**W-17 readiness:** **PREPARED — NOT EXECUTION-READY / NOT AUTHORIZED.** Technical implementation exists for one daily request, but the live historical schema and behavior remain unqualified. The proposed two-attempt ceiling is not an approved budget.

**Next action supported by the records:** PA/PO must first disposition the outstanding W-06 M1 owner confirmation and explicitly decide whether to lift/replace the no-further-evidence direction with a W-17-specific sequence-15 authorization (daily 1D only, bounded ceiling/session, operator and reviewer). Until those owner acts are recorded, no live observation is permitted. The already documented impossible-date validation readiness issue in D-4 §6 item 4 must also be fixed or explicitly dispositioned before the bounded probe. This report requests no owner response and authorizes none of those actions; it records the required gates.
