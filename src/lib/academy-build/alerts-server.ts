import 'server-only';

import { createAdminClient, hasServiceRole } from '@/lib/supabase/admin';
import { adminEmails } from '@/lib/admin';
import { sendEmail } from '@/lib/email/send';
import { siteUrl } from '@/lib/url';
import { alertBuild, CLAIM_COLUMN, type BuildAlertDeps, type BuildAlertKind } from './alerts.ts';

/** The live wiring of the two build alerts. Service role only; never throws. */
export function liveBuildAlertDeps(): BuildAlertDeps {
  return {
    claim: async (ownerId, kind) => {
      if (!hasServiceRole()) return false;
      const col = CLAIM_COLUMN[kind];
      const { data, error } = await createAdminClient().from('academy_builds').update({ [col]: new Date().toISOString() }).eq('owner_id', ownerId).is(col, null).select('owner_id');
      if (error) {
        console.error('[academy-build] alert claim failed:', error.code ?? 'error');
        return false;
      }
      return (data ?? []).length > 0;
    },
    release: async (ownerId, kind) => {
      await createAdminClient().from('academy_builds').update({ [CLAIM_COLUMN[kind]]: null }).eq('owner_id', ownerId);
    },
    memberName: async (ownerId) => {
      const { data } = await createAdminClient().from('profiles').select('full_name, email').eq('id', ownerId).maybeSingle();
      const p = data as { full_name?: string | null; email?: string | null } | null;
      return p?.full_name?.trim() || p?.email || null;
    },
    recipients: () => adminEmails(),
    send: async (to, mail) => {
      const r = await sendEmail({ to, subject: mail.subject, html: mail.html, text: mail.text, idempotencyKey: mail.idempotencyKey });
      return { sent: r.sent };
    },
    adminUrl: () => `${siteUrl().replace(/\/$/, '')}/admin/academy-builds`,
    log: (event, f) => console.error(`[academy-build] ${event}`, f.ownerId ?? '-', f.code ?? '-'),
  };
}

export async function alertBuildLive(kind: BuildAlertKind, ownerId: string): Promise<boolean> {
  return alertBuild(liveBuildAlertDeps(), kind, ownerId);
}
