import 'server-only';

import { createAdminClient } from '../supabase/admin';
import { adCodeForOwner } from './attribution.ts';
import { adRouteMode, type AdRouteMode } from './contact-only.ts';
import { readAdReportSettings } from './settings-server.ts';
import { liveAdReportStore } from './store.ts';

/**
 * Batch 69 (Phase 5): the live reads behind the contact-only form. Service role
 * only. Fails OPEN: any error reads as 'full', so a landlord is never wrongly
 * blocked (the ad path's SQL reserve still holds a report the account cannot
 * run). Logs carry a lead id or a code at most, never a landlord's details.
 */

/** The form an ad landlord should get for this funnel and raw `ad` code. */
export async function funnelAdMode(funnel: { id: string }, rawCode: unknown): Promise<AdRouteMode> {
  try {
    if (typeof rawCode !== 'string' || !rawCode) return 'full';
    const { data, error } = await createAdminClient().from('funnels').select('user_id').eq('id', funnel.id).maybeSingle();
    if (error || !data) return 'full';
    const ownerId = (data as { user_id: string }).user_id;
    const store = liveAdReportStore();
    const ads = await store.ownerPackAdCodes(ownerId);
    if (!adCodeForOwner(rawCode, ownerId, ads.codes, ads.operatorCode)) return 'full';
    const acc = await store.account(ownerId);
    if (!acc) return 'full';
    const s = await readAdReportSettings();
    return adRouteMode({
      state: acc.state,
      switchedOn: acc.switchedOn,
      left: Math.max(0, acc.slotsPaid - acc.slotsUsed - acc.slotsReserved),
      failedAt: acc.failedAt ? new Date(acc.failedAt) : null,
      now: new Date(),
      graceHours: s.graceHours,
    });
  } catch {
    return 'full';
  }
}

/** Marks a stamped ad lead as contact only (no report, no charge, no credit). A lead that is not an ad lead is left alone. */
export async function markContactOnly(leadId: string): Promise<boolean> {
  const store = liveAdReportStore();
  const row = await store.adLead(leadId);
  if (!row) return false;
  if (row.state === 'held') await store.setLeadState(leadId, 'contact_only', 'contact_only_form');
  return true;
}
