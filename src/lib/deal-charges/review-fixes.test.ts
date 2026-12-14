import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

test('the analyser pay route and /api/analyse use the same paying account (payerFor), and a paused seat is refused', () => {
  const pay = read('src/app/api/analyse/pay/route.ts');
  assert.match(pay, /payerFor\(user\.id\)/);
  assert.match(pay, /payForAnalysisLive\(payer\.payerId/);
  assert.match(pay, /payer\.suspended/);
  assert.match(read('src/app/api/analyse/route.ts'), /analyserGateFor\(\(await payerFor\(userId\)\)\.payerId/);
});

test('the credit routes for a full analysis refuse with pay_by_card while deal charges are on', () => {
  assert.match(read('src/app/api/deals/[id]/analysis/route.ts'), /creditPurchaseRefused\([^)]*\)[^\n]*pay_by_card/);
  assert.match(read('src/lib/si-actions/steps-server.ts'), /creditPurchaseRefused\([^\n]*\)\) return \{ ok: false, code: 'pay_by_card' \}/);
});
