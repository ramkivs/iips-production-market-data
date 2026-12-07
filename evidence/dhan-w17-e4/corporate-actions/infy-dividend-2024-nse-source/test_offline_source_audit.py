#!/usr/bin/env python3
"""Offline tests for the evidence auditor; synthetic mutation tests do not alter evidence."""
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('offline_source_audit', HERE / 'offline_source_audit.py')
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)

HEADER = 'SYMBOL,SERIES,ISIN,TIMESTAMP,OPEN,HIGH,LOW,CLOSE,PREVCLOSE,TOTTRDQTY\n'
ROW = 'INFY,EQ,INE009A01021,30-MAY-2024,1,2,1,2,2,3\n'


class OfflineSourceAuditTests(unittest.TestCase):
    def make_archive(self, root, payload, csv_payload=None):
        root = Path(root)
        archive = root / 'sample.zip'
        csv_path = root / 'sample.csv'
        with ZipFile(archive, 'w') as z:
            z.writestr('sample.csv', payload)
        csv_path.write_bytes(payload if csv_payload is None else csv_payload)
        return archive, csv_path

    def test_retained_evidence_is_consistent_but_not_qualified(self):
        result = audit.audit()
        self.assertEqual(result['disposition']['r2_i'], 'OPEN')
        self.assertEqual(result['disposition']['infy_2024_provider_basis'], 'UNKNOWN_NO_MATCHED_PROVIDER_OBSERVATION')
        self.assertEqual(result['reference_calculation']['factor_numerator'], '27989')
        self.assertEqual(result['reference_calculation']['factor_denominator'], '28549')
        for date, count in [('2024-05-30', 2707), ('2024-05-31', 2736)]:
            current = result['archive_comparisons'][date]
            self.assertFalse(current['digest_matches_legacy_claim'])
            self.assertFalse(current['legacy_archive_bytes_compared_by_this_audit'])
            self.assertEqual(current['row_count'], count)
            self.assertEqual(current['legacy_reported_row_count'], count)

    def test_recorded_machine_result_matches_recomputed_audit(self):
        recorded = json.loads((HERE / 'OFFLINE-SOURCE-AUDIT-2026-12-07.json').read_text())
        self.assertEqual(recorded, audit.audit())

    def test_duplicate_target_even_with_wrong_isin_is_rejected(self):
        payload = (HEADER + ROW + ROW.replace('INE009A01021', 'INE000000000')).encode()
        with tempfile.TemporaryDirectory() as root:
            z, c = self.make_archive(root, payload)
            with self.assertRaisesRegex(audit.AuditError, 'expected one INFY/EQ/date row'):
                audit.inspect_archive(z, c, 'sample.csv', '30-MAY-2024')

    def test_wrong_identity_is_rejected(self):
        payload = (HEADER + ROW.replace('INE009A01021', 'INE000000000')).encode()
        with tempfile.TemporaryDirectory() as root:
            z, c = self.make_archive(root, payload)
            with self.assertRaisesRegex(audit.AuditError, 'target ISIN differs'):
                audit.inspect_archive(z, c, 'sample.csv', '30-MAY-2024')

    def test_csv_archive_mismatch_is_rejected(self):
        payload = (HEADER + ROW).encode()
        with tempfile.TemporaryDirectory() as root:
            z, c = self.make_archive(root, payload, payload + b'extra')
            with self.assertRaisesRegex(audit.AuditError, 'extracted CSV differs'):
                audit.inspect_archive(z, c, 'sample.csv', '30-MAY-2024')

    def test_duplicate_legacy_report_entries_are_rejected(self):
        with self.assertRaisesRegex(audit.AuditError, 'expected one record'):
            audit.unique_by_date([{'date': '2024-05-30'}, {'date': '2024-05-30'}], '2024-05-30', 'legacy')

    def test_mismatched_prior_exchange_row_is_rejected(self):
        original = audit.load_json
        def tamper(path):
            result = original(path)
            if path == audit.CORROBORATION:
                result['dates'][0]['matchedRow'] = result['dates'][0]['matchedRow'].replace('1151.00', '1150.00', 1)
            return result
        with patch.object(audit, 'load_json', side_effect=tamper):
            with self.assertRaisesRegex(audit.AuditError, 'provider/secondary exchange row field mismatch'):
                audit.audit()

    def test_tampered_capture_hash_is_rejected(self):
        original = audit.load_json
        def tamper(path):
            result = original(path)
            if path == audit.CAPTURE:
                result['response']['bodySha256'] = '0' * 64
            return result
        with patch.object(audit, 'load_json', side_effect=tamper):
            with self.assertRaisesRegex(audit.AuditError, 'capture response text hash mismatch'):
                audit.audit()


if __name__ == '__main__':
    unittest.main(verbosity=2)
