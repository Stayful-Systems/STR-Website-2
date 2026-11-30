import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ALERT_CLASS,
  PAUSE_ADS_LINE,
  alertEmailCopy,
  alertKey,
  alertSmsBody,
  onDeclinedAlert,
  sendAlert,
  type AlertDeps,
  type AlertSendKind,
} from './alerts.ts';
import { bodyProblem } from '../sms/send.ts';
import { OPT_OUT_LINE } from '../sms/gsm.ts';

const KINDS: AlertSendKind[] = ['declined', 'twelve_hours', 'two_hours', 'switched', 'plan_ended_switched'];
const PROD = 'https://stayful.co.uk/account/billing';
const DAY = new Date('2026-11-30T10:00:00Z'); // 10:00 UK: inside the text window
const NIGHT = new Date('2026-11-30T02:00:00Z'); // 02:00 UK: outside it

export function fakeAlertDeps(o: { email?: string | null; mobile?: string | null; stopped?: boolean; emailFails?: number; smsFails?: number } = {}) {
  const claimed = new Set<string>();
  const log = { emails: [] as { kind: AlertSendKind; disputed: boolean; key: string; to: string }[], sms: [] as { to: string; body: string }[], released: [] as string[] };
  let emailFails = o.emailFails ?? 0;
  let smsFails = o.smsFails ?? 0;
  const deps: AlertDeps = {
    contact: async () => ({ email: o.email === undefined ? 'owner@example.test' : o.email, mobile: o.mobile === undefined ? '+447700900123' : o.mobile }),
    claim: async (key) => {
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    },
    release: async (key) => {
      claimed.delete(key);
      log.released.push(key);
    },
    sendEmail: async (p) => {
      if (emailFails > 0) {
        emailFails -= 1;
        return false;
      }
      log.emails.push({ kind: p.kind, disputed: p.variant.disputed === true, key: p.idempotencyKey, to: p.to });
      return true;
    },
    smsStopped: async () => o.stopped === true,
    sendSms: async (p) => {
      if (smsFails > 0) {
        smsFails -= 1;
        return { sent: false };
      }
      log.sms.push(p);
      return { sent: true };
    },
  };
  return { deps, claimed, log };
}

test('the billing class is the cap-exempt one', () => {
  assert.equal(ALERT_CLASS, 'ad_report_billing');
});

test('a decline sends its email and text once, even if the hook fires twice', async () => {
  const f = fakeAlertDeps();
  const a = await onDeclinedAlert('O1', 4, { disputed: false }, DAY, f.deps);
  const b = await onDeclinedAlert('O1', 4, { disputed: false }, DAY, f.deps);
  assert.deepEqual(a, { email: 'sent', sms: 'sent' });
  assert.deepEqual(b, { email: 'already', sms: 'already' });
  assert.equal(f.log.emails.length, 1);
  assert.equal(f.log.sms.length, 1);
  assert.equal(f.log.emails[0]!.key, 'adrep:O1:4:declined:email');
  assert.ok(f.claimed.has('adrep:O1:4:declined:sms'));
  // A different block is a different alert.
  await onDeclinedAlert('O1', 5, { disputed: false }, DAY, f.deps);
  assert.equal(f.log.emails.length, 2);
});

test('a dispute sends the declined alert in dispute wording', async () => {
  const f = fakeAlertDeps();
  await onDeclinedAlert('O1', 2, { disputed: true }, DAY, f.deps);
  assert.equal(f.log.emails[0]!.kind, 'declined');
  assert.equal(f.log.emails[0]!.disputed, true);
  assert.equal(alertEmailCopy('declined', { disputed: true }).subject, 'A payment for ad reports was disputed');
  assert.match(f.log.sms[0]!.body, /payment disputed/);
});

test('outside 8am to 8pm the text is deferred and not claimed, the email still goes, and the next run in the window sends the text', async () => {
  const f = fakeAlertDeps();
  const night = await sendAlert('O1', 3, 'declined', NIGHT, f.deps);
  assert.deepEqual(night, { email: 'sent', sms: 'deferred' });
  assert.equal(f.log.sms.length, 0);
  assert.equal(f.claimed.has(alertKey('O1', 3, 'declined', 'sms')), false);
  const morning = await sendAlert('O1', 3, 'declined', new Date('2026-11-30T08:13:00Z'), f.deps);
  assert.deepEqual(morning, { email: 'already', sms: 'sent' });
  assert.equal(f.log.emails.length, 1);
  assert.equal(f.log.sms.length, 1);
});

test('a failed send releases its claim so it is tried again', async () => {
  const f = fakeAlertDeps({ emailFails: 1, smsFails: 1 });
  const first = await sendAlert('O1', 1, 'twelve_hours', DAY, f.deps);
  assert.deepEqual(first, { email: 'failed', sms: 'failed' });
  assert.equal(f.claimed.size, 0);
  assert.equal(f.log.released.length, 2);
  const again = await sendAlert('O1', 1, 'twelve_hours', DAY, f.deps);
  assert.deepEqual(again, { email: 'sent', sms: 'sent' });
});

test('no text without a number, or when the number is stopped; no email claim without an address', async () => {
  const none = fakeAlertDeps({ mobile: null });
  assert.equal((await sendAlert('O1', 1, 'declined', DAY, none.deps)).sms, 'no_number');
  const stopped = fakeAlertDeps({ stopped: true });
  const r = await sendAlert('O1', 1, 'declined', DAY, stopped.deps);
  assert.equal(r.sms, 'stopped');
  assert.equal(r.email, 'sent');
  assert.equal(stopped.claimed.has(alertKey('O1', 1, 'declined', 'sms')), false);
  const noEmail = fakeAlertDeps({ email: null });
  const n = await sendAlert('O1', 1, 'declined', DAY, noEmail.deps);
  assert.equal(n.email, 'no_address');
  assert.equal(noEmail.claimed.has(alertKey('O1', 1, 'declined', 'email')), false);
});

test('the key is adrep:<owner>:<block_no>:<kind>:<channel>', () => {
  assert.equal(alertKey('abc', 7, 'two_hours', 'sms'), 'adrep:abc:7:two_hours:sms');
  assert.equal(alertKey('abc', 0, 'plan_ended_switched', 'email'), 'adrep:abc:0:plan_ended_switched:email');
});

test('every text is one GSM-7 segment ending with the opt-out line, at the production link, with no em dash', () => {
  for (const kind of KINDS) {
    for (const disputed of kind === 'declined' ? [false, true] : [false]) {
      const body = alertSmsBody(kind, { disputed }, PROD);
      assert.equal(bodyProblem(body), null, `${kind}${disputed ? ' (disputed)' : ''}: ${body.length}`);
      assert.ok(body.endsWith(OPT_OUT_LINE));
      assert.ok(body.includes(PROD));
      assert.ok(body.includes(PAUSE_ADS_LINE));
      assert.ok(!/[—–]/.test(body));
    }
  }
  // The default link is the site's own /account/billing.
  assert.ok(alertSmsBody('declined').includes('/account/billing'));
});

test('every email says what happened, has the pause line, and names no landlord or lead', () => {
  const subjects: Record<string, string> = {
    declined: 'Your card was declined for ad reports',
    twelve_hours: 'Ad reports stop in about 12 hours',
    two_hours: 'Ad reports stop in about 2 hours',
    switched: 'Ad reports have stopped',
    plan_ended_switched: 'Ad reports have stopped',
  };
  for (const kind of KINDS) {
    const c = alertEmailCopy(kind);
    assert.equal(c.subject, subjects[kind]);
    assert.ok(c.paragraphs.includes('Pause your ads in Meta now, they are still spending your money.'), kind);
    assert.ok(c.paragraphs.length >= 3);
    assert.ok(!/address|landlord's|lead id/i.test(c.paragraphs.join(' ')));
  }
  assert.match(alertEmailCopy('switched').paragraphs.join(' '), /short contact form/);
  assert.match(alertEmailCopy('plan_ended_switched').paragraphs.join(' '), /paid plan has ended/);
});

test('the alerts claim no daily slot and the email file links to billing and the reports screen', () => {
  const core = readFileSync(new URL('./alerts.ts', import.meta.url), 'utf8');
  assert.ok(!/claimSlot|notify\/sends/.test(core.replace(/\/\*[\s\S]*?\*\//g, '')));
  const email = readFileSync(new URL('../email/ad-reports.ts', import.meta.url), 'utf8');
  assert.match(email, /adReportAlertContent/);
  assert.match(email, /BILLING_PATH/);
  assert.match(email, /REPORTS_PATH/);
});
