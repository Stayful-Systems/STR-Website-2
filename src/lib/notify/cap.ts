/**
 * The email cap, as rules: which slot each kind of member email takes, which
 * slots a day has, and the keys that make a send impossible to repeat.
 *
 * A member gets at most ONE non-billing email a day and, on Mondays, TWO:
 *
 *   daily   Today's 5, the changes-only email, the picks-paused letter, an
 *           admin notice, the £5 low-credit decision sent alone (Batch 20).
 *           Whichever claims the day's slot first is the one that goes; the
 *           others bundle into it or wait for tomorrow.
 *   weekly  Your week, Mondays only.
 *
 * The record behind the rules is notification_sends (supabase/schema.sql);
 * every capped sender claims through ./sends.ts. Billing and receipt emails
 * are never capped and never go through here.
 *
 * Pure, so the rules are tested once.
 */
import { randomBytes } from 'node:crypto';
import type { NotificationKey } from '../notifications/registry.ts';

export type Slot = 'daily' | 'weekly';

/**
 * Batch 23: 'si_call' is a Stayful Intelligence call (or its missed-call
 * email). Calls override the cap: they claim the day's slot when it is free
 * and go anyway when it is not, so the day's later capped emails move to the
 * next day (src/lib/voice/cap-server.ts).
 */
export type SendKind = 'todays_5' | 'deal_changes' | 'picks_paused' | 'your_week' | 'notice' | 'low_credit' | 'si_call' | 'academy_reminder' | 'credit_idle' | 'credit_idle_final' | 'website_grace' | 'ad_sheet_quiet';

export const SLOT_FOR: Readonly<Record<SendKind, Slot>> = {
  todays_5: 'daily',
  deal_changes: 'daily',
  picks_paused: 'daily',
  notice: 'daily',
  low_credit: 'daily',
  si_call: 'daily',
  academy_reminder: 'daily',
  credit_idle: 'daily',
  credit_idle_final: 'daily',
  website_grace: 'daily',
  ad_sheet_quiet: 'daily',
  your_week: 'weekly',
};

export function slotFor(kind: SendKind): Slot {
  return SLOT_FOR[kind];
}

/**
 * The switches behind each email: what one-click unsubscribe turns off, so
 * that "stop these emails" really stops that email. Your week goes when its
 * missed-deals or areas section has something to say, so both go off.
 */
export const SWITCHES_BEHIND: Readonly<Record<SendKind, readonly NotificationKey[]>> = {
  todays_5: ['daily_picks'],
  deal_changes: ['deal_changes'],
  picks_paused: ['credit_alerts'],
  your_week: ['weekly_missed', 'weekly_alerts'],
  notice: ['daily_picks'],
  low_credit: ['credit_alerts'],
  // Missed-call emails carry no unsubscribe token; calls are switched off in Notifications.
  si_call: ['si_calls'],
  // A billing notice (the Academy's free months ending, src/lib/academy/
  // reminders-run.ts): it counts toward the one-a-day cap but carries no
  // unsubscribe, so there is no switch behind it (Zac, Batch 31a).
  academy_reminder: [],
  // Batch 34b: the 3- and 6-month "your credit is waiting" reminders sit behind
  // the credit alerts switch like the other credit emails.
  credit_idle: ['credit_alerts'],
  // Batch 34b: the final warning before earlier months' plan credit expires is
  // a billing notice (src/lib/email/credit-idle.ts): capped, but opt-outs never
  // block it, so there is no switch behind it.
  credit_idle_final: [],
  // Batch 36: the website warning and switched-off emails are service notices like billing
  // (src/lib/email/website-grace.ts): capped, but opt-outs never block them.
  website_grace: [],
  // Batch 35: the "no Facebook leads for N days" email (src/lib/ad-sheets/quiet.ts) is a service notice
  // about the operator's own lead form: capped, but opt-outs never block it, so no switch behind it.
  ad_sheet_quiet: [],
};

/**
 * Batch 69: the billing message class. A card-payment alert for ad reports
 * (src/lib/ad-reports/alerts.ts) goes out beside the cap, not through it: it
 * claims no slot and counts toward nothing, because the member's money is
 * moving. It is deliberately NOT a SendKind (so it has no SLOT_FOR entry and
 * can never be claimed by mistake), and only the ad report alerts may use it.
 */
export const BILLING_KINDS = ['ad_report_billing'] as const;
export type BillingKind = (typeof BILLING_KINDS)[number];

/** True only for a billing kind. Every SendKind is capped, so this is false for all of them. */
export function capExempt(kind: string): boolean {
  return (BILLING_KINDS as readonly string[]).includes(kind);
}

/** The day a send counts against: the UTC date, as the picks' "sent today" guard counts it. */
export function capDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Monday by the same UTC day. */
export function isCapMonday(now: Date = new Date()): boolean {
  return now.getUTCDay() === 1;
}

/** Whether this slot exists today: the daily one always, the weekly one on Mondays. */
export function slotAllowed(slot: Slot, now: Date = new Date()): boolean {
  return slot === 'daily' || isCapMonday(now);
}

/** How many capped emails a member may get today. */
export function maxSendsOn(now: Date = new Date()): number {
  return isCapMonday(now) ? 2 : 1;
}

/**
 * Resend's Idempotency-Key for a send: the slot itself. Resend keeps a key
 * for 24 hours and will neither send the same request twice nor accept a
 * different email under the same key, so even a second writer that got past
 * the table could not put a second daily email in the member's inbox.
 */
export function sendKey(slot: Slot, userId: string, day: string, channel = 'email'): string {
  return `${channel}/${slot}/${day}/${userId}`;
}

/** The one-click unsubscribe token a send carries (24 random bytes, base64url, as a pick token). */
export function newSendToken(): string {
  return randomBytes(24).toString('base64url');
}

export const SEND_TOKEN = /^[A-Za-z0-9_-]{24,64}$/;

export function isSendToken(v: unknown): v is string {
  return typeof v === 'string' && SEND_TOKEN.test(v);
}

/** A key for an admin test send: never the member's real slot. */
export function testSendKey(nonce: string): string {
  return `test/${nonce}`;
}
