#!/usr/bin/env python3
"""Synthetic in-memory negative tests; no real archive, network or credential access."""
import csv
from hashlib import sha256
import importlib.util
import io
import sys
from pathlib import Path
import unittest
import zipfile

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('verify_udiff', Path(__file__).with_name('verify_udiff.py'))
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)

DATE = '2025-11-27'
TAG = '20251127'
VALUES = ('30.00', '33.00', '27.00', '30.00', '100', '29.00')


def make_row():
    row = {name: '' for name in verify.HEADER}
    row.update(verify.IDENTITY)
    row.update({'TradDt': DATE, 'BizDt': DATE})
    row.update(dict(zip(verify.VALUE_FIELDS, VALUES)))
    return row


def fixture(rows, *, member=None, expected_values=VALUES):
    out = io.StringIO(newline='')
    writer = csv.DictWriter(out, fieldnames=verify.HEADER, lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
    csv_bytes = out.getvalue().encode('utf-8')
    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr(member or verify.member_name(TAG), csv_bytes)
    data = zip_buffer.getvalue()
    expected = {'date': DATE, 'tag': TAG, 'size': len(data), 'zip_sha': sha256(data).hexdigest(),
                'csv_size': len(csv_bytes), 'csv_sha': sha256(csv_bytes).hexdigest(),
                'rows': len(rows), 'values': expected_values}
    return data, expected


class SyntheticUdiffTests(unittest.TestCase):
    def test_valid(self):
        data, expected = fixture([make_row()])
        self.assertEqual(verify.verify_archive(data, expected)['ISIN'], verify.IDENTITY['ISIN'])

    def test_changed_zip_bytes_fail_hash_guard(self):
        data, expected = fixture([make_row()])
        with self.assertRaises(ValueError):
            verify.verify_archive(data + b'x', expected)

    def test_bad_crc_fails_even_if_zip_hash_matches(self):
        data, expected = fixture([make_row()])
        modified = bytearray(data)
        central = modified.index(b'PK\x01\x02')
        modified[central + 16] ^= 1  # Corrupt the central-directory CRC, not compressed data.
        data = bytes(modified)
        expected['zip_sha'] = sha256(data).hexdigest()
        with self.assertRaisesRegex(ValueError, 'CRC mismatch'):
            verify.verify_archive(data, expected)

    def test_bad_header_fails_even_if_hashes_match(self):
        data, expected = fixture([make_row()])
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            payload = archive.read(verify.member_name(TAG))
        payload = payload.replace(b'TradDt,', b'TradeDt,', 1)
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
            archive.writestr(verify.member_name(TAG), payload)
        data = buffer.getvalue()
        expected.update(size=len(data), zip_sha=sha256(data).hexdigest(),
                        csv_size=len(payload), csv_sha=sha256(payload).hexdigest())
        with self.assertRaisesRegex(ValueError, 'unexpected UDiFF header'):
            verify.verify_archive(data, expected)

    def test_duplicate_identity_fails_even_if_hashes_match(self):
        data, expected = fixture([make_row(), make_row()])
        with self.assertRaisesRegex(ValueError, 'ambiguous'):
            verify.verify_archive(data, expected)

    def test_wrong_date_fails_even_if_hashes_match(self):
        row = make_row()
        row['TradDt'] = '2025-11-28'
        data, expected = fixture([row])
        with self.assertRaisesRegex(ValueError, 'date mismatch'):
            verify.verify_archive(data, expected)

    def test_wrong_member_fails_even_if_hashes_match(self):
        data, expected = fixture([make_row()], member='other.csv')
        with self.assertRaisesRegex(ValueError, 'exactly named'):
            verify.verify_archive(data, expected)

    def test_value_mutation_fails_even_if_hashes_match(self):
        row = make_row()
        row['ClsPric'] = '30.01'
        data, expected = fixture([row])
        with self.assertRaisesRegex(ValueError, 'field text mismatch'):
            verify.verify_archive(data, expected)

    def test_invalid_ohlc_fails_even_if_expected_values_are_mutated(self):
        row = make_row()
        row['HghPric'] = '20.00'
        changed = list(VALUES)
        changed[1] = '20.00'
        data, expected = fixture([row], expected_values=tuple(changed))
        with self.assertRaisesRegex(ValueError, 'invalid OHLCV'):
            verify.verify_archive(data, expected)


if __name__ == '__main__':
    unittest.main()
