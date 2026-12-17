import test from 'node:test';
import assert from 'node:assert/strict';
import { academyOrigin, finderHref, finderOrigin } from './finder-button.ts';
import { academyTierWith } from '../member-feeds/access.ts';
import type { AcademyAnswer, MemberTier } from '../academy-link/member.ts';

const ACADEMY = 'https://academy.stayful.co.uk/';
const NOW = new Date('2026-06-01T12:00:00Z');

test('shown for full with the switch on, linking to the area code', () => {
  const o = finderOrigin({ switchOn: true, tier: 'full', academyUrl: ACADEMY });
  assert.equal(o, 'https://academy.stayful.co.uk');
  assert.equal(finderHref(o!, 'NG'), 'https://academy.stayful.co.uk/letting-agents?area=NG');
});

test('a district link carries the district code', () => {
  assert.equal(finderHref('https://academy.stayful.co.uk', 'ng7'), 'https://academy.stayful.co.uk/letting-agents?area=NG7');
});

for (const tier of ['free', 'lead_buyer', 'none'] as MemberTier[]) {
  test(`hidden for ${tier} even with the switch on (next to the full case)`, () => {
    assert.equal(finderOrigin({ switchOn: true, tier, academyUrl: ACADEMY }), null);
    assert.notEqual(finderOrigin({ switchOn: true, tier: 'full', academyUrl: ACADEMY }), null);
  });
}

test('hidden for full when the switch is off (next to the on case)', () => {
  assert.equal(finderOrigin({ switchOn: false, tier: 'full', academyUrl: ACADEMY }), null);
  assert.notEqual(finderOrigin({ switchOn: true, tier: 'full', academyUrl: ACADEMY }), null);
});

test('hidden when ACADEMY_URL is unset or not a web address', () => {
  assert.equal(finderOrigin({ switchOn: true, tier: 'full', academyUrl: undefined }), null);
  assert.equal(academyOrigin('javascript:alert(1)'), null);
});

function db(row: Record<string, unknown> | null) {
  const updates: unknown[] = [];
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: row, error: null }),
    update: (v: unknown) => { updates.push(v); return chain; },
  };
  return { db: { from: () => chain } as never, updates };
}
const fresh = new Date(NOW.getTime() - 60_000).toISOString();
const stale = new Date(NOW.getTime() - 3_600_000).toISOString();
const ask = (tier: MemberTier) => async (): Promise<AcademyAnswer> => ({ ok: true, status: 'active', tier, email: null, firstName: null, emailProved: true });

test('tier comes from the fresh cache with no academy call', async () => {
  const { db: d } = db({ academy_user_id: 'u', member_status: 'active', tier: 'full', checked_at: fresh });
  let asked = 0;
  assert.equal(await academyTierWith('p', { db: d, now: NOW, ask: async () => { asked++; return ask('free')(); } }), 'full');
  assert.equal(asked, 0);
});

test('a stale cache asks the academy once and stores the tier; a downgrade to free hides', async () => {
  const a = db({ academy_user_id: 'u', member_status: 'active', tier: 'full', checked_at: stale });
  assert.equal(await academyTierWith('p', { db: a.db, now: NOW, ask: ask('free') }), 'free');
  assert.equal((a.updates[0] as { tier: string }).tier, 'free');
  const b = db({ academy_user_id: 'u', member_status: 'active', tier: 'free', checked_at: stale });
  assert.equal(await academyTierWith('p', { db: b.db, now: NOW, ask: ask('full') }), 'full');
});

test('unlinked or paused is none even if the cached tier was full', async () => {
  assert.equal(await academyTierWith('p', { db: db(null).db, now: NOW }), 'none');
  const { db: d } = db({ academy_user_id: 'u', member_status: 'paused', tier: 'full', checked_at: fresh });
  assert.equal(await academyTierWith('p', { db: d, now: NOW }), 'none');
});
