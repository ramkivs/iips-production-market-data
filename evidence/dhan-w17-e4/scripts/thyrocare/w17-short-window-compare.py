#!/usr/bin/env python3
"""Offline numerical comparison only: NOT a capture or qualification validator.

Reads one already-retained observation and the frozen candidate/source ZIPs. No
credentials, daemon, network, output files, capture execution or retry. A pattern
match is not proof of provenance, adjustment methodology or R2-V acceptance.
"""
import argparse
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[4]
SOURCE_DIR = ROOT / 'evidence/dhan-w17-e4/nse-evidence-2026-12-07/thyrocare-short-window'
CANDIDATE_SHA = 'c2122f9cb403f95bf677b14cfa67476a91ee2f326045a0ed811712724e3be466'
TARGET = {'companyId': 'EQ_THYROCARE_IN', 'exchangeSegment': 'NSE_EQ', 'isin': 'INE594H01019',
          'dhanSecurityId': '17032'}
DAEMON_BODY = {'companyId': TARGET['companyId'], 'exchangeSegment': TARGET['exchangeSegment'],
               'isin': TARGET['isin'], 'interval': '1D', 'fromDate': '2025-11-27',
               'toDate': '2025-12-01', 'forceRefresh': True}
DATES = ('2025-11-27', '2025-11-28', '2025-12-01')
FIELDS = ('open', 'high', 'low', 'close')
IST = timezone(timedelta(hours=5, minutes=30))


def reject_duplicates(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate JSON key')
        result[key] = value
    return result


def strict_json(data):
    return json.loads(data, parse_float=Decimal, object_pairs_hook=reject_duplicates,
                      parse_constant=lambda _: (_ for _ in ()).throw(ValueError('invalid JSON number')))


def price(value):
    if isinstance(value, bool) or not isinstance(value, (int, Decimal)):
        raise ValueError('price is not a JSON number')
    value = Decimal(value)
    if not value.is_finite() or value < 0:
        raise ValueError('invalid price')
    return value


def compare(observation, source_rows):
    """Report field matches for synthetic or real observations; never certify evidence."""
    errors = []
    try:
        if observation['request']['identity'] != TARGET:
            errors.append('request identity mismatch')
        daemon_body = strict_json(observation['request']['daemonBoundBody'])
        if daemon_body != DAEMON_BODY or daemon_body.get('forceRefresh') is not True:
            errors.append('daemon request body mismatch')
        if (observation['request']['callerFromDate'], observation['request']['callerToDate'],
                observation['request']['vendorExclusiveToDate']) != ('2025-11-27', '2025-12-01', '2025-12-02'):
            errors.append('request window mismatch')
        if observation['response']['httpStatus'] != 200 or observation['response']['body']['ok'] is not True:
            errors.append('daemon response not successful')
        result = observation['response']['body']['result']
        scope = result['provenance']['observationScope']
        if scope != {'companyId': TARGET['companyId'], 'exchangeSegment': TARGET['exchangeSegment'],
                     'isin': TARGET['isin'], 'interval': '1d'}:
            errors.append('resolved scope mismatch')
        candles = result['candles']
        if not isinstance(candles, list):
            raise ValueError('candles are not an array')
        if len(candles) != len(DATES):
            errors.append('candle count is not three')
        by_date = {}
        last = None
        for candle in candles:
            if not isinstance(candle, dict) or candle.get('companyId') != TARGET['companyId'] or candle.get('interval') != '1d':
                raise ValueError('invalid candle identity or interval')
            stamp = candle.get('candleStart')
            if not isinstance(stamp, str) or not (stamp.endswith('Z') or '+' in stamp[10:] or '-' in stamp[10:]):
                raise ValueError('candle timestamp must be timezone-aware')
            instant = datetime.fromisoformat(stamp.replace('Z', '+00:00'))
            if instant.utcoffset() is None:
                raise ValueError('candle timestamp must be timezone-aware')
            if last is not None and instant <= last:
                errors.append('candle timestamps not strictly increasing')
            last = instant
            date = instant.astimezone(IST).date().isoformat()
            if date in by_date:
                errors.append('duplicate session date')
            by_date[date] = candle
        if set(by_date) != set(DATES) or len(by_date) != len(DATES):
            errors.append('missing or unexpected session date')
        if set(source_rows) != set(DATES):
            errors.append('source rows mismatch')
        if errors:
            return {'status': 'INCONCLUSIVE', 'errors': errors, 'fields': []}
        rows = []
        for date in DATES:
            candle, source = by_date[date], source_rows[date]
            values = {k: price(candle[k]) for k in FIELDS}
            if not (values['low'] <= min(values['open'], values['close']) <= max(values['open'], values['close']) <= values['high']):
                raise ValueError('invalid candle OHLC bounds')
            volume = candle['volume']
            if isinstance(volume, bool) or not isinstance(volume, int) or volume < 0:
                raise ValueError('invalid integer candle volume')
            comparisons = {}
            for field in FIELDS:
                ref = Decimal(source[field])
                actual = values[field]
                # For pre-ex prices, compare exactly as 3*actual versus raw:
                # abs(actual - raw/3) <= 0.005 iff abs(3*actual - raw) <= 0.015.
                adjusted = abs(3 * actual - ref) <= Decimal('0.015') if date < '2025-11-28' else actual == ref
                comparisons[field] = {'actual': str(actual), 'source': str(ref), 'rawMatch': actual == ref,
                                      'conditionalBonusPriceMatch': adjusted}
            rows.append({'date': date, 'fields': comparisons,
                         'volume': {'actual': volume, 'source': int(source['volume']), 'rawMatch': volume == int(source['volume'])}})
        raw = all(all(item['rawMatch'] for item in row['fields'].values()) and row['volume']['rawMatch'] for row in rows)
        bonus = all(all(item['conditionalBonusPriceMatch'] for item in row['fields'].values()) for row in rows)
        return {'status': 'INCONCLUSIVE', 'errors': [], 'fullRawOhlcvMatch': raw,
                'conditionalBonusOnlyPriceMatch': bonus, 'fields': rows,
                'limitations': 'Numerical pattern only. No raw capture, digest, source transport, complete action history, provider methodology or qualification validated.'}
    except (KeyError, TypeError, ValueError, InvalidOperation, OverflowError):
        return {'status': 'INCONCLUSIVE', 'errors': ['malformed observation or source data'], 'fields': []}


def verified_sources():
    candidate_bytes = (SOURCE_DIR / 'candidate.json').read_bytes()
    if sha256(candidate_bytes).hexdigest() != CANDIDATE_SHA:
        raise ValueError('frozen candidate hash mismatch')
    candidate = strict_json(candidate_bytes)
    if tuple(candidate['target']['expectedSessions']) != DATES:
        raise ValueError('candidate sessions mismatch')
    sys.dont_write_bytecode = True
    spec = importlib.util.spec_from_file_location('w17_udiff_verify', SOURCE_DIR / 'verify_udiff.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    source_rows = {}
    for expected, candidate_row in zip(module.SESSIONS, candidate['exchangeSource']['rows'], strict=True):
        archive = SOURCE_DIR / (module.member_name(expected['tag']) + '.zip')
        if candidate_row['date'] != expected['date'] or candidate_row['zip'] != archive.name or candidate_row['zipSha256'] != expected['zip_sha']:
            raise ValueError('candidate source binding mismatch')
        source = module.verify_archive(archive.read_bytes(), expected)
        row = dict(zip((*FIELDS, 'volume'), (source['OpnPric'], source['HghPric'], source['LwPric'], source['ClsPric'], source['TtlTradgVol'])))
        if any(candidate_row[k] != row[k] for k in row):
            raise ValueError('candidate source values mismatch')
        source_rows[expected['date']] = row
    return source_rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('observation', type=Path, help='already-retained observation JSON; never a capture command')
    args = parser.parse_args()
    try:
        if args.observation.stat().st_size > 2_000_000:
            raise ValueError('observation exceeds size limit')
        sources = verified_sources()
        observation = strict_json(args.observation.read_bytes())
        result = compare(observation, sources)
        print(json.dumps(result, indent=2, allow_nan=False))
        return 0 if not result['errors'] else 2
    except (OSError, ValueError, KeyError, TypeError, UnicodeError):
        print('INCONCLUSIVE: unable to verify inputs; no comparison or qualification established.', file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
