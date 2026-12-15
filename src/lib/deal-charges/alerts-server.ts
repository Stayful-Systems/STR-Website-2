import 'server-only';

import { createAdminClient, hasServiceRole } from '../supabase/admin';
import { adminEmails } from '../admin';
import { sendEmail } from '../email/send';
import { siteUrl } from '../url';
import { dealChargeAlertMail, type DealChargeAlertKind } from './alerts';

/** Emails every admin about a deal charge. True when at least one went. Never throws. The caller owns the once-only claim. */
export async function alertDealCharge(kind: DealChargeAlertKind, chargeId: string): Promise<boolean> {
  try {
    if (!hasServiceRole()) return false;
    const { data } = await createAdminClient().from('deal_charges').select('kind').eq('id', chargeId).maybeSingle();
    const chargeKind = (data as { kind?: string } | null)?.kind ?? 'unknown';
    const mail = dealChargeAlertMail(kind, chargeId, chargeKind, `${siteUrl().replace(/\/$/, '')}/admin/deal-charges`);
    let any = false;
    for (const to of adminEmails()) {
      const r = await sendEmail({ to, subject: mail.subject, html: mail.html, text: mail.text, idempotencyKey: `deal-charge-${kind}:${chargeId}:${to}` });
      if (r.sent) any = true;
    }
    return any;
  } catch (err) {
    console.error('[deal-charges] alert failed:', (err as { code?: string })?.code ?? 'error');
    return false;
  }
}
