#!/usr/bin/env node
/**
 * W-17 E4 — offline revalidation of an EXISTING observation.
 *
 * The execute and validate legs are unchanged in substance; this script exists because a
 * diagnostic run writes its artifacts into a package directory of its own, and the raw
 * capture lives under the W-17 package. Revalidating therefore needs two things pointed at
 * once — the observation to re-read, and the capture root to join against — without
 * touching either the observation or the original validation output.
 *
 * Guarantees:
 *   • Never writes to the observation. The source file is opened read-only.
 *   • Never overwrites an existing validation output; a fresh timestamped file is written.
 *   • Never fabricates a raw capture. If none matches the correlation id, the record says
 *     so and the corresponding check stays BLOCKED.
 *   • Issues no vendor request. Purely offline.
 *
 * Usage:
 *   node w17-revalidate.mjs --observation <path> --raw-capture-dir <dir> --out <dir>
 *   node w17-revalidate.mjs --observation <path> --raw-capture-dir <dir> --out <dir> --json-only
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import {
  PATHS,
  STATUS,
  correlateRawExchanges,
  ensureDir,
  importFromPath,
  parseArgs,
  readJson,
  readRawExchanges,
  summariseChecks,
} from './w17-common.mjs';

const args = parseArgs();
const PKG_DIR = PATHS.packageDir;

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function requireArg(name) {
  const value = args.get(name);
  if (!value) {
    console.error(`[w17-revalidate] --${name} is required`);
    process.exit(2);
  }
  return value;
}

async function main() {
  const obsPath = resolve(requireArg('observation'));
  const rawDir = resolve(requireArg('raw-capture-dir'));
  const outDir = resolve(args.get('out') ?? join(PKG_DIR, 'validation'));
  const jsonOnly = args.has('json-only');

  if (!existsSync(obsPath)) {
    console.error(`[w17-revalidate] observation not found: ${obsPath}`);
    process.exit(2);
  }

  // Read-only. The observation is evidence and is never rewritten by this leg.
  const obsText = readFileSync(obsPath, 'utf8');
  const obsSha256 = sha256(obsText);

  // The capture root is passed explicitly rather than through the environment: the join
  // must run against the real capture store, not wherever this checkout happens to sit.
  const validateMod = await importFromPath(resolve(PKG_DIR, 'scripts', 'w17-validate.mjs'));
  if (typeof validateMod.validateObservation !== 'function') {
    console.error('[w17-revalidate] w17-validate.mjs did not export validateObservation()');
    process.exit(2);
  }

  // Raw captures are read here as well, so the harness can state the join outcome
  // independently of what the validate leg concluded.
  const allRaw = readRawExchanges(rawDir);
  const correlationId = readJson(obsPath).correlationId ?? null;
  const matched = correlateRawExchanges(allRaw, correlationId);

  const record = validateMod.validateObservation(obsPath, {
    rawCaptureDir: rawDir,
    rawExchanges: allRaw,
  });

  // Provenance: what was re-read, from where, and did the bytes change.
  record.revalidationProvenance = {
    tool: 'w17-revalidate.mjs',
    mode: 'OFFLINE_REVALIDATION',
    vendorRequestIssued: false,
    observationPath: obsPath,
    observationFile: basename(obsPath),
    observationSha256: obsSha256,
    rawCaptureDir: rawDir,
    rawCaptureCount: allRaw.length,
    rawCaptureFiles: allRaw.map((r) => r.file),
    correlationId,
    matchedRawExchanges: matched.length,
    note:
      'Re-read of an existing observation. The observation was not modified: its digest is recorded above and no write ' +
      'target of this run is the observation itself.',
  };

  ensureDir(outDir);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = join(outDir, `validation-revalidated-${stamp}.json`);
  const text = `${JSON.stringify(record, null, 2)}\n`;
  const { writeFileSync } = await import('node:fs');
  writeFileSync(outPath, text, 'utf8');

  const summary = summariseChecks(record.checks);
  if (!jsonOnly) {
    console.log('\n  W-17 E4 — OFFLINE REVALIDATION');
    console.log(`  observation: ${obsPath}`);
    console.log(`  sha256:      ${obsSha256}`);
    console.log(`  capture dir: ${rawDir} (${allRaw.length} capture(s))`);
    console.log(`  correlation: ${correlationId ?? '(none)'} → ${matched.length} match(es)`);
    console.log('');
    console.log(`  classification: ${record.classification}`);
    console.log(`  semanticStatus: ${record.semanticStatus}`);
    console.log(`  overallStatus:  ${record.overallStatus}`);
    console.log(`  wire verdict:   ${record.wireValidation.verdict}`);
    console.log(`  qualification:  ${record.qualification.vendorStatus}`);
    for (const c of record.checks) {
      if (c.status === STATUS.FAIL || c.status === STATUS.BLOCKED) {
        console.log(`\n  [${c.status}] ${c.id} — ${c.title}\n    ${c.detail}`);
      }
    }
    console.log(`\n  → ${record.overallStatus} (pass=${summary.pass} fail=${summary.fail} blocked=${summary.blocked})`);
    console.log(`\n  written: ${outPath}`);
  } else {
    console.log(outPath);
  }
  process.exitCode = record.overallStatus === 'FAIL' ? 1 : 0;
}

main().catch((err) => {
  console.error(`[w17-revalidate] FATAL: ${err?.message ?? err}`);
  process.exit(2);
});
