import type { Migration } from '../migration_ledger.js';

/**
 * Gate 3 — Migration 009: durable listing exchange on holdings.
 *
 * Additive and nullable. `exchange` stores the listing exchange exactly as the
 * broker import row carried it (`NSE` or `BSE`). Before this migration the
 * exchange a holding was qualified against was used at import and then dropped
 * at the persistence boundary, so a later read could not state which exchange a
 * stored security identity belonged to. SQL NULL is the explicit "the import row
 * carried no exchange" fact for legacy rows and for rows whose broker file did
 * not report one — no exchange is ever inferred, backfilled or defaulted by this
 * migration.
 *
 * Purely additive: no existing column, row or meaning is changed. The column is
 * appended after `reconciliation_state` (migration 007), so every positional
 * writer that names its columns explicitly keeps its exact current behaviour.
 */
export const migration009HoldingExchange: Migration = {
  id: '009_holding_exchange',
  sql: `
ALTER TABLE portfolio_holdings ADD COLUMN exchange TEXT;
`,
};
