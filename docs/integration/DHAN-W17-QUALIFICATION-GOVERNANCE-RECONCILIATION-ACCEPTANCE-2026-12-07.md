# DHAN W-17 / E4 — Qualification Governance Reconciliation: Principal Acceptance and Effective Record

> **Later personal-use status (11 December):** R1, the Thyrocare R2-V observation and the INFY C10 comparison have been completed and accepted for their bounded local scopes. Live `RISK_TIME` is the sole outstanding check within that personal scope. See the [current status](DHAN-W17-PERSONAL-EVIDENCE-STATUS-2026-12-11.md). The 7 December matrix and eight decisions below are preserved as the historical record, not a current statement that those accepted scoped checks remain unmeasured.

**Recorded / effective:** 2026-12-07 (UTC)
**Status:** **ACCEPTED — EFFECTIVE**
**Authority:** Sole Principal / Product Owner / Program Authority — @ramkivs
**Machine-readable twin:** `evidence/dhan-w17-e4/qualification-governance-reconciliation-2026-12-07.json`
**Accepted basis:** [`DHAN-W17-QUALIFICATION-GOVERNANCE-RECONCILIATION-PROPOSED-2026-12-07.md`](./DHAN-W17-QUALIFICATION-GOVERNANCE-RECONCILIATION-PROPOSED-2026-12-07.md), adopted in full, including its complete corrected decision scope and all eight §7 decisions
**Accepted proposal SHA-256:** `5accda3f48b08559f2368dd7fff9ad5cf431df83d981081dfc700a5550d4cdc8`
**Accepted proposal machine twin:** `evidence/dhan-w17-e4/qualification-governance-reconciliation-proposed-2026-12-07.json` (revision `2026-12-07.proposed.2`)
**Current W-17 qualification:** **`NOT_VENDOR_QUALIFIED` — unchanged**
**Vendor activity / authorization by this acceptance:** **none**

> The Principal explicitly accepts the complete corrected governance reconciliation named above, including all eight decisions in §7. The proposal is adopted in full by reference; this acceptance act records its effective status without rewriting its source text or any historical evidence. Acceptance is effective on the date recorded above. The exact time of acceptance was not supplied and is not inferred.

## 1. Acceptance and scope

The Principal accepts the proposal's complete text, decision scope, active qualification matrix, evidence specifications, preservation provisions and authority checklist. The accepted proposal and its SHA-256 identify the exact document adopted. Its machine-readable proposal twin is retained as the accurate pre-acceptance record; this accepted record is its additive, effective successor.

This acceptance resolves the proposal's authority-pending status only. It does **not** close any evidence gate, approve a vendor request, qualify Dhan, promote W-17, or amend any historical finding. The exact substantive scope and requirements are the accepted proposal's §§1–6 and §8, together with the eight decisions reproduced below.

## 2. The eight accepted decisions

Each statement below reproduces a §7 decision from the accepted proposal. **All eight are accepted and effective**, with no wording or scope change:

- [x] C10a is accepted as a standing provider limitation: `providerResponseTimestamp` is not declared, and no vendor-side publication latency is claimed.
- [x] C10b remains open until R1 repeat-read/revision, R2-V vendor-level adjustment-mechanism evidence, and R2-I instrument-specific adjustment applicability for the named claim pass.
- [x] A complete window longer than two sessions remains a C10 gate, with independent official exchange OHLCV reconciliation for every returned candle; a representative sample alone is insufficient.
- [x] Intraday intervals remain withdrawn from qualification for the declared daily-only deployment, without deleting historical C10/C12 findings.
- [x] Qualification claims are instrument-/listing-/route-/interval-/window-specific, not provider-wide.
- [x] Effective vendor request-window limit is W-18/depth work, not a W-17 E4 qualification gate; the planning-manifest closure wording is superseded only to that extent.
- [x] C9 historical age criterion remains superseded; live freshness remains assigned to D01.
- [x] Overall status remains `NOT_VENDOR_QUALIFIED` until R1, R2-V, R2-I and the agreed C10 coverage gates pass and a later authoritative acceptance is issued.

The existing interval-withdrawal scope guard remains exactly as accepted: a new intraday consumer or a shared-host, multi-user, or production deployment reopens the intraday requirement and requires a new scope decision. Scope withdrawal remains a decision about obligation, not proof of capability.

## 3. Effective current status

| Item | Effective status |
|---|---|
| Governance reconciliation | **ACCEPTED — EFFECTIVE** as of 2026-12-07 UTC |
| C10a provider timestamp | **ACCEPTED PROVIDER LIMITATION**; no vendor-side publication-latency claim |
| C10b R1 repeat-read / revision | **OPEN — evidence not measured**; implementation fields and pairwise acceptance rules are in adopted proposal §§3.2 and 5 |
| C10b R2-V vendor adjustment mechanism | **OPEN — evidence not measured**; bounded to the observed route/version/interval/event type |
| C10b R2-I INFY-specific adjustment application | **OPEN — evidence not measured**; another instrument cannot qualify INFY |
| THYROCARE 2025 bonus | **Candidate only**; governed identity/event validation and successful vendor-reaching evidence remain prerequisites |
| Broader-window C10 (>2 sessions) | **OPEN**; every returned candle requires independent official exchange OHLCV reconciliation; sampling does not close the gate |
| Intraday intervals | **Withdrawn from the current declared deployment's qualification obligation**; historical findings preserved |
| Effective historical request-span limit | **W-18/depth work**, not a W-17 E4 gate |
| C9 historical age-based freshness | **Superseded**; current-day freshness remains D01-owned |
| C12 / vendor qualification | **NOT_MET / `NOT_VENDOR_QUALIFIED`**; promotion withheld |

The active evidence gates remain exactly **R1, R2-V, R2-I, and broader-window C10**. The technical details, evidence fields, exclusions, and acceptance conditions are those in the adopted proposal; this record does not relax or replace them.

## 4. Preservation, no execution, and non-effects

This accepted governance decision is additive. The proposal, its proposed machine twin, attempt-1/2/3 records, Dec. 4 observations/captures/validations, NSE corroboration, Dec. 5 scope decision/correction, historical C10/C12 fields, and planning-manifest values remain unmodified. The old proposal status is preserved as the status at the time it was recorded; this document is the accepted/effective successor.

This acceptance:

- authorizes **no** Dhan or other vendor request;
- authorizes **no** qualification execution or promotion;
- consumes **zero** request quota;
- changes **no** validator, schema, application code, or test;
- does not make the proposed R1, R2-V, R2-I, or C10 results pass;
- does not change `NOT_VENDOR_QUALIFIED`.

A later qualification-status change requires the active gates to pass and a separate authoritative acceptance of that resulting evidence. No qualification execution is authorized by this record.

## 5. Record integrity

The accepted governance body is adopted from the proposal revision identified above. The following bindings make the decision auditable:

| Artifact | Role | SHA-256 |
|---|---|---|
| `docs/integration/DHAN-W17-QUALIFICATION-GOVERNANCE-RECONCILIATION-PROPOSED-2026-12-07.md` | Complete corrected decision basis adopted by the Principal | `5accda3f48b08559f2368dd7fff9ad5cf431df83d981081dfc700a5550d4cdc8` |
| `evidence/dhan-w17-e4/qualification-governance-reconciliation-proposed-2026-12-07.json` | Machine-readable pre-acceptance twin; retained unchanged as the proposal record | `cbbaeedb6e6d4a18890f1b5e17021762416861403085bcea29e91ed68b4edcf7` |
| `evidence/dhan-w17-e4/qualification-governance-reconciliation-2026-12-07.json` | Accepted/effective machine-readable authority record | See file digest in repository history |

**Effective disposition:** `ACCEPTED — EFFECTIVE`; W-17 remains **`NOT_VENDOR_QUALIFIED`** pending R1, R2-V, R2-I and broader-window C10 evidence and a later qualification acceptance.
