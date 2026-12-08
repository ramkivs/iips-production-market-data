#!/usr/bin/env python3
"""Reconcile retained W-17 INFY source claims offline; never execute a request.

A successful exit verifies internal checks, NOT source transport, a complete action
history, provider basis, or a qualification gate. JSON is stable for
identical retained inputs; the date/time of this audit is deliberately not invented.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import sys
from decimal import Decimal
from datetime import date as calendar_date, datetime, timedelta, timezone
from fractions import Fraction
from pathlib import Path
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
LEGACY = ROOT / 'evidence/d114-legacy'
CAPTURE = ROOT / 'evidence/dhan-w17-e4/observations/raw-exchanges/raw-exchange-9c561e7f-f8c9-4c67-b5ce-e31e49670efb-e2.json'
CORROBORATION = ROOT / 'evidence/dhan-w17-e4/nse-post-session-corroboration-2026-12-03.json'
IDENTITY = ROOT / 'evidence/dhan-w17-e4/target-identity.json'


class AuditError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise AuditError(message)


def digest(payload):
    return hashlib.sha256(payload).hexdigest()


def load_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def unique_by_date(records, date, label):
    matches = [record for record in records if record.get('date') == date]
    require(len(matches) == 1, f'{label} {date}: expected one record, found {len(matches)}')
    return matches[0]


def pit_fact_screen(occurrence_date, proven_available_date, cutoff_date):
    """Conservative date-only evidence screen, not a D04 status or a timestamp proof."""
    def parse(value):
        parsed = calendar_date.fromisoformat(value)
        require(parsed.isoformat() == value, 'date must be canonical ISO format')
        return parsed
    cutoff = parse(cutoff_date)
    occurrence = parse(occurrence_date)
    available = parse(proven_available_date) if proven_available_date is not None else None
    if occurrence > cutoff:
        return 'EXCLUDED_OCCURRENCE_AFTER_CUTOFF'
    if available is None:
        return 'UNKNOWN_AVAILABILITY_QUARANTINE'
    if available > cutoff:
        return 'EXCLUDED_AVAILABILITY_AFTER_CUTOFF'
    if occurrence == cutoff or available == cutoff:
        return 'UNKNOWN_INTRADAY_BOUNDARY_QUARANTINE'
    return 'POTENTIALLY_USABLE_SUBJECT_TO_SOURCE_AND_STATUS_VALIDATION'


def inspect_archive(path, csv_path, expected_name, expected_date):
    archive = path.read_bytes()
    with ZipFile(io.BytesIO(archive)) as z:
        require(z.testzip() is None, f'{path.name}: CRC failure')
        infos = z.infolist()
        require(len(infos) == 1 and infos[0].filename == expected_name, f'{path.name}: unexpected members')
        info = infos[0]
        body = z.read(info)
        require(body == csv_path.read_bytes(), f'{path.name}: extracted CSV differs from retained CSV')
        meta = {
            'member': info.filename,
            'crc32': f'{info.CRC:08x}',
            'compression_method': info.compress_type,
            'compressed_bytes': info.compress_size,
            'uncompressed_bytes': info.file_size,
            'zip_member_dos_datetime_unzoned': list(info.date_time),
        }
    reader = csv.DictReader(io.StringIO(body.decode('utf-8-sig'), newline=''))
    rows = list(reader)
    targets = [r for r in rows if r.get('SYMBOL') == 'INFY' and r.get('SERIES') == 'EQ'
               and r.get('TIMESTAMP') == expected_date]
    require(len(targets) == 1, f'{path.name}: expected one INFY/EQ/date row, found {len(targets)}')
    row = targets[0]
    require(row.get('ISIN') == 'INE009A01021', f'{path.name}: target ISIN differs')
    return {
        'zip_bytes': len(archive), 'zip_sha256': digest(archive),
        'csv_bytes': len(body), 'csv_sha256': digest(body), 'zip_metadata': meta,
        'row_count': len(rows), 'headers': reader.fieldnames,
        'target_row': {k: row[k] for k in ('SYMBOL', 'SERIES', 'ISIN', 'TIMESTAMP', 'OPEN', 'HIGH', 'LOW', 'CLOSE', 'PREVCLOSE', 'TOTTRDQTY')},
        # Include every CSV column, including the trailing empty header, for future comparison.
        'complete_target_row': row,
    }


def reconcile_recovered_archive(legacy_path, current_path, csv_path, name, date, reported_sha):
    """Verify recovered bytes and compare ZIP bytes, metadata and complete CSV payload."""
    recovered = inspect_archive(legacy_path, csv_path, name, date)
    require(recovered['zip_sha256'] == reported_sha, f'{date}: recovered ZIP does not match legacy digest')
    original = legacy_path.read_bytes()
    current = current_path.read_bytes()
    with ZipFile(io.BytesIO(original)) as old_zip, ZipFile(io.BytesIO(current)) as new_zip:
        old_info = old_zip.infolist()[0]
        new_info = new_zip.infolist()[0]
        # DOS time is two bytes at offset 10 in a local header, 12 in a central header.
        offsets = {old_info.header_offset + 10, old_info.header_offset + 11,
                   old_zip.start_dir + 12, old_zip.start_dir + 13}
        same_layout = (old_info.header_offset == new_info.header_offset and
                       old_zip.start_dir == new_zip.start_dir and len(original) == len(current))
    differences = [i for i, (a, b) in enumerate(zip(original, current)) if a != b]
    differences.extend(range(min(len(original), len(current)), max(len(original), len(current))))
    timestamp_only = same_layout and bool(differences) and set(differences).issubset(offsets)
    return {
        'archive_path': str(legacy_path.relative_to(ROOT)) if legacy_path.is_relative_to(ROOT) else legacy_path.name,
        'archive': recovered,
        'recomputed_digest_matches_legacy_reports': True,
        'extracted_csv_byte_equal_to_retained_csv': True,
        'zip_byte_equal_to_retained_zip': original == current,
        'zip_differing_byte_count': len(differences),
        'zip_differing_byte_offsets_first_16': differences[:16],
        'differences_only_at_local_and_central_dos_time_fields': timestamp_only,
        'causal_origin_of_zip_difference': 'NOT_ESTABLISHED',
    }


def audit():
    manifests = {n: load_json(LEGACY / n) for n in (
        'historical-acquisition-manifest.json', 'sha256-manifest.json',
        'archive-integrity-report.json', 'schema-validation-report.json')}
    published = {}
    for day in ('30', '31'):
        date = f'2024-05-{day}'
        name = f'cm{day}MAY2024bhav.csv'
        acquired = manifests['historical-acquisition-manifest.json']['records'][date]
        sha = manifests['sha256-manifest.json'][date]
        integrity = unique_by_date(manifests['archive-integrity-report.json'], date, 'integrity')
        schema = unique_by_date(manifests['schema-validation-report.json'], date, 'schema')
        claims = [acquired['sha256Hex'], sha['sha256'], integrity['sha256Hex']]
        require(len(set(claims)) == 1, f'{date}: legacy reports disagree on ZIP digest')
        require(all(r['localFilename'] == name + '.zip' for r in (acquired, integrity, schema))
                and sha['filename'] == name + '.zip', f'{date}: legacy filename disagreement')
        result = inspect_archive(HERE / (name + '.zip'), HERE / name, name, f'{day}-MAY-2024')
        require(acquired['fileSizeBytes'] == sha['bytes'] == integrity['fileSizeBytes'] == result['zip_bytes'],
                f'{date}: archive size disagreement')
        require(acquired['recordCount'] == schema['totalRows'] == result['row_count'],
                f'{date}: row count disagreement')
        require(set(schema['discoveredHeaders']).issubset(set(result['headers'])),
                f'{date}: current file lacks a legacy reported required header')
        require(acquired['status'] == sha['status'] == 'ACQUIRED_VALID' and acquired['httpStatusCode'] == 200
                and acquired['zipValidity'] and acquired['csvValidity'] and acquired['schemaValidity']
                and integrity['zipValid'] and integrity['csvExtracted'] and schema['schemaValid']
                and acquired['validRecordCount'] == acquired['recordCount'] == schema['validRows']
                and acquired['invalidRecordCount'] == schema['invalidRows'] == 0,
                f'{date}: expected legacy report claims differ')
        recovered = reconcile_recovered_archive(HERE / 'legacy-d114-original' / (name + '.zip'),
                                                HERE / (name + '.zip'), HERE / name, name,
                                                f'{day}-MAY-2024', claims[0])
        require(recovered['archive']['row_count'] == result['row_count'], f'{date}: recovered row count differs')
        require(recovered['differences_only_at_local_and_central_dos_time_fields'],
                f'{date}: ZIP difference is not confined to DOS time fields')
        result['recovered_legacy'] = recovered
        result['legacy_reported_zip_sha256'] = claims[0]
        result['legacy_reported_http_status'] = acquired['httpStatusCode']
        result['legacy_reported_evaluated_at'] = acquired['evaluatedAt']
        result['legacy_reported_url'] = acquired['acquisitionUrl']
        result['legacy_evaluated_at_interpretation'] = 'RECORD_EVALUATION_NOT_PROVEN_RETRIEVAL_INSTANT'
        result['legacy_reported_http_status_interpretation'] = 'REPORT_CLAIM_NOT_RECOVERED_TRANSPORT_LOG'
        result['legacy_reported_row_count'] = acquired['recordCount']
        result['legacy_reported_valid_rows'] = acquired['validRecordCount']
        result['legacy_reported_invalid_rows'] = acquired['invalidRecordCount']
        result['legacy_reported_validation'] = {'zip': acquired['zipValidity'],
                                                 'csv': acquired['csvValidity'],
                                                 'schema': acquired['schemaValidity']}
        result['digest_matches_legacy_claim'] = result['zip_sha256'] == claims[0]
        result['legacy_archive_bytes_compared_by_this_audit'] = True
        published[date] = result
    # A separate retained UDiFF handoff reports these dates, but its ZIPs/rows are not retained.
    # Compare reported counts only; related reports do not prove independent source origin or OHLC.
    udiff_dir = ROOT / 'evidence/d114'
    udiff_files = ('historical-acquisition-manifest.json', 'sha256-manifest.json',
                   'archive-integrity-report.json', 'schema-validation-report.json')
    udiff = {name: load_json(udiff_dir / name) for name in udiff_files}
    udiff_claims = {}
    for day in ('30', '31'):
        date = f'2024-05-{day}'
        filename = f'BhavCopy_NSE_CM_0_0_0_202405{day}_F_0000.csv.zip'
        entry = udiff['historical-acquisition-manifest.json']['records'][date]
        hashed = udiff['sha256-manifest.json'][date]
        integrity = unique_by_date(udiff['archive-integrity-report.json'], date, 'UDiFF integrity')
        schema = unique_by_date(udiff['schema-validation-report.json'], date, 'UDiFF schema')
        require(all(r['localFilename'] == filename for r in (entry, integrity, schema))
                and hashed['filename'] == filename, f'{date}: UDiFF filename disagreement')
        require(entry['sha256Hex'] == hashed['sha256'] == integrity['sha256Hex'] and
                entry['fileSizeBytes'] == hashed['bytes'] == integrity['fileSizeBytes'],
                f'{date}: UDiFF reports disagree on hash or size')
        require(entry['recordCount'] == entry['validRecordCount'] == schema['totalRows'] ==
                schema['validRows'] == published[date]['row_count'] and
                entry['invalidRecordCount'] == schema['invalidRows'] == 0,
                f'{date}: UDiFF reported counts disagree')
        require(entry['status'] == hashed['status'] == 'ACQUIRED_VALID' and entry['httpStatusCode'] == 200
                and entry['zipValidity'] and entry['csvValidity'] and entry['schemaValidity']
                and integrity['zipValid'] and integrity['csvExtracted'] and schema['schemaValid'],
                f'{date}: UDiFF reported validation differs')
        udiff_claims[date] = {
            'reported_filename': filename, 'reported_url': entry['acquisitionUrl'],
            'reported_bytes': entry['fileSizeBytes'], 'reported_sha256': entry['sha256Hex'],
            'reported_http_status': entry['httpStatusCode'], 'reported_evaluated_at': entry['evaluatedAt'],
            'reported_valid_rows': schema['validRows'], 'reported_invalid_rows': schema['invalidRows'],
            'reported_valid_count_equals_verified_legacy_csv_count': True,
            'archive_bytes_and_infy_row_independently_verified': False,
        }
    before = published['2024-05-30']['target_row']
    after = published['2024-05-31']['target_row']
    require(Decimal(after['PREVCLOSE']) == Decimal(before['CLOSE']), 'ex-date PREVCLOSE differs from cum-close')
    events = load_json(HERE / 'nse-corporate-action-page-fetch-transcription.json')
    require(isinstance(events, list) and len(events) == 1, 'unexpected transcribed event count')
    event = events[0]
    for key, value in {'symbol': 'INFY', 'series': 'EQ', 'isin': 'INE009A01021',
                       'exDate': '31-May-2024', 'recDate': '31-May-2024'}.items():
        require(event.get(key) == value, f'transcribed event {key} differs')
    require('Special Dividend - Rs 8 Per Share' in event.get('subject', '') and
            'Dividend - Rs 20 Per Share' in event.get('subject', ''), 'transcribed dividend components differ')
    excerpts = (HERE / 'official-source-excerpts.md').read_text(encoding='utf-8')
    require('final dividend of ₹20/- per equity share' in excerpts and
            'special dividend of ₹8/- per equity share' in excerpts and
            'May 31, 2024' in excerpts and 'June 26, 2024' in excerpts,
            'issuer excerpt lacks required component, date, or approval references')
    components = [
        {'kind': 'FINAL', 'inr_per_share': '20.00', 'ex_date': '2024-05-31', 'record_date': '2024-05-31'},
        {'kind': 'SPECIAL', 'inr_per_share': '8.00', 'ex_date': '2024-05-31', 'record_date': '2024-05-31'},
    ]
    close = Fraction(before['CLOSE']); distribution = sum(Fraction(c['inr_per_share']) for c in components)
    factor = (close - distribution) / close
    require(factor == Fraction(27989, 28549), 'reference factor differs')
    capture = load_json(CAPTURE)
    request = capture['request']; response = capture['response']
    require(digest(request['body'].encode('utf-8')) == request['bodySha256'], 'capture request text hash mismatch')
    require(digest(response['bodyText'].encode('utf-8')) == response['bodySha256'], 'capture response text hash mismatch')
    request_body = json.loads(request['body'])
    require(request_body.get('fromDate') == '2026-11-26' and request_body.get('toDate') == '2026-11-28',
            'retained provider capture window differs')
    identity = load_json(IDENTITY)['target']
    require(request_body.get('securityId') == identity['dhanSecurityId'] and
            request_body.get('exchangeSegment') == identity['exchangeSegment'] == 'NSE_EQ' and
            identity['isin'] == 'INE009A01021' and identity['series'] == 'EQ' and
            capture['outcome'] == 'RESPONSE_RECEIVED' and response['httpStatus'] == 200,
            'retained provider capture scope or status differs')
    # Same-session comparison to a prior NSE ROW TRANSCRIPTION, not the unavailable full file.
    provider = json.loads(response['bodyText'], parse_float=Decimal, parse_int=Decimal)
    prior = load_json(CORROBORATION)
    require(all(len(provider[k]) == 2 for k in ('timestamp', 'open', 'high', 'low', 'close', 'volume')),
            'provider response does not contain two complete candles')
    comparisons = []
    for i, (date, row_date) in enumerate((('2026-11-26', '26-Nov-2026'), ('2026-11-27', '27-Nov-2026'))):
        day = unique_by_date([dict(item, date=item['istTradingDate']) for item in prior['dates']], date, 'prior row')
        row = next(csv.reader([day['matchedRow']], skipinitialspace=True))
        require(len(row) > 10 and row[0] == 'INFY' and row[1] == 'EQ' and row[2] == row_date,
                f'{date}: prior row identity differs')
        stamp = provider['timestamp'][i]
        require(stamp > 0 and stamp == int(stamp), f'{date}: invalid provider timestamp')
        local_date = datetime.fromtimestamp(int(stamp), timezone.utc) + timedelta(hours=5, minutes=30)
        require(local_date.date().isoformat() == date, f'{date}: provider session date differs')
        indexes = {'open': 4, 'high': 5, 'low': 6, 'close': 8, 'volume': 10}
        require(all(Decimal(provider[field][i]) == Decimal(row[index]) for field, index in indexes.items()),
                f'{date}: provider/secondary exchange row field mismatch')
        comparisons.append({'date': date, 'fields_equal_to_prior_row_transcription': list(indexes),
                            'original_exchange_file_retained': False})
    inputs = [LEGACY / n for n in manifests] + [udiff_dir / n for n in udiff_files] + [
        HERE / 'nse-corporate-action-page-fetch-transcription.json', HERE / 'official-source-excerpts.md',
        HERE / 'EVENT-SOURCE-RECHECK-2026-12-07.md', IDENTITY, CORROBORATION, CAPTURE,
        ROOT / 'run-d114-legacy-acquisition.ps1']
    return {
        'record_id': 'W17-INFY-2024-OFFLINE-SOURCE-AUDIT-V1',
        'purpose': 'Offline ZIP and CSV comparison; not proof of exchange transport, action completeness, provider basis or qualification.',
        'input_files_sha256': {str(p.relative_to(ROOT)): digest(p.read_bytes()) for p in inputs},
        'archive_comparisons': published,
        'artifact_content_comparison': {
            'scope': 'Local comparison of separately published retained artifacts: full CSV bytes match; independent acquisition, exchange publisher and transport are NOT established.',
            'independent_acquisition_or_market_source_proven': False,
            'legacy_reported_publisher': 'NSE_ARCHIVE_URL_AND_HTTP_200_REPORT_CLAIM_ONLY',
            'replacement_original_publisher_and_acquisition': 'NOT_ESTABLISHED',
            'donor_repository_commit': '35babfcc1eea75af8625114cbab8207abbd473bd',
            'recovered_repository_commit': '6aa744488f70539c29568d6c87f410e9ab301392',
            'additional_udiff_reported_counts': udiff_claims,
            'udiff_limit': 'Reported counts match verified legacy CSV counts only; UDiFF archives and INFY OHLCV are not independently verified.',
            'transport_log_headers_original_retrieval': 'NOT_RECOVERED',
        },
        'legacy_report_independence': 'Related reports agree; recovered ZIP bytes have now been independently rehashed against their claims, not against original HTTP transport.',
        'action_transcription': {
            'record_count': len(events), 'symbol': event['symbol'], 'series': event['series'],
            'isin': event['isin'], 'ex_date': event['exDate'], 'record_date': event['recDate'],
            'subject': event['subject'], 'broadcast_date': event.get('caBroadcastDate'),
            'classification': 'RENDERED_SECONDARY_TRANSCRIPTION_NOT_RAW_HTTP',
            'original_response_bytes_status_headers': 'NOT_RETAINED',
            'components': components, 'aggregate_inr_per_share': '28.00',
            'issuer_basis': 'BOARD_OUTCOME_RECOMMENDATION_AND_RECORD_DATE_RETAINED_AS_EXCERPT',
            'exchange_basis': 'NSE_RENDERED_API_TRANSCRIPTION_NOT_RAW_HTTP',
            'action_history_completeness': 'NOT_ESTABLISHED',
            'point_in_time_availability': 'NOT_ESTABLISHED_FOR_2024',
        },
        'point_in_time_screen': {
            'cutoff_date': '2024-06-15', 'boundary_precision': 'DATE_ONLY_NO_INTRADAY_OR_TIMEZONE_INFERRED',
            'screen_purpose': 'Conservative evidence-preparation filter, not D04 status or production enforcement.',
            'board_recommendation_2024_04_18': pit_fact_screen('2024-04-18', None, '2024-06-15'),
            'exchange_ex_date_2024_05_31': pit_fact_screen('2024-05-31', None, '2024-06-15'),
            'agm_approval_2024_06_26': pit_fact_screen('2024-06-26', None, '2024-06-15'),
            'agm_approval_rule': 'Retrospective 18 July evidence must not leak into a 15 June decision.',
            'reported_meeting_end_ist': '2024-04-18 16:25',
            'meeting_end_is_publication_time': False,
            'secondary_reported_publication_times_conflict': {
                'search_snippet': '2024-04-18 16:52 IST',
                'page_render': '2024-04-19 02:22 IST',
                'independently_verified': False,
                'source': 'EVENT-SOURCE-RECHECK-2026-12-07.md',
            },
            'effective_status': 'NOT_ESTABLISHED',
        },
        'availability_and_coverage_review': {
            'review_document': 'INFY-PIT-COVERAGE-AND-INDEPENDENCE-REVIEW-2026-12-07.md',
            'secondary_reported_times_are_independent_historical_proof': False,
            'board_end_ist_event_not_publication': '2024-04-18 16:25',
            'zee_reported_published_local_time_zone_unspecified': '2024-04-18 16:56',
            'zee_reported_updated_local_time_zone_unspecified': '2024-04-18 17:28',
            'et_now_reported_updated_ist': '2024-05-23 07:31',
            'bse_issuer_letter_reported_signature_not_publication': '2024-06-03 15:06:37 +05:30',
            'agm_approval_event_date': '2024-06-26',
            'voting_report_date_not_verified_publication': '2024-06-27',
            'exchange_ex_date_publication_timestamp': 'NOT_ESTABLISHED',
            'original_2024_publication_bytes_and_timestamp': 'NOT_RETAINED_OR_INDEPENDENTLY_VERIFIED',
            'conditional_reference_interval': '(2024-05-30, 2024-05-31]',
            'broader_requested_window_and_endpoint': 'NOT_SPECIFIED',
            'complete_action_set_for_conditional_interval': 'NOT_ESTABLISHED',
            'additional_components': 'ABSENCE_NOT_PROVEN',
            'revisions_corrections': 'ABSENCE_NOT_PROVEN',
            'cancellations_withdrawals': 'ABSENCE_NOT_PROVEN',
            'cross_feed_duplicates': 'ABSENCE_NOT_PROVEN',
            'event_conflict': 'ET_NOW_INTERIM_LABEL_VS_ISSUER_SPECIAL_NOT_ADJUDICATED',
            'aggregate_not_an_extra_event': True,
        },
        'provider_basis_decision_matrix': {
            'RAW_VERIFIED': 'May be adjusted once only after all proof and authorization; otherwise quarantine.',
            'FULLY_ADJUSTED_VERIFIED_MATCHING_TARGET': 'Pass through with lineage; do not reapply.',
            'PARTIAL_OR_INCOMPATIBLE_ADJUSTMENT': 'Quarantine; no residual adjustment without independent confirmation and an approved safe method.',
            'UNKNOWN_AMBIGUOUS_OR_MIXED': 'Quarantine; no inference from label or a single close.',
            'requirements': 'Full same-session OHLC comparison, volume policy, identity/date scope, action-set completeness, independently confirmed provider methodology and non-overlapping predeclared tolerance.',
            'current_2024_state': 'UNKNOWN_NO_MATCHED_PROVIDER_OBSERVATION',
        },
        'reference_calculation': {
            'previous_close_text': before['CLOSE'], 'combined_distribution_inr': '28.00',
            'factor_numerator': str(factor.numerator), 'factor_denominator': str(factor.denominator),
            'qualification': 'CONDITIONAL_REFERENCE_NOT_A_DHAN_OBSERVATION',
        },
        'retained_provider_capture': {
            'requested_from': request_body['fromDate'], 'requested_to_exclusive': request_body['toDate'],
            'http_status': response['httpStatus'], 'request_and_response_utf8_text_hashes': 'VERIFIED',
            'wire_byte_identity': 'NOT_ESTABLISHED_BY_TEXT_HASH',
            'same_session_secondary_row_comparisons': comparisons,
            'comparison_limit': 'Two 2026 rows are transcriptions, not retained original exchange files; equality does not classify the 2024 basis.',
            'supports_2024_basis': False,
        },
        'disposition': {
            'legacy_zip_discrepancy': 'ZIP_BYTES_DIFFER_ONLY_IN_DOS_TIME_FIELDS_CSV_BYTES_EQUAL_FOR_BOTH_SESSIONS',
            'nse_transport_disposition': 'ARCHIVE_INTEGRITY_VERIFIED_ARTIFACT_CONTENT_MATCH_INDEPENDENCE_AND_TRANSPORT_UNVERIFIED',
            'legacy_transport_provenance': 'OPEN_REPORTED_HTTP_NOT_INDEPENDENTLY_VERIFIED',
            'api_original_response': 'OPEN_ORIGINAL_BYTES_AND_HTTP_METADATA_UNAVAILABLE',
            'infy_2024_provider_basis': 'UNKNOWN_NO_MATCHED_PROVIDER_OBSERVATION',
            'r2_i': 'OPEN', 'overall': 'NOT_VENDOR_QUALIFIED',
        },
    }


def main():
    try:
        print(json.dumps(audit(), indent=2, sort_keys=True, ensure_ascii=False))
    except (AuditError, OSError, ValueError, KeyError, IndexError) as exc:
        print(f'OFFLINE AUDIT FAILED: {type(exc).__name__}: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
