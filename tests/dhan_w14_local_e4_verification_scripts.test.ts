import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const identity = readFileSync('scripts/Test-W14IdentityCrossCheck.ps1', 'utf8');
const stale = readFileSync('scripts/Test-W14StaleIdNegativeControl.ps1', 'utf8');

test('W-14 offline identity cross-check covers published artifacts and transparent response gaps', () => {
  assert.match(identity, /w14-scope-b-96-identities\.json/);
  assert.match(identity, /w14-scope-b-96-identities\.txt/);
  assert.match(identity, /w14-live-quotes-20261201-041446\.json/);
  assert.match(identity, /w14-live-quote-\$safeCompany-\$safeSegment-20261201-041446\.json/);
  assert.match(identity, /companyId.*securityId.*exchangeSegment/);
  assert.match(identity, /securityId\/securityIdentity/);
  assert.match(identity, /ReferencePath/);
  assert.match(identity, /status=if\(\$pass\)\{'PASS'\}else\{'FAIL'\}/);
  assert.match(identity, /independentlyUnverifiableAttributes/);
  assert.match(identity, /exit 1/);
});

test('W-14 stale-ID control sends one exact local three-field quote and checks fail-closed diagnostics', () => {
  assert.match(stale, /http:\/\/127\.0\.0\.1:8791/);
  assert.match(stale, /companyId='EQ_RELIANCE_IN'; securityId='ISIN:INE002A01018:BE'; exchangeSegment='NSE_EQ'/);
  assert.match(stale, /-Method Post/);
  assert.equal((stale.match(/-Method Post/g) ?? []).length, 1);
  assert.match(stale, /vendorRequestsTotalBefore/);
  assert.match(stale, /vendorRequestsTotalDelta/);
  assert.match(stale, /\$status -ne 502/);
  assert.match(stale, /UNRESOLVED_INSTRUMENT/);
  assert.match(stale, /exactlyOneQuotePost=\$true/);
  assert.match(stale, /IIPS_MARKET_DATA_TRANSPORT_TOKEN/);
  assert.match(stale, /exit 1/);
});
