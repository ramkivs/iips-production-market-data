#!/usr/bin/env python3
"""Evidence-preparation tests only; no qualification or vendor execution."""
import unittest
from unittest.mock import patch
import offline_source_audit as audit


class FourGateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result = audit.audit()

    def test_two_components_and_common_dates(self):
        event = self.result['action_transcription']
        self.assertEqual(event['components'], [
            {'kind': 'FINAL', 'inr_per_share': '20.00', 'ex_date': '2024-05-31', 'record_date': '2024-05-31'},
            {'kind': 'SPECIAL', 'inr_per_share': '8.00', 'ex_date': '2024-05-31', 'record_date': '2024-05-31'},
        ])
        self.assertEqual(event['aggregate_inr_per_share'], '28.00')
        self.assertEqual(event['action_history_completeness'], 'NOT_ESTABLISHED')

    def test_date_only_cutoff_excludes_future_and_unknown_availability(self):
        f = audit.pit_fact_screen
        cutoff = '2024-06-15'
        self.assertEqual(f('2024-06-26', '2024-06-01', cutoff), 'EXCLUDED_OCCURRENCE_AFTER_CUTOFF')
        self.assertEqual(f('2024-04-18', None, cutoff), 'UNKNOWN_AVAILABILITY_QUARANTINE')
        self.assertEqual(f('2024-04-18', '2024-07-18', cutoff), 'EXCLUDED_AVAILABILITY_AFTER_CUTOFF')
        self.assertEqual(f('2024-04-18', '2024-05-01', cutoff),
                         'POTENTIALLY_USABLE_SUBJECT_TO_SOURCE_AND_STATUS_VALIDATION')
        self.assertEqual(f('2024-04-18', '2024-06-15', cutoff), 'UNKNOWN_INTRADAY_BOUNDARY_QUARANTINE')
        self.assertEqual(f('2024-06-15', '2024-06-14', cutoff), 'UNKNOWN_INTRADAY_BOUNDARY_QUARANTINE')
        self.assertEqual(self.result['point_in_time_screen']['agm_approval_2024_06_26'],
                         'EXCLUDED_OCCURRENCE_AFTER_CUTOFF')
        self.assertEqual(self.result['point_in_time_screen']['effective_status'], 'NOT_ESTABLISHED')
        with self.assertRaises(ValueError):
            f('2024-02-30', None, cutoff)

    def test_archive_disposition_and_limited_udiff_corroboration(self):
        result = self.result
        self.assertEqual(result['disposition']['nse_transport_disposition'],
                         'ARCHIVE_INTEGRITY_VERIFIED_ARTIFACT_CONTENT_MATCH_INDEPENDENCE_AND_TRANSPORT_UNVERIFIED')
        self.assertIn('NOT_RECOVERED', result['artifact_content_comparison']['transport_log_headers_original_retrieval'])
        for day, count in [('2024-05-30', 2707), ('2024-05-31', 2736)]:
            claim = result['artifact_content_comparison']['additional_udiff_reported_counts'][day]
            self.assertEqual(claim['reported_valid_rows'], count)
            self.assertTrue(claim['reported_valid_count_equals_verified_legacy_csv_count'])
            self.assertFalse(claim['archive_bytes_and_infy_row_independently_verified'])
            self.assertTrue(result['archive_comparisons'][day]['recovered_legacy']['extracted_csv_byte_equal_to_retained_csv'])

    def test_pit_and_complete_action_scope_remain_open(self):
        review = self.result['availability_and_coverage_review']
        self.assertFalse(review['secondary_reported_times_are_independent_historical_proof'])
        self.assertEqual(review['exchange_ex_date_publication_timestamp'], 'NOT_ESTABLISHED')
        self.assertEqual(review['conditional_reference_interval'], '(2024-05-30, 2024-05-31]')
        self.assertEqual(review['complete_action_set_for_conditional_interval'], 'NOT_ESTABLISHED')
        for key in ('additional_components', 'revisions_corrections', 'cancellations_withdrawals', 'cross_feed_duplicates'):
            self.assertEqual(review[key], 'ABSENCE_NOT_PROVEN')
        self.assertTrue(review['aggregate_not_an_extra_event'])
        self.assertFalse(self.result['artifact_content_comparison']['independent_acquisition_or_market_source_proven'])
        self.assertEqual(self.result['point_in_time_screen']['board_recommendation_2024_04_18'], 'UNKNOWN_AVAILABILITY_QUARANTINE')
        self.assertEqual(self.result['point_in_time_screen']['exchange_ex_date_2024_05_31'], 'UNKNOWN_AVAILABILITY_QUARANTINE')

    def test_conflicting_udiff_counts_fail_closed(self):
        original = audit.load_json
        def tamper(path):
            value = original(path)
            if path == audit.ROOT / 'evidence/d114/schema-validation-report.json':
                record = audit.unique_by_date(value, '2024-05-30', 'test')
                record['validRows'] -= 1
            return value
        with patch.object(audit, 'load_json', side_effect=tamper):
            with self.assertRaisesRegex(audit.AuditError, 'UDiFF reported counts disagree'):
                audit.audit()

    def test_provider_matrix_quarantines_partial_unknown_and_open_gates(self):
        matrix = self.result['provider_basis_decision_matrix']
        self.assertIn('Quarantine', matrix['PARTIAL_OR_INCOMPATIBLE_ADJUSTMENT'])
        self.assertIn('no residual adjustment without independent confirmation', matrix['PARTIAL_OR_INCOMPATIBLE_ADJUSTMENT'])
        self.assertIn('Quarantine', matrix['UNKNOWN_AMBIGUOUS_OR_MIXED'])
        self.assertIn('Full same-session OHLC', matrix['requirements'])
        self.assertIn('independently confirmed provider methodology', matrix['requirements'])
        self.assertEqual(matrix['current_2024_state'], 'UNKNOWN_NO_MATCHED_PROVIDER_OBSERVATION')
        self.assertEqual(self.result['disposition']['r2_i'], 'OPEN')
        self.assertEqual(self.result['disposition']['overall'], 'NOT_VENDOR_QUALIFIED')


if __name__ == '__main__':
    unittest.main(verbosity=2)
