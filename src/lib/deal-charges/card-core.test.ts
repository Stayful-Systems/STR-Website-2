import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finishDealCardSetupCore, safeReturnPath, startDealCardSetupCore, type FinishCardDeps, type StartCardDeps } from './card-core.ts';

test('safeReturnPath: same-site paths only', () => {
  assert.equal(safeReturnPath('/deals/abc?x=1'), '/deals/abc?x=1');
  for (const bad of ['//evil.com', 'https://evil.com', 'deals', '', '/\\evil.com', '/a\nb']) assert.equal(safeReturnPath(bad), null, bad);
});

function startDeps(target: 'academy' | 'intelligence', academyCustomerId: string | null) {
  const made: Parameters<StartCardDeps['createSession']>[0][] = [];
  let ensured = 0;
  const deps: StartCardDeps = {
    decide: async () => ({ target, academyCustomerId }),
    intelligenceCustomer: async () => (ensured++, 'cus_i'),
    createSession: async (p) => (made.push(p), 'https://checkout.example/s'),
    returnUrl: (path, params) => `https://app.test${path}?${new URLSearchParams(params)}`,
  };
  return { deps, made, ensured: () => ensured };
}

test('start: academy target uses the academy customer and never creates an Intelligence one', async () => {
  const s = startDeps('academy', 'cus_a');
  const r = await startDealCardSetupCore('u1', '/deals/x', s.deps);
  assert.deepEqual(r, { ok: true, url: 'https://checkout.example/s', target: 'academy' });
  assert.equal(s.made[0].customer, 'cus_a');
  assert.deepEqual(s.made[0].metadata, { kind: 'deal_charge_card', user_id: 'u1', target: 'academy' });
  assert.equal(s.made[0].successUrl, 'https://app.test/deals/x?card=saved');
  assert.equal(s.made[0].cancelUrl, 'https://app.test/deals/x?card=cancelled');
  assert.equal(s.ensured(), 0);
});

test('start: Intelligence target (and an academy target with no customer) use the profile customer', async () => {
  const a = startDeps('intelligence', 'cus_a');
  assert.equal((await startDealCardSetupCore('u1', '/p', a.deps)).ok, true);
  assert.equal(a.made[0].customer, 'cus_i');
  assert.equal(a.made[0].metadata.target, 'intelligence');
  const b = startDeps('academy', null);
  await startDealCardSetupCore('u1', '/p', b.deps);
  assert.equal(b.made[0].metadata.target, 'intelligence');
});

test('start: a bad return path creates nothing; errors never throw', async () => {
  const s = startDeps('academy', 'cus_a');
  assert.deepEqual(await startDealCardSetupCore('u1', '//evil.com', s.deps), { ok: false, error: 'bad_path' });
  assert.equal(s.made.length, 0);
  s.deps.createSession = async () => {
    throw new Error('boom');
  };
  assert.deepEqual(await startDealCardSetupCore('u1', '/p', s.deps), { ok: false, error: 'stripe_error' });
});

function finishDeps(pm: string | null = 'pm_new') {
  const calls: string[][] = [];
  const deps: FinishCardDeps = {
    setupPaymentMethod: async () => pm,
    saveAcademyDealPm: async (u, p) => void calls.push(['academy', u, p]),
    saveIntelligenceCard: async (u, c, p) => void calls.push(['intelligence', u, String(c), p]),
  };
  return { deps, calls };
}
const session = (target: string) => ({ mode: 'setup', customer: 'cus_x', setup_intent: 'seti_1', metadata: { kind: 'deal_charge_card', user_id: 'u1', target } });

test('finish: academy target writes deal_pm_id only', async () => {
  const f = finishDeps();
  const r = await finishDealCardSetupCore(session('academy'), f.deps);
  assert.equal(r.handled, true);
  assert.deepEqual(f.calls, [['academy', 'u1', 'pm_new']]);
});

test('finish: intelligence target saves through savePaymentMethod', async () => {
  const f = finishDeps();
  await finishDealCardSetupCore(session('intelligence'), f.deps);
  assert.deepEqual(f.calls, [['intelligence', 'u1', 'cus_x', 'pm_new']]);
});

test('finish: nothing is saved without a payment method, a target or the right kind', async () => {
  const none = finishDeps(null);
  assert.equal((await finishDealCardSetupCore(session('academy'), none.deps)).handled, false);
  const f = finishDeps();
  assert.equal((await finishDealCardSetupCore(session('other'), f.deps)).handled, false);
  assert.equal((await finishDealCardSetupCore({ metadata: { kind: 'ad_report_card' }, setup_intent: 'seti_1' }, f.deps)).handled, false);
  assert.equal((await finishDealCardSetupCore({ metadata: { kind: 'deal_charge_card', user_id: 'u1', target: 'academy' } }, f.deps)).handled, false);
  assert.deepEqual([...none.calls, ...f.calls], []);
});
