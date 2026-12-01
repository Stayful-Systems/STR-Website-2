import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addCardOp, cardLine, codeMessage, statusLines, switchOffOp, switchOnLabel, switchOnOp, type ScreenDeps } from './screen.ts';
import { switchOn as coreSwitchOn, type IntentParams, type StripeCoreDeps } from './stripe-core.ts';
import type { AdReportStatus } from './consume.ts';

function deps(o: { owner?: string | null; signedIn?: boolean; funnel?: boolean; paid?: boolean; on?: Awaited<ReturnType<ScreenDeps['switchOn']>> } = {}) {
  const calls: string[] = [];
  const d: ScreenDeps = {
    session: async () => (o.signedIn === false ? null : { ownerId: o.owner === undefined ? 'O1' : o.owner }),
    ownsFunnel: async () => o.funnel ?? true,
    isPaid: async () => o.paid ?? true,
    startCardSetup: async (_o, returnTo) => (calls.push(`setup:${returnTo}`), { url: 'https://stripe.test/setup' }),
    switchOn: async () => (calls.push('on'), o.on ?? { outcome: 'on' }),
    switchOff: async () => (calls.push('off'), { outcome: 'off' }),
  };
  return { d, calls };
}

test('a free member is refused the switch: nothing is called', async () => {
  const f = deps({ paid: false });
  assert.deepEqual(await switchOnOp(f.d), { code: 'not_paid' });
  assert.deepEqual(await addCardOp(f.d), { code: 'not_paid' });
  assert.deepEqual(await switchOffOp(f.d), { code: 'not_paid' });
  assert.deepEqual(f.calls, []);
});

test('a trial member is refused (isPaid is false for a trial)', async () => {
  const f = deps({ paid: false });
  assert.equal((await switchOnOp(f.d)).code, 'not_paid');
  assert.equal(f.calls.includes('on'), false);
});

test('a team member (not the owner), a signed-out visitor and an account with no funnel are refused', async () => {
  const m = deps({ owner: null });
  assert.equal((await switchOnOp(m.d)).code, 'not_owner');
  assert.equal((await addCardOp(m.d)).code, 'not_owner');
  assert.equal((await switchOffOp(m.d)).code, 'not_owner');
  assert.equal((await switchOnOp(deps({ signedIn: false }).d)).code, 'signed_out');
  assert.equal((await switchOnOp(deps({ funnel: false }).d)).code, 'no_funnel');
  assert.deepEqual(m.calls, []);
});

test('switching on with no card goes to card setup and charges nothing', async () => {
  const f = deps({ on: { outcome: 'needs_card' } });
  const r = await switchOnOp(f.d);
  assert.deepEqual(r, { code: 'needs_card', url: 'https://stripe.test/setup' });
  assert.deepEqual(f.calls, ['on', 'setup:/leads/ads/reports']);
  // The real rule: no card means no block and no PaymentIntent.
  const intents: IntentParams[] = [];
  const core = coreDeps({ card: false, intents });
  assert.deepEqual(await coreSwitchOn('O1', core), { outcome: 'needs_card' });
  assert.equal(intents.length, 0);
});

function coreDeps(o: { card: boolean; intents: IntentParams[] }): StripeCoreDeps {
  let opened = 0;
  return {
    store: {
      blockOpen: async () => {
        opened += 1;
        // The second caller finds the first one's block already being paid.
        return { blockId: 'B1', blockNo: 1, attempt: 1, status: 'pending', existing: opened > 1, inFlight: opened > 1, paymentIntentId: null };
      },
      blockPaid: async () => ({ applied: true }),
      blockFailed: async () => ({ applied: true, firstFailure: true }),
      setBlockPaymentIntent: async () => {},
      account: async () => null,
      upsertAccount: async () => {},
      hasUnpaidBlock: async () => false,
    },
    settings: async () => ({ blockSize: 10, pricePence: 350 }),
    stripeTax: false,
    profile: async () => ({ email: 'a@b.c', stripeCustomerId: 'cus_1', defaultPaymentMethodId: o.card ? 'pm_1' : null, paid: true }),
    createIntent: async (p) => (o.intents.push(p), { id: 'pi_1', status: 'succeeded', amount: p.amountPence }),
    retrieveIntent: async (id) => ({ id, status: 'canceled', amount: 0 }),
    recordPayment: async () => {},
    sendReceipt: async () => {},
    onDeclined: async () => {},
    drainHeld: async () => {},
    recordActivity: async () => {},
    adminDisputeEmail: async () => {},
    createSetupSession: async () => 'https://stripe.test/setup',
    now: () => new Date('2026-11-30T10:00:00Z'),
  };
}

test('switching on with a card charges exactly one block even when called twice at once', async () => {
  const intents: IntentParams[] = [];
  const core = coreDeps({ card: true, intents });
  const live: ScreenDeps = { ...deps().d, switchOn: (o) => coreSwitchOn(o, core) };
  const [a, b] = await Promise.all([switchOnOp(live), switchOnOp(live)]);
  assert.equal(a.code, 'ok');
  assert.equal(b.code, 'ok');
  assert.equal(intents.length, 1);
  assert.equal(intents[0].amountPence, 3500);
});

test('a declined first charge says so in plain words', async () => {
  const f = deps({ on: { outcome: 'on', charge: { outcome: 'declined', code: 'card_declined' } } });
  const r = await switchOnOp(f.d);
  assert.equal(r.code, 'card_declined');
  assert.match(codeMessage(r.code) ?? '', /update your card/i);
});

test('the card and switch lines read plainly', () => {
  assert.equal(cardLine({ brand: 'visa', last4: '4242' }), 'Card on file: Visa ending 4242');
  assert.equal(cardLine(null), 'No card yet');
  assert.equal(switchOnLabel({ priceLine: '£35', size: 10 }), 'Switch on (charges £35 for 10 reports)');
  assert.equal(switchOnLabel({ priceLine: '£35 + VAT', size: 10 }), 'Switch on (charges £35 + VAT for 10 reports)');
});

const status = (o: Partial<AdReportStatus> = {}): AdReportStatus => ({
  state: 'active', switchedOn: true, left: 7, size: 10, leftLine: '7 of 10 reports left', nextChargePence: 3500, vatPence: 0, priceLine: '£35',
  countdownEndsAt: null, countdownText: null, heldCount: 3, ...o,
});

test('the status lines render from a status object', () => {
  const s = { blockSize: 10, rechargeAt: 8 };
  assert.deepEqual(statusLines(status(), s), { state: 'Running', left: '7 of 10 reports left', next: 'Next charge £35 when 2 are left', countdown: null, held: '3 reports waiting' });
  const failed = statusLines(status({ state: 'payment_failed', countdownText: 'Reports stop in 11 hours', heldCount: 1 }), s);
  assert.equal(failed.state, 'Card declined: update your card');
  assert.equal(failed.countdown, 'Reports stop in 11 hours');
  assert.equal(failed.held, '1 report waiting');
  assert.equal(statusLines(status({ state: 'contact_only', heldCount: 0 }), s).state, 'Stopped: landlords see a short contact form');
  assert.equal(statusLines(status({ state: 'plan_ended' }), s).state, 'Your paid plan has ended');
  assert.equal(statusLines(status({ state: 'off' }), s).state, 'Off');
  assert.equal(statusLines(status({ heldCount: 0 }), s).held, null);
});

test('no word on the screen is jargon', () => {
  const said = [cardLine(null), switchOnLabel({ priceLine: '£35', size: 10 }), ...(['signed_out', 'not_owner', 'no_funnel', 'not_paid', 'needs_card', 'card_declined', 'error'] as const).map((c) => codeMessage(c) ?? '')];
  for (const s of said) assert.doesNotMatch(s, /PaymentIntent|slot|SCA|webhook|Stripe|off_session/i, s);
});
