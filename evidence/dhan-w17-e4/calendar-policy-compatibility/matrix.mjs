#!/usr/bin/env node
// Synthetic in-process comparison of two explicitly supplied compiled trees.
// No server, daemon, network, credentials or real observations.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
if (!process.argv[2] || !process.argv[3]) throw new Error('Supply old and current compiled roots');
const load=(root,p)=>import(pathToFileURL(resolve(root,p)).href);
const [oldStatus,currentStatus,calendarModule,policyModule]=await Promise.all([
 load(process.argv[2],'src/providers/dhan/dhan_freshness_status.js'),
 load(process.argv[3],'src/providers/dhan/dhan_freshness_status.js'),
 load(process.argv[3],'src/quality/trading_calendar.js'),
 load(process.argv[3],'src/quality/quote_risk_policy.js'),
]);
const at=time=>`2026-12-08T${time}+05:30`;
const rawCalendar={schemaVersion:1,id:'synthetic',version:'1',reviewedBy:'test',days:[{exchange:'NSE',date:'2026-12-08',status:'OPEN',source:'synthetic',sessions:[{opensAt:at('09:15:00'),closesAt:at('15:30:00')},{opensAt:at('15:38:00'),closesAt:at('15:45:00')},{opensAt:at('15:50:00'),closesAt:at('16:00:00')}]}]};
const bytes=Buffer.from(JSON.stringify(rawCalendar)),calendar=calendarModule.parseTradingCalendar(rawCalendar);
const policy=policyModule.parseQuoteRiskPolicy({schemaVersion:1,id:'synthetic',version:'1',calendarSha256:createHash('sha256').update(bytes).digest('hex'),days:[{exchange:'NSE',date:'2026-12-08',status:'OPEN',riskIntervals:[{opensAt:at('09:15:00'),closesAt:at('16:00:00')}],blockedObservations:[{opensAt:at('15:38:00'),closesAt:at('15:45:00')}]}]},bytes,calendar);
const refresh={outcome:'UNKNOWN',lastFailure:null};
const context={kind:'QUOTE',calendar,exchange:'NSE'};
const newPolicy={...context,quoteRiskPolicy:policy};
const status=(module,ctx,asOf,evaluatedAt)=>module.freshnessStatus('D01_QUOTES',{state:'CURRENT',entry:{provenance:{asOf:at(asOf)}}},at(evaluatedAt),refresh,ctx);
const old=status(oldStatus,context,'10:00:00','10:01:00');
assert.ok(currentStatus.validateDhanFreshnessStatus(old));
console.log('old producer → new validator: legacy status accepted; no policy conclusion.');
const disabled=status(currentStatus,context,'10:00:00','10:01:00');
const oldDisabled=oldStatus.validateDhanFreshnessStatus(disabled);
assert.ok(oldDisabled); assert.equal(Object.hasOwn(oldDisabled,'quotePolicyMode'),false);
console.log('new disabled → old validator: accepted, new mode field discarded.');
const risk=status(currentStatus,newPolicy,'15:30:00','15:35:00');
assert.equal(risk.ageBasis,'RISK_TIME'); assert.equal(risk.verdict,'GOOD');
assert.ok(currentStatus.validateDhanFreshnessStatus(risk)); assert.equal(oldStatus.validateDhanFreshnessStatus(risk),null);
console.log('new enabled/RISK_TIME → old validator: rejects; current validator accepts.');
const session=status(currentStatus,newPolicy,'10:00:00','10:01:00');
assert.equal(session.ageBasis,'SESSION_TIME'); assert.equal(session.policyContractVersion,1); assert.equal(session.policyAssessment,'COVERED');
const oldSession=oldStatus.validateDhanFreshnessStatus(session); assert.ok(oldSession); assert.equal(oldSession.verdict,'GOOD'); assert.equal(Object.hasOwn(oldSession,'policyAssessment'),false); assert.equal(Object.hasOwn(oldSession,'policyContractVersion'),false);
console.log('new enabled/SESSION_TIME → old validator: GOOD accepted, policy fields discarded.');
const blocked=status(currentStatus,newPolicy,'15:40:00','15:50:00');
assert.equal(blocked.policyIssue,'CAS_TIMESTAMP_BLOCKED'); assert.equal(blocked.verdict,'UNAVAILABLE');
const oldBlocked=oldStatus.validateDhanFreshnessStatus(blocked); assert.ok(oldBlocked); assert.equal(oldBlocked.verdict,'UNAVAILABLE'); assert.equal(Object.hasOwn(oldBlocked,'policyIssue'),false);
console.log('new enabled/CAS-blocked → old validator: UNAVAILABLE preserved, reason discarded.');
const {quotePolicyMode,policyContractVersion,policyAssessment,policyVersion,...missingExtension}=session;
assert.ok(currentStatus.validateDhanFreshnessStatus(missingExtension));
console.log('missing policy extension → current validator: accepted as legacy; absence cannot prove policy mode.');
console.log('PASS: six synthetic compatibility scenarios; no claim about installed clients.');
