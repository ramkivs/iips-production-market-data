#!/usr/bin/env node
// Synthetic review of compiled working-tree code. No daemon, credentials, or provider IO.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
if (!process.argv[2]) throw new Error('Pass the freshly compiled directory');
const load = async (root, path) => import(pathToFileURL(resolve(root, path)).href);
const root = process.argv[2];
const { parseTradingCalendar } = await load(root, 'src/quality/trading_calendar.js');
const { parseQuoteRiskPolicy } = await load(root, 'src/quality/quote_risk_policy.js');
const { evaluateFreshness } = await load(root, 'src/quality/freshness_evaluator.js');
const { DhanBoundedCache } = await load(root, 'src/providers/dhan/dhan_operational_controls.js');
const { DhanMarketDataService } = await load(root, 'src/providers/dhan/dhan_market_data_service.js');
const { DhanInstrumentRegistry } = await load(root, 'src/providers/dhan/dhan_instrument_map.js');
const { generateTraceId } = await load(root, 'src/providers/dhan/dhan_trace.js');
const { validateDhanFreshnessStatus } = await load(root, 'src/providers/dhan/dhan_freshness_status.js');
const { buildD114SecurityIdentity } = await load(root, 'src/contracts/types.js');
const iso = t => `2026-12-08T${t}+05:30`;
const rawCalendar = { schemaVersion:1,id:'synthetic-review',version:'1',reviewedBy:'fixture',days:[{exchange:'NSE',date:'2026-12-08',status:'OPEN',source:'synthetic',sessions:[{opensAt:iso('09:15:00'),closesAt:iso('15:30:00')},{opensAt:iso('15:38:00'),closesAt:iso('15:45:00')},{opensAt:iso('15:50:00'),closesAt:iso('16:00:00')}]}] };
const bytes=Buffer.from(JSON.stringify(rawCalendar));
const calendar=parseTradingCalendar(rawCalendar);
const raw=() => ({schemaVersion:1,id:'synthetic-review',version:'1',calendarSha256:createHash('sha256').update(bytes).digest('hex'),days:[{exchange:'NSE',date:'2026-12-08',status:'OPEN',riskIntervals:[{opensAt:iso('09:15:00'),closesAt:iso('16:00:00')}],blockedObservations:[{opensAt:iso('15:38:00'),closesAt:iso('15:45:00')}]}]});
const id=buildD114SecurityIdentity('INE009A01021','EQ');
const request={companyId:'COMP_SYNTH',exchangeSegment:'NSE_EQ',securityIdentity:id};
let now=Date.parse(iso('15:20:00')),calls=0;
const registry=new DhanInstrumentRegistry();
registry.registerAll([{companyId:request.companyId,exchange:'NSE',symbol:'SYNTH',exchangeSegment:'NSE_EQ',isin:id.isin,securityId:id.securityId,dhanSecurityId:'1333',mappingProvenance:'SYNTHETIC_PRE_ACCESS_FIXTURE'}]);
const recorder={recordSuccess(){},recordFailure(){}};
const client={getConfig:()=>({readiness:'PRE_ACCESS_CREDENTIALS_UNAVAILABLE'}),getObservedState:()=>({authLatched:false,lastFailure:null,lastSuccessAt:null,lastLatencyMs:null}),getStateRecorder:()=>recorder,
 fetchMarketQuotes:async()=>{calls++;return {ok:true,value:{metrics:{latencyMs:0},dto:{status:'success',data:{NSE_EQ:{'1333':{last_price:100,ohlc:{open:99,high:101,low:98,close:100},volume:100,net_change:1,last_trade_time:'08/12/2026 15:20:00'}}}}}};}};
const cache=new DhanBoundedCache(8);
const service=new DhanMarketDataService({client,instrumentRegistry:registry,securityMaster:{getIdentity:()=>id,isEligible:()=>true},cache,tradingCalendar:calendar,quoteRiskPolicy:{policy:raw(),calendarBytes:bytes},now:()=>new Date(now)});
service.start();
try {
 assert.equal((await service.getQuote(request)).ok,true); assert.equal(calls,1);
 now=Date.parse(iso('15:55:00'));
 const before=service.getFreshness({domain:'D01_QUOTES',...request});
 assert.equal(before.cacheState,'UNAVAILABLE'); assert.equal(before.verdict,'UNAVAILABLE');
 // Model a caller retaining the injectable cache reference (or another service sharing it).
 cache.setQuoteFreshnessPolicy(undefined);
 const after=service.getFreshness({domain:'D01_QUOTES',...request});
 const response=await service.getQuote(request,{traceVersion:'1',actionId:generateTraceId()});
 assert.equal(after.quotePolicyMode,'BOUNDED_RISK_CONFIGURED'); assert.equal(after.verdict,'UNAVAILABLE'); assert.equal(after.cacheState,'STALE');
 assert.equal(response.ok,true); assert.equal(response.freshness,'STALE'); assert.equal(calls,1);
 console.log('CONFIRMED: after externally resetting injected cache policy, traced service returned STALE while status was UNAVAILABLE; no second provider call.');
 const bogus={...after,cacheState:'CURRENT',verdict:'GOOD',suppressExecution:false,eligibleForUse:true,policyAssessment:'UNAVAILABLE',policyIssue:'CAS_TIMESTAMP_BLOCKED'};
 assert.ok(validateDhanFreshnessStatus(bogus));
 console.log('CONFIRMED: current status validator accepts a synthetic policy-UNAVAILABLE/CAS-blocked payload claiming GOOD and eligible.');
 if (process.argv[3]) {
  const {validateDhanFreshnessStatus:oldValidate}=await load(process.argv[3], 'src/providers/dhan/dhan_freshness_status.js');
  assert.equal(after.ageBasis,'RISK_TIME'); assert.ok(validateDhanFreshnessStatus(after)); assert.equal(oldValidate(after),null);
  const oldSession=oldValidate({...after,ageBasis:'SESSION_TIME',basis:'SESSION_TIME'});
  assert.ok(oldSession); assert.equal(Object.hasOwn(oldSession,'policyAssessment'),false); assert.equal(Object.hasOwn(oldSession,'quotePolicyMode'),false);
  console.log('CONFIRMED: pre-change validator rejects RISK_TIME and drops policy fields from an otherwise SESSION_TIME-shaped result.');
 }
 const narrow=raw(); narrow.days[0].blockedObservations=[{opensAt:iso('15:40:00'),closesAt:iso('15:41:00')}];
 const valid=parseQuoteRiskPolicy(narrow,bytes,calendar);
 const r=evaluateFreshness(iso('15:38:00'),'D01_QUOTES',iso('15:38:00'),{kind:'QUOTE',calendar,exchange:'NSE',quoteRiskPolicy:valid});
 assert.equal(r.quality,'GOOD');
 console.log('CONFIRMED: a syntactically valid but narrowed block accepts 15:38; parser does not independently certify CAS coverage.');
 console.log('PASS: four synthetic review observations (three when old build is omitted); these are NOT a live/daemon result.');
} finally { service.stop(); }
