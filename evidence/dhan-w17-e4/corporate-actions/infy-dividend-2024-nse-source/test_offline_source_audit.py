#!/usr/bin/env python3
"""Offline tests for the evidence auditor; synthetic mutation tests do not alter evidence."""
import importlib.util
import io
import json
import subprocess
import sys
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
            self.assertTrue(current['legacy_archive_bytes_compared_by_this_audit'])
            recovered = current['recovered_legacy']
            self.assertTrue(recovered['recomputed_digest_matches_legacy_reports'])
            self.assertTrue(recovered['extracted_csv_byte_equal_to_retained_csv'])
            self.assertFalse(recovered['zip_byte_equal_to_retained_zip'])
            self.assertTrue(recovered['differences_only_at_local_and_central_dos_time_fields'])
            self.assertEqual(recovered['zip_differing_byte_count'], 4)
            self.assertEqual(current['row_count'], count)
            self.assertEqual(current['legacy_reported_row_count'], count)

    def test_recovered_legacy_digest_mismatch_is_rejected(self):
        name = 'cm30MAY2024bhav.csv'
        with self.assertRaisesRegex(audit.AuditError, 'recovered ZIP does not match legacy digest'):
            audit.reconcile_recovered_archive(HERE / 'legacy-d114-original' / (name + '.zip'),
                                              HERE / (name + '.zip'), HERE / name, name,
                                              '30-MAY-2024', '0' * 64)

    def test_legacy_mismatched_csv_is_rejected(self):
        payload = (HEADER + ROW).encode()
        with tempfile.TemporaryDirectory() as root:
            old, c = self.make_archive(root, payload, payload + b'extra')
            with self.assertRaisesRegex(audit.AuditError, 'extracted CSV differs'):
                audit.reconcile_recovered_archive(old, old, c, 'sample.csv', '30-MAY-2024',
                                                  audit.digest(old.read_bytes()))

    def test_recovered_zip_only_differs_in_both_timestamp_fields(self):
        result = audit.audit()
        for date, offsets in [('2024-05-30', [10, 11, 102427, 102428]),
                              ('2024-05-31', [10, 11, 103499, 103500])]:
            recovered = result['archive_comparisons'][date]['recovered_legacy']
            self.assertEqual(recovered['zip_differing_byte_offsets_first_16'], offsets)
            self.assertTrue(recovered['differences_only_at_local_and_central_dos_time_fields'])
            self.assertEqual(recovered['archive']['complete_target_row'],
                             result['archive_comparisons'][date]['complete_target_row'])

    def test_recovery_search_inspects_evidence_archives(self):
        result = json.loads(subprocess.check_output([sys.executable, str(HERE / 'recovery_search.py')]))
        self.assertGreaterEqual(result['counts']['zip_containers'], 2)
        for day in ('30', '31'):
            suffix = f'cm{day}MAY2024bhav.csv.zip!cm{day}MAY2024bhav.csv'
            self.assertTrue(any(hit['location'].endswith(suffix) for hit in result['hits']))

    def test_complete_target_rows_and_record_timestamp_scope(self):
        result = audit.audit()
        for date, expected_time, last, trades in (
            ('2024-05-30', '2026-09-20T13:40:02.230Z', '1434.95', '269401'),
            ('2024-05-31', '2026-09-20T13:40:02.648Z', '1407', '480522'),
        ):
            item = result['archive_comparisons'][date]
            self.assertEqual(item['legacy_reported_evaluated_at'], expected_time)
            self.assertEqual(item['legacy_evaluated_at_interpretation'], 'RECORD_EVALUATION_NOT_PROVEN_RETRIEVAL_INSTANT')
            self.assertEqual(item['complete_target_row']['LAST'], last)
            self.assertEqual(item['complete_target_row']['TOTALTRADES'], trades)
            self.assertIn('', item['complete_target_row'])
        self.assertIn('run-d114-legacy-acquisition.ps1', result['input_files_sha256'])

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
