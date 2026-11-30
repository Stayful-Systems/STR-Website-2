/**
 * Batch 69, Phase 8: the admin's view of ad reports on /admin/ad-packs, shaped
 * from plain rows. Counts and states only: no landlord name, address, phone or
 * email appears here (the owner's own login email is the one address, as in the
 * other admin sections). Pure: no network, no database, no server-only.
 */
import type { AdAccountState } from './rules.ts';

export interface AdReportsAccountInput {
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

export interface AdReportsAdminInput {
  accounts: readonly AdReportsAccountInput[];
  emails: ReadonlyMap<string, string | null>;
  /** Blocks with status paid, per owner. */
  paidBlocks: ReadonlyMap<string, number>;
  heldByOwner: ReadonlyMap<string, number>;
  contactOnlyByOwner: ReadonlyMap<string, number>;
  /** Funnel leads in the last 30 days with no ad report row, per owner (a count only). */
  untaggedByOwner: ReadonlyMap<string, number>;
}

export interface AdReportsAdminRow {
  ownerId: string;
  email: string | null;
  state: AdAccountState;
  switchedOn: boolean;
  blocksBought: number;
  slotsPaid: number;
  slotsUsed: number;
  slotsReserved: number;
  slotsLeft: number;
  held: number;
  contactOnly: number;
  declines: number;
  disputes: number;
  untagged: number;
  failedAt: string | null;
  /** The rollback is offered only from these two states. */
  canSetActive: boolean;
}

export interface AdReportsAdminTotals {
  members: number;
  switchedOn: number;
  blocksBought: number;
  slotsPaid: number;
  slotsUsed: number;
  slotsLeft: number;
  held: number;
  contactOnly: number;
  declines: number;
  disputes: number;
  untagged: number;
  paymentFailed: number;
  contactOnlyAccounts: number;
}

export interface AdReportsAdminView {
  rows: AdReportsAdminRow[];
  totals: AdReportsAdminTotals;
}

export const EMPTY_AD_REPORTS_VIEW: AdReportsAdminView = {
  rows: [],
  totals: {
    members: 0, switchedOn: 0, blocksBought: 0, slotsPaid: 0, slotsUsed: 0, slotsLeft: 0, held: 0,
    contactOnly: 0, declines: 0, disputes: 0, untagged: 0, paymentFailed: 0, contactOnlyAccounts: 0,
  },
};

const n = (m: ReadonlyMap<string, number>, k: string): number => Math.max(0, Math.floor(m.get(k) ?? 0));

/** States the admin may set back to active: a wrong contact-only switch, or a failed payment sorted by hand. */
export function canSetActive(state: AdAccountState): boolean {
  return state === 'contact_only' || state === 'payment_failed';
}

export function shapeAdReportsAdmin(input: AdReportsAdminInput): AdReportsAdminView {
  const rows: AdReportsAdminRow[] = input.accounts.map((a) => ({
    ownerId: a.ownerId,
    email: input.emails.get(a.ownerId) ?? null,
    state: a.state,
    switchedOn: a.switchedOn,
    blocksBought: n(input.paidBlocks, a.ownerId),
    slotsPaid: a.slotsPaid,
    slotsUsed: a.slotsUsed,
    slotsReserved: a.slotsReserved,
    slotsLeft: Math.max(0, a.slotsPaid - a.slotsUsed - a.slotsReserved),
    held: n(input.heldByOwner, a.ownerId),
    contactOnly: n(input.contactOnlyByOwner, a.ownerId),
    declines: a.declines,
    disputes: a.disputes,
    untagged: n(input.untaggedByOwner, a.ownerId),
    failedAt: a.failedAt,
    canSetActive: canSetActive(a.state),
  }));
  // Members in trouble first, then the most recent failure, then by owner.
  const rank = (s: AdAccountState) => (s === 'payment_failed' ? 0 : s === 'contact_only' ? 1 : s === 'plan_ended' ? 2 : s === 'active' ? 3 : 4);
  rows.sort((x, y) => rank(x.state) - rank(y.state) || (y.failedAt ?? '').localeCompare(x.failedAt ?? '') || x.ownerId.localeCompare(y.ownerId));
  const sum = (f: (r: AdReportsAdminRow) => number) => rows.reduce((t, r) => t + f(r), 0);
  return {
    rows,
    totals: {
      members: rows.length,
      switchedOn: rows.filter((r) => r.switchedOn).length,
      blocksBought: sum((r) => r.blocksBought),
      slotsPaid: sum((r) => r.slotsPaid),
      slotsUsed: sum((r) => r.slotsUsed),
      slotsLeft: sum((r) => r.slotsLeft),
      held: sum((r) => r.held),
      contactOnly: sum((r) => r.contactOnly),
      declines: sum((r) => r.declines),
      disputes: sum((r) => r.disputes),
      untagged: sum((r) => r.untagged),
      paymentFailed: rows.filter((r) => r.state === 'payment_failed').length,
      contactOnlyAccounts: rows.filter((r) => r.state === 'contact_only').length,
    },
  };
}

/** What "Set active" would do, for the dry run and for the real one. */
export function planSetActive(state: AdAccountState | null): { ok: boolean; message: string } {
  if (state === null) return { ok: false, message: 'That member has no ad reports account.' };
  if (state === 'active') return { ok: false, message: 'Already active. Nothing to change.' };
  if (!canSetActive(state)) return { ok: false, message: `The account is ${state.replace('_', ' ')}, which is not changed by hand here.` };
  return { ok: true, message: `Would change the state from ${state.replace('_', ' ')} to active. Nothing else is changed: no payment, no message.` };
}

/** What an admin action hands back to the screen: a message, and for the cron the JSON summary (counts and states only). */
export interface AdReportsAdminResult {
  ok: boolean;
  message: string;
  summary?: string;
}
