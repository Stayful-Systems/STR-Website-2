import type { AdReportStatus } from './consume.ts';
import type { AdAccountState } from './rules.ts';
import type { ChargeResult, SwitchOutcome } from './stripe-core.ts';

/**
 * Batch 69, Phase 7: the rules of the member's "Ad reports" screen, over injected
 * dependencies (tested under `node --test`). Live wiring: src/app/leads/ads/reports/actions.ts.
 *
 * Every action re-checks, on the server: signed in, the account owner (not a team
 * member), owns a funnel, and is on a paid plan (isPaid, never a trial). Each
 * returns a short code (and a Stripe page address for the card), never a message
 * from Stripe and never anything about a landlord.
 */

export const REPORTS_PATH = '/leads/ads/reports';

export type ScreenCode = 'ok' | 'signed_out' | 'not_owner' | 'no_funnel' | 'not_paid' | 'needs_card' | 'card_declined' | 'error';

export interface ScreenResult {
  code: ScreenCode;
  /** Where to send the browser (the card page), when there is one. */
  url?: string;
}

export interface ScreenDeps {
  /** The signed-in user and the account they own (null for a team member). */
  session(): Promise<{ ownerId: string | null } | null>;
  ownsFunnel(ownerId: string): Promise<boolean>;
  /** isPaid(profile): a paying member, never a trial or free account. */
  isPaid(ownerId: string): Promise<boolean>;
  startCardSetup(ownerId: string, returnTo: string): Promise<{ url: string } | null>;
  switchOn(ownerId: string): Promise<{ outcome: SwitchOutcome; charge?: ChargeResult }>;
  switchOff(ownerId: string): Promise<{ outcome: 'off' | 'error' }>;
}

type Gate = { ok: true; ownerId: string } | { ok: false; code: ScreenCode };

async function gate(deps: ScreenDeps): Promise<Gate> {
  try {
    const s = await deps.session();
    if (!s) return { ok: false, code: 'signed_out' };
    if (!s.ownerId) return { ok: false, code: 'not_owner' };
    if (!(await deps.ownsFunnel(s.ownerId))) return { ok: false, code: 'no_funnel' };
    if (!(await deps.isPaid(s.ownerId))) return { ok: false, code: 'not_paid' };
    return { ok: true, ownerId: s.ownerId };
  } catch {
    return { ok: false, code: 'error' };
  }
}

/** "Add card" / "Update card": the Stripe page that saves a card, then back here. */
export async function addCardOp(deps: ScreenDeps): Promise<ScreenResult> {
  const g = await gate(deps);
  if (!g.ok) return { code: g.code };
  const r = await deps.startCardSetup(g.ownerId, REPORTS_PATH);
  return r ? { code: 'ok', url: r.url } : { code: 'error' };
}

/** The switch, on. No card goes to card setup first; the first block is charged once. */
export async function switchOnOp(deps: ScreenDeps): Promise<ScreenResult> {
  const g = await gate(deps);
  if (!g.ok) return { code: g.code };
  try {
    const r = await deps.switchOn(g.ownerId);
    if (r.outcome === 'not_paid') return { code: 'not_paid' };
    if (r.outcome === 'error') return { code: 'error' };
    if (r.outcome === 'needs_card') {
      const card = await deps.startCardSetup(g.ownerId, REPORTS_PATH);
      return card ? { code: 'needs_card', url: card.url } : { code: 'error' };
    }
    const c = r.charge?.outcome;
    if (c === 'declined') return { code: 'card_declined' };
    if (c === 'plan_ended') return { code: 'not_paid' };
    if (c === 'error') return { code: 'error' };
    return { code: 'ok' };
  } catch {
    return { code: 'error' };
  }
}

/** The switch, off: unused reports stay on the account. */
export async function switchOffOp(deps: ScreenDeps): Promise<ScreenResult> {
  const g = await gate(deps);
  if (!g.ok) return { code: g.code };
  try {
    const r = await deps.switchOff(g.ownerId);
    return { code: r.outcome === 'off' ? 'ok' : 'error' };
  } catch {
    return { code: 'error' };
  }
}

// ── The words ────────────────────────────────────────────────────────────

export const WHAT_IT_IS = 'Landlords who come from your ads get their report paid from these blocks, not your credit.';
export const KEPT_LINE = 'Your unused reports stay on your account.';
export const NOT_OWNER_LINE = 'Only the account owner can change this.';
export const UPGRADE_LINE = 'Ad reports come with a paid plan.';
export const NO_CARD_LINE = 'No card yet';

export function cardLine(card: { brand: string; last4: string } | null): string {
  if (!card) return NO_CARD_LINE;
  const brand = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : 'Card';
  return `Card on file: ${brand} ending ${card.last4}`;
}

export function switchOnLabel(status: Pick<AdReportStatus, 'priceLine' | 'size'>): string {
  return `Switch on (charges ${status.priceLine} for ${status.size} reports)`;
}

const STATE_WORDS: Record<AdAccountState, string> = {
  active: 'Running',
  payment_failed: 'Card declined: update your card',
  contact_only: 'Stopped: landlords see a short contact form',
  plan_ended: 'Your paid plan has ended',
  off: 'Off',
};

export function stateWords(state: AdAccountState): string {
  return STATE_WORDS[state] ?? STATE_WORDS.off;
}

export function heldLine(n: number): string | null {
  const c = Math.max(0, Math.floor(n));
  return c > 0 ? `${c} ${c === 1 ? 'report' : 'reports'} waiting` : null;
}

/** "Next charge £35 when 2 are left": the block is bought when blockSize - rechargeAt reports remain. */
export function nextChargeLine(status: Pick<AdReportStatus, 'priceLine'>, s: { blockSize: number; rechargeAt: number }): string {
  const whenLeft = Math.max(0, s.blockSize - s.rechargeAt);
  return `Next charge ${status.priceLine} when ${whenLeft} are left`;
}

export interface StatusLines {
  state: string;
  left: string;
  next: string;
  countdown: string | null;
  held: string | null;
}

export function statusLines(status: AdReportStatus, s: { blockSize: number; rechargeAt: number }): StatusLines {
  return {
    state: stateWords(status.state),
    left: status.leftLine,
    next: nextChargeLine(status, s),
    countdown: status.state === 'payment_failed' ? status.countdownText : null,
    held: heldLine(status.heldCount),
  };
}

/** A line for what the last action said (plain English, never a code). */
export function codeMessage(code: ScreenCode): string | null {
  switch (code) {
    case 'ok':
      return null;
    case 'signed_out':
      return 'Please sign in again.';
    case 'not_owner':
      return NOT_OWNER_LINE;
    case 'no_funnel':
      return 'Ad reports are for accounts with a funnel.';
    case 'not_paid':
      return UPGRADE_LINE;
    case 'needs_card':
      return 'Add a card first.';
    case 'card_declined':
      return 'Your card was declined. Please update your card.';
    default:
      return 'Something went wrong. Please try again.';
  }
}
