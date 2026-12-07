#!/usr/bin/env python3
"""Conditional offline arithmetic vector, not a D02 implementation or provider observation."""
import json
from fractions import Fraction
from offline_source_audit import audit, require


def paise_half_up(value):
    """Nonnegative rational rupees to a paise-formatted string, no float rounding."""
    require(value >= 0, 'negative price unsupported by reference')
    scaled = value * 100
    paise = (2 * scaled.numerator + scaled.denominator) // (2 * scaled.denominator)
    return f'{paise // 100}.{paise % 100:02d}'


def build_reference():
    checked = audit()
    prior = checked['archive_comparisons']['2024-05-30']['recovered_legacy']['archive']['target_row']
    ex = checked['archive_comparisons']['2024-05-31']['recovered_legacy']['archive']['target_row']
    p = Fraction(prior['CLOSE'])
    d = Fraction(28)
    require(p > d > 0, 'invalid reference distribution or previous close')
    f = (p - d) / p
    prior_adjusted = {field: paise_half_up(Fraction(prior[field]) * f)
                      for field in ('OPEN', 'HIGH', 'LOW', 'CLOSE')}
    return {
        'record_id': 'W17-INFY-2024-CONDITIONAL-REFERENCE-V1',
        'classification': 'RETROSPECTIVE_CONDITIONAL_ARITHMETIC_NOT_PROVIDER_OBSERVATION_OR_D02_EXECUTION',
        'listing': {'exchange': 'NSE', 'series': 'EQ', 'isin': 'INE009A01021'},
        'assumptions': ['isolated INR 20 final plus INR 8 special distribution',
                        'target endpoint 2024-05-31', 'no other applicable actions',
                        'raw exchange inputs, not classified provider inputs',
                        'cash-dividend price adjustment with unchanged share volume'],
        'previous_close': prior['CLOSE'], 'distribution_inr': '28.00',
        'factor': {'numerator': str(f.numerator), 'denominator': str(f.denominator)},
        'rounding': 'exact rational then nearest paise, half up',
        '2024-05-30': {'source_ohlc': {k: prior[k] for k in ('OPEN', 'HIGH', 'LOW', 'CLOSE')},
                       'conditional_adjusted_ohlc_paise': prior_adjusted,
                       'volume_unchanged': prior['TOTTRDQTY']},
        '2024-05-31': {'source_and_event_only_ohlc_unchanged': {k: ex[k] for k in ('OPEN', 'HIGH', 'LOW', 'CLOSE')},
                       'volume_unchanged': ex['TOTTRDQTY']},
        'provider_2024_basis': 'UNKNOWN_NO_MATCHED_OBSERVATION',
        'pit_event_status': 'NOT_ESTABLISHED_FOR_2024_CUTOFF',
        'qualification': 'NOT_VENDOR_QUALIFIED',
    }


if __name__ == '__main__':
    print(json.dumps(build_reference(), indent=2, sort_keys=True))
