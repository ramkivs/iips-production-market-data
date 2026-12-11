#!/usr/bin/env python3
"""Deterministic evidence-only risk-policy draft. No network or runtime configuration."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
CALENDAR = ROOT / 'evidence/dhan-w17-e4/calendar-proposal-2026-12-07/proposed-equity-calendar.json'
OUTPUT = Path(__file__).with_name('risk-policy-DRAFT-NOT-ACTIVATED.json')
EXPECTED = '9f2b20704a5f6f67c9f5eb4ffd028c68a6d04e67a23a41e5ccb940c07004ccf7'

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    data = CALENDAR.read_bytes()
    if hashlib.sha256(data).hexdigest() != EXPECTED:
        raise SystemExit('Pinned calendar hash mismatch; stop')
    calendar = json.loads(data)
    by_key = {(day['exchange'], day['date']): day for day in calendar['days']}
    if len(by_key) != len(calendar['days']):
        raise SystemExit('Duplicate calendar day; stop')
    days = []
    start, end = dt.date(2026, 12, 7), dt.date(2026, 12, 31)
    for exchange in ('NSE', 'BSE'):
        date = start
        while date <= end:
            day = by_key.get((exchange, date.isoformat()))
            if not day or day['status'] not in ('OPEN', 'CLOSED'):
                raise SystemExit(f'Missing or unknown calendar day: {exchange} {date}')
            value = date.isoformat()
            at = lambda t: f'{value}T{t}+05:30'
            # Status comes from the pinned proposal, not from weekday inference.
            if day['status'] == 'OPEN':
                risk = [{'opensAt': at('09:15:00'), 'closesAt': at('16:00:00')}]
                block = [{'opensAt': at('15:38:00'), 'closesAt': at('15:45:00')}]
            else:
                risk, block = [], []
            days.append({'exchange': exchange, 'date': value, 'status': day['status'], 'riskIntervals': risk, 'blockedObservations': block})
            date += dt.timedelta(days=1)
    policy = {'schemaVersion': 1, 'id': 'DRAFT-NOT-ACTIVATED-2026-12-07-31', 'version': '2026-12-07-DRAFT', 'calendarSha256': EXPECTED, 'days': days}
    output = (json.dumps(policy, indent=2, ensure_ascii=False) + '\n').encode('utf-8')
    if args.check:
        if not OUTPUT.exists() or OUTPUT.read_bytes() != output:
            raise SystemExit('Draft differs from deterministic output; stop')
        print(f'PASS: draft matches; {len(days)} explicit rows; sha256={hashlib.sha256(output).hexdigest()}')
    else:
        OUTPUT.write_bytes(output)
        print(f'Wrote NOT-ACTIVATED draft; {len(days)} rows; sha256={hashlib.sha256(output).hexdigest()}')

if __name__ == '__main__':
    main()
