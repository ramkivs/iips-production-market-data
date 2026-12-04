/**
 * IPD Limitation B/C — pins the three operator-verified collector corrections
 * (2026-12-04, capture fad04d28) so they cannot silently regress.
 *
 * These are STATIC + LOGIC checks on the PowerShell collector source. They do NOT
 * execute PowerShell and do NOT claim any Windows verification; the operator runs
 * the collectors on the host. They pin:
 *   1. B uses the one-parameter PipesAclExtensions.GetAccessControl(PipeStream) API.
 *   2. C handles CIM CreationDate as [DateTime] and compares UTC timestamps.
 *   3. C derives the checkout root from the entrypoint argument, not the quoted
 *      Node executable prefix.
 * They also pin that the DACL acceptance criteria are NOT weakened: Everyone
 * (S-1-1-0) and ANONYMOUS LOGON (S-1-5-7) must never be in the allow-list.
 *
 * Authority: docs/integration/IPD-LIMITATION-B-C-CLOSURE-CONTRACT-2026-12-03.md;
 * IIPS-W11-DEP1-CAPTURE-EVIDENCE-DISPOSITION-2026-11-13.md §§5.2/5.3.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repoRoot = process.cwd();
const bCollector = readFileSync(
  resolve(repoRoot, 'operator-scripts', 'Collect-IipsPeerAuthenticityEvidence.ps1'),
  'utf8',
);
const cCollector = readFileSync(
  resolve(repoRoot, 'operator-scripts', 'Collect-IipsBuildProvenanceEvidence.ps1'),
  'utf8',
);

test('correction 1: B retrieves the pipe ACL via the one-parameter PipesAclExtensions API', () => {
  assert.ok(
    bCollector.includes('[System.IO.Pipes.PipesAclExtensions]::GetAccessControl($client)'),
    'must call the one-parameter static extension GetAccessControl(PipeStream)',
  );
  // The old, version-fragile two-parameter instance overload must be gone.
  assert.ok(
    !bCollector.includes('$client.GetAccessControl([System.Security.AccessControl.AccessControlSections]::Access)'),
    'the two-parameter instance GetAccessControl overload must not remain',
  );
});

test('DACL acceptance criteria are not weakened: Everyone / Anonymous Logon never allowed', () => {
  // Extract the $allowedSids array literal and confirm the broad principals are absent.
  const m = bCollector.match(/\$allowedSids = @\(([\s\S]*?)\)/);
  assert.ok(m, 'allowedSids array must exist');
  const block = m[1];
  assert.ok(!block.includes('S-1-1-0'), 'Everyone (S-1-1-0) must never be allowed');
  assert.ok(!block.includes('S-1-5-7'), 'ANONYMOUS LOGON (S-1-5-7) must never be allowed');
  // The guard comment must remain so future edits cannot quietly loosen the check.
  assert.ok(bCollector.includes('DO NOT WEAKEN'), 'the do-not-weaken guard comment must remain');
  // System / Administrators / current user remain the permitted principals.
  assert.ok(block.includes('S-1-5-18') && block.includes('S-1-5-32-544') && block.includes('$currentUserSid'));
});

test('correction 2: C handles CIM CreationDate as DateTime and normalizes to UTC', () => {
  assert.ok(cCollector.includes('$creation -is [datetime]'), 'must branch on a [DateTime] CreationDate');
  assert.ok(cCollector.includes('.ToUniversalTime().Ticks'), 'process start must be normalized to UTC ticks');
  assert.ok(cCollector.includes('LastWriteTimeUtc.Ticks'), 'file write time must be compared in UTC');
  // The old local-time comparison must be gone.
  assert.ok(!cCollector.includes('$f.LastWriteTime.Ticks'), 'local-time LastWriteTime comparison must not remain');
});

test('correction 3: C derives the root from the entrypoint argument, not the Node prefix', () => {
  // The old prefix-substring approach must be gone.
  assert.ok(!cCollector.includes('$cmd.Substring(0, $idx).TrimEnd'), 'the quoted-Node-prefix parse must not remain');
  assert.ok(cCollector.includes('[regex]::Match($cmd'), 'must use a regex to isolate the entrypoint argument');
});

test('correction 3 logic: the actual C-collector regex extracts the checkout root correctly', () => {
  // Extract the exact pattern prefix the collector passes to [regex]::Match, then
  // rebuild the full pattern with the escaped default marker and validate it.
  const pm = cCollector.match(/\[regex\]::Match\(\$cmd, '([^']+)' \+ \$escapedMarker/);
  assert.ok(pm, 'collector must build the regex from a literal prefix + escaped marker');
  const patternPrefix = pm[1];
  const marker = 'dist\\src\\ipc\\entrypoint.js';
  const escapedMarker = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(patternPrefix + escapedMarker, 'i');
  const suffix = '\\' + marker;
  const deriveRoot = (cmd: string): string | null => {
    const m = cmd.match(re);
    if (!m) return null;
    const p = m[0];
    return p.toLowerCase().endsWith(suffix.toLowerCase())
      ? p.slice(0, p.length - suffix.length).replace(/\\+$/, '')
      : null;
  };
  const cases: Array<[string, string]> = [
    // Quoted Node exe (spaces) + unquoted entrypoint (the Start-IipsService format).
    ['"C:\\Program Files\\nodejs\\node.exe" H:\\IIPS\\iips-production-market-data\\dist\\src\\ipc\\entrypoint.js',
      'H:\\IIPS\\iips-production-market-data'],
    // Both quoted, checkout root contains a space.
    ['"C:\\Program Files\\nodejs\\node.exe" "H:\\IIPS Projects\\iips-production-market-data\\dist\\src\\ipc\\entrypoint.js"',
      'H:\\IIPS Projects\\iips-production-market-data'],
    // Unquoted Node exe with no spaces.
    ['C:\\nodejs\\node.exe H:\\IIPS\\iips-production-market-data\\dist\\src\\ipc\\entrypoint.js',
      'H:\\IIPS\\iips-production-market-data'],
    // cmd /d /s /c wrapper with doubled quotes.
    ['/d /s /c ""C:\\Program Files\\nodejs\\node.exe" "H:\\IIPS\\iips-production-market-data\\dist\\src\\ipc\\entrypoint.js""',
      'H:\\IIPS\\iips-production-market-data'],
  ];
  for (const [cmd, expected] of cases) {
    assert.equal(deriveRoot(cmd), expected, `root parse for: ${cmd}`);
  }
});

test('C record keeps the interim-tier honesty markers (not running-process binding)', () => {
  assert.match(cCollector, /bindsRunningProcess\s*=\s*\$false/, 'bindsRunningProcess must stay false');
  assert.match(cCollector, /operatorAttested\s*=\s*\$true/, 'operatorAttested must stay true');
  assert.match(cCollector, /iips\.ipd\.build-provenance-evidence\/v1/, 'schema id must be present');
  // The interim-tier note must keep the distinction from full running-process binding.
  assert.match(cCollector, /not the running process/i, 'interim note must disclaim running-process binding');
});
