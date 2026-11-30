import 'server-only';

import { sendEmail, isEmailConfigured } from './send';
import { escapeHtml } from './escape';
import { siteUrl, manageNotificationsUrl } from '../url';
import { alertEmailCopy, BILLING_PATH, REPORTS_PATH, type AlertSendKind, type AlertVariant } from '../ad-reports/alerts.ts';

/**
 * Batch 69: ad report emails (Resend). Plain and short. They carry a count, an
 * amount and a link, never a landlord, an address or a lead. Sending never
 * throws; a false means it did not go.
 */

function layout(
  title: string,
  paragraphs: string[],
  cta: { label: string; path: string },
  secondary?: { label: string; path: string },
): { html: string; text: string } {
  const url = siteUrl(cta.path);
  const url2 = secondary ? siteUrl(secondary.path) : null;
  const html = `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;background:#f6f5f0;padding:24px;color:#1f2a1d">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;border:1px solid #e5e3da">
<h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(title)}</h1>
${paragraphs.map((p) => `<p style="font-size:15px;line-height:1.5;margin:0 0 12px">${escapeHtml(p)}</p>`).join('')}
<p style="margin:20px 0 0"><a href="${url}" style="display:inline-block;background:#2E3D2B;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">${escapeHtml(cta.label)}</a></p>
${secondary && url2 ? `<p style="font-size:14px;margin:12px 0 0"><a href="${url2}" style="color:#2E3D2B">${escapeHtml(secondary.label)}</a></p>` : ''}
<p style="font-size:12px;color:#6b7280;margin:24px 0 0">Stayful · <a href="${manageNotificationsUrl()}" style="color:#6b7280">Manage notifications</a></p>
</div></body></html>`;
  const text = `${title}\n\n${paragraphs.join('\n\n')}\n\n${cta.label}: ${url}\n${secondary && url2 ? `${secondary.label}: ${url2}\n` : ''}\nManage notifications: ${manageNotificationsUrl()}\n`;
  return { html, text };
}

function pounds(pence: number): string {
  const p = Math.round(pence);
  return p % 100 === 0 ? `£${p / 100}` : `£${(p / 100).toFixed(2)}`;
}

/** The receipt for one block: "Ad reports: 10 reports added". */
export function adReportReceiptContent(opts: { size: number; amountPence: number }): { subject: string; html: string; text: string } {
  const subject = `Ad reports: ${opts.size} reports added`;
  const body = layout(subject, [
    `We took ${pounds(opts.amountPence)} from your saved card and added ${opts.size} reports to your ad reports.`,
    'They are used one at a time, as people reach a report from your ads.',
  ], { label: 'See your ad reports', path: '/leads/ads/reports' });
  return { subject, ...body };
}

export async function adReportReceiptEmail(to: string | null | undefined, opts: { size: number; amountPence: number }): Promise<boolean> {
  if (!to || !isEmailConfigured()) return false;
  const c = adReportReceiptContent(opts);
  const res = await sendEmail({ to, subject: c.subject, html: c.html, text: c.text });
  return res.sent;
}

/** To the admins when a block payment is disputed: the member id and block number only. */
export function adReportDisputeAdminContent(opts: { ownerId: string; blockNo: number }): { subject: string; html: string; text: string } {
  const subject = 'Ad reports: a block payment was disputed';
  const body = layout(subject, [
    `Member ${opts.ownerId} disputed the payment for ad report block ${opts.blockNo}. Their ad reports are on payment failed.`,
  ], { label: 'Open ad packs', path: '/admin/ad-packs' });
  return { subject, ...body };
}

export async function adReportDisputeAdminEmail(to: string[], opts: { ownerId: string; blockNo: number }): Promise<void> {
  if (to.length === 0 || !isEmailConfigured()) return;
  const c = adReportDisputeAdminContent(opts);
  for (const addr of to) await sendEmail({ to: addr, subject: c.subject, html: c.html, text: c.text }).catch(() => {});
}

/**
 * The four billing alerts (declined, 12 hours, 2 hours, switched) and the plan
 * ended one. DRAFT wording for Zac to approve; it lives in ad-reports/alerts.ts
 * (alertEmailCopy) so it can be tested. No landlord, lead or address.
 */
export function adReportAlertContent(kind: AlertSendKind, variant: AlertVariant = {}): { subject: string; html: string; text: string } {
  const copy = alertEmailCopy(kind, variant);
  const body = layout(
    copy.subject,
    copy.paragraphs,
    { label: 'Update your card', path: BILLING_PATH },
    { label: 'See your ad reports', path: REPORTS_PATH },
  );
  return { subject: copy.subject, ...body };
}

/** Sends one alert email under its own Resend key. True when it went (or Resend already had it). */
export async function adReportAlertEmail(
  to: string,
  kind: AlertSendKind,
  opts: AlertVariant & { idempotencyKey: string },
): Promise<boolean> {
  if (!to || !isEmailConfigured()) return false;
  const c = adReportAlertContent(kind, { disputed: opts.disputed });
  const res = await sendEmail({ to, subject: c.subject, html: c.html, text: c.text, idempotencyKey: opts.idempotencyKey });
  return res.sent;
}
