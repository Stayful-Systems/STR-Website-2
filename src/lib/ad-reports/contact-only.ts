/**
 * Batch 69 (Phase 5): the contact-only form for ad traffic. Pure: no I/O.
 *
 * When a member's ad reports cannot run (the plan ended, ad reports are off with
 * no slots left, or a failed payment has run past its grace) a landlord who
 * arrives from the member's own ad leaves their details instead of getting a
 * report. The wording is neutral on purpose: nothing about payment, cards or
 * money reaches a landlord. DRAFT wording, Zac approves before merge.
 */
import { normaliseMobile } from '../credit/abuse.ts';
import { normalisePostcode } from '../market/goals.ts';
import { isUkPhone } from '../websites/checks.ts';
import { switchAt, type AdAccountState } from './rules.ts';

export const CONTACT_ONLY_TITLE = 'Leave your details';
export const CONTACT_ONLY_BODY = "We're not running reports right now. Leave your details and we'll be in touch.";
export const CONTACT_ONLY_THANKS = "Thanks, we'll be in touch soon.";

export type AdRouteMode = 'full' | 'contact_only';

/**
 * Which form an ad landlord gets. `contact_only` when the account says so, when
 * it is off or ended with no slot left, or when a failed payment is past its
 * grace (the cron may not have flipped the state yet). Anything else is `full`:
 * the SQL reserve still holds a report the account cannot run.
 */
export function adRouteMode(o: {
  state: AdAccountState;
  switchedOn: boolean;
  left: number;
  failedAt: Date | null;
  now: Date;
  graceHours: number;
}): AdRouteMode {
  if (o.state === 'contact_only') return 'contact_only';
  if ((o.state === 'off' || o.state === 'plan_ended') && o.left <= 0) return 'contact_only';
  if (o.state === 'payment_failed' && o.failedAt && o.now.getTime() >= switchAt(o.failedAt, o.graceHours).getTime()) return 'contact_only';
  return 'full';
}

export type ContactFormCode = 'bad_body' | 'bad_name' | 'bad_phone' | 'bad_postcode' | 'no_consent';

export type ContactForm =
  | { ok: true; clean: { name: string; phone: string; postcode: string } }
  | { ok: false; code: ContactFormCode };

/** Validates the contact-only submission. Codes only: no value is echoed back. */
export function parseContactForm(body: unknown): ContactForm {
  if (!body || typeof body !== 'object') return { ok: false, code: 'bad_body' };
  const b = body as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 1 || name.length > 80) return { ok: false, code: 'bad_name' };
  const phoneRaw = typeof b.phone === 'string' ? b.phone : '';
  const phone = isUkPhone(phoneRaw) ? normaliseMobile(phoneRaw) : null;
  if (!phone) return { ok: false, code: 'bad_phone' };
  const postcode = typeof b.postcode === 'string' ? normalisePostcode(b.postcode) : null;
  if (!postcode) return { ok: false, code: 'bad_postcode' };
  if (b.consent !== true) return { ok: false, code: 'no_consent' };
  return { ok: true, clean: { name, phone, postcode } };
}
