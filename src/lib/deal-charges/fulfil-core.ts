/**
 * Academy Batch 17, Phase 5: fulfilment. A paid deal charge (status succeeded, or fulfil_failed) is turned into what
 * was bought: the open (paid by the charge, no credit) and the full analysis for a deal; the analyser run for an
 * analyser charge. Pure: the database, Stripe and the email arrive through FulfilDeps. Logs carry ids and codes only.
 *
 * - Success: status 'fulfilled', fulfilled_at.
 * - Failure: status 'fulfil_failed'; the admin gets ONE email, claimed with a conditional update of alerted_at, and the
 *   cron tries again (failure_code `fulfil:<n>` counts the tries; after MAX_FULFIL_TRIES it is left for the admin).
 * - Deal gone before the open: the charge is refunded to the card (key `dealcharge-gone:<id>`), status 'refunded'.
 * - Analyser: its run needs the member's inputs, which the charge row does not hold, so /api/analyse itself runs it
 *   (as house spend) and marks the row fulfilled. Here an analyser charge still unfulfilled after ANALYSER_GRACE_MS
 *   is a paid use that did not complete: fulfil_failed and one alert.
 */
import type { ChargeRow, ChargeStatus } from './charge-core.ts';

export const MAX_FULFIL_TRIES = 5;
export const FULFIL_AFTER_MS = 2 * 60 * 1000;
export const ANALYSER_GRACE_MS = 30 * 60 * 1000;

export type FulfilStep = { ok: true } | { ok: false; code: 'deal_gone' } | { ok: false; code: 'error'; detail?: string };

export type FulfilPatch = Partial<{
  status: ChargeStatus;
  failureCode: string | null;
  fulfilledAt: string | null;
  refundedAt: string | null;
  refundReason: string | null;
}>;

export interface FulfilStore {
  get(id: string): Promise<ChargeRow | null>;
  update(id: string, patch: FulfilPatch): Promise<void>;
  /** True when this call took the alert (alerted_at was null). */
  claimAlert(id: string): Promise<boolean>;
  releaseAlert(id: string): Promise<void>;
  /** Rows 'succeeded' created before `iso`, and 'fulfil_failed' rows. */
  fulfilDue(iso: string): Promise<ChargeRow[]>;
}

export interface FulfilDeps {
  store: FulfilStore;
  /** Deal kind: opens (paid by this charge) and runs the full analysis. May throw. */
  runDeal(row: ChargeRow): Promise<FulfilStep>;
  /** Refunds the charge's PaymentIntent in full with this idempotency key. Throws on failure. */
  refund(row: ChargeRow, idempotencyKey: string): Promise<void>;
  /** Sends the admin email; true when it went. */
  alert(kind: 'fulfil_failed', chargeId: string): Promise<boolean>;
  now(): Date;
  log(msg: string): void;
}

export type FulfilOutcome =
  | { code: 'fulfilled'; id: string }
  | { code: 'refunded'; id: string }
  | { code: 'failed'; id: string; tries: number }
  | { code: 'waiting'; id: string }
  | { code: 'skipped'; id: string; status: ChargeStatus | 'missing' };

/** The tries so far, read from failure_code `fulfil:<n>`. */
export function fulfilTries(failureCode: string | null | undefined): number {
  const m = /^fulfil:(\d+)$/.exec(failureCode ?? '');
  return m ? Number(m[1]) : 0;
}

export const goneKey = (chargeId: string): string => `dealcharge-gone:${chargeId}`;

async function failRow(row: ChargeRow, deps: FulfilDeps, detail: string): Promise<FulfilOutcome> {
  const tries = fulfilTries(row.failureCode) + 1;
  await deps.store.update(row.id, { status: 'fulfil_failed', failureCode: `fulfil:${tries}` });
  deps.log(`deal charge ${row.id}: fulfil failed (${detail}) try ${tries}`);
  try {
    if (await deps.store.claimAlert(row.id)) {
      const sent = await deps.alert('fulfil_failed', row.id).catch(() => false);
      if (!sent) await deps.store.releaseAlert(row.id).catch(() => {});
    }
  } catch {
    // A missed email is better than a crash here; the row is already marked and the admin page lists it.
  }
  return { code: 'failed', id: row.id, tries };
}

export async function fulfil(chargeId: string, deps: FulfilDeps): Promise<FulfilOutcome> {
  const row = await deps.store.get(chargeId);
  if (!row) return { code: 'skipped', id: chargeId, status: 'missing' };
  if (row.status !== 'succeeded' && row.status !== 'fulfil_failed') return { code: 'skipped', id: chargeId, status: row.status };

  if (row.kind === 'analyser') {
    // /api/analyse does the run and marks the row fulfilled. Still waiting after the grace period: a paid use that did not complete.
    if (row.status === 'succeeded' && deps.now().getTime() - new Date(row.createdAt).getTime() < ANALYSER_GRACE_MS) return { code: 'waiting', id: row.id };
    if (row.status === 'fulfil_failed') return { code: 'skipped', id: row.id, status: row.status };
    return failRow(row, deps, 'analyser run not completed');
  }

  let step: FulfilStep;
  try {
    step = await deps.runDeal(row);
  } catch (err) {
    step = { ok: false, code: 'error', detail: (err as { code?: string })?.code ?? 'threw' };
  }
  if (step.ok) {
    await deps.store.update(row.id, { status: 'fulfilled', failureCode: null, fulfilledAt: deps.now().toISOString() });
    return { code: 'fulfilled', id: row.id };
  }
  if (step.code === 'deal_gone') {
    try {
      await deps.refund(row, goneKey(row.id));
    } catch {
      return failRow(row, deps, 'deal gone, refund failed');
    }
    await deps.store.update(row.id, { status: 'refunded', refundedAt: deps.now().toISOString(), refundReason: 'deal_gone' });
    return { code: 'refunded', id: row.id };
  }
  return failRow(row, deps, step.detail ?? 'error');
}

export interface FulfilCronResult {
  dry: boolean;
  checked: number;
  items: { id: string; action: 'fulfil' | 'waiting' | 'gave_up' }[];
  errors: number;
}

/** The cron's share: charged but not fulfilled (older than two minutes) and fulfil_failed rows, again (max five tries). */
export async function runFulfilRetries(deps: FulfilDeps, opts: { dry: boolean }): Promise<FulfilCronResult> {
  const rows = await deps.store.fulfilDue(new Date(deps.now().getTime() - FULFIL_AFTER_MS).toISOString());
  const result: FulfilCronResult = { dry: opts.dry, checked: rows.length, items: [], errors: 0 };
  for (const row of rows) {
    if (row.status === 'fulfil_failed' && (fulfilTries(row.failureCode) >= MAX_FULFIL_TRIES || row.kind === 'analyser')) {
      result.items.push({ id: row.id, action: 'gave_up' });
      continue;
    }
    result.items.push({ id: row.id, action: 'fulfil' });
    if (opts.dry) continue;
    try {
      const o = await fulfil(row.id, deps);
      if (o.code === 'waiting') result.items[result.items.length - 1].action = 'waiting';
    } catch (err) {
      result.errors += 1;
      deps.log(`deal charge ${row.id}: fulfil error ${(err as { code?: string })?.code ?? 'unknown'}`);
    }
  }
  return result;
}
