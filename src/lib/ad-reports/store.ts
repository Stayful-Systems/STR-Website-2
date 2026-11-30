import 'server-only';

import { createAdminClient } from '../supabase/admin';
import type { AdAccountState } from './rules.ts';

/**
 * Batch 69: the database behind ad reports. Service role only (every table has
 * RLS on and no policy). The RPCs hold the account row `for update`, so slot
 * accounting lives in SQL; this file only calls them and reads.
 *
 * Nothing here logs a lead: a failure logs a name and the database's error
 * code at most. Never writes leads.status or leads.crm_pushed_at.
 */

export type ReserveResult = 'not_ad' | 'already' | 'held_off' | 'held_cap' | 'held_slots' | 'reserved';
export type ConsumeResult = 'not_ad' | 'charged_by_funnel' | 'already' | 'no_slot' | 'consumed';
export type AdLeadState = 'held' | 'running' | 'done' | 'unavailable' | 'contact_only';

export interface ConsumeOutcome {
  result: ConsumeResult;
  left: number | null;
  rechargeDue: boolean;
}

export interface AccountRow {
  ownerId: string;
  switchedOn: boolean;
  state: AdAccountState;
  failedAt: string | null;
  slotsPaid: number;
  slotsUsed: number;
  slotsReserved: number;
  declines: number;
  disputes: number;
}

export interface AdLeadRow {
  leadId: string;
  ownerId: string;
  funnelId: string | null;
  packCode: string;
  state: AdLeadState;
  reason: string | null;
  createdAt: string;
}

export interface BlockOpen {
  blockId: string;
  blockNo: number;
  attempt: number;
  status: string;
  existing: boolean;
  /** A payment attempt is already running for this block: start no second one. */
  inFlight: boolean;
}

export interface OwnerPackAds {
  codes: string[];
  operatorCode: string | null;
}

export interface AdReportStore {
  reserve(leadId: string): Promise<ReserveResult>;
  consume(leadId: string): Promise<ConsumeOutcome>;
  release(leadId: string, state: 'unavailable' | 'held', reason: string | null): Promise<void>;
  blockOpen(ownerId: string, size: number, pricePence: number, vatPence: number): Promise<BlockOpen>;
  blockPaid(blockId: string, paymentIntentId: string): Promise<{ applied: boolean }>;
  blockFailed(blockId: string, code: string, disputed?: boolean): Promise<{ applied: boolean; firstFailure: boolean }>;
  account(ownerId: string): Promise<AccountRow | null>;
  /** A block that is not yet paid (pending or failed): at most one per owner. */
  hasUnpaidBlock(ownerId: string): Promise<boolean>;
  adLead(leadId: string): Promise<AdLeadRow | null>;
  /** Held leads, oldest first. */
  heldLeads(ownerId: string, limit: number): Promise<AdLeadRow[]>;
  heldCount(ownerId: string): Promise<number>;
  insertAdLead(row: { leadId: string; ownerId: string; funnelId: string | null; packCode: string; state: AdLeadState }): Promise<void>;
  setLeadState(leadId: string, state: AdLeadState, reason?: string | null): Promise<void>;
  upsertAccount(ownerId: string, patch: Partial<{ switchedOn: boolean; state: AdAccountState; failedAt: string | null }>): Promise<void>;
  ownerPackAdCodes(ownerId: string): Promise<OwnerPackAds>;
}

function fail(what: string, code: string | undefined): never {
  console.error(`[ad-reports] ${what} failed:`, code ?? 'error');
  throw new Error('db');
}

const ACCOUNT_COLS = 'owner_id, switched_on, state, failed_at, slots_paid, slots_used, slots_reserved, declines, disputes';
const LEAD_COLS = 'lead_id, owner_id, funnel_id, pack_code, state, reason, created_at';

type AccountDb = {
  owner_id: string; switched_on: boolean; state: AdAccountState; failed_at: string | null;
  slots_paid: number; slots_used: number; slots_reserved: number; declines: number; disputes: number;
};
type LeadDb = {
  lead_id: string; owner_id: string; funnel_id: string | null; pack_code: string; state: AdLeadState; reason: string | null; created_at: string;
};

const toAccount = (r: AccountDb): AccountRow => ({
  ownerId: r.owner_id, switchedOn: r.switched_on, state: r.state, failedAt: r.failed_at,
  slotsPaid: r.slots_paid, slotsUsed: r.slots_used, slotsReserved: r.slots_reserved, declines: r.declines, disputes: r.disputes,
});
const toLead = (r: LeadDb): AdLeadRow => ({
  leadId: r.lead_id, ownerId: r.owner_id, funnelId: r.funnel_id, packCode: r.pack_code, state: r.state, reason: r.reason, createdAt: r.created_at,
});

export function liveAdReportStore(): AdReportStore {
  const db = () => createAdminClient();
  return {
    async reserve(leadId) {
      const { data, error } = await db().rpc('ad_report_reserve', { p_lead: leadId });
      if (error) fail('reserve', error.code);
      return ((data as { result?: ReserveResult } | null)?.result ?? 'not_ad') as ReserveResult;
    },
    async consume(leadId) {
      const { data, error } = await db().rpc('ad_report_consume', { p_lead: leadId });
      if (error) fail('consume', error.code);
      const d = (data ?? {}) as { result?: ConsumeResult; left?: number | null; recharge_due?: boolean };
      return { result: d.result ?? 'not_ad', left: d.left ?? null, rechargeDue: d.recharge_due === true };
    },
    async release(leadId, state, reason) {
      const { error } = await db().rpc('ad_report_release', { p_lead: leadId, p_state: state, p_reason: reason });
      if (error) fail('release', error.code);
    },
    async blockOpen(ownerId, size, pricePence, vatPence) {
      const { data, error } = await db().rpc('ad_report_block_open', { p_owner: ownerId, p_size: size, p_price: pricePence, p_vat: vatPence });
      if (error) fail('block_open', error.code);
      const d = data as { block_id: string; block_no: number; attempt: number; status: string; existing: boolean; in_flight?: boolean };
      return { blockId: d.block_id, blockNo: d.block_no, attempt: d.attempt, status: d.status, existing: d.existing === true, inFlight: d.in_flight === true };
    },
    async blockPaid(blockId, paymentIntentId) {
      const { data, error } = await db().rpc('ad_report_block_paid', { p_block: blockId, p_pi: paymentIntentId });
      if (error) fail('block_paid', error.code);
      return { applied: (data as { applied?: boolean } | null)?.applied === true };
    },
    async blockFailed(blockId, code, disputed = false) {
      const { data, error } = await db().rpc('ad_report_block_failed', { p_block: blockId, p_code: code, p_disputed: disputed });
      if (error) fail('block_failed', error.code);
      const d = (data ?? {}) as { applied?: boolean; first_failure?: boolean };
      return { applied: d.applied === true, firstFailure: d.first_failure === true };
    },
    async account(ownerId) {
      const { data, error } = await db().from('ad_report_accounts').select(ACCOUNT_COLS).eq('owner_id', ownerId).maybeSingle();
      if (error) fail('account read', error.code);
      return data ? toAccount(data as AccountDb) : null;
    },
    async hasUnpaidBlock(ownerId) {
      const { count, error } = await db()
        .from('ad_report_blocks').select('id', { count: 'exact', head: true }).eq('owner_id', ownerId).in('status', ['pending', 'failed']);
      if (error) fail('unpaid block read', error.code);
      return (count ?? 0) > 0;
    },
    async adLead(leadId) {
      const { data, error } = await db().from('ad_report_leads').select(LEAD_COLS).eq('lead_id', leadId).maybeSingle();
      if (error) fail('lead read', error.code);
      return data ? toLead(data as LeadDb) : null;
    },
    async heldLeads(ownerId, limit) {
      const { data, error } = await db()
        .from('ad_report_leads').select(LEAD_COLS).eq('owner_id', ownerId).eq('state', 'held')
        .order('created_at', { ascending: true }).limit(limit);
      if (error) fail('held read', error.code);
      return ((data ?? []) as LeadDb[]).map(toLead);
    },
    async heldCount(ownerId) {
      const { count, error } = await db()
        .from('ad_report_leads').select('lead_id', { count: 'exact', head: true }).eq('owner_id', ownerId).eq('state', 'held');
      if (error) fail('held count', error.code);
      return count ?? 0;
    },
    async insertAdLead(row) {
      const { error } = await db().from('ad_report_leads').upsert(
        { lead_id: row.leadId, owner_id: row.ownerId, funnel_id: row.funnelId, pack_code: row.packCode, state: row.state },
        { onConflict: 'lead_id', ignoreDuplicates: true },
      );
      if (error) fail('lead insert', error.code);
    },
    async setLeadState(leadId, state, reason = null) {
      const { error } = await db().from('ad_report_leads').update({ state, reason }).eq('lead_id', leadId);
      if (error) fail('lead state', error.code);
    },
    async upsertAccount(ownerId, patch) {
      const row: Record<string, unknown> = { owner_id: ownerId, updated_at: new Date().toISOString() };
      if (patch.switchedOn !== undefined) row.switched_on = patch.switchedOn;
      if (patch.state !== undefined) row.state = patch.state;
      if (patch.failedAt !== undefined) row.failed_at = patch.failedAt;
      const { error } = await db().from('ad_report_accounts').upsert(row, { onConflict: 'owner_id' });
      if (error) fail('account upsert', error.code);
    },
    async ownerPackAdCodes(ownerId) {
      const ads = await db().from('ad_pack_ads').select('code').eq('owner_id', ownerId);
      if (ads.error) fail('ad_pack_ads read', ads.error.code);
      const pack = await db().from('ad_packs').select('operator_code').eq('owner_id', ownerId).maybeSingle();
      if (pack.error) fail('ad_packs read', pack.error.code);
      return {
        codes: ((ads.data ?? []) as { code: string }[]).map((a) => a.code),
        operatorCode: (pack.data as { operator_code: string | null } | null)?.operator_code ?? null,
      };
    },
  };
}
