import 'server-only';

/** Live wiring for pay-core.ts: the deal unlock, the analyser gate and the confirm line. */
import { createAdminClient } from '../supabase/admin';
import { getBillingSettings } from '../credit/unit-costs';
import { existingOpen, openDeal } from '../marketplace/open';
import { loadDealById } from '../marketplace/server';
import { dealVisibilityFor } from '../marketplace/tier';
import { isFreeStandoutOpen } from '../standout/saved-server';
import { analysisComplete } from '../analysis/reuse';
import type { AnalysisInput } from '../analysis/input';
import type { AnalysisResult } from '../types';
import { activeProfileFor } from '../profiles/server';
import { readDealChargeSettings } from './settings-server';
import { decidePayerFor } from './payer-server';
import { chargeUse } from './charge-server';
import { fulfilCharge } from './fulfil-server';
import { analyserPropertyKey } from './analyser-key';
import { analyserGate, confirmView, payForAnalysis, payForDeal, type AnalyserGate, type AnalyserGateDeps, type ConfirmView, type PayResult } from './pay-core';

export interface PayActor {
  /** The signed-in person. */
  userId: string;
  /** The account that pays and owns the open (a team member's owner). */
  accountId: string;
  memberId: string | null;
  adminUser: boolean;
}

export async function payForDealLive(actor: PayActor, dealId: string): Promise<PayResult> {
  const admin = createAdminClient();
  return payForDeal(dealId, {
    settings: readDealChargeSettings,
    dealExists: async (id) => Boolean(await loadDealById(admin, id)),
    isFreeUse: async (id) => actor.adminUser || (await isFreeStandoutOpen(actor.accountId, id)),
    openFree: async (id) => {
      const visibility = await dealVisibilityFor(actor.userId, actor.adminUser);
      const profileId = actor.memberId ? null : ((await activeProfileFor(actor.userId))?.id ?? null);
      const o = await openDeal({ userId: actor.accountId, adminUser: actor.adminUser, dealId: id, memberId: actor.memberId, visibility, profileId });
      return o.ok ? { ok: true } : { ok: false, code: o.code };
    },
    unlockState: async (id) => {
      const deal = await loadDealById(admin, id);
      if (!deal) return { opened: false, reportDone: false };
      const open = await existingOpen(admin, actor.accountId, deal.canonical_url);
      const { data } = await admin.from('analysis_purchases').select('status').eq('user_id', actor.accountId).eq('deal_id', id).eq('kind', 'full_analysis').in('status', ['complete', 'pending']);
      const rows = (data ?? []) as { status: string }[];
      return { opened: open?.status === 'open', reportDone: rows.some((r) => r.status === 'complete'), purchaseRunning: rows.some((r) => r.status === 'pending') };
    },
    charge: (id) => chargeUse(actor.accountId, { kind: 'deal', dealId: id }),
    fulfil: fulfilCharge,
  });
}

/** Deps for the analyser gate: the member's own saved report of this property, and a paid charge for it. */
/** `userId` is the paying account (a team member's owner); `reportOwnerId` owns the saved reports (the person who ran them). */
export function analyserGateDeps(userId: string, property: AnalysisInput['property'], reportOwnerId: string = userId): AnalyserGateDeps & { key: string } {
  const key = analyserPropertyKey(property);
  return {
    key,
    settings: readDealChargeSettings,
    reusableReport: async () => {
      const reuseDays = (await getBillingSettings()).dealPricing.analysisReuseDays;
      const since = new Date(Date.now() - reuseDays * 86_400_000).toISOString();
      const { data } = await createAdminClient()
        .from('saved_searches')
        .select('id, address, postcode, bedrooms, result')
        .eq('user_id', reportOwnerId)
        .eq('postcode', property.postcode)
        .eq('bedrooms', property.bedrooms)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(20);
      for (const r of (data ?? []) as { id: string; address: string; postcode: string; bedrooms: number; result: Pick<AnalysisResult, 'shortLet'> | null }[]) {
        if (analyserPropertyKey(r) === key && analysisComplete(r.result)) return r.id;
      }
      return null;
    },
    findPaid: async () => {
      const { data } = await createAdminClient()
        .from('deal_charges')
        .select('id')
        .eq('user_id', userId)
        .eq('kind', 'analyser')
        .eq('property_key', key)
        .in('status', ['succeeded', 'fulfil_failed'])
        .order('created_at', { ascending: false })
        .limit(1);
      return ((data ?? [])[0] as { id: string } | undefined)?.id ?? null;
    },
  };
}

export async function analyserGateFor(userId: string, property: AnalysisInput['property'], reportOwnerId: string = userId): Promise<AnalyserGate> {
  return analyserGate(analyserGateDeps(userId, property, reportOwnerId));
}

export async function payForAnalysisLive(userId: string, adminUser: boolean, property: AnalysisInput['property'], reportOwnerId: string = userId): Promise<PayResult> {
  const deps = analyserGateDeps(userId, property, reportOwnerId);
  return payForAnalysis({ ...deps, adminUser, charge: () => chargeUse(userId, { kind: 'analyser', propertyKey: deps.key }) });
}

export async function confirmViewFor(userId: string): Promise<ConfirmView> {
  const settings = await readDealChargeSettings();
  if (!settings.enabled) return confirmView(settings, null);
  return confirmView(settings, (await decidePayerFor(userId)).decision);
}
