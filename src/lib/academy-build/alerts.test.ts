import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertBuild, buildAlertMail, type BuildAlertDeps } from './alerts.ts';

function deps(over: Partial<BuildAlertDeps> = {}) {
  const claimed = new Set<string>();
  const sent: { to: string; subject: string; html: string; text: string }[] = [];
  const released: string[] = [];
  const d: BuildAlertDeps = {
    claim: async (o, k) => (claimed.has(`${o}:${k}`) ? false : (claimed.add(`${o}:${k}`), true)),
    release: async (o, k) => { claimed.delete(`${o}:${k}`); released.push(`${o}:${k}`); },
    memberName: async () => 'Ann Lee',
    recipients: () => ['a@x.test', 'b@x.test'],
    send: async (to, mail) => { sent.push({ to, ...mail }); return { sent: true }; },
    adminUrl: () => 'https://app.test/admin/academy-builds',
    ...over,
  };
  return { d, sent, released };
}

test('sent once per build and kind; the second call sends nothing', async () => {
  const { d, sent } = deps();
  assert.equal(await alertBuild(d, 'ready', 'o1'), true);
  assert.equal(await alertBuild(d, 'ready', 'o1'), false);
  assert.equal(sent.length, 2);
  assert.equal(await alertBuild(d, 'failed', 'o1'), true);
  assert.equal(sent.length, 4);
});

test('subjects, and the body is the name and the admin link only', () => {
  const r = buildAlertMail('ready', 'Ann Lee', 'https://app.test/admin/academy-builds');
  assert.equal(r.subject, 'Ads ready to upload: Ann Lee');
  assert.equal(buildAlertMail('failed', 'Ann Lee', 'u').subject, 'Website build failed: Ann Lee');
  assert.match(r.text, /academy-builds/);
});

test('no claim (no build row): nothing sent; failed send gives the claim back; errors never throw', async () => {
  const none = deps({ claim: async () => false });
  assert.equal(await alertBuild(none.d, 'ready', 'o1'), false);
  assert.equal(none.sent.length, 0);
  const fail = deps({ send: async () => ({ sent: false }) });
  assert.equal(await alertBuild(fail.d, 'ready', 'o1'), false);
  assert.deepEqual(fail.released, ['o1:ready']);
  const boom = deps({ claim: async () => { throw new Error('x'); } });
  assert.equal(await alertBuild(boom.d, 'failed', 'o1'), false);
  const noTo = deps({ recipients: () => [] });
  assert.equal(await alertBuild(noTo.d, 'ready', 'o1'), false);
  assert.deepEqual(noTo.released, ['o1:ready']);
});
