#!/usr/bin/env python3
"""Deterministic, offline, NON-ACTIVATED calendar proposal. No network I/O."""
from pathlib import Path
from datetime import date, timedelta
import copy, hashlib, json, sys

ROOT = Path(__file__).resolve().parents[3]
BASE = ROOT / 'calendars/ipd-equity-2026.v2026-12-03.7.json'
OUT = Path(__file__).with_name('proposed-equity-calendar.json')
BASE_SHA = 'f8e214e48a39d5ddb366b16bacab3bb0f81ab57e67ea287b19ce846e443abb56'
raw = BASE.read_bytes()
if hashlib.sha256(raw).hexdigest() != BASE_SHA:
    raise SystemExit('Base digest mismatch; refusing to generate.')
base = json.loads(raw)
next_calendar = copy.deepcopy(base)
next_calendar['version'] = '2026-12-07.8-PROPOSAL-NOT-ACTIVATED'
next_calendar['reviewedBy'] = 'UNREVIEWED PROPOSAL; source cut-off 2026-12-07; NOT ACTIVATED'
q = next_calendar['qualification']
q['asOf'] = '2026-12-07'
q['proposalStatus'] = 'DRAFT_NOT_ACTIVATED; metadata is advisory and is not an activation guard'
q['intervalPolicy'] = ('Historical retained rows are unchanged. New BSE rows before 2026-12-07 use the pre-existing '
    'exchange-wide normal/CAS/post-close envelope. New scheduled ordinary sessions from 2026-12-07 '
    'use 09:15-15:30, 15:38-15:45 possible CAS matching, and 15:50-16:00 IST. '
    'A matching window is not proof of a trade or per-security CAS eligibility. Pre-open and '
    'auction order entry and buffer periods are excluded. Existing evaluator has inclusive observation boundaries.')
q['priorCoverageExtension'] = copy.deepcopy(q['coverageExtension'])
q['coverageExtension'] = {
    'previousVersion': base['version'], 'sourceCutoff': '2026-12-07',
    'status': 'PROPOSAL_ONLY_NOT_ACTIVATED',
    'nse': {'previousEndDate': '2026-12-04', 'endDate': '2026-12-31'},
    'bse': {'previousEndDate': '2026-11-19', 'endDate': '2026-12-31'},
    'basis': 'Bounded weekday/weekend model plus exchange holiday and session notices; not traded-day confirmation.',
    'risk': ('Forward dates are planned, may be changed by exchange notices, and require monitoring. '
      'NSE CMTR/MSD metadata was screened through 2026-12-07; BSE notice review was not exhaustive. '
      'No proof of complete exception inventory, per-security tradeability, closing-price finality, or Dhan qualification.'),
}
# Preserve the old bounded-model statement as historical rather than silently expanding it.
q['boundedModel']['amendmentApplicability'] = ('Historical model through 2026-11-19 retained; revised CAS effective 2026-12-07 is applied to new forward rows as described in intervalPolicy.')
q['boundedModel']['proposalExtensionNote'] = ('Original bounded-model metadata remains historical; '
    'proposal coverageExtension describes the later NSE/BSE draft and source limitations.')
for coverage in q['continuousCoverage']:
    if coverage['exchange'] in ('NSE', 'BSE'):
        coverage['endDate'] = '2026-12-31'

new_sources = [
 {'id':'NSE-2026-CM-HOLIDAYS','exchange':'NSE','publicationDate':'2025-12-12',
  'url':'https://nsearchives.nseindia.com/content/circulars/CMTR71775.pdf',
  'finding':'Capital market 2026 annual holiday notice lists 25 December; holiday notice may be amended.'},
 {'id':'NSE-CAS2-FAQ','exchange':'NSE','publicationDate':'UNSTATED',
  'url':'https://nsearchives.nseindia.com/web/mediaattachment/2026-11/FAQs_for_CM_and_FO_FOR_CAS_2.0_20261109152618.pdf',
  'finding':'Version 1 says applicable from 7 December; random order-entry closure in last two minutes, matching thereafter through 15:45, post-close 15:50-16:00. FAQ is summary, not circular contents.'},
 {'id':'NSE-CMTR-77754','exchange':'NSE','publicationDate':'2026-12-03',
  'url':'https://nsearchives.nseindia.com/content/circulars/CMTR77754.pdf',
  'finding':'5 December mock, not live trade; says CAS changes effective in live market 7 December. Mock schedule is not live session evidence.'},
 {'id':'BSE-20251212-8','exchange':'BSE','publicationDate':'2025-12-12',
  'url':'https://www.bseindia.com/markets/MarketInfo/DispNewNoticesCirculars.aspx?page=20251212-8',
  'finding':'BSE equity annual holiday notice lists 25 December; exchange may alter holidays.'},
 {'id':'BSE-20261117-35','exchange':'BSE','publicationDate':'2026-11-17',
  'url':'https://www.bseindia.com/downloads/UploadDocs/Notices/20261117-35/20261117-35.pdf',
  'finding':'Equity revised CAS effective 7 December; 15:38-15:45 possible matching; post-close 15:50-16:00; security eligibility varies.'},
 {'id':'BSE-20261207-34','exchange':'BSE','publicationDate':'2026-12-07',
  'url':'https://www.bseindia.com/downloads/UploadDocs/Notices/20261207-34/20261207-34.pdf',
  'finding':'Lists a security for admission from 8 December; evidence of a scheduled date, not proof the session occurred.'},
]
for source in new_sources:
    source['retrievedOn'] = '2026-12-07'
existing_source_ids = {s['id'] for s in next_calendar['sources']}
if any(s['id'] in existing_source_ids for s in new_sources):
    raise SystemExit('Source ID collision')
next_calendar['sources'].extend(new_sources)
existing = {(d['exchange'],d['date']):d for d in base['days']}
added = []
for exchange, start in [('NSE',date(2026,12,5)), ('BSE',date(2026,11,20))]:
    day = start
    while day <= date(2026,12,31):
        ds = day.isoformat()
        if (exchange,ds) in existing:
            # Sparse previously recorded holidays remain verbatim; never replace them.
            day += timedelta(days=1); continue
        weekend = day.weekday() >= 5
        if weekend:
            sessions=[]; status='CLOSED'; grade='WEEKEND_RULE_MODEL'
            source=f'{exchange} annual holiday notice and bounded weekend model; exceptions may be announced.'
            if exchange == 'NSE' and ds == '2026-12-05':
                source += ' NSE-CMTR-77754: mock only, no live settlement.'
        else:
            status='OPEN'
            grade='SCHEDULED_FORWARD_NOT_PROVEN_TRADED' if day >= date(2026,12,7) else 'SCHEDULED_NO_DATED_TRADE_EVIDENCE'
            if day < date(2026,12,7):
                periods=[('09:15:00','15:35:00'),('15:50:00','16:00:00')]
                source='BSE-20251212-8; prior bounded BSE model and 20260801-1; no specific dated trade evidence.'
            else:
                periods=[('09:15:00','15:30:00'),('15:38:00','15:45:00'),('15:50:00','16:00:00')]
                source=(f'{exchange} annual holiday notice; bounded weekday model; '
                        + ('NSE-CAS2-FAQ, NSE-CMTR-77754' if exchange=='NSE' else 'BSE-20261117-35')
                        + '; scheduled, not an observed trade; exceptions may be announced.')
            sessions=[{'opensAt':f'{ds}T{a}+05:30','closesAt':f'{ds}T{b}+05:30'} for a,b in periods]
        added.append({'exchange':exchange,'date':ds,'status':status,'sessions':sessions,
                      'dayKind': 'ORDINARY_WEEKEND' if weekend else 'ORDINARY_TRADING_DAY',
                      'source':source,'evidenceGrade':grade})
        day += timedelta(days=1)
next_calendar['days'].extend(added)
next_calendar['days'].sort(key=lambda d:(d['exchange'],d['date']))
keys=[(d['exchange'],d['date']) for d in next_calendar['days']]
if len(keys)!=len(set(keys)): raise SystemExit('Duplicate date')
for x in ('NSE','BSE'):
    day=date(2026,11,1)
    while day<=date(2026,12,31):
        if (x,day.isoformat()) not in keys: raise SystemExit(f'Missing {x} {day}')
        day += timedelta(days=1)
assert all(next(d for d in next_calendar['days'] if (d['exchange'],d['date'])==k)==v for k,v in existing.items())
text=json.dumps(next_calendar,ensure_ascii=False,indent=2)+'\n'
if sys.argv[1:] == ['--check']:
    if not OUT.exists() or OUT.read_text(encoding='utf8')!=text: raise SystemExit('Proposal differs from reproducible output')
    print('OK: proposal matches generator; previous rows preserved; contiguous draft through 2026-12-31')
elif not sys.argv[1:]:
    OUT.write_text(text,encoding='utf8')
    print(f'Wrote proposal: {len(added)} added rows; sha256 {hashlib.sha256(text.encode()).hexdigest()}')
else: raise SystemExit('Usage: generate-proposal.py [--check]')
