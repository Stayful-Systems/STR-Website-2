import 'server-only';

import { createAdminClient } from '../supabase/admin';
import { shapeAdReportsAdmin, type AdReportsAccountInput, type AdReportsAdminView } from './admin.ts';

/**
 * Batch 69, Phase 8: reads the ad reports admin section. Service role only.
 * Counts and states: the only address read is the owner's login email, as the
 * other admin sections show. A failed read throws and logs a name and a
 * database error code at most (the page shows "could not read", never zeros).
 */

const ACCOUNT_LIMIT = 500;
const UNTAGGED_DAYS = 30;
const LEAD_PAGE = 1000;
const LEAD_PAGES = 20;

function fail(what: string, code: string | undefined): never {
  console.error(`[ad-reports] admin ${what} failed:`, code ?? 'error');
  throw new Error('db');
}

function bump(m: Map<string, number>, k: string): void {
  m.set(k, (m.get(k) ?? 0) + 1);
}

export async function loadAdReportsAdmin(): Promise<AdReportsAdminView> {
  const db = createAdminClient();
  const acc = await db
    .from('ad_report_accounts')
    .select('owner_id, switched_on, state, failed_at, slots_paid, slots_used, slots_reserved, declines, disputes')
    .order('owner_id')
    .limit(ACCOUNT_LIMIT);
  if (acc.error) fail('accounts read', acc.error.code);
  const accounts: AdReportsAccountInput[] = ((acc.data ?? []) as {
    owner_id: string; switched_on: boolean; state: AdReportsAccountInput['state']; failed_at: string | null;
    slots_paid: number; slots_used: number; slots_reserved: number; declines: number; disputes: number;
  }[]).map((r) => ({
    ownerId: r.owner_id, switchedOn: r.switched_on, state: r.state, failedAt: r.failed_at,
    slotsPaid: r.slots_paid, slotsUsed: r.slots_used, slotsReserved: r.slots_reserved, declines: r.declines, disputes: r.disputes,
  }));
  const ownerIds = accounts.map((a) => a.ownerId);
  const emails = new Map<string, string | null>();
  const paidBlocks = new Map<string, number>();
  const heldByOwner = new Map<string, number>();
  const contactOnlyByOwner = new Map<string, number>();
  const untaggedByOwner = new Map<string, number>();
  if (ownerIds.length === 0) return shapeAdReportsAdmin({ accounts, emails, paidBlocks, heldByOwner, contactOnlyByOwner, untaggedByOwner });

  const cutoff = new Date(Date.now() - UNTAGGED_DAYS * 86_400_000).toISOString();
  const [profiles, blocks, adLeads, tagged] = await Promise.all([
    db.from('profiles').select('id, email').in('id', ownerIds),
    db.from('ad_report_blocks').select('owner_id').in('owner_id', ownerIds).eq('status', 'paid').limit(20000),
    db.from('ad_report_leads').select('owner_id, state').in('owner_id', ownerIds).in('state', ['held', 'contact_only']).limit(20000),
    db.from('ad_report_leads').select('lead_id').in('owner_id', ownerIds).gte('created_at', cutoff).limit(50000),
  ]);
  if (profiles.error) fail('profiles read', profiles.error.code);
  if (blocks.error) fail('blocks read', blocks.error.code);
  if (adLeads.error) fail('ad leads read', adLeads.error.code);
  if (tagged.error) fail('tagged read', tagged.error.code);
  for (const r of (profiles.data ?? []) as { id: string; email: string | null }[]) emails.set(r.id, r.email ?? null);
  for (const r of (blocks.data ?? []) as { owner_id: string }[]) bump(paidBlocks, r.owner_id);
  for (const r of (adLeads.data ?? []) as { owner_id: string; state: string }[]) bump(r.state === 'held' ? heldByOwner : contactOnlyByOwner, r.owner_id);

  // Untagged: funnel leads of these owners in the last 30 days with no ad report row. A count only; no lead field is read.
  const taggedIds = new Set(((tagged.data ?? []) as { lead_id: string }[]).map((r) => r.lead_id));
  for (let page = 0; page < LEAD_PAGES; page++) {
    const { data, error } = await db
      .from('leads')
      .select('id, user_id')
      .in('user_id', ownerIds)
      .not('funnel_id', 'is', null)
      .gte('created_at', cutoff)
      .order('id')
      .range(page * LEAD_PAGE, page * LEAD_PAGE + LEAD_PAGE - 1);
    if (error) fail('funnel leads read', error.code);
    const rows = (data ?? []) as { id: string; user_id: string }[];
    for (const r of rows) if (!taggedIds.has(r.id)) bump(untaggedByOwner, r.user_id);
    if (rows.length < LEAD_PAGE) break;
  }
  return shapeAdReportsAdmin({ accounts, emails, paidBlocks, heldByOwner, contactOnlyByOwner, untaggedByOwner });
}
