#!/usr/bin/env python3
"""Offline integrity and INFY/EQ row reconciliation; no network or vendor access."""
import csv
import hashlib
import io
import json
from decimal import Decimal, localcontext, ROUND_HALF_UP
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
EXPECTED = {
    '30': {
        'zip': '97ee6510f373236eaf2e71c251549a5f19bd8a285cfb8cd7d32ecf7537eb07ab',
        'csv': '4e5a44471ab3d9558778c162a22f6b1910e291fde5cff52973df806f70ca21b8',
        'prior': '4e479a58c50eb2777a913f9906dc2e0896c2470b2421eaa2d75ea2b208fd8694',
    },
    '31': {
        'zip': '485b460621f7af3733a2ea22b296fbd1597d462fdc75a08c4e4bad30a3dfaf1e',
        'csv': 'b19886a96cbbda5f28474bd681bf21753b8ee73638bab880904f3f2ee390e0dc',
        'prior': '2cc3819eac5f1dafa13c2eeccd90167815370c41856093f7505c3a6292e2d4be',
    },
}

def digest(b):
    return hashlib.sha256(b).hexdigest()

rows = {}
for day, expected in EXPECTED.items():
    name = f'cm{day}MAY2024bhav.csv'
    payload = (ROOT / name).read_bytes()
    archive = (ROOT / (name + '.zip')).read_bytes()
    assert digest(payload) == expected['csv'], f'{name}: CSV digest mismatch'
    assert digest(archive) == expected['zip'], f'{name}: ZIP digest mismatch'
    with ZipFile(io.BytesIO(archive)) as z:
        assert z.testzip() is None, f'{name}: ZIP integrity failure'
        assert z.namelist() == [name], f'{name}: unexpected ZIP members'
        assert z.read(name) == payload, f'{name}: extracted CSV differs'
    reader = csv.DictReader(io.StringIO(payload.decode('utf-8-sig'), newline=''))
    matches = [r for r in reader if r.get('SYMBOL') == 'INFY' and r.get('SERIES') == 'EQ'
               and r.get('TIMESTAMP') == f'{day}-MAY-2024']
    assert len(matches) == 1, f'{name}: expected one target row, found {len(matches)}'
    assert matches[0].get('ISIN') == 'INE009A01021', f'{name}: unexpected ISIN'
    rows[day] = {k: matches[0][k] for k in ('SYMBOL', 'SERIES', 'ISIN', 'TIMESTAMP',
                     'OPEN', 'HIGH', 'LOW', 'CLOSE', 'TOTTRDQTY')}
    print(json.dumps({'filename': name, 'zip_bytes': len(archive), 'zip_sha256': digest(archive),
                      'csv_bytes': len(payload), 'csv_sha256': digest(payload),
                      'prior_reported_zip_sha256': expected['prior'],
                      'matches_prior_zip_digest': digest(archive) == expected['prior'],
                      'row': rows[day]}, sort_keys=True))

p = Decimal(rows['30']['CLOSE'])
e = Decimal(rows['31']['CLOSE'])
d = Decimal('28.00')
assert p > d > 0
with localcontext() as ctx:
    ctx.prec = 36
    factor = (p - d) / p
    expected_ohlc = {k: str((Decimal(rows['30'][k]) * factor).quantize(Decimal('.01'),
                         rounding=ROUND_HALF_UP)) for k in ('OPEN', 'HIGH', 'LOW', 'CLOSE')}
    print(json.dumps({'cum_close': str(p), 'distribution': str(d), 'ex_close': str(e),
                      'factor_decimal_36_significant_digits': str(factor),
                      'prior_ohlc_adjusted_to_paise_decimal_half_up': expected_ohlc,
                      'factor_based_return_pct': str((e / (p-d) - 1) * 100),
                      'cash_holding_return_pct': str(((e+d) / p - 1) * 100)}, sort_keys=True))
