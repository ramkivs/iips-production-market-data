/**
 * W-17 E4 — the D01 freshness projection shape the capture preflight consumes.
 *
 * WHY THIS FILE EXISTS
 *
 * `Test-W17E4-DaemonCaptureConfig.ps1` runs under `Set-StrictMode -Version Latest`, so
 * touching a property that is absent from a deserialized JSON object is a TERMINATING
 * error rather than `$null`.
 *
 * `FreshnessStatus` is a conditional-shape contract. `dhan_freshness_status.ts:92` spreads
 *
 *     calendarVersion, calendarIssue, ageBasis, sessionState
 *
 * ONLY when a freshness evaluation actually ran. On a cold quote cache there is no entry to
 * evaluate, so `calendarAssessment` is `NOT_EVALUATED` and those keys are ABSENT from the
 * serialized JSON. The first real `-ExistingCapture` run read `$fresh.calendarVersion`
 * directly and the property-not-found error terminated the read, which the preflight then
 * reported as "the D01 freshness read could not be completed".
 *
 * These tests pin the real shape so a future change to the projection cannot silently
 * reintroduce that failure, and so the three distinct calendar facts stay separate:
 *
 *   (1) a calendar is ATTACHED to the D01 path        -> calendarMode
 *   (2) the calendar SNAPSHOT IDENTITY                -> calendarVersion, only after an eval
 *   (3) COVERAGE of 2026-11-26 / 2026-11-27           -> NOT exposed by this projection at all
 *
 * (1) must never be read as establishing (2) or (3).
 */

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { freshnessStatus } from '../src/providers/dhan/dhan_freshness_status.js';
import { parseTradingCalendar } from '../src/quality/trading_calendar.js';
import type { CacheLookup } from '../src/providers/dhan/dhan_operational_controls.js';

/** Fields that are emitted only when a freshness evaluation ran. */
const CONDITIONAL_FIELDS = ['calendarVersion', 'calendarIssue', 'ageBasis', 'sessionState'] as const;

/** Fields the preflight depends on. If any disappears the gate breaks. */
const REQUIRED_FIELDS = ['calendarMode', 'calendarAssessment', 'cacheState', 'verdict'] as const;

const UNKNOWN_REFRESH = { outcome: 'UNKNOWN', lastFailure: null } as const;
const EVALUATED_AT = '2026-12-03T08:11:00.000Z';

function loadCalendar(version: string) {
  const raw = JSON.parse(
    readFileSync(resolve(`calendars/ipd-equity-2026.${version}.json`), 'utf8')
  );
  return parseTradingCalendar(raw);
}

function sessionContext(calendar: ReturnType<typeof loadCalendar>) {
  return { kind: 'QUOTE' as const, calendar, exchange: 'NSE' as const };
}

/** Round-trip through JSON exactly as `ConvertFrom-Json` would consume it. */
function serialized(status: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(status)) as Record<string, unknown>;
}

describe('W-17 E4 — D01 freshness projection shape (preflight contract)', () => {
  it('cold cache: a calendar is attached, but no evaluation runs and no snapshot identity is exposed', () => {
    const calendar = loadCalendar('v2026-12-01.5');
    const status = freshnessStatus(
      'D01_QUOTES',
      { state: 'MISS' } as CacheLookup<never>,
      EVALUATED_AT,
      UNKNOWN_REFRESH,
      sessionContext(calendar)
    );
    const json = serialized(status);

    // (1) Calendar attached — the ONLY fact the preflight gate establishes.
    assert.equal(json.calendarMode, 'SESSION_CALENDAR_CONFIGURED');
    assert.equal(json.calendarAssessment, 'NOT_EVALUATED');
    assert.equal(json.cacheState, 'MISS');

    // (2) Snapshot identity is NOT exposed on this path.
    assert.equal(
      'calendarVersion' in json,
      false,
      'calendarVersion must be absent when no evaluation ran; the preflight must probe it'
    );

    // Every field the preflight needs is present.
    for (const field of REQUIRED_FIELDS) {
      assert.equal(field in json, true, `required field missing from projection: ${field}`);
    }
  });

  it('cold cache: reading an absent optional field is what broke the preflight, so pin the absence', () => {
    const calendar = loadCalendar('v2026-12-01.5');
    const json = serialized(
      freshnessStatus(
        'D01_QUOTES',
        { state: 'MISS' } as CacheLookup<never>,
        EVALUATED_AT,
        UNKNOWN_REFRESH,
        sessionContext(calendar)
      )
    );

    // Under PowerShell StrictMode these accesses would TERMINATE. In JS they are undefined,
    // which is why this contract must be asserted here rather than left to the .ps1.
    for (const field of CONDITIONAL_FIELDS) {
      assert.equal(
        json[field],
        undefined,
        `conditional field ${field} must be absent on a cold cache (it is only spread when an evaluation ran)`
      );
    }
  });

  it('no calendar attached: LEGACY_ELAPSED_UNQUALIFIED — the gate must FAIL on this', () => {
    const json = serialized(
      freshnessStatus(
        'D01_QUOTES',
        { state: 'MISS' } as CacheLookup<never>,
        EVALUATED_AT,
        UNKNOWN_REFRESH,
        undefined
      )
    );
    assert.equal(json.calendarMode, 'LEGACY_ELAPSED_UNQUALIFIED');
  });

  it('D02 stays NOT_APPLICABLE without a retained observation — which is why the gate moved to D01', () => {
    const json = serialized(
      freshnessStatus('D02_OHLCV', null, EVALUATED_AT, UNKNOWN_REFRESH, undefined)
    );
    assert.equal(json.calendarMode, 'NOT_APPLICABLE');
    assert.equal(json.calendarAssessment, 'NOT_EVALUATED');
  });

  it('(1) is not (2): two different snapshots produce an identical D01 mode', () => {
    // .3 covers to 2026-11-26; .5 covers to 2026-12-04. The projection cannot tell them apart.
    const cold = { state: 'MISS' } as CacheLookup<never>;
    const v3 = serialized(
      freshnessStatus('D01_QUOTES', cold, EVALUATED_AT, UNKNOWN_REFRESH, sessionContext(loadCalendar('v2026-11-26.3')))
    );
    const v5 = serialized(
      freshnessStatus('D01_QUOTES', cold, EVALUATED_AT, UNKNOWN_REFRESH, sessionContext(loadCalendar('v2026-12-01.5')))
    );

    assert.equal(v3.calendarMode, 'SESSION_CALENDAR_CONFIGURED');
    assert.equal(v5.calendarMode, 'SESSION_CALENDAR_CONFIGURED');
    assert.equal(
      v3.calendarMode,
      v5.calendarMode,
      'SESSION_CALENDAR_CONFIGURED must never be read as snapshot identity or coverage'
    );
  });

  it('coverage of the attempt-3 window is not exposed by this projection at all', () => {
    const calendar = loadCalendar('v2026-12-01.5');
    const json = serialized(
      freshnessStatus(
        'D01_QUOTES',
        { state: 'MISS' } as CacheLookup<never>,
        EVALUATED_AT,
        UNKNOWN_REFRESH,
        sessionContext(calendar)
      )
    );
    // No field names, mentions or encodes a covered date range.
    const surface = JSON.stringify(json);
    for (const date of ['2026-11-26', '2026-11-27', '2026-12-04']) {
      assert.equal(
        surface.includes(date),
        false,
        `coverage date ${date} must not leak into the freshness projection`
      );
    }
  });
});
