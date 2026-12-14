/** Offline proposal regression: fictional issuer, datasets, price, calendar and fake transport only. */
import { describe, it, expect, vi, afterAll } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const captured = vi.hoisted(() => ({ last: null as any }));
vi.mock('../../../../iips-platform/src/investment/assessment/engine', async (original) => {
  const mod = await original<typeof import('../../../../iips-platform/src/investment/assessment/engine')>();
  return { ...mod, assessCompany: (...args: Parameters<typeof mod.assessCompany>) => {
    const result = mod.assessCompany(...args); captured.last = result.payload; return result;
  }};
});
import { writeM1IdentityDir, writeM1Dataset, m1Dataset, M1_ISSUER_ID, M1_SECURITY_ID } from '../demo/m1Data';
import { runCli } from './generate-investment-artifacts';
import { syntheticFreshnessStatus, syntheticQuoteEnvelope } from '../../market-data/dhanSyntheticFixtures';
import { w33TradingCalendarDigest } from '../w33SessionCalendar';
import type { TradingCalendar } from 'iips-production-market-data/dhan-server';
import { openDatabase, GovernedArtifactStore } from 'iips-np04-governed-persistence/persistence';
import { createInvestmentArtifactService } from '../investmentArtifacts';
import { ASSESSMENT_REPORT_TYPE } from '../assessmentComposition';

const root = mkdtempSync(join(tmpdir(), 'w33-proposed-fix-'));
const identityDir = writeM1IdentityDir(join(root, 'identity'));
const datasetDir = join(root, 'dataset');
writeM1Dataset(datasetDir, { ...m1Dataset(), corporateActions: [] }, '2026-11-06T00:00:00.000Z');
const actionPath = join(identityDir, 'corporate-actions.json');
const actions = JSON.parse(readFileSync(actionPath, 'utf8'));
actions.coverage = [{ issuerId:M1_ISSUER_ID, securityId:M1_SECURITY_ID, coveredFrom:'1900-01-01', coveredThrough:'2026-11-06', checkedAt:'2026-11-06T06:00:00.000Z', sourceRef:'fictional coverage', status:'COMPLETE' }];
writeFileSync(actionPath, JSON.stringify(actions));
afterAll(() => { vi.unstubAllEnvs(); rmSync(root, {recursive:true, force:true}); });

const SETTINGS = { IIPS_MARKET_DATA_BASE_URL:'http://127.0.0.1:8791', IIPS_MARKET_DATA_TRANSPORT_TOKEN:'fake-secret-for-review-only' };
const args = ['--issuer',M1_ISSUER_ID,'--data-dir',datasetDir,'--identity-dir',identityDir,'--generated-at','2026-11-06T06:01:00.000Z','--dry-run','--quote-valuation','--listing-id','IN:NSE:AARAVSYN:EQ:EQUITY','--exchange','NSE'];
const calendar: TradingCalendar = {schemaVersion:1,id:'fictional-calendar',version:'fictional-v1',reviewedBy:'offline tests',days:[{exchange:'NSE',date:'2026-11-06',status:'OPEN',sessions:[{opensAt:'2026-11-06T03:45:00.000Z',closesAt:'2026-11-06T10:00:00.000Z'}],source:'fictional session'}]};
const digest = w33TradingCalendarDigest(calendar);
const asOf='2026-11-06T06:00:00.000Z', received='2026-11-06T06:00:00.100Z', evaluated='2026-11-06T06:00:00.200Z', freshnessAt='2026-11-06T06:00:01.000Z';
type Scenario = 'GOOD' | 'STALE' | 'BAD_CALENDAR' | 'WRONG_EXCHANGE';
function fixture(scenario:Scenario='GOOD') {
  const paths:string[]=[]; const auth:string[]=[];
  const fetchImpl: typeof fetch = async (input,init) => {
    const url=new URL(String(input)); paths.push(url.pathname);
    const headers = new Headers(init?.headers); auth.push(headers.get('Authorization') ?? '');
    if (url.pathname.endsWith('/freshness')) {
      const status=syntheticFreshnessStatus({asOf,receivedAt:received,evaluatedAt:freshnessAt,ageSeconds:1,cacheState:'CURRENT',verdict:scenario==='STALE'?'STALE':'GOOD',eligibleForUse:scenario!=='STALE',suppressExecution:scenario==='STALE',calendarMode:'SESSION_CALENDAR_CONFIGURED',calendarAssessment:'COVERED',sessionState:'OPEN',calendarVersion:calendar.version,calendarDigest:scenario==='BAD_CALENDAR'?'sha256:'+'f'.repeat(64):digest});
      return new Response(JSON.stringify(status),{status:200,headers:{'content-type':'application/json'}});
    }
    const raw=syntheticQuoteEnvelope({asOf,companyId:'EQ_SYNTHETIC'});
    const provenance=raw.provenance as Record<string,unknown>; raw.provenance={...provenance,receivedAt:received,evaluatedAt:evaluated};
    const payload=raw.payload as Record<string,unknown>; raw.payload={...payload,companyId:'EQ_SYNTHETIC',exchange:scenario==='WRONG_EXCHANGE'?'BSE':'NSE',symbol:'AARAVSYN',ltp:123.45};
    return new Response(JSON.stringify({ok:true,envelope:raw,freshness:'CURRENT'}),{status:200,headers:{'content-type':'application/json'}});
  };
  const qualifyIpd=async (isin:string,exchange:'NSE'|'BSE')=>({ok:true as const,data:{status:'QUALIFIED',companyId:'EQ_SYNTHETIC',exchange,isinAuthority:'NON_AUTHORITATIVE',securityIdentity:{securityId:`ISIN:${isin}:EQ`,isin,series:'EQ',isinAuthority:'NON_AUTHORITATIVE'}}});
  const resolveIpdIdentity=async (companyId:string,exchange:'NSE'|'BSE',securityId:string)=>({ok:true as const,data:{status:'QUALIFIED',companyId,exchange,isinAuthority:'NON_AUTHORITATIVE',securityIdentity:{securityId,isin:securityId.split(':')[1],series:'EQ',isinAuthority:'NON_AUTHORITATIVE'}}});
  return {paths,auth,fetchImpl,qualifyIpd,resolveIpdIdentity};
}
async function execute(options:{cliEnv?:NodeJS.ProcessEnv, quoteEnv?:NodeJS.ProcessEnv, explicitQuoteEnv?:boolean, scenario?:Scenario, transport?:any}={}) {
  const f=fixture(options.scenario); captured.last=null;
  const quoteDeps = { fetchImpl:f.fetchImpl, ...(options.explicitQuoteEnv ? {env:options.quoteEnv} : {}), ...(options.transport ? {transport:options.transport} : {}) };
  const result=await runCli(args,{...(options.cliEnv === undefined ? {} : {env:options.cliEnv}), sessionCalendar:calendar, priceContext:{qualifyIpd:f.qualifyIpd,resolveIpdIdentity:f.resolveIpdIdentity,quoteDeps}});
  expect(result.exitCode,JSON.stringify(result.summary.failure)).toBe(0);
  expect(result.summary.artifact?.wrote).toBe(false);
  expect(JSON.stringify(result.summary)).not.toContain(SETTINGS.IIPS_MARKET_DATA_TRANSPORT_TOKEN);
  return {f,result,margin:captured.last?.valuation?.marginOfSafety};
}

describe('W-33 proposed CLI quote configuration wiring',()=>{
  it('uses CLI environment for a fictional eligible quote and retains exact evidence',async()=>{
    const {f,margin}=await execute({cliEnv:SETTINGS});
    expect(f.paths.some(p=>p.endsWith('/quotes'))).toBe(true); expect(f.paths.some(p=>p.endsWith('/freshness'))).toBe(true);
    expect(f.auth.every(x=>x===`Bearer ${SETTINGS.IIPS_MARKET_DATA_TRANSPORT_TOKEN}`)).toBe(true);
    expect(margin.price.value).toBe(123.45); expect(margin.quoteEvidence).toMatchObject({listingId:'IN:NSE:AARAVSYN:EQ:EQUITY',exchange:'NSE',asOf,value:123.45,eligibility:{eligible:true,refusal:null},freshnessStatus:{calendarDigest:digest,sessionCalendarDigest:digest}});
  });
  it('honours deliberately empty injected quote environment over CLI settings',async()=>{
    const {f,margin}=await execute({cliEnv:SETTINGS,explicitQuoteEnv:true,quoteEnv:{}});
    expect(f.paths).toEqual([]); expect(margin.refusal).toBe('QUOTE_UNAVAILABLE_OR_SUPPRESSED');
  });
  it('does not fall back to ambient process settings for intentionally empty CLI env',async()=>{
    vi.stubEnv('IIPS_MARKET_DATA_TRANSPORT_TOKEN',SETTINGS.IIPS_MARKET_DATA_TRANSPORT_TOKEN);
    try {const {f,margin}=await execute({cliEnv:{}}); expect(f.paths).toEqual([]); expect(margin.price.value).toBeNull();} finally {vi.unstubAllEnvs();}
  });
  it('does not attempt fetch with malformed transport settings',async()=>{
    const {f,margin}=await execute({cliEnv:{...SETTINGS,IIPS_MARKET_DATA_TRANSPORT_TOKEN:'bad token with spaces'}});
    expect(f.paths).toEqual([]); expect(margin.price.value).toBeNull();
  });
  it('preserves an explicitly injected transport instead of overriding it',async()=>{
    const transport={ok:true as const,config:{baseUrl:'http://127.0.0.1:9876',token:'injected-review-token',timeoutMs:1000,configured:true as const}};
    const {f,margin}=await execute({cliEnv:{},transport}); expect(f.paths.length).toBeGreaterThan(0);
    expect(f.auth.every(x=>x==='Bearer injected-review-token')).toBe(true); expect(margin.price.value).toBe(123.45);
  });
  it('uses process environment as CLI default without making a real request',async()=>{
    for(const [key,value] of Object.entries(SETTINGS)) vi.stubEnv(key,value);
    try {const {f,margin}=await execute(); expect(f.paths.length).toBeGreaterThan(0); expect(margin.price.value).toBe(123.45);} finally {vi.unstubAllEnvs();}
  });
  it('saves eligible fictional quote evidence to an isolated database and repeat does not duplicate',async()=>{
    const database=openDatabase({path:join(root,'fictional.sqlite'),createDirectory:false,migrate:true});
    try {
      const store=new GovernedArtifactStore(database);
      const port={createInstance:store.createInstance.bind(store),appendVersion:store.appendVersion.bind(store),resolveById:store.resolveById.bind(store),queryByOwner:store.queryByOwner.bind(store),listSupersededBy:store.listSupersededBy.bind(store)};
      const owner={tenantId:'fictional-tenant',ownerUserId:'fictional-user'};
      const f=fixture();
      const opts={env:SETTINGS,sessionCalendar:calendar,priceContext:{qualifyIpd:f.qualifyIpd,resolveIpdIdentity:f.resolveIpdIdentity,quoteDeps:{fetchImpl:f.fetchImpl}},loadPort:async()=>port,resolveOwner:()=>owner};
      const recordArgs=args.filter(x=>x!=='--dry-run');
      const first=await runCli(recordArgs,opts); expect(first.exitCode,JSON.stringify(first.summary.failure)).toBe(0);
      expect(first.summary.artifact).toMatchObject({outcome:'CREATED',wrote:true,artifactVersion:1,versionCount:1});
      const service=createInvestmentArtifactService({port,owner:{tenantId:owner.tenantId,userId:owner.ownerUserId}});
      const saved=service.readVersionWithPayload(`co:${M1_ISSUER_ID}`,first.summary.artifact!.reportId!,ASSESSMENT_REPORT_TYPE);
      const margin=JSON.parse(saved.payload).valuation.marginOfSafety;
      expect(margin.price.value).toBe(123.45);
      expect(margin.quoteEvidence).toMatchObject({listingId:'IN:NSE:AARAVSYN:EQ:EQUITY',exchange:'NSE',asOf,value:123.45,eligibility:{eligible:true,refusal:null}});
      expect(saved.payload).not.toContain(SETTINGS.IIPS_MARKET_DATA_TRANSPORT_TOKEN);
      const again=await runCli(recordArgs,opts); expect(again.exitCode).toBe(0);
      expect(again.summary.artifact).toMatchObject({wrote:false,artifactVersion:1,versionCount:1});
      expect(f.paths.length).toBeGreaterThan(0);
    } finally { database.close(); }
  });
  it('still rejects stale freshness, mismatched calendar and wrong returned venue',async()=>{
    for(const scenario of ['STALE','BAD_CALENDAR','WRONG_EXCHANGE'] as const){const {f,margin}=await execute({cliEnv:SETTINGS,scenario}); expect(f.paths.length).toBeGreaterThan(0); expect(margin.price.value).toBeNull(); expect(margin.quoteEvidence.eligibility.eligible).toBe(false); expect(margin.refusal).toBe(scenario==='STALE'?'QUOTE_TEMPORAL_PROVENANCE_INCOMPLETE':scenario==='BAD_CALENDAR'?'QUOTE_SESSION_NOT_OPEN_OR_COVERED':'QUOTE_IDENTITY_MISMATCH');}
  });
});
