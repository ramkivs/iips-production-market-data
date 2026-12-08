#!/usr/bin/env python3
"""Read-only verification of the three retained Thyrocare UDiFF ZIPs.

No network, credentials, extraction, output files, vendor call, qualification decision,
or provenance inference. The operator reports NSE origin; this checks retained bytes.
"""
import csv
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import io
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent
HEADER = (
    'TradDt', 'BizDt', 'Sgmt', 'Src', 'FinInstrmTp', 'FinInstrmId', 'ISIN',
    'TckrSymb', 'SctySrs', 'XpryDt', 'FininstrmActlXpryDt', 'StrkPric',
    'OptnTp', 'FinInstrmNm', 'OpnPric', 'HghPric', 'LwPric', 'ClsPric',
    'LastPric', 'PrvsClsgPric', 'UndrlygPric', 'SttlmPric', 'OpnIntrst',
    'ChngInOpnIntrst', 'TtlTradgVol', 'TtlTrfVal', 'TtlNbOfTxsExctd',
    'SsnId', 'NewBrdLotQty', 'Rmks', 'Rsvd1', 'Rsvd2', 'Rsvd3', 'Rsvd4',
)
IDENTITY = {
    'Sgmt': 'CM', 'Src': 'NSE', 'FinInstrmTp': 'STK', 'FinInstrmId': '17032',
    'ISIN': 'INE594H01019', 'TckrSymb': 'THYROCARE', 'SctySrs': 'EQ',
    'FinInstrmNm': 'THYROCARE TECH LTD',
}
SESSIONS = (
    {'date': '2025-11-27', 'tag': '20251127', 'size': 179446, 'zip_sha': '50cbae105af994e5e386bc0fe2f2b7e49a49edfe0cca582818fea37076923015',
     'csv_size': 552721, 'csv_sha': '0f2e22cdbef6a9dce9a695bf9328dac217377ced90e8b382bad3a13d69a86986', 'rows': 3202,
     'values': ('1500.40', '1506.80', '1470.00', '1475.10', '190639', '1495.70')},
    {'date': '2025-11-28', 'tag': '20251128', 'size': 178829, 'zip_sha': '08a8a50ed9e38ae1ef10c4f6512f05a7127c71b3c22f5215302b8bc80b53e32d',
     'csv_size': 551216, 'csv_sha': '10b4347602771b517dc319aa3193092c566bf63bfb9df3bdb87a7facf594bc08', 'rows': 3193,
     'values': ('510.00', '518.60', '482.00', '495.70', '1099016', '1475.10')},
    {'date': '2025-12-01', 'tag': '20251201', 'size': 181133, 'zip_sha': 'da33465392856db9ceb4bc64f58212e19c4c2b6cc26118f3511676dae008b79f',
     'csv_size': 557254, 'csv_sha': 'efb2d09b77ac144d159b84306b3a0c0e95e3fa47033cfa9c9b4421a0c1101508', 'rows': 3228,
     'values': ('489.00', '492.00', '482.50', '485.00', '292805', '495.70')},
)
VALUE_FIELDS = ('OpnPric', 'HghPric', 'LwPric', 'ClsPric', 'TtlTradgVol', 'PrvsClsgPric')


def check(condition, message):
    if not condition:
        raise ValueError(message)


def member_name(tag):
    return f'BhavCopy_NSE_CM_0_0_0_{tag}_F_0000.csv'


def verify_archive(data, expected):
    """Return the selected source row after exact byte, ZIP and UDiFF checks."""
    check(len(data) == expected['size'] and sha256(data).hexdigest() == expected['zip_sha'], 'ZIP size/hash mismatch')
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        members = archive.infolist()
        check(len(members) == 1 and members[0].filename == member_name(expected['tag']) and not members[0].is_dir(),
              'expected one exactly named CSV member')
        check(members[0].file_size == expected['csv_size'] and members[0].file_size <= 8 * 1024 * 1024,
              'CSV member size mismatch or over limit')
        check(archive.testzip() is None, 'ZIP CRC mismatch')
        payload = archive.read(members[0])
    check(len(payload) == expected['csv_size'] and sha256(payload).hexdigest() == expected['csv_sha'], 'CSV size/hash mismatch')
    reader = csv.reader(io.StringIO(payload.decode('utf-8-sig'), newline=''), strict=True)
    check(tuple(next(reader, [])) == HEADER, 'unexpected UDiFF header')
    rows = list(reader)
    check(len(rows) == expected['rows'] and all(len(row) == len(HEADER) for row in rows), 'row count or width mismatch')
    records = [dict(zip(HEADER, row)) for row in rows]
    check(all(r['TradDt'] == expected['date'] and r['BizDt'] == expected['date'] for r in records), 'trade/business date mismatch')
    by_symbol = [r for r in records if r['TckrSymb'] == IDENTITY['TckrSymb'] and r['SctySrs'] == 'EQ']
    by_isin = [r for r in records if r['ISIN'] == IDENTITY['ISIN'] and r['SctySrs'] == 'EQ']
    check(len(by_symbol) == len(by_isin) == 1 and by_symbol[0] == by_isin[0], 'symbol/ISIN row is missing, duplicated or ambiguous')
    row = by_symbol[0]
    check(all(row[k] == v for k, v in IDENTITY.items()), 'target listing fields mismatch')
    check(tuple(row[k] for k in VALUE_FIELDS) == expected['values'], 'source field text mismatch')
    try:
        o, h, low, c = (Decimal(row[k]) for k in ('OpnPric', 'HghPric', 'LwPric', 'ClsPric'))
        volume = Decimal(row['TtlTradgVol'])
        valid = all(x.is_finite() for x in (o, h, low, c, volume)) and low >= 0 and low <= min(o, c) <= max(o, c) <= h and volume >= 0 and volume == volume.to_integral_value()
    except (InvalidOperation, ValueError):
        valid = False
    check(valid, 'invalid OHLCV')
    return row


def main():
    previous_close = None
    for expected in SESSIONS:
        path = ROOT / (member_name(expected['tag']) + '.zip')
        row = verify_archive(path.read_bytes(), expected)
        if previous_close is not None:
            check(row['PrvsClsgPric'] == previous_close, 'previous-close continuity mismatch')
        previous_close = row['ClsPric']
        print(f"{expected['date']}: ZIP, member, UDiFF schema, identity and OHLCV verified")
    print('Three-session previous-close continuity verified.')
    print('NSE origin is operator-confirmed, not transport-verified; no vendor behavior or qualification is established.')


if __name__ == '__main__':
    main()
