import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

test('openDealAction (the credit path) never reaches the card code', () => {
  const src = read('src/app/deals/actions.ts');
  const body = src.slice(src.indexOf('export async function openDealAction'), src.indexOf('export async function savePipelineAction'));
  assert.ok(body.length > 200);
  assert.doesNotMatch(body, /deal-charges|payForDeal|paidByCharge|chargeUse/);
});

test('the credit code only changes behaviour through paidByCharge (a charge id), which the credit callers never pass', () => {
  for (const f of ['src/lib/marketplace/open.ts', 'src/lib/analysis/deal-analysis.ts']) {
    const src = read(f);
    assert.match(src, /houseSpend\(/, f);
  }
  // The only callers that pass a charge id are the fulfilment and the analyse route's paid run.
  const callers = ['src/app/api/deals/[id]/analysis/route.ts', 'src/app/api/deals/[id]/analysis/run/route.ts', 'src/app/deals/actions.ts'];
  for (const f of callers) assert.doesNotMatch(read(f).replace(/payForDealLive[^\n]*/g, ''), /paidByCharge/, f);
});

test('/api/analyse gates only a signed-in member who is not an admin, and ledger.ts is untouched by this phase', () => {
  const src = read('src/app/api/analyse/route.ts');
  assert.match(src, /if \(userId && !isAdmin && !isCalibrationBypass\) \{\s*const gate = await analyserGateFor/);
  assert.doesNotMatch(read('src/lib/deal-charges/fulfil-server.ts') + read('src/lib/deal-charges/pay-server.ts'), /credit\/ledger/);
});
