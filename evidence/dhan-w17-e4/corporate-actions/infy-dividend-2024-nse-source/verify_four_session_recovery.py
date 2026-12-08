#!/usr/bin/env python3
"""Read-only validation of retained four-session archives; no network access."""
import csv
import hashlib
import io
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent
# date, retained archive, ZIP size/hash, CSV size/hash, row count, selected values
SESSIONS = (
    ('29-MAY-2024', 'legacy-d114-original/cm29MAY2024bhav.csv.zip', 102770,
     'fc05aed8294acb8062d31cf3f555331b55adf2625e324a8c3ff3c9457f50ae0e', 254812,
     '40c8d043ce03a918774ab9326f0dd3a5e889d3c9c2e48e6eaa398a84a7b7760e', 2719,
     ('1465.4', '1465.5', '1450', '1450.95', '7401634', '1467.05')),
    ('30-MAY-2024', 'cm30MAY2024bhav.csv.zip', 102502,
     '97ee6510f373236eaf2e71c251549a5f19bd8a285cfb8cd7d32ecf7537eb07ab', 253909,
     '4e5a44471ab3d9558778c162a22f6b1910e291fde5cff52973df806f70ca21b8', 2707,
     ('1442.8', '1449.85', '1421.55', '1427.45', '9663150', '1450.95')),
    ('31-MAY-2024', 'cm31MAY2024bhav.csv.zip', 103574,
     '485b460621f7af3733a2ea22b296fbd1597d462fdc75a08c4e4bad30a3dfaf1e', 256484,
     'b19886a96cbbda5f28474bd681bf21753b8ee73638bab880904f3f2ee390e0dc', 2736,
     ('1409.8', '1436.75', '1400', '1406.9', '37113815', '1427.45')),
    ('03-JUN-2024', 'legacy-d114-original/cm03JUN2024bhav.csv.zip', 106028,
     '11e0532056f92aa4ac9f7126035771012deb82e8d679d9be2e2b8f9307b866e5', 262272,
     '3017c1beb2ef272aef131630e1f89d15ffe05820f7b9509da13ec56f33cee2b2', 2806,
     ('1440', '1440', '1404', '1405.9', '10589244', '1406.9')),
)
LEGACY = {
    '30-MAY-2024': '4e479a58c50eb2777a913f9906dc2e0896c2470b2421eaa2d75ea2b208fd8694',
    '31-MAY-2024': '2cc3819eac5f1dafa13c2eeccd90167815370c41856093f7505c3a6292e2d4be',
}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def member(path, size, sha):
    data = path.read_bytes()
    check(len(data) == size and digest(data) == sha, f'{path}: ZIP size/hash mismatch')
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        expected_name = path.name.removesuffix('.zip')
        check(archive.namelist() == [expected_name], f'{path}: unexpected ZIP members')
        check(archive.testzip() is None, f'{path}: ZIP CRC failure')
        return archive.read(expected_name)


def main():
    previous_close = None
    for day, name, zip_size, zip_hash, csv_size, csv_hash, count, values in SESSIONS:
        path = ROOT / name
        content = member(path, zip_size, zip_hash)
        check(len(content) == csv_size and digest(content) == csv_hash, f'{day}: CSV size/hash mismatch')
        rows = list(csv.DictReader(io.StringIO(content.decode('utf-8-sig'), newline='')))
        check(len(rows) == count, f'{day}: unexpected data-row count')
        selected = [row for row in rows if row['SYMBOL'] == 'INFY' and row['SERIES'] == 'EQ']
        check(len(selected) == 1, f'{day}: expected exactly one INFY/EQ row')
        row = selected[0]
        check(row['TIMESTAMP'] == day and row['ISIN'] == 'INE009A01021', f'{day}: identity mismatch')
        actual = tuple(row[field] for field in ('OPEN', 'HIGH', 'LOW', 'CLOSE', 'TOTTRDQTY', 'PREVCLOSE'))
        check(actual == values, f'{day}: selected values mismatch')
        if previous_close is not None:
            check(row['PREVCLOSE'] == previous_close, f'{day}: previous-close continuity mismatch')
        previous_close = row['CLOSE']
        if day in LEGACY:
            prior = ROOT / 'legacy-d114-original' / path.name
            check(member(prior, zip_size, LEGACY[day]) == content, f'{day}: legacy CSV mismatch')
        print(f'{day}: ZIP/CSV hashes, CRC, rows and identity verified')
    print('Four-session close continuity and 30/31 May legacy CSV equality verified.')
    print('Artifact verification is not independent exchange transport or vendor qualification.')


if __name__ == '__main__':
    main()
