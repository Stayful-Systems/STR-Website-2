/**
 * Every kind of activity the log records, and what each one counts for.
 *
 *   qualifying  counts towards weekly active: something a signed-in member
 *               did in the app. An email or text click, an answer given on
 *               the public pick page, or anything the system did on the
 *               member's behalf does not.
 *   counted     counts as an action: actions per visit, and the actions
 *               column of the drill-down on /admin/weekly-active.
 *
 * Adding a kind is one line here. The database does not check kinds, so no
 * schema change is needed. A kind that is not here cannot be logged: the
 * type refuses it, and so does the check in event.ts.
 *
 * Pure: no network, no database, no server-only.
 */

export interface KindInfo {
  qualifying: boolean;
  counted: boolean;
  /** What the member did, for the admin drill-down. */
  label: string;
}

const inApp = (label: string): KindInfo => ({ qualifying: true, counted: true, label });
const recordOnly = (label: string): KindInfo => ({ qualifying: false, counted: false, label });

export const ACTIVITY_KINDS = {
  // Looking
  today_view: inApp('Viewed Today'),
  deal_view: inApp('Looked at a deal'),
  report_view: inApp('Opened a saved report'),
  // Batch 21 (E6): the Explorer (its search and area pages) and My deals on screen, once a UK day each.
  explorer_view: inApp('Looked at the Market Explorer'),
  // Batch 28: the Explorer's "Buy to let" view switched on (record only: the Explorer on screen already counts).
  explorer_btl_toggle: recordOnly('Switched the Market Explorer to Buy to let'),
  my_deals_view: inApp('Looked at My deals'),
  // Batch 22e: Home on screen, once a UK day. Login lands there, so from Review R3 (R3-63 / R2-56) it is record
  // only: logging in is not being active (the Home-only section of /admin/weekly-active went with it).
  home_view: recordOnly('Looked at Home'),
  // Batch 22e: a change to the Browse filters (a deliberate choice, so it counts).
  browse_filter: inApp('Changed the Browse filters'),
  // Batch 22e: a Home tile or "This week" item tapped. Record only: the page it opens logs its own view.
  home_tile_tap: recordOnly('Tapped a Home tile'),
  home_feed_tap: recordOnly('Tapped a "This week" item on Home'),
  // Batch 30: "Not now" on Home's "What's holding you back?" card. Record only: it never counts towards weekly active.
  home_blocker_dismissed: recordOnly('Closed the "What’s holding you back?" card on Home'),

  // Deals
  keep: inApp('Kept a deal'),
  pass: inApp('Passed on a deal'),
  reaction_clear: inApp('Took back a Keep or Pass'),
  pass_reasons: inApp('Said why they passed'),
  deal_open: inApp('Opened a deal'),
  deal_share: inApp('Shared a deal'),
  stage_move: inApp('Moved a deal to a new stage'),
  next_step: inApp('Used a next-step tool'),

  // Reports and listings
  report_run: inApp('Ran a report'),
  report_deleted: inApp('Deleted a report'),
  pdf_download: inApp('Downloaded a PDF'),
  listing_check: inApp('Checked a listing link'),
  quick_estimate: inApp('Ran a quick estimate'),
  listing_notes: inApp('Wrote notes on a listing'),
  listing_removed: inApp('Removed a listing'),
  listing_share: inApp('Shared a listing'),

  // Areas, goals and picks
  area_saved: inApp('Starred an area'),
  area_removed: inApp('Unstarred an area'),
  goals_saved: inApp('Saved their goals'),
  goals_cleared: inApp('Cleared their goals'),
  welcome_completed: inApp('Answered the welcome questions'),
  pick_feedback: inApp('Answered a daily pick'),
  pick_saved: inApp('Saved a daily pick to My deals'),
  management_enquiry: inApp('Asked about management'),

  // Account
  notification_settings: inApp('Changed a notification setting'),
  sms_verified: inApp('Verified a mobile for texts'),
  team_invite: inApp('Invited a team member'),
  team_join: inApp('Joined a team'),
  // Batch 21 (E18): leaving or removing, and connecting the extension, are the member's doing too.
  team_leave: inApp('Left a team'),
  team_remove: inApp('Removed a team member'),
  extension_connected: inApp('Connected the browser extension'),

  // Batch 21 (E5): Leads (funnel owners). Lead and funnel ids, the action and a stage name only.
  lead_action: inApp('Worked a lead'),
  funnel_edited: inApp('Set up or changed a funnel'),
  api_key_created: inApp('Created an API key'),
  // Batch 32: a confirmed link to the operator's lead database account (record only: no other new member action).
  leaddb_connected: recordOnly('Connected the lead database'),
  // Batch 38: the ad pack (src/app/leads/ads). Approving it is the operator's own decision, so it counts; copying a text
  // is only recorded (extras: the ad code, the angle, the kind of text and its position, never the text itself).
  ad_pack_approved: inApp('Approved their ad pack'),
  ad_text_copied: recordOnly('Copied an ad text'),
  // Batch 35: the owner's Facebook lead form sheet became active (a test row was read). Record only; extras: the link id.
  ad_sheet_connected: recordOnly('Connected their Facebook lead form sheet'),
  // Batch 35: opened "Your ads" (which ad brought the meetings and signings). Record only; extras: counts, never a lead.
  ad_ranking_viewed: recordOnly('Looked at which of their ads brought leads'),
  // Academy Batch 5: a done-for-you website member tapped "My ads are live". Record only; extras: none.
  academy_ads_marked_live: recordOnly('Said their Facebook ads are live'),

  // Batch 70: the Reports tab. Opening it and downloading from it count as using the app.
  reports_tab_opened: inApp('Opened their Reports tab'),
  report_pdf_downloaded: inApp('Downloaded a report PDF'),
  reports_zip_downloaded: inApp('Downloaded reports as a zip'),

  // Money
  topup: inApp('Topped up'),
  auto_topup_settings: inApp('Changed auto top-up'),
  credit_code_redeemed: inApp('Redeemed a credit code'),
  plan_start: inApp('Started a plan'),
  plan_change: inApp('Changed plan'),
  plan_pause: inApp('Paused their plan'),
  plan_resume: inApp('Resumed their plan'),
  plan_cancel: inApp('Cancelled their plan'),
  plan_cancel_undone: inApp('Kept their plan after cancelling'),
  // Batch 34b: plan credit left unspent (src/lib/credit/rollover.ts). Record only: the system emailed the
  // member, or expired earlier months' plan credit after the final warning; neither is the member doing anything.
  credit_idle_reminder: recordOnly('Was sent a reminder about unspent plan credit'),
  credit_idle_expired: recordOnly('Had unspent plan credit from earlier months expire'),
  // Batch 31a: an Academy purchase linked to the account started its free Pro months (src/lib/academy/link.ts).
  academy_trial_started: inApp('Academy trial started'),

  // Batch 10 (registered here so it never has to edit this folder)
  full_analysis: inApp('Bought a full analysis'),
  pmi_addon: inApp('Added PMI data'),
  reminder_acted: inApp('Acted on a reminder'),
  reminder_shown: recordOnly('Was shown a reminder'),

  // Batch 12: the profile quiz (logged from src/lib/profile/server.ts).
  // Question ids only, never an answer. Batch 21 (E1, Q15): opening the quiz
  // is where every new sign-in is sent, so it is recorded, never weekly
  // active; the first answer is the first thing a member does.
  profile_started: recordOnly('Started the profile quiz'),
  profile_answered: inApp('Answered a profile question'),
  profile_not_sure: inApp('Said "not sure" to a profile question'),
  profile_finish_later: inApp('Left the profile quiz for later'),
  profile_resumed: recordOnly('Came back to the profile quiz'),
  profile_completed: inApp('Completed their profile'),
  profile_viewed: inApp('Viewed their profile'),
  profile_edited: inApp('Changed a profile answer'),
  profile_reminder_collapsed: inApp('Collapsed the profile reminder'),
  profile_reminder_tapped: inApp('Tapped the profile reminder'),
  profile_reminder_shown: recordOnly('Was shown the profile reminder'),
  profile_email_click: recordOnly('Opened their profile from the daily email'),

  // Saved profiles (Batch 13, src/lib/profiles). Ids only in extras, never a profile's name.
  saved_profile_created: inApp('Created a saved profile'),
  saved_profile_renamed: inApp('Renamed a saved profile'),
  saved_profile_switched: inApp('Switched saved profile'),
  saved_profile_paused: inApp('Paused a saved profile'),
  saved_profile_resumed: inApp('Resumed a saved profile'),
  saved_profile_deleted: inApp('Deleted a saved profile'),
  // Batch 22d: "Start again" on the profile (extras: answers, deals_kept, deals_cleared).
  profile_reset: inApp('Started their profile again'),

  // Batch 14: tailoring (src/lib/tailoring). Criterion keys and steps only, never an answer.
  tailoring_mode: inApp('Switched a must-have or nice-to-have'),
  tailoring_widen: inApp('Widened their search from Today'),
  tailoring_widen_shown: recordOnly('Was shown ways to widen their search'),
  tailoring_prompt: inApp('Answered a profile check on Today'),
  tailoring_prompt_shown: recordOnly('Was shown a profile check on Today'),
  leads_upsell_clicked: inApp('Tapped the Leads card on Today'),

  // Batch 17: Project deals (src/lib/project). Deal ids and line keys only, never a figure.
  project_view: inApp('Looked at a Project deal'),
  project_working: inApp('Opened a Project deal’s working'),
  project_line_edit: inApp('Changed a line of a Project deal’s works'),
  project_line_add: inApp('Added a line to a Project deal’s works'),
  project_lock: inApp('Locked their figures for a Project deal'),
  project_unlock: inApp('Unlocked their figures for a Project deal'),

  // Batch 18: feedback and announcements (src/lib/feedback). Ids, the kind of
  // report and counts only: never what a member wrote or the page they were on.
  feedback_opened: inApp('Opened the feedback form'),
  feedback_sent: inApp('Sent a bug report or idea'),
  announcement_shown: recordOnly('Was shown an announcement'),
  announcement_dismissed: inApp('Dismissed an announcement'),
  announcement_clicked: inApp('Opened an announcement'),
  feedback_email_click: recordOnly('Opened their feedback from a status email'),

  // Batch 19: a signed-in member's cookie choice (src/lib/tracking). The
  // choice and where it was made only. Recorded, never weekly active: the
  // proof of consent itself is consent_records.
  cookie_choice: recordOnly('Made a cookie choice'),

  // Batch 20: the starter pack and the low-credit decision (src/lib/starter-pack,
  // src/lib/credit). Buying and choosing count; being shown and "Not now" are
  // recorded only.
  starter_pack: inApp('Bought the starter pack'),
  starter_pack_not_now: recordOnly('Said "not now" to the starter pack'),
  starter_pack_shown: recordOnly('Was shown the starter pack'),
  // Batch 29: the one-off "start Starter or top up and your bonus stops expiring" offer at £15 (record only).
  pack_offer_shown: recordOnly('Was shown the starter pack offer to keep their bonus'),
  pack_offer_accepted: recordOnly('Paid again after the starter pack offer to keep their bonus'),
  low_credit_starter: inApp('Chose Starter when credit was low'),
  low_credit_topup: inApp('Chose a top-up when credit was low'),

  // Batch 22: the signup reveal and Stayful Intelligence
  reveal_viewed: inApp('Saw their signup matches'),
  deep_search_run: inApp('Ran a deep search'),

  // Recorded, but not the member doing something in the app
  email_click: recordOnly('Came in from an email'),
  sms_click: recordOnly('Came in from a text'),
  email_feedback: recordOnly('Answered a pick from the email'),
  email_settings: recordOnly('Changed a setting from an email'),
  checklist_step: recordOnly('Completed a first-week step'),
  auto_topup: recordOnly('Was topped up automatically'),
  topup_unknown: recordOnly('Topped up (before tracking)'),
  welcome_skipped: recordOnly('Skipped the welcome questions'),
  extension_check: recordOnly('Checked a listing in the browser extension'),
  api_report: recordOnly('Ran a report through the API'),
  // Batch 21 (E17, E18): a STOP or START by text, and a PDF fetched through the API.
  sms_stop: recordOnly('Texted STOP'),
  sms_start: recordOnly('Texted START'),
  api_pdf: recordOnly('Downloaded a PDF through the API'),
  // Batch 22: opening the Stayful Intelligence view from the header, asking it a question, a what-if preview, the deep-search line shown.
  si_view: recordOnly('Looked at Stayful Intelligence'),
  // Batch 22f: management companies (src/lib/management, src/app/leads/setup).
  // All record only; lead_action stays the weekly-active kind for leads. A
  // charged funnel lead keeps its owner out of Re-engage (ENGAGED_EXTRA_KINDS)
  // without counting as active. The marketing page's views are an anonymous
  // count (mc_page_views), not activity: a visitor has no account.
  mc_signup: recordOnly('Signed up as a management company'),
  funnel_setup_step: recordOnly('Finished a step of the lead form setup'),
  funnel_live: recordOnly('Put a lead form live for the first time'),
  funnel_demo_emailed: recordOnly('Emailed themselves the demo landlord report'),
  funnel_snippet_copied: recordOnly('Copied their lead form link, button or embed'),
  funnel_lead_charged: recordOnly('Was charged for a funnel lead'),
  // Batch 31: a member approved their customer website to go live (src/lib/websites). Record only: weekly active is unchanged.
  website_approved: recordOnly('Approved their website to go live'),
  // Batch 33: a member picked a web address (a .co.uk) for their website (src/lib/domains). Record only: weekly active is unchanged.
  website_domain_chosen: recordOnly('Chose a web address for their website'),
  // Batch 36: a change request for their website, and switching a switched-off website back on (src/lib/websites). Record only.
  website_change_requested: recordOnly('Asked for a change to their website'),
  website_switched_on: recordOnly('Switched their website back on'),
  website_transfer_requested: recordOnly('Asked to take their website'),
  // Batch 23b: the morning briefing (src/lib/briefing). Record only: Today's
  // own views already count, and weekly active is unchanged.
  briefing_seen: recordOnly('Saw their morning briefing'),
  briefing_played: recordOnly('Played their morning briefing aloud'),
  briefing_feedback: recordOnly('Said whether their morning briefing was useful'),
  // Batch 24: what Stayful Intelligence remembers about a member (src/lib/knowledge/facts-*).
  // All record only: weekly active is unchanged.
  si_fact_confirmed: recordOnly('Said yes to Stayful Intelligence remembering something'),
  si_facts_viewed: recordOnly('Looked at what Stayful Intelligence remembers'),
  si_fact_deleted: recordOnly('Deleted something Stayful Intelligence remembered'),
  // Batch 25: standout deals (src/lib/standout). All record only: something
  // Stayful Intelligence did for the member, never something they did. Opening
  // a saved deal (deal_open), moving it (stage_move) and "Not for me" (pass)
  // are the member's own kinds and count as before.
  si_auto_saved: recordOnly('Had a standout deal saved to My deals by Stayful Intelligence'),
  si_deal_call: recordOnly('Was rung by Stayful Intelligence about a standout deal'),
  si_deal_call_missed: recordOnly('Missed a call from Stayful Intelligence about a standout deal'),
  si_nudge_sent: recordOnly('Was sent the auto top-up nudge'),
  // Batch 26: the typed chat (src/lib/chat). A question asked in the full
  // Stayful Intelligence view counts towards weekly active (Zac, 29 Sep); a
  // quick answer from the header eye is record only. Extras carry the outcome
  // only, never anything typed. A button tapped from an answer counts as its
  // own kind on the page it opens.
  si_chat_full: inApp('Asked Stayful Intelligence a question'),
  si_chat_quick: recordOnly('Asked Stayful Intelligence a quick question'),
  // Review R3 (R3-92): the other things a member does in the chat, record only.
  si_chat_unhappy: recordOnly('Said an answer was not helpful'),
  si_chat_history_deleted: recordOnly('Deleted their chat history'),
  si_fact_declined: recordOnly('Said no to Stayful Intelligence remembering something'),
  // Batch 69: ad reports (src/lib/ad-reports). Record only.
  ad_reports_switched_on: recordOnly('Switched on ad reports'),
  ad_report_card_added: recordOnly('Added a card for ad reports'),
} as const satisfies Record<string, KindInfo>;

export type ActivityKind = keyof typeof ACTIVITY_KINDS;

const KIND_SET: ReadonlySet<string> = new Set(Object.keys(ACTIVITY_KINDS));

export function isActivityKind(v: unknown): v is ActivityKind {
  return typeof v === 'string' && KIND_SET.has(v);
}

/** Kinds that count towards weekly active. */
export const QUALIFYING_KINDS: readonly ActivityKind[] = (Object.keys(ACTIVITY_KINDS) as ActivityKind[]).filter((k) => ACTIVITY_KINDS[k].qualifying);

/** Kinds that count as an action. */
export const COUNTED_KINDS: readonly ActivityKind[] = (Object.keys(ACTIVITY_KINDS) as ActivityKind[]).filter((k) => ACTIVITY_KINDS[k].counted);

export function isQualifying(kind: string): boolean {
  return isActivityKind(kind) && ACTIVITY_KINDS[kind].qualifying;
}

export function isCounted(kind: string): boolean {
  return isActivityKind(kind) && ACTIVITY_KINDS[kind].counted;
}

/** "Kept a deal"; an unknown kind (an old row, a later batch's) reads as itself. */
export function kindLabel(kind: string): string {
  return isActivityKind(kind) ? ACTIVITY_KINDS[kind].label : kind.replace(/_/g, ' ');
}

/** Who made a subscription change, as billing/subscription-events.ts records it (SubEventSource). */
export type PlanChangeSource = 'self_serve' | 'portal' | 'stripe' | 'manual' | 'backfill';

/**
 * A subscription change (billing/subscription-events.ts kinds) as an
 * activity, or null when it is not something the member did: a plan ending
 * at the end of its term, a failed or recovered payment, or a resume Stripe
 * reports on its own (that may be the pause simply running out). A start is
 * the member's whoever reports it (Stripe is the only place it is seen),
 * unless the plan was granted by hand.
 *
 * Batch 21 (E15, E19, E20): a pause, a resume, a plan change or a
 * cancellation (and its reversal) is the member's only when they made it
 * themselves, in the app (self_serve) or in Stripe's portal; seen from
 * Stripe otherwise it may be the admin's in the dashboard, and the app has
 * already logged its own, so Stripe's copy is not logged twice. The webhook
 * now passes each event's own source (src/lib/stripe/webhook.ts
 * logPlanActivity): a cancellation booked in the portal, which is the
 * member's and which the app never sees, carries a portal source and is
 * kept, while one made in the dashboard — which Stripe reports with no
 * portal feedback, so the webhook labels it 'stripe' — is not.
 */
export function planActivityKind(subscriptionEvent: string, source: PlanChangeSource): ActivityKind | null {
  if (source === 'manual' || source === 'backfill') return null;
  const own = source === 'self_serve' || source === 'portal';
  switch (subscriptionEvent) {
    case 'started':
      return 'plan_start';
    case 'plan_changed':
      return own ? 'plan_change' : null;
    case 'paused':
      return own ? 'plan_pause' : null;
    case 'cancel_scheduled':
      return own ? 'plan_cancel' : null;
    case 'cancel_reverted':
      return own ? 'plan_cancel_undone' : null;
    case 'resumed':
      return own ? 'plan_resume' : null;
    default:
      return null;
  }
}
