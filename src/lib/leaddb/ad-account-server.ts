import 'server-only';

import { createAdminClient } from '../supabase/admin';
import { adAccountAdminRow, type AdAccountAdminRow } from './ad-account-admin';
import { roundWindowStart } from '../ad-packs/round-limit';
import { AD_PACK_KEYS, parseAdPackSettings, type SettingRow } from '../ad-packs/settings';
import {
  rowToAdAccount,
  shouldApplyHold,
  shouldApplyState,
  stateToRowPatch,
  type AdAccountState,
  type LeadDbAdAccount,
  type LeadDbAdAccountRow,
  type UnpaidHoldPush,
} from './ad-account';

/**
 * The real database behind the lead database ad account (Batch 55, Part A).
 * Service role only: `leaddb_ad_accounts` has RLS on with no policy.
 *
 * A pushed state never touches `allowed`, `allowed_by` or `allowed_at`: those
 * are Zac's (`setAdAccountAllowed`). Log lines carry an owner id or a code at
 * most, never an email or a body.
 */

const COLUMNS =
  'owner_id, ld_customer_id, link_id, allowed, allowed_by, allowed_at, card_on_file, account_status, cancel_effective_at, lapsed, state_as_of, unpaid_hold, unpaid_hold_as_of, owed_pence, created_at, updated_at';

const db = () => createAdminClient();

export async function readAdAccount(ownerId: string): Promise<LeadDbAdAccount | null> {
  const { data, error } = await db().from('leaddb_ad_accounts').select(COLUMNS).eq('owner_id', ownerId).maybeSingle();
  if (error) {
    console.error('[leaddb-ad-account] read failed:', error.code ?? 'error');
    return null;
  }
  return data ? rowToAdAccount(data as LeadDbAdAccountRow) : null;
}

export async function readAdAccountByCustomerId(ldCustomerId: string): Promise<LeadDbAdAccount | null> {
  const { data, error } = await db().from('leaddb_ad_accounts').select(COLUMNS).eq('ld_customer_id', ldCustomerId).maybeSingle();
  if (error) {
    console.error('[leaddb-ad-account] read by customer failed:', error.code ?? 'error');
    return null;
  }
  return data ? rowToAdAccount(data as LeadDbAdAccountRow) : null;
}

/**
 * Stores a pushed state. 'stale' when it is older than the one held (an equal
 * time is applied); 'no_account' when the owner has no row. Never changes
 * allowed, allowed_by or allowed_at.
 */
export async function applyAdAccountState(ownerId: string, state: AdAccountState): Promise<'applied' | 'stale' | 'no_account'> {
  const current = await readAdAccount(ownerId);
  if (!current) return 'no_account';
  if (!shouldApplyState(current, state)) return 'stale';
  // Batch 55 step 2: a state carrying `unpaidHold` sets the hold only when it is not older than the hold already held
  // (an unpaid-hold call may have landed with a later time). The rest of the state applies as before.
  const patch = stateToRowPatch(state);
  if (patch.unpaid_hold !== undefined && !shouldApplyHold(current.unpaidHoldAsOf ?? null, state.stateAsOf)) {
    delete patch.unpaid_hold;
    delete patch.unpaid_hold_as_of;
  }
  // The filter repeats the rule in SQL so two pushes landing together cannot let the older one win (UTC form: a + offset breaks a URL filter).
  const { data, error } = await db()
    .from('leaddb_ad_accounts')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('owner_id', ownerId)
    .or(`state_as_of.is.null,state_as_of.lte.${new Date(state.stateAsOf).toISOString()}`)
    .select('owner_id');
  if (error) {
    console.error('[leaddb-ad-account] apply failed:', error.code ?? 'error');
    throw new Error(`ad_account_apply_failed:${error.code ?? 'error'}`);
  }
  return (data ?? []).length > 0 ? 'applied' : 'stale';
}

/**
 * Creates the owner's row with allowed = false. Idempotent: the same owner and
 * the same lead database customer again is 'exists'. 'conflict' when the owner
 * already has a row for a DIFFERENT customer id, or the customer id belongs to
 * another owner. Throws (with a code only) on a database error.
 */
export async function createAdAccount(input: {
  ownerId: string;
  ldCustomerId: string;
  linkId?: string | null;
  state: AdAccountState;
}): Promise<'created' | 'exists' | 'conflict'> {
  const decide = async (): Promise<'exists' | 'conflict' | null> => {
    const mine = await readAdAccount(input.ownerId);
    if (mine) return mine.ldCustomerId === input.ldCustomerId ? 'exists' : 'conflict';
    const theirs = await readAdAccountByCustomerId(input.ldCustomerId);
    if (theirs) return theirs.ownerId === input.ownerId ? 'exists' : 'conflict';
    return null;
  };

  const before = await decide();
  if (before) return before;

  const nowIso = new Date().toISOString();
  const { error } = await db()
    .from('leaddb_ad_accounts')
    .insert({
      owner_id: input.ownerId,
      ld_customer_id: input.ldCustomerId,
      link_id: input.linkId ?? null,
      allowed: false,
      ...stateToRowPatch(input.state),
      created_at: nowIso,
      updated_at: nowIso,
    });
  if (!error) return 'created';
  if (error.code === '23505') {
    // Lost a race with another insert: read again and answer from what is there.
    const after = await decide();
    if (after) return after;
  }
  console.error('[leaddb-ad-account] create failed:', error.code ?? 'error');
  throw new Error(`ad_account_create_failed:${error.code ?? 'error'}`);
}

/**
 * Zac's switch for one owner (the admin screen, phase A8). Stamps who and when
 * on every change, on or off. False when the owner has no row.
 */
export async function setAdAccountAllowed(ownerId: string, allowed: boolean, adminId: string): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const { data, error } = await db()
    .from('leaddb_ad_accounts')
    .update({ allowed, allowed_by: adminId, allowed_at: nowIso, updated_at: nowIso })
    .eq('owner_id', ownerId)
    .select('owner_id');
  if (error) {
    console.error('[leaddb-ad-account] allow failed:', error.code ?? 'error');
    throw new Error(`ad_account_allow_failed:${error.code ?? 'error'}`);
  }
  return (data ?? []).length > 0;
}

/**
 * Batch 55 step 2 (contract section 12): the unpaid hold, on or off. Ordered by `holdAsOf` against the stored
 * `unpaid_hold_as_of`: newer applies, equal applies again, older is 'stale'. Never touches allowed. Throws (a code only)
 * on a database error.
 */
export async function applyUnpaidHold(ownerId: string, hold: UnpaidHoldPush): Promise<'applied' | 'stale' | 'no_account'> {
  const current = await readAdAccount(ownerId);
  if (!current) return 'no_account';
  if (!shouldApplyHold(current.unpaidHoldAsOf ?? null, hold.holdAsOf)) return 'stale';
  const asOf = new Date(hold.holdAsOf).toISOString();
  const { data, error } = await db()
    .from('leaddb_ad_accounts')
    .update({ unpaid_hold: hold.on, unpaid_hold_as_of: asOf, owed_pence: hold.owedPence, updated_at: new Date().toISOString() })
    .eq('owner_id', ownerId)
    .or(`unpaid_hold_as_of.is.null,unpaid_hold_as_of.lte.${asOf}`)
    .select('owner_id');
  if (error) {
    console.error('[leaddb-ad-account] hold failed:', error.code ?? 'error');
    throw new Error(`ad_account_hold_failed:${error.code ?? 'error'}`);
  }
  return (data ?? []).length > 0 ? 'applied' : 'stale';
}

/**
 * Batch 55 step 2 (contract section 9, call 4): a pack on the lead database route reached its first successful
 * generation, so the lead database is told once (the cron sends it). Marks the owner pending only while the call has
 * never gone. Never throws.
 */
export async function markPackNoticePending(ownerId: string): Promise<void> {
  try {
    const { error } = await db()
      .from('leaddb_ad_accounts')
      .update({ pack_notice_pending: true, updated_at: new Date().toISOString() })
      .eq('owner_id', ownerId)
      .is('pack_notice_sent_at', null)
      .eq('pack_notice_pending', false);
    if (error) console.error('[leaddb-ad-account] pack notice mark failed:', error.code ?? 'error');
  } catch {
    console.error('[leaddb-ad-account] pack notice mark failed');
  }
}

/**
 * The admin screen's list (phase A8): every ad account's last state, newest first, with how many extra rounds each has
 * not used. Flags and states only (no email or name). Throws (a code only) when a read fails, so the page can say so
 * instead of showing an empty list.
 */
export async function listAdAccounts(now: Date = new Date()): Promise<AdAccountAdminRow[]> {
  const { data, error } = await db().from('leaddb_ad_accounts').select(COLUMNS).order('created_at', { ascending: false }).limit(500);
  if (error) {
    console.error('[leaddb-ad-account] list failed:', error.code ?? 'error');
    throw new Error(`ad_account_list_failed:${error.code ?? 'error'}`);
  }
  const rows = (data ?? []) as LeadDbAdAccountRow[];
  if (rows.length === 0) return [];
  const grants = await db().from('ad_pack_round_grants').select('owner_id').is('used_at', null).in('owner_id', rows.map((r) => r.owner_id));
  if (grants.error) {
    console.error('[leaddb-ad-account] grants list failed:', grants.error.code ?? 'error');
    throw new Error(`ad_account_list_failed:${grants.error.code ?? 'error'}`);
  }
  const unused = new Map<string, number>();
  for (const g of (grants.data ?? []) as { owner_id: string }[]) unused.set(g.owner_id, (unused.get(g.owner_id) ?? 0) + 1);
  // Batch 68 (Phase 3): rounds used in the current window against what it allows. A failed read shows 0 used rather than failing the list.
  const settings = parseAdPackSettings((await db().from('billing_settings').select('key, value').in('key', [AD_PACK_KEYS.ldRoundDays, AD_PACK_KEYS.ldRoundsPerWindow])).data as SettingRow[] | null);
  const used = new Map<string, number>();
  const since = roundWindowStart(now, settings.ldRoundDays).toISOString();
  const runs = await db()
    .from('ad_pack_runs')
    .select('result, ad_packs!inner(owner_id)')
    .eq('by', 'operator')
    .eq('dry', false)
    .gt('created_at', since)
    .in('ad_packs.owner_id', rows.map((r) => r.owner_id));
  for (const x of (runs.error ? [] : runs.data ?? []) as unknown as { result: { outcome?: string } | null; ad_packs: { owner_id: string } | { owner_id: string }[] }[]) {
    if (x.result?.outcome !== 'preview') continue;
    const owner = Array.isArray(x.ad_packs) ? x.ad_packs[0]?.owner_id : x.ad_packs?.owner_id;
    if (owner) used.set(owner, (used.get(owner) ?? 0) + 1);
  }
  return rows.map((r) => adAccountAdminRow(rowToAdAccount(r), r.allowed_at ?? null, unused.get(r.owner_id) ?? 0, now, { used: used.get(r.owner_id) ?? 0, allowed: settings.ldRoundsPerWindow }));
}
