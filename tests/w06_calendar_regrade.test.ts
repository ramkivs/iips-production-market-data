/**
 * W-17 E4 / W-06 — governed calendar re-grade.
 *
 * WHY THIS FILE EXISTS
 *
 * The calendar generator has always refused to touch an existing row: "Extensions add, they
 * never rewrite." That rule is what makes `.1`–`.5` trustworthy.
 *
 * But a forward session becomes a past session. `.4` and `.5` handled that by PRESERVING the row
 * byte-for-byte and recording a `priorForwardRowReconfirmation` block, because no row change was
 * ever authorised. Once official post-session files exist and an operator authorises the change,
 * the grade genuinely is wrong and needs to advance.
 *
 * The narrow exception added here is deliberately hard to abuse:
 *   - only an ADVANCE along the evidence ladder is expressible; a downgrade is refused
 *   - a dated primary artifact with sha256, retrieval date and timestamp is mandatory
 *   - the artifact must equal the row's current `from` grade, or the run aborts
 *   - every field OUTSIDE the whitelist must survive byte-identical
 *   - a regrade may not target an added row or a missing row
 *
 * These tests pin both the capability and the refusals.
 */

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const GEN = 'scripts/ipd-calendar-extend-nse.mjs';
const BASE = 'calendars/ipd-equity-2026.v2026-12-01.5.json';
const SPEC = 'calendars/extensions/2026-12-03.regrade.nse.json';
const OUT = 'calendars/ipd-equity-2026.v2026-12-03.6.json';

const readJson = (p: string) => JSON.parse(readFileSync(resolve(p), 'utf8'));
const sha256 = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');

/** Write a mutated spec to a temp path and run the generator against it. */
function runMutatedSpec(mutate: (spec: any) => void, tag: string) {
  const spec = readJson(SPEC);
  mutate(spec);
  const tmp = resolve(`/tmp/regrade-${tag}.json`);
  writeFileSync(tmp, JSON.stringify(spec));
  const out = resolve(`/tmp/regrade-out-${tag}.json`);
  if (existsSync(out)) rmSync(out);
  const res = spawnSync(process.execPath, [GEN, '--base', BASE, '--spec', tmp, '--out', out], { encoding: 'utf8' });
  return { res, out };
}

describe('W-06 — governed re-grade produces .6 correctly', () => {
  const base = readJson(BASE);
  const next = readJson(OUT);

  it('advances exactly the two W-17 E4 dates to DATED_REPORT_ARTIFACT', () => {
    const row = (doc: any, date: string) =>
      doc.days.find((d: any) => d.exchange === 'NSE' && d.date === date);

    for (const date of ['2026-11-26', '2026-11-27']) {
      assert.equal(row(base, date).evidenceGrade, 'NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION');
      assert.equal(row(next, date).evidenceGrade, 'DATED_REPORT_ARTIFACT');
    }
  });

  it('changes no other row, and touches only evidenceGrade and source', () => {
    const key = (d: any) => `${d.exchange}:${d.date}`;
    const a = new Map<string, any>(base.days.map((d: any) => [key(d), d]));
    const b = new Map<string, any>(next.days.map((d: any) => [key(d), d]));
    assert.deepEqual([...a.keys()].sort(), [...b.keys()].sort(), 'row key set must be identical');

    const changed: string[] = [];
    for (const [k, oldRow] of a) {
      const newRow = b.get(k)!;
      if (JSON.stringify(oldRow) === JSON.stringify(newRow)) continue;
      changed.push(k);
      const fields = Object.keys({ ...oldRow, ...newRow }).filter(
        (f) => JSON.stringify((oldRow as any)[f]) !== JSON.stringify((newRow as any)[f])
      );
      assert.deepEqual(fields.sort(), ['evidenceGrade', 'source'], `row ${k} changed ${fields.join(',')}`);
    }
    assert.deepEqual(changed.sort(), ['NSE:2026-11-26', 'NSE:2026-11-27']);
  });

  it('leaves status, sessions, dayKind and coverage untouched', () => {
    const row = (doc: any, date: string) => doc.days.find((d: any) => d.exchange === 'NSE' && d.date === date);
    for (const date of ['2026-11-26', '2026-11-27']) {
      assert.equal(row(base, date).status, row(next, date).status);
      assert.equal(row(base, date).dayKind, row(next, date).dayKind);
      assert.deepEqual(row(base, date).sessions, row(next, date).sessions);
    }
    const cov = (doc: any) => doc.qualification.continuousCoverage.find((c: any) => c.exchange === 'NSE');
    assert.deepEqual(cov(base), cov(next), 'coverage bounds must not move');
  });

  it('carries every prior source and appends exactly one', () => {
    assert.equal(next.sources.length, base.sources.length + 1);
    for (let i = 0; i < base.sources.length; i++) {
      assert.deepEqual(next.sources[i], base.sources[i], `source ${i} altered`);
    }
    assert.equal(next.sources[next.sources.length - 1].id, 'NSE-DATED-REPORTS-20261203');
  });

  it('is byte-reproducible (--check)', () => {
    const out = execFileSync(process.execPath, [GEN, '--base', BASE, '--spec', SPEC, '--out', OUT, '--check'], {
      encoding: 'utf8',
    });
    assert.match(out, /--check OK/);
  });

  it('did not disturb .5 or any predecessor', () => {
    // .5 must still reproduce from .4, and its digest must differ from .6
    const chk = execFileSync(
      process.execPath,
      [GEN, '--base', 'calendars/ipd-equity-2026.v2026-11-27.4.json',
       '--spec', 'calendars/extensions/2026-12-04.nse.json', '--out', BASE, '--check'],
      { encoding: 'utf8' }
    );
    assert.match(chk, /--check OK/);
    assert.notEqual(sha256(BASE), sha256(OUT));
  });

  it('the spec pins the base digest, so a swapped base cannot change provenance', () => {
    assert.equal(readJson(SPEC).baseSha256, sha256(BASE));
  });
});

describe('W-06 — the re-grade path refuses every unsafe change', () => {
  it('refuses a downgrade: grades may only advance', () => {
    const { res, out } = runMutatedSpec((s) => {
      s.regrades[0].toEvidenceGrade = 'NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION';
    }, 'downgrade');
    assert.equal(res.status, 1);
    assert.match(res.stderr, /may only advance/i);
    assert.equal(existsSync(out), false, 'nothing may be written on refusal');
  });

  it('refuses a regrade with no dated artifact citation', () => {
    const { res, out } = runMutatedSpec((s) => {
      delete s.regrades[0].datedArtifact;
    }, 'noartifact');
    assert.equal(res.status, 1);
    assert.match(res.stderr, /dated artifact citation is required/i);
    assert.equal(existsSync(out), false);
  });

  it('refuses an artifact whose sha256 is not a real digest', () => {
    const { res, out } = runMutatedSpec((s) => {
      s.regrades[0].datedArtifact.sha256 = 'deadbeef';
    }, 'badsha');
    assert.equal(res.status, 1);
    assert.match(res.stderr, /64-char hex digest/i);
    assert.equal(existsSync(out), false);
  });

  it('refuses a regrade targeting a row that does not exist', () => {
    const { res, out } = runMutatedSpec((s) => {
      s.regrades[0].date = '2026-12-31';
    }, 'norow');
    assert.equal(res.status, 1);
    assert.match(res.stderr, /not a row in the base snapshot/i);
    assert.equal(existsSync(out), false);
  });

  it('refuses a "from" grade that is not on the ladder at all', () => {
    const { res, out } = runMutatedSpec((s) => {
      s.regrades[0].fromEvidenceGrade = 'TOTALLY_MADE_UP_GRADE';
    }, 'badfrom');
    assert.equal(res.status, 1);
    assert.match(res.stderr, /outside the governed ladder/i);
    assert.equal(existsSync(out), false);
  });

  it('refuses when the declared from-grade does not match the row actual grade', () => {
    // An advance on the LADDER, but not the row's real current grade. It passes ladder
    // validation and must then fail against the snapshot itself.
    const { res, out } = runMutatedSpec((s) => {
      s.regrades[0].fromEvidenceGrade = 'NOT_A_DECLARED_HOLIDAY_NO_DATED_ARTIFACT_OBSERVED';
      s.regrades[0].toEvidenceGrade = 'DATED_REPORT_ARTIFACT';
    }, 'wrongfrom');
    assert.equal(res.status, 1);
    assert.match(res.stderr, /expected current grade/i);
    assert.equal(existsSync(out), false);
  });

  it('refuses a spec with neither additions nor regrades', () => {
    const { res } = runMutatedSpec((s) => {
      s.regrades = [];
      delete s.additions;
    }, 'empty');
    assert.equal(res.status, 1);
    assert.match(res.stderr, /neither additions nor regrades/i);
  });
});

describe('W-17 E4 — the re-graded rows cite the real NSE artifacts', () => {
  const spec = readJson(SPEC);
  const corr = readJson('evidence/dhan-w17-e4/nse-post-session-corroboration-2026-12-03.json');
  const next = readJson(OUT);

  it('each regrade carries file, url, sha256 and retrieval timestamp', () => {
    assert.equal(spec.regrades.length, 2);
    for (const r of spec.regrades) {
      assert.match(r.datedArtifact.file, /^sec_bhavdata_full_\d{8}\.csv$/);
      assert.match(r.datedArtifact.url, /^https:\/\/nsearchives\.nseindia\.com\/products\/content\//);
      assert.match(r.datedArtifact.sha256, /^[0-9a-f]{64}$/);
      assert.match(r.datedArtifact.retrievedOnUtc, /^2026-12-03T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.equal(r.datedArtifact.httpStatus, 200);
      assert.ok(r.datedArtifact.matchedRow.startsWith('INFY, EQ,'));
    }
  });

  it('the spec hashes equal the corroboration record hashes', () => {
    const byDate = new Map(corr.dates.map((d: any) => [d.istTradingDate, d.fileSha256]));
    for (const r of spec.regrades) {
      assert.equal(r.datedArtifact.sha256, byDate.get(r.date), `hash mismatch for ${r.date}`);
    }
  });

  it('the re-graded row source cites the file and its digest', () => {
    for (const date of ['2026-11-26', '2026-11-27']) {
      const row = next.days.find((d: any) => d.exchange === 'NSE' && d.date === date);
      const r = spec.regrades.find((x: any) => x.date === date);
      assert.match(row.source, /sec_bhavdata_full_\d{8}\.csv/);
      assert.ok(row.source.includes(r.datedArtifact.sha256), `${date} source must cite the digest`);
    }
  });

  it('the corroboration record now marks C11 MET with both values matching', () => {
    assert.equal(corr.criterionImpact.C11, 'MET');
    assert.deepEqual(corr.criterionImpact.notMetFor, []);
    for (const d of corr.dates) {
      assert.equal(d.status, 'CONFIRMED_TRADED_AND_VALUES_MATCH');
      assert.equal(d.overallMatch, true);
      for (const f of ['open', 'high', 'low', 'close']) assert.equal(d.values[f].delta, 0);
      assert.equal(d.values.volume.dhan, d.values.volume.nse);
    }
  });

  it('qualification is still withheld — C11 alone does not qualify the vendor', () => {
    assert.equal(corr.qualification, 'NOT_VENDOR_QUALIFIED');
    assert.equal(corr.promotion, 'WITHHELD');
    assert.ok(corr.whyStillNotQualified.length >= 2);
  });

  it('the PREV_CLOSE chain shows the two sessions are consecutive', () => {
    const d26 = corr.dates.find((d: any) => d.istTradingDate === '2026-11-26');
    const d27 = corr.dates.find((d: any) => d.istTradingDate === '2026-11-27');
    assert.equal(d26.values.close.nse, d27.prevCloseFromNse, '26-Nov close must equal 27-Nov previous close');
  });
});
