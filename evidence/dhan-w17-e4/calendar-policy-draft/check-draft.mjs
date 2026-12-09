#!/usr/bin/env node
// Offline checks only: parsing proves structural consistency, not operational approval.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
if (!process.argv[2]) throw new Error('Pass the fresh compiled directory');
const load = p => import(pathToFileURL(resolve(process.argv[2],p)).href);
const {parseTradingCalendar}=await load('src/quality/trading_calendar.js');
const {parseQuoteRiskPolicy}=await load('src/quality/quote_risk_policy.js');
const {evaluateFreshness}=await load('src/quality/freshness_evaluator.js');
const calendarBytes=readFileSync('evidence/dhan-w17-e4/calendar-proposal-2026-12-07/proposed-equity-calendar.json');
const policyBytes=readFileSync('evidence/dhan-w17-e4/calendar-policy-draft/risk-policy-DRAFT-NOT-ACTIVATED.json');
assert.equal(createHash('sha256').update(policyBytes).digest('hex'),'dcf3ff74cd65b72b4fc92d4bffaf169216a1806b808864d43689d6c8d857b0ba');
const calendar=parseTradingCalendar(JSON.parse(calendarBytes));
const policy=parseQuoteRiskPolicy(JSON.parse(policyBytes),calendarBytes,calendar);
assert.equal(policy.days.length,50);
for (const exchange of ['NSE','BSE']) {
 const rows=policy.days.filter(d=>d.exchange===exchange);
 assert.equal(rows.length,25); assert.equal(rows.filter(d=>d.status==='OPEN').length,18); assert.equal(rows.filter(d=>d.status==='CLOSED').length,7);
 const at=(date,time)=>`${date}T${time}+05:30`;
 const evaluate=(obs,now)=>evaluateFreshness(obs,'D01_QUOTES',now,{kind:'QUOTE',calendar,exchange,quoteRiskPolicy:policy});
 let r=evaluate(at('2026-12-08','15:20:00'),at('2026-12-08','15:55:00'));
 assert.equal(r.quality,'UNAVAILABLE'); assert.equal(r.ageSeconds,2100);
 for(const time of ['15:38:00','15:40:00','15:45:00']) assert.equal(evaluate(at('2026-12-08',time),at('2026-12-08','15:50:00')).policyIssue,'CAS_TIMESTAMP_BLOCKED');
 r=evaluate(at('2026-12-04','15:34:00'),at('2026-12-07','09:16:00')); assert.equal(r.policyIssue,'MISSING_POLICY_COVERAGE');
 r=evaluate(at('2026-12-24','15:59:00'),at('2026-12-28','09:16:00')); assert.equal(r.quality,'GOOD'); assert.equal(r.ageSeconds,120);
 assert.equal(evaluate(at('2026-12-31','15:59:00'),at('2027-01-01','09:16:00')).calendarIssue,'MISSING_COVERAGE');
 console.log(`${exchange}: 25 explicit rows (18 OPEN, 7 CLOSED); CAS block, prior-date and post-horizon fail-closed checks passed.`);
}
console.log('PASS: syntactic and synthetic checks only; draft is not approved, independently reviewed, or activated.');
