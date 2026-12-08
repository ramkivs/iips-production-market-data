# W12 `DEP-5` — `ASKAUTOLTD` W15 `AMBIGUOUS_LISTING`: **closure**

| Field | Value |
|---|---|
| **Document ID** | `W12-DEP5-ASKAUTOLTD-LISTING-AMBIGUITY-CLOSURE-2026-12-08` |
| **Date** | `2026-12-08` |
| **Repository** | `ramkivs/iips-production-market-data` (IPD) |
| **Dependency** | ODR Group 1 §8 **`DEP-5`** (`docs/integration/W12-ODR-GROUP1-2026-12-06.md`, frozen `aced990c…`) |
| **Controlling authority** | `W12-ODR-GROUP1-2026-12-06` v1.0 (`aced990c…`) and decision **`D5`** — **not edited**; this record is an addendum by reference |
| **Record class** | Closure / verification record; **the accepted listing decision is not reopened** |
| **Disposition** | **`CLOSED` — ambiguity resolved by governed treatment and witnessed by runtime verification** |

---

## 1. The original ambiguity

ODR Group 1 §8 defined `DEP-5` as: resolve `ASKAUTOLTD` (`INE491J01022`)'s W15 `AMBIGUOUS_LISTING` failure while
preserving the raw broker `:B` lineage (`D5`).

Precisely as recorded in `W12-ORDER7-SPECIAL-ISSUER-AND-LISTING-RECONCILIATION-2026-12-06.md` §6:

- IRR W15 intake (`evidence/w15-candidate-o1-roster-impact-2026-11-27/resolver-input-65.json`, `holdingIndex: 5`)
  supplies broker `series: "B"` with `securityIdentity.securityId = "ISIN:INE491J01022:B"` and
  `isinAuthority: NON_AUTHORITATIVE` (BSE group `B`, scrip `544022`).
- IRR `resolver.ts:323–337` filtered an NSE-`EQ`-only listing map by `entry.series === input.series`, yielding `[]`
  and failing `AMBIGUOUS_LISTING` / `MULTIPLE_SECURITIES_SHARE_LISTING` with `assessable: false`.
- That was the **sole** unresolved row of 65 (`64 RESOLVED`, `1 AMBIGUOUS_LISTING`) — a series-namespace
  collision, not a missing identity: the ISIN, issuer and both venues were already known.

The root cause was therefore representational: the broker reports the **BSE** series (`B`) while the governed
listing map carried only the **NSE** series (`EQ`), and nothing declared that the two are the same security.

## 2. The accepted resolution (recorded, not re-litigated)

| Element | Accepted position | Authority |
|---|---|---|
| Governed identity | NSE `EQ` canonical listing `IN:NSE:ASKAUTOLTD:EQ:EQUITY`, CIN `IN:CIN:L34300DL1988PLC030342` | ODR `D5` |
| Broker lineage | Raw broker `:B` **preserved**, canonicalised as the three-segment `ISIN:INE491J01022:B` | ODR `D5`; Order-7 §4.5 |
| Series declaration | `seriesVariants: ["B"]` declared on the consumer contract so the `B` intake resolves to the NSE `EQ` listing with `seriesVariantUsed: "B"` | Order-7 (IRR #708) |
| BSE venue | Admitted with listing date **2023-11-15**, scrip **544022**, admission-day Group `B` | BSE Notice **20231113-37**; acceptance v1.1 |
| Evidence route | `EXCHANGE_ISSUED_LISTING_NOTICE_PRIMARY_WITH_OPTION_2_CORROBORATION` (supersedes `OPTION_2_ISSUER_STATUTORY_FILINGS`) | acceptance record v1.1 |
| Installation | Accepted roster installed **composed** with the accepted ASK BSE listing (66 listings) | D6 evidence (IRR #717) |

## 3. Supporting evidence (all in this repository unless marked)

| Artifact | Reference |
|---|---|
| Primary custody: BSE Notice 20231113-37 (HTML + Annexures I/II) and two ASK filings, with on-disk hash index | `evidence/integration/w12-askautoltd-bse-listing-date-2026-12-07/` (`SHA256SUMS.txt`) |
| Acceptance record v1.1, `status: ACCEPTED_EVIDENCE_ROUTE_ONLY`, `acceptedDate: 2023-11-15`, `bseNoticeNo: 20231113-37`, `nseDateSubstituted: false` | `evidence/…/acceptance-record.json` |
| Acceptance + custody report (v1.1 supersedes v1.0 `31d4c10a…` in place) | `docs/integration/W12-ASKAUTOLTD-BSE-LISTING-DATE-ACCEPTANCE-2026-12-07.md` |
| Order-7 special-issuer reconciliation and the `D5` treatment table | `docs/integration/W12-ORDER7-SPECIAL-ISSUER-AND-LISTING-RECONCILIATION-2026-12-06.md` §4.5, §6 |
| Custody and runtime listing-date support published and merged | IPD **PR #270** (merge `e0dfa0d9…`) |
| IRR-side venue selection, CIN-keyed binding, publication record | IRR **#711**, **#712**, **#713** |
| Installed-state evidence: preflight `ok:true`, merge 65/65/**66**/0, both ASK listings at `2023-11-15`, semantic verification **17/17** including three ASK resolutions | IRR `evidence/w12-d6-2026-12-07/` (operator-supplied; host state itself is not re-verifiable from IPD) |

## 4. Listing treatment as implemented

- **NSE**: series `EQ`, symbol `ASKAUTOLTD`, effective `2023-11-15` (`IN:NSE:ASKAUTOLTD:EQ:EQUITY`).
- **BSE**: scrip `544022`, series `B`, effective `2023-11-15` (`IN:BSE:544022:B:EQUITY`), carrying Notice
  `20231113-37` provenance in the runtime record.
- **Per-listing effective dates are independent**: `SecurityMaster.registerEntity` honours a per-listing
  `effectiveFrom` independently of the entity-level NSE date — the behaviour that made the BSE listing addable
  without disturbing the NSE effective date (test `ASK-BSE-04`).
- **Broker `:B` lineage survives** into the governed export as `ISIN:INE491J01022:B`; the NSE date is never
  substituted for the BSE date (`nseDateSubstituted: false`, asserted fail-closed in `ASK-BSE-05`).

## 5. Verification results

| Check | Result |
|---|---|
| `tests/w12_askautoltd_bse_listing_date.test.ts` `ASK-BSE-01…07` | **7/7 pass** |
| Frozen ODR v1.0, D05 deposit, overlay v1, SHA-1-pinned corrections and Order-8 handoff remain byte-identical | PASS (`ASK-BSE-01`) |
| 5 on-disk custody hashes + raw headers + parity with `acceptance-record.json` v1.1 | PASS (`ASK-BSE-02`) |
| Runtime `SecurityMaster` / `ObjectResolverService` expose BSE `2023-11-15` with Notice provenance without mutating the raw master or NSE listing | PASS (`ASK-BSE-03`) |
| Fail-closed on NSE substitution, bad dates, missing notice, invalid Group B basis, unbacked conflict resolution, missing limitations | PASS (`ASK-BSE-05`) |
| W04 Mapping-2 consumes v1.1 fail-closed and preserves byte-identical identity files | PASS (`ASK-BSE-06`) |
| CLI accepts `--bse-listing-date-evidence` v1.1 and refuses embedded top-level sha256 | PASS (`ASK-BSE-07`) |
| Order-7 overlay enforcement for all 6 target issuers, incl. `ASKAUTOLTD` | PASS (overlay test `W12-10`) |
| Order-8 listing-variant supplement matches overlay `D5` authority byte-for-byte | PASS (overlay test `W12-11`) |
| Order-9 parity IPD↔IRR | **0/65** core-field diffs (`status` differs intentionally pre-acceptance) |
| D6 semantic verification (IRR evidence) | **17/17** PASS, 66 listings, three ASK resolutions |

## 6. Remaining limitations (carried, not hidden)

1. **Interim BSE group history is unverified** — Notice 20231113-37 establishes admission-day Group `B ` on
   2023-11-15 and the pinned Wave-3 BSE master establishes `B ` in November 2026; the continuous interim period
   (2023-11-16 → 2026-11-06) was not audited for temporary group transitions
   (`INTERIM_BSE_GROUP_HISTORY_UNVERIFIED`).
2. **The BSE notice is a dynamic HTML form**, so the primary record is preserved as captured bytes plus the
   acceptance record rather than as a stable publisher permalink
   (`BSE_NOTICE_DYNAMIC_HTML_FORMAT`).
3. **IRR `listing-map.json` carries no field distinguishing NSE `Permitted to trade` from full NSE `Listed`**
   (Order-7 §6, item 2). This affects `GRAUWEIL`, not `ASKAUTOLTD`, and is recorded rather than fixed.
4. **The installed host identity set is operator-attested.** 65/65/66 counts and the 17/17 semantic verdict come
   from committed operator evidence; IPD cannot re-observe `C:\iips-data`.
5. **The acceptance record's own `scopeGuard.unapprovedResidualDecisions`** listed the W04 `D4-c` cross-repository
   BSE series representation. That item was subsequently addressed IRR-side by PRs **#707** (exchange-specific
   closed listing-series sets) and **#708** (`seriesVariants` restoration). The acceptance record is deliberately
   **not retro-edited**; this closure records the later fact by reference.
6. **Evidence acceptance ≠ exchange certification.** The owner accepted a specific evidence route; nothing here
   asserts BSE "listing" status beyond what Notice 20231113-37 states.

## 7. What this record does not do

- It does **not** reopen the accepted listing decision, the `D5` treatment, the accepted evidence route, or the
  installed identity set.
- It does **not** claim the historical/raw Dhan vendor qualification (separate Dhan **`W-12`** strand) is complete.
- It does **not** change any CIN, sector, classification, valuation or custody decision, and it does not edit the
  frozen ODR or the acceptance record.
- It does **not** address the 62 synthetic Wave-3 CINs (`DEP-3`, open) or filing custody (`DEP-4`, partial).

## 8. Final disposition

**`DEP-5` — `CLOSED` (2026-12-08).** The `ASKAUTOLTD` `AMBIGUOUS_LISTING` was a series-namespace collision between
a BSE `B` broker observation and an NSE-`EQ`-only listing map. It is resolved by the governed `D5` treatment plus a
declared `["B"]` series variant, a per-listing BSE effective date of `2023-11-15` witnessed by BSE Notice
20231113-37, custody of that notice, and runtime verification (7/7 IPD, 17/17 D6 semantic, 66 listings installed).
The residual limitations above are recorded and scoped; none of them reopens the decision.

**Pinned by:** `tests/w12_dep2_dep5_closure.test.ts`.
