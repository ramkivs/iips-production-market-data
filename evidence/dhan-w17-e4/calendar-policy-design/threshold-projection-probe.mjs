#!/usr/bin/env node
// Synthetic offline probe of the EXISTING cache and status projection. No service, daemon or provider.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = resolve(process.argv[2] ?? 'dist');
const load = p => import(pathToFileURL(resolve(dir, p)).href);
const { parseTradingCalendar } = await load('src/quality/trading_calendar.js');
const { DhanBoundedCache } = await load('src/providers/dhan/dhan_operational_controls.js');
const { freshnessStatus } = await load('src/providers/dhan/dhan_freshness_status.js');
const { DEFAULT_FRESHNESS_CONFIG } = await load('src/quality/freshness_evaluator.js');
const bytes = readFileSync('evidence/dhan-w17-e4/calendar-proposal-2026-12-07/proposed-equity-calendar.json');
assert.equal(createHash('sha256').update(bytes).digest('hex'), '9f2b20704a5f6f67c9f5eb4ffd028c68a6d04e67a23a41e5ccb940c07004ccf7');
const calendar = parseTradingCalendar(JSON.parse(bytes));
const asOf = '2026-12-08T12:00:00+05:30';
const at = '2026-12-08T12:21:00+05:30';
for (const exchange of ['NSE', 'BSE']) {
  const cache = new DhanBoundedCache(2);
  cache.setTradingCalendar(calendar);
  cache.set('synthetic', { provenance: { asOf }, payload: { exchange } });
  const lookup = cache.peek('synthetic', at);
  const context = { kind: 'QUOTE', calendar, exchange };
  const refresh = { outcome: 'UNKNOWN', lastFailure: null };
  const defaultStatus = freshnessStatus('D01_QUOTES', lookup, at, refresh, context, DEFAULT_FRESHNESS_CONFIG);
  const overrideStatus = freshnessStatus('D01_QUOTES', lookup, at, refresh, context, { ...DEFAULT_FRESHNESS_CONFIG, D01_QUOTES: 600 });
  assert.equal(lookup.state, 'STALE');
  assert.equal(defaultStatus.verdict, 'STALE');
  assert.equal(defaultStatus.suppressExecution, false);
  assert.equal(overrideStatus.cacheState, 'STALE');
  assert.equal(overrideStatus.verdict, 'UNAVAILABLE');
  assert.equal(overrideStatus.suppressExecution, true);
  assert.equal(overrideStatus.thresholdSeconds, 600);
  assert.equal(overrideStatus.ageSeconds, 1260);
  console.log(`${exchange}: cache=${lookup.state}; default status=${defaultStatus.verdict}; 600s status=${overrideStatus.verdict}; age=${overrideStatus.ageSeconds}s`);
}
console.log('PASS: existing cache/status threshold inconsistency reproduced with synthetic entries on both venues; not a service or live test.');
