/**
 * Batch 69, Phase 6: the ad reports cron (/api/internal/ad-reports, twice an
 * hour) as rules over injected dependencies (alerts-server.ts liveCronDeps
 * wires the live ones), so the admin buttons and the tests call the same core.
 *
 * For every account that is not off, in this order:
 *   a  a paid member whose plan has ended (active, no longer paid) -> plan_ended
 *   b  payment_failed: the due alerts (rules.ts alertsDue), and at the switch
 *      time -> contact_only plus the 'switched' alert. A text deferred out of
 *      hours is sent by the next run in the window.
 *   c  plan_ended with no reports left: the 'plan_ended_switched' alert, then
 *      contact_only
 *   d  a block attempt stuck pending for 15 minutes, or a recharge that never
 *      fired, for a paid member with a card -> chargeNextBlock
 *   e  held leads and a free report -> the drain (oldest first, five at most)
 *
 * Before any of that, a lead stuck 'running' (the function was killed mid-report) is given back to held with its
 * reserved slot (ad_report_recover_stale); a dry run only counts them.
 *
 * A dry run reads and writes nothing: it lists what is due per owner. Logs
 * carry an owner id and a kind at most.
 */
import { DRAIN_MAX } from './drain.ts';
import {
  ALERT_ORDER,
  alertsDue,
  isAdRunnable,
  shouldSwitchToContactOnly,
  switchAt,
  type AdAccountState,
  type AlertKind,
} from './rules.ts';
import type { AlertResult, AlertSendKind } from './alerts.ts';
import type { AccountRow } from './store.ts';

export const STALE_BLOCK_MS = 15 * 60_000;
/** A contact_only account still gets its missed 'switched' text for this long after the switch. */
export const SWITCHED_CATCH_UP_MS = 48 * 3_600_000;
/** No new owner is started after this long into a run (the route's limit is 60 s). */
export const CRON_BUDGET_MS = 40_000;
export const DRAIN_SLICE_MS = 15_000;
/** A lead 'running' for longer than this was killed by the function's time limit: it goes back to held. */
export const STALE_RUN_MINUTES = 10;

export interface CronSettings {
  graceHours: number;
  blockSize: number;
  rechargeAt: number;
}

export interface CronDeps {
  settings(): Promise<CronSettings>;
  /** Every account whose state is not 'off'. */
  accounts(): Promise<AccountRow[]>;
  account(ownerId: string): Promise<AccountRow | null>;
  owner(ownerId: string): Promise<{ paid: boolean; hasCard: boolean }>;
  setState(ownerId: string, state: AdAccountState): Promise<void>;
  /** The block_no of the latest failed or disputed block (0 when none). */
  failedBlockNo(ownerId: string): Promise<number>;
  /** The kinds already sent for this block, per channel. */
  sentAlerts(ownerId: string, blockNo: number): Promise<{ email: ReadonlySet<string>; sms: ReadonlySet<string> }>;
  sendAlert(ownerId: string, blockNo: number, kind: AlertSendKind, now: Date): Promise<AlertResult>;
  hasStalePendingBlock(ownerId: string, olderThan: Date): Promise<boolean>;
  hasUnpaidBlock(ownerId: string): Promise<boolean>;
  chargeNextBlock(ownerId: string): Promise<unknown>;
  heldCount(ownerId: string): Promise<number>;
  drain(ownerId: string, budgetMs: number): Promise<{ ran: number } | null>;
  /** Leads running for longer than `minutes`: given back to held with their reservation (SQL). Returns how many. */
  recoverStale(minutes: number): Promise<number>;
  /** The same, counted only (a dry run writes nothing). */
  staleRunCount(minutes: number): Promise<number>;
  nowMs(): number;
}

export interface CronOwnerEntry {
  ownerId: string;
  state: AdAccountState;
  alertsDue: AlertSendKind[];
  wouldPlanEnd: boolean;
  wouldSwitch: boolean;
  wouldCharge: boolean;
  wouldDrain: number;
  /** What a real run did (empty on a dry run). */
  did: string[];
  error?: true;
}

export interface CronResult {
  dry: boolean;
  accounts: number;
  /** Leads stuck 'running' past STALE_RUN_MINUTES: recovered (a real run) or only counted (a dry run). */
  staleRuns: number;
  truncated: boolean;
  owners: CronOwnerEntry[];
}

const left = (a: AccountRow): number => Math.max(0, a.slotsPaid - a.slotsUsed - a.slotsReserved);
const idx = (k: AlertKind): number => ALERT_ORDER.indexOf(k);

/**
 * The alerts to send for a failed account: alertsDue (an alert counts as sent
 * once its email went), minus a stale 'declined' when the switch is also due,
 * plus the latest sent kind again when only its text is missing (it was out of
 * hours) and nothing later is due.
 */
export function alertsToSend(
  failedAt: Date,
  now: Date,
  graceHours: number,
  sent: { email: ReadonlySet<string>; sms: ReadonlySet<string> },
): AlertKind[] {
  let due = alertsDue(failedAt, now, graceHours, sent.email);
  if (due.includes('switched')) due = due.filter((k) => k !== 'declined');
  const latestSent = [...ALERT_ORDER].reverse().find((k) => sent.email.has(k));
  if (latestSent && !sent.sms.has(latestSent) && !due.some((k) => idx(k) > idx(latestSent)) && !due.includes(latestSent)) due.push(latestSent);
  return due.sort((a, b) => idx(a) - idx(b));
}

export async function runAdReportsCron(opts: { dry: boolean; now: Date }, deps: CronDeps): Promise<CronResult> {
  const { dry, now } = opts;
  const started = deps.nowMs();
  const settings = await deps.settings();
  // First of all, so the account rows read below already have their reservations back. A failure here never stops the run.
  let staleRuns = 0;
  try {
    staleRuns = dry ? await deps.staleRunCount(STALE_RUN_MINUTES) : await deps.recoverStale(STALE_RUN_MINUTES);
  } catch {
    console.error('[ad-reports] stale run recovery failed');
  }
  const accounts = await deps.accounts();
  const result: CronResult = { dry, accounts: accounts.length, staleRuns, truncated: false, owners: [] };

  for (const acct of accounts) {
    if (acct.state === 'off') continue;
    if (deps.nowMs() - started > CRON_BUDGET_MS) {
      result.truncated = true;
      break;
    }
    const entry: CronOwnerEntry = {
      ownerId: acct.ownerId,
      state: acct.state,
      alertsDue: [],
      wouldPlanEnd: false,
      wouldSwitch: false,
      wouldCharge: false,
      wouldDrain: 0,
      did: [],
    };
    try {
      await processOwner(acct, entry, { dry, now, settings, deps, started });
    } catch {
      console.error(`[ad-reports] cron for ${acct.ownerId} failed`);
      entry.error = true;
    }
    const busy = entry.alertsDue.length > 0 || entry.wouldPlanEnd || entry.wouldSwitch || entry.wouldCharge || entry.wouldDrain > 0 || entry.error;
    if (busy) result.owners.push(entry);
  }
  return result;
}

async function processOwner(
  acct: AccountRow,
  entry: CronOwnerEntry,
  c: { dry: boolean; now: Date; settings: CronSettings; deps: CronDeps; started: number },
): Promise<void> {
  const { dry, now, settings, deps } = c;
  const id = acct.ownerId;
  let state = acct.state;
  const info = await deps.owner(id);

  // a: the plan ended while the account was active.
  if (state === 'active' && !info.paid) {
    entry.wouldPlanEnd = true;
    if (!dry) {
      await deps.setState(id, 'plan_ended');
      entry.did.push('plan_ended');
    }
    state = 'plan_ended';
  }

  // b: a failed payment: alerts, then the switch.
  if ((state === 'payment_failed' || state === 'contact_only') && acct.failedAt) {
    const failedAt = new Date(acct.failedAt);
    const switchTime = switchAt(failedAt, settings.graceHours);
    const stale = state === 'contact_only' && now.getTime() - switchTime.getTime() > SWITCHED_CATCH_UP_MS;
    if (!stale) {
      const blockNo = await deps.failedBlockNo(id);
      const due = alertsToSend(failedAt, now, settings.graceHours, await deps.sentAlerts(id, blockNo));
      entry.alertsDue = due;
      entry.wouldSwitch = shouldSwitchToContactOnly(state, failedAt, now, settings.graceHours);
      if (!dry) {
        if (entry.wouldSwitch) {
          // Re-read: a card update may have paid the block since the list was read.
          const fresh = await deps.account(id);
          if (fresh?.state === 'payment_failed') {
            await deps.setState(id, 'contact_only');
            entry.did.push('contact_only');
            state = 'contact_only';
          } else {
            entry.wouldSwitch = false;
            entry.alertsDue = [];
            return;
          }
        }
        for (const kind of due) {
          const r = await deps.sendAlert(id, blockNo, kind, now);
          entry.did.push(`alert:${kind}:${r.email}/${r.sms}`);
        }
      }
    }
  }

  // c: the plan ended and the reports ran out.
  if (state === 'plan_ended' && left(acct) <= 0) {
    entry.wouldSwitch = true;
    entry.alertsDue = [...entry.alertsDue, 'plan_ended_switched'];
    if (!dry) {
      const r = await deps.sendAlert(id, 0, 'plan_ended_switched', now);
      entry.did.push(`alert:plan_ended_switched:${r.email}/${r.sms}`);
      // A text held back out of hours keeps the account here until the next run in the window.
      if (r.email !== 'failed' && r.sms !== 'deferred' && r.sms !== 'failed') {
        await deps.setState(id, 'contact_only');
        entry.did.push('contact_only');
        state = 'contact_only';
      } else {
        entry.wouldSwitch = false;
      }
    }
  }

  // d: a block attempt that never finished, or a recharge that never fired.
  if (info.paid && info.hasCard && (state === 'active' || state === 'payment_failed')) {
    const stalePending = await deps.hasStalePendingBlock(id, new Date(now.getTime() - STALE_BLOCK_MS));
    const rechargeMissed =
      state === 'active' && acct.switchedOn && left(acct) <= settings.blockSize - settings.rechargeAt && !(await deps.hasUnpaidBlock(id));
    if (stalePending || rechargeMissed) {
      entry.wouldCharge = true;
      if (!dry) {
        await deps.chargeNextBlock(id);
        entry.did.push('charge');
      }
    }
  }

  // e: held leads and a free report.
  let current = acct;
  if (!dry && (entry.did.length > 0)) current = (await deps.account(id)) ?? acct;
  const runnable = dry ? isAdRunnable(state) : isAdRunnable(current.state);
  const free = dry ? left(acct) : left(current);
  if (runnable && free > 0) {
    const held = await deps.heldCount(id);
    entry.wouldDrain = Math.min(held, free, DRAIN_MAX);
    if (!dry && entry.wouldDrain > 0) {
      const remaining = Math.max(1_000, Math.min(DRAIN_SLICE_MS, CRON_BUDGET_MS + 15_000 - (deps.nowMs() - c.started)));
      const r = await deps.drain(id, remaining);
      entry.did.push(`drain:${r?.ran ?? 0}`);
    }
  }
}
