/**
 * Academy Batch 5, Phase S4: two admin emails, each sent ONCE per build.
 *
 *   ready   "Ads ready to upload: <member>"   when a Batch 5 pack is approved   claimed by academy_builds.ready_alerted_at
 *   failed  "Website build failed: <member>"  when go-live rolls back           claimed by academy_builds.failed_alerted_at
 *
 * Same pattern as the failed-pack alert (ad-packs/failure-alert.ts): a conditional update claims the alert ("where the
 * column is null"), only the call that wins sends, and a send that did not go gives the claim back. Never throws. A
 * member with no academy_builds row is not a Batch 5 build: the claim finds nothing and nothing is sent.
 *
 * The email carries the member's name and a link to /admin/academy-builds only: never a lead, an address or any of the
 * site's copy. Pure: the claim, the name, the address list and the mailer are injected.
 */
export type BuildAlertKind = 'ready' | 'failed';

export type BuildAlertDeps = {
  /** True when this call took the claim (the column was null). False when taken, or when the owner has no build row. May throw. */
  claim: (ownerId: string, kind: BuildAlertKind) => Promise<boolean>;
  release: (ownerId: string, kind: BuildAlertKind) => Promise<void>;
  /** The member's name, or null. */
  memberName: (ownerId: string) => Promise<string | null>;
  recipients: () => string[];
  send: (to: string, mail: { subject: string; html: string; text: string; idempotencyKey: string }) => Promise<{ sent: boolean }>;
  /** Absolute address of the admin page. */
  adminUrl: () => string;
  log?: (event: string, fields: { ownerId?: string; code?: string }) => void;
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const CLAIM_COLUMN: Record<BuildAlertKind, 'ready_alerted_at' | 'failed_alerted_at'> = { ready: 'ready_alerted_at', failed: 'failed_alerted_at' };

export function buildAlertMail(kind: BuildAlertKind, member: string, url: string): { subject: string; html: string; text: string } {
  const name = member.trim() || 'an academy member';
  const subject = kind === 'ready' ? `Ads ready to upload: ${name}` : `Website build failed: ${name}`;
  const line = kind === 'ready' ? `${name}'s three ads are approved and ready for them to upload to Facebook.` : `${name}'s website did not go live and was put back in preview, so it needs a look.`;
  return { subject, text: `${line}\nSee it on the academy builds page: ${url}`, html: `<p>${esc(line)}</p><p><a href="${esc(url)}">Academy builds</a></p>` };
}

/** True when an email was sent by this call. */
export async function alertBuild(deps: BuildAlertDeps, kind: BuildAlertKind, ownerId: string): Promise<boolean> {
  const log = deps.log ?? (() => {});
  let claimed = false;
  try {
    claimed = await deps.claim(ownerId, kind);
    if (!claimed) return false;
    const to = deps.recipients();
    if (to.length === 0) {
      await deps.release(ownerId, kind);
      log('build_alert_no_recipient', { ownerId, code: 'none' });
      return false;
    }
    const mail = buildAlertMail(kind, (await deps.memberName(ownerId)) ?? '', deps.adminUrl());
    let any = false;
    for (const addr of to) {
      const r = await deps.send(addr, { ...mail, idempotencyKey: `academy-build-${kind}:${ownerId}:${addr}` });
      if (r.sent) any = true;
    }
    if (!any) {
      await deps.release(ownerId, kind);
      log('build_alert_not_sent', { ownerId, code: 'send_failed' });
      return false;
    }
    return true;
  } catch {
    log('build_alert_error', { ownerId, code: 'error' });
    if (claimed) {
      try {
        await deps.release(ownerId, kind);
      } catch {
        // The claim stays taken; a missed email is better than a repeated one.
      }
    }
    return false;
  }
}
