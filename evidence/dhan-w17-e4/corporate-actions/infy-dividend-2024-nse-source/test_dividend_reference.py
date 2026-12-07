#!/usr/bin/env python3
"""Tests for a conditional offline vector, not a qualification test."""
import json
import unittest
from fractions import Fraction
from pathlib import Path
import dividend_reference as ref
from offline_source_audit import AuditError

HERE = Path(__file__).resolve().parent


class ReferenceTests(unittest.TestCase):
    def test_recovered_source_vector_and_boundaries(self):
        vector = ref.build_reference()
        self.assertEqual(vector['factor'], {'numerator': '27989', 'denominator': '28549'})
        self.assertEqual(vector['2024-05-30']['conditional_adjusted_ohlc_paise'],
                         {'OPEN': '1414.50', 'HIGH': '1421.41', 'LOW': '1393.67', 'CLOSE': '1399.45'})
        self.assertEqual(vector['2024-05-31']['source_and_event_only_ohlc_unchanged'],
                         {'OPEN': '1409.8', 'HIGH': '1436.75', 'LOW': '1400', 'CLOSE': '1406.9'})
        self.assertEqual(vector['2024-05-30']['volume_unchanged'], '9663150')
        self.assertEqual(vector['2024-05-31']['volume_unchanged'], '37113815')
        self.assertEqual(vector['provider_2024_basis'], 'UNKNOWN_NO_MATCHED_OBSERVATION')
        self.assertEqual(vector['pit_event_status'], 'NOT_ESTABLISHED_FOR_2024_CUTOFF')
        self.assertEqual(vector['qualification'], 'NOT_VENDOR_QUALIFIED')

    def test_rounding_half_up_and_negative_rejected(self):
        self.assertEqual(ref.paise_half_up(Fraction(1005, 1000)), '1.01')
        self.assertEqual(ref.paise_half_up(Fraction(1004, 1000)), '1.00')
        with self.assertRaisesRegex(AuditError, 'negative price'):
            ref.paise_half_up(Fraction(-1))

    def test_recorded_vector_is_reproducible(self):
        self.assertEqual(json.loads((HERE / 'INFY-DIVIDEND-REFERENCE-2026-12-07.json').read_text()),
                         ref.build_reference())


if __name__ == '__main__':
    unittest.main(verbosity=2)
