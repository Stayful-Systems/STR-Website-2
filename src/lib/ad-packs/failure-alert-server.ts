import 'server-only';

import { createAdminClient, hasServiceRole } from '../supabase/admin';
import { adminEmails } from '../admin';
import { sendEmail } from '../email/send';
import { alertFailedPack, type FailureAlertDeps, type FailureAlertInfo } from './failure-alert.ts';

/** Batch 68: the live wiring of the failed-pack alert. Service role only; never throws. */
export function liveFailureAlertDeps(): FailureAlertDeps {
  return {
    claim: async (packId, sinceIso) => {
      if (Number.isNaN(Date.parse(sinceIso))) return false;
      if (!hasServiceRole()) return false;
      const { data, error } = await createAdminClient()
        .from('ad_packs')
        .update({ failure_alerted_at: new Date().toISOString() })
        .eq('id', packId)
        .or(`failure_alerted_at.is.null,failure_alerted_at.lt.${new Date(sinceIso).toISOString()}`)
        .select('id');
      if (error) {
        console.error('[ad-packs] failure alert claim failed:', error.code ?? 'error');
        return false;
      }
      return (data ?? []).length > 0;
    },
    release: async (packId) => {
      await createAdminClient().from('ad_packs').update({ failure_alerted_at: null }).eq('id', packId);
    },
    recipients: () => adminEmails(),
    send: async (to, mail) => {
      const r = await sendEmail({ to, subject: mail.subject, html: mail.html, text: mail.text, idempotencyKey: mail.idempotencyKey });
      return { sent: r.sent };
    },
    log: (event, fields) => console.error(`[ad-packs] ${event}`, fields.packId ?? '-', fields.code ?? '-'),
  };
}

export async function alertFailedPackLive(info: FailureAlertInfo): Promise<boolean> {
  return alertFailedPack(liveFailureAlertDeps(), info);
}
