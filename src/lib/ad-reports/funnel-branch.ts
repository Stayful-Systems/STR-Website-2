/**
 * Batch 69 (Phase 4): the ad branch of the funnel analyse route, with every
 * outside effect injected (funnel-server.ts wires the real ones), so the order
 * and the money rules are testable.
 *
 * Structural rules (a test reads this file): nothing from src/lib/credit or
 * src/lib/funnels is imported. An ad lead is never quoted, held, reserved or
 * charged from credit; its report is house spend, paid by the card blocks.
 * Logs carry a lead id at most, never an address, name, email or phone.
 */
import { adCodeForOwner } from './attribution.ts';
import type { AdLeadState, ReserveResult } from './store.ts';

/** The neutral line for a landlord whose report could not be produced (no mention of cost or slots). */
export const AD_UNAVAILABLE_MESSAGE = "We couldn't produce a report for this property.";

// ─────────────────────────────────────────────────────────── tagging

export interface TagDeps {
  /** Saves lead_sources (ignoreDuplicates). A failure is the dep's to log; it is also caught here. */
  saveSources(): Promise<void>;
  ownerAds(ownerId: string): Promise<{ codes: string[]; operatorCode: string | null }>;
  hasAccount(ownerId: string): Promise<boolean>;
  insertAdLead(row: { leadId: string; ownerId: string; funnelId: string; packCode: string; state: 'held' }): Promise<void>;
  /** Fire and forget: records which pack ad brought the lead. Never throws, never waited on. */
  link(leadId: string): void;
}

/**
 * After the lead is captured (new or reused): save the sources, decide whether
 * the code is one of THIS owner's pack ads (another member's code counts as
 * none) and, only then, stamp the lead as an ad lead. `stamp: false` saves the
 * sources and links but never stamps (a reused lead that already has its report).
 */
export async function tagFunnelLead(
  deps: TagDeps,
  o: { leadId: string; ownerId: string; funnelId: string; rawCode: unknown; stamp?: boolean },
): Promise<{ adLead: boolean; code: string | null }> {
  try {
    await deps.saveSources();
  } catch {
    console.error(`[ad-reports] sources not saved for lead ${o.leadId}`);
  }
  let adLead = false;
  let code: string | null = null;
  if (o.stamp !== false) {
    try {
      const ads = await deps.ownerAds(o.ownerId);
      code = adCodeForOwner(o.rawCode, o.ownerId, ads.codes, ads.operatorCode);
      if (code && (await deps.hasAccount(o.ownerId))) {
        await deps.insertAdLead({ leadId: o.leadId, ownerId: o.ownerId, funnelId: o.funnelId, packCode: code, state: 'held' });
        adLead = true;
      }
    } catch {
      // The tag could not be decided: the lead is treated as untagged (today's path).
      console.error(`[ad-reports] tag not decided for lead ${o.leadId}`);
      adLead = false;
    }
  }
  try {
    deps.link(o.leadId);
  } catch {
    /* never throws */
  }
  return { adLead, code };
}

// ─────────────────────────────────────────────────────────── the run

export type AdEvent = { stage: string; progress: number; message: string; data?: unknown };

export interface AdRunDeps {
  queuedMessage: string;
  start(): Promise<ReserveResult>;
  leadState(): Promise<AdLeadState | null>;
  /** The analysis as house spend. Throws on an error. */
  run(onProgress: (e: { stage: string; progress: number; message: string }) => void): Promise<unknown>;
  isComplete(result: unknown): boolean;
  isTrustworthy(result: unknown): boolean;
  consume(quality: { complete: boolean; trustworthy: boolean }): Promise<{ outcome: string }>;
  fail(reason: string): Promise<void>;
  /** completeLead: true when the report was attached to the lead. */
  save(result: unknown): Promise<boolean>;
  /** The owner's new-lead email (no charge). */
  notifyOwner(): Promise<void>;
}

export async function runAdLead(deps: AdRunDeps, send: (e: AdEvent) => void): Promise<void> {
  const queued = () => send({ stage: 'queued', progress: 100, message: deps.queuedMessage });
  const unavailable = () => send({ stage: 'error', progress: 0, message: AD_UNAVAILABLE_MESSAGE });

  const started = await deps.start();
  if (started === 'held_cap' || started === 'held_slots' || started === 'held_off' || started === 'not_ad') {
    queued();
    return;
  }
  if (started === 'already') {
    // Ours to run only while it is mid-run under the lease the route holds; a finished or waiting lead is not run again.
    if ((await deps.leadState()) !== 'running') {
      queued();
      return;
    }
  }

  let result: unknown;
  try {
    result = await deps.run((e) => send({ stage: e.stage, progress: e.progress, message: e.message }));
  } catch {
    await deps.fail('run_error').catch(() => {});
    unavailable();
    return;
  }

  const complete = deps.isComplete(result);
  const trustworthy = complete && deps.isTrustworthy(result);
  let outcome: string;
  try {
    outcome = (await deps.consume({ complete, trustworthy })).outcome;
  } catch {
    await deps.fail('consume_error').catch(() => {});
    unavailable();
    return;
  }
  // Only a report that took (or already had) its slot is saved and shown.
  if (outcome !== 'done' && outcome !== 'already') {
    unavailable();
    return;
  }
  const saved = await deps.save(result).catch(() => false);
  if (!saved) console.error('[ad-reports] a counted report could not be saved on its lead');
  else await deps.notifyOwner().catch(() => {});
  send({ stage: 'complete', progress: 100, message: 'Analysis complete', data: result });
}
