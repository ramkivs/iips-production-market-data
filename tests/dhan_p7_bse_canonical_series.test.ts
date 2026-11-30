/**
 * W06 INFY Dhan instrument-mapping gap (STL-04-W06-20261130T084608Z) — BSE canonical
 * listing-series aliases on the governed P7 registry.
 *
 * Root cause under test: the official Dhan master carries the BSE settlement group
 * (`A`/`B`) in the SERIES column of BSE rows, so P7 keyed BSE_EQ mappings by that group
 * label, while IIPS listing identities use the canonical listing series evidenced by the
 * same ISIN's NSE row in the same master (`EQ`). The exact-identity lookup therefore
 * missed `EQ_INFY_IN + ISIN:INE009A01021:EQ + BSE_EQ` (HTTP 502 UNRESOLVED_INSTRUMENT)
 * even though the authoritative mapping (BSE_EQ + Dhan securityId 500209) was QUALIFIED.
 *
 * This file verifies, offline only (no live Dhan call, no network):
 *   1. the governed loader registers the same-ISIN canonical series as an alias of the
 *      one existing BSE row, so the canonical EQ identity resolves to dhanSecurityId 500209;
 *   2. the vendor group series still resolves (backward compatible), and unknown
 *      identities still fail closed with UNMAPPED_COMPANY_ID;
 *   3. the alias adds no registry rows (size parity with the manifest's QUALIFIED count);
 *   4. the existing quote-consumption path (MarketDataService.getQuote -> exact-identity
 *      resolution -> provider request) now issues BSE_EQ + 500209 for the canonical
 *      identity, with a stubbed transport.
 */

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { buildD114SecurityIdentity, type D114SecurityIdentity } from '../src/contracts/types.js';
import {
  DhanApiClient,
  DhanMarketDataService,
  loadGovernedP7InstrumentRegistry,
} from '../src/index.js';
import type { DhanHttpTransport, DhanHttpRequest, DhanHttpResponse } from '../src/providers/dhan/dhan_api_client.js';
import {
  canonicalListingSeriesByIsin,
  canonicalSeriesAliasForBseMapping,
} from '../src/providers/dhan/dhan_p7_canonical_series.js';
import type { DhanInstrumentMapping } from '../src/providers/dhan/dhan_instrument_map.js';
import { getGovernedBroadSecurityMaster } from '../src/identity/index.js';

const MANIFEST_PATH = resolve('evidence/dhan-p7/qualification-manifest.json');

const INFY_EQ = buildD114SecurityIdentity('INE009A01021', 'EQ') as D114SecurityIdentity;
const INFY_A = buildD114SecurityIdentity('INE009A01021', 'A') as D114SecurityIdentity;
const INFY_ZZ = buildD114SecurityIdentity('INE009A01021', 'ZZ') as D114SecurityIdentity;
const AGI_EQ = buildD114SecurityIdentity('INE415A01038', 'EQ') as D114SecurityIdentity;
const MARICO_EQ = buildD114SecurityIdentity('INE196A01026', 'EQ') as D114SecurityIdentity;
const KEC_EQ = buildD114SecurityIdentity('INE389H01022', 'EQ') as D114SecurityIdentity;
const UNKNOWN_EQ = buildD114SecurityIdentity('INE000000000', 'EQ') as D114SecurityIdentity;

function qualifiedCount(): number {
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as { records?: Array<{ disposition?: string }> };
  return (manifest.records ?? []).filter((r) => r.disposition === 'QUALIFIED').length;
}

describe('P7 BSE canonical listing-series alias — governed registry (retained manifest)', () => {
  it('resolves the W06 INFY triple EQ_INFY_IN + ISIN:INE009A01021:EQ + BSE_EQ to the authoritative Dhan instrument 500209', () => {
    const registry = loadGovernedP7InstrumentRegistry(MANIFEST_PATH);
    const res = registry.resolveExactIdentity('EQ_INFY_IN', 'BSE_EQ', INFY_EQ);
    assert.equal(res.status, 'RESOLVED');
    if (res.status !== 'RESOLVED') return;
    assert.equal(res.mapping.dhanSecurityId, '500209', 'authoritative Dhan master line 54791: BSE,E,500209,INE009A01021,EQUITY');
    assert.equal(res.mapping.exchangeSegment, 'BSE_EQ');
    assert.equal(res.mapping.exchange, 'BSE');
    assert.equal(res.mapping.companyId, 'EQ_INFY_IN');
    assert.equal(res.mapping.isin, 'INE009A01021');
    assert.equal(res.mapping.mappingProvenance, 'DHAN_INSTRUMENT_MASTER');
    assert.notEqual(res.mapping.active, false);
  });

  it('keeps the NSE_EQ mapping unchanged (EQ_INFY_IN + ISIN:INE009A01021:EQ + NSE_EQ -> 1594)', () => {
    const registry = loadGovernedP7InstrumentRegistry(MANIFEST_PATH);
    const res = registry.resolveExactIdentity('EQ_INFY_IN', 'NSE_EQ', INFY_EQ);
    assert.equal(res.status, 'RESOLVED');
    if (res.status !== 'RESOLVED') return;
    assert.equal(res.mapping.dhanSecurityId, '1594');
    assert.equal(res.mapping.exchangeSegment, 'NSE_EQ');
  });

  it('keeps the vendor group series resolvable (backward compatible): ISIN:INE009A01021:A on BSE_EQ -> 500209', () => {
    const registry = loadGovernedP7InstrumentRegistry(MANIFEST_PATH);
    const res = registry.resolveExactIdentity('EQ_INFY_IN', 'BSE_EQ', INFY_A);
    assert.equal(res.status, 'RESOLVED');
    if (res.status !== 'RESOLVED') return;
    assert.equal(res.mapping.dhanSecurityId, '500209');
  });

  it('the gap was broader than INFY: every dual-listed BSE_EQ roster security now resolves under its canonical EQ series (AGI 500187, MARICO 531642, KEC 532714 — distinct from INFY 500209)', () => {
    const registry = loadGovernedP7InstrumentRegistry(MANIFEST_PATH);
    const cases: Array<[string, D114SecurityIdentity, string]> = [
      ['EQ_AGI_IN', AGI_EQ, '500187'],
      ['EQ_MARICO_IN', MARICO_EQ, '531642'],
      ['EQ_KEC_IN', KEC_EQ, '532714'],
    ];
    for (const [companyId, identity, expectedId] of cases) {
      const res = registry.resolveExactIdentity(companyId, 'BSE_EQ', identity);
      assert.equal(res.status, 'RESOLVED', `${companyId} ${identity.securityId} on BSE_EQ`);
      if (res.status !== 'RESOLVED') continue;
      assert.equal(res.mapping.dhanSecurityId, expectedId);
      assert.notEqual(res.mapping.dhanSecurityId, '500209', 'AGI/MARICO/KEC must never conflate with INFY');
    }
  });

  it('stays fail-closed: unknown ISIN, unknown series, wrong company and wrong segment are UNMAPPED_COMPANY_ID', () => {
    const registry = loadGovernedP7InstrumentRegistry(MANIFEST_PATH);
    const unknownIsin = registry.resolveExactIdentity('EQ_INFY_IN', 'BSE_EQ', UNKNOWN_EQ);
    assert.equal(unknownIsin.status, 'UNRESOLVED');
    if (unknownIsin.status === 'UNRESOLVED') assert.equal(unknownIsin.reason, 'UNMAPPED_COMPANY_ID');
    const unknownSeries = registry.resolveExactIdentity('EQ_INFY_IN', 'BSE_EQ', INFY_ZZ);
    assert.equal(unknownSeries.status, 'UNRESOLVED', 'no alias is invented for an unevidenced series');
    if (unknownSeries.status === 'UNRESOLVED') assert.equal(unknownSeries.reason, 'UNMAPPED_COMPANY_ID');
    const wrongCompany = registry.resolveExactIdentity('EQ_OTHER_IN', 'BSE_EQ', INFY_EQ);
    assert.equal(wrongCompany.status, 'UNRESOLVED');
    const wrongSegment = registry.resolveExactIdentity('EQ_INFY_IN', 'NSE_EQ', INFY_A);
    assert.equal(wrongSegment.status, 'UNRESOLVED', 'the BSE group alias must not leak onto NSE_EQ');
  });

  it('adds no registry rows: size equals the manifest QUALIFIED count (aliases are not rows)', () => {
    const registry = loadGovernedP7InstrumentRegistry(MANIFEST_PATH);
    assert.equal(registry.size, qualifiedCount());
    assert.equal(registry.list().filter((m) => m.exchange === 'BSE').length > 0, true);
  });
});

describe('P7 canonical-series derivation — pure functions (fail closed)', () => {
  const bseInfyMapping: DhanInstrumentMapping = {
    companyId: 'EQ_INFY_IN',
    isin: 'INE009A01021',
    securityId: 'ISIN:INE009A01021:A',
    exchange: 'BSE',
    symbol: 'INFOSYS LTD.',
    exchangeSegment: 'BSE_EQ',
    dhanSecurityId: '500209',
    mappingProvenance: 'DHAN_INSTRUMENT_MASTER',
    instrumentType: 'EQUITY',
    active: true,
  };

  it('derives the canonical series from QUALIFIED NSE records of the same manifest only', () => {
    const map = canonicalListingSeriesByIsin([
      { disposition: 'QUALIFIED', exchange: 'NSE', isin: 'INE009A01021', series: 'EQ' },
      { disposition: 'QUALIFIED', exchange: 'BSE', isin: 'INE009A01021', series: 'A' },
      { disposition: 'REJECTED_NOT_EQUITY', exchange: 'NSE', isin: 'INE000000001', series: 'XX' },
    ]);
    assert.equal(map.get('INE009A01021'), 'EQ');
    assert.equal(map.has('INE000000001'), false);
  });

  it('refuses to alias when the NSE vendor evidence for one ISIN is ambiguous', () => {
    const map = canonicalListingSeriesByIsin([
      { disposition: 'QUALIFIED', exchange: 'NSE', isin: 'INE009A01021', series: 'EQ' },
      { disposition: 'QUALIFIED', exchange: 'NSE', isin: 'INE009A01021', series: 'BE' },
    ]);
    assert.equal(map.has('INE009A01021'), false);
    assert.equal(canonicalSeriesAliasForBseMapping(bseInfyMapping, map), null);
  });

  it('returns the canonical alias for a BSE mapping and null for NSE mappings or missing evidence', () => {
    const map = new Map([['INE009A01021', 'EQ']]);
    assert.equal(canonicalSeriesAliasForBseMapping(bseInfyMapping, map), 'EQ');
    const nseMapping: DhanInstrumentMapping = { ...bseInfyMapping, exchange: 'NSE', exchangeSegment: 'NSE_EQ', securityId: 'ISIN:INE009A01021:EQ' };
    assert.equal(canonicalSeriesAliasForBseMapping(nseMapping, map), null, 'NSE rows already carry the listing series');
    assert.equal(canonicalSeriesAliasForBseMapping(bseInfyMapping, new Map()), null, 'no NSE evidence -> no alias');
    const alreadyCanonical: DhanInstrumentMapping = { ...bseInfyMapping, securityId: 'ISIN:INE009A01021:EQ' };
    assert.equal(canonicalSeriesAliasForBseMapping(alreadyCanonical, map), null);
  });
});

describe('W06 quote-consumption path with the governed registry (stubbed transport, offline)', () => {
  function makeService() {
    const registry = loadGovernedP7InstrumentRegistry(MANIFEST_PATH);
    const calls: DhanHttpRequest[] = [];
    const transport: DhanHttpTransport = {
      async send(req: DhanHttpRequest): Promise<DhanHttpResponse> {
        calls.push(req);
        const grouped = JSON.parse(req.body as string) as Record<string, Array<string | number>>;
        const seg = Object.keys(grouped)[0] ?? 'BSE_EQ';
        const id = String(grouped[seg]?.[0] ?? '500209');
        const ltp = 1567.4;
        const body = {
          status: 'success',
          data: {
            [seg]: {
              [id]: {
                last_price: ltp,
                ohlc: { open: ltp, close: ltp, high: ltp, low: ltp },
                volume: 12345,
                net_change: 0,
                last_trade_time: '30/11/2026 15:29:58',
              },
            },
          },
        };
        return { status: 200, bodyText: JSON.stringify(body) };
      },
    };
    const client = new DhanApiClient({
      config: { baseUrl: 'https://synthetic.invalid', timeoutMs: 1000, readiness: 'PRE_ACCESS_CREDENTIALS_UNAVAILABLE' } as never,
      transport,
      credentialResolver: { resolve: async () => ({ accessToken: 'synthetic-dhan-token', clientId: 'synthetic-client' }) } as never,
    });
    const service = new DhanMarketDataService({
      client,
      securityMaster: getGovernedBroadSecurityMaster(),
      instrumentRegistry: registry,
      now: () => new Date('2026-11-30T10:00:00.000Z'),
    });
    service.start();
    return { service, calls };
  }

  it('getQuote for EQ_INFY_IN + ISIN:INE009A01021:EQ + BSE_EQ issues the provider request BSE_EQ + 500209 and returns a canonical D01 envelope', async () => {
    const { service, calls } = makeService();
    const res = await service.getQuote({ companyId: 'EQ_INFY_IN', securityIdentity: INFY_EQ, exchangeSegment: 'BSE_EQ' });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(calls.length, 1, 'exactly one provider call');
    const body = JSON.parse(calls[0]!.body as string) as Record<string, Array<string | number>>;
    assert.deepEqual(Object.keys(body), ['BSE_EQ']);
    assert.equal(String(body['BSE_EQ']![0]), '500209', 'the authoritative Dhan instrument id for INFY on BSE_EQ');
    if (res.ok) {
      assert.equal(res.envelope.domain, 'D01_QUOTES');
      const text = JSON.stringify(res);
      assert.ok(!text.includes('500209'), 'no Dhan instrument id leaks outward');
      assert.ok(!text.includes('synthetic-dhan-token'));
    }
  });

  it('an unevidenced series still fails closed before any provider call', async () => {
    const { service, calls } = makeService();
    const res = await service.getQuote({ companyId: 'EQ_INFY_IN', securityIdentity: INFY_ZZ, exchangeSegment: 'BSE_EQ' });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.failure.code, 'UNRESOLVED_INSTRUMENT');
    assert.equal(calls.length, 0, 'no provider call for an unmapped identity');
  });
});
