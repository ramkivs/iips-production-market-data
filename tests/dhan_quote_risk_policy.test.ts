import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { buildD114SecurityIdentity } from '../src/contracts/types.js';
import type { SecurityMaster } from '../src/identity/security_master.js';
import type { DhanApiClient } from '../src/providers/dhan/dhan_api_client.js';
import { DhanInstrumentRegistry } from '../src/providers/dhan/dhan_instrument_map.js';
import { DhanInMemoryStateStore } from '../src/providers/dhan/dhan_state_store.js';
import { DhanMarketDataService } from '../src/providers/dhan/dhan_market_data_service.js';
import { createMarketDataHttpServer } from '../src/providers/dhan/dhan_market_data_http.js';
import { validateDhanFreshnessStatus } from '../src/providers/dhan/dhan_freshness_status.js';
import { generateTraceId } from '../src/providers/dhan/dhan_trace.js';
import { parseQuoteRiskPolicy } from '../src/quality/quote_risk_policy.js';
import { evaluateFreshness, DEFAULT_FRESHNESS_CONFIG } from '../src/quality/freshness_evaluator.js';
import { parseTradingCalendar, type EquityExchange } from '../src/quality/trading_calendar.js';

// Fictional dates/sessions and policy. No official calendar or vendor IO.
const dates = ['2026-12-04','2026-12-05','2026-12-06','2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13','2026-12-14'];
const closed = new Set(['2026-12-05','2026-12-06','2026-12-12','2026-12-13']);
const t = (d: string, time: string) => `${d}T${time}+05:30`;
const day = (exchange: EquityExchange, date: string) => ({ exchange, date, source:'synthetic', status: closed.has(date) ? 'CLOSED' : 'OPEN', sessions: closed.has(date) ? [] : [
  {opensAt:t(date,'09:15:00'),closesAt:t(date,'15:30:00')}, {opensAt:t(date,'15:38:00'),closesAt:t(date,'16:00:00')},
] });
const rawCalendar = {schemaVersion:1,id:'test',version:'1',reviewedBy:'synthetic',days:(['NSE','BSE'] as const).flatMap(e => dates.map(d => day(e,d)))};
const bytes = Buffer.from(JSON.stringify(rawCalendar));
const calendar = parseTradingCalendar(rawCalendar);
const riskDay = (exchange: EquityExchange, date: string) => ({exchange,date,status:closed.has(date) ? 'CLOSED' : 'OPEN',
  riskIntervals:closed.has(date) ? [] : [{opensAt:t(date,'09:15:00'),closesAt:t(date,'16:00:00')}],
  blockedObservations:closed.has(date) ? [] : [{opensAt:t(date,'15:38:00'),closesAt:t(date,'15:45:00')}]});
const raw = () => ({schemaVersion:1,id:'synthetic',version:'risk-1',calendarSha256:createHash('sha256').update(bytes).digest('hex'),days:(['NSE','BSE'] as const).flatMap(e => dates.filter(d => d >= '2026-12-07').map(d => riskDay(e,d)))});
const policy = parseQuoteRiskPolicy(raw(),bytes,calendar);
const evalQuote = (exchange: EquityExchange, asOf: string, at: string, enabled = true, threshold = 900) => evaluateFreshness(asOf,'D01_QUOTES',at,{kind:'QUOTE',calendar,exchange,...(enabled ? {quoteRiskPolicy:policy} : {})},{...DEFAULT_FRESHNESS_CONFIG,D01_QUOTES:threshold});

for (const exchange of ['NSE','BSE'] as const) {
 test(`${exchange}: risk clock, CAS gate inclusive, and baseline first`, () => {
  let r = evalQuote(exchange,t('2026-12-08','15:20:00'),t('2026-12-08','15:55:00'));
  assert.equal(r.quality,'UNAVAILABLE'); assert.equal(r.ageSeconds,2100); assert.equal(r.basis,'RISK_TIME'); assert.equal(r.sessionState,'OPEN');
  assert.equal(evalQuote(exchange,t('2026-12-08','15:20:00'),t('2026-12-08','15:55:00'),false).quality,'STALE');
  for (const time of ['15:38:00','15:40:00','15:45:00']) {
    r=evalQuote(exchange,t('2026-12-08',time),t('2026-12-08','15:50:00'));
    assert.equal(r.policyIssue,'CAS_TIMESTAMP_BLOCKED'); assert.equal(r.suppressExecution,true);
  }
  assert.equal(evalQuote(exchange,t('2026-12-08','15:45:00.001'),t('2026-12-08','15:50:00')).quality,'GOOD');
  assert.equal(evalQuote(exchange,t('2026-12-08','15:37:59.999'),t('2026-12-08','15:50:00')).calendarIssue,'INVALID_OBSERVATION');
  assert.equal(evalQuote(exchange,t('2026-12-08','15:35:00'),t('2026-12-08','15:50:00')).calendarIssue,'INVALID_OBSERVATION');
  assert.equal(evalQuote(exchange,t('2026-12-08','15:30:00'),t('2026-12-08','15:50:00')).ageSeconds,1200);
  assert.equal(evalQuote(exchange,t('2026-12-08','15:30:00'),t('2026-12-08','15:50:00'),true,600).quality,'STALE');
  assert.equal(evalQuote(exchange,t('2026-12-08','15:30:00'),t('2026-12-08','15:50:00.001'),true,600).quality,'UNAVAILABLE');
 });
 test(`${exchange}: explicit old and weekend coverage, retained quote and future`, () => {
  assert.equal(evalQuote(exchange,t('2026-12-04','15:59:00'),t('2026-12-07','09:16:00')).policyIssue,'MISSING_POLICY_COVERAGE');
  const r=evalQuote(exchange,t('2026-12-11','15:59:00'),t('2026-12-14','09:16:00'));
  assert.equal(r.quality,'GOOD'); assert.equal(r.ageSeconds,120);
  assert.equal(evalQuote(exchange,t('2026-12-08','10:00:00'),t('2026-12-08','09:59:59')).calendarIssue,'INVALID_OBSERVATION');
  assert.equal(evalQuote(exchange,t('2026-12-08','15:59:00'),t('2026-12-15','09:16:00')).calendarIssue,'MISSING_COVERAGE');
 });
}

test('strict binding, structure, deep detachment and superset', () => {
 const p=raw(); const parsed=parseQuoteRiskPolicy(p,bytes,calendar);
 p.days[0].riskIntervals[0].opensAt='2026-12-07T10:00:00+05:30';
 assert.equal(parsed.days[0].riskIntervals[0].opensAt,t('2026-12-07','09:15:00')); assert.ok(Object.isFrozen(parsed.days[0].riskIntervals[0]));
 const corrupt=raw(); corrupt.calendarSha256='0'.repeat(64); assert.throws(()=>parseQuoteRiskPolicy(corrupt,bytes,calendar));
 assert.throws(()=>parseQuoteRiskPolicy(raw(),Buffer.from('{}'),calendar));
 const duplicate=raw(); duplicate.days.push(duplicate.days[0]); assert.throws(()=>parseQuoteRiskPolicy(duplicate,bytes,calendar));
 const mismatch=raw(); mismatch.days[0].status='CLOSED'; assert.throws(()=>parseQuoteRiskPolicy(mismatch,bytes,calendar));
 const short=raw(); short.days[0].riskIntervals[0].closesAt=t('2026-12-07','15:30:00'); assert.throws(()=>parseQuoteRiskPolicy(short,bytes,calendar),/SUPERSET/);
 const invalid=raw(); invalid.days[0].blockedObservations[0].closesAt='nonsense'; assert.throws(()=>parseQuoteRiskPolicy(invalid,bytes,calendar));
 const noBlock=raw(); noBlock.days[0].blockedObservations=[]; assert.throws(()=>parseQuoteRiskPolicy(noBlock,bytes,calendar));
 const unknown=raw(); unknown.days[0].status='UNKNOWN'; unknown.days[0].riskIntervals=[]; unknown.days[0].blockedObservations=[];
 const unknownPolicy=parseQuoteRiskPolicy(unknown,bytes,calendar);
 assert.equal(evaluateFreshness(t('2026-12-07','10:00:00'),'D01_QUOTES',t('2026-12-07','10:01:00'),{kind:'QUOTE',calendar,exchange:'NSE',quoteRiskPolicy:unknownPolicy}).policyIssue,'MISSING_POLICY_COVERAGE');
 const forged = {...policy};
 const r=evaluateFreshness(t('2026-12-08','10:00:00'),'D01_QUOTES',t('2026-12-08','10:01:00'),{kind:'QUOTE',calendar,exchange:'NSE',quoteRiskPolicy:forged});
 assert.equal(r.policyIssue,'INVALID_POLICY'); assert.equal(r.suppressExecution,true);
});

const identity = buildD114SecurityIdentity('INE009A01021','EQ')!;
const request = {companyId:'COMP_INFY', exchangeSegment:'NSE_EQ' as const, securityIdentity:identity};
function rig(opts: {threshold?: number; usePolicy?: boolean; time?: string; trade?: string; store?: DhanInMemoryStateStore} = {}) {
 let now=Date.parse(opts.time ?? t('2026-12-08','15:20:00')), calls=0, sleeps=0;
 let trade=opts.trade ?? '08/12/2026 15:20:00';
 const registry=new DhanInstrumentRegistry(); registry.registerAll([{companyId:request.companyId,exchange:'NSE',symbol:'INFY',exchangeSegment:'NSE_EQ',isin:identity.isin,securityId:identity.securityId,dhanSecurityId:'1333',mappingProvenance:'SYNTHETIC_PRE_ACCESS_FIXTURE'}]);
 const recorder={recordSuccess:()=>{},recordFailure:()=>{},restoreObservedState:()=>({restored:true,priorAuthLatched:false})};
 const client={getConfig:()=>({readiness:'PRE_ACCESS_CREDENTIALS_UNAVAILABLE'}),getObservedState:()=>({authLatched:false,lastFailure:null,lastSuccessAt:null,lastLatencyMs:null}),getStateRecorder:()=>recorder,
  fetchMarketQuotes:async()=>{calls++;return {ok:true as const,value:{metrics:{latencyMs:0},dto:{status:'success',data:{NSE_EQ:{'1333':{last_price:100,ohlc:{open:99,high:101,low:98,close:100},volume:100,net_change:1,last_trade_time:trade}}}}}};}} as unknown as DhanApiClient;
 const service=new DhanMarketDataService({client,securityMaster:{getIdentity:()=>identity,isEligible:()=>true} as unknown as SecurityMaster,instrumentRegistry:registry,tradingCalendar:calendar,
  ...(opts.usePolicy === false ? {} : {quoteRiskPolicy:{policy:raw(),calendarBytes:bytes}}),...(opts.threshold ? {freshnessThresholds:{D01_QUOTES:opts.threshold}} : {}),now:()=>new Date(now),
  stateStore:opts.store, quoteTiming:{monotonicNow:()=>0,sleep:async()=>{sleeps++;}}});
 service.start();
 return {service,setTime:(s:string)=>{now=Date.parse(s);},setTrade:(s:string)=>{trade=s;},calls:()=>calls,sleeps:()=>sleeps};
}

test('service admission, threshold override and status align, traced and untraced', async () => {
 for (const traced of [false,true]) {
  const f=rig({threshold:600});
  try {
   assert.equal((await f.service.getQuote(request)).ok,true);
   f.setTime(t('2026-12-08','15:41:00'));
   const status=f.service.getFreshness({domain:'D01_QUOTES',...request});
   assert.equal(status.cacheState,'UNAVAILABLE'); assert.equal(status.verdict,'UNAVAILABLE'); assert.equal(status.policyAssessment,'COVERED'); assert.equal(status.quotePolicyMode,'BOUNDED_RISK_CONFIGURED'); assert.equal(status.thresholdSeconds,600);
   const result=await f.service.getQuote(request,traced ? {traceVersion:'1',actionId:generateTraceId()} : undefined);
   assert.equal(result.ok,false); assert.equal(f.calls(),2); // existing refresh, no retry
  } finally { f.service.stop(); }
 }
});

test('CAS rejection never waits for a future blocked trade or retries', async () => {
 const f=rig({time:t('2026-12-08','15:37:59.500'),trade:'08/12/2026 15:38:00'});
 try { const r=await f.service.getQuote(request); assert.equal(r.ok,false); assert.equal(f.sleeps(),0); assert.equal(f.calls(),1); } finally {f.service.stop();}
});

test('threshold override is applied even when the new risk policy is disabled', async () => {
 const f=rig({usePolicy:false,threshold:600,time:t('2026-12-08','12:21:00'),trade:'08/12/2026 12:00:00'});
 try { const r=await f.service.getQuote(request); assert.equal(r.ok,false); if(!r.ok) assert.equal(r.failure.code,'STALE_DATA_SUPPRESSED'); assert.equal(f.calls(),1); } finally {f.service.stop();}
});

test('status HTTP preserves policy verdict and validates its contract', async () => {
 const f=rig(); const server=createMarketDataHttpServer({service:f.service,token:'synthetic-token',env:{}});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 try {
  assert.equal((await f.service.getQuote(request)).ok,true); f.setTime(t('2026-12-08','15:55:00'));
  const base=`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/freshness`;
  const query=`?domain=D01_QUOTES&companyId=COMP_INFY&exchangeSegment=NSE_EQ&securityId=${encodeURIComponent(identity.securityId)}`;
  const res=await fetch(base+query,{headers:{authorization:'Bearer synthetic-token'}}); assert.equal(res.status,200);
  const body=await res.json() as Record<string,unknown>;
  assert.equal(body.verdict,'UNAVAILABLE'); assert.equal(body.cacheState,'UNAVAILABLE'); assert.equal(body.ageBasis,'RISK_TIME'); assert.equal(body.policyAssessment,'COVERED'); assert.ok(validateDhanFreshnessStatus(body));
  assert.equal(validateDhanFreshnessStatus({...body,policyIssue:'UNRECOGNIZED'}),null);
  assert.equal(f.calls(),1);
 } finally {server.closeAllConnections(); await new Promise<void>(r=>server.close(()=>r())); f.service.stop();}
});

test('restore reclassifies retained quote using active synthetic policy and threshold', async () => {
 const store=new DhanInMemoryStateStore(); const first=rig({store});
 try { assert.equal((await first.service.getQuote(request)).ok,true); assert.equal(first.service.persistRetainedState().outcome.status,'SAVED'); } finally {first.service.stop();}
 const next=rig({store,time:t('2026-12-08','15:55:00')});
 try { const status=next.service.getFreshness({domain:'D01_QUOTES',...request}); assert.equal(status.cacheState,'MISS'); assert.equal(next.calls(),0); } finally {next.service.stop();}
});

test('daily completed-close evaluation is unchanged by quote-only policy', () => {
 const s={kind:'DAILY_CLOSE' as const,calendar,exchange:'NSE' as const,observationDate:'2026-12-08',completed:true};
 const a=evaluateFreshness(t('2026-12-08','09:15:00'),'D02_OHLCV',t('2026-12-09','16:01:00'),s);
 const b=evaluateFreshness(t('2026-12-08','09:15:00'),'D02_OHLCV',t('2026-12-09','16:01:00'),{...s,quoteRiskPolicy:policy} as typeof s);
 assert.deepEqual(b,a); assert.equal(a.basis,'COMPLETED_TRADING_DAYS');
});

test('a previously retained CAS timestamp cannot be restored under the risk policy', async () => {
 const store=new DhanInMemoryStateStore();
 const old=rig({store,usePolicy:false,time:t('2026-12-08','15:40:00'),trade:'08/12/2026 15:40:00'});
 try { assert.equal((await old.service.getQuote(request)).ok,true); assert.equal(old.service.persistRetainedState().outcome.status,'SAVED'); } finally {old.service.stop();}
 const current=rig({store,time:t('2026-12-08','15:50:00')});
 try { assert.equal(current.service.getFreshness({domain:'D01_QUOTES',...request}).cacheState,'MISS'); assert.equal(current.calls(),0); } finally {current.service.stop();}
});

test('concurrent requests coalesce without bypassing the selected risk policy', async () => {
 const f=rig();
 try {
  const results=await Promise.all([f.service.getQuote(request),f.service.getQuote(request)]);
  assert.ok(results.every(r=>r.ok)); assert.equal(f.calls(),1);
  f.setTime(t('2026-12-08','15:55:00'));
  const status=f.service.getFreshness({domain:'D01_QUOTES',...request});
  assert.equal(status.cacheState,'UNAVAILABLE'); assert.equal(status.verdict,'UNAVAILABLE');
 } finally {f.service.stop();}
});
