/**
 * Batch 68: when a lead database pack fails its checks after the automatic retries, tell the admins ONCE.
 *
 *   alertFailedPack(deps, info)   claim the alert (a conditional update of ad_packs.failure_alerted_at where it is null
 *                                 or older than this run's start, so each failed run is a new episode), and only the
 *                                 call that wins the claim sends ONE email to the admins. A second call
 *                                 finds the claim taken and does nothing. A send that fails gives the claim back so the
 *                                 next failed run tries again. Never throws.
 *
 * The email carries the pack id, the owner id, the company name and the technical failure list (what the checks said:
 * a place and a reason, never a lead, a landlord or a secret). The admin also sees the same list on /admin/ad-packs.
 *
 * Pure: the claim, the address list and the mailer are injected.
 */
export type FailureAlertInfo = {
  packId: string;
  ownerId: string;
  company: string;
  /** "where: detail" lines from the checks (all of them). */
  failures: string[];
  /** ISO time this run began: an alert from an earlier run never blocks this one. */
  runStartedAt: string;
};

export type FailureAlertDeps = {
  /** True when this call took the claim (failure_alerted_at null or before sinceIso). False when already taken. May throw. */
  claim: (packId: string, sinceIso: string) => Promise<boolean>;
  /** Give the claim back (failure_alerted_at null again) after a send that did not go. */
  release: (packId: string) => Promise<void>;
  /** The admin addresses (ADMIN_EMAILS). */
  recipients: () => string[];
  send: (to: string, mail: { subject: string; html: string; text: string; idempotencyKey: string }) => Promise<{ sent: boolean }>;
  log?: (event: string, fields: { packId?: string; code?: string }) => void;
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function failureAlertMail(info: FailureAlertInfo): { subject: string; html: string; text: string } {
  const company = info.company.trim() || 'no company name';
  const subject = `Ad pack failed its checks: ${company}`;
  const list = info.failures.length > 0 ? info.failures : ['No failure was recorded.'];
  const text = [
    'A lead database ad pack failed its checks after the automatic retries. Nothing has gone live and nothing was charged.',
    `Pack: ${info.packId}`,
    `Customer: ${info.ownerId} (${company})`,
    'Failures:',
    ...list.map((l) => `- ${l}`),
    'Retry it from /admin/ad-packs once the cause is fixed.',
  ].join('\n');
  const html =
    `<p>A lead database ad pack failed its checks after the automatic retries. Nothing has gone live and nothing was charged.</p>` +
    `<p>Pack: ${esc(info.packId)}<br>Customer: ${esc(info.ownerId)} (${esc(company)})</p>` +
    `<p>Failures:</p><ul>${list.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` +
    `<p>Retry it from /admin/ad-packs once the cause is fixed.</p>`;
  return { subject, html, text };
}

/** True when an alert email was sent by this call. */
export async function alertFailedPack(deps: FailureAlertDeps, info: FailureAlertInfo): Promise<boolean> {
  const log = deps.log ?? (() => {});
  let claimed = false;
  try {
    claimed = await deps.claim(info.packId, info.runStartedAt);
    if (!claimed) return false;
    const to = deps.recipients();
    if (to.length === 0) {
      await deps.release(info.packId);
      log('failure_alert_no_recipient', { packId: info.packId, code: 'none' });
      return false;
    }
    const mail = failureAlertMail(info);
    let any = false;
    for (const addr of to) {
      const r = await deps.send(addr, { ...mail, idempotencyKey: `ad-pack-failed:${info.packId}:${info.runStartedAt}:${addr}` });
      if (r.sent) any = true;
    }
    if (!any) {
      await deps.release(info.packId);
      log('failure_alert_not_sent', { packId: info.packId, code: 'send_failed' });
      return false;
    }
    return true;
  } catch {
    if (claimed) {
      try {
        await deps.release(info.packId);
      } catch {
        /* the next failed run claims again only if this was released; a stuck claim is visible on the admin screen */
      }
    }
    log('failure_alert_error', { packId: info.packId, code: 'error' });
    return false;
  }
}
