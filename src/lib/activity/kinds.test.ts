import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVITY_KINDS, COUNTED_KINDS, QUALIFYING_KINDS, isActivityKind, isCounted, isQualifying, kindLabel, planActivityKind } from './kinds.ts';

test('every kind has a label and a lower-case name', () => {
  for (const [kind, info] of Object.entries(ACTIVITY_KINDS)) {
    assert.match(kind, /^[a-z][a-z0-9_]*$/);
    assert.ok(info.label.length > 0, kind);
  }
});

test('the actions named in the brief count towards weekly active', () => {
  for (const k of ['today_view', 'keep', 'pass', 'pass_reasons', 'deal_open', 'deal_view', 'report_run', 'stage_move', 'next_step', 'deal_share', 'goals_saved', 'welcome_completed', 'notification_settings', 'topup', 'plan_start', 'plan_change', 'plan_cancel']) {
    assert.equal(isQualifying(k), true, k);
    assert.equal(isCounted(k), true, k);
  }
});

test('clicks, email-page answers, derived and automatic events are recorded but never qualify', () => {
  for (const k of ['email_click', 'sms_click', 'email_feedback', 'email_settings', 'checklist_step', 'auto_topup', 'topup_unknown', 'welcome_skipped', 'extension_check', 'api_report', 'reminder_shown']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), false, k);
    assert.equal(isCounted(k), false, k);
  }
});

test("Batch 10's kinds are registered", () => {
  for (const k of ['full_analysis', 'pmi_addon', 'reminder_shown', 'reminder_acted']) assert.equal(isActivityKind(k), true, k);
  assert.equal(isQualifying('reminder_acted'), true);
});

test('the lists match the registry', () => {
  assert.deepEqual([...QUALIFYING_KINDS].sort(), Object.keys(ACTIVITY_KINDS).filter((k) => isQualifying(k)).sort());
  assert.deepEqual([...COUNTED_KINDS].sort(), Object.keys(ACTIVITY_KINDS).filter((k) => isCounted(k)).sort());
});

test('unknown kinds are refused and read as themselves', () => {
  assert.equal(isActivityKind('nope'), false);
  assert.equal(isActivityKind(undefined), false);
  assert.equal(isQualifying('nope'), false);
  assert.equal(kindLabel('some_old_kind'), 'some old kind');
  assert.equal(kindLabel('keep'), 'Kept a deal');
});

test('subscription changes the member made become activity; the rest do not', () => {
  assert.equal(planActivityKind('started', 'stripe'), 'plan_start');
  assert.equal(planActivityKind('started', 'manual'), null, 'a plan granted by hand is not the member starting one');
  assert.equal(planActivityKind('plan_changed', 'self_serve'), 'plan_change');
  assert.equal(planActivityKind('paused', 'self_serve'), 'plan_pause');
  assert.equal(planActivityKind('cancel_scheduled', 'self_serve'), 'plan_cancel');
  assert.equal(planActivityKind('cancel_reverted', 'self_serve'), 'plan_cancel_undone');
  // Batch 21 (E15, E19, E20): a pause, a plan change or a cancellation seen from Stripe is the app's own (already logged) or the admin's in the dashboard; one made in the portal is the member's.
  for (const k of ['plan_changed', 'paused', 'resumed', 'cancel_scheduled', 'cancel_reverted']) assert.equal(planActivityKind(k, 'stripe'), null, k);
  assert.equal(planActivityKind('plan_changed', 'portal'), 'plan_change');
  assert.equal(planActivityKind('paused', 'portal'), 'plan_pause');
  assert.equal(planActivityKind('cancel_scheduled', 'portal'), 'plan_cancel');
  assert.equal(planActivityKind('cancel_reverted', 'portal'), 'plan_cancel_undone');
  assert.equal(planActivityKind('cancel_scheduled', 'manual'), null);
  assert.equal(planActivityKind('resumed', 'self_serve'), 'plan_resume');
  assert.equal(planActivityKind('ended', 'stripe'), null);
  assert.equal(planActivityKind('past_due', 'stripe'), null);
  assert.equal(planActivityKind('recovered', 'stripe'), null);
});

test("Batch 18's kinds: taps count towards weekly active, what is only shown or clicked in an email does not", () => {
  for (const k of ['feedback_opened', 'feedback_sent', 'announcement_dismissed', 'announcement_clicked']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), true, k);
    assert.equal(isCounted(k), true, k);
  }
  for (const k of ['announcement_shown', 'feedback_email_click']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), false, k);
    assert.equal(isCounted(k), false, k);
  }
});

test("Batch 19's cookie choice is recorded but can never count towards weekly active", () => {
  assert.equal(isActivityKind('cookie_choice'), true);
  assert.equal(isQualifying('cookie_choice'), false);
  assert.equal(isCounted('cookie_choice'), false);
});

test("Batch 20's kinds: buying the pack and choosing at low credit count; being shown the pack and 'Not now' do not", () => {
  for (const k of ['starter_pack', 'low_credit_starter', 'low_credit_topup']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), true, k);
  }
  for (const k of ['starter_pack_shown', 'starter_pack_not_now']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), false, k);
    assert.equal(isCounted(k), false, k);
  }
});

test("Batch 21's kinds: looking at the Explorer or My deals, working leads and funnels, leaving or removing a seat and connecting the extension count; a STOP, a START and an API PDF only record", () => {
  for (const k of ['explorer_view', 'my_deals_view', 'lead_action', 'funnel_edited', 'api_key_created', 'team_leave', 'team_remove', 'extension_connected']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), true, k);
  }
  for (const k of ['sms_stop', 'sms_start', 'api_pdf', 'profile_started', 'profile_resumed']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), false, k);
  }
});

test("Batch 22's kinds: seeing the reveal and running a deep search count; looking at the view or asking it only records", () => {
  for (const k of ['reveal_viewed', 'deep_search_run']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), true, k);
    assert.equal(isCounted(k), true, k);
  }
  assert.equal(isActivityKind('si_view'), true);
  assert.equal(isQualifying('si_view'), false);
  assert.equal(isCounted('si_view'), false);
});

test("Batch 22d: Start again is an in-app action that counts towards weekly active", () => {
  assert.equal(isActivityKind('profile_reset'), true);
  assert.equal(isQualifying('profile_reset'), true);
  assert.equal(isCounted('profile_reset'), true);
});

test("Batch 24's member-facts kinds are registered and record only", () => {
  for (const k of ['si_fact_confirmed', 'si_facts_viewed', 'si_fact_deleted']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), false, k);
    assert.equal(isCounted(k), false, k);
  }
});

// Review R3 (R3-63 / R2-56): logging in is not being active.
test('looking at Home is recorded, never weekly active', () => {
  assert.equal(isActivityKind('home_view'), true);
  assert.equal(isQualifying('home_view'), false);
  assert.equal(isCounted('home_view'), false);
  assert.ok(!QUALIFYING_KINDS.includes('home_view'));
  assert.equal(isQualifying('browse_filter'), true, 'a deliberate choice on Home still counts');
});

// Review R3 (R3-92): every chat action a member takes is logged, record only.
test("the chat's own actions are registered and record only", () => {
  for (const k of ['si_chat_unhappy', 'si_chat_history_deleted', 'si_fact_declined']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), false, k);
    assert.equal(isCounted(k), false, k);
  }
  assert.equal(isQualifying('si_chat_full'), true, 'a full-view question still counts');
  assert.equal(isQualifying('reaction_clear'), true, 'taking back a Pass counts, as the Pass did (R3-107)');
});

test("Batch 31's website approval is registered and record only", () => {
  assert.equal(isActivityKind('website_approved'), true);
  assert.equal(isQualifying('website_approved'), false);
  assert.equal(isCounted('website_approved'), false);
});

test('Batch 32: connecting the lead database is recorded, and is record only', () => {
  assert.equal(isActivityKind('leaddb_connected'), true);
  assert.equal(kindLabel('leaddb_connected'), 'Connected the lead database');
  assert.equal(isQualifying('leaddb_connected'), false);
  assert.equal(isCounted('leaddb_connected'), false);
});

test("Batch 33's web address choice is registered and record only", () => {
  assert.equal(isActivityKind('website_domain_chosen'), true);
  assert.equal(isQualifying('website_domain_chosen'), false);
  assert.equal(isCounted('website_domain_chosen'), false);
});

test('Batch 34b: the plan credit reminder and expiry are recorded, and are record only', () => {
  for (const k of ['credit_idle_reminder', 'credit_idle_expired']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), false, k);
    assert.equal(isCounted(k), false, k);
    assert.ok(!QUALIFYING_KINDS.includes(k as never), k);
  }
});

test("Batch 38's ad pack: approving it counts towards weekly active; copying a text is recorded only", () => {
  assert.equal(isActivityKind('ad_pack_approved'), true);
  assert.equal(kindLabel('ad_pack_approved'), 'Approved their ad pack');
  assert.equal(isQualifying('ad_pack_approved'), true);
  assert.equal(isCounted('ad_pack_approved'), true);
  assert.equal(isActivityKind('ad_text_copied'), true);
  assert.equal(kindLabel('ad_text_copied'), 'Copied an ad text');
  assert.equal(isQualifying('ad_text_copied'), false);
  assert.equal(isCounted('ad_text_copied'), false);
  assert.ok(QUALIFYING_KINDS.includes('ad_pack_approved' as never));
  assert.ok(!QUALIFYING_KINDS.includes('ad_text_copied' as never));
});

test("Batch 36's website change request and switch-back-on are registered and record only", () => {
  for (const k of ['website_change_requested', 'website_switched_on']) {
    assert.equal(isActivityKind(k), true, k);
    assert.equal(isQualifying(k), false, k);
    assert.equal(isCounted(k), false, k);
  }
  assert.equal(kindLabel('website_change_requested'), 'Asked for a change to their website');
  // Publishing or restoring an edit reuses funnel_edited, which counts as weekly active.
  assert.equal(isCounted('funnel_edited'), true);
});

test("Batch 35: connecting the Facebook lead form sheet is recorded, and is record only", () => {
  assert.equal(isActivityKind('ad_sheet_connected'), true);
  assert.equal(kindLabel('ad_sheet_connected'), 'Connected their Facebook lead form sheet');
  assert.equal(isQualifying('ad_sheet_connected'), false);
  assert.equal(isCounted('ad_sheet_connected'), false);
  assert.ok(!QUALIFYING_KINDS.includes('ad_sheet_connected' as never));
});

test("Batch 35: opening the ad ranking is recorded, and is record only", () => {
  assert.equal(isActivityKind('ad_ranking_viewed'), true);
  assert.equal(kindLabel('ad_ranking_viewed'), 'Looked at which of their ads brought leads');
  assert.equal(isQualifying('ad_ranking_viewed'), false);
  assert.equal(isCounted('ad_ranking_viewed'), false);
  assert.ok(!QUALIFYING_KINDS.includes('ad_ranking_viewed' as never));
});

test("Academy Batch 5: marking the ads live is recorded, and is record only", () => {
  assert.equal(isActivityKind('academy_ads_marked_live'), true);
  assert.equal(kindLabel('academy_ads_marked_live'), 'Said their Facebook ads are live');
  assert.equal(isQualifying('academy_ads_marked_live'), false);
  assert.equal(isCounted('academy_ads_marked_live'), false);
  assert.ok(!QUALIFYING_KINDS.includes('academy_ads_marked_live' as never));
});
