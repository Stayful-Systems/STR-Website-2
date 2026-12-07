import 'server-only';

import { createAdminClient } from '../supabase/admin';
import { isEmailConfigured, sendEmail } from '../email/send';
import { brandedFrom } from '../email/from';
import { renderWebsiteGraceEmail } from '../email/website-grace';
import { lostEmailCopy } from './sheet-guard.ts';

/**
 * 2 Dec 2026: one email when a lead database customer's connected lead form sheet is lost (sheet-guard.ts: it was active
 * once and now is not). Claimed by stamping ad_sheet_links.lost_notified_at first (guarded on it being empty), released
 * when the send fails; reset when the sheet is active again (import-server activateLink), so a later loss emails again.
 * Only owners with a lead database ad account. Logs a link id and a code at most.
 */
export async function runLostNotices(opts: { dry?: boolean } = {}): Promise<{ due: number; sent: number; failed: number }> {
  const db = createAdminClient();
  const out = { due: 0, sent: 0, failed: 0 };
  const { data, error } = await db.from('ad_sheet_links').select('id, owner_id').eq('ever_active', true).neq('state', 'active').is('lost_notified_at', null).limit(100);
  if (error) {
    console.error('[ad-sheets] lost read failed:', error.code ?? 'error');
    return out;
  }
  for (const link of (data ?? []) as { id: string; owner_id: string }[]) {
    const { data: acct } = await db.from('leaddb_ad_accounts').select('owner_id').eq('owner_id', link.owner_id).maybeSingle();
    if (!acct) continue;
    out.due += 1;
    if (opts.dry) continue;
    const at = new Date().toISOString();
    const { data: claimed } = await db.from('ad_sheet_links').update({ lost_notified_at: at }).eq('id', link.id).is('lost_notified_at', null).neq('state', 'active').select('id');
    if (!claimed || claimed.length === 0) continue;
    const { data: prof } = await db.from('profiles').select('email').eq('id', link.owner_id).maybeSingle();
    const to = (prof as { email?: string | null } | null)?.email ?? null;
    let ok = false;
    if (to && isEmailConfigured()) {
      const from = brandedFrom(process.env.EMAIL_FROM, 'Stayful Intelligence') ?? undefined;
      const r = await sendEmail({ to, ...renderWebsiteGraceEmail(lostEmailCopy()), ...(from ? { from } : {}), idempotencyKey: `sheet-lost:${link.id}:${at}` }).catch(() => ({ sent: false }));
      ok = Boolean((r as { sent?: boolean }).sent);
    }
    if (ok) out.sent += 1;
    else {
      out.failed += 1;
      await db.from('ad_sheet_links').update({ lost_notified_at: null }).eq('id', link.id).eq('lost_notified_at', at);
      console.error('[ad-sheets] lost email not sent for link', link.id);
    }
  }
  return out;
}
