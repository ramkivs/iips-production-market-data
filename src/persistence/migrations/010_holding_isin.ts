import type { Migration } from '../migration_ledger.js';

/**
 * Gate 3 — Migration 010: optional user-entered ISIN on holdings.
 *
 * Additive and nullable. `isin` stores an optional, user-entered,
 * non-authoritative ISIN observation (normalized uppercase ISO 6166). It is
 * never used to derive `security_identity`, company identity, issuer
 * verification, listing exchange, or valuation eligibility. SQL NULL means no
 * ISIN was supplied (including all legacy rows); no ISIN is ever inferred,
 * backfilled, or defaulted from a symbol.
 *
 * Purely additive: no existing column, row or meaning is changed. The column is
 * appended after `exchange` (migration 009), so every positional writer that
 * names its columns explicitly keeps its exact current behaviour.
 */
export const migration010HoldingIsin: Migration = {
  id: '010_holding_isin',
  sql: `
ALTER TABLE portfolio_holdings ADD COLUMN isin TEXT;
`,
};
