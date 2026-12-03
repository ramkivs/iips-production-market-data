/**
 * W-17 E4 — traded-session evidence status must not drift upward without a dated artefact.
 *
 * WHY THIS FILE EXISTS
 *
 * There is strong pressure to read a successful vendor response as proof that the dates
 * traded. Two temptations are specifically dangerous here:
 *
 *   1. NSE *published* a 26-Nov-2026 post-session block (recorded in the calendar's
 *      NSE-DATED-REPORTS-20261126 source). Publication is not per-security trading data, and
 *      INFOSYS prices are not in that record.
 *   2. The daemon returned two well-formed candles. The vendor's own bytes cannot certify the
 *      vendor's own dates — the response itself says coverageClaim ACCESS_PENDING_UNVERIFIED.
 *
 * These tests pin the honest state: neither date is confirmed traded, the calendar grades
 * both as forward sessions, and the acceptance record keeps C11 NOT_MET.
 */

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';

const readJson = (p: string) => JSON.parse(readFileSync(resolve(p), 'utf8'));

const status = readJson('evidence/dhan-w17-e4/traded-session-evidence-status-2026-12-03.json');
const acceptance = readJson('evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json');
const manifest = readJson('evidence/dhan-w17-e4/request-manifest.json');
const calendar = readJson(manifest.calendarAssessment.calendarPath);

/** Walk the repo for per-security price artefacts, skipping heavy/irrelevant trees. */
function findArtefacts(dir: string, depth = 0, out: string[] = []): string[] {
  if (depth > 6) return out;
  for (const entry of readdirSync(dir)) {
    if (['node_modules', 'dist', '.git', '.arena'].includes(entry)) continue;
    const p = join(dir, entry);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) findArtefacts(p, depth + 1, out);
    else if (/sec_bhavdata_full_(26|27)112026|MA(26|27)1126|ind_close_all_(26|27)112026|BhavCopy_NSE_CM_0_0_0_2026(11)(26|27)/i.test(entry)) out.push(p);
  }
  return out;
}

describe('W-17 E4 — traded-session confirmation is not claimed', () => {
  it('states both dates unconfirmed and C11 NOT_MET', () => {
    assert.equal(status.conclusion.tradedConfirmed2026_11_26, false);
    assert.equal(status.conclusion.tradedConfirmed2026_11_27, false);
    assert.equal(status.conclusion.candleValuesIndependentlyCorroborated, false);
    assert.equal(status.conclusion.criterionC11, 'REMAINS NOT_MET');
    assert.equal(status.conclusion.qualification, 'NOT_VENDOR_QUALIFIED');
  });

  it('agrees with the acceptance record it must not contradict', () => {
    const c11 = acceptance.criterionAssessment.find((c: any) => c.id === 'C11');
    assert.equal(c11.status, 'NOT_MET');
    assert.equal(acceptance.qualification, status.conclusion.qualification);
  });

  it('distinguishes publication of a report block from per-security trading data', () => {
    const e1 = status.findings.find((f: any) => f.id === 'E1');
    assert.ok(e1, 'the publication finding must be recorded');
    assert.match(e1.proves, /published a post-session report set/i);
    assert.ok(
      e1.doesNotProve.some((s: string) => /INFOSYS specifically traded/i.test(s)),
      'publication must be explicitly severed from per-security trading'
    );
  });

  it('records that no per-security artefact is retained for either date', () => {
    const e4 = status.findings.find((f: any) => f.id === 'E4');
    assert.ok(e4);
    assert.match(e4.states, /No sec_bhavdata_full_26112026/i);
  });

  it('treats an HTTP failure as access failure, never as evidence of no trading', () => {
    const e6 = status.findings.find((f: any) => f.id === 'E6');
    assert.match(e6.doesNotProve, /must be treated as an ACCESS failure/i);
  });
});

describe('W-17 E4 — the repository really holds no per-security artefact for these dates', () => {
  it('contains no bhavcopy or MA report for 26/27 November 2026', () => {
    const found = findArtefacts(resolve('.'));
    assert.deepEqual(found, [], `unexpected per-security artefact(s): ${found.join(', ')}`);
  });

  it('keeps the bulk legacy acquisition out of range, so it cannot cover 2026', () => {
    const legacy = readJson('evidence/d114-legacy/historical-acquisition-manifest.json');
    assert.equal(legacy.targetRange.endDate < '2026-11-26', true);
  });
});

describe('W-17 E4 — calendar grading still refuses to infer tradedness', () => {
  for (const date of ['2026-11-26', '2026-11-27']) {
    it(`grades ${date} as a forward session`, () => {
      const row = (calendar.days as any[]).find((d) => d.exchange === 'NSE' && d.date === date);
      assert.ok(row, `missing NSE row for ${date}`);
      assert.equal(row.status, 'OPEN');
      assert.equal(row.evidenceGrade, 'NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION');
    });
  }

  it('keeps the publication record as a source without treating it as price evidence', () => {
    const src = (calendar.sources as any[]).find((s) => s.id === 'NSE-DATED-REPORTS-20261126');
    assert.ok(src, 'the dated-reports source must be retained');
    // It names files; it must not claim to carry their contents.
    assert.match(src.finding, /sec_bhavdata_full_26112026\.csv/);
    assert.equal(/INE009A01021|INFY,/.test(src.finding), false, 'the source record must not imply it holds INFY row values');
  });
});

describe('W-17 E4 — the retrieval tool is read-only and safe to run', () => {
  const ps1 = readFileSync(resolve('evidence/dhan-w17-e4/scripts/attempt3/Test-W17E4-Attempt3Evidence.ps1'), 'utf8');

  it('is pure ASCII with no BOM, so PowerShell 5.1 parses it', () => {
    const buf = readFileSync(resolve('evidence/dhan-w17-e4/scripts/attempt3/Test-W17E4-Attempt3Evidence.ps1'));
    assert.equal(buf[0], 0x3c, 'must start with "<" not a BOM');
    assert.equal(buf.every((b) => b < 128), true, 'must be pure ASCII');
  });

  it('never contacts Dhan and never writes evidence', () => {
    // Anchor on the actual vendor ENDPOINTS, not on the substring "dhan": the script legitimately
    // reads the local scrip master under evidence/dhan-p7/ to cross-check identity.
    assert.equal(/api\.dhan\.co/i.test(ps1), false, 'must not reference the Dhan API host');
    assert.equal(/\/v2\/charts\//.test(ps1), false, 'must not reference a Dhan chart endpoint');
    assert.equal(/IIPS_MARKET_DATA_TRANSPORT_TOKEN/.test(ps1), false, 'must not read the transport token');
    assert.equal(/127\.0\.0\.1:8791|localhost:8791/.test(ps1), false, 'must not call the local daemon');
    assert.equal(/Out-File|Set-Content|Add-Content|WriteAllText|New-Item/.test(ps1), false, 'must not write files');
  });

  it('reads only NSE report artefacts', () => {
    // Every URL literal must be on an NSE domain. The Referer header legitimately points at
    // www.nseindia.com; it is a header value, not a fetch target.
    const urls = ps1.match(/https:\/\/[^"'`\s]+/g) ?? [];
    assert.ok(urls.length > 0, 'expected at least one NSE URL');
    for (const u of urls) {
      assert.match(u, /^https:\/\/(nsearchives|www)\.nseindia\.(com|in)\//, `non-NSE URL: ${u}`);
    }
    // The only thing actually FETCHED must be the archive host.
    const fetchTargets = ps1.match(/\$url = "https:[^"]+"/g) ?? [];
    assert.ok(fetchTargets.length > 0, 'expected the fetch URL to be built explicitly');
    for (const f of fetchTargets) {
      assert.match(f, /nsearchives\.nseindia\.com/, `unexpected fetch host: ${f}`);
    }
  });

  it('selects the security on SYMBOL and SERIES, since the file carries no ISIN', () => {
    // Was: 'matches security by BOTH symbol and ISIN'. That assertion encoded defect D-2 --
    // the real NSE bhavcopy has no ISIN column, so requiring one failed on a valid file.
    // Row selection is now SYMBOL + SERIES + trade date, with identity established by the
    // separate chain in B2-identity. See the D-2 suite below for the full guards.
    assert.match(ps1, /SYMBOL'\]\]\.Trim\(\) -ne 'INFY'/);
    assert.match(ps1, /SERIES'\]\]\.Trim\(\) -ne 'EQ'/);
    assert.equal(/idx\['ISIN'\]/.test(ps1), false, 'must not index an ISIN column');
  });

  it('hashes UTF-8 to mirror the Node helper it is verifying', () => {
    assert.match(ps1, /Encoding\]::UTF8\.GetBytes/);
  });
});

describe('W-17 E4 — defect D-1: candle instants, not verbatim ISO strings', () => {
  const ps1 = readFileSync(resolve('evidence/dhan-w17-e4/scripts/attempt3/Test-W17E4-Attempt3Evidence.ps1'), 'utf8');

  const ACCEPTED = [
    { istDate: '2026-11-26', iso: '2026-11-25T18:30:00.000Z', epoch: 1795631400 },
    { istDate: '2026-11-27', iso: '2026-11-26T18:30:00.000Z', epoch: 1795717800 },
  ];

  it('the two captured epoch seconds normalise to the two accepted UTC candle starts', () => {
    for (const c of ACCEPTED) {
      assert.equal(new Date(c.epoch * 1000).toISOString(), c.iso, `${c.epoch} must be ${c.iso}`);
    }
  });

  it('the captured epochs are exactly one trading day apart', () => {
    assert.equal(ACCEPTED[1].epoch - ACCEPTED[0].epoch, 86400);
  });

  it('the script no longer searches the raw body for an ISO string', () => {
    // The original defect: $resBody.Contains("2026-11-25T18:30:00.000Z") can never match,
    // because Dhan sends epoch seconds. That false negative is what this guards.
    assert.equal(/\.Contains\(\s*\$needle/.test(ps1), false, 'verbatim ISO substring search must be gone');
    assert.equal(/\.Contains\([^)]*T18:30:00/.test(ps1), false, 'must not look for an ISO literal in the body');
  });

  it('the script carries both accepted epochs as expected values', () => {
    for (const c of ACCEPTED) {
      assert.ok(ps1.includes(String(c.epoch)), `expected epoch ${c.epoch} to appear in the script`);
      assert.ok(ps1.includes(c.iso), `expected accepted instant ${c.iso} to appear in the script`);
    }
  });

  it('the script converts epochs and compares instants', () => {
    assert.match(ps1, /ToUnixTimeSeconds\(\)/);
    assert.match(ps1, /FromUnixTimeSeconds/);
    // and it anchors the number so a substring of a longer number cannot match
    assert.match(ps1, /\[0-9\]\)'/);
  });

  it('still recomputes BOTH digests independently', () => {
    assert.match(ps1, /Get-Sha256HexOfString \$reqBody/, 'request body digest must still be recomputed');
    assert.match(ps1, /Get-Sha256HexOfString \$resBody/, 'response body digest must still be recomputed');
    assert.match(ps1, /recorded sha256/);
    assert.match(ps1, /recomputed/);
    // reported as two separate assertions, not folded into one
    assert.match(ps1, /requestBodyMatches = TRUE/);
    assert.match(ps1, /responseBodyMatches = TRUE/);
  });
});

describe('W-17 E4 — defect D-2: real NSE bhavcopy schema, no ISIN column', () => {
  const ps1 = readFileSync(resolve('evidence/dhan-w17-e4/scripts/attempt3/Test-W17E4-Attempt3Evidence.ps1'), 'utf8');

  // The actual downloaded header, as reported from Windows.
  const ACTUAL_REQUIRED = ['SYMBOL', 'SERIES', 'DATE1', 'OPEN_PRICE', 'HIGH_PRICE', 'LOW_PRICE', 'CLOSE_PRICE', 'TTL_TRD_QNTY'];

  it('does not require an ISIN column', () => {
    const requiredLine = ps1.match(/\$RequiredColumns = @\(([^)]*)\)/);
    assert.ok(requiredLine, 'RequiredColumns declaration must exist');
    assert.equal(/ISIN/.test(requiredLine[1]), false, 'ISIN must NOT be a required column');
  });

  it('requires exactly the columns the real file provides', () => {
    const m = ps1.match(/\$RequiredColumns = @\(([^)]*)\)/);
    assert.ok(m, 'RequiredColumns declaration must exist');
    const declared = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    assert.deepEqual(declared, ACTUAL_REQUIRED);
  });

  it('resolves columns by header NAME and never by fixed position', () => {
    assert.match(ps1, /\$idx\[\$cols\[\$i\]\] = \$i/, 'header must be indexed by name');
    // no hardcoded numeric column access
    assert.equal(/\$f\[\d+\]/.test(ps1), false, 'must not index CSV fields by literal number');
  });

  it('selects the row on SYMBOL, SERIES and trade date', () => {
    assert.match(ps1, /\$f\[\$idx\['SYMBOL'\]\]\.Trim\(\) -ne 'INFY'/);
    assert.match(ps1, /\$f\[\$idx\['SERIES'\]\]\.Trim\(\) -ne 'EQ'/);
    assert.match(ps1, /DATE_MISMATCH/);
  });

  it('does not claim the bhavcopy supplies an ISIN', () => {
    assert.match(ps1, /no ISIN column/i);
    assert.match(ps1, /Identity for this/);
    assert.equal(/ISIN.*\$f\[\$idx\['ISIN'\]\]/.test(ps1), false, 'must not read an ISIN field from the bhavcopy');
  });

  it('documents the identity chain against the scrip master and target identity', () => {
    assert.match(ps1, /api-scrip-master\.csv/);
    assert.match(ps1, /target-identity\.json/);
    assert.match(ps1, /IDENTITY CHAIN ESTABLISHED/);
  });

  it('states explicit numeric comparison rules', () => {
    assert.match(ps1, /\$PriceTolerance = 0\.005/);
    assert.match(ps1, /InvariantCulture/);
    assert.match(ps1, /ConvertTo-NormalisedQuantity/);
  });

  it('captures source URL, retrieval time, file hash, header and matched row', () => {
    for (const field of ['sourceUrl', 'retrievedAtUtc', 'fileSha256', 'headerColumns', 'matchedRow']) {
      assert.ok(ps1.includes(field), `evidence field ${field} must be captured`);
    }
  });

  it('treats a missing row or access failure as UNRESOLVED, never as no trading', () => {
    assert.match(ps1, /ROW_ABSENT/);
    assert.match(ps1, /ACCESS_FAILED/);
    assert.match(ps1, /NOT evidence that no trading occurred/);
    assert.match(ps1, /never evidence that nothing traded|Establishes NOTHING/i);
  });
});

describe('W-17 E4 — the identity chain is reproducible from repository artefacts', () => {
  it('the Dhan scrip master resolves NSE/EQ/INFY to security id 1594, uniquely', () => {
    const rows = readFileSync(resolve('evidence/dhan-p7/source/api-scrip-master.csv'), 'utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
    const header = rows[0].split(',').map((c) => c.trim());
    const ix = (n: string) => header.indexOf(n);
    const hits = rows.slice(1).map((l) => l.split(',')).filter(
      (f) => f[ix('SEM_EXM_EXCH_ID')]?.trim() === 'NSE'
        && f[ix('SEM_SERIES')]?.trim() === 'EQ'
        && f[ix('SEM_TRADING_SYMBOL')]?.trim() === 'INFY'
    );
    assert.equal(hits.length, 1, 'must be exactly one NSE/EQ/INFY row');
    assert.equal(hits[0][ix('SEM_SMST_SECURITY_ID')].trim(), '1594');
  });

  it('the BSE listing is a different security id, so the ISIN alone cannot select a row', () => {
    const rows = readFileSync(resolve('evidence/dhan-p7/source/api-scrip-master.csv'), 'utf8').split(/\r?\n/);
    const header = rows[0].split(',').map((c) => c.trim());
    const ix = (n: string) => header.indexOf(n);
    const bse = rows.slice(1).map((l) => l.split(',')).filter(
      (f) => f[ix('SEM_EXM_EXCH_ID')]?.trim() === 'BSE' && f[ix('SEM_TRADING_SYMBOL')]?.trim() === 'INFY'
    );
    assert.equal(bse.length, 1);
    assert.equal(bse[0][ix('SEM_SMST_SECURITY_ID')].trim(), '500209');
    // This is exactly why SYMBOL+SERIES+DATE selection plus an explicit identity chain is used
    // rather than an ISIN match: INFY is dual-listed and the bhavcopy has no ISIN anyway.
  });

  it('neither file carries an ISIN column, which is why the chain is needed', () => {
    const header = readFileSync(resolve('evidence/dhan-p7/source/api-scrip-master.csv'), 'utf8').split(/\r?\n/)[0];
    assert.equal(/isin/i.test(header), false, 'the scrip master has no ISIN column either');
  });

  it('target-identity.json pins the identity the request was scoped to', () => {
    const id = readJson('evidence/dhan-w17-e4/target-identity.json');
    assert.equal(id.target.isin, 'INE009A01021');
    assert.equal(id.target.dhanSecurityId, '1594');
    assert.equal(id.target.series, 'EQ');
    assert.equal(id.target.exchangeSegment, 'NSE_EQ');
    assert.equal(id.segmentIsMandatory.otherListing.dhanSecurityId, '500209');
  });
});
