#!/usr/bin/env node
/**
 * Offline, owner-local EQ -> BE mapping proposal for exactly two selected ISINs.
 * The output is NOT a P7 manifest and cannot be loaded as qualified mappings.
 * No network, prices, daemon, holding writes, or runtime changes. Private inputs,
 * identifiers, provider IDs and file paths are never printed.
 */
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, openSync, writeFileSync, closeSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';

const fail = (code) => { throw new Error(code); };
const upper = (s) => typeof s === 'string' ? s.trim().toUpperCase() : '';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
// Windows PowerShell 5 commonly writes UTF-8 JSON with a BOM.
const parseJson = (bytes) => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
const isinPattern = /^[A-Z0-9]{12}$/;
const positiveId = (s) => typeof s === 'string' && /^[1-9][0-9]*$/.test(s);

/** Parse the CSV incrementally: supports quoted commas, quotes, CRLF and multiline cells. */
async function readTargets(path, targets) {
  const wanted = new Set(targets);
  const matches = new Map(targets.map((isin) => [isin, []]));
  const digest = createHash('sha256');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let header = null, field = '', row = [], state = 'START', skipLF = false, rows = 0;
  let firstChar = true;
  function addField() { row.push(field); field = ''; }
  function addRow() {
    addField();
    if (row.length === 1 && row[0] === '') { row = []; return; }
    if (!header) {
      header = row.map((s) => s.trim());
      if (new Set(header).size !== header.length) fail('MASTER_HEADER_INVALID');
      for (const name of ['EXCH_ID', 'SEGMENT', 'SECURITY_ID', 'ISIN', 'INSTRUMENT', 'SERIES', 'SYMBOL_NAME']) {
        if (!header.includes(name)) fail('MASTER_HEADER_INVALID');
      }
    } else {
      if (++rows > 1_000_000 || row.length > header.length) fail('MASTER_ROW_INVALID');
      const value = (name) => (row[header.indexOf(name)] ?? '').trim();
      const isin = upper(value('ISIN'));
      if (wanted.has(isin) && upper(value('EXCH_ID')) === 'NSE' && upper(value('SEGMENT')) === 'E' && upper(value('INSTRUMENT')) === 'EQUITY') {
        matches.get(isin).push({ isin, series: upper(value('SERIES')), symbol: upper(value('SYMBOL_NAME')), id: value('SECURITY_ID') });
      }
    }
    row = [];
  }
  function consume(text) {
    for (const ch of text) {
      if (firstChar) { firstChar = false; if (ch === '\uFEFF') continue; }
      if (skipLF) { skipLF = false; if (ch === '\n') continue; }
      if (state === 'QUOTED') {
        if (ch === '"') state = 'AFTER_QUOTE'; else field += ch;
      } else if (state === 'AFTER_QUOTE') {
        if (ch === '"') { field += '"'; state = 'QUOTED'; }
        else if (ch === ',') { addField(); state = 'START'; }
        else if (ch === '\r' || ch === '\n') { addRow(); state = 'START'; if (ch === '\r') skipLF = true; }
        else if (ch !== ' ' && ch !== '\t') fail('MASTER_CSV_INVALID');
      } else if (ch === ',') { addField(); state = 'START'; }
      else if (ch === '\r' || ch === '\n') { addRow(); state = 'START'; if (ch === '\r') skipLF = true; }
      else if (ch === '"') { if (state !== 'START') fail('MASTER_CSV_INVALID'); state = 'QUOTED'; }
      else { field += ch; state = 'RAW'; }
      if (field.length > 1_048_576 || row.length > 1000) fail('MASTER_CSV_INVALID');
    }
  }
  for await (const bytes of createReadStream(path)) { digest.update(bytes); consume(decoder.decode(bytes, { stream: true })); }
  consume(decoder.decode());
  if (state === 'QUOTED') fail('MASTER_CSV_INVALID');
  if (field !== '' || row.length || state !== 'START') addRow();
  if (!header || rows === 0) fail('MASTER_HEADER_INVALID');
  return { matches, hash: digest.digest('hex') };
}

/** Build a proposal only. Selection, baseline and the master stay owner-local. */
export async function prepareCandidate({ baselineBytes, selectionBytes, masterPath, preparedAt = new Date().toISOString() }) {
  const selection = parseJson(selectionBytes);
  if (!selection || !Array.isArray(selection.isins) || selection.isins.length !== 2) fail('SELECTION_INVALID');
  const targets = selection.isins.map(upper);
  if (targets.some((v) => !isinPattern.test(v)) || new Set(targets).size !== 2) fail('SELECTION_INVALID');
  const baseline = parseJson(baselineBytes);
  if (!baseline || !Array.isArray(baseline.records)) fail('BASELINE_INVALID');
  const qualified = baseline.records.filter((r) => r && r.disposition === 'QUALIFIED' && r.mapping);
  const oldRows = targets.map((isin) => {
    const found = qualified.filter((r) => upper(r.mapping.isin) === isin && r.mapping.exchangeSegment === 'NSE_EQ');
    if (found.length !== 1) fail('BASELINE_TARGET_NOT_UNIQUE');
    const r = found[0], m = r.mapping;
    if (r.exchange !== 'NSE' || r.segment !== 'E' || r.series !== 'EQ' || upper(r.isin) !== isin ||
        upper(m.isin) !== isin || m.securityId !== `ISIN:${isin}:EQ` || m.exchange !== 'NSE' ||
        m.instrumentType !== 'EQUITY' || m.active !== true || m.mappingProvenance !== 'DHAN_INSTRUMENT_MASTER' ||
        typeof m.companyId !== 'string' || !m.companyId.trim() || !upper(m.symbol) || !positiveId(m.dhanSecurityId) ||
        r.dhanSecurityId !== m.dhanSecurityId || r.companyId !== m.companyId) fail('BASELINE_TARGET_INVALID');
    return m;
  });
  const { matches, hash } = await readTargets(masterPath, targets);
  const proposals = targets.map((isin, i) => {
    const rows = matches.get(isin);
    if (rows.length !== 1) fail('MASTER_TARGET_NOT_UNIQUE');
    const row = rows[0], old = oldRows[i];
    if (row.series !== 'BE' || row.symbol !== upper(old.symbol) || !positiveId(row.id) || row.id === old.dhanSecurityId) fail('MASTER_TARGET_MISMATCH');
    const conflict = qualified.some((r) => r.mapping.exchangeSegment === 'NSE_EQ' && r.mapping.dhanSecurityId === row.id && upper(r.mapping.isin) !== isin);
    if (conflict) fail('PROVIDER_ID_CONFLICT');
    return { companyId: old.companyId, isin, exchangeSegment: 'NSE_EQ', symbol: old.symbol,
      historical: { securityId: old.securityId, dhanSecurityId: old.dhanSecurityId },
      proposed: { securityId: `ISIN:${isin}:BE`, dhanSecurityId: row.id } };
  });
  if (new Set(proposals.map((p) => p.proposed.dhanSecurityId)).size !== 2) fail('PROVIDER_ID_CONFLICT');
  return { schema: 'iips.dhan.nse-be-offline-candidate/v1', status: 'CANDIDATE_ONLY_NOT_QUALIFIED',
    preparedAt, baselineSha256: sha256(baselineBytes), detailedMasterSha256: hash,
    limitations: ['Not a P7 manifest; do not load into the daemon.', 'Dhan master observations do not independently prove the current exchange listing.',
      'Actual loaded daemon mappings and requested provider IDs remain unverified.'], proposals };
}

async function main() {
  // Paths are read from a private JSON config, not command-line ISINs or provider IDs.
  if (process.argv.length !== 3) fail('USAGE');
  const configPath = resolve(process.argv[2]);
  const config = parseJson(readFileSync(configPath));
  if (!config || ['baseline', 'selection', 'master', 'output'].some((k) => typeof config[k] !== 'string' || !config[k].trim())) fail('CONFIG_INVALID');
  const paths = ['baseline', 'selection', 'master', 'output'].map((k) => resolve(config[k]));
  if (new Set([configPath, ...paths]).size !== 5) fail('PATHS_MUST_DIFFER');
  const [baselinePath, selectionPath, masterPath, outputPath] = paths;
  const candidate = await prepareCandidate({ baselineBytes: readFileSync(baselinePath), selectionBytes: readFileSync(selectionPath), masterPath });
  let fd;
  try {
    fd = openSync(outputPath, 'wx', 0o600); // never overwrite an existing file
    writeFileSync(fd, `${JSON.stringify(candidate, null, 2)}\n`, 'utf8');
    closeSync(fd); fd = undefined;
  } catch (e) {
    if (fd !== undefined) { try { closeSync(fd); } catch {} try { unlinkSync(outputPath); } catch {} }
    throw e;
  }
  console.log('Candidate prepared for two selected mappings. Candidate only; no runtime changes or price requests.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    const code = /^[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'INPUT_OR_OUTPUT_ERROR';
    console.error(`Candidate not written: ${code}. No runtime changes or price requests.`);
    process.exitCode = 1;
  });
}
