/**
 * Batch 69: the ad report lifecycle, with every outside effect injected
 * (consume-server.ts wires the real ones). Source-agnostic: the funnel route
 * and the held-report drain both call it.
 *
 * Structural rule (a test reads this file): nothing from src/lib/credit or
 * src/lib/funnels is imported. An ad report is paid by card blocks, never credit.
 * Logs carry a lead id at most.
 */
import { qualityOk } from '../websites/policy.ts';
import { blockPrice, leftLine, countdownText, priceLine, switchAt, type AdAccountState } from './rules.ts';
import type { AdReportSettings } from './settings.ts';
import type { AdReportStore, ReserveResult } from './store.ts';

export interface ConsumeDeps {
  store: AdReportStore;
  chargeNextBlock: (ownerId: string) => Promise<void>;
}

export type ConsumeOutcome = 'done' | 'unavailable' | 'already' | 'no_slot' | 'charged_by_funnel' | 'not_ad';

export async function isAdLead(leadId: string, deps: Pick<ConsumeDeps, 'store'>): Promise<boolean> {
  return (await deps.store.adLead(leadId)) !== null;
}

/** Holds a slot for the lead (or says why not): reserved | held_* | already | not_ad. */
export async function startAdReport(leadId: string, deps: Pick<ConsumeDeps, 'store'>): Promise<ReserveResult> {
  return deps.store.reserve(leadId);
}

/** A lead that already has its report must never be demoted by a later failure. */
async function alreadyDone(leadId: string, store: AdReportStore): Promise<boolean> {
  const row = await store.adLead(leadId);
  return row?.state === 'done';
}

export async function consumeAdReport(
  leadId: string,
  quality: { complete: boolean; trustworthy: boolean },
  deps: ConsumeDeps,
): Promise<{ outcome: ConsumeOutcome; left: number | null }> {
  if (!qualityOk(quality)) {
    if (await alreadyDone(leadId, deps.store)) return { outcome: 'already', left: null };
    await deps.store.release(leadId, 'unavailable', 'low_quality');
    return { outcome: 'unavailable', left: null };
  }
  const res = await deps.store.consume(leadId);
  if (res.result === 'consumed') {
    if (res.rechargeDue) {
      const lead = await deps.store.adLead(leadId);
      if (lead) {
        // Fire and forget: the charge never delays or fails the report.
        void deps.chargeNextBlock(lead.ownerId).catch(() => {});
      }
    }
    return { outcome: 'done', left: res.left };
  }
  return { outcome: res.result, left: res.left };
}

/** A run that errored: the reservation goes back and the lead is 'unavailable'. */
export async function failAdReport(leadId: string, reason: string, deps: Pick<ConsumeDeps, 'store'>): Promise<void> {
  if (await alreadyDone(leadId, deps.store)) return;
  await deps.store.release(leadId, 'unavailable', reason);
}

/** A run that did not start (or was cut short): the reservation goes back and the lead waits. */
export async function holdAdReport(leadId: string, deps: Pick<ConsumeDeps, 'store'>): Promise<void> {
  if (await alreadyDone(leadId, deps.store)) return;
  await deps.store.release(leadId, 'held', null);
}

export interface AdReportStatus {
  state: AdAccountState;
  switchedOn: boolean;
  left: number;
  size: number;
  leftLine: string;
  nextChargePence: number;
  vatPence: number;
  priceLine: string;
  countdownEndsAt: string | null;
  countdownText: string | null;
  heldCount: number;
}

export async function adReportStatus(
  ownerId: string,
  deps: { store: AdReportStore; settings: () => Promise<AdReportSettings>; stripeTax: boolean; now?: Date },
): Promise<AdReportStatus> {
  const now = deps.now ?? new Date();
  const [acc, s, heldCount] = await Promise.all([deps.store.account(ownerId), deps.settings(), deps.store.heldCount(ownerId)]);
  const price = blockPrice(s, deps.stripeTax);
  const left = acc ? Math.max(0, acc.slotsPaid - acc.slotsUsed - acc.slotsReserved) : 0;
  const endsAt = acc && acc.state === 'payment_failed' && acc.failedAt ? switchAt(new Date(acc.failedAt), s.graceHours) : null;
  return {
    state: acc?.state ?? 'off',
    switchedOn: acc?.switchedOn ?? false,
    left,
    size: s.blockSize,
    leftLine: leftLine(left, s.blockSize),
    nextChargePence: price.amountPence,
    vatPence: price.vatPence,
    priceLine: priceLine(price),
    countdownEndsAt: endsAt ? endsAt.toISOString() : null,
    countdownText: endsAt ? countdownText(endsAt, now) : null,
    heldCount,
  };
}
