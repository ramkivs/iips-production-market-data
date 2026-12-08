#!/usr/bin/env python3
"""Verify retained C10 INFY CSV bytes and prior reported values without network access."""
import csv
from decimal import Decimal
import hashlib
import io
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
HEADER = (
    'SYMBOL', 'SERIES', 'DATE1', 'PREV_CLOSE', 'OPEN_PRICE', 'HIGH_PRICE',
    'LOW_PRICE', 'LAST_PRICE', 'CLOSE_PRICE', 'AVG_PRICE', 'TTL_TRD_QNTY',
    'TURNOVER_LACS', 'NO_OF_TRADES', 'DELIV_QTY', 'DELIV_PER',
)
SESSIONS = (
    ('2026-11-25', '25-Nov-2026', 'sec_bhavdata_full_25112026.csv', 404275,
     '23c95036d75c48b8b896e4a5b11ea7073e15c40cb62011958c189e623cb9cdca', 3569,
     ('1141.80', '1151.90', '1122.40', '1130.00', '14498633', '1103.40')),
    ('2026-11-26', '26-Nov-2026', 'sec_bhavdata_full_26112026.csv', 403413,
     '2d3a4b9cc4bfff78e95e0a1cbb22529c58bef522fdbfd461804eefe52e387ab8', 3571,
     ('1151.00', '1185.00', '1148.30', '1183.00', '16676971', '1130.00')),
    ('2026-11-27', '27-Nov-2026', 'sec_bhavdata_full_27112026.csv', 403571,
     '784a7ca66cac4c398f8d9f4795f80321de98a5e954c7430e22c53c9ead024497', 3572,
     ('1179.00', '1179.00', '1151.30', '1151.30', '10015114', '1183.00')),
)


def check(condition, message):
    if not condition:
        raise ValueError(message)


def main():
    prior_path = ROOT.parent / 'nse-post-session-corroboration-2026-12-03.json'
    prior = json.loads(prior_path.read_text(encoding='utf-8'), parse_float=Decimal)
    prior_by_date = {record['istTradingDate']: record for record in prior['dates']}
    previous_close = None
    for date, source_date, name, expected_size, expected_hash, expected_count, expected in SESSIONS:
        data = (ROOT / name).read_bytes()
        actual_hash = hashlib.sha256(data).hexdigest()
        check(len(data) == expected_size and actual_hash == expected_hash, f'{name}: byte size/hash mismatch')
        reader = csv.reader(io.StringIO(data.decode('utf-8-sig'), newline=''))
        headers = tuple(column.strip() for column in next(reader))
        check(headers == HEADER, f'{name}: unexpected header')
        rows = list(reader)
        check(len(rows) == expected_count, f'{name}: unexpected row count')
        check(all(len(row) == len(HEADER) for row in rows), f'{name}: malformed row width')
        selected = [row for row in rows if row[0].strip() == 'INFY' and row[1].strip() == 'EQ']
        check(len(selected) == 1, f'{name}: expected exactly one INFY/EQ row')
        raw_row = selected[0]
        row = dict(zip(headers, (value.strip() for value in raw_row)))
        check(row['DATE1'] == source_date, f'{name}: INFY date mismatch')
        fields = ('OPEN_PRICE', 'HIGH_PRICE', 'LOW_PRICE', 'CLOSE_PRICE', 'TTL_TRD_QNTY', 'PREV_CLOSE')
        check(tuple(row[key] for key in fields) == expected, f'{name}: source values mismatch')
        if previous_close is not None:
            check(row['PREV_CLOSE'] == previous_close, f'{name}: previous-close continuity mismatch')
        previous_close = row['CLOSE_PRICE']
        if date in ('2026-11-26', '2026-11-27'):
            record = prior_by_date[date]
            check(record['nseReport'] == name and record['fileBytes'] == expected_size and
                  record['fileSha256'] == expected_hash, f'{name}: prior report size/hash mismatch')
            check(record['matchedRow'] == ','.join(raw_row), f'{name}: prior transcription mismatch')
            for name_key, source_key in (('open', 'OPEN_PRICE'), ('high', 'HIGH_PRICE'),
                                         ('low', 'LOW_PRICE'), ('close', 'CLOSE_PRICE'),
                                         ('volume', 'TTL_TRD_QNTY')):
                expected_value = Decimal(row[source_key])
                values = record['values'][name_key]
                check(Decimal(str(values['nse'])) == expected_value and
                      Decimal(str(values['dhan'])) == expected_value and values['match'] is True,
                      f'{name}: prior reported {name_key} value mismatch')
        print(f'{date}: retained bytes, CSV structure, INFY/EQ row and values verified')
    print('Previous-close continuity and 26/27 prior-record comparisons verified.')
    print('This does not prove NSE HTTP transport, listing-to-ISIN identity or vendor qualification.')


if __name__ == '__main__':
    main()
