#!/usr/bin/env node
/**
 * Make a SEPARATE, owner-local P7-format draft from the two validated comparison
 * proposals. Nothing is installed or loaded by a daemon. No network, prices,
 * restart or holding changes. The output includes private mapping identifiers.
 */
import { readFileSync, openSync, writeFileSync, closeSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { prepareCandidate } from './Prepare-IipsNseBeCandidate.mjs';

const fail = (code) => { throw new Error(code); };
const parse = (bytes) => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** A draft for offline review only; P7-compatible records do not establish current exchange status. */
export function buildDraftManifest(baselineBytes, candidate, createdAt = new Date().toISOString()) {
  const baseline = parse(baselineBytes);
  if (!baseline || !Array.isArray(baseline.records) || !Array.isArray(baseline.registryEntries) ||
      !baseline.coverageByExchangeSeries || typeof baseline.coverageByExchangeSeries !== 'object' ||
      !baseline.totals || typeof baseline.totals !== 'object') fail('BASELINE_INVALID');
  if (!candidate || candidate.schema !== 'iips.dhan.nse-be-offline-candidate/v1' ||
      candidate.status !== 'CANDIDATE_ONLY_NOT_QUALIFIED' || candidate.baselineSha256 !== sha256(baselineBytes) ||
      !Array.isArray(candidate.proposals) || candidate.proposals.length !== 2) fail('CANDIDATE_INVALID');

  // Copy the manifest: only two exact qualified rows, two registry keys and the
  // corresponding series counts change. Never edit the baseline object or file.
  const manifest = structuredClone(baseline);
  const seen = new Set();
  const preservedBseAliases = [];
  for (const proposal of candidate.proposals) {
    if (!proposal || typeof proposal.isin !== 'string' || !/^[A-Z0-9]{12}$/.test(proposal.isin) ||
        seen.has(proposal.isin) || proposal.exchangeSegment !== 'NSE_EQ' ||
        typeof proposal.companyId !== 'string' || !proposal.companyId.trim() ||
        proposal.historical?.securityId !== `ISIN:${proposal.isin}:EQ` ||
        proposal.proposed?.securityId !== `ISIN:${proposal.isin}:BE` ||
        !/^[1-9][0-9]*$/.test(proposal.historical?.dhanSecurityId ?? '') ||
        !/^[1-9][0-9]*$/.test(proposal.proposed?.dhanSecurityId ?? '') ||
        proposal.historical.dhanSecurityId === proposal.proposed.dhanSecurityId) fail('CANDIDATE_INVALID');
    seen.add(proposal.isin);
    const matches = manifest.records.filter((r) => r?.disposition === 'QUALIFIED' &&
      r.mapping?.companyId === proposal.companyId && r.mapping?.exchangeSegment === 'NSE_EQ' &&
      r.mapping?.securityId === proposal.historical.securityId && r.mapping?.dhanSecurityId === proposal.historical.dhanSecurityId);
    if (matches.length !== 1) fail('BASELINE_TARGET_NOT_UNIQUE');
    const record = matches[0];
    if (record.series !== 'EQ' || record.isin !== proposal.isin || record.dhanSecurityId !== proposal.historical.dhanSecurityId ||
        record.securityIdentity?.securityId !== proposal.historical.securityId || record.securityIdentity?.series !== 'EQ' ||
        record.securityIdentity?.isin !== proposal.isin || record.mapping.symbol !== proposal.symbol) fail('BASELINE_TARGET_INVALID');
    // The daemon normally derives BSE aliases from NSE series. Preserve its
    // historical BSE EQ alias for these specific unchanged BSE rows; otherwise
    // changing an NSE row would also silently change BSE identity resolution.
    const bseRows = manifest.records.filter((r) => r?.disposition === 'QUALIFIED' && r.exchange === 'BSE' &&
      r.mapping?.exchangeSegment === 'BSE_EQ' && r.mapping?.companyId === proposal.companyId && r.mapping?.isin === proposal.isin);
    if (bseRows.length > 1) fail('BASELINE_BSE_AMBIGUOUS');
    if (bseRows.length === 1) {
      const bse = bseRows[0].mapping;
      if (typeof bse.securityId !== 'string' || !bse.securityId.startsWith(`ISIN:${proposal.isin}:`) ||
          !/^[1-9][0-9]*$/.test(bse.dhanSecurityId ?? '')) fail('BASELINE_BSE_INVALID');
      preservedBseAliases.push({ isin: proposal.isin, companyId: proposal.companyId,
        securityId: bse.securityId, dhanSecurityId: bse.dhanSecurityId, series: 'EQ' });
    }
    const oldKey = `${proposal.companyId}|NSE_EQ|${proposal.historical.securityId}`;
    const newKey = `${proposal.companyId}|NSE_EQ|${proposal.proposed.securityId}`;
    if (manifest.registryEntries.filter((entry) => entry === oldKey).length !== 1 || manifest.registryEntries.includes(newKey)) fail('BASELINE_REGISTRY_INVALID');
    if (manifest.records.some((r) => r?.disposition === 'QUALIFIED' && r.mapping?.exchangeSegment === 'NSE_EQ' &&
        r.mapping?.dhanSecurityId === proposal.proposed.dhanSecurityId && r.mapping?.isin !== proposal.isin)) fail('PROVIDER_ID_CONFLICT');
    manifest.registryEntries[manifest.registryEntries.indexOf(oldKey)] = newKey;
    record.series = 'BE';
    record.dhanSecurityId = proposal.proposed.dhanSecurityId;
    record.securityIdentity = { ...record.securityIdentity, securityId: proposal.proposed.securityId, series: 'BE' };
    record.mapping = { ...record.mapping, securityId: proposal.proposed.securityId, dhanSecurityId: proposal.proposed.dhanSecurityId };
    // The historical line and verification time describe the old record, not this draft.
    delete record.lineNumber;
    delete record.mapping.lastVerifiedAt;
    delete record.mapping.effectiveDate;
    delete record.mapping.mappingVersion;
    delete record.mapping.validationStatus;
    record.reason = 'OWNER-LOCAL DRAFT from a Dhan master comparison; current exchange listing and daemon state not independently established.';
  }
  if (new Set(candidate.proposals.map((p) => p.proposed.dhanSecurityId)).size !== 2 ||
      new Set(manifest.registryEntries).size !== manifest.registryEntries.length) fail('PROVIDER_ID_CONFLICT');
  const coverage = manifest.coverageByExchangeSeries;
  if (!Number.isSafeInteger(coverage['NSE:EQ']) || coverage['NSE:EQ'] < 2 ||
      (coverage['NSE:BE'] !== undefined && (!Number.isSafeInteger(coverage['NSE:BE']) || coverage['NSE:BE'] < 0))) fail('BASELINE_COVERAGE_INVALID');
  coverage['NSE:EQ'] -= 2;
  coverage['NSE:BE'] = (coverage['NSE:BE'] ?? 0) + 2;
  manifest.ownerLocalDraft = {
    status: 'DRAFT_NOT_DEPLOYED_NOT_EXCHANGE_VERIFIED', createdAt,
    baselineSha256: candidate.baselineSha256, detailedMasterSha256: candidate.detailedMasterSha256,
    replacedNseMappings: 2, requiresIpdLoader: 'NSE_BE_PRESERVE_BSE_EQ_V1', preservedBseAliases,
    note: 'Historical source and reconciliation metadata refer to the baseline; only two records use the additional Dhan master comparison. This draft is not evidence of the loaded daemon state or an independently confirmed current exchange listing.',
  };
  return manifest;
}

async function main() {
  if (process.argv.length !== 3) fail('USAGE');
  const directory = resolve(process.argv[2]);
  const config = parse(readFileSync(join(directory, 'config.json')));
  if (!config || ['baseline', 'selection', 'master', 'output'].some((k) => typeof config[k] !== 'string' || !config[k].trim()) ||
      resolve(config.output) !== resolve(directory, 'candidate.json')) fail('CONFIG_INVALID');
  const baselineBytes = readFileSync(config.baseline);
  const recorded = parse(readFileSync(join(directory, 'candidate.json')));
  // Re-read the same local inputs and compare content hashes and all two proposals.
  // This is an offline check, not a provider request or a claim of current status.
  const derived = await prepareCandidate({ baselineBytes, selectionBytes: readFileSync(config.selection), masterPath: config.master });
  if (recorded?.schema !== derived.schema || recorded?.status !== derived.status ||
      recorded.baselineSha256 !== derived.baselineSha256 || recorded.detailedMasterSha256 !== derived.detailedMasterSha256 ||
      JSON.stringify(recorded.proposals) !== JSON.stringify(derived.proposals)) fail('CANDIDATE_INPUTS_CHANGED');
  const draft = buildDraftManifest(baselineBytes, derived);
  const output = join(directory, 'p7-be-draft.json');
  let fd;
  try {
    fd = openSync(output, 'wx', 0o600);
    writeFileSync(fd, `${JSON.stringify(draft, null, 2)}\n`, 'utf8');
    closeSync(fd); fd = undefined;
  } catch (e) {
    if (fd !== undefined) { try { closeSync(fd); } catch {} try { unlinkSync(output); } catch {} }
    throw e;
  }
  console.log('Private IPD mapping draft prepared. Not installed; no runtime changes or price requests.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    const code = /^[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'INPUT_OR_OUTPUT_ERROR';
    console.error(`Draft not written: ${code}. No runtime changes or price requests.`);
    process.exitCode = 1;
  });
}
