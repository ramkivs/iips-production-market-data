#!/usr/bin/env node
// Isolated synthetic loopback proof for a selected compiled build; no real vault or vendor transport.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { createVerifiedModuleSnapshot } from './w17-verified-daemon-bootstrap.mjs';

async function main() {
  if (process.argv.length !== 3) throw new Error('expected build root');
  const root=process.argv[2];
  // Confirm the emitted snapshot matches its clean stamp and the checked-out commit.
  const snapshot=createVerifiedModuleSnapshot(root);
  const head=spawnSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'});
  const status=spawnSync('git',['-C',root,'status','--porcelain'],{encoding:'utf8'});
  assert.equal(head.status,0); assert.equal(status.status,0);
  assert.equal(head.stdout.trim(),snapshot.sourceCommit);
  assert.equal(status.stdout.trim(),'');
  const mod = path => pathToFileURL(resolve(root,'dist/src',path)).href;
  const [daemon,http,contracts] = await Promise.all([
    import(mod('providers/dhan/dhan_local_daemon.js')),
    import(mod('providers/dhan/dhan_market_data_http.js')),
    import(mod('contracts/types.js')),
  ]);
  assert.equal(daemon.parseDhanEgressPolicy('BLOCKED'),'BLOCKED');
  assert.equal(daemon.parseDhanEgressPolicy('not-allowed'),null);
  const readiness={backendId:'SYNTHETIC_BACKEND',liveResolutionSupported:true,prerequisiteSummary:'synthetic only'};
  const vaultBackend={backendId:'SYNTHETIC_BACKEND',describeReadiness:()=>readiness,
    probeReadiness:async()=>readiness,readSecret:async()=>({secretValue:'synthetic',status:'ACTIVE',version:'v1'})};
  for (const policy of ['BLOCKED','DEFAULT']) {
    let providerCalls=0;
    const started=await daemon.startMarketDataDaemon({
      env:{IIPS_DHAN_EGRESS_POLICY:policy,IIPS_MARKET_DATA_TRANSPORT_TOKEN:'synthetic-loopback-token',
        IIPS_DHAN_CLIENT_ID_SECRET_PATH:'vault://synthetic/client',IIPS_DHAN_ACCESS_TOKEN_SECRET_PATH:'vault://synthetic/token'},
      port:0,vaultBackend,providerTransport:{async send(){providerCalls++;return {status:503,bodyText:'{}'};}},
      now:()=>new Date('2026-12-08T06:00:00.000Z'),
    });
    assert.equal(started.ok,true);
    if (!started.ok) throw new Error('synthetic startup failed');
    try {
      assert.equal(started.diagnostics.dhanEgressPolicy,policy);
      assert.equal(started.diagnostics.vendorEgressMode,policy==='BLOCKED'?'DISABLED_PRE_ACCESS':'SYNTHETIC_INJECTED');
      const client=new http.MarketDataTransportClient(started.diagnostics.baseUrl,'synthetic-loopback-token',{env:{}});
      const diagnostics=await client.diagnostics();
      assert.equal(diagnostics.ok,true);
      assert.equal(diagnostics.liveCredentialResolutionSupported,true);
      assert.equal(diagnostics.vendorEgressMode,policy==='BLOCKED'?'DISABLED_PRE_ACCESS':'SYNTHETIC_INJECTED');
      const identity=contracts.buildD114SecurityIdentity('INE009A01021','EQ');
      assert.ok(identity);
      const verification=await client.verifyConnection({mode:'LIVE_PROBE'});
      assert.equal(verification.ok,true);
      assert.equal(verification.probeCount,policy==='BLOCKED'?0:1);
      assert.equal(providerCalls,policy==='BLOCKED'?0:1);
      const quote=await client.getQuote({companyId:'EQ_INFY_IN',securityIdentity:identity,exchangeSegment:'NSE_EQ'});
      assert.equal(quote.ok,false);
      assert.equal(quote.failure.code,policy==='BLOCKED'?'TRANSPORT_FAILURE':'HTTP_ERROR');
      if (policy==='BLOCKED') assert.equal(providerCalls,0); else assert.ok(providerCalls>1);
      const beforeHistorical=providerCalls;
      const historical=await client.getHistorical({companyId:'EQ_INFY_IN',exchangeSegment:'NSE_EQ',isin:'INE009A01021',interval:'1D',fromDate:'2026-11-01',toDate:'2026-11-10'});
      assert.equal(historical.ok,false);
      assert.equal(historical.failure.code,policy==='BLOCKED'?'TRANSPORT_FAILURE':'HTTP_ERROR');
      if (policy==='BLOCKED') assert.equal(providerCalls,0);
      else assert.ok(providerCalls>beforeHistorical,'historical must reach synthetic provider');
    } finally { await started.handle.shutdown(); }
  }
  console.log('BLOCKED_EGRESS_SYNTHETIC_PREFLIGHT_OK');
}
main().catch(()=>{console.error('Blocked Dhan egress synthetic preflight failed; no services were stopped.');process.exitCode=1;});
