import 'server-only';

import { isPaid } from '../access';
import { adReportAlertEmail } from '../email/ad-reports';
import { ukMobile } from '../sms/phone';
import { sendSms } from '../sms/send';
import { numberStopped } from '../sms/store';
import { createAdminClient } from '../supabase/admin';
import {
  ALERT_SMS_PURPOSE,
  onDeclinedAlert,
  sendAlert as send,
  type AlertDeps,
  type AlertResult,
  type AlertSendKind,
} from './alerts.ts';
import type { CronDeps } from './cron.ts';
import { readAdReportSettings } from './settings-server.ts';
import { liveAdReportStore, type AccountRow } from './store.ts';

/**
 * Batch 69, Phase 6: the live wiring of the billing alerts (alerts.ts) and of
 * the ad reports cron (cron.ts). Service role only. Logs carry an owner id and
 * a kind or a database error code at most, never an address, number or body.
 */

const permanentSms = new Set(['invalid_number', 'opted_out', 'dry_run', 'not_gsm', 'too_long', 'no_opt_out']);

export function liveAlertDeps(): AlertDeps {
  const db = () => createAdminClient();
  return {
    async contact(ownerId) {
      const { data, error } = await db().from('profiles').select('email, mobile').eq('id', ownerId).maybeSingle();
      if (error) {
        console.error('[ad-reports] alert contact read failed:', error.code ?? 'error');
        return null;
      }
      if (!data) return null;
      const p = data as { email: string | null; mobile: string | null };
      return { email: p.email ?? null, mobile: ukMobile(p.mobile) };
    },
    async claim(key, row) {
      const { data, error } = await db()
        .from('ad_report_alerts')
        .upsert({ dedupe_key: key, owner_id: row.ownerId, kind: row.kind, channel: row.channel }, { onConflict: 'dedupe_key', ignoreDuplicates: true })
        .select('dedupe_key');
      if (error) {
        console.error('[ad-reports] alert claim failed:', error.code ?? 'error');
        // Not claimed means not sent: it is tried again next run.
        return false;
      }
      return (data ?? []).length > 0;
    },
    async release(key) {
      const { error } = await db().from('ad_report_alerts').delete().eq('dedupe_key', key);
      if (error) console.error('[ad-reports] alert release failed:', error.code ?? 'error');
    },
    sendEmail: ({ to, kind, variant, idempotencyKey }) => adReportAlertEmail(to, kind, { ...variant, idempotencyKey }),
    async smsStopped(phone) {
      // Unreadable (null) reads as stopped: never text on a guess.
      return (await numberStopped(db(), phone)) !== false;
    },
    async sendSms({ to, body }) {
      const r = await sendSms({ to, body, purpose: ALERT_SMS_PURPOSE });
      return { sent: r.sent, permanent: !r.sent && r.reason !== undefined && permanentSms.has(r.reason) };
    },
  };
}

export const sendAdReportAlert = (ownerId: string, blockNo: number, kind: AlertSendKind, now: Date = new Date()): Promise<AlertResult> =>
  send(ownerId, blockNo, kind, now, liveAlertDeps());

/** The hook for a declined or disputed block payment (decline-hook.ts). */
export const sendDeclinedAlert = (ownerId: string, blockNo: number, opts: { disputed: boolean }, now: Date = new Date()): Promise<AlertResult> =>
  onDeclinedAlert(ownerId, blockNo, opts, now, liveAlertDeps());

const ACCOUNT_COLS = 'owner_id, switched_on, state, failed_at, slots_paid, slots_used, slots_reserved, declines, disputes, switch_on_pending';
const PROFILE_COLS =
  'plan, plan_code, plan_source, reports_run, stripe_customer_id, stripe_default_payment_method_id, stripe_subscription_id, stripe_subscription_status, subscription_paused_from, subscription_paused_until, subscription_cancel_at';

type AccountDb = {
  owner_id: string; switched_on: boolean; state: AccountRow['state']; failed_at: string | null;
  slots_paid: number; slots_used: number; slots_reserved: number; declines: number; disputes: number; switch_on_pending?: boolean | null;
};
const toAccount = (r: AccountDb): AccountRow => ({
  ownerId: r.owner_id, switchedOn: r.switched_on, state: r.state, failedAt: r.failed_at,
  slotsPaid: r.slots_paid, slotsUsed: r.slots_used, slotsReserved: r.slots_reserved, declines: r.declines, disputes: r.disputes, switchOnPending: r.switch_on_pending === true,
});

function dbFail(what: string, code: string | undefined): never {
  console.error(`[ad-reports] cron ${what} failed:`, code ?? 'error');
  throw new Error('db');
}

/** The live dependencies of runAdReportsCron (the route and the admin buttons). */
export function liveCronDeps(): CronDeps {
  const db = () => createAdminClient();
  return {
    async settings() {
      const s = await readAdReportSettings();
      return { graceHours: s.graceHours, blockSize: s.blockSize, rechargeAt: s.rechargeAt };
    },
    async accounts() {
      const { data, error } = await db().from('ad_report_accounts').select(ACCOUNT_COLS).neq('state', 'off').order('owner_id').limit(2000);
      if (error) dbFail('accounts read', error.code);
      return ((data ?? []) as AccountDb[]).map(toAccount);
    },
    async account(ownerId) {
      const { data, error } = await db().from('ad_report_accounts').select(ACCOUNT_COLS).eq('owner_id', ownerId).maybeSingle();
      if (error) dbFail('account read', error.code);
      return data ? toAccount(data as AccountDb) : null;
    },
    async owner(ownerId) {
      const { data, error } = await db().from('profiles').select(PROFILE_COLS).eq('id', ownerId).maybeSingle();
      if (error) dbFail('profile read', error.code);
      if (!data) return { paid: false, hasCard: false };
      const p = data as unknown as Record<string, string | number | null>;
      return {
        paid: isPaid(p as Parameters<typeof isPaid>[0]),
        hasCard: Boolean(p.stripe_customer_id && p.stripe_default_payment_method_id),
      };
    },
    async setState(ownerId, state) {
      const { error } = await db().from('ad_report_accounts').update({ state, updated_at: new Date().toISOString() }).eq('owner_id', ownerId);
      if (error) dbFail('state write', error.code);
    },
    async failedBlockNo(ownerId) {
      const { data, error } = await db()
        .from('ad_report_blocks').select('block_no').eq('owner_id', ownerId).in('status', ['failed', 'disputed'])
        .order('block_no', { ascending: false }).limit(1);
      if (error) dbFail('failed block read', error.code);
      return (data?.[0] as { block_no: number } | undefined)?.block_no ?? 0;
    },
    async sentAlerts(ownerId, blockNo) {
      const { data, error } = await db()
        .from('ad_report_alerts').select('kind, channel').eq('owner_id', ownerId).like('dedupe_key', `adrep:${ownerId}:${blockNo}:%`);
      if (error) dbFail('alerts read', error.code);
      const email = new Set<string>();
      const sms = new Set<string>();
      for (const r of (data ?? []) as { kind: string | null; channel: string | null }[]) {
        if (!r.kind) continue;
        (r.channel === 'sms' ? sms : email).add(r.kind);
      }
      return { email, sms };
    },
    sendAlert: (ownerId, blockNo, kind, now) => sendAdReportAlert(ownerId, blockNo, kind, now),
    async hasStalePendingBlock(ownerId, olderThan) {
      const iso = olderThan.toISOString();
      const { count, error } = await db()
        .from('ad_report_blocks').select('id', { count: 'exact', head: true }).eq('owner_id', ownerId).eq('status', 'pending')
        .or(`attempt_started_at.lt.${iso},attempt_started_at.is.null`);
      if (error) dbFail('pending block read', error.code);
      return (count ?? 0) > 0;
    },
    async hasUnpaidBlock(ownerId) {
      const { count, error } = await db()
        .from('ad_report_blocks').select('id', { count: 'exact', head: true }).eq('owner_id', ownerId).in('status', ['pending', 'failed']);
      if (error) dbFail('unpaid block read', error.code);
      return (count ?? 0) > 0;
    },
    // The charge and the drain reach back into the Stripe module (which calls the decline hook, which calls this file): imported when used.
    async chargeNextBlock(ownerId) {
      const { chargeNextBlock } = await import('./stripe-server.ts');
      return chargeNextBlock(ownerId);
    },
    async heldCount(ownerId) {
      const { count, error } = await db()
        .from('ad_report_leads').select('lead_id', { count: 'exact', head: true }).eq('owner_id', ownerId).eq('state', 'held');
      if (error) dbFail('held count', error.code);
      return count ?? 0;
    },
    async drain(ownerId, budgetMs) {
      const { drainHeldReports } = await import('./drain-hook.ts');
      return drainHeldReports(ownerId, { budgetMs });
    },
    recoverStale: (minutes) => liveAdReportStore().recoverStale(minutes),
    staleRunCount: (minutes) => liveAdReportStore().staleRunCount(minutes),
    nowMs: () => Date.now(),
  };
}
