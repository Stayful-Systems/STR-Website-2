/**
 * Academy Batch 17, Phase 5: what the member's "unlock" button does when deal_charge_enabled is on. Pure: every
 * outside thing arrives through deps. With the switch off every function answers 'off' after one settings read and
 * touches nothing else, so the credit path (openDealAction, /api/analyse as it was) stays the one in use.
 *
 * - Already unlocked (open AND a complete full analysis, at any old price) -> unlocked, no charge.
 * - Opened at the old price with no report -> one charge for the report; only the analysis starts.
 * - Admins and Batch 25 standout picks open free and are never charged.
 * - A second press while the first is in flight is the same charge row (the claim says 'already').
 */
import type { ChargeOutcome, ChargeStatus } from './charge-core.ts';
import type { FulfilOutcome } from './fulfil-core.ts';
import type { DealChargeSettings } from './settings.ts';
import type { PayerDecision } from './payer.ts';
import { chargePrice, formatPounds, type ChargePrice } from './rules.ts';
import { capMessage, confirmLine, declineMessage } from './wording.ts';

export type PayResult =
  | { status: 'unlocked'; free?: boolean; reused?: boolean; reportId?: string; chargeId?: string }
  | { status: 'processing'; chargeId: string }
  | { status: 'off' }
  | { status: 'missing' }
  | { status: 'deal_gone' }
  | { status: 'pending' }
  | { status: 'cap'; cap: number; message: string }
  | { status: 'needs_card'; reason: 'none' | 'expired' | 'not_usable'; target: 'academy' | 'intelligence' }
  | { status: 'declined'; failure: string; message: string };

/** Unlock states of an account for one deal. */
export interface UnlockState {
  opened: boolean;
  reportDone: boolean;
  /** A full analysis already bought on credit is still running: it counts as unlocked-in-progress, never charged again. */
  purchaseRunning?: boolean;
}

export interface PayDealDeps {
  settings(): Promise<DealChargeSettings>;
  dealExists(dealId: string): Promise<boolean>;
  /** An admin, or a deal Stayful Intelligence saved for the member (Batch 25): opened free, never charged. */
  isFreeUse(dealId: string): Promise<boolean>;
  /** The existing free open (openDeal with no charge). */
  openFree(dealId: string): Promise<{ ok: true } | { ok: false; code: string }>;
  unlockState(dealId: string): Promise<UnlockState>;
  charge(dealId: string): Promise<ChargeOutcome>;
  fulfil(chargeId: string): Promise<FulfilOutcome>;
}

const unlockedStates: ReadonlySet<ChargeStatus> = new Set(['fulfilled']);

/** The screen's answer for a charge outcome that did not charge. */
export function fromChargeOutcome(o: ChargeOutcome): PayResult | null {
  switch (o.code) {
    case 'off':
      return { status: 'off' };
    case 'deal_gone':
      return { status: 'deal_gone' };
    case 'needs_card':
      return { status: 'needs_card', reason: o.reason, target: o.target };
    case 'cap':
      return { status: 'cap', cap: o.cap, message: capMessage(o.cap) };
    case 'declined':
      return { status: 'declined', failure: o.failure, message: declineMessage(o.failure) };
    case 'pending':
      return { status: 'pending' };
    case 'already':
      if (unlockedStates.has(o.status)) return { status: 'unlocked', chargeId: o.id };
      if (o.status === 'succeeded' || o.status === 'fulfil_failed') return { status: 'processing', chargeId: o.id };
      return { status: 'pending' };
    case 'charged':
      return null;
  }
}

export async function payForDeal(dealId: string, deps: PayDealDeps): Promise<PayResult> {
  const settings = await deps.settings();
  if (!settings.enabled) return { status: 'off' };
  if (!(await deps.dealExists(dealId))) return { status: 'missing' };
  if (await deps.isFreeUse(dealId)) {
    const r = await deps.openFree(dealId);
    if (r.ok) return { status: 'unlocked', free: true };
    return r.code === 'gone' || r.code === 'just_gone' ? { status: 'deal_gone' } : r.code === 'missing' ? { status: 'missing' } : { status: 'pending' };
  }
  const state = await deps.unlockState(dealId);
  if (state.opened && state.reportDone) return { status: 'unlocked' };
  if (state.purchaseRunning) return { status: 'pending' };
  const out = await deps.charge(dealId);
  const early = fromChargeOutcome(out);
  if (early) return early;
  if (out.code !== 'charged') return { status: 'pending' };
  const done = await deps.fulfil(out.id);
  if (done.code === 'fulfilled') return { status: 'unlocked', chargeId: out.id };
  if (done.code === 'refunded') return { status: 'deal_gone' };
  return { status: 'processing', chargeId: out.id };
}

// ── The analyser ──

export type AnalyserGate = { kind: 'off' } | { kind: 'reuse'; reportId: string } | { kind: 'paid'; chargeId: string } | { kind: 'payment_required' };

export interface AnalyserGateDeps {
  settings(): Promise<DealChargeSettings>;
  /** The member's own saved report of this property inside analysis_reuse_days, or null. */
  reusableReport(): Promise<string | null>;
  /** A 'succeeded' (or fulfil_failed, so a failed run can be tried again) analyser charge for this member and property. */
  findPaid(): Promise<string | null>;
}

/** What /api/analyse does before running: off (unchanged), a saved report (free), a paid charge (run), or pay first. */
export async function analyserGate(deps: AnalyserGateDeps): Promise<AnalyserGate> {
  const settings = await deps.settings();
  if (!settings.enabled) return { kind: 'off' };
  const reportId = await deps.reusableReport();
  if (reportId) return { kind: 'reuse', reportId };
  const chargeId = await deps.findPaid();
  if (chargeId) return { kind: 'paid', chargeId };
  return { kind: 'payment_required' };
}

export interface PayAnalyserDeps extends AnalyserGateDeps {
  adminUser: boolean;
  charge(): Promise<ChargeOutcome>;
}

export async function payForAnalysis(deps: PayAnalyserDeps): Promise<PayResult> {
  const settings = await deps.settings();
  if (!settings.enabled) return { status: 'off' };
  if (deps.adminUser) return { status: 'unlocked', free: true };
  const gate = await analyserGate({ settings: async () => settings, reusableReport: deps.reusableReport, findPaid: deps.findPaid });
  if (gate.kind === 'reuse') return { status: 'unlocked', reused: true, reportId: gate.reportId };
  if (gate.kind === 'paid') return { status: 'unlocked', chargeId: gate.chargeId };
  const out = await deps.charge();
  const early = fromChargeOutcome(out);
  if (early) return early;
  return out.code === 'charged' ? { status: 'unlocked', chargeId: out.id } : { status: 'pending' };
}

// ── The confirm line ──

export interface ConfirmView {
  enabled: boolean;
  price: ChargePrice & { formatted: string; vatOn: boolean; formattedTotal: string };
  card: { brand: string; last4: string } | null;
  /** Set when there is no usable card: why, and whose customer the new card is saved on. */
  needsCard: { reason: 'none' | 'expired' | 'not_usable'; target: 'academy' | 'intelligence' } | null;
  /** "This costs £3.50, charged to Visa ending 4242. Continue?" or null when there is no card. */
  line: string | null;
}

export function confirmView(settings: DealChargeSettings, decision: PayerDecision | null): ConfirmView {
  const price = chargePrice(settings);
  const card = decision && decision.kind !== 'needs_card' ? decision.card : null;
  const needsCard = decision && decision.kind === 'needs_card' ? { reason: decision.reason, target: decision.target } : null;
  return {
    enabled: settings.enabled,
    price: { ...price, formatted: formatPounds(price.netPence), formattedTotal: formatPounds(price.totalPence), vatOn: settings.vatOn },
    card,
    needsCard,
    line: card ? confirmLine(price, card) : null,
  };
}
