import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTACT_ONLY_BODY, CONTACT_ONLY_THANKS, CONTACT_ONLY_TITLE, adRouteMode, parseContactForm } from './contact-only.ts';
import type { AdAccountState } from './rules.ts';

const NOW = new Date('2026-12-02T12:00:00Z');
const base = { switchedOn: true, left: 3, failedAt: null as Date | null, now: NOW, graceHours: 24 };
const mode = (state: AdAccountState, o: Partial<typeof base> = {}) => adRouteMode({ state, ...base, ...o });

test('active and off-with-slots stay on the full form', () => {
  assert.equal(mode('active'), 'full');
  assert.equal(mode('active', { left: 0 }), 'full');
  assert.equal(mode('off', { switchedOn: false, left: 4 }), 'full');
  assert.equal(mode('plan_ended', { left: 2 }), 'full');
});

test('contact_only state, and off / plan_ended with nothing left, are contact only', () => {
  assert.equal(mode('contact_only'), 'contact_only');
  assert.equal(mode('contact_only', { left: 5 }), 'contact_only');
  assert.equal(mode('off', { left: 0 }), 'contact_only');
  assert.equal(mode('plan_ended', { left: 0 }), 'contact_only');
});

test('payment_failed flips at the end of grace without waiting for the cron', () => {
  const failedAt = new Date('2026-12-01T12:00:00Z');
  assert.equal(mode('payment_failed', { failedAt, now: new Date('2026-12-02T11:59:00Z') }), 'full');
  assert.equal(mode('payment_failed', { failedAt, now: new Date('2026-12-02T12:00:00Z') }), 'contact_only');
  assert.equal(mode('payment_failed', { failedAt: null }), 'full');
});

test('the wording says nothing about payment, cards or money', () => {
  for (const text of [CONTACT_ONLY_TITLE, CONTACT_ONLY_BODY, CONTACT_ONLY_THANKS]) {
    assert.doesNotMatch(text, /pay|card|£|credit|billing/i);
  }
});

test('parseContactForm validates name, phone, postcode and consent, with codes only', () => {
  const good = { name: ' Ann  Lee ', phone: '07700 900123', postcode: 'm1 1ae', consent: true };
  const ok = parseContactForm(good);
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual(ok.clean, { name: 'Ann Lee', phone: '+447700900123', postcode: 'M1 1AE' });
  const code = (o: object) => {
    const r = parseContactForm({ ...good, ...o });
    return r.ok ? 'ok' : r.code;
  };
  assert.equal(code({ name: '' }), 'bad_name');
  assert.equal(code({ name: 'x'.repeat(81) }), 'bad_name');
  assert.equal(code({ phone: '12345' }), 'bad_phone');
  assert.equal(code({ postcode: 'nope' }), 'bad_postcode');
  assert.equal(code({ consent: false }), 'no_consent');
  assert.equal(parseContactForm(null).ok, false);
});

test('the route saves no report and touches no credit or charge', () => {
  const src = readFileSync(new URL('../../app/api/f/[token]/contact/route.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from '@\/lib\/(credit|analysis)|funnels\/charge|runAnalysis|reserveAnalysis|crm_pushed_at/);
});
