import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capDay, isCapMonday, maxSendsOn, sendKey, slotAllowed, slotFor, testSendKey, SLOT_FOR, type SendKind } from './cap.ts';

const MONDAY = new Date('2026-09-28T07:05:00Z');
const TUESDAY = new Date('2026-09-29T07:05:00Z');

test('every capped kind but Your week shares the one daily slot', () => {
  const daily: SendKind[] = ['todays_5', 'deal_changes', 'picks_paused', 'notice', 'low_credit'];
  for (const k of daily) assert.equal(slotFor(k), 'daily', k);
  assert.equal(slotFor('your_week'), 'weekly');
  // Every kind has a slot: a new kind cannot slip past the cap unassigned.
  for (const k of Object.keys(SLOT_FOR) as SendKind[]) assert.ok(['daily', 'weekly'].includes(slotFor(k)));
});

test('one email a day, two on Mondays', () => {
  assert.equal(maxSendsOn(TUESDAY), 1);
  assert.equal(maxSendsOn(MONDAY), 2);
  assert.equal(slotAllowed('daily', TUESDAY), true);
  assert.equal(slotAllowed('weekly', TUESDAY), false);
  assert.equal(slotAllowed('weekly', MONDAY), true);
});

test('the day is the UTC date, whatever the UK clock says', () => {
  // 23:30 UTC on Sunday is 00:30 BST on Monday; the cap still counts it as Sunday.
  const late = new Date('2026-09-27T23:30:00Z');
  assert.equal(capDay(late), '2026-09-27');
  assert.equal(isCapMonday(late), false);
  assert.equal(capDay(MONDAY), '2026-09-28');
});

test('the send key is the slot, so a second daily email cannot share it', () => {
  const a = sendKey('daily', 'u1', '2026-09-28');
  assert.equal(a, sendKey('daily', 'u1', '2026-09-28'));
  assert.notEqual(a, sendKey('weekly', 'u1', '2026-09-28'));
  assert.notEqual(a, sendKey('daily', 'u1', '2026-09-29'));
  assert.notEqual(a, sendKey('daily', 'u2', '2026-09-28'));
  assert.notEqual(a, sendKey('daily', 'u1', '2026-09-28', 'sms'));
  assert.ok(a.length <= 256);
  assert.match(testSendKey('n1'), /^test\//);
});

test('send tokens are unguessable and validated before use', async () => {
  const { newSendToken, isSendToken } = await import('./cap.ts');
  const a = newSendToken();
  assert.ok(isSendToken(a));
  assert.notEqual(a, newSendToken());
  assert.equal(isSendToken('short'), false);
  assert.equal(isSendToken("x'; drop table"), false);
});

test('one-click unsubscribe turns off every switch behind that email, and only those', async () => {
  const { SWITCHES_BEHIND } = await import('./cap.ts');
  const { isNotificationKey } = await import('../notifications/registry.ts');
  for (const [kind, keys] of Object.entries(SWITCHES_BEHIND)) {
    // The Academy reminder (Batch 31a) and the plan credit final warning (Batch 34b)
    // are billing notices: capped, but no unsubscribe.
    if (kind === 'academy_reminder' || kind === 'credit_idle_final' || kind === 'website_grace' || kind === 'ad_sheet_quiet') {
      assert.deepEqual(keys, []);
      continue;
    }
    assert.ok(keys.length > 0, `${kind} has a switch`);
    for (const k of keys) assert.ok(isNotificationKey(k), `${kind}: ${k} is registered`);
  }
  assert.deepEqual([...SWITCHES_BEHIND.your_week].sort(), ['weekly_alerts', 'weekly_missed']);
  assert.deepEqual(SWITCHES_BEHIND.deal_changes, ['deal_changes']);
});

test('Batch 34b: the credit idle reminders take the daily slot; only the 3/6-month one has a switch', async () => {
  const { SWITCHES_BEHIND } = await import('./cap.ts');
  assert.equal(slotFor('credit_idle'), 'daily');
  assert.equal(slotFor('credit_idle_final'), 'daily');
  assert.deepEqual(SWITCHES_BEHIND.credit_idle, ['credit_alerts']);
  // The final warning is a billing notice: opt-outs never block it.
  assert.deepEqual(SWITCHES_BEHIND.credit_idle_final, []);
  assert.deepEqual(SWITCHES_BEHIND.academy_reminder, []);
});

test('Batch 36: the website grace notices take the daily slot and have no switch (a service notice)', async () => {
  const { SWITCHES_BEHIND } = await import('./cap.ts');
  assert.equal(slotFor('website_grace'), 'daily');
  assert.deepEqual(SWITCHES_BEHIND.website_grace, []);
});

test('Batch 35: the ad sheet quiet email takes the daily slot and has no switch (a service notice)', async () => {
  const { SWITCHES_BEHIND } = await import('./cap.ts');
  assert.equal(slotFor('ad_sheet_quiet'), 'daily');
  assert.deepEqual(SWITCHES_BEHIND.ad_sheet_quiet, []);
});

test('Batch 69: the billing class exempts nothing that is capped, and takes no slot', async () => {
  const { capExempt, BILLING_KINDS, SLOT_FOR: slots } = await import('./cap.ts');
  assert.deepEqual([...BILLING_KINDS], ['ad_report_billing']);
  assert.equal(capExempt('ad_report_billing'), true);
  assert.equal(capExempt('nonsense'), false);
  // No existing SendKind is exempt, and the billing kind is not a SendKind (no slot).
  for (const k of Object.keys(slots)) assert.equal(capExempt(k), false, k);
  assert.equal((slots as Record<string, unknown>)['ad_report_billing'], undefined);
});

test('Batch 69: the cap exemption is reachable only from cap.ts, its test and the ad report alerts', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join, relative, sep } = await import('node:path');
  const root = join(process.cwd(), 'src');
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'node_modules') walk(p);
      } else if (/\.(ts|tsx)$/.test(e.name)) {
        const text = readFileSync(p, 'utf8');
        if (text.includes('capExempt') || text.includes('ad_report_billing')) hits.push(relative(root, p).split(sep).join('/'));
      }
    }
  };
  walk(root);
  const allowed = (f: string) => f === 'lib/notify/cap.ts' || f === 'lib/notify/cap.test.ts' || /^lib\/ad-reports\/alerts[^/]*\.ts$/.test(f);
  assert.deepEqual(hits.filter((f) => !allowed(f)), []);
  assert.ok(hits.includes('lib/ad-reports/alerts.ts'), 'the alerts use it');
});
