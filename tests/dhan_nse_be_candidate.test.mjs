/** Fictional data only; no daemon, prices or credentials. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { prepareCandidate } from '../operator-scripts/Prepare-IipsNseBeCandidate.mjs';

const ids = ['INE000SYNTH1', 'INE000SYNTH2'];
const header = 'EXCH_ID,SEGMENT,SECURITY_ID,ISIN,INSTRUMENT,SERIES,SYMBOL_NAME,DISPLAY_NAME';
const row = (id, isin, series, symbol, extra = 'fictional') => `NSE,E,${id},${isin},EQUITY,${series},${symbol},${extra}`;
function record(isin, i) {
  const mapping = { companyId: `COMP-SYNTH-${i}`, isin, securityId: `ISIN:${isin}:EQ`, exchange:'NSE', symbol:`SYNTH${i}`,
    exchangeSegment:'NSE_EQ', dhanSecurityId: `${100+i}`, mappingProvenance:'DHAN_INSTRUMENT_MASTER', instrumentType:'EQUITY', active:true };
  return { disposition:'QUALIFIED', exchange:'NSE', segment:'E', series:'EQ', isin, companyId:mapping.companyId,
    dhanSecurityId:mapping.dhanSecurityId, mapping };
}
function fixture(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'nse-be-test-')); t.after(() => rmSync(dir, {recursive:true, force:true}));
  const baseline = options.baseline ?? { records: ids.map((id, i) => record(id, i+1)) };
  const csv = options.csv ?? `${header}\r\n${row('201',ids[0],'BE','SYNTH1','"fictional, name"')}\r\n${row('202',ids[1],'BE','SYNTH2','"two\nlines"')}\r\n`;
  const masterPath = join(dir, 'master.csv'); writeFileSync(masterPath, csv);
  const selectionBytes = Buffer.from(JSON.stringify(options.selection ?? {isins:ids}));
  const baselineBytes = Buffer.from(JSON.stringify(baseline));
  return {dir, masterPath, baselineBytes, selectionBytes, csv, baseline};
}
const prepare = (f) => prepareCandidate({...f, preparedAt:'2026-12-17T00:00:00.000Z'});

test('creates two non-loadable proposals from exact fictional master rows; retains hashes', async t => {
  const f = fixture(t); const result = await prepare(f);
  assert.equal(result.status,'CANDIDATE_ONLY_NOT_QUALIFIED'); assert.equal(result.proposals.length,2);
  assert.equal(result.proposals[0].historical.securityId, `ISIN:${ids[0]}:EQ`);
  assert.equal(result.proposals[0].proposed.securityId, `ISIN:${ids[0]}:BE`);
  assert.equal(result.proposals[0].proposed.dhanSecurityId,'201');
  assert.equal(result.detailedMasterSha256,createHash('sha256').update(f.csv).digest('hex'));
  assert.equal(result.baselineSha256,createHash('sha256').update(f.baselineBytes).digest('hex'));
  assert.equal('records' in result,false); assert.equal('lastVerifiedAt' in result.proposals[0].proposed,false);
  assert.equal(readFileSync(f.masterPath,'utf8'), f.csv);
});

test('rejects wrong, duplicated or incomplete selection', async t => {
  for (const selection of [{isins:[ids[0]]},{isins:[ids[0],ids[0]]},{isins:[ids[0],'bad']}]) {
    const f=fixture(t,{selection}); await assert.rejects(prepare(f),/SELECTION_INVALID/);
  }
});

test('rejects missing, duplicate, wrong-series, wrong-symbol or malformed provider ID', async t => {
  const bad = [
    `${header}\n${row('201',ids[0],'BE','SYNTH1')}\n`,
    `${header}\n${row('201',ids[0],'BE','SYNTH1')}\n${row('203',ids[0],'EQ','SYNTH1')}\n${row('202',ids[1],'BE','SYNTH2')}\n`,
    `${header}\n${row('201',ids[0],'EQ','SYNTH1')}\n${row('202',ids[1],'BE','SYNTH2')}\n`,
    `${header}\n${row('201',ids[0],'BE','WRONG')}\n${row('202',ids[1],'BE','SYNTH2')}\n`,
    `${header}\n${row('0',ids[0],'BE','SYNTH1')}\n${row('202',ids[1],'BE','SYNTH2')}\n`,
    `${header}\n${row('101',ids[0],'BE','SYNTH1')}\n${row('202',ids[1],'BE','SYNTH2')}\n`,
  ];
  for (const csv of bad) await assert.rejects(prepare(fixture(t,{csv})),/MASTER_TARGET_/);
});

test('rejects invalid CSV and missing required column', async t => {
  for (const csv of ['EXCH_ID,ISIN\nNSE,X\n', `${header}\n${row('201',ids[0],'BE','SYNTH1','"unfinished')}\n`]) {
    await assert.rejects(prepare(fixture(t,{csv})),/MASTER_(HEADER|CSV)_INVALID/);
  }
});

test('rejects ambiguous historical target and provider ID collision on same segment', async t => {
  const duplicate={records:[record(ids[0],1),record(ids[0],1),record(ids[1],2)]};
  await assert.rejects(prepare(fixture(t,{baseline:duplicate})),/BASELINE_TARGET_NOT_UNIQUE/);
  const other=record('INE000SYNTH3',3); other.mapping.dhanSecurityId='201'; other.dhanSecurityId='201';
  await assert.rejects(prepare(fixture(t,{baseline:{records:[record(ids[0],1),record(ids[1],2),other]}})),/PROVIDER_ID_CONFLICT/);
  const csv=`${header}\n${row('201',ids[0],'BE','SYNTH1')}\n${row('201',ids[1],'BE','SYNTH2')}\n`;
  await assert.rejects(prepare(fixture(t,{csv})),/PROVIDER_ID_CONFLICT/);
});

test('CLI writes only a new candidate and never prints identifiers or overwrites an existing file', t => {
  const f=fixture(t); const baseline=join(f.dir,'baseline.json'), selection=join(f.dir,'selection.json'), config=join(f.dir,'config.json'), output=join(f.dir,'candidate.json');
  // PowerShell 5 writes BOM-prefixed UTF-8 JSON; all three inputs accept it.
  writeFileSync(baseline,Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),f.baselineBytes]));
  writeFileSync(selection,Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),f.selectionBytes]));
  writeFileSync(config, Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(JSON.stringify({baseline,selection,master:f.masterPath,output}))]));
  const command = () => spawnSync(process.execPath,[resolve('operator-scripts/Prepare-IipsNseBeCandidate.mjs'),config],{encoding:'utf8'});
  const first=command(); assert.equal(first.status,0,first.stderr); assert.equal(existsSync(output),true);
  assert.doesNotMatch(first.stdout+first.stderr,/INE000SYNTH|SYNTH1|201/);
  const saved=readFileSync(output,'utf8'); const second=command();
  assert.notEqual(second.status,0); assert.equal(readFileSync(output,'utf8'),saved);
  assert.doesNotMatch(second.stdout+second.stderr,/INE000SYNTH|SYNTH1|201/);
});
