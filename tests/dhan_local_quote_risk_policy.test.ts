/** Offline daemon wiring tests: synthetic files, ephemeral loopback only, no Dhan calls. */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMarketDataDaemon } from '../src/providers/dhan/dhan_local_daemon.js';

const at = (h: string) => `2026-12-08T${h}+05:30`;
const calendar = {schemaVersion:1,id:'synthetic',version:'1',reviewedBy:'test',days:[{exchange:'NSE',date:'2026-12-08',status:'OPEN',source:'synthetic',sessions:[{opensAt:at('09:15:00'),closesAt:at('15:30:00')}]}]};
const bytes = Buffer.from(JSON.stringify(calendar));
const policy = {schemaVersion:1,id:'synthetic',version:'fixture-1',calendarSha256:createHash('sha256').update(bytes).digest('hex'),days:[{exchange:'NSE',date:'2026-12-08',status:'OPEN',riskIntervals:[{opensAt:at('09:15:00'),closesAt:at('16:00:00')}],blockedObservations:[{opensAt:at('15:38:00'),closesAt:at('15:45:00')}]}]};
const token='offline-synthetic-token';
const query='/v1/freshness?domain=D01_QUOTES&companyId=COMP-A&exchangeSegment=NSE_EQ&securityId=ISIN%3AINE000SYNTH1%3AEQ';

async function status(env: Record<string,string>) {
  const started=await startMarketDataDaemon({env,port:0,transportToken:token});
  assert.equal(started.ok,true);
  if (!started.ok) throw new Error('test daemon failed');
  try {
    assert.equal(started.diagnostics.vendorEgressMode,'DISABLED_PRE_ACCESS');
    const response=await fetch(started.diagnostics.baseUrl+query,{headers:{authorization:`Bearer ${token}`}});
    assert.equal(response.status,200);
    return await response.json() as Record<string,unknown>;
  } finally { await started.handle.shutdown(); }
}

test('daemon policy is disabled by default and explicit synthetic file opt-in reaches HTTP status', async () => {
  const dir=mkdtempSync(join(tmpdir(),'ipd-local-policy-'));
  try {
    const c=join(dir,'calendar.json'),p=join(dir,'policy.json');
    writeFileSync(c,bytes); writeFileSync(p,JSON.stringify(policy));
    const disabled=await status({IIPS_TRADING_CALENDAR_PATH:c});
    assert.equal(disabled.quotePolicyMode,'DISABLED'); assert.equal(disabled.policyContractVersion,undefined);
    const enabled=await status({IIPS_TRADING_CALENDAR_PATH:c,IIPS_QUOTE_RISK_POLICY_PATH:p});
    assert.equal(enabled.quotePolicyMode,'BOUNDED_RISK_CONFIGURED'); assert.equal(enabled.policyContractVersion,1);
    assert.equal(enabled.policyVersion,'fixture-1'); assert.equal(enabled.cacheState,'MISS');
    assert.equal(enabled.policyAssessment,undefined); // cold cache: not coverage proof
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('explicit invalid policy configuration fails startup, with no silent fallback or path disclosure', async () => {
  const dir=mkdtempSync(join(tmpdir(),'ipd-local-policy-'));
  try {
    const c=join(dir,'calendar.json'), p=join(dir,'policy.json');
    writeFileSync(c,bytes); writeFileSync(p,JSON.stringify(policy));
    const variants: Record<string,string>[]=[
      {IIPS_QUOTE_RISK_POLICY_PATH:''},
      {IIPS_QUOTE_RISK_POLICY_PATH:p},
      {IIPS_TRADING_CALENDAR_PATH:c,IIPS_QUOTE_RISK_POLICY_PATH:join(dir,'missing.json')},
      {IIPS_TRADING_CALENDAR_PATH:join(dir,'missing-calendar.json'),IIPS_QUOTE_RISK_POLICY_PATH:p},
    ];
    for (const env of variants) {
      const result=await startMarketDataDaemon({env,port:0,transportToken:token});
      if (result.ok) { await result.handle.shutdown(); throw new Error('unexpected start'); }
      assert.equal(result.phase,'configure'); assert.equal(result.code,'CONFIGURATION_INCOMPLETE'); assert.ok(!result.error.includes(dir));
    }
    writeFileSync(p,'{bad json');
    let result=await startMarketDataDaemon({env:{IIPS_TRADING_CALENDAR_PATH:c,IIPS_QUOTE_RISK_POLICY_PATH:p},port:0,transportToken:token});
    if (result.ok) { await result.handle.shutdown(); throw new Error('unexpected start'); }
    writeFileSync(p,JSON.stringify({...policy,calendarSha256:'0'.repeat(64)}));
    result=await startMarketDataDaemon({env:{IIPS_TRADING_CALENDAR_PATH:c,IIPS_QUOTE_RISK_POLICY_PATH:p},port:0,transportToken:token});
    if (result.ok) { await result.handle.shutdown(); throw new Error('unexpected start'); }
    assert.equal(result.code,'CONFIGURATION_INCOMPLETE');
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
