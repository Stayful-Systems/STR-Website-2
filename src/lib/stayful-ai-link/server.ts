import 'server-only';

/**
 * Batch 22, Phase 2a: the live wiring for core.ts. Reads reuse the chat's own look-ups (src/lib/chat/tools-server.ts,
 * called, not changed); acts go through src/lib/si-actions (unchanged), or through deal charges for a paid report when
 * deal_charge_enabled is on. No per-question chat charge applies here: nothing on this path touches src/lib/chat billing.
 *
 * Never logs a lead or a deal's address: ids and codes only.
 */
import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '../supabase/admin';
import { chatMemberFor } from '../chat/turns-server';
import { chatContext } from '../chat/context-server';
import { chatTools } from '../chat/tools-server';
import { newAnswerState } from '../chat/tools-server';
import type { ToolInput } from '../chat/tools';
import { actingMemberFor } from '../si-actions/member-server';
import { proposeActions } from '../si-actions/plan-server';
import { confirmWithCredit, finaliseInstruction, nextStep } from '../si-actions/run-server';
import { undoInstruction } from '../si-actions/undo-server';
import { instructionFor, readActionConfig } from '../si-actions/store-server';
import type { ActingMember } from '../si-actions/steps-server';
import { claimDealAnalysisRun, runDealAnalysis } from '../analysis/deal-analysis';
import { payForDealLive } from '../deal-charges/pay-server';
import { readDealChargeSettings } from '../deal-charges/settings-server';
import { creditPurchaseRefused } from '../deal-charges/rules';
import type { PayResult } from '../deal-charges/pay-core';
import { payerFor } from '../team';
import { cardReportPrice, creditReportPrice, type ReportPrice } from './price';
import { quoteAnalysis } from '../si-actions/steps-server';
import { quoterFor } from '../credit/quote-server';
import { dealsReadLive, isDealsRead, isFeedToken, saveFeedLive, undoFeedLive } from './deals-server';
import { undoCodeFor, type ActAnswer, type ActName, type AiDeps, type Claim, type ReadAnswer, type ReadName, type StepSnap, type UndoAnswer } from './core';

type Admin = ReturnType<typeof createAdminClient>;

const READ_TOOL: Record<Exclude<ReadName, 'market_explorer' | 'deal_search' | 'my_feeds'>, (a: Record<string, unknown>) => ToolInput> = {
  profile: () => ({ tool: 'my_profile_summary' }),
  picks: () => ({ tool: 'todays_picks' }),
  credit: () => ({ tool: 'credit_state' }),
  deals: (a) => ({ tool: 'my_deals', stage: (a.stage ?? null) as never }),
  deal_facts: (a) => ({ tool: 'deal_facts', dealId: String(a.dealId) }),
};

async function memberUser(admin: Admin, owner: string): Promise<{ id: string; email: string | undefined }> {
  const { data } = await admin.from('profiles').select('email').eq('id', owner).maybeSingle();
  return { id: owner, email: (data as { email?: string | null } | null)?.email ?? undefined };
}

async function readLive(admin: Admin, owner: string, name: ReadName, args: Record<string, unknown>): Promise<ReadAnswer> {
  if (isDealsRead(name)) return dealsReadLive(admin, owner, name, args);
  const user = await memberUser(admin, owner);
  const member = await chatMemberFor(user);
  const ctx = await chatContext(user, member.admin);
  const tools = chatTools(member, ctx, admin as unknown as SupabaseClient, new Date(), null);
  const text = await tools.run(READ_TOOL[name](args), newAnswerState());
  try {
    const data = JSON.parse(text) as unknown;
    if (data && typeof data === 'object' && 'error' in data) return { ok: false, code: 'unavailable' };
    return { ok: true, data };
  } catch {
    return { ok: false, code: 'unavailable' };
  }
}

/** si-actions' own words for why a plan was refused, as the contract's codes. */
const PLAN_CODES: Record<string, string> = { switched_off: 'switched_off', rate_limited: 'rate_limited', one_plan: 'failed' };

const STEP_FOR: Record<Exclude<ActName, 'run_report' | 'save_feed'>, (a: Record<string, unknown>) => { action: string; dealId: string | null; stage: string | null; url: null; question: string | null; value: string | null }> = {
  keep: (a) => ({ action: 'keep', dealId: String(a.dealId), stage: null, url: null, question: null, value: null }),
  pass: (a) => ({ action: 'pass', dealId: String(a.dealId), stage: null, url: null, question: null, value: null }),
  stage_move: (a) => ({ action: 'stage_move', dealId: String(a.dealId), stage: String(a.stage), url: null, question: null, value: null }),
  change_criteria: (a) => ({ action: 'change_criteria', dealId: null, stage: null, url: null, question: String(a.question), value: String(a.value) }),
};

/** The member's own tap already happened in the academy: no countdown, no second yes. The card there showed the price. */
async function runInstruction(m: ActingMember, admin: Admin, steps: ReturnType<(typeof STEP_FOR)[keyof typeof STEP_FOR]>[], dealIds: string[], runReport: boolean): Promise<ActAnswer> {
  const sb = admin as unknown as SupabaseClient;
  const id = randomUUID();
  const plan = await proposeActions({ member: m, supabase: sb, turnId: id, question: '', seenDeals: new Set(dealIds.map((d) => d.toLowerCase())), steps, holdPence: 0, now: new Date() });
  if (plan.ok !== true) return { ok: false, code: PLAN_CODES[String(plan.code)] ?? 'failed', summary: '' };
  const fin = await finaliseInstruction(m, sb, id, { delivered: true, conversationId: null });
  let card = fin.card;
  let analysis: { dealId: string; purchaseId: string } | null = null;

  if (runReport) {
    let loaded = await instructionFor(admin, m.userId, id);
    if (loaded?.instruction.status === 'awaiting_confirm') {
      await confirmWithCredit(m, id, true);
      loaded = await instructionFor(admin, m.userId, id);
    }
    if (loaded?.instruction.status === 'ready') {
      const startsAt = loaded.instruction.starts_after ? new Date(loaded.instruction.starts_after) : new Date();
      const next = await nextStep(m, sb, id, startsAt);
      if (next?.kind === 'started' && next.handOut?.kind === 'analysis') analysis = { dealId: next.handOut.dealId, purchaseId: next.handOut.purchaseId };
      if (next && next.kind !== 'wait') card = next.card;
      if (next?.kind === 'out_of_credit') return { ok: false, code: 'insufficient_credit', summary: next.card.blocked?.text ?? 'Not enough credit.' };
    }
  }
  if (analysis) {
    const claim = await claimDealAnalysisRun(m.userId, analysis.purchaseId, analysis.dealId);
    if (claim.ok) {
      const purchase = claim.purchase;
      after(async () => {
        try {
          await runDealAnalysis(purchase, { adminUser: m.admin });
        } catch (err) {
          console.error('[stayful-ai] report run failed:', err instanceof Error ? err.name : 'unknown');
        }
      });
      return { ok: true, code: 'running', summary: 'Started the full report. It will be in the deal when it finishes.', undoToken: undefined };
    }
    return { ok: claim.code === 'already_done', code: claim.code === 'already_done' ? 'done' : 'failed', summary: claim.code === 'already_done' ? 'The report was already there.' : '' };
  }

  const loaded = await instructionFor(admin, m.userId, id);
  const steps2 = loaded?.steps ?? [];
  const done = steps2.some((s) => s.status === 'done');
  const undoable = steps2.some((s) => s.status === 'done' && ['keep', 'pass', 'stage_move', 'change_criteria'].includes(s.action));
  const lines = card?.done?.length ? card.done : [];
  if (!done) {
    const failed = steps2.find((s) => s.status === 'failed' || s.status === 'dropped' || s.status === 'skipped');
    return { ok: false, code: failed?.error_code ?? failed?.drop_reason ?? 'nothing_done', summary: card?.notDone?.join('. ') ?? '' };
  }
  return { ok: true, code: 'done', summary: lines.join('. '), ...(undoable ? { undoToken: id } : {}) };
}

function payCode(r: PayResult): ActAnswer {
  switch (r.status) {
    case 'unlocked':
      return { ok: true, code: 'done', summary: r.free ? 'Opened the deal and its full report.' : 'Paid on the saved card and opened the deal with its full report.' };
    case 'processing':
      return { ok: true, code: 'processing', summary: 'The card payment is going through.' };
    case 'needs_card':
      return { ok: false, code: 'needs_card', summary: 'A card is needed first.' };
    case 'cap':
      return { ok: false, code: 'cap', summary: r.message };
    case 'declined':
      return { ok: false, code: 'declined', summary: r.message };
    case 'deal_gone':
      return { ok: false, code: 'deal_gone', summary: '' };
    case 'missing':
      return { ok: false, code: 'missing', summary: '' };
    default:
      return { ok: false, code: 'failed', summary: '' };
  }
}

async function actLive(admin: Admin, owner: string, action: ActName, args: Record<string, unknown>): Promise<ActAnswer> {
  // Free, no deal touched: the Batch 3 feed store, not si-actions. Whether the member may have feeds is checked there.
  if (action === 'save_feed') return saveFeedLive(admin, owner, args);
  const user = await memberUser(admin, owner);
  const { member, seatPaused } = await actingMemberFor(user);
  if (seatPaused) return { ok: false, code: 'seat_paused', summary: '' };

  if (action === 'run_report') {
    const dealId = String(args.dealId);
    // Deal charges on: paid on the card, once per use. Off: Full analysis on credit, through si-actions.
    if (creditPurchaseRefused(await readDealChargeSettings(), member.admin)) {
      const payer = await payerFor(owner);
      const r = await payForDealLive({ userId: owner, accountId: payer.payerId, memberId: payer.memberId, adminUser: member.admin }, dealId);
      if (r.status !== 'off') return payCode(r);
    }
    return runInstruction(member, admin, [{ action: 'full_analysis', dealId, stage: null, url: null, question: null, value: null }], [dealId], true);
  }
  const step = STEP_FOR[action](args);
  return runInstruction(member, admin, [step], step.dealId ? [step.dealId] : [], false);
}

/**
 * What run_report would charge this member now, from the same sources as actLive: with deal charges on and a member who
 * is not an admin, the card price from the deal charge settings; otherwise the Full analysis credit price si-actions quotes
 * (quoteAnalysis: the open ladder and the analysis price, less what the member already paid to open). Null when unreadable.
 */
async function reportPriceLive(admin: Admin, owner: string, dealId: string): Promise<ReportPrice | null> {
  try {
    const user = await memberUser(admin, owner);
    const { member } = await actingMemberFor(user);
    const settings = await readDealChargeSettings();
    if (creditPurchaseRefused(settings, member.admin)) return cardReportPrice(settings);
    const quote = await quoteAnalysis(member, dealId, false);
    if (!quote) return null;
    const face = member.admin ? 0 : (await quoterFor(member.payerId, member.admin)).quote(quote.basePence).facePence;
    return creditReportPrice(face);
  } catch (err) {
    console.error('[stayful-ai] price failed:', err instanceof Error ? err.name : 'unknown');
    return null;
  }
}

async function snapshots(admin: Admin, owner: string, token: string): Promise<StepSnap[] | null> {
  const loaded = await instructionFor(admin, owner, token);
  if (!loaded) return null;
  return [...loaded.steps].sort((a, b) => a.seq - b.seq).map((s) => ({ action: s.action, status: s.status, finished_at: s.finished_at, undone_at: s.undone_at, before: s.before }));
}

async function undoLive(admin: Admin, owner: string, token: string): Promise<UndoAnswer> {
  if (isFeedToken(token)) return undoFeedLive(admin, owner, token);
  const before = await snapshots(admin, owner, token);
  if (!before) return { ok: false, code: 'not_undoable' };
  const user = await memberUser(admin, owner);
  const { member } = await actingMemberFor(user);
  await undoInstruction(member, admin as unknown as SupabaseClient, token);
  const after = (await snapshots(admin, owner, token)) ?? before;
  const config = await readActionConfig(admin);
  const code = undoCodeFor(before, after, new Date(), config.undoHours);
  return { ok: code === 'undone', code };
}

async function claimLive(admin: Admin, owner: string, key: string, action: string): Promise<Claim> {
  const { error } = await admin.from('stayful_ai_acts').insert({ user_id: owner, idempotency_key: key, action, state: 'running' });
  if (!error) return { kind: 'new' };
  if (error.code !== '23505') throw new Error('claim');
  const { data } = await admin.from('stayful_ai_acts').select('state, result').eq('user_id', owner).eq('idempotency_key', key).maybeSingle();
  const row = data as { state?: string; result?: ActAnswer | null } | null;
  return row?.state === 'done' && row.result ? { kind: 'done', result: row.result } : { kind: 'running' };
}

export function liveAiDeps(): AiDeps {
  const admin = createAdminClient();
  return {
    findOwner: async (academyUserId) => {
      const { data } = await admin.from('academy_links').select('profile_id').eq('academy_user_id', academyUserId).maybeSingle();
      return (data as { profile_id: string } | null)?.profile_id ?? null;
    },
    read: (owner, name, args) => readLive(admin, owner, name, args),
    act: (owner, action, args) => actLive(admin, owner, action, args),
    undo: (owner, token) => undoLive(admin, owner, token),
    reportPrice: (owner, dealId) => reportPriceLive(admin, owner, dealId),
    claim: (owner, key, action) => claimLive(admin, owner, key, action),
    finish: async (owner, key, result) => {
      await admin.from('stayful_ai_acts').update({ state: 'done', result, updated_at: new Date().toISOString() }).eq('user_id', owner).eq('idempotency_key', key);
    },
  };
}
