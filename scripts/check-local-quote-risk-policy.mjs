#!/usr/bin/env node
// Local-only preflight: use the exact selected build's parsers, no network or credentials.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

async function main() {
  if (process.argv.length !== 4 && process.argv.length !== 5) throw new Error('expected build root, calendar and optional policy');
  const [root, calendarPath, policyPath] = process.argv.slice(2);
  const moduleUrl = name => pathToFileURL(resolve(root, 'dist/src/quality', name)).href;
  const [calendarModule, calendarBytes] = await Promise.all([
    import(moduleUrl('trading_calendar.js')), readFile(calendarPath),
  ]);
  // Catch the common mistake of pointing the wrapper at a build predating this opt-in.
  // A string check is only a sanity check, not binary identity attestation.
  const decode = data => JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(data));
  const calendar = calendarModule.parseTradingCalendar(decode(calendarBytes));
  let policy; let policyBytes;
  if (policyPath !== undefined) {
    const [policyModule, raw, daemon] = await Promise.all([
      import(moduleUrl('quote_risk_policy.js')), readFile(policyPath),
      readFile(resolve(root, 'dist/src/providers/dhan/dhan_local_daemon.js'), 'utf8'),
    ]);
    if (!daemon.includes('IIPS_QUOTE_RISK_POLICY_PATH')) throw new Error('build lacks policy opt-in');
    policyBytes = raw;
    policy = policyModule.parseQuoteRiskPolicy(decode(policyBytes), calendarBytes, calendar);
  }
  const today = calendarModule.istDate(Date.now());
  const coverage = Object.fromEntries(['NSE', 'BSE'].map(exchange => {
    const c = calendar.days.find(d => d.exchange === exchange && d.date === today);
    const p = policy?.days.find(d => d.exchange === exchange && d.date === today);
    return [exchange, {calendar: c?.status ?? 'MISSING', policy: policy ? p?.status ?? 'MISSING' : 'DISABLED'}];
  }));
  const hash = data => createHash('sha256').update(data).digest('hex');
  console.log(JSON.stringify({calendarSha256:hash(calendarBytes), policySha256:policyBytes ? hash(policyBytes) : null,
    calendarVersion:calendar.version, policyVersion:policy?.version ?? null, todayIST:today, coverage}));
}
main().catch(() => { console.error('Quote policy preflight failed: check build, files, JSON and calendar binding. No services were stopped.'); process.exitCode=1; });
