import 'server-only';

import { createAdminClient } from '../supabase/admin';
import { reserveAnalysis, runAnalysis } from '../analysis/run';
import { analysisComplete } from '../analysis/reuse';
import type { AnalysisInput } from '../analysis/input';
import type { AnalysisResult } from '../types';
import { linkLeadToPackAd } from '../ad-packs/attribution-server';
import type { Funnel } from '../funnels/index';
import { notifyOwnerOfLead } from '../funnels/new-lead-server';
import { completeLead } from '../leads/store';
import { isTrustworthyReport } from '../market/quality';
import { parseSources } from '../websites/sources';
import { consumeAdReport, failAdReport, startAdReport } from './consume-server';
import { tagFunnelLead, type AdRunDeps, type TagDeps } from './funnel-branch.ts';
import { liveAdReportStore } from './store.ts';

/**
 * Batch 69 (Phase 4): the real wiring of funnel-branch.ts for the analyse
 * route. Service role only. Logs carry a lead id or a database error code at
 * most. Never writes leads.status or leads.crm_pushed_at (completeLead is the
 * same call the untagged path makes, made only for a report that took a slot).
 */

function liveTagDeps(leadId: string, body: unknown): TagDeps {
  const store = liveAdReportStore();
  return {
    async saveSources() {
      const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
      const raw = b.sources && typeof b.sources === 'object' ? (b.sources as Record<string, unknown>) : {};
      const sources = parseSources(
        Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === 'string')) as Record<string, string>,
        b.landing,
      );
      const { error } = await createAdminClient().from('lead_sources').upsert({ lead_id: leadId, ...sources }, { onConflict: 'lead_id', ignoreDuplicates: true });
      if (error) console.error(`[funnel] sources not saved for lead ${leadId}:`, error.code ?? 'error');
    },
    ownerAds: (ownerId) => store.ownerPackAdCodes(ownerId).then((a) => ({ codes: a.codes, operatorCode: a.operatorCode })),
    async hasAccount(ownerId) {
      return (await store.account(ownerId)) !== null;
    },
    insertAdLead: (row) => store.insertAdLead(row),
    link: (id) => void linkLeadToPackAd(id).catch(() => {}),
  };
}

/** Saves the sources, stamps an ad lead (this owner's own pack code only) and links it to its pack ad. */
export function stampAdLead(o: { leadId: string; funnel: Pick<Funnel, 'id' | 'userId'>; body: unknown; stamp?: boolean }): Promise<{ adLead: boolean; code: string | null }> {
  const b = (o.body && typeof o.body === 'object' ? o.body : {}) as Record<string, unknown>;
  const src = b.sources && typeof b.sources === 'object' ? (b.sources as Record<string, unknown>) : {};
  return tagFunnelLead(liveTagDeps(o.leadId, o.body), {
    leadId: o.leadId,
    ownerId: o.funnel.userId,
    funnelId: o.funnel.id,
    rawCode: src.ad,
    stamp: o.stamp,
  });
}

/** The live dependencies for runAdLead: house spend (billedUserId null), the report paid by a card-block slot. */
export function liveAdRunDeps(o: {
  leadId: string;
  funnel: Pick<Funnel, 'id' | 'userId' | 'name' | 'leadRules' | 'unqualifiedPolicy'>;
  runInput: AnalysisInput;
  queuedMessage: string;
}): AdRunDeps {
  const opts = { billedUserId: null, admin: true } as const;
  return {
    queuedMessage: o.queuedMessage,
    start: () => startAdReport(o.leadId),
    leadState: async () => (await liveAdReportStore().adLead(o.leadId))?.state ?? null,
    async run(onProgress) {
      const prepared = await reserveAnalysis(o.runInput, opts);
      const { result } = await runAnalysis(prepared, o.runInput, { ...opts, onProgress });
      return result;
    },
    isComplete: (r) => analysisComplete(r as AnalysisResult),
    isTrustworthy: (r) => {
      const q = (r as AnalysisResult).dataQuality;
      return isTrustworthyReport({ comparables_found: q?.comparablesFound ?? null, quality_level: q?.level ?? null });
    },
    consume: (quality) => consumeAdReport(o.leadId, quality),
    fail: (reason) => failAdReport(o.leadId, reason),
    async save(result) {
      const verdict = await completeLead({
        leadId: o.leadId,
        result: result as AnalysisResult,
        rules: o.funnel.leadRules,
        unqualifiedPolicy: o.funnel.unqualifiedPolicy,
      });
      return Boolean(verdict);
    },
    async notifyOwner() {
      await notifyOwnerOfLead({ leadId: o.leadId, funnelId: o.funnel.id, ownerId: o.funnel.userId, funnelName: o.funnel.name });
    },
  };
}
