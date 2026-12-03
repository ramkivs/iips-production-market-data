/**
 * INFY exchange-persistence correction — targeted regression suite.
 *
 * WHAT THIS SUITE PROVES
 *   The listing exchange a broker import row carried (`NSE` / `BSE`) survives
 *   the persistence boundary and is read back verbatim, instead of being used
 *   at import and then dropped. Before migration 009 the durable schema had no
 *   `exchange` column, so a stored security identity could not state which
 *   exchange it was qualified against. This suite pins:
 *     - migration 009 is additive and nullable (legacy rows keep NULL);
 *     - the broker-import mapping carries NSE / BSE / absent exchange verbatim;
 *     - the plain import, the daily full-snapshot path and the v2 snapshot path
 *       all persist and read back NSE, BSE and null exchange;
 *     - a daily-snapshot carry-forward keeps the exchange of the last observation;
 *     - the daily path retains per-holding qualification evidence through the
 *       existing mechanism, covering every holding of the revision;
 *     - restore preserves exchange;
 *     - a non-conforming exchange is refused at write and at read (never defaulted).
 *
 * FIXTURES
 *   Everything runs against a REAL in-memory SQLite store built from the shipped
 *   `GATE3_MIGRATIONS` chain. The company-identity resolver is a deterministic
 *   fixture; the P04 master and P7 registry are SYNTHETIC (built here, never the
 *   tracked corpus), so the qualified INFY-on-NSE-and-BSE case is reproducible
 *   without depending on the published registry's contents. Quantities/prices
 *   are invented. Nothing here touches a production database or the governed
 *   resolver's authority.
 */
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ensureMigrations } from '../src/persistence/migration_ledger.js';
import { GATE3_MIGRATIONS } from '../src/ipc/entrypoint.js';
import {
  DurablePortfolioStore,
  InvalidPortfolioRequestError,
  ContractEnvelopeViolationError,
  type OwnerRef,
} from '../src/persistence/portfolio_store.js';
import {
  persistBrokerImport,
  mapBrokerImportHoldingsWithQualification,
  persistHoldingsSnapshotV2,
  type ResolvedBrokerImportHolding,
  type SnapshotSaveV2Request,
} from '../src/persistence/brokerImportPersistence.js';
import { persistDailySnapshot, deriveImportId } from '../src/persistence/daily_snapshot_import.js';
import type { BrokerImportHolding, BrokerImportRequest } from '../src/contracts/broker_import_ipc.js';
import type { BrokerObservationResolver } from '../src/identity/broker_observation_resolver.js';
import { SecurityMaster } from '../src/identity/security_master.js';
import { DhanInstrumentRegistry, type DhanInstrumentMapping } from '../src/providers/dhan/dhan_instrument_map.js';
import { verifyAuditChain } from '../src/persistence/audit.js';

const OWNER: OwnerRef = { canonicalOwnerId: 'exchange-owner', tenantId: 'exchange-tenant' };
const OPERATOR = OWNER.canonicalOwnerId;
const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);
const IMPORTED_AT = '2026-12-01T10:00:00.000Z';

/** INFY: listed on BOTH NSE and BSE, the security the correction is named for. */
const INFY = { symbol: 'INFY', isin: 'INE009A01021', companyId: 'EQ_INFY_IN', securityId: 'ISIN:INE009A01021:EQ' };

/** Deterministic company-identity fixture: INFY maps to its master companyId. */
const fixtureResolver: BrokerObservationResolver = {
  resolve(observation) {
    const symbol = String((observation as { symbol: string }).symbol);
    if (symbol.startsWith('UNK')) {
      return { status: 'UNMAPPED', reason: `MISSING_P7_MAPPING:${symbol}`, sourceRevision: 'FIXTURE' } as ReturnType<BrokerObservationResolver['resolve']>;
    }
    const companyId = symbol === 'INFY' || symbol === 'INFY-BSE' ? INFY.companyId : `company-${symbol}`;
    return { status: 'RESOLVED', companyId, sourceRevision: 'FIXTURE' } as ReturnType<BrokerObservationResolver['resolve']>;
  },
};

/** SYNTHETIC P04 master: INFY with ACTIVE NSE and BSE listings. */
function syntheticMaster(): SecurityMaster {
  const master = new SecurityMaster();
  master.registerEntity({
    companyId: INFY.companyId,
    isin: INFY.isin,
    companyName: 'Infosys Limited',
    industry: 'IT',
    sector: 'Technology',
    effectiveFrom: '2026-01-01',
    listings: [
      { exchange: 'NSE', symbol: 'INFY', status: 'ACTIVE', lotSize: 1, tickSize: 0.05 },
      { exchange: 'BSE', symbol: 'INFY', scripCode: '500209', status: 'ACTIVE', lotSize: 1, tickSize: 0.05 },
    ],
  });
  return master;
}

/** SYNTHETIC P7 mapping (fixture provenance; no fabricated provider verification). */
function syntheticMapping(exchange: 'NSE' | 'BSE'): DhanInstrumentMapping {
  return {
    companyId: INFY.companyId,
    isin: INFY.isin,
    securityId: INFY.securityId,
    exchange,
    symbol: 'INFY',
    exchangeSegment: exchange === 'NSE' ? 'NSE_EQ' : 'BSE_EQ',
    dhanSecurityId: `SYNTHETIC-INFY-${exchange}`,
    mappingProvenance: 'SYNTHETIC_PRE_ACCESS_FIXTURE',
    instrumentType: 'EQUITY',
    active: true,
  };
}

function syntheticRegistry(): DhanInstrumentRegistry {
  const registry = new DhanInstrumentRegistry();
  registry.register(syntheticMapping('NSE'));
  registry.register(syntheticMapping('BSE'));
  return registry;
}

const mapOptions = () => ({ securityMaster: syntheticMaster(), registry: syntheticRegistry() });

interface Harness {
  readonly db: DatabaseSync;
  readonly store: DurablePortfolioStore;
}

function newHarness(migrations = GATE3_MIGRATIONS, owner: OwnerRef = OWNER): Harness {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  ensureMigrations(db, migrations);
  db.prepare(
    "INSERT INTO local_principal_bindings (binding_id, principal_label, status, created_at, updated_at, revoked_at) VALUES ('b1','operator','ACTIVE',?,?,NULL)",
  ).run(IMPORTED_AT, IMPORTED_AT);
  db.prepare(
    "INSERT INTO local_principal_memberships (membership_id, binding_id, tenant_id, canonical_owner_id, status, created_at, updated_at, revoked_at) VALUES ('m1','b1',?,?,'ACTIVE',?,?,NULL)",
  ).run(owner.tenantId, owner.canonicalOwnerId, IMPORTED_AT, IMPORTED_AT);
  const store = new DurablePortfolioStore(db, undefined, { revisionCap: 500 });
  return { db, store };
}

function brokerHolding(symbol: string, overrides: Partial<BrokerImportHolding> = {}): BrokerImportHolding {
  const quantity = overrides.quantity ?? 10;
  const currentPrice = overrides.currentPrice ?? 110;
  return {
    symbol,
    isin: INFY.isin,
    exchange: 'NSE',
    series: 'EQ',
    quantity,
    averageBuyPrice: 100,
    currentPrice,
    marketValue: quantity * currentPrice,
    weightPercentage: 0,
    active: quantity > 0,
    sourceBroker: 'DHAN',
    lineageDigest: DIGEST_A,
    ...overrides,
  };
}

function importRequest(portfolioId: string, holdings: BrokerImportHolding[], overrides: Partial<BrokerImportRequest> = {}): BrokerImportRequest {
  return {
    portfolioId,
    expectedRevision: 0,
    holdings,
    contentDigest: DIGEST_A,
    fileName: `${portfolioId}.csv`,
    sourceBroker: 'DHAN',
    importedAt: IMPORTED_AT,
    ...overrides,
  };
}

function storedExchange(db: DatabaseSync, portfolioId: string, revision: number, symbol: string, owner: OwnerRef = OWNER): unknown {
  const row = db
    .prepare('SELECT exchange FROM portfolio_holdings WHERE canonical_owner_id = ? AND portfolio_id = ? AND revision = ? AND symbol = ?')
    .get(owner.canonicalOwnerId, portfolioId, revision, symbol) as { exchange: unknown } | undefined;
  return row?.exchange;
}

function storedReconciliationState(db: DatabaseSync, portfolioId: string, revision: number, symbol: string): unknown {
  const row = db
    .prepare('SELECT reconciliation_state FROM portfolio_holdings WHERE canonical_owner_id = ? AND portfolio_id = ? AND revision = ? AND symbol = ?')
    .get(OWNER.canonicalOwnerId, portfolioId, revision, symbol) as { reconciliation_state: unknown } | undefined;
  return row?.reconciliation_state;
}

describe('migration 009 — additive nullable exchange', () => {
  it('adds a nullable exchange column and leaves every pre-009 row NULL', () => {
    // Build a pre-009 database and populate one holding with the pre-009 write
    // vocabulary (raw SQL — the current store names the 009 column). This is the
    // exact state the additive migration upgrades FROM.
    const h = newHarness(GATE3_MIGRATIONS.slice(0, 8));
    const now = IMPORTED_AT;
    h.db.prepare(
      "INSERT INTO portfolios (portfolio_id,canonical_owner_id,tenant_id,portfolio_name,current_revision,status,created_at,updated_at,deleted_at) VALUES ('p-legacy',?,?,'legacy',1,'ACTIVE',?,?,NULL)",
    ).run(OWNER.canonicalOwnerId, OWNER.tenantId, now, now);
    h.db.prepare(
      "INSERT INTO portfolio_revisions (portfolio_id,canonical_owner_id,revision,operation,total_market_value,weight_sum_percentage,holdings_count,provenance_digest,content_digest,created_at) VALUES ('p-legacy',?,1,'INITIAL',1100,100,1,?,?,?)",
    ).run(OWNER.canonicalOwnerId, DIGEST_B, DIGEST_A, now);
    h.db.prepare(
      "INSERT INTO portfolio_holdings (canonical_owner_id,portfolio_id,revision,holding_key,symbol,company_id,quantity,average_buy_price,current_price,market_value,weight_percentage,active,source_broker,lineage_digest,identity_status,resolution_disposition,created_at) VALUES (?,'p-legacy',1,'INFY','INFY',?,10,100,110,1100,100,1,'DHAN',?,'RESOLVED','CANONICAL_P04',?)",
    ).run(OWNER.canonicalOwnerId, INFY.companyId, DIGEST_A, now);
    const before = h.db.prepare('SELECT symbol, quantity, market_value FROM portfolio_holdings').all();
    // Upgrade to the full chain (009 appended).
    ensureMigrations(h.db, GATE3_MIGRATIONS);
    const columns = h.db.prepare('PRAGMA table_info(portfolio_holdings)').all() as Array<{ name: string; type: string; notnull: number }>;
    const exchange = columns.find((c) => c.name === 'exchange');
    assert.ok(exchange, 'exchange column exists');
    assert.equal(exchange!.type, 'TEXT');
    assert.equal(exchange!.notnull, 0, 'exchange is nullable');
    // The pre-existing row is unchanged and its exchange is NULL (never inferred).
    assert.deepEqual(h.db.prepare('SELECT symbol, quantity, market_value FROM portfolio_holdings').all(), before);
    assert.equal(storedExchange(h.db, 'p-legacy', 1, 'INFY'), null);
    // Readback omits exchange for a legacy row (no fabricated value).
    const read = h.store.get(OWNER, 'p-legacy').holdings[0];
    assert.equal('exchange' in read, false);
  });
});

describe('broker-import mapping carries the exchange verbatim', () => {
  it('maps NSE, BSE and absent exchange into HoldingInput and keeps observedExchange', () => {
    const resolved: ResolvedBrokerImportHolding[] = [
      { ...brokerHolding('INFY', { exchange: 'NSE' }), companyId: INFY.companyId, identityStatus: 'RESOLVED', resolutionDisposition: 'CANONICAL_P04' },
      { ...brokerHolding('INFY-BSE', { exchange: 'BSE' }), companyId: INFY.companyId, identityStatus: 'RESOLVED', resolutionDisposition: 'CANONICAL_P04' },
      { ...brokerHolding('NOEX', { exchange: undefined }), companyId: 'company-NOEX', identityStatus: 'RESOLVED', resolutionDisposition: 'CANONICAL_P04' },
    ];
    const { holdings, qualification } = mapBrokerImportHoldingsWithQualification(resolved, mapOptions());
    const bySymbol = new Map(holdings.map((h) => [h.symbol, h]));
    assert.equal(bySymbol.get('INFY')!.exchange, 'NSE');
    assert.equal(bySymbol.get('INFY-BSE')!.exchange, 'BSE');
    assert.equal('exchange' in bySymbol.get('NOEX')!, false, 'absent exchange stays absent');
    // The qualified INFY identities are stored for BOTH exchanges.
    assert.equal(bySymbol.get('INFY')!.securityIdentity?.securityId, INFY.securityId);
    assert.equal(bySymbol.get('INFY-BSE')!.securityIdentity?.securityId, INFY.securityId);
    const q = new Map(qualification.map((entry) => [entry.symbol, entry]));
    assert.equal(q.get('INFY')!.observedExchange, 'NSE');
    assert.equal(q.get('INFY-BSE')!.observedExchange, 'BSE');
    assert.equal(q.get('NOEX')!.observedExchange, null);
    assert.equal(q.get('INFY')!.securityIdentityStatus, 'QUALIFIED');
    assert.equal(q.get('INFY-BSE')!.securityIdentityStatus, 'QUALIFIED');
  });
});

describe('plain broker import persists and reads back NSE / BSE / null exchange', () => {
  let h: Harness;
  beforeEach(() => { h = newHarness(); });

  it('commits the exchange verbatim and reads it back through portfolio.get', () => {
    const outcome = persistBrokerImport(
      h.store, OWNER,
      importRequest('p-plain', [
        brokerHolding('INFY', { exchange: 'NSE' }),
        brokerHolding('INFY-BSE', { exchange: 'BSE' }),
        brokerHolding('NOEX', { exchange: undefined }),
      ]),
      fixtureResolver, mapOptions(),
    );
    assert.equal(outcome.ok, true);
    // Durable column values.
    assert.equal(storedExchange(h.db, 'p-plain', 1, 'INFY'), 'NSE');
    assert.equal(storedExchange(h.db, 'p-plain', 1, 'INFY-BSE'), 'BSE');
    assert.equal(storedExchange(h.db, 'p-plain', 1, 'NOEX'), null);
    // Readback projection.
    const read = new Map(h.store.get(OWNER, 'p-plain').holdings.map((holding) => [holding.symbol, holding]));
    assert.equal(read.get('INFY')!.exchange, 'NSE');
    assert.equal(read.get('INFY-BSE')!.exchange, 'BSE');
    assert.equal('exchange' in read.get('NOEX')!, false);
  });
});

describe('daily full-snapshot import persists and reads back NSE / BSE / null exchange', () => {
  let h: Harness;
  beforeEach(() => { h = newHarness(); });

  function runDaily(request: BrokerImportRequest, observationTime = request.importedAt) {
    return persistDailySnapshot(h.store, h.db, OWNER, request, {
      resolver: fixtureResolver,
      mapOptions: mapOptions(),
      operator: OPERATOR,
      observationTime,
    });
  }

  it('persists NSE, BSE and null exchange on the first snapshot and reads them back', () => {
    const outcome = runDaily(importRequest('p-daily', [
      brokerHolding('INFY', { exchange: 'NSE' }),
      brokerHolding('INFY-BSE', { exchange: 'BSE' }),
      brokerHolding('NOEX', { exchange: undefined }),
    ], { importId: deriveImportId(DIGEST_A, IMPORTED_AT, OPERATOR) }));
    assert.equal(outcome.ok, true);
    assert.equal(outcome.ok === true ? outcome.revision : 0, 1);
    assert.equal(storedExchange(h.db, 'p-daily', 1, 'INFY'), 'NSE');
    assert.equal(storedExchange(h.db, 'p-daily', 1, 'INFY-BSE'), 'BSE');
    assert.equal(storedExchange(h.db, 'p-daily', 1, 'NOEX'), null);
    const read = new Map(h.store.get(OWNER, 'p-daily').holdings.map((holding) => [holding.symbol, holding]));
    assert.equal(read.get('INFY')!.exchange, 'NSE');
    assert.equal(read.get('INFY-BSE')!.exchange, 'BSE');
    assert.equal('exchange' in read.get('NOEX')!, false);
    // The qualification outcome is surfaced and durably recorded.
    assert.equal(outcome.ok === true ? outcome.securityIdentityQualification?.durableRecord : '', 'RECORDED');
  });

  it('carries the exchange of an absent holding forward unchanged into the successor revision', () => {
    // Revision 1 observes INFY on NSE and INFY-BSE on BSE.
    const first = runDaily(importRequest('p-carry', [
      brokerHolding('INFY', { exchange: 'NSE' }),
      brokerHolding('INFY-BSE', { exchange: 'BSE' }),
    ], { importId: deriveImportId(DIGEST_A, IMPORTED_AT, OPERATOR) }));
    assert.equal(first.ok, true);
    // Revision 2 observes ONLY INFY-BSE; INFY (NSE) is absent and carried forward.
    const dayTwo = '2026-12-02T10:00:00.000Z';
    const second = runDaily(importRequest('p-carry', [
      brokerHolding('INFY-BSE', { exchange: 'BSE', quantity: 12 }),
    ], {
      expectedRevision: 1,
      contentDigest: DIGEST_B,
      importedAt: dayTwo,
      importId: deriveImportId(DIGEST_B, dayTwo, OPERATOR),
    }), dayTwo);
    assert.equal(second.ok, true);
    assert.equal(second.ok === true ? second.revision : 0, 2);
    // The absent NSE holding keeps its last observed exchange.
    assert.equal(storedExchange(h.db, 'p-carry', 2, 'INFY'), 'NSE');
    assert.equal(storedExchange(h.db, 'p-carry', 2, 'INFY-BSE'), 'BSE');
    const read = new Map(h.store.get(OWNER, 'p-carry').holdings.map((holding) => [holding.symbol, holding]));
    assert.equal(read.get('INFY')!.exchange, 'NSE');
    assert.equal(read.get('INFY-BSE')!.exchange, 'BSE');
    // reconciliation_state is a stored column (not part of the get projection).
    assert.equal(storedReconciliationState(h.db, 'p-carry', 2, 'INFY'), 'ABSENT_FROM_LATEST_SNAPSHOT');
    assert.equal(storedReconciliationState(h.db, 'p-carry', 2, 'INFY-BSE'), 'OBSERVED_IN_SNAPSHOT');
  });

  it('retains per-holding qualification evidence covering every holding of the revision', () => {
    const outcome = runDaily(importRequest('p-evidence', [
      brokerHolding('INFY', { exchange: 'NSE' }),
      brokerHolding('INFY-BSE', { exchange: 'BSE' }),
      brokerHolding('NOEX', { exchange: undefined }),
    ], { importId: deriveImportId(DIGEST_A, IMPORTED_AT, OPERATOR) }));
    assert.equal(outcome.ok, true);
    const records = h.store.brokerImportQualificationRecords(OWNER, 'p-evidence');
    assert.equal(records.length, 1);
    const record = records[0];
    assert.equal(record.revision, 1);
    assert.equal(record.holdings.length, 3, 'the record covers every persisted holding');
    const q = new Map(record.holdings.map((entry) => [entry.symbol, entry]));
    assert.equal(q.get('INFY')!.observedExchange, 'NSE');
    assert.equal(q.get('INFY-BSE')!.observedExchange, 'BSE');
    assert.equal(q.get('NOEX')!.observedExchange, null);
    assert.equal(q.get('INFY')!.securityIdentityStatus, 'QUALIFIED');
    assert.equal(q.get('INFY-BSE')!.securityIdentityStatus, 'QUALIFIED');
    // The audit chain that retains the record verifies.
    assert.equal(verifyAuditChain(h.db), true);
  });

  it('records a carried-forward holding as not re-qualified, with its carried identity and no observed exchange', () => {
    runDaily(importRequest('p-carry-evidence', [
      brokerHolding('INFY', { exchange: 'NSE' }),
    ], { importId: deriveImportId(DIGEST_A, IMPORTED_AT, OPERATOR) }));
    const dayTwo = '2026-12-02T10:00:00.000Z';
    // Revision 2 observes a different holding; INFY is carried forward.
    runDaily(importRequest('p-carry-evidence', [
      brokerHolding('INFY-BSE', { exchange: 'BSE' }),
    ], {
      expectedRevision: 1,
      contentDigest: DIGEST_B,
      importedAt: dayTwo,
      importId: deriveImportId(DIGEST_B, dayTwo, OPERATOR),
    }), dayTwo);
    const records = h.store.brokerImportQualificationRecords(OWNER, 'p-carry-evidence');
    const record = records.find((r) => r.revision === 2)!;
    assert.ok(record);
    assert.equal(record.holdings.length, 2);
    const carried = record.holdings.find((entry) => entry.symbol === 'INFY')!;
    assert.equal(carried.qualificationAttempted, false);
    assert.equal(carried.observedExchange, null, 'today\'s file carried no identifiers for the absent row');
    assert.equal(carried.securityId, INFY.securityId, 'the carried identity is stated');
    assert.equal(carried.securityIdentityStatus, 'BROKER_SUPPLIED_UNQUALIFIED');
    const observed = record.holdings.find((entry) => entry.symbol === 'INFY-BSE')!;
    assert.equal(observed.observedExchange, 'BSE');
    assert.equal(observed.securityIdentityStatus, 'QUALIFIED');
    assert.equal(verifyAuditChain(h.db), true);
  });
});

describe('v2 snapshot path persists and reads back exchange', () => {
  // The v2 holdings lifecycle is bound to the designated D02 holdings owner.
  const HOLDINGS_OWNER: OwnerRef = { canonicalOwnerId: 'owner-4dc756b3', tenantId: 'ipd-personal-local' };
  it('carries NSE / BSE / null exchange through saveSnapshotV2 and getV2', () => {
    const h = newHarness(GATE3_MIGRATIONS, HOLDINGS_OWNER);
    const created = h.store.createEmptySnapshot(HOLDINGS_OWNER, { portfolioName: 'v2' });
    const request: SnapshotSaveV2Request = {
      portfolioId: created.portfolioId,
      expectedRevision: 1,
      holdings: [
        { symbol: 'INFY', isin: INFY.isin, exchange: 'NSE', quantity: 10, averageBuyPrice: 100, currentPrice: 110, marketValue: 1100, weightPercentage: 60, active: true, sourceBroker: 'DHAN' },
        { symbol: 'INFY-BSE', isin: INFY.isin, exchange: 'BSE', quantity: 5, averageBuyPrice: 100, currentPrice: 110, marketValue: 550, weightPercentage: 30, active: true, sourceBroker: 'DHAN' },
        { symbol: 'NOEX', quantity: 2, averageBuyPrice: 100, currentPrice: 110, marketValue: 220, weightPercentage: 10, active: true, sourceBroker: 'DHAN' },
      ],
      contentDigest: DIGEST_A,
      broker: 'DHAN',
      sourceEvidence: { fileName: 'v2.csv', sourceBroker: 'DHAN', importedAt: IMPORTED_AT, evidenceRecordDigest: DIGEST_B },
    };
    const outcome = persistHoldingsSnapshotV2(h.store, HOLDINGS_OWNER, request, fixtureResolver);
    assert.equal(outcome.ok, true);
    assert.equal(storedExchange(h.db, created.portfolioId, 2, 'INFY', HOLDINGS_OWNER), 'NSE');
    assert.equal(storedExchange(h.db, created.portfolioId, 2, 'INFY-BSE', HOLDINGS_OWNER), 'BSE');
    assert.equal(storedExchange(h.db, created.portfolioId, 2, 'NOEX', HOLDINGS_OWNER), null);
    const read = new Map(h.store.getV2(HOLDINGS_OWNER, created.portfolioId).holdings.map((holding) => [holding.symbol, holding]));
    assert.equal(read.get('INFY')!.exchange, 'NSE');
    assert.equal(read.get('INFY-BSE')!.exchange, 'BSE');
    assert.equal('exchange' in read.get('NOEX')!, false);
  });
});

describe('exchange guards — refused at write and at read, never defaulted', () => {
  let h: Harness;
  beforeEach(() => { h = newHarness(); });

  it('refuses a write whose exchange is outside the closed NSE/BSE vocabulary', () => {
    const bad = {
      symbol: 'INFY', companyId: INFY.companyId, quantity: 10, averageBuyPrice: 100, currentPrice: 110,
      marketValue: 1100, weightPercentage: 100, active: true, sourceBroker: 'DHAN', lineageDigest: DIGEST_A,
      identityStatus: 'RESOLVED', resolutionDisposition: 'CANONICAL_P04', exchange: 'MCX' as unknown as 'NSE',
    };
    assert.throws(
      () => h.store.create(OWNER, 'p-bad', { holdings: [bad], provenanceDigest: DIGEST_B, contentDigest: DIGEST_A }),
      InvalidPortfolioRequestError,
    );
    assert.deepEqual(h.db.prepare('SELECT portfolio_id FROM portfolios').all(), []);
  });

  it('refuses a read whose stored exchange is non-conforming instead of projecting it', () => {
    h.store.create(OWNER, 'p-poison', {
      holdings: [{
        symbol: 'INFY', companyId: INFY.companyId, quantity: 10, averageBuyPrice: 100, currentPrice: 110,
        marketValue: 1100, weightPercentage: 100, active: true, sourceBroker: 'DHAN', lineageDigest: DIGEST_A,
        identityStatus: 'RESOLVED', resolutionDisposition: 'CANONICAL_P04', exchange: 'NSE',
      }],
      provenanceDigest: DIGEST_B, contentDigest: DIGEST_A,
    });
    // Corrupt the stored value behind the store's back.
    h.db.prepare("UPDATE portfolio_holdings SET exchange = 'MCX' WHERE symbol = 'INFY'").run();
    assert.throws(() => h.store.get(OWNER, 'p-poison'), ContractEnvelopeViolationError);
  });
});

describe('restore preserves the persisted exchange', () => {
  it('carries exchange into the restored revision', () => {
    const h = newHarness();
    h.store.create(OWNER, 'DEFAULT_PORTFOLIO', {
      holdings: [{
        symbol: 'INFY', companyId: INFY.companyId, quantity: 10, averageBuyPrice: 100, currentPrice: 110,
        marketValue: 1100, weightPercentage: 100, active: true, sourceBroker: 'DHAN', lineageDigest: DIGEST_A,
        identityStatus: 'RESOLVED', resolutionDisposition: 'CANONICAL_P04', exchange: 'BSE',
      }],
      provenanceDigest: DIGEST_B, contentDigest: DIGEST_A,
    });
    h.store.delete(OWNER, 'DEFAULT_PORTFOLIO', 1);
    const receipt = h.store.restore(OWNER, 'DEFAULT_PORTFOLIO', 1, 'restore-key');
    assert.equal(receipt.revision, 3);
    assert.equal(storedExchange(h.db, 'DEFAULT_PORTFOLIO', 3, 'INFY'), 'BSE');
    assert.equal(h.store.get(OWNER, 'DEFAULT_PORTFOLIO').holdings[0].exchange, 'BSE');
  });
});
