#!/usr/bin/env node
/**
 * W04 — provision the IRR identity sources from the governed P04 security master.
 *
 *   node scripts/provision-irr-identity-sources.mjs generate --staging <dir>
 *        [--mapping-version <MAPPING-1|MAPPING-2>] [--delivery-scope <FULL_UNIVERSE|PORTFOLIO_SUBSET>]
 *        [--scope-isins <file.txt>] [--p7 <manifest.json> | --no-p7]
 *        [--issuer-key-supplement <file.json>] [--sector-mapping-supplement <file.json>]
 *        [--listing-variant-supplement <file.json>] [--bse-listing-date-evidence <file.json>]
 *        [--required-isins <file.txt>] [--accept-withheld <n>] [--accept-uncovered <n>]
 *        [--list-uncovered]
 *   node scripts/provision-irr-identity-sources.mjs validate --staging <dir> --irr-root <IRR checkout>
 *        [--as-of YYYY-MM-DD]
 *   node scripts/provision-irr-identity-sources.mjs review   --staging <dir> [the options of generate]
 *        [--irr-root <IRR checkout>] [--as-of YYYY-MM-DD]
 *   node scripts/provision-irr-identity-sources.mjs check-approval --approval <record.json> [--staging <dir>]
 *   node scripts/provision-irr-identity-sources.mjs install  --staging <dir> --data-dir <IIPS_DATA_DIR>
 *        --approval <record.json> [--replace]
 *   node scripts/provision-irr-identity-sources.mjs verify-endpoint --staging <dir> --portfolio-id <id>
 *        [--base-url http://127.0.0.1:8787]
 *
 * generate         Builds eligible-roster.json, listing-map.json and corporate-actions.json in
 *                  <staging>/identity and a provisioning report in <staging>. Deterministic: the
 *                  same inputs give the same bytes. Writes nothing outside <staging>.
 * validate         Runs IRR's own loader and resolver on the staged files, using the TypeScript
 *                  runner of the IRR checkout, and records the answer in <staging>.
 * review           REVIEW ONLY. Runs generate and, with --irr-root, validate; then reports the
 *                  digests of the proposed files and everything else an approval record would
 *                  have to bind, and writes that as <staging>/review-for-approval.json. Installs
 *                  nothing. Creates no approval: the review record is of another schema and is
 *                  refused as one.
 * check-approval   Read-only. Says whether an approval record is complete, current, made by the
 *                  approver and written for the IPD commit this tool runs from and, with
 *                  --staging, whether it is for exactly the staged files. Writes nothing.
 * install          Places the staged files in <data-dir>/investment/identity, only if (a) the
 *                  approval record given with --approval authorizes exactly those bytes, their
 *                  P04 source and generation, the gated IRR commit and the IPD commit this tool
 *                  runs from, and (b) the gate accepted exactly those bytes. The approval is
 *                  checked before anything is written. Never creates <data-dir>.
 * verify-endpoint  One GET of the identities route of the running IRR server. Prints counts only.
 *
 * NO COMMAND CREATES, COMPLETES OR INFERS AN APPROVAL. An approval record is written by the one
 * approver (Ramki). It is a local file; keep it outside the repository, because the record names
 * the commit the tool runs from. See
 * docs/integration/IIPS-W04-IDENTITY-PROVISIONING-APPROVAL-ENFORCEMENT-2026-11-13.md.
 *
 * EXIT CODES
 *   0  the step succeeded
 *   2  generate, review: REFUSED (an input failed its integrity check)
 *   3  generate, review: INCOMPLETE (withheld records or uncovered ISINs were not acknowledged)
 *   4  validate, review: the IRR loader gate did not accept the staged files, or could not be run
 *   5  install, check-approval: refused or failed for a reason other than the approval
 *   6  verify-endpoint: the endpoint is not operational or does not serve the gated roster
 *   7  install, check-approval: the approval record is missing or does not authorize the staged
 *      files; nothing was installed or changed
 *   64 the invocation was invalid
 *
 * The compiled modules under dist/ are used, as by the other scripts in this directory. Run
 * `npm run build:tsc` first. A build older than its source is refused.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXIT = Object.freeze({ OK: 0, REFUSED: 2, INCOMPLETE: 3, GATE: 4, INSTALL: 5, ENDPOINT: 6, APPROVAL: 7, USAGE: 64 });
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

// A reader that stops early (for example `| Select-Object -First 5`) must not turn into a stack trace.
process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error;
});

function say(text = '') {
  process.stdout.write(`${text}\n`);
}

function usage(message) {
  process.stderr.write(`${message}\n`);
  process.stderr.write('usage: provision-irr-identity-sources.mjs <generate|validate|review|check-approval|install|verify-endpoint> [options]\n');
  process.exit(EXIT.USAGE);
}

/** Options are `--name value` pairs or bare `--flag`s. Unknown options are refused. */
function parseOptions(argv, valued, flags, repeatable = []) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (flags.includes(arg)) {
      options[arg.slice(2)] = true;
      continue;
    }
    if (repeatable.includes(arg)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) usage(`${arg} requires a value`);
      const key = arg.slice(2);
      if (!Array.isArray(options[key])) options[key] = [];
      options[key].push(value);
      index += 1;
      continue;
    }
    if (valued.includes(arg)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) usage(`${arg} requires a value`);
      options[arg.slice(2)] = value;
      index += 1;
      continue;
    }
    usage(`unknown option ${arg}`);
  }
  return options;
}

function requireOption(options, name) {
  if (typeof options[name] !== 'string' || options[name].length === 0) usage(`--${name} is required`);
  return options[name];
}

function nonNegativeInteger(text, name) {
  if (text === undefined) return 0;
  if (!/^\d+$/.test(text)) usage(`--${name} must be a non-negative integer`);
  return Number(text);
}

/** Import a compiled module, refusing a missing or stale build. */
async function importBuilt(relativeSource) {
  const source = join(repoRoot, relativeSource);
  const built = join(repoRoot, 'dist', relativeSource.replace(/\.ts$/, '.js'));
  if (!existsSync(built)) {
    process.stderr.write(`not built: ${relativeSource}. Run \`npm run build:tsc\` in the IPD checkout first.\n`);
    process.exit(EXIT.USAGE);
  }
  if (existsSync(source) && statSync(source).mtimeMs > statSync(built).mtimeMs) {
    process.stderr.write(`stale build: ${relativeSource} is newer than its compiled file. Run \`npm run build:tsc\` first.\n`);
    process.exit(EXIT.USAGE);
  }
  return import(pathToFileURL(built).href);
}

function sha256OfBytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function readJsonFile(path, what) {
  if (!existsSync(path)) usage(`${what} not found`);
  const bytes = readFileSync(path);
  try {
    return { bytes, json: JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')) };
  } catch {
    return usage(`${what} is not valid JSON`);
  }
}

/* ------------------------------------------------------------------------------ generate */

const GENERATE_VALUED = [
  '--staging',
  '--mapping-version',
  '--delivery-scope',
  '--scope-isins',
  '--p7',
  '--issuer-key-supplement',
  '--sector-mapping-supplement',
  '--listing-variant-supplement',
  '--required-isins',
  '--accept-withheld',
  '--accept-uncovered',
];
const GENERATE_FLAGS = ['--no-p7', '--list-uncovered'];
const GENERATE_REPEATABLE = ['--bse-listing-date-evidence'];

function readIsinListFile(filePath, label) {
  const resolved = resolve(filePath);
  if (!existsSync(resolved)) usage(`${label} was not found`);
  return readFileSync(resolved, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, '').trim().toUpperCase())
    .filter((line) => line.length > 0);
}

function readSupplementFile(filePath, label) {
  const { bytes, json } = readJsonFile(resolve(filePath), label);
  if (json !== null && typeof json === 'object' && !Array.isArray(json) && Object.prototype.hasOwnProperty.call(json, 'sha256')) {
    usage(
      `${label} must not embed an ambiguous top-level "sha256" field; ` +
      'name upstream digests explicitly (e.g. sourceOverlaySha256, controllingOdrSha256) so the tool computes the file-byte SHA-256 directly',
    );
  }
  return { ...json, sha256: sha256OfBytes(bytes) };
}

async function generate(argv) {
  return runGenerate(parseOptions(argv, GENERATE_VALUED, GENERATE_FLAGS, GENERATE_REPEATABLE));
}

async function runGenerate(options) {
  const stagingDir = requireOption(options, 'staging');
  if (options['no-p7'] === true && options.p7 !== undefined) usage('--p7 and --no-p7 cannot be combined');

  const exporter = await importBuilt('src/identity/irr_identity_source_export.ts');
  const provisioning = await importBuilt('src/identity/irr_identity_provisioning.ts');
  const master = await importBuilt('src/identity/governed_fixture_master.ts');

  let p7 = null;
  if (options['no-p7'] !== true) {
    const p7Path = resolve(options.p7 ?? join(repoRoot, 'evidence', 'dhan-p7', 'qualification-manifest.json'));
    const { bytes, json } = readJsonFile(p7Path, 'the P7 qualification manifest');
    p7 = {
      sha256: sha256OfBytes(bytes),
      generatedAtUtc: typeof json.generatedAtUtc === 'string' ? json.generatedAtUtc : null,
      records: json.records,
    };
  }

  let issuerKeySupplement = null;
  if (options['issuer-key-supplement'] !== undefined) {
    issuerKeySupplement = readSupplementFile(options['issuer-key-supplement'], 'the issuer-key supplement');
  }

  let sectorMappingSupplement = null;
  if (options['sector-mapping-supplement'] !== undefined) {
    sectorMappingSupplement = readSupplementFile(options['sector-mapping-supplement'], 'the sector-mapping supplement');
  }

  let listingVariantSupplement = null;
  if (options['listing-variant-supplement'] !== undefined) {
    listingVariantSupplement = readSupplementFile(options['listing-variant-supplement'], 'the listing-variant supplement');
  }

  let bseListingDateEvidence = null;
  if (options['bse-listing-date-evidence'] !== undefined) {
    bseListingDateEvidence = options['bse-listing-date-evidence'].map((filePath) =>
      readSupplementFile(filePath, 'the BSE listing-date evidence record'),
    );
  }

  let scopeIsins = null;
  if (options['scope-isins'] !== undefined) {
    scopeIsins = readIsinListFile(options['scope-isins'], 'the scope-ISIN list');
  }

  let requiredIsins = null;
  if (options['required-isins'] !== undefined) {
    requiredIsins = readIsinListFile(options['required-isins'], 'the required-ISIN list');
  }

  const result = exporter.buildIrrIdentitySources({
    masterEntities: master.D05_AUTHENTICATED_UNIVERSE_ENTITIES,
    masterRevision: master.D05_AUTHENTICATED_UNIVERSE_SOURCE_REVISION,
    mappingVersion: options['mapping-version'],
    deliveryScope: options['delivery-scope'],
    scopeIsins,
    p7,
    issuerKeySupplement,
    sectorMappingSupplement,
    listingVariantSupplement,
    bseListingDateEvidence,
    requiredIsins,
    acceptedWithheld: nonNegativeInteger(options['accept-withheld'], 'accept-withheld'),
    acceptedUncovered: nonNegativeInteger(options['accept-uncovered'], 'accept-uncovered'),
  });
  const staged = provisioning.stageExport(stagingDir, result);
  const report = result.report;

  say(`RESULT: ${report.result}`);
  say(`mapping: ${report.mappingVersion}`);
  if (report.inputs.deliveryScope !== undefined) {
    const scope = report.inputs.deliveryScope;
    say(`delivery scope: ${scope.mode === 'PORTFOLIO_SUBSET' ? `PORTFOLIO_SUBSET (${scope.count} ISINs, list sha256 ${scope.listSha256})` : 'FULL_UNIVERSE'}`);
  }
  say(`P04 master: batch ${report.inputs.p04SecurityMaster.batchId}`);
  say(`P04 master: ${report.inputs.p04SecurityMaster.observedRecordCount} records, checksum verified: ${report.inputs.p04SecurityMaster.checksumVerified}`);
  say(`P7 manifest: ${report.inputs.p7QualificationManifest.supplied ? 'used for corroboration only' : 'not used'}`);
  say(`issuer-key supplement: ${report.inputs.issuerKeySupplement.supplied ? `${report.inputs.issuerKeySupplement.entries} entries` : 'none'}`);
  if (report.inputs.sectorMappingSupplement !== undefined) {
    say(`sector-mapping supplement: ${report.inputs.sectorMappingSupplement.supplied ? `${report.inputs.sectorMappingSupplement.entries} entries` : 'none'}`);
  }
  if (report.inputs.listingVariantSupplement !== undefined) {
    say(`listing-variant supplement: ${report.inputs.listingVariantSupplement.entries} entries (sha256 ${report.inputs.listingVariantSupplement.sha256})`);
  }
  if (report.inputs.bseListingDateEvidence !== undefined) {
    say(`BSE listing-date evidence: ${report.inputs.bseListingDateEvidence.count} accepted record(s) (BSE emission remains 0)`);
  }
  if (report.result === 'PASS') {
    say(`master records: ${report.coverage.master.records}; exported: ${report.coverage.master.exported}; withheld: ${report.coverage.master.withheld}`);
  } else {
    // Nothing is exported by a run that did not pass. The exportable number is what a passing run would export.
    say(`master records: ${report.coverage.master.records}; exportable: ${report.coverage.master.records - report.coverage.master.withheld}; withheld: ${report.coverage.master.withheld}; exported by this run: 0`);
  }
  for (const [reason, count] of Object.entries(report.coverage.master.withheldByReason)) say(`  withheld, ${reason}: ${count}`);
  if (report.result === 'PASS') {
    say(`issuers: ${report.coverage.issuers.exported} (keyed by CIN ${report.coverage.issuers.keyedByCin}, by equity ISIN ${report.coverage.issuers.keyedByEquityIsin})`);
    if (report.coverage.sectors !== undefined) {
      const s = report.coverage.sectors;
      say(`sectors: owner-approved ${s.ownerApprovedMappings}, REL-1 preserved ${s.rel1AcceptedPreserved}, explicit UNCLASSIFIED ${s.explicitlyUnclassified}, undecided null ${s.undecidedNull}`);
    }
    const bseInScope = report.coverage.listings.bse.inScope;
    const bseNote = bseInScope === undefined ? `${report.coverage.listings.bse.inMaster}` : `${bseInScope} in scope (${report.coverage.listings.bse.inMaster} in master, ${report.coverage.listings.bse.nseOnlyInScope} NSE-only)`;
    const variantNote =
      report.coverage.listings.nse.withSeriesVariants === undefined
        ? ''
        : ` (${report.coverage.listings.nse.withSeriesVariants} with declared seriesVariants)`;
    say(`listings: NSE ${report.coverage.listings.nse.exported} of ${report.coverage.listings.nse.inMaster}${variantNote}; BSE 0 of ${bseNote}`);
    say(`corporate actions: ${report.coverage.corporateActions.exported}`);
  }
  if (report.coverage.requiredIsins !== null) {
    const required = report.coverage.requiredIsins;
    say(`required ISINs: ${required.requested}; covered: ${required.covered}; not covered: ${required.uncovered}`);
    if (options['list-uncovered'] === true) {
      // Host-local display only. These values are never written to a file.
      for (const isin of result.uncoveredRequiredIsins) say(`  not covered: ${isin}`);
    }
  }
  // Withheld records are public master records, not portfolio data. The full list is in the report.
  for (const record of report.withheld.slice(0, 20)) say(`  withheld: ${record.isin} ${record.nseSymbol ?? '(no NSE symbol)'}: ${record.reasons.join(', ')}`);
  if (report.withheld.length > 20) say(`  ... and ${report.withheld.length - 20} more, listed in the report`);
  for (const refusal of report.refusals) say(`REFUSED, ${refusal.code}: ${refusal.detail}`);
  for (const item of report.incomplete) say(`INCOMPLETE, ${item.code}: ${item.detail}`);
  if (report.outputs !== null) {
    for (const [name, digest] of Object.entries(report.outputs.files)) say(`${name}: sha256 ${digest.sha256}, ${digest.bytes} bytes`);
  }
  say('limitations of this export (each is explained in the report):');
  for (const limitation of report.limitations) say(`  ${limitation.code}`);
  say(`report: ${staged.reportPath}`);
  say(staged.identityDir === null ? 'identity files: none written' : `identity files: ${staged.identityDir}`);

  if (report.result === 'INCOMPLETE') {
    say('Nothing was written. Review the counts above. To proceed with them, repeat the command and state each number exactly:');
    if (report.incomplete.some((item) => item.code === 'WITHHELD_NOT_ACKNOWLEDGED')) say(`  --accept-withheld ${report.coverage.master.withheld}`);
    if (report.incomplete.some((item) => item.code === 'REQUIRED_ISINS_NOT_COVERED')) say(`  --accept-uncovered ${report.coverage.requiredIsins?.uncovered ?? 0}`);
  }
  if (report.result === 'PASS') return EXIT.OK;
  return report.result === 'INCOMPLETE' ? EXIT.INCOMPLETE : EXIT.REFUSED;
}

/* ------------------------------------------------------------------------------ validate */

function gitFact(irrRoot, args) {
  try {
    const result = spawnSync('git', ['-C', irrRoot, ...args], { encoding: 'utf8', windowsHide: true });
    return result.status === 0 ? result.stdout : null;
  } catch {
    return null;
  }
}

async function validate(argv) {
  return runValidate(parseOptions(argv, ['--staging', '--irr-root', '--as-of'], []));
}

async function runValidate(options) {
  const stagingDir = requireOption(options, 'staging');
  const irrRoot = resolve(requireOption(options, 'irr-root'));
  const asOf = options['as-of'] ?? new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) usage('--as-of must be YYYY-MM-DD');

  const provisioning = await importBuilt('src/identity/irr_identity_provisioning.ts');
  let staged;
  try {
    staged = provisioning.readStagedExport(stagingDir);
  } catch (error) {
    say(`RESULT: FAIL (${error.code ?? 'ERROR'}) ${error.message}`);
    return EXIT.GATE;
  }

  const frontendDir = join(irrRoot, 'frontend');
  const runner = join(frontendDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const gateScript = join(repoRoot, 'scripts', 'irr-identity-loader-gate.mts');
  let output;
  if (!existsSync(runner)) {
    output = { gate: provisioning.LOADER_GATE_SCHEMA, ran: false, error: 'IRR_RUNNER_NOT_FOUND' };
  } else {
    // The IRR checkout's own TypeScript runner, started with this Node executable. No shell.
    const run = spawnSync(process.execPath, [runner, '--no-cache', gateScript, irrRoot, staged.identityDir, asOf], {
      cwd: frontendDir,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    try {
      output = JSON.parse(run.stdout);
    } catch {
      output = { gate: provisioning.LOADER_GATE_SCHEMA, ran: false, error: 'IRR_GATE_OUTPUT_UNREADABLE', exitCode: run.status };
    }
  }

  const commit = gitFact(irrRoot, ['rev-parse', 'HEAD']);
  const status = gitFact(irrRoot, ['status', '--porcelain']);
  const receipt = provisioning.recordGate(staged, output, {
    irrCommit: commit === null ? null : commit.trim(),
    irrWorktreeClean: status === null ? null : status.trim().length === 0,
    asOf,
  });

  say(`RESULT: ${receipt.accepted ? 'PASS' : 'FAIL'}`);
  say(`IRR commit: ${receipt.irr.commit ?? 'not determined'}; worktree clean: ${receipt.irr.worktreeClean ?? 'not determined'}`);
  say(`as of: ${asOf}`);
  if (output.available === true) {
    say(`IRR loader: accepted the three files; roster class ${output.rosterDataClass}`);
    say(`IRR counts: issuers ${output.counts?.issuers}, securities ${output.counts?.securities}, listings ${output.counts?.listings}, corporate actions ${output.counts?.corporateActions}`);
    say(`IRR resolver, by ISIN: ${output.resolverSelfCheck?.byIsin?.resolvedToTheSameRecord} of ${output.resolverSelfCheck?.byIsin?.observed} resolved to the same record`);
    say(`IRR resolver, by exchange and symbol: ${output.resolverSelfCheck?.byExchangeAndSymbol?.resolvedToTheSameRecord} of ${output.resolverSelfCheck?.byExchangeAndSymbol?.observed} resolved to the same record`);
    say(`IRR roster version: ${output.versions?.rosterVersion}`);
    say(`IRR listing-map version: ${output.versions?.listingMapVersion}`);
    say(`IRR corporate-action table version: ${output.versions?.corporateActionTableVersion}`);
  } else if (output.ran === true) {
    say(`IRR loader: refused the files, ${output.issueCount} issues`);
    for (const [key, count] of Object.entries(output.issuesByFileAndCode ?? {})) say(`  ${key}: ${count}`);
  }
  for (const failure of receipt.failures) say(`FAIL: ${failure}`);
  say(`gate record: ${join(staged.stagingDir, provisioning.STAGED_GATE_FILE)}`);
  return receipt.accepted ? EXIT.OK : EXIT.GATE;
}

/* -------------------------------------------------------------------------------- review */

/**
 * REVIEW ONLY. Generates the proposed files, optionally runs the IRR loader gate on them, and
 * reports what an approval record would have to bind. It calls no installing function.
 */
async function review(argv) {
  const options = parseOptions(argv, [...GENERATE_VALUED, '--irr-root', '--as-of'], GENERATE_FLAGS);
  const stagingDir = requireOption(options, 'staging');
  say('REVIEW ONLY: this command installs nothing and creates no approval.');
  say('');
  say('-- generate --');
  const generated = await runGenerate(options);
  if (generated !== EXIT.OK) {
    say('');
    say('REVIEW RESULT: NOT COMPLETE - generation did not pass, so there are no proposed files to review. Nothing was installed.');
    return generated;
  }

  let gateCode = null;
  if (options['irr-root'] !== undefined) {
    say('');
    say('-- validate --');
    const gateOptions = { staging: stagingDir, 'irr-root': options['irr-root'] };
    if (options['as-of'] !== undefined) gateOptions['as-of'] = options['as-of'];
    gateCode = await runValidate(gateOptions);
  }

  const provisioning = await importBuilt('src/identity/irr_identity_provisioning.ts');
  const { review: record, path } = provisioning.writeReviewRecord(stagingDir);
  const generation = record.subject.generation;
  const source = record.subject.p04Source;
  say('');
  say('-- what an approval record for these files has to bind (subject) --');
  for (const [name, digest] of Object.entries(record.subject.files)) say(`${name}: sha256 ${digest.sha256}, ${digest.bytes} bytes`);
  say(`P04 source batch: ${source.batchId}`);
  say(`P04 source authorization: ${source.authorizationRef}`);
  say(`P04 source operating mode: ${source.operatingMode}`);
  say(`P04 source checksum sha256: ${source.checksumSha256}`);
  say(`P04 source records: ${source.recordCount}`);
  say(`report schema: ${generation.reportSchemaVersion}`);
  say(`mapping version: ${generation.mappingVersion}`);
  say(`roster label: ${generation.rosterLabel}`);
  say(`P7 manifest sha256: ${generation.p7ManifestSha256 ?? 'not used'}`);
  say(`issuer-key supplement sha256: ${generation.issuerKeySupplementSha256 ?? 'none'}`);
  say(
    generation.requiredIsins === null
      ? 'required-ISIN coverage: not counted in this generation'
      : `required-ISIN coverage: list sha256 ${generation.requiredIsins.listSha256}; requested ${generation.requiredIsins.requested}, covered ${generation.requiredIsins.covered}, not covered ${generation.requiredIsins.uncovered}`,
  );
  say(`exported: issuers ${generation.issuersExported}, securities ${generation.securitiesExported}, NSE listings ${generation.nseListingsExported}, corporate actions ${generation.corporateActionsExported}; withheld ${generation.recordsWithheld}`);
  say(`IRR commit of the accepted loader gate: ${record.subject.irrCommit ?? 'not available (no accepted loader gate of these files)'}`);
  say(`IPD commit of this provisioning tool: ${record.subject.ipdToolCommit ?? `not available (${record.tool.detail})`}`);
  say('');
  say('-- permitted scope (fixed; an approval cannot widen it) --');
  for (const [field, value] of Object.entries(record.scope)) say(`${field}: ${value}`);
  say('');
  say('-- what the approval has to accept explicitly --');
  for (const code of record.toBeAcceptedExplicitly.exportLimitationCodes) say(`export limitation: ${code}`);
  for (const code of record.toBeAcceptedExplicitly.additionalLimitationCodes) say(`additional limitation: ${code}`);
  for (const item of record.toBeAcceptedExplicitly.withheldRecords) say(`withheld record: ${item.isin}: ${item.reasons.join(', ')}`);
  if (record.toBeAcceptedExplicitly.withheldRecords.length === 0) say('withheld record: none');
  say('');
  say('-- approval policy of this tool --');
  say(`policy: ${record.approvalPolicy.policyVersion}; decision: ${record.approvalPolicy.decisionId}`);
  say(`approver: ${record.approvalPolicy.approver.name} (${record.approvalPolicy.approver.authorityId}); one approval, no second approver`);
  say(`validity: ${record.approvalPolicy.validity}`);
  for (const item of Object.values(record.approvalPolicy.determinations)) {
    say(`determination: ${item.rule}`);
    say(`  result: ${item.determination}`);
    say(`  consequence: ${item.consequence}`);
  }
  say(`review record: ${path}`);
  say('');
  if (gateCode !== null && gateCode !== EXIT.OK) {
    say('REVIEW RESULT: NOT COMPLETE - the proposed files are staged, but the IRR loader gate did not accept them. Nothing was installed.');
    return gateCode;
  }
  if (!record.readyForApproval) {
    say('REVIEW RESULT: COMPLETE, NOT YET READY FOR APPROVAL - the proposed files are staged and were NOT installed. An approval record cannot be written until both commits above are available.');
    return EXIT.OK;
  }
  say('REVIEW RESULT: COMPLETE - the proposed files are staged and were NOT installed. This is not an approval; none exists until the approver writes one.');
  return EXIT.OK;
}

/* ------------------------------------------------------------------------ check-approval */

function sayApprovalFailures(failures) {
  for (const failure of failures) say(`APPROVAL REFUSED, ${failure.code}: ${failure.detail}`);
}

/** Read-only. Writes no file. */
async function checkApproval(argv) {
  const options = parseOptions(argv, ['--approval', '--staging'], []);
  const provisioning = await importBuilt('src/identity/irr_identity_provisioning.ts');
  let check;
  try {
    check = provisioning.checkIdentityApproval({ approvalFile: options.approval, stagingDir: options.staging });
  } catch (error) {
    say(`RESULT: FAIL (${error.code ?? 'ERROR'}) ${error.message}`);
    return EXIT.INSTALL;
  }
  const { evaluation } = check;
  if (check.recordSha256 !== null) say(`approval record: sha256 ${check.recordSha256}`);
  if (evaluation.approval !== null) {
    say(`approval: ${evaluation.approval.approvalId}; status ${evaluation.approval.status}; approved ${evaluation.approval.approvedAtUtc}; review date ${evaluation.approval.reviewDateUtc}`);
    say(`approver named in the record: ${evaluation.approval.approver.authorityId}`);
  }
  say(`compared with the running tool: ${evaluation.checked.tool ? 'yes' : 'no'}; compared with the staged files: ${evaluation.checked.stagedFiles ? 'yes' : 'no'}; compared with the IRR commit of an accepted loader gate: ${evaluation.checked.loaderGate ? 'yes' : 'no'}`);
  if (evaluation.failures.length > 0) {
    sayApprovalFailures(evaluation.failures);
    say(`RESULT: FAIL (${evaluation.failures[0].code}) the approval record does not authorize an installation. Nothing was changed.`);
    return EXIT.APPROVAL;
  }
  if (evaluation.authorizesInstallation) {
    say('RESULT: PASS - the approval record authorizes exactly the staged files, their source and generation, the gated IRR commit and this tool. Nothing was changed.');
    return EXIT.OK;
  }
  say('RESULT: NO FAILURE FOUND IN WHAT WAS COMPARED - this is not a statement that the record authorizes an installation; see the line above for what was not compared. Nothing was changed.');
  return EXIT.OK;
}

/* ------------------------------------------------------------------------------- install */

async function install(argv) {
  const options = parseOptions(argv, ['--staging', '--data-dir', '--approval'], ['--replace']);
  const stagingDir = requireOption(options, 'staging');
  const dataDir = requireOption(options, 'data-dir');
  const provisioning = await importBuilt('src/identity/irr_identity_provisioning.ts');
  try {
    // A missing --approval is passed on as it is: the library refuses it, as it refuses every call
    // without a record that authorizes the staged files.
    const outcome = provisioning.installStagedIdentity({ stagingDir, dataDir, approvalFile: options.approval, replace: options.replace === true });
    const receiptPath = join(resolve(stagingDir), provisioning.STAGED_INSTALL_RECEIPT_FILE);
    provisioning.recordInstallation(stagingDir, outcome, new Date().toISOString());
    say(`RESULT: PASS (${outcome.action})`);
    say(`approval: ${outcome.approval.approvalId}; record sha256 ${outcome.approval.recordSha256}; approver ${outcome.approval.approver}; review date ${outcome.approval.reviewDateUtc}; IPD tool commit ${outcome.approval.ipdToolCommit}`);
    say(`identity directory: ${outcome.identityDir}`);
    for (const [name, digest] of Object.entries(outcome.installedFiles)) say(`${name}: sha256 ${digest.sha256}, ${digest.bytes} bytes`);
    if (outcome.previousFilesBackup !== null) say(`previous files copied to: ${outcome.previousFilesBackup}`);
    say(`receipt: ${receiptPath}`);
    say('The IRR server reads these files on every request. No restart is needed.');
    return EXIT.OK;
  } catch (error) {
    if (error instanceof provisioning.ApprovalRefusedError) {
      sayApprovalFailures(error.failures);
      say(`RESULT: FAIL (${error.code}) the approval record does not authorize this installation. Nothing was installed or changed.`);
      return EXIT.APPROVAL;
    }
    say(`RESULT: FAIL (${error.code ?? 'ERROR'}) ${error.message}`);
    return EXIT.INSTALL;
  }
}

/* ----------------------------------------------------------------------- verify-endpoint */

async function verifyEndpoint(argv) {
  const options = parseOptions(argv, ['--staging', '--portfolio-id', '--base-url'], []);
  const stagingDir = requireOption(options, 'staging');
  const portfolioId = requireOption(options, 'portfolio-id');
  let base;
  try {
    base = new URL(options['base-url'] ?? 'http://127.0.0.1:8787');
  } catch {
    return usage('--base-url is not a URL');
  }
  // The portfolio identifier is sent to the local IRR server only.
  if (base.protocol !== 'http:' || !LOOPBACK_HOSTS.has(base.host.replace(/:\d+$/, ''))) usage('--base-url must be an http loopback address');

  const provisioning = await importBuilt('src/identity/irr_identity_provisioning.ts');
  const gate = provisioning.readGateReceipt(stagingDir);
  const gatedRosterVersion = gate !== null && gate.accepted ? (gate.loaderOutput.versions?.rosterVersion ?? null) : null;

  let httpStatus = 0;
  let body = null;
  try {
    const response = await fetch(new URL(`/api/investment/portfolio/${encodeURIComponent(portfolioId)}/identities`, base), {
      signal: AbortSignal.timeout(60_000),
    });
    httpStatus = response.status;
    body = await response.json().catch(() => null);
  } catch {
    say('RESULT: FAIL (ENDPOINT_UNREACHABLE) the IRR server did not answer');
    return EXIT.ENDPOINT;
  }

  const summary = provisioning.summariseIdentitiesAnswer(httpStatus, body, gatedRosterVersion);
  const pass = summary.operational && summary.servesTheGatedRoster === true;
  const record = { schemaVersion: 'IPD_IRR_IDENTITY_ENDPOINT_CHECK_V1', checkedAtUtc: new Date().toISOString(), result: pass ? 'PASS' : 'FAIL', ...summary };
  writeFileSync(join(resolve(stagingDir), 'endpoint-check.json'), `${JSON.stringify(record, null, 2)}\n`, 'utf8');

  say(`RESULT: ${pass ? 'PASS' : 'FAIL'}`);
  say('PASS means: the endpoint answers 200 from the roster the IRR loader gate accepted. It is not a statement that holdings resolved; see the counts.');
  say(`HTTP status: ${summary.httpStatus}`);
  if (summary.error !== null) say(`error: ${summary.error}`);
  for (const [key, count] of Object.entries(summary.issuesByFileAndCode)) say(`  issue ${key}: ${count}`);
  if (summary.holdings !== null) {
    say(`holdings: ${summary.holdings}`);
    for (const [state, count] of Object.entries(summary.byState)) say(`  state ${state}: ${count}`);
    for (const [reason, count] of Object.entries(summary.byReason)) say(`  reason ${reason}: ${count}`);
    for (const [basis, count] of Object.entries(summary.byResolutionBasis)) say(`  resolution basis ${basis}: ${count}`);
    say(`resolved with an issuer: ${summary.resolvedWithIssuer} of ${summary.holdings}`);
    say(`assessable: ${summary.assessable} of ${summary.holdings}`);
    const noIdentifier = summary.byReason.NO_IDENTIFIER_PROVIDED ?? 0;
    if (noIdentifier > 0) {
      say(`NOTE: ${noIdentifier} holdings reached the IRR resolver with no ISIN and no exchange. No roster content can resolve them; the identifier has to be supplied by the holding (IPD qualification) and passed on by IRR.`);
    }
  }
  say(`roster class: ${summary.rosterDataClass ?? 'not reported'}`);
  say(`roster version: ${summary.rosterVersion ?? 'not reported'}`);
  say(`serves the roster the IRR loader gate accepted: ${summary.servesTheGatedRoster ?? 'not determined'}`);
  say(`record (counts only): ${join(resolve(stagingDir), 'endpoint-check.json')}`);
  return pass ? EXIT.OK : EXIT.ENDPOINT;
}

/* ---------------------------------------------------------------------------------- main */

const [command, ...rest] = process.argv.slice(2);
const commands = { generate, validate, review, 'check-approval': checkApproval, install, 'verify-endpoint': verifyEndpoint };
if (command === undefined || !(command in commands)) usage('a command is required');
process.exitCode = await commands[command](rest);
