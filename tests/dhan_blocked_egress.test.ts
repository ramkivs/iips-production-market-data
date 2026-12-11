/** Synthetic loopback only: fake credentials and an in-memory counting provider. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildD114SecurityIdentity } from '../src/contracts/types.js';
import { DHAN_ENV_KEYS } from '../src/providers/dhan/dhan_config.js';
import { MarketDataTransportClient } from '../src/providers/dhan/dhan_market_data_http.js';
import { startMarketDataDaemon, parseDhanEgressPolicy, formatDaemonStartupLine } from '../src/providers/dhan/dhan_local_daemon.js';
import type { LocalHostVaultSecretBackend } from '../src/providers/dhan/dhan_local_vault_resolver.js';

const token='offline-synthetic-loopback-token';
const env={
  IIPS_MARKET_DATA_TRANSPORT_TOKEN:token,
  [DHAN_ENV_KEYS.clientIdSecretPath]:'vault://synthetic/client-id',
  [DHAN_ENV_KEYS.accessTokenSecretPath]:'vault://synthetic/access-token',
};
const readiness={backendId:'SYNTHETIC_BACKEND',liveResolutionSupported:true,prerequisiteSummary:'synthetic only'};
const backend: LocalHostVaultSecretBackend={
  backendId:'SYNTHETIC_BACKEND', describeReadiness:()=>readiness,
  probeReadiness:async()=>readiness,
  readSecret:async()=>({secretValue:'synthetic-only',status:'ACTIVE',version:'v1'}),
};
const securityIdentity=buildD114SecurityIdentity('INE009A01021','EQ')!;

test('egress policy allowlist rejects invalid explicit values without echoing or binding',async()=>{
 assert.equal(parseDhanEgressPolicy(undefined),'DEFAULT');
 assert.equal(parseDhanEgressPolicy('DEFAULT'),'DEFAULT');
 assert.equal(parseDhanEgressPolicy('BLOCKED'),'BLOCKED');
 for (const raw of ['', 'blocked', 'TYPO_SECRET_DO_NOT_ECHO']) {
  assert.equal(parseDhanEgressPolicy(raw),null);
  const started=await startMarketDataDaemon({env:{...env,IIPS_DHAN_EGRESS_POLICY:raw},port:0});
  assert.equal(started.ok,false);
  if(!started.ok){assert.equal(started.code,'DHAN_EGRESS_POLICY_NOT_ALLOWED'); assert.ok(!started.error.includes(raw || 'TYPO_SECRET_DO_NOT_ECHO'));}
 }
});

test('blocked mode overrides even a ready backend and injected provider; normal mode preserves it',async()=>{
 for(const policy of ['BLOCKED','DEFAULT'] as const){
  let calls=0;
  const started=await startMarketDataDaemon({
   env:{...env,IIPS_DHAN_EGRESS_POLICY:policy},port:0,vaultBackend:backend,
   providerTransport:{async send(){calls++;return {status:503,bodyText:'{}'};}},
   now:()=>new Date('2026-12-08T06:00:00.000Z'),
  });
  assert.equal(started.ok,true); if(!started.ok) throw new Error('synthetic daemon failed');
  try {
   assert.equal(started.diagnostics.dhanEgressPolicy,policy);
   assert.match(formatDaemonStartupLine(started.diagnostics),new RegExp(`dhanEgressPolicy=${policy}`));
   assert.equal(started.diagnostics.vendorEgressMode,policy==='BLOCKED'?'DISABLED_PRE_ACCESS':'SYNTHETIC_INJECTED');
   const client=new MarketDataTransportClient(started.diagnostics.baseUrl,token,{env:{}});
   const diag=await client.diagnostics(); assert.equal(diag.ok,true);
   if(diag.ok) assert.equal(diag.vendorEgressMode,policy==='BLOCKED'?'DISABLED_PRE_ACCESS':'SYNTHETIC_INJECTED');
   if (diag.ok) assert.equal(diag.liveCredentialResolutionSupported,true);
   const verify = await client.verifyConnection({mode:'LIVE_PROBE'});
   assert.equal(verify.ok,true);
   if(verify.ok) assert.equal(verify.probeCount,policy==='BLOCKED'?0:1);
   if(policy==='BLOCKED') assert.equal(calls,0);
   else assert.equal(calls,1,'positive verification control must reach synthetic provider');
   const quote=await client.getQuote({companyId:'EQ_INFY_IN',securityIdentity,exchangeSegment:'NSE_EQ'});
   assert.equal(quote.ok,false);
   if(!quote.ok) assert.equal(quote.failure.code,policy==='BLOCKED'?'TRANSPORT_FAILURE':'HTTP_ERROR');
   if(policy==='BLOCKED') assert.equal(calls,0); else assert.ok(calls>1,'quote positive control must reach synthetic provider');
   const beforeHistorical=calls;
   const historical=await client.getHistorical({companyId:'EQ_INFY_IN',exchangeSegment:'NSE_EQ',isin:'INE009A01021',interval:'1D',fromDate:'2026-11-01',toDate:'2026-11-10'});
   assert.equal(historical.ok,false);
   if(!historical.ok) assert.equal(historical.failure.code,policy==='BLOCKED'?'TRANSPORT_FAILURE':'HTTP_ERROR');
   if(policy==='BLOCKED') assert.equal(calls,0,'blocked provider must never be invoked');
   else assert.ok(calls>beforeHistorical,'historical positive control must reach synthetic provider');
  } finally { await started.handle.shutdown(); }
 }
});
