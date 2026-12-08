#!/usr/bin/env python3
"""Synthetic observations plus retained-source binding; no daemon, network or credentials."""
from copy import deepcopy
from decimal import Decimal
import importlib.util
import json
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('short_compare', Path(__file__).with_name('w17-short-window-compare.py'))
compare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(compare)

SOURCES = {
    '2025-11-27': {'open': '30.00', 'high': '33.00', 'low': '27.00', 'close': '30.00', 'volume': '100'},
    '2025-11-28': {'open': '10.00', 'high': '11.00', 'low': '9.00', 'close': '10.00', 'volume': '200'},
    '2025-12-01': {'open': '12.00', 'high': '13.00', 'low': '11.00', 'close': '12.00', 'volume': '300'},
}


def fixture():
    candles = []
    for date, stamp in zip(compare.DATES, ('2025-11-26T18:30:00.000Z', '2025-11-27T18:30:00.000Z', '2025-11-30T18:30:00.000Z')):
        row = SOURCES[date]
        candles.append({'companyId': 'EQ_THYROCARE_IN', 'interval': '1d', 'candleStart': stamp,
                        **{key: Decimal(row[key]) for key in compare.FIELDS}, 'volume': int(row['volume'])})
    return {'request': {'identity': deepcopy(compare.TARGET), 'daemonBoundBody': json.dumps(compare.DAEMON_BODY),
                        'callerFromDate': '2025-11-27', 'callerToDate': '2025-12-01', 'vendorExclusiveToDate': '2025-12-02'},
            'response': {'httpStatus': 200, 'body': {'ok': True, 'result': {
                'provenance': {'observationScope': {'companyId': 'EQ_THYROCARE_IN', 'exchangeSegment': 'NSE_EQ', 'isin': 'INE594H01019', 'interval': '1d'}},
                'candles': candles}}}}


def candles(doc):
    return doc['response']['body']['result']['candles']


class CompareTests(unittest.TestCase):
    def test_raw_pattern_is_not_qualification(self):
        result = compare.compare(fixture(), SOURCES)
        self.assertTrue(result['fullRawOhlcvMatch'])
        self.assertFalse(result['conditionalBonusOnlyPriceMatch'])
        self.assertEqual(result['status'], 'INCONCLUSIVE')
        self.assertEqual(len(result['fields']), 3)

    def test_conditional_bonus_price_pattern_does_not_assume_volume(self):
        doc = fixture()
        for k in compare.FIELDS:
            candles(doc)[0][k] /= 3
        candles(doc)[0]['volume'] = 300
        result = compare.compare(doc, SOURCES)
        self.assertTrue(result['conditionalBonusOnlyPriceMatch'])
        self.assertFalse(result['fullRawOhlcvMatch'])
        self.assertFalse(result['fields'][0]['volume']['rawMatch'])
        self.assertEqual(result['status'], 'INCONCLUSIVE')

    def test_rounding_tolerance_exact_boundary(self):
        doc = fixture()
        for k in compare.FIELDS:
            candles(doc)[0][k] /= 3
        candles(doc)[0]['open'] += Decimal('0.005')
        self.assertTrue(compare.compare(doc, SOURCES)['conditionalBonusOnlyPriceMatch'])
        candles(doc)[0]['open'] += Decimal('0.000001')
        self.assertFalse(compare.compare(doc, SOURCES)['conditionalBonusOnlyPriceMatch'])

    def test_ex_post_prices_have_no_tolerance(self):
        doc = fixture()
        candles(doc)[1]['open'] += Decimal('0.001')
        result = compare.compare(doc, SOURCES)
        self.assertFalse(result['fields'][1]['fields']['open']['rawMatch'])
        self.assertFalse(result['fields'][1]['fields']['open']['conditionalBonusPriceMatch'])

    def test_missing_duplicate_extra_and_reordered_sessions_fail(self):
        for mutate in (lambda c: c.pop(), lambda c: c.append(deepcopy(c[0])),
                       lambda c: c.__setitem__(1, deepcopy(c[0])), lambda c: c.reverse()):
            doc = fixture()
            mutate(candles(doc))
            result = compare.compare(doc, SOURCES)
            self.assertEqual(result['status'], 'INCONCLUSIVE')
            self.assertTrue(result['errors'])
            self.assertEqual(result['fields'], [])

    def test_identity_window_scope_and_force_refresh_guard(self):
        for mutate in (
            lambda d: d['request']['identity'].__setitem__('isin', 'OTHER'),
            lambda d: d['request'].__setitem__('vendorExclusiveToDate', '2025-12-01'),
            lambda d: d['response']['body']['result']['provenance']['observationScope'].__setitem__('companyId', 'OTHER'),
            lambda d: d['request'].__setitem__('daemonBoundBody', json.dumps({**compare.DAEMON_BODY, 'forceRefresh': 1})),
            lambda d: d['response'].__setitem__('httpStatus', 401),
        ):
            doc = fixture()
            mutate(doc)
            self.assertTrue(compare.compare(doc, SOURCES)['errors'])

    def test_malformed_numbers_and_naive_timestamp_fail(self):
        for mutate in (lambda c: c[0].__setitem__('open', '30.00'),
                       lambda c: c[0].__setitem__('volume', True),
                       lambda c: c[0].__setitem__('high', Decimal('NaN')),
                       lambda c: c[0].__setitem__('candleStart', '2025-11-27T00:00:00')):
            doc = fixture()
            mutate(candles(doc))
            self.assertTrue(compare.compare(doc, SOURCES)['errors'])

    def test_strict_json_rejects_duplicate_and_nonfinite(self):
        for payload in ('{"x": 1, "x": 2}', '{"x":NaN}'):
            with self.assertRaises(ValueError):
                compare.strict_json(payload)

    def test_source_binding_verifies_real_retained_exchange_bytes(self):
        rows = compare.verified_sources()
        self.assertEqual(list(rows), list(compare.DATES))
        self.assertEqual(rows['2025-11-28']['close'], '495.70')


if __name__ == '__main__':
    unittest.main()
