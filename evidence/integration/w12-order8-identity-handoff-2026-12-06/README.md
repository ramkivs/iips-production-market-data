# W12 Order 8 — Governed Three-File IRR Identity Handoff (`2026-12-06`)

- **Status:** **GENERATED & STAGED ONLY** *(IRR validation / `--preflight`, `--execute`, install, `--verify-only`, runtime probes, and activation have **NOT** been run).*
- **Mapping:** `IPD-IRR-IDENTITY-EXPORT-MAPPING-2`
- **Delivery scope:** `PORTFOLIO_SUBSET` (`65` active holdings, derived deterministically from `w12_governed_overlay_65.json`)
- **Supplements bound (all SHA-256s bound in `rosterLabel` and `provisioning-report.json`):**
  - `evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_issuer_key_supplement_v1.json` (`8546bd8f...`, `64` CIN entries; `BANKBARODA` excluded)
  - `evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_sector_mapping_supplement_v1.json` (`e01f2974...`, `65` entries)
  - `evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_listing_variant_supplement_v1.json` (`2845f552...`, `1` entry: `ASKAUTOLTD` ODR `D5` `seriesVariants: ["B"]` + broker lineage `ISIN:INE491J01022:B` in `sourceRef`)
- **Existing authority artifacts modified:** **None** (`w12_governed_overlay_65.json`, `pa_decisions_w12_supplement.json`, `manifest.json`, `W12-ODR-GROUP1-2026-12-06.md`, and both prior supplements remain byte-identical).

## Contents

| Path | Bytes | SHA-256 |
|---|---:|---|
| `identity/eligible-roster.json` | 38,407 | `2274784bece6045a9b9ad943f09a616b0782c527dbae25afd578768ff21a136b` |
| `identity/listing-map.json` | 35,896 | `5bf86195bf3a17c230857e0af7e24a7d9db3078abaf07024bff5e3f53fa65cc2` |
| `identity/corporate-actions.json` | 70 | `d6bc14d1b676260bb0f1c2280e62956d3f6a7e07b9b9265a73b49f821185ffcd` |
| `provisioning-report.json` | 10,598 | `e01e963cb65c3ed7e7d47bb31a210538bb83e2c1972de9f1c3879bc3e9a069d0` |
| `scope-65-isins.txt` | 845 | `0f9dd16cb545eba862b10dd7c9e28008b0d5e049664af7e7649f0e99411b80c1` |
| `manifest.json` | — | Companion handoff digest manifest |

## Reproduce

```bash
python3 scripts/build_w12_listing_variant_supplement.py --check
npm run build
node scripts/provision-irr-identity-sources.mjs generate \
  --staging evidence/integration/w12-order8-identity-handoff-2026-12-06 \
  --mapping-version IPD-IRR-IDENTITY-EXPORT-MAPPING-2 \
  --delivery-scope PORTFOLIO_SUBSET \
  --scope-isins evidence/integration/w12-order8-identity-handoff-2026-12-06/scope-65-isins.txt \
  --p7 evidence/dhan-p7/qualification-manifest.json \
  --issuer-key-supplement evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_issuer_key_supplement_v1.json \
  --sector-mapping-supplement evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_sector_mapping_supplement_v1.json \
  --listing-variant-supplement evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_listing_variant_supplement_v1.json \
  --required-isins evidence/integration/w12-order8-identity-handoff-2026-12-06/scope-65-isins.txt \
  --accept-withheld 2
```
