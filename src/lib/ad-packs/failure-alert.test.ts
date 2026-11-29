import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertFailedPack, failureAlertMail, type FailureAlertDeps } from './failure-alert.ts';

const INFO = { packId: 'p1', ownerId: 'o1', company: 'Harbour & Pine', failures: ['ad 3a: It mentions a thing.', 'pack: bad colour'], runStartedAt: '2026-11-29T10:00:00.000Z' };

function deps(over: Partial<FailureAlertDeps> = {}) {
  const sent: string[] = [];
  let claimed = false;
  const d: FailureAlertDeps = {
    claim: async () => {
      if (claimed) return false;
      claimed = true;
      return true;
    },
    release: async () => {
      claimed = false;
    },
    recipients: () => ['a@example.com', 'b@example.com'],
    send: async (to) => {
      sent.push(to);
      return { sent: true };
    },
    ...over,
  };
  return { d, sent };
}

test('the failure alert is sent once: a second call finds the claim taken and sends nothing', async () => {
  const { d, sent } = deps();
  assert.equal(await alertFailedPack(d, INFO), true);
  assert.equal(sent.length, 2);
  assert.equal(await alertFailedPack(d, INFO), false);
  assert.equal(sent.length, 2);
});

test('a send that fails gives the claim back so the next failed run tries again', async () => {
  let ok = false;
  const { d, sent } = deps({ send: async (to) => ((ok && sent_push(to)) ? { sent: true } : { sent: false }) });
  function sent_push(to: string) {
    sent.push(to);
    return true;
  }
  assert.equal(await alertFailedPack(d, INFO), false);
  ok = true;
  assert.equal(await alertFailedPack(d, INFO), true);
});

test('the email names the pack, the customer and every technical failure, and escapes them', () => {
  const m = failureAlertMail({ ...INFO, failures: ['x: <b>bad</b>'] });
  assert.match(m.text, /p1/);
  assert.match(m.text, /o1/);
  assert.match(m.html, /&lt;b&gt;bad/);
  assert.ok(!m.html.includes('<b>bad'));
});

test('a throwing claim never throws out of the alert', async () => {
  const { d } = deps({ claim: async () => { throw new Error('x'); } });
  assert.equal(await alertFailedPack(d, INFO), false);
});

test('a later failed run is a new episode: its claim takes over an older alert and the email key differs', async () => {
  let alertedAt: string | null = null;
  const keys: string[] = [];
  const d: FailureAlertDeps = {
    claim: async (_id, since) => {
      if (alertedAt !== null && alertedAt >= since) return false;
      alertedAt = since;
      return true;
    },
    release: async () => {
      alertedAt = null;
    },
    recipients: () => ['a@example.com'],
    send: async (_to, mail) => {
      keys.push(mail.idempotencyKey);
      return { sent: true };
    },
  };
  assert.equal(await alertFailedPack(d, INFO), true);
  assert.equal(await alertFailedPack(d, INFO), false);
  assert.equal(await alertFailedPack(d, { ...INFO, runStartedAt: '2026-11-30T09:00:00.000Z' }), true);
  assert.equal(keys.length, 2);
  assert.notEqual(keys[0], keys[1]);
});
