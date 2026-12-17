/** Fictional data only. Loader runs in-process; no daemon or provider is started. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildDraftManifest } from '../operator-scripts/Build-IipsNseBeDraftManifest.mjs';
import { loadGovernedP7InstrumentRegistry } from '../dist/src/providers/dhan/dhan_local_daemon.js';
import { buildD114SecurityIdentity } from '../dist/src/contracts/types.js';

const ids=['INE000SYNTH1','INE000SYNTH2'];
function record(isin,i,exchange='NSE',series='EQ') {
  const companyId=`COMP-SYNTH-${i}`, securityId=`ISIN:${isin}:${series}`, segment=exchange==='NSE'?'NSE_EQ':'BSE_EQ';
  const mapping={companyId, isin, securityId, exchange, symbol:`SYNTH${i}`, exchangeSegment:segment,
    dhanSecurityId:`${exchange==='NSE'?100+i:300+i}`,mappingProvenance:'DHAN_INSTRUMENT_MASTER',
    instrumentType:'EQUITY',active:true,lastVerifiedAt:'2026-11-06T05:00:00.000Z'};
  return {disposition:'QUALIFIED',exchange,segment:'E',series,isin,companyId,dhanSecurityId:mapping.dhanSecurityId,
    securityIdentity:{securityId,isin,series,isinAuthority:'NON_AUTHORITATIVE'},lineNumber:17,reason:'historical',mapping};
}
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'ipd-be-draft-')); t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const records=[record(ids[0],1),record(ids[1],2),record(ids[0],1,'BSE','A')];
  const baseline={task:'P7',records,registryEntries:records.map(r=>`${r.companyId}|${r.mapping.exchangeSegment}|${r.mapping.securityId}`),
    coverageByExchangeSeries:{'NSE:EQ':2,'BSE:A':1},totals:{qualified:3,registrySize:3},sources:[{filename:'historical'}]};
  const baselineBytes=Buffer.from(JSON.stringify(baseline));
  const candidate={schema:'iips.dhan.nse-be-offline-candidate/v1',status:'CANDIDATE_ONLY_NOT_QUALIFIED',
    baselineSha256:createHash('sha256').update(baselineBytes).digest('hex'), detailedMasterSha256:'b'.repeat(64),
    proposals:ids.map((isin,i)=>({companyId:`COMP-SYNTH-${i+1}`,isin,exchangeSegment:'NSE_EQ',symbol:`SYNTH${i+1}`,
      historical:{securityId:`ISIN:${isin}:EQ`,dhanSecurityId:`${101+i}`},proposed:{securityId:`ISIN:${isin}:BE`,dhanSecurityId:`${201+i}`}}))};
  return {dir,baseline,baselineBytes,candidate};
}

test('draft updates exactly two NSE records and does not invent provider verification',t=>{
  const f=fixture(t), before=JSON.stringify(f.baseline);
  const draft=buildDraftManifest(f.baselineBytes,f.candidate,'2026-12-17T00:00:00Z');
  assert.equal(JSON.stringify(f.baseline),before); assert.deepEqual(draft.records[2],f.baseline.records[2]);
  assert.equal(draft.ownerLocalDraft.status,'DRAFT_NOT_DEPLOYED_NOT_EXCHANGE_VERIFIED');
  assert.equal(draft.records[0].mapping.securityId,`ISIN:${ids[0]}:BE`);
  assert.equal(draft.records[0].mapping.dhanSecurityId,'201');
  assert.equal('lastVerifiedAt' in draft.records[0].mapping,false); assert.equal('lineNumber' in draft.records[0],false);
  assert.deepEqual(draft.coverageByExchangeSeries,{'NSE:EQ':0,'BSE:A':1,'NSE:BE':2});
  assert.deepEqual(draft.totals,f.baseline.totals);
});

test('actual offline P7 loader requires exact new NSE identity and preserves BSE EQ alias',t=>{
  const f=fixture(t), draft=buildDraftManifest(f.baselineBytes,f.candidate);
  const oldPath=join(f.dir,'old.json'), newPath=join(f.dir,'draft.json');
  writeFileSync(oldPath, f.baselineBytes); writeFileSync(newPath,JSON.stringify(draft));
  const old=loadGovernedP7InstrumentRegistry(oldPath), current=loadGovernedP7InstrumentRegistry(newPath);
  const eq=buildD114SecurityIdentity(ids[0],'EQ'), be=buildD114SecurityIdentity(ids[0],'BE');
  assert.equal(old.resolveExactIdentity('COMP-SYNTH-1','NSE_EQ',eq).status,'RESOLVED');
  assert.equal(current.resolveExactIdentity('COMP-SYNTH-1','NSE_EQ',eq).status,'UNRESOLVED');
  const updated=current.resolveExactIdentity('COMP-SYNTH-1','NSE_EQ',be);
  assert.equal(updated.status,'RESOLVED'); if(updated.status==='RESOLVED') assert.equal(updated.mapping.dhanSecurityId,'201');
  assert.equal(old.resolveExactIdentity('COMP-SYNTH-1','BSE_EQ',eq).status,'RESOLVED');
  assert.equal(current.resolveExactIdentity('COMP-SYNTH-1','BSE_EQ',eq).status,'RESOLVED');
  assert.equal(current.resolveExactIdentity('COMP-SYNTH-1','BSE_EQ',be).status,'UNRESOLVED');
  const bseNative=buildD114SecurityIdentity(ids[0],'A');
  assert.equal(current.resolveExactIdentity('COMP-SYNTH-1','BSE_EQ',bseNative).status,'RESOLVED');
});

test('loader refuses a draft whose BSE preservation metadata is inconsistent',t=>{
  const f=fixture(t), draft=buildDraftManifest(f.baselineBytes,f.candidate);
  draft.ownerLocalDraft.preservedBseAliases[0].dhanSecurityId='999';
  const file=join(f.dir,'bad.json');writeFileSync(file,JSON.stringify(draft));
  assert.throws(()=>loadGovernedP7InstrumentRegistry(file),/Invalid owner-local P7 draft alias/);
});

test('rejects altered baseline, mismatched candidate and inconsistent old identity',t=>{
  const f=fixture(t);
  assert.throws(()=>buildDraftManifest(Buffer.from('{}'),f.candidate),/BASELINE_INVALID/);
  assert.throws(()=>buildDraftManifest(f.baselineBytes,{...f.candidate,baselineSha256:'a'.repeat(64)}),/CANDIDATE_INVALID/);
  const bad=structuredClone(f.candidate); bad.proposals[0].historical.dhanSecurityId='999';
  assert.throws(()=>buildDraftManifest(f.baselineBytes,bad),/BASELINE_TARGET_NOT_UNIQUE/);
});

test('private CLI rechecks local input and never overwrites a draft',t=>{
  const f=fixture(t), baseline=join(f.dir,'baseline.json'), selection=join(f.dir,'selection.json'),master=join(f.dir,'master.csv');
  const output=join(f.dir,'candidate.json'), config=join(f.dir,'config.json'), draft=join(f.dir,'p7-be-draft.json');
  writeFileSync(baseline,f.baselineBytes);writeFileSync(selection,JSON.stringify({isins:ids}));
  writeFileSync(master,`EXCH_ID,SEGMENT,SECURITY_ID,ISIN,INSTRUMENT,SERIES,SYMBOL_NAME\nNSE,E,201,${ids[0]},EQUITY,BE,SYNTH1\nNSE,E,202,${ids[1]},EQUITY,BE,SYNTH2\n`);
  writeFileSync(config,JSON.stringify({baseline,selection,master,output}));
  const run=(script,args)=>spawnSync(process.execPath,[resolve(`operator-scripts/${script}`),...args],{encoding:'utf8'});
  const initial=run('Prepare-IipsNseBeCandidate.mjs',[config]);assert.equal(initial.status,0,initial.stderr);
  const made=run('Build-IipsNseBeDraftManifest.mjs',[f.dir]);assert.equal(made.status,0,made.stderr);
  assert.equal(existsSync(draft),true); const content=readFileSync(draft,'utf8');
  assert.doesNotMatch(made.stdout+made.stderr,/INE000SYNTH|SYNTH1|201/);
  const again=run('Build-IipsNseBeDraftManifest.mjs',[f.dir]);assert.notEqual(again.status,0);
  assert.equal(readFileSync(draft,'utf8'),content);
});
