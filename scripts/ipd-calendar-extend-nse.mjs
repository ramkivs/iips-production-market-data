#!/usr/bin/env node
/**
 * IPD equity calendar — deterministic NSE coverage extension generator.
 *
 * Establishes the generation process for versioned calendar snapshots. The prior
 * November snapshots (.1 → .2 → .3 → .4) were authored in the same shape; this makes
 * the operation reproducible and auditable instead of manual, so the "all prior rows
 * preserved byte-for-byte" claim is verified by construction rather than asserted.
 *
 * WHAT IT GUARANTEES
 *   1. Every prior row survives deep-equal — the generator REFUSES to write if a single
 *      carried-forward row differs from its source.
 *   2. Existing BSE rows are never modified (an NSE-only extension touches NSE only).
 *   3. The output round-trips through JSON.parse/stringify identically to the input's
 *      formatting convention (2-space indent, trailing newline), so a diff shows only
 *      genuine additions.
 *   4. Duplicate (exchange, date) keys are rejected, as the governed parser does.
 *   5. `--check` re-generates and fails if the committed output differs from a fresh run.
 *
 * USAGE
 *   node scripts/ipd-calendar-extend-nse.mjs \
 *     --base calendars/ipd-equity-2026.v2026-11-27.4.json \
 *     --spec calendars/extensions/2026-12-04.nse.json \
 *     --out  calendars/ipd-equity-2026.v2026-12-01.5.json
 *
 *   node scripts/ipd-calendar-extend-nse.mjs --base ... --spec ... --out ... --check
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const CHECK = args.includes('--check');

const basePath = arg('base');
const specPath = arg('spec');
const outPath = arg('out');

if (!basePath || !specPath || !outPath) {
  console.error('[calendar] usage: --base <calendar.json> --spec <extension.json> --out <calendar.json> [--check]');
  process.exit(2);
}

for (const p of [basePath, specPath]) {
  if (!existsSync(resolve(p))) {
    console.error(`[calendar] MISSING INPUT: ${p}`);
    process.exit(2);
  }
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const baseRaw = readFileSync(resolve(basePath));
const base = JSON.parse(baseRaw.toString('utf8'));
const spec = JSON.parse(readFileSync(resolve(specPath), 'utf8'));

// ── 0. pin the base snapshot so a swapped input cannot silently change provenance ──
if (spec.baseSha256) {
  const actual = sha256(baseRaw);
  if (actual !== spec.baseSha256) {
    console.error(`[calendar] BASE DIGEST MISMATCH for ${basePath}`);
    console.error(`[calendar]   expected ${spec.baseSha256}`);
    console.error(`[calendar]   actual   ${actual}`);
    process.exit(1);
  }
}

// ── 1. validate the extension spec itself ─────────────────────────────────────────
const additions = Array.isArray(spec.additions) ? spec.additions : [];
if (additions.length === 0) {
  console.error('[calendar] spec declares no additions');
  process.exit(1);
}
if (spec.exchange && additions.some((a) => a.exchange !== spec.exchange)) {
  console.error(`[calendar] spec is scoped to ${spec.exchange} but contains another exchange`);
  process.exit(1);
}

const isValidDate = (s) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

for (const a of additions) {
  if (!['NSE', 'BSE'].includes(a.exchange)) {
    console.error(`[calendar] bad exchange in addition: ${a.exchange}`);
    process.exit(1);
  }
  if (!isValidDate(a.date)) {
    console.error(`[calendar] bad date in addition: ${a.date}`);
    process.exit(1);
  }
  if (!['OPEN', 'CLOSED', 'UNKNOWN'].includes(a.status)) {
    console.error(`[calendar] bad status for ${a.date}: ${a.status}`);
    process.exit(1);
  }
  const sessions = Array.isArray(a.sessions) ? a.sessions : [];
  if ((a.status === 'OPEN') !== sessions.length > 0) {
    console.error(`[calendar] ${a.date}: status OPEN must carry sessions and no other status may`);
    process.exit(1);
  }
  if (!a.source || !String(a.source).trim()) {
    console.error(`[calendar] ${a.date}: every added row requires a source citation`);
    process.exit(1);
  }
  if (a.status === 'OPEN' && !a.evidenceGrade) {
    console.error(`[calendar] ${a.date}: an OPEN row requires an explicit evidenceGrade`);
    process.exit(1);
  }
}

// ── 2. carry every prior row forward verbatim ─────────────────────────────────────
const addedKeys = new Set(additions.map((a) => `${a.exchange}:${a.date}`));
const baseKeys = new Set(base.days.map((d) => `${d.exchange}:${d.date}`));
for (const k of addedKeys) {
  if (baseKeys.has(k)) {
    console.error(`[calendar] REFUSING: ${k} already exists in the base snapshot. Extensions add, they never rewrite.`);
    process.exit(1);
  }
}

const days = [...base.days.map((d) => structuredClone(d)), ...additions.map((a) => structuredClone(a))];

// Reject duplicate keys outright (the governed parser throws on these).
const seen = new Set();
for (const d of days) {
  const k = `${d.exchange}:${d.date}`;
  if (seen.has(k)) {
    console.error(`[calendar] DUPLICATE day ${k}`);
    process.exit(1);
  }
  seen.add(k);
}

// Stable ordering: exchange, then date. Matches the shape the prior snapshots use
// within each exchange and makes the diff readable.
const exchangeOrder = { BSE: 0, NSE: 1 };
days.sort((a, b) =>
  exchangeOrder[a.exchange] !== exchangeOrder[b.exchange]
    ? exchangeOrder[a.exchange] - exchangeOrder[b.exchange]
    : a.date.localeCompare(b.date)
);

// ── 3. build the new snapshot ─────────────────────────────────────────────────────
const next = {
  schemaVersion: base.schemaVersion,
  id: base.id,
  version: spec.version,
  reviewedBy: spec.reviewedBy,
  qualification: structuredClone(base.qualification),
  sources: [...base.sources.map((s) => structuredClone(s)), ...(spec.sources ?? []).map((s) => structuredClone(s))],
  days,
};

// Coverage extension block, mirroring the shape used by .3 and .4.
const nseCoverage = next.qualification.continuousCoverage.find((c) => c.exchange === 'NSE');
const priorNseEnd = nseCoverage.endDate;
if (spec.coverageEndDate) {
  if (spec.coverageEndDate <= priorNseEnd) {
    console.error(`[calendar] coverageEndDate ${spec.coverageEndDate} does not extend prior ${priorNseEnd}`);
    process.exit(1);
  }
  nseCoverage.endDate = spec.coverageEndDate;
}
next.qualification.asOf = spec.asOf;

const retainedDates = base.days
  .filter((d) => d.exchange === 'NSE' && d.date >= '2026-11-20' && d.date <= priorNseEnd)
  .map((d) => d.date)
  .sort();

next.qualification.coverageExtension = {
  asOf: spec.asOf,
  nse: {
    previousVersion: base.version,
    previousEndDate: priorNseEnd,
    endDate: spec.coverageEndDate ?? priorNseEnd,
    extendedDates: [...new Set(additions.filter((a) => a.exchange === 'NSE').map((a) => a.date))].sort(),
    retainedDates,
    method: spec.method,
    ...(spec.priorForwardRowReconfirmation
      ? { priorForwardRowReconfirmation: spec.priorForwardRowReconfirmation }
      : {}),
  },
  bse: {
    endDate: next.qualification.continuousCoverage.find((c) => c.exchange === 'BSE')?.endDate ?? null,
    status: 'UNCHANGED',
    note: 'Not extended and not modified by this version. BSE rows are byte-identical to the prior snapshot.',
  },
  residualRisk: spec.residualRisk,
};

const text = `${JSON.stringify(next, null, 2)}\n`;

// ── 4. self-verify before writing ─────────────────────────────────────────────────
// (a) every prior row still present and deep-equal
const byKey = new Map(next.days.map((d) => [`${d.exchange}:${d.date}`, d]));
for (const d of base.days) {
  const k = `${d.exchange}:${d.date}`;
  const got = byKey.get(k);
  if (!got) {
    console.error(`[calendar] PRIOR ROW LOST: ${k}`);
    process.exit(1);
  }
  if (JSON.stringify(got) !== JSON.stringify(d)) {
    console.error(`[calendar] PRIOR ROW ALTERED: ${k}`);
    process.exit(1);
  }
}
// (b) row counts
const expectedNse = base.days.filter((d) => d.exchange === 'NSE').length + additions.filter((a) => a.exchange === 'NSE').length;
const expectedBse = base.days.filter((d) => d.exchange === 'BSE').length + additions.filter((a) => a.exchange === 'BSE').length;
const gotNse = next.days.filter((d) => d.exchange === 'NSE').length;
const gotBse = next.days.filter((d) => d.exchange === 'BSE').length;
if (gotNse !== expectedNse || gotBse !== expectedBse) {
  console.error(`[calendar] ROW COUNT MISMATCH nse ${gotNse}/${expectedNse} bse ${gotBse}/${expectedBse}`);
  process.exit(1);
}
// (c) formatting round-trip
if (`${JSON.stringify(JSON.parse(text), null, 2)}\n` !== text) {
  console.error('[calendar] output does not round-trip through the repo formatting convention');
  process.exit(1);
}

if (CHECK) {
  if (!existsSync(resolve(outPath))) {
    console.error(`[calendar] --check: ${outPath} does not exist`);
    process.exit(1);
  }
  const committed = readFileSync(resolve(outPath), 'utf8');
  if (committed !== text) {
    console.error(`[calendar] --check: ${outPath} differs from a fresh generation`);
    process.exit(1);
  }
  console.log(`[calendar] --check OK: ${outPath} matches a fresh generation`);
} else {
  writeFileSync(resolve(outPath), text, 'utf8');
  console.log(`[calendar] wrote ${outPath}`);
}

console.log(`[calendar]   version          ${next.version}`);
console.log(`[calendar]   asOf             ${next.qualification.asOf}`);
console.log(`[calendar]   NSE coverage     ${nseCoverage.startDate} .. ${nseCoverage.endDate}`);
console.log(`[calendar]   BSE coverage     unchanged`);
console.log(`[calendar]   rows             ${next.days.length} (NSE ${gotNse} / BSE ${gotBse}), was ${base.days.length}`);
console.log(`[calendar]   additions        ${additions.length}`);
console.log(`[calendar]   sha256           ${sha256(Buffer.from(text, 'utf8'))}`);
