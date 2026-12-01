/**
 * Batch 69, Phase 6: the billing alerts of ad reports, as rules over injected
 * dependencies (alerts-server.ts wires the live ones), so they run under
 * `node --test`.
 *
 * Four alerts for a failed block payment (rules.ts alertsDue decides when):
 * declined, twelve_hours, two_hours, switched; plus plan_ended_switched when a
 * paid plan ends and the reports run out. Each goes by email (always) and by
 * text (a verified-looking mobile, not stopped, 08:00 to 20:00 UK time).
 *
 *   dedupe key  adrep:<owner>:<block_no>:<kind>:<channel>, claimed by inserting
 *               it first. A send that fails releases its claim so it retries.
 *   email       to the owner's profile email, with its own Resend key. It never
 *               claims a daily slot: billing alerts sit outside the one-email-
 *               a-day cap (src/lib/notify/cap.ts capExempt).
 *   text        outside the window it is NOT claimed, so the next cron run
 *               after 8am sends it (the email has already gone).
 *
 * Wording is drafted for Zac to approve. No landlord, lead or address appears
 * in any alert, and logs carry the owner id and the kind only.
 */
import { capExempt, type BillingKind } from '../notify/cap.ts';
import { OPT_OUT_LINE } from '../sms/gsm.ts';
import { inSendingWindow } from '../sms/uk-time.ts';
import { siteUrl } from '../url.ts';
import type { AlertKind } from './rules.ts';

/** The billing message class (never a SendKind, never a slot) and the purpose on a text. */
export const ALERT_CLASS: BillingKind = 'ad_report_billing';
export const ALERT_SMS_PURPOSE = 'ad_report_billing';

export type AlertSendKind = AlertKind | 'plan_ended_switched';

/** Said in every alert, email and text. */
export const PAUSE_ADS_LINE = 'Pause your ads in Meta now, they are still spending your money.';

export const BILLING_PATH = '/account/billing';
export const REPORTS_PATH = '/leads/ads/reports';

export interface AlertVariant {
  /** A payment was disputed with the bank (the declined alert, in dispute wording). */
  disputed?: boolean;
}

// ─────────────────────────────────────────────────────────── wording

export interface AlertEmailCopy {
  subject: string;
  paragraphs: string[];
}

const FORM_NOW = 'Landlords who arrive from your ads now see a short contact form instead of a report.';
const FORM_SOON = 'when that happens, landlords who arrive from your ads will see a short contact form instead of a report.';

/** The email wording for an alert (DRAFT, for Zac to approve). */
export function alertEmailCopy(kind: AlertSendKind, v: AlertVariant = {}): AlertEmailCopy {
  switch (kind) {
    case 'declined':
      if (v.disputed) {
        return {
          subject: 'A payment for ad reports was disputed',
          paragraphs: [
            'A payment for your ad reports was disputed, so we have put your ad reports on hold for payment.',
            PAUSE_ADS_LINE,
            `If this is not sorted out, ad reports will stop; ${FORM_SOON}`,
            'Please check your card details, or get in touch if you think this is a mistake.',
          ],
        };
      }
      return {
        subject: 'Your card was declined for ad reports',
        paragraphs: [
          'We tried to take payment for your next block of ad reports and your card was declined.',
          PAUSE_ADS_LINE,
          `Update your card to keep ad reports running. If it is not updated in time, ad reports stop and ${FORM_SOON}`,
        ],
      };
    case 'twelve_hours':
      return {
        subject: 'Ad reports stop in about 12 hours',
        paragraphs: [
          'Your card is still declined for ad reports, and they stop in about 12 hours.',
          PAUSE_ADS_LINE,
          `Update your card before then to keep them running. Otherwise, ${FORM_SOON}`,
        ],
      };
    case 'two_hours':
      return {
        subject: 'Ad reports stop in about 2 hours',
        paragraphs: [
          'Your card is still declined for ad reports, and they stop in about 2 hours.',
          PAUSE_ADS_LINE,
          `Update your card now to keep them running. Otherwise, ${FORM_SOON}`,
        ],
      };
    case 'switched':
      return {
        subject: 'Ad reports have stopped',
        paragraphs: [
          'Your card was not updated in time, so ad reports have stopped.',
          FORM_NOW,
          PAUSE_ADS_LINE,
          'Update your card and ad reports start again.',
        ],
      };
    case 'plan_ended_switched':
      return {
        subject: 'Ad reports have stopped',
        paragraphs: [
          'Your paid plan has ended and your remaining ad reports are used up, so ad reports have stopped.',
          FORM_NOW,
          PAUSE_ADS_LINE,
          'Renew your plan to start them again.',
        ],
      };
  }
}

/**
 * The text for an alert: one GSM-7 segment ending with the opt-out line, a
 * short link to /account/billing, plain hyphens only (alerts.test.ts checks
 * every body with bodyProblem at the production site URL).
 */
export function alertSmsBody(kind: AlertSendKind, v: AlertVariant = {}, link: string = siteUrl(BILLING_PATH)): string {
  const head =
    kind === 'declined'
      ? v.disputed
        ? 'Ad reports: payment disputed.'
        : 'Ad reports: card declined.'
      : kind === 'twelve_hours'
        ? 'Ad reports stop in 12 hours.'
        : kind === 'two_hours'
          ? 'Ad reports stop in 2 hours.'
          : kind === 'switched'
            ? 'Ad reports have stopped.'
            : 'Ad reports stopped: plan ended.';
  return `${head} ${PAUSE_ADS_LINE} ${link} ${OPT_OUT_LINE}`;
}

// ─────────────────────────────────────────────────────────── keys

export type AlertChannel = 'email' | 'sms';

/** adrep:<owner>:<block_no>:<kind>:<channel> (plan end uses block 0). */
export function alertKey(ownerId: string, blockNo: number, kind: AlertSendKind, channel: AlertChannel): string {
  return `adrep:${ownerId}:${blockNo}:${kind}:${channel}`;
}

// ─────────────────────────────────────────────────────────── sending

export type EmailOutcome = 'sent' | 'already' | 'no_address' | 'failed' | 'refused';
export type SmsOutcome = 'sent' | 'already' | 'deferred' | 'no_number' | 'stopped' | 'failed' | 'refused';
export interface AlertResult {
  email: EmailOutcome;
  sms: SmsOutcome;
}

export interface AlertContact {
  email: string | null;
  /** A UK mobile in E.164, or null. */
  mobile: string | null;
}

export interface AlertDeps {
  contact(ownerId: string): Promise<AlertContact | null>;
  /** Inserts the key; false when it was already there (on conflict do nothing). */
  claim(key: string, row: { ownerId: string; kind: AlertSendKind; channel: AlertChannel }): Promise<boolean>;
  /** Deletes the key so the send is tried again. */
  release(key: string): Promise<void>;
  sendEmail(p: { to: string; kind: AlertSendKind; variant: AlertVariant; idempotencyKey: string }): Promise<boolean>;
  /** True when the number replied STOP, or when that cannot be read (never text on a guess). */
  smsStopped(phone: string): Promise<boolean>;
  /** `permanent` marks a refusal that retrying cannot fix (the claim stays). */
  sendSms(p: { to: string; body: string }): Promise<{ sent: boolean; permanent?: boolean }>;
}

/**
 * Sends one alert on both channels, each at most once per key. Never throws.
 * `variant.disputed` only changes the wording of 'declined'; it shares the
 * declined key, so a dispute and a decline on one block say it once.
 */
export async function sendAlert(
  ownerId: string,
  blockNo: number,
  kind: AlertSendKind,
  now: Date,
  deps: AlertDeps,
  variant: AlertVariant = {},
): Promise<AlertResult> {
  const out: AlertResult = { email: 'failed', sms: 'failed' };
  // Billing alerts never claim a daily slot: only a class capExempt knows may go this way.
  if (!capExempt(ALERT_CLASS)) return { email: 'refused', sms: 'refused' };
  try {
    const contact = await deps.contact(ownerId);
    if (!contact) return { email: 'no_address', sms: 'no_number' };

    // Email: always.
    if (!contact.email) out.email = 'no_address';
    else {
      const key = alertKey(ownerId, blockNo, kind, 'email');
      if (!(await deps.claim(key, { ownerId, kind, channel: 'email' }))) out.email = 'already';
      else {
        const ok = await deps.sendEmail({ to: contact.email, kind, variant, idempotencyKey: key }).catch(() => false);
        if (ok) out.email = 'sent';
        else {
          await deps.release(key).catch(() => {});
          out.email = 'failed';
        }
      }
    }

    // Text: a number that can be texted, inside the window.
    if (!contact.mobile) out.sms = 'no_number';
    else if (!inSendingWindow(now)) out.sms = 'deferred';
    else if (await deps.smsStopped(contact.mobile)) out.sms = 'stopped';
    else {
      const key = alertKey(ownerId, blockNo, kind, 'sms');
      if (!(await deps.claim(key, { ownerId, kind, channel: 'sms' }))) out.sms = 'already';
      else {
        const r = await deps.sendSms({ to: contact.mobile, body: alertSmsBody(kind, variant) }).catch(() => ({ sent: false }) as { sent: boolean; permanent?: boolean });
        if (r.sent) out.sms = 'sent';
        else if (r.permanent) out.sms = 'refused';
        else {
          await deps.release(key).catch(() => {});
          out.sms = 'failed';
        }
      }
    }
  } catch {
    console.error(`[ad-reports] alert ${kind} for ${ownerId} failed`);
  }
  if (out.email === 'failed' || out.sms === 'failed') console.warn(`[ad-reports] alert ${kind} for ${ownerId}: a send failed, will retry`);
  return out;
}

/** The alert for a block that was declined or disputed (the hook). */
export function onDeclinedAlert(ownerId: string, blockNo: number, opts: { disputed: boolean }, now: Date, deps: AlertDeps): Promise<AlertResult> {
  return sendAlert(ownerId, blockNo, 'declined', now, deps, { disputed: opts.disputed });
}
