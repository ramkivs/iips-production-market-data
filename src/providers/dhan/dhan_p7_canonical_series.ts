/**
 * Institutional Investment Platform System (IIPS)
 * DHAN-P7 canonical listing-series aliases for BSE cash-equity mappings (W06 INFY gap fix)
 *
 * Governed under: AD-01..AD-18 / AD-CHARTER-2026-01 / AD-12 (Fail Closed) / P04 Identity
 * Mode: PRE_ACCESS / SYNTHETIC / OFFLINE — pure functions, no I/O, no network, no clock.
 *
 * WHY THIS MODULE EXISTS (root cause of the 2026-11-30 W06 INFY 502):
 *   The official Dhan instrument master carries the LISTING series in the NSE rows
 *   (`SERIES=EQ` for cash equity) but carries the BSE *settlement group* (`A`/`B`/…)
 *   in the SERIES column of BSE rows (e.g. line 54791: `BSE,E,500209,INE009A01021,EQUITY,…,A`).
 *   The P7 qualification therefore keyed every BSE_EQ mapping by the BSE group label
 *   (`ISIN:INE009A01021:A`), while the IIPS canonical listing identity for the same
 *   security — the one IRR's listing map emits (`IN:BSE:500209:EQ:EQUITY` →
 *   `ISIN:INE009A01021:EQ`) and the one the W06 quote request carried — uses the
 *   canonical listing series `EQ`. The exact-identity lookup
 *   (`companyId|exchangeSegment|isin|series`) therefore missed for every BSE_EQ
 *   request carrying the canonical series, yielding `UNMAPPED_COMPANY_ID` /
 *   HTTP 502 `UNRESOLVED_INSTRUMENT` even though the authoritative mapping
 *   (BSE_EQ + Dhan securityId `500209`, cross-checked by the compact master and by
 *   P04 `bseScripCode`) was QUALIFIED and loaded.
 *
 * WHAT THIS MODULE DOES:
 *   Derives, per ISIN, the canonical listing series from the QUALIFIED NSE cash-equity
 *   record of the SAME retained P7 manifest (exact-ISIN vendor evidence within the same
 *   authoritative source — never name/symbol matching, never inference). The daemon's
 *   governed registry loader registers that canonical series as an ALIAS of the existing
 *   BSE mapping row, so `resolveExactIdentity(companyId, BSE_EQ, ISIN:<isin>:EQ)`
 *   resolves to the very same registered row (same authoritative dhanSecurityId).
 *
 * WHAT IT NEVER DOES:
 *   - It never creates a new mapping row, never changes a dhanSecurityId, and never
 *     touches the published manifest evidence (the vendor group label stays recorded there).
 *   - It never aliases when the vendor evidence is ambiguous (two different NSE series
 *     for one ISIN) — fail closed, no alias.
 *   - It never aliases across ISINs, companies or segments.
 */

import type { DhanInstrumentMapping } from './dhan_instrument_map.js';

/** Minimal structural view of one P7 qualification-manifest record. */
export interface P7ManifestRecordLike {
  readonly disposition?: unknown;
  readonly exchange?: unknown;
  readonly isin?: unknown;
  readonly series?: unknown;
}

const ISIN_PATTERN = /^[A-Za-z0-9]{12}$/;

/** The exchange series of a mapping, taken only from its canonical securityId — never inferred. */
function seriesOfSecurityId(securityId: string | undefined): string {
  if (typeof securityId !== 'string' || !securityId.trim()) return '';
  const parts = securityId.trim().split(':');
  return parts.length === 3 ? parts[2]!.trim().toUpperCase() : '';
}

/**
 * Builds `isin -> canonical listing series` from the QUALIFIED NSE records of one retained
 * P7 manifest. Deterministic; an ISIN with conflicting NSE series evidence is left out
 * (fail closed — no alias will be derived for it).
 */
export function canonicalListingSeriesByIsin(records: readonly P7ManifestRecordLike[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const record of records) {
    if (record.disposition !== 'QUALIFIED') continue;
    if (typeof record.exchange !== 'string' || record.exchange.trim().toUpperCase() !== 'NSE') continue;
    if (typeof record.isin !== 'string' || !ISIN_PATTERN.test(record.isin.trim())) continue;
    if (typeof record.series !== 'string' || !record.series.trim()) continue;
    const isin = record.isin.trim().toUpperCase();
    const series = record.series.trim().toUpperCase();
    const prior = map.get(isin);
    if (prior !== undefined && prior !== series) {
      map.delete(isin); // ambiguous vendor evidence: fail closed, no alias derivable
      continue;
    }
    map.set(isin, series);
  }
  return map;
}

/**
 * The canonical listing series that should alias a BSE mapping row, or null when no
 * same-ISIN NSE vendor evidence exists (or the row already uses the canonical series).
 * Only BSE rows are considered; NSE rows already carry the listing series.
 */
export function canonicalSeriesAliasForBseMapping(
  mapping: DhanInstrumentMapping,
  canonicalByIsin: ReadonlyMap<string, string>,
): string | null {
  if (mapping.exchange !== 'BSE') return null;
  const isin = typeof mapping.isin === 'string' ? mapping.isin.trim().toUpperCase() : '';
  if (!ISIN_PATTERN.test(isin)) return null;
  const canonical = canonicalByIsin.get(isin);
  if (!canonical) return null;
  if (canonical === seriesOfSecurityId(mapping.securityId)) return null; // already canonical
  return canonical;
}
