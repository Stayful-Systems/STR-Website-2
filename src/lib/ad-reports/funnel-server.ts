import 'server-only';

import { createAdminClient } from '../supabase/admin';
import { reserveAnalysis, runAnalysis } from '../analysis/run';
import { analysisComplete } from '../analysis/reuse';
import type { AnalysisInput } from '../analysis/input';
import type { AnalysisResult } from '../types';
import { linkLeadToPackAd } from '../ad-packs/attribution-server';
import { getFunnel, type Funnel } from '../funnels/index';
import { notifyOwnerOfLead } from '../funnels/new-lead-server';
import { completeLead } from '../leads/store';
import { isTrustworthyReport } from '../market/quality';
import { parseSources } from '../websites/sources';
import { consumeAdReport, failAdReport, startAdReport } from './consume-server';
import { queuedAnalysisInput } from '../leads/queue-input';
import type { DrainDeps, DrainRunResult } from './drain.ts';
import { runAdLead, tagFunnelLead, type AdRunDeps, type TagDeps } from './funnel-branch.ts';
import { liveAdReportStore, type ReserveResult } from './store.ts';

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

/**
 * The live dependencies of the held-report drain (drain.ts). A held lead is run
 * as house spend by the same ad path the analyse route uses; a lead that cannot
 * run at all (no address, archived, funnel gone) is set 'unavailable' so it never
 * blocks the ones behind it.
 */
export function liveDrainDeps(): DrainDeps {
  const store = liveAdReportStore();
  return {
    heldLeads: async (ownerId, limit) => (await store.heldLeads(ownerId, limit)).map((l) => ({ leadId: l.leadId })),
    nowMs: () => Date.now(),
    async runLead(leadId) {
      const unrunnable = async (reason: string) => {
        await store.setLeadState(leadId, 'unavailable', reason).catch(() => {});
        return { reserve: 'not_ad' as ReserveResult, result: 'skipped' as const };
      };
      const { data } = await createAdminClient()
        .from('leads')
        .select('id, user_id, funnel_id, address, postcode, bedrooms, input, archived_at')
        .eq('id', leadId)
        .maybeSingle();
      const lead = data as { id: string; user_id: string; funnel_id: string | null; address: string | null; postcode: string | null; bedrooms: number | null; input?: unknown; archived_at: string | null } | null;
      if (!lead || !lead.funnel_id || !lead.address || !lead.postcode || lead.archived_at) return unrunnable('not_runnable');
      const funnel = await getFunnel(lead.user_id, lead.funnel_id);
      if (!funnel) return unrunnable('funnel_gone');
      const runInput = queuedAnalysisInput(lead, { enhanced: funnel.reportDepth === 'enhanced' });
      if (!runInput) return unrunnable('unparseable');

      const deps = liveAdRunDeps({ leadId, funnel, runInput, queuedMessage: '' });
      let reserve: ReserveResult = 'not_ad';
      const start = deps.start;
      deps.start = async () => (reserve = await start());
      // A lead another run already holds ('already') is never run twice: the drain treats it as waiting.
      deps.leadState = async () => 'held';
      let last = '';
      await runAdLead(deps, (e) => void (last = e.stage));
      const result: DrainRunResult = last === 'complete' ? 'complete' : last === 'error' ? 'unavailable' : 'queued';
      return { reserve, result };
    },
  };
}
