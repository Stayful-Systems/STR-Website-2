/**
 * Batch 69, Phase 6: the held ad reports drain, as rules over injected
 * dependencies (funnel-server.ts liveDrainDeps wires the live ones).
 *
 * A lead from a member's ad is HELD when the report could not start (no slot,
 * the daily cap, switched off). This runs them oldest first, each as house spend
 * through the same ad path the analyse route uses (runAdLead), and stops at the
 * first sign there is no room: held_cap, held_slots or held_off. A run takes at
 * most MAX per call and stops starting new ones after the budget (like
 * src/app/api/internal/funnel-queue/route.ts). A report that completes is saved
 * with completeLead, which emails the landlord their copy.
 *
 * Logs carry an owner id and a lead id at most.
 */
import type { ReserveResult } from './store.ts';

export const DRAIN_MAX = 5;
export const DRAIN_BUDGET_MS = 15_000;

export type DrainRunResult = 'complete' | 'unavailable' | 'queued' | 'skipped';

export interface DrainDeps {
  /** Held leads (state 'held', so never contact_only), oldest first. */
  heldLeads(ownerId: string, limit: number): Promise<{ leadId: string }[]>;
  /** One lead, start to finish; `reserve` is what the slot reservation said. */
  runLead(leadId: string): Promise<{ reserve: ReserveResult; result: DrainRunResult }>;
  nowMs(): number;
}

export type DrainStop = 'none' | 'held_cap' | 'held_slots' | 'held_off' | 'budget' | 'error';
export interface DrainResult {
  considered: number;
  ran: number;
  done: number;
  unavailable: number;
  stoppedBy: DrainStop;
}

export async function drainOwner(
  ownerId: string,
  deps: DrainDeps,
  opts: { max?: number; budgetMs?: number } = {},
): Promise<DrainResult> {
  const max = opts.max ?? DRAIN_MAX;
  const budget = opts.budgetMs ?? DRAIN_BUDGET_MS;
  const started = deps.nowMs();
  const out: DrainResult = { considered: 0, ran: 0, done: 0, unavailable: 0, stoppedBy: 'none' };
  const leads = await deps.heldLeads(ownerId, max);
  for (const lead of leads) {
    if (deps.nowMs() - started > budget) {
      out.stoppedBy = 'budget';
      break;
    }
    out.considered += 1;
    let r: { reserve: ReserveResult; result: DrainRunResult };
    try {
      r = await deps.runLead(lead.leadId);
    } catch {
      console.error(`[ad-reports] drain of lead ${lead.leadId} failed`);
      out.stoppedBy = 'error';
      break;
    }
    if (r.reserve === 'held_cap' || r.reserve === 'held_slots' || r.reserve === 'held_off') {
      out.stoppedBy = r.reserve;
      break;
    }
    if (r.reserve !== 'reserved') continue;
    out.ran += 1;
    if (r.result === 'complete') out.done += 1;
    else if (r.result === 'unavailable') out.unavailable += 1;
  }
  return out;
}
