import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { graceState, type GraceEpisode, type GraceFacts } from '../websites/grace-rules.ts';
import { DEFAULT_GRACE } from '../websites/grace-settings.ts';

/**
 * Academy Batch 5 (review fix #8): the switch-off rule is "no login and no lead for website_abandon_days". A member who
 * comes in from the academy's handover must count as a login, or a low-effort member who only ever uses the academy button
 * could be warned and switched off.
 *
 * How the rule measures a login: profiles.last_seen_at (owner and team), read by grace-server.ts. The handover's own
 * sign-in (generateLink + verifyOtp) does not write it; the page the handover lands on does. /academy/website stamps it
 * (ensure-server.ts stampSeen, hourly like the app shell), and every /leads page does through AppShell.
 */

const at = (day: string, time = '12:00:00') => new Date(`${day}T${time}Z`);
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const read = (rel: string) => code(readFileSync(new URL(rel, import.meta.url), 'utf8'));

const LIVE: GraceFacts = {
  siteLive: true,
  liveAt: at('2026-01-01'),
  lastSeen: null,
  lastLead: null,
  planLapsed: false,
  planEndsAt: null,
  unpaidDomain: false,
  unpaidSince: null,
  gateOn: false,
  chargeOn: false,
};

const open = (startedAt: Date): GraceEpisode => ({ reason: 'abandoned', startedAt, cancelledAt: null, switchedOffAt: null, deletedAt: null });

test('a sign-in that stamps last_seen_at after the episode started cancels an abandoned switch-off', () => {
  const episode = open(at('2026-05-01', '06:45:00'));
  // Before the handover: the site is on the way to being switched off.
  assert.equal(graceState(LIVE, episode, [], DEFAULT_GRACE, '2026-05-02').kind, 'warn');
  // The member taps the academy button on 3 May: the landing stamps last_seen_at.
  const afterHandover = { ...LIVE, lastSeen: at('2026-05-03', '09:00:00') };
  assert.deepEqual(graceState(afterHandover, episode, [], DEFAULT_GRACE, '2026-05-04'), { kind: 'cancel', reason: 'abandoned' });
});

test('the same facts without the stamp would not cancel (the test can fail)', () => {
  const episode = open(at('2026-05-01', '06:45:00'));
  const neverSeen = { ...LIVE, lastSeen: at('2026-02-01') };
  assert.notEqual(graceState(neverSeen, episode, [], DEFAULT_GRACE, '2026-05-04').kind, 'cancel');
});

test('the rule reads last_seen_at, and the academy landing stamps it', () => {
  assert.match(read('../websites/grace-server.ts'), /last_seen_at/);
  const ensure = read('./ensure-server.ts');
  assert.match(ensure, /update\(\{ last_seen_at: new Date\(\)\.toISOString\(\) \}\)/);
  assert.match(ensure, /await stampSeen\(user\.id\)/);
  // The handover lands on /academy/website, which is an allowed landing.
  assert.match(read('../academy-link/handover-flow.ts'), /academy\\\/website/);
});
