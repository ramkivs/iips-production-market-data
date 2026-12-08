import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BODY, TARGET, VENDOR_BODY, inspectRawChain, performCapture, redactedHeaders,
  readOnce, verifyLocalInputs, verifyRawProjection } from '../evidence/dhan-w17-e4/scripts/thyrocare/w17-short-window-capture.mjs';
import { sha256 } from '../evidence/dhan-w17-e4/scripts/w17-common.mjs';
import * as actualValidator from '../evidence/dhan-w17-e4/scripts/w17-validate.mjs';

const script = resolve('evidence/dhan-w17-e4/scripts/thyrocare/w17-short-window-capture.mjs');
const token = 'synthetic-local-token-75e4';
const timestamps = ['2025-11-26T18:30:00.000Z', '2025-11-27T18:30:00.000Z', '2025-11-30T18:30:00.000Z'];
const candles = timestamps.map((s) => ({ companyId: TARGET.companyId, symbol: 'THYROCARE TECH LTD', interval: '1d', candleStart: s,
  candleEnd: new Date(Date.parse(s) + 86400000).toISOString(), open: 30, high: 33, low: 27, close: 30, volume: 100, isAdjusted: false }));
const dto = { open: [30,30,30], high: [33,33,33], low: [27,27,27], close: [30,30,30], volume: [100,100,100], timestamp: timestamps.map(s => Date.parse(s)/1000) };
const bodyHash = (text) => sha256(text);
const headers = [{name:'Content-Type',value:'application/json'}, {name:'access-token',value:'[REDACTED]'}, {name:'client-id',value:'[REDACTED]'}];
function fixtureRaw(correlationId, status=200, seq=1) {
  const requestBody = JSON.stringify(VENDOR_BODY), responseBody = status === 200 ? JSON.stringify(dto) : '{"status":"failure"}';
  const doc = { schemaVersion:1, recordId:'DHAN-HTTP-RAW-EXCHANGE', correlationId, exchangeSequence:seq,
    outcome:'RESPONSE_RECEIVED', capturedAtUtc:'2026-12-08T00:00:00.000Z',
    request:{method:'POST',url:'https://api.dhan.co/v2/charts/historical',pathSuffix:'/charts/historical', headers:structuredClone(headers),
      redactedHeaderNames:['access-token','client-id'],body:requestBody,bodyBytes:Buffer.byteLength(requestBody),bodySha256:bodyHash(requestBody)},
    response:{httpStatus:status,bodyText:responseBody,bodyBytes:Buffer.byteLength(responseBody),bodySha256:bodyHash(responseBody),parseableJson:true} };
  const text = JSON.stringify(doc); return { file:`raw-exchange-${seq}.json`, text, sha256:sha256(text), doc, parseError:null };
}
function daemonBody(id) {
  return { ok:true, result:{ candles:structuredClone(candles), returnedCandleCount:3, coverageClaim:'ACCESS_PENDING_UNVERIFIED',
    requestedFromDate:BODY.fromDate,requestedToDate:BODY.toDate,correlationId:id,
    provenance:{ observationScope:{companyId:TARGET.companyId,exchangeSegment:TARGET.exchangeSegment,isin:TARGET.isin,interval:'1d'},
      retrievalTimestamp:'2026-12-08T00:00:00.000Z', servedFromCache:false,
      revision:{state:'BASELINE',contentDigest:actualValidator.contentDigestForTest(candles),priorContentDigest:null} } } };
}
function response(body, status=200) { return {status, headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify(body)}; }
function temp() { const root=mkdtempSync(join(tmpdir(),'w17-short-')); mkdirSync(join(root,'raw')); return {root,raw:join(root,'raw'),out:join(root,'out')}; }
function runCli(args, env = {}) {
  const safe = {}; for (const k of ['PATH','SystemRoot','WINDIR','SystemDrive','PATHEXT','TEMP','TMP','HOME','USERPROFILE']) if (process.env[k]) safe[k]=process.env[k];
  return spawnSync(process.execPath,[script,...args],{encoding:'utf8',env:{...safe,...env},timeout:30000});
}

test('fixed candidate and local P7 mapping validate offline', () => {
  const v = verifyLocalInputs(); assert.equal(v.zipSha256.length,3); assert.match(v.note,/not proof/);
});
test('CLI preflight makes no artifacts; execute and scope flags fail closed', () => {
  const t=temp(); try {
    let p=runCli([], {IIPS_MARKET_DATA_TRANSPORT_TOKEN:token});
    assert.equal(p.status,0,p.stderr); assert.match(p.stdout,/READ-ONLY PREFLIGHT/); assert.ok(!p.stdout.includes(token));
    for (const args of [ ['--execute'], ['--authorize-short-window'], ['--execute','--capture-dir',t.raw,'--out',t.out], ['--execute','--execute'], ['--bogus'] ]) {
      p=runCli(args,{IIPS_MARKET_DATA_TRANSPORT_TOKEN:token}); assert.equal(p.status,2); assert.ok(!p.stdout.includes(token) && !p.stderr.includes(token));
      assert.ok(!readdirSync(t.root).includes('out'));
    }
    // Even with both switches and valid paths, no token fails before imports or transport.
    p=runCli(['--execute','--authorize-short-window','--capture-dir',t.raw,'--out',t.out]);
    assert.equal(p.status,2,p.stderr); assert.ok(!readdirSync(t.root).includes('out'));
    // An output nested in the daemon capture directory is rejected before token read.
    p=runCli(['--execute','--authorize-short-window','--capture-dir',t.raw,'--out',join(t.raw,'out')],{IIPS_MARKET_DATA_TRANSPORT_TOKEN:token});
    assert.equal(p.status,2,p.stderr); assert.ok(!readdirSync(t.raw).includes('out'));
  } finally { rmSync(t.root,{recursive:true,force:true}); }
});
test('readOnce issues exactly one request with fixed scope and never retries failures', async () => {
  let calls=0;
  const read=await readOnce({port:8791,token,correlationId:'synthetic-id',send:async (url,opts)=>{
    calls++; assert.equal(url,'http://127.0.0.1:8791/v1/historical'); assert.deepEqual(JSON.parse(opts.body),BODY);
    assert.equal(opts.headers['X-IIPS-Trace-Version'],'1'); assert.equal(opts.headers['X-IIPS-Action-Id'],'synthetic-id');
    assert.equal(opts.headers.Authorization,`Bearer ${token}`); assert.equal(opts.redirect,'error'); throw Object.assign(new Error(token),{code:'ECONNRESET'});
  }});
  assert.equal(calls,1); assert.equal(read.transportError,'ECONNRESET'); assert.ok(!JSON.stringify(read).includes(token));
});
test('raw chain accepts single response and bounded 401/403 retry, rejects wrong bodies or extra retry', () => {
  const id='synthetic-id'; const one=fixtureRaw(id,200,3);
  assert.equal(inspectRawChain([one],id).ok,true);
  for (const code of [401,403]) assert.equal(inspectRawChain([one,fixtureRaw(id,code,2)],id).ok,true);
  assert.equal(inspectRawChain([],id).ok,false);
  assert.equal(inspectRawChain([fixtureRaw(id,200,1),fixtureRaw(id,200,2)],id).ok,false);
  assert.equal(inspectRawChain([fixtureRaw(id,401,1),fixtureRaw(id,403,2),fixtureRaw(id,200,3)],id).ok,false);
  assert.equal(inspectRawChain([one],'other').ok,false);
  for (const mutation of [d=>d.request.body+=' ', d=>d.response.bodyBytes++, d=>d.request.url+='?x=1',
    d=>d.request.headers[1].value=token, d=>d.request.headers.push({name:'Authorization',value:token}), d=>d.response.httpStatus=500,
    d=>d.response.bodyText=123, d=>d.request.headers.push({name:123,value:'x'})]) {
    const x=fixtureRaw(id); mutation(x.doc); assert.equal(inspectRawChain([x],id).ok,false);
  }
  assert.equal(redactedHeaders({request:{headers:[{name:123}]}}),false);
});
test('projection checks every OHLCV field, three IST sessions and raw timestamps', () => {
  const raw=fixtureRaw('id').doc, result={candles:structuredClone(candles),returnedCandleCount:3};
  assert.equal(verifyRawProjection(raw,result),true);
  for (const mutate of [r=>r.candles[0].open++, r=>r.candles[1].volume++, r=>r.candles.reverse(),
    r=>r.candles[2].candleStart='2025-12-01T18:30:00.000Z', r=>r.candles[0].companyId='OTHER']) {
    const copy=structuredClone(result); mutate(copy); assert.equal(verifyRawProjection(raw,copy),false);
  }
});

test('full synthetic success uses actual offline validator, retains raw bytes and never qualifies', async () => {
  const t=temp(); let calls=0;
  try {
    const send=async (_url,opts)=>{
      calls++; const id=opts.headers['X-IIPS-Action-Id'];
      const raw=fixtureRaw(id); writeFileSync(join(t.raw,raw.file),raw.text);
      assert.ok(readdirSync(t.out).includes('ATTEMPT.json'), 'marker must predate request');
      return response(daemonBody(id));
    };
    const summary=await performCapture({captureRoot:t.raw,output:t.out,port:8791,token,local:{synthetic:true},validator:actualValidator,send});
    assert.equal(calls,1); assert.equal(summary.outcome,'CAPTURE_EVIDENCE_RETAINED',JSON.stringify(summary));
    assert.equal(summary.vendorQualification,'NOT_VENDOR_QUALIFIED'); assert.equal(summary.r2v,'OPEN');
    assert.equal(summary.rawChain.files[0].sourceFileSha256,summary.rawChain.files[0].copySha256);
    assert.equal(readFileSync(join(t.raw,'raw-exchange-1.json'),'utf8'),readFileSync(join(t.out,'raw-exchange-1.json'),'utf8'));
    assert.equal(JSON.parse(readFileSync(join(t.out,'validation.json'),'utf8')).overallStatus,'PASS');
    assert.ok(!readdirSync(t.out).some(f=>readFileSync(join(t.out,f),'utf8').includes(token)));
    await assert.rejects(performCapture({captureRoot:t.raw,output:t.out,port:8791,token,local:{},validator:actualValidator,send}));
    assert.equal(calls,1);
  } finally { rmSync(t.root,{recursive:true,force:true}); }
});

test('full synthetic bounded retry retains both captures with actual offline validator', async () => {
  const t=temp(); try {
    const send=async (_url,opts)=>{ const id=opts.headers['X-IIPS-Action-Id'];
      for(const entry of [fixtureRaw(id,401,4),fixtureRaw(id,200,5)]) writeFileSync(join(t.raw,entry.file),entry.text);
      return response(daemonBody(id)); };
    const s=await performCapture({captureRoot:t.raw,output:t.out,port:8791,token,local:{},validator:actualValidator,send});
    assert.equal(s.outcome,'CAPTURE_EVIDENCE_RETAINED',JSON.stringify(s)); assert.equal(s.rawChain.count,2);
    assert.equal(s.rawChain.copied,2); assert.equal(s.scriptRetries,0);
  } finally { rmSync(t.root,{recursive:true,force:true}); }
});

test('missing/mismatched or unsafe captures and transport failures remain inconclusive and preserve marker', async () => {
  for (const scenario of ['missing','mismatch','unredacted','fetch-failed','wrong-correlation','cached']) {
    const t=temp(); let calls=0;
    try {
      const send=async (_url,opts)=>{ calls++; const id=opts.headers['X-IIPS-Action-Id'];
        if (scenario==='fetch-failed') throw Object.assign(new Error(token),{code:'ETIMEDOUT'});
        if (scenario!=='missing') { const raw=fixtureRaw(scenario==='wrong-correlation'?'other':id);
          if (scenario==='mismatch') raw.doc.request.body='wrong';
          if (scenario==='unredacted') raw.doc.request.headers[1].value='synthetic-dhan-secret';
          writeFileSync(join(t.raw,raw.file),JSON.stringify(raw.doc)); }
        const b=daemonBody(id); if(scenario==='cached') b.result.provenance.servedFromCache=true;
        return response(b);
      };
      const s=await performCapture({captureRoot:t.raw,output:t.out,port:8791,token,local:{},validator:actualValidator,send});
      assert.equal(calls,1,scenario); assert.equal(s.outcome,'INCONCLUSIVE',scenario);
      assert.ok(readdirSync(t.out).includes('ATTEMPT.json')); assert.ok(readdirSync(t.out).includes('observation.json'));
      if(scenario==='unredacted') assert.equal(s.rawChain.copied,0);
      for (const file of readdirSync(t.out)) { const text=readFileSync(join(t.out,file),'utf8'); assert.ok(!text.includes(token)); assert.ok(!text.includes('synthetic-dhan-secret')); }
    } finally { rmSync(t.root,{recursive:true,force:true}); }
  }
});

test('transport token appearing in returned text is never written to a package', async () => {
  const t=temp(); const previous=process.env.IIPS_MARKET_DATA_TRANSPORT_TOKEN;
  process.env.IIPS_MARKET_DATA_TRANSPORT_TOKEN=token;
  try {
    const send=async ()=>response({ok:false,error:{message:token}},500);
    await assert.rejects(performCapture({captureRoot:t.raw,output:t.out,port:8791,token,local:{},validator:actualValidator,send}));
    assert.ok(readdirSync(t.out).includes('ATTEMPT.json'));
    for(const file of readdirSync(t.out)) assert.ok(!readFileSync(join(t.out,file),'utf8').includes(token));
  } finally {
    if(previous===undefined) delete process.env.IIPS_MARKET_DATA_TRANSPORT_TOKEN; else process.env.IIPS_MARKET_DATA_TRANSPORT_TOKEN=previous;
    rmSync(t.root,{recursive:true,force:true});
  }
});

test('offline validator exception is inconclusive and preserves observation and raw capture', async () => {
  const t=temp(); try {
    const send=async (_url,opts)=>{ const id=opts.headers['X-IIPS-Action-Id']; const raw=fixtureRaw(id);
      writeFileSync(join(t.raw,raw.file),raw.text); return response(daemonBody(id)); };
    const validator={contentDigestForTest:actualValidator.contentDigestForTest,validateObservation:()=>{throw new Error('synthetic fault');}};
    const s=await performCapture({captureRoot:t.raw,output:t.out,port:8791,token,local:{},validator,send});
    assert.equal(s.outcome,'INCONCLUSIVE'); assert.equal(s.offlineValidationStatus,'UNAVAILABLE');
    assert.ok(readdirSync(t.out).includes('observation.json')); assert.ok(readdirSync(t.out).includes('raw-exchange-1.json'));
  } finally { rmSync(t.root,{recursive:true,force:true}); }
});

test('body read failure retains the already-received HTTP status without retrying', async () => {
  let calls=0;
  const read=await readOnce({port:8791,token,correlationId:'synthetic',send:async()=>{
    calls++; return {status:502,headers:new Headers({'content-type':'application/json'}),
      text:async()=>{throw Object.assign(new Error(token),{code:'ECONNRESET'});}};
  }});
  assert.equal(calls,1); assert.equal(read.status,502); assert.ok(read.headersReceivedAtUtc);
  assert.equal(read.receivedAtUtc,null); assert.equal(read.transportError,'ECONNRESET');
  assert.ok(!JSON.stringify(read).includes(token));
});
