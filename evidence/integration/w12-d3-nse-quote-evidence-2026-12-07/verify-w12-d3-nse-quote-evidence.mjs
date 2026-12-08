// W12 D3 — offline verifier for the governed NSE raw-capture custody bundle (2026-12-07).
//
// WHAT IT IS: re-derives, from the tracked bytes in this directory plus the two protected
// artefacts it references, every mechanically checkable property of the incorporated capture.
// It reads tracked files only, opens no socket, reads no credential and writes nothing.
//
// WHAT IT IS NOT: it is not the capture. It cannot prove that NSE answered, and it made no
// request. TLS/transport authenticity is not retrospectively establishable from JSON bodies,
// HTTP status/headers/content-type were never captured, and the session procedure is
// undocumented. Those gaps are recorded as provenance PARTIAL and are asserted below, not
// papered over. See README.md §4.
//
// Run from anywhere in the checkout:
//   node evidence/integration/w12-d3-nse-quote-evidence-2026-12-07/verify-w12-d3-nse-quote-evidence.mjs
//
// Exit code 0 = every check passed (104). Non-zero = a check failed; do not rely on this bundle.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const repoPath = (p) => fileURLToPath(new URL('../../../' + p, import.meta.url));
const read = (p) => readFileSync(here(p));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

const EXPECTED = {
  archiveByteLength: 11132,
  archiveSha256: 'd22424953ace22912d363e9fd330a50866dd46e5459998c94de531aaa7e9863f',
  summaryByteLength: 9306,
  summarySha256: '2cecdeb1081f441f291ac2351bf4795f97c863b8f94cd03cef5b13debb203cdd',
  manifestSchema: 'IPD_W12_D3_NSE_QUOTE_CUSTODY_V1',
  overlaySha256: '3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346',
  d05Sha256: 'b555fd28589a03ea5cbb11c92f880468bcc4b63f449b853a18542aca5817d4c4',
  nseLastUpdateTime: '07-Dec-2026 16:00:00',
  securityCount: 4,
};

const SECURITIES = [
  {
    symbol: 'ECOSMOBLTY',
    isin: 'INE06HJ01020',
    l3: { code: 'IN090102', name: 'Transport Services' },
    l4: { code: 'IN090102004', name: 'Road Transport' },
  },
  {
    symbol: 'GATEWAY',
    isin: 'INE079J01017',
    l3: { code: 'IN090102', name: 'Transport Services' },
    l4: { code: 'IN090102002', name: 'Logistics Solution Provider' },
  },
  {
    symbol: 'GPPL',
    isin: 'INE517F01014',
    l3: { code: 'IN090103', name: 'Transport Infrastructure' },
    l4: { code: 'IN090103002', name: 'Port & Port services' },
  },
  {
    symbol: 'IGIL',
    isin: 'INE0Q9301021',
    l3: { code: 'IN090104', name: 'Commercial Services & Supplies' },
    l4: { code: 'IN090104004', name: 'Diversified Commercial Services' },
  },
];

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail });
  return Boolean(ok);
};
const parse = (buf) => {
  try {
    return { ok: true, value: JSON.parse(buf.toString('utf8')) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
};

// ============================================================ 1. archive and summary integrity
const archiveBytes = read('./w12-d3-raw-captures.zip');
const summaryBytes = read('./capture-summary.json');

check(
  'A01',
  'the archived ZIP is byte-for-byte the operator-supplied archive (length 11132)',
  archiveBytes.length === EXPECTED.archiveByteLength,
  `length=${archiveBytes.length}`
);
check(
  'A02',
  'the archived ZIP hashes to the recorded archive digest d2242495…',
  sha256(archiveBytes) === EXPECTED.archiveSha256,
  `sha256=${sha256(archiveBytes)}`
);
check(
  'A03',
  'the archived ZIP carries the local-file magic PK\\x03\\x04 — it is a real ZIP, not a transcription',
  archiveBytes[0] === 0x50 && archiveBytes[1] === 0x4b && archiveBytes[2] === 0x03 && archiveBytes[3] === 0x04,
  `magic=${archiveBytes.subarray(0, 4).toString('hex')}`
);
check(
  'A04',
  'capture-summary.json is byte-identical to the summary inside the archive (sha256 2cecdeb1…, CRLF preserved)',
  sha256(summaryBytes) === EXPECTED.summarySha256 && summaryBytes.length === EXPECTED.summaryByteLength,
  `sha256=${sha256(summaryBytes)} length=${summaryBytes.length}`
);
const summaryParsed = parse(summaryBytes);
check('A05', 'capture-summary.json parses as JSON', summaryParsed.ok, summaryParsed.ok ? '' : summaryParsed.error);
const summary = summaryParsed.ok ? summaryParsed.value : [];
check(
  'A06',
  'capture-summary.json is an array of exactly four securities',
  Array.isArray(summary) && summary.length === EXPECTED.securityCount,
  `entries=${Array.isArray(summary) ? summary.length : 'n/a'}`
);

// ================================================================ 2. manifest schema and outcome
const manifestParsed = parse(read('./manifest.json'));
const manifest = manifestParsed.ok ? manifestParsed.value : {};
check('M01', 'manifest.json parses as JSON', manifestParsed.ok, manifestParsed.ok ? '' : manifestParsed.error);
check(
  'M02',
  'the manifest declares schema IPD_W12_D3_NSE_QUOTE_CUSTODY_V1',
  manifest.schema === EXPECTED.manifestSchema,
  `schema=${manifest.schema}`
);
check(
  'M03',
  'the manifest pins the source archive digest and length (d2242495…, 11132 bytes)',
  manifest?.source?.archiveSha256 === EXPECTED.archiveSha256 &&
    manifest?.source?.archiveByteLength === EXPECTED.archiveByteLength,
  `sha256=${manifest?.source?.archiveSha256} length=${manifest?.source?.archiveByteLength}`
);
check(
  'M04',
  'the manifest records exactly four securities',
  Array.isArray(manifest.securities) && manifest.securities.length === EXPECTED.securityCount,
  `securities=${Array.isArray(manifest.securities) ? manifest.securities.length : 'n/a'}`
);
const outcome = manifest.verificationOutcome ?? {};
check('M05', 'verificationOutcome.integrity is PASS', outcome.integrity === 'PASS', `integrity=${outcome.integrity}`);
check(
  'M06',
  'verificationOutcome.jsonValidity is PASS',
  outcome.jsonValidity === 'PASS',
  `jsonValidity=${outcome.jsonValidity}`
);
check('M07', 'verificationOutcome.identity is PASS', outcome.identity === 'PASS', `identity=${outcome.identity}`);
check('M08', 'verificationOutcome.content is CONFIRMED', outcome.content === 'CONFIRMED', `content=${outcome.content}`);
check(
  'M09',
  'verificationOutcome.overlayAgreement is MATCH',
  outcome.overlayAgreement === 'MATCH',
  `overlayAgreement=${outcome.overlayAgreement}`
);
check(
  'M10',
  'verificationOutcome.attribution and .provenance are PARTIAL — the gaps are recorded, not claimed away',
  outcome.attribution === 'PARTIAL' && outcome.provenance === 'PARTIAL',
  `attribution=${outcome.attribution} provenance=${outcome.provenance}`
);
check(
  'M11',
  'the manifest carries at least six explicit provenance limitations',
  Array.isArray(manifest.provenanceLimitations) && manifest.provenanceLimitations.length >= 6,
  `limitations=${Array.isArray(manifest.provenanceLimitations) ? manifest.provenanceLimitations.length : 'n/a'}`
);

// ==================================================== 3. per-security capture and classification
const manifestSecurities = Array.isArray(manifest.securities) ? manifest.securities : [];
const summaryBySymbol = new Map(summary.map((s) => [s.symbol, s]));

const manifestSymbols = manifestSecurities.map((s) => s.symbol).sort();
const expectedSymbols = SECURITIES.map((s) => s.symbol).sort();
check(
  'G01',
  'the manifest covers exactly the four expected symbols and nothing else',
  manifestSymbols.length === 4 && manifestSymbols.join(',') === expectedSymbols.join(','),
  `symbols=${manifestSymbols.join(',')}`
);

const rawFilesOnDisk = readdirSync(here('./raw')).sort();
const rawFilesReferenced = manifestSecurities
  .flatMap((s) => Object.values(s.captures ?? {}).map((c) => c.file))
  .sort();
check(
  'G02',
  'the twelve raw bodies on disk are exactly the twelve bodies the manifest references',
  rawFilesOnDisk.length === 12 && rawFilesOnDisk.join(',') === rawFilesReferenced.join(','),
  `onDisk=${rawFilesOnDisk.length} referenced=${rawFilesReferenced.length}`
);
check(
  'G03',
  'the capture-summary symbol set equals the manifest symbol set',
  summary.length === 4 && summary.map((s) => s.symbol).sort().join(',') === expectedSymbols.join(','),
  `summary=${summary.map((s) => s.symbol).sort().join(',')}`
);

for (const spec of SECURITIES) {
  const { symbol } = spec;
  const tag = (n) => `${symbol}.P${String(n).padStart(2, '0')}`;
  const record = manifestSecurities.find((s) => s.symbol === symbol);
  const summaryEntry = summaryBySymbol.get(symbol);

  check(tag(1), 'the security is present in the manifest', Boolean(record), record ? `isin=${record.isin}` : 'absent');
  check(tag(2), 'the security is present in capture-summary.json', Boolean(summaryEntry), summaryEntry ? `captures=${Object.keys(summaryEntry.captures).length}` : 'absent');

  const record2 = record ?? { captures: {}, codebook: {}, captured: {}, result: {} };
  check(
    tag(3),
    `the security ISIN is ${spec.isin}`,
    record2.isin === spec.isin && record?.identityValidation?.isin === spec.isin,
    `isin=${record2.isin}`
  );

  // per-file byte-identity against the manifest, then against the summary, then JSON validity
  const stored = {};
  const fileChecks = [
    [4, 'getSymbolData'],
    [5, 'getMetaData'],
    [6, 'getRegDetails'],
  ];
  for (const [n, endpoint] of fileChecks) {
    const bytes = read('./raw/' + (record2.captures?.[endpoint]?.file ?? `${symbol}.${endpoint}.raw.json`));
    stored[endpoint] = bytes;
    const cap = record2.captures?.[endpoint] ?? {};
    check(
      tag(n),
      `${endpoint} is byte-identical to the manifest record (sha256 + byte length)`,
      sha256(bytes) === cap.sha256 && bytes.length === cap.byteLength,
      `sha256=${sha256(bytes)} length=${bytes.length} expected=${cap.sha256}/${cap.byteLength}`
    );
  }

  const summaryDigestsMatch = ['getSymbolData', 'getMetaData', 'getRegDetails'].every((endpoint) => {
    const cap = record2.captures?.[endpoint] ?? {};
    const sum = summaryEntry?.captures?.[endpoint] ?? {};
    const bytes = stored[endpoint];
    return (
      sum.file === cap.file &&
      sum.sha256 === cap.sha256 &&
      sum.byteLength === cap.byteLength &&
      sha256(bytes) === sum.sha256 &&
      bytes.length === sum.byteLength
    );
  });
  check(
    tag(7),
    'the embedded capture-summary digests match the stored bodies for all three endpoints',
    summaryDigestsMatch,
    'sha256 + byteLength for getSymbolData/getMetaData/getRegDetails'
  );

  const parsed = {
    getSymbolData: parse(stored.getSymbolData),
    getMetaData: parse(stored.getMetaData),
    getRegDetails: parse(stored.getRegDetails),
  };
  check(
    tag(8),
    'all three raw bodies parse as valid JSON',
    parsed.getSymbolData.ok && parsed.getMetaData.ok && parsed.getRegDetails.ok,
    Object.entries(parsed)
      .map(([k, v]) => `${k}=${v.ok ? 'ok' : v.error}`)
      .join(' ')
  );

  const equity = parsed.getSymbolData.ok ? parsed.getSymbolData.value?.equityResponse?.[0] : undefined;
  check(tag(9), 'getSymbolData exposes equityResponse[0]', Boolean(equity), equity ? `keys=${Object.keys(equity).length}` : 'absent');

  const equity2 = equity ?? { metaData: {}, secInfo: {} };
  check(
    tag(10),
    `equityResponse[0] identifies symbol ${symbol} and ISIN ${spec.isin}`,
    equity2.metaData?.symbol === symbol && equity2.metaData?.isinCode === spec.isin,
    `symbol=${equity2.metaData?.symbol} isin=${equity2.metaData?.isinCode}`
  );
  check(
    tag(11),
    'the quote is series EQ on market type N',
    equity2.metaData?.series === 'EQ' && equity2.metaData?.marketType === 'N',
    `series=${equity2.metaData?.series} marketType=${equity2.metaData?.marketType}`
  );
  check(
    tag(12),
    'the quote reports secStatus Listed and isSuspended Active',
    equity2.secInfo?.secStatus === 'Listed' && equity2.secInfo?.isSuspended === 'Active',
    `${equity2.secInfo?.secStatus}/${equity2.secInfo?.isSuspended}`
  );
  check(
    tag(13),
    'the captured L1 macro and L2 sector are both "Services"',
    equity2.secInfo?.macro === 'Services' && equity2.secInfo?.sector === 'Services',
    `macro=${equity2.secInfo?.macro} sector=${equity2.secInfo?.sector}`
  );
  check(
    tag(14),
    `the captured industryInfo is "${spec.l3.name}"`,
    equity2.secInfo?.industryInfo === spec.l3.name,
    `industryInfo=${equity2.secInfo?.industryInfo}`
  );
  check(
    tag(15),
    `the captured basicIndustry is "${spec.l4.name}"`,
    equity2.secInfo?.basicIndustry === spec.l4.name,
    `basicIndustry=${equity2.secInfo?.basicIndustry}`
  );
  check(
    tag(16),
    'the captured lastUpdateTime is 07-Dec-2026 16:00:00',
    equity2.lastUpdateTime === EXPECTED.nseLastUpdateTime,
    `lastUpdateTime=${equity2.lastUpdateTime}`
  );

  const metaBody = parsed.getMetaData.ok ? parsed.getMetaData.value : {};
  check(
    tag(17),
    'getMetaData is identity-consistent with the quote (symbol and ISIN)',
    metaBody.symbol === symbol && metaBody.isin === spec.isin,
    `symbol=${metaBody.symbol} isin=${metaBody.isin}`
  );

  const regBody = parsed.getRegDetails.ok ? parsed.getRegDetails.value : [];
  const regRow = Array.isArray(regBody) ? regBody[0] : undefined;
  check(
    tag(18),
    'getRegDetails[0] names the same symbol and carries status "A"',
    regRow?.symbol === symbol && regRow?.status === 'A',
    `symbol=${regRow?.symbol} status=${regRow?.status}`
  );

  const cb = record2.codebook ?? {};
  const codesConsistent =
    cb.l1?.code === 'IN09' &&
    cb.l1?.name === 'Services' &&
    cb.l2?.code === 'IN0901' &&
    cb.l2?.name === 'Services' &&
    cb.l3?.code === spec.l3.code &&
    cb.l3?.name === spec.l3.name &&
    cb.l4?.code === spec.l4.code &&
    cb.l4?.name === spec.l4.name &&
    cb.l4.code.startsWith(cb.l3.code) &&
    cb.l3.code.startsWith(cb.l2.code) &&
    cb.l2.code.startsWith(cb.l1.code) &&
    cb.sha256 === '8ae58cbd10d7dd5184d76cfec6486f91c019026c8de329432b69c54ff7235f8b';
  check(
    tag(19),
    `the codebook chain is IN09 > IN0901 > ${spec.l3.code} > ${spec.l4.code}, prefix-nested, July 2023 (8ae58cbd…)`,
    codesConsistent,
    `L1=${cb.l1?.code} L2=${cb.l2?.code} L3=${cb.l3?.code} L4=${cb.l4?.code}`
  );

  const capturedMatchesCodebook =
    equity2.secInfo?.industryInfo === cb.l3?.name &&
    equity2.secInfo?.basicIndustry === cb.l4?.name &&
    equity2.secInfo?.macro === cb.l1?.name &&
    equity2.secInfo?.sector === cb.l2?.name;
  check(
    tag(20),
    'overlayAgreement is MATCH and the recorded result names content CONFIRMED with provenance PARTIAL',
    record2.overlayAgreement === 'MATCH' &&
      capturedMatchesCodebook &&
      record2.result?.content === 'CONFIRMED' &&
      record2.result?.provenance === 'PARTIAL',
    `agreement=${record2.overlayAgreement} content=${record2.result?.content} provenance=${record2.result?.provenance}`
  );
}

// ======================================================= 4. the ECOSMOBLTY competing-code dispute
const ecoRecord = manifestSecurities.find((s) => s.symbol === 'ECOSMOBLTY') ?? {};
const ecoBytes = read('./raw/ECOSMOBLTY.getSymbolData.raw.json');
const ecoParsed = parse(ecoBytes);
const ecoSecInfo = ecoParsed.ok ? ecoParsed.value?.equityResponse?.[0]?.secInfo ?? {} : {};
check(
  'E01',
  'ECOSMOBLTY captured secInfo.basicIndustry is "Road Transport"',
  ecoSecInfo.basicIndustry === 'Road Transport',
  `basicIndustry=${ecoSecInfo.basicIndustry}`
);
// The competing code IN090102006 may appear only as the *rejected* alternative named in the
// crossCheck note — it must never be assigned to a security record.
const competingCodeAssigned = manifestSecurities.some((s) =>
  [s.codebook?.l3?.code, s.codebook?.l4?.code].includes('IN090102006')
);
check(
  'E02',
  'ECOSMOBLTY L4 is IN090102004 (Road Transport) and no security record is assigned IN090102006',
  ecoRecord?.codebook?.l4?.code === 'IN090102004' &&
    ecoRecord?.codebook?.l4?.name === 'Road Transport' &&
    ecoRecord?.overlayAgreement === 'MATCH' &&
    competingCodeAssigned === false,
  `l4=${ecoRecord?.codebook?.l4?.code} competingAssigned=${competingCodeAssigned}`
);

// ================================================================ 5. protected artefacts unchanged
const overlayBytes = readFileSync(repoPath('evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json'));
check(
  'X01',
  'the governed W12 overlay is byte-unchanged (sha256 3621fead…)',
  sha256(overlayBytes) === EXPECTED.overlaySha256,
  `sha256=${sha256(overlayBytes)}`
);
const d05Bytes = readFileSync(repoPath('evidence/operator_drop/d05_security_master_authenticated_universe_2026-11-08.json'));
check(
  'X02',
  'the immutable D05 authenticated universe is byte-unchanged (sha256 b555fd28…)',
  sha256(d05Bytes) === EXPECTED.d05Sha256,
  `sha256=${sha256(d05Bytes)}`
);

// ================================================================================= reporting
const failed = results.filter((r) => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.id}  ${r.description}${r.detail ? `  [${r.detail}]` : ''}`);
}
console.log(`\n${results.length} checks executed, ${results.length - failed.length} passed, ${failed.length} failed.`);
if (failed.length > 0) {
  console.error(`\n${failed.length} check(s) FAILED — do not rely on this bundle until reconciled.`);
  process.exit(1);
}
console.log(`ALL CHECKS PASSED: ${results.length} passed, 0 failed`);
process.exit(0);
