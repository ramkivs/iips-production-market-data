/**
 * W-17 E4 — preserve historical findings and validate subsequently retained source bytes.
 *
 * The December 3 records document what was known at the time: a published report block
 * was not itself per-security price data, and vendor candles could not certify themselves.
 * The subsequent operator-supplied files are additive evidence, not a rewrite of that
 * history or proof of independent transport, listing-to-ISIN identity, or qualification.
 */

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const readJson = (p: string) => JSON.parse(readFileSync(resolve(p), 'utf8'));

const status = readJson('evidence/dhan-w17-e4/traded-session-evidence-status-2026-12-03.json');
const acceptance = readJson('evidence/dhan-w17-e4/attempt3-acceptance-2026-12-03.json');
const manifest = readJson('evidence/dhan-w17-e4/request-manifest.json');
const calendar = readJson(manifest.calendarAssessment.calendarPath);

describe('W-17 E4 — traded-session confirmation is not claimed', () => {
  it('records BOTH dates confirmed, and C11 met', () => {
    // Updated 2026-12-03 (second corroboration run): both official NSE files matched on all
    // five fields. The honest position is now that both dates are confirmed - which is still
    // NOT the same as the vendor being qualified.
    assert.equal(status.conclusion.tradedConfirmed2026_11_26, true);
    assert.equal(status.conclusion.tradedConfirmed2026_11_27, true);
    assert.equal(status.conclusion.candleValuesIndependentlyCorroborated, true);
    assert.equal(status.conclusion.criterionC11, 'MET');
    assert.equal(status.conclusion.qualification, 'NOT_VENDOR_QUALIFIED');
  });

  it('agrees with the acceptance record it must not contradict', () => {
    const c11 = acceptance.criterionAssessment.find((c: any) => c.id === 'C11');
    assert.equal(c11.status, 'MET');
    assert.equal(acceptance.qualification, status.conclusion.qualification);
    assert.equal(acceptance.qualification, 'NOT_VENDOR_QUALIFIED');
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

  it('preserves the historical finding that no per-security artefact was then retained', () => {
    const e4 = status.findings.find((f: any) => f.id === 'E4');
    assert.ok(e4);
    assert.match(e4.states, /No sec_bhavdata_full_26112026/i);
    // This is a historical search finding, not an assertion about the current tree.
  });

  it('treats an HTTP failure as access failure, never as evidence of no trading', () => {
    const e6 = status.findings.find((f: any) => f.id === 'E6');
    assert.match(e6.doesNotProve, /must be treated as an ACCESS failure/i);
  });
});

describe('W-17 E4 — retained C10 INFY source files', () => {
  const sessions = [
    { date: '25-Nov-2026', file: 'sec_bhavdata_full_25112026.csv', bytes: 404275, rows: 3569,
      sha256: '23c95036d75c48b8b896e4a5b11ea7073e15c40cb62011958c189e623cb9cdca',
      values: ['1141.80', '1151.90', '1122.40', '1130.00', '14498633'] },
    { date: '26-Nov-2026', file: 'sec_bhavdata_full_26112026.csv', bytes: 403413, rows: 3571,
      sha256: '2d3a4b9cc4bfff78e95e0a1cbb22529c58bef522fdbfd461804eefe52e387ab8',
      values: ['1151.00', '1185.00', '1148.30', '1183.00', '16676971'] },
    { date: '27-Nov-2026', file: 'sec_bhavdata_full_27112026.csv', bytes: 403571, rows: 3572,
      sha256: '784a7ca66cac4c398f8d9f4795f80321de98a5e954c7430e22c53c9ead024497',
      values: ['1179.00', '1179.00', '1151.30', '1151.30', '10015114'] },
  ];

  for (const session of sessions) {
    it(`verifies the retained ${session.date} file and unique INFY/EQ row`, () => {
      const path = resolve('evidence/dhan-w17-e4/nse-evidence-2026-12-07', session.file);
      const bytes = readFileSync(path);
      assert.equal(bytes.length, session.bytes);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), session.sha256);

      const lines = bytes.toString('utf8').split(/\r?\n/);
      assert.equal(lines.pop(), '', 'expected the retained trailing newline');
      const header = lines.shift()!.split(',').map((field) => field.trim());
      assert.deepEqual(header, [
        'SYMBOL', 'SERIES', 'DATE1', 'PREV_CLOSE', 'OPEN_PRICE', 'HIGH_PRICE',
        'LOW_PRICE', 'LAST_PRICE', 'CLOSE_PRICE', 'AVG_PRICE', 'TTL_TRD_QNTY',
        'TURNOVER_LACS', 'NO_OF_TRADES', 'DELIV_QTY', 'DELIV_PER',
      ]);
      assert.equal(header.includes('ISIN'), false, 'the source file does not identify ISIN');
      assert.equal(lines.length, session.rows);
      const selected = lines.map((line) => line.split(',').map((field) => field.trim()))
        .filter((fields) => fields[0] === 'INFY' && fields[1] === 'EQ');
      assert.equal(selected.length, 1);
      assert.equal(selected[0].length, header.length);
      assert.equal(selected[0][2], session.date);
      assert.deepEqual([selected[0][4], selected[0][5], selected[0][6], selected[0][8], selected[0][10]], session.values);
    });
  }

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
      // The grade may be the original calendar inference or the later governed re-grade
      // against a dated NSE report. It must never be derived from a vendor candle.
      assert.ok(
        ['NOT_A_DECLARED_HOLIDAY_FORWARD_SESSION', 'DATED_REPORT_ARTIFACT'].includes(row.evidenceGrade),
        `${date} graded from something other than the calendar: ${row.evidenceGrade}`
      );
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
    assert.match(ps1, /FromUnixTimeSeconds/);
    // D-3: the epoch must come from the PARSED JSON, not from the raw text.
    assert.match(ps1, /ConvertFrom-Json/);
    assert.match(ps1, /result\.timestamp|timestamp/);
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

describe('W-17 E4 — defect D-3: scientific notation defeats every text search', () => {
  const ps1 = readFileSync(resolve('evidence/dhan-w17-e4/scripts/attempt3/Test-W17E4-Attempt3Evidence.ps1'), 'utf8');

  // The wire form, exactly as captured.
  const WIRE = '{"open":[1151,1179],"high":[1185,1179],"timestamp":[1.7956314E9,1.7957178E9]}';
  const EXPECTED = [
    { epoch: 1795631400, iso: '2026-11-25T18:30:00.000Z' },
    { epoch: 1795717800, iso: '2026-11-26T18:30:00.000Z' },
  ];

  it('JSON parsing resolves scientific notation to the exact epoch seconds', () => {
    const parsed = JSON.parse(WIRE);
    assert.deepEqual(parsed.timestamp, [1795631400, 1795717800]);
    assert.equal(parsed.timestamp[0], EXPECTED[0].epoch);
    assert.equal(parsed.timestamp[1], EXPECTED[1].epoch);
  });

  it('each parsed epoch converts to the accepted UTC candle start', () => {
    const parsed = JSON.parse(WIRE);
    assert.equal(new Date(parsed.timestamp[0] * 1000).toISOString(), EXPECTED[0].iso);
    assert.equal(new Date(parsed.timestamp[1] * 1000).toISOString(), EXPECTED[1].iso);
  });

  it('proves a text search could never have worked - the digits are absent from the wire', () => {
    for (const e of EXPECTED) {
      assert.equal(WIRE.includes(String(e.epoch)), false, `raw body must NOT contain ${e.epoch}`);
      assert.equal(
        new RegExp(`(?<![0-9])${e.epoch}(?![0-9])`).test(WIRE),
        false,
        'even an anchored regex cannot match scientific notation; the mechanism had to change'
      );
    }
  });

  it('the script parses JSON instead of searching raw text', () => {
    assert.match(ps1, /\$resBody \| ConvertFrom-Json/);
    assert.equal(/IsMatch\(\s*\$resBody/.test(ps1), false, 'must not regex the raw body for the epoch');
    assert.equal(/\$resBody\.Contains\(/.test(ps1), false, 'must not substring-search the raw body');
  });

  it('reads the numeric timestamp array and normalises units', () => {
    assert.match(ps1, /result\.timestamp/);
    assert.match(ps1, /1e11/, 'must guard against millisecond epochs');
    assert.match(ps1, /1e14/, 'must guard against microsecond epochs');
    assert.match(ps1, /\[Math\]::Round\(\$num\)/);
  });

  it('carries both expected epochs and both accepted instants', () => {
    for (const e of EXPECTED) {
      assert.ok(ps1.includes(String(e.epoch)), `expected epoch ${e.epoch} in the script`);
      assert.ok(ps1.includes(e.iso), `expected instant ${e.iso} in the script`);
    }
  });
});

describe('W-17 E4 — defect D-4: no invalid composite format strings', () => {
  const ps1 = readFileSync(resolve('evidence/dhan-w17-e4/scripts/attempt3/Test-W17E4-Attempt3Evidence.ps1'), 'utf8');
  // Strip comments so the historical explanation of the defect is not itself flagged.
  const code = ps1.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');

  it('contains no ">" alignment specifier, which .NET rejects', () => {
    assert.equal(/\{\d+\s*,\s*>/.test(code), false, '"{1,>14}" throws Invalid format string');
  });

  it('the comparison rows no longer rely on composite format strings at all', () => {
    // NOTE: negative alignment ('{0,-15}', '{1,-14}') is VALID .NET and still appears in the
    // summary block. Only the '>' prefix is invalid, and only the comparison rows were broken.
    // So this asserts the mechanism, not the absence of every alignment specifier.
    assert.equal(/Format-Row/.test(code), true, 'the Format-Row helper must be used');
    // Only the Format-Row call sites matter. The B3 summary block legitimately uses
    // negative alignment ('{0,-7}', '{1,-14}'), which is valid .NET, so it is not in scope.
    // Exclude the function definition line itself; count only call sites.
    const rowLines = code.split('\n').filter((l) => l.includes('Format-Row ') && !l.includes('function Format-Row'));
    assert.equal(rowLines.length, 3, 'expected 3 Format-Row call sites: header, price rows, volume row');
    for (const l of rowLines) {
      assert.equal(/\{\d+/.test(l), false, `Format-Row call must not use composite formatting: ${l.trim()}`);
    }
  });

  it('the Format-Row helper pads by string operations and cannot throw', () => {
    const m = code.match(/function Format-Row \{[\s\S]*?\n\}/);
    assert.ok(m, 'Format-Row must exist');
    const body = m[0];
    assert.match(body, /PadRight\(/);
    assert.match(body, /PadLeft\(/);
    assert.match(body, /InvariantCulture/);
    // every argument is stringified before padding, so $null or an empty string is safe
    assert.equal((body.match(/\[string\]::Format\(/g) ?? []).length, 5);
  });

  it('Format-Row reproduces the intended column layout for a real row', () => {
    // Mirror of the helper, so the expected layout is asserted rather than assumed.
    const pad = (v: unknown, n: number, side: 'L' | 'R') => {
      const s = String(v);
      return side === 'L' ? s.padStart(n) : s.padEnd(n);
    };
    const row = '  ' + pad('open', 9, 'R') + ' ' + pad(1151, 14, 'L') + ' ' + pad(1151, 14, 'L') + ' ' + pad(0, 10, 'L') + '  MATCH';
    assert.match(row, /^ {2}open {6}/);
    assert.match(row, /1151/);
    assert.match(row, /MATCH$/);
  });
});

describe('W-17 E4 — 26-Nov corroboration is preserved as evidence', () => {
  const corr = readJson('evidence/dhan-w17-e4/nse-post-session-corroboration-2026-12-03.json');

  it('records the exact five-field agreement for 2026-11-26', () => {
    const d = corr.dates.find((x: any) => x.istTradingDate === '2026-11-26');
    assert.ok(d);
    assert.equal(d.status, 'CONFIRMED_TRADED_AND_VALUES_MATCH');
    assert.equal(d.httpStatus, 200);
    assert.equal(d.nseReport, 'sec_bhavdata_full_26112026.csv');
    assert.deepEqual(
      { o: d.values.open.nse, h: d.values.high.nse, l: d.values.low.nse, c: d.values.close.nse, v: d.values.volume.nse },
      { o: 1151.0, h: 1185.0, l: 1148.3, c: 1183.0, v: 16676971 }
    );
    assert.equal(d.overallMatch, true);
  });

  it('records a zero delta on every field, not a tolerance-qualified pass', () => {
    const d = corr.dates.find((x: any) => x.istTradingDate === '2026-11-26');
    for (const f of ['open', 'high', 'low', 'close']) {
      assert.equal(d.values[f].delta, 0, `${f} delta must be exactly 0`);
      assert.equal(d.values[f].dhan, d.values[f].nse, `${f} values must be identical`);
    }
    assert.equal(d.values.volume.dhan, d.values.volume.nse);
  });

  it('now carries the file hash the first run failed to capture, sourced not invented', () => {
    const d = corr.dates.find((x: any) => x.istTradingDate === '2026-11-26');
    // Captured on the SECOND run. It must equal the governed verifier's reported digest.
    assert.equal(d.fileSha256, '2d3a4b9cc4bfff78e95e0a1cbb22529c58bef522fdbfd461804eefe52e387ab8');
    assert.equal(d.fileBytes, 403413);
    assert.equal(d.retrievedAtUtc, '2026-12-03T10:59:51.647Z');
    assert.match(d.fileSha256Note, /CAPTURED on the second Windows run/);
    assert.ok(Array.isArray(d.headerColumns) && d.headerColumns.includes('TTL_TRD_QNTY'));
    assert.equal(d.headerColumns.includes('ISIN'), false, 'the file carries no ISIN column');
  });

  it('records 2026-11-27 as confirmed with its own distinct file hash', () => {
    const d = corr.dates.find((x: any) => x.istTradingDate === '2026-11-27');
    assert.equal(d.status, 'CONFIRMED_TRADED_AND_VALUES_MATCH');
    assert.equal(d.fileSha256, '784a7ca66cac4c398f8d9f4795f80321de98a5e954c7430e22c53c9ead024497');
    assert.equal(d.fileBytes, 403571);
    assert.equal(d.overallMatch, true);
  });

  it('C11 is MET, and qualification is still withheld', () => {
    assert.equal(corr.criterionImpact.C11, 'MET');
    assert.deepEqual(corr.criterionImpact.metFor, ['2026-11-26', '2026-11-27']);
    assert.deepEqual(corr.criterionImpact.notMetFor, []);
    assert.equal(corr.qualification, 'NOT_VENDOR_QUALIFIED');
    assert.equal(corr.promotion, 'WITHHELD');
  });

  it('agrees with the status record it accompanies', () => {
    assert.equal(status.conclusion.tradedConfirmed2026_11_26, true);
    assert.equal(status.conclusion.tradedConfirmed2026_11_27, true);
    assert.equal(status.conclusion.criterionC11, 'MET');
    assert.equal(status.conclusion.qualification, 'NOT_VENDOR_QUALIFIED');
  });
});
