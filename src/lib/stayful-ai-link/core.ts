/**
 * Batch 22, Phase 2a: the academy's Stayful AI reads and acts here (contract: the academy repo,
 * docs/build/batch-22-CONTRACT.md). Three signed POSTs, all codes: read, act, undo.
 *
 * Pure: no network, no database, no server-only. The live wiring is server.ts.
 *
 * Never logs a deal address, a lead or any text: a log line here carries a code or an error name at most.
 */
import { z } from 'zod';
import { undoOpen } from '../si-actions/undo.ts';
import { dealSearchArgs, marketExplorerArgs, saveFeedArgs } from './deals-core.ts';
import { priceChanged, type ReportPrice } from './price.ts';
import { UNDOABLE_KINDS, type StepKind, type StepStatus } from '../si-actions/config.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const academyId = z.string().min(1).max(128);
const dealId = z.string().regex(UUID);

export const READ_NAMES = ['profile', 'picks', 'deals', 'deal_facts', 'credit', 'market_explorer', 'deal_search', 'my_feeds'] as const;
export type ReadName = (typeof READ_NAMES)[number];
export const ACT_NAMES = ['keep', 'pass', 'stage_move', 'change_criteria', 'run_report', 'save_feed'] as const;
export type ActName = (typeof ACT_NAMES)[number];
export const STAGES = ['watching', 'contacted', 'viewing', 'offer', 'secured', 'passed'] as const;
export const UNDO_CODES = ['undone', 'changed_since', 'too_late', 'already_undone', 'not_undoable'] as const;
export type UndoCode = (typeof UNDO_CODES)[number];

const readArgs: Record<ReadName, z.ZodType<Record<string, unknown>>> = {
  profile: z.object({}).passthrough().transform(() => ({})),
  picks: z.object({}).passthrough().transform(() => ({})),
  credit: z.object({}).passthrough().transform(() => ({})),
  deals: z.object({ stage: z.enum(STAGES).nullish() }).passthrough().transform((a) => ({ stage: a.stage ?? null })),
  market_explorer: marketExplorerArgs,
  deal_search: dealSearchArgs,
  my_feeds: z.object({}).passthrough().transform(() => ({})),
  deal_facts: z.object({ dealId: dealId.optional(), deal_id: dealId.optional() }).passthrough().refine((a) => Boolean(a.dealId ?? a.deal_id)).transform((a) => ({ dealId: (a.dealId ?? a.deal_id) as string })),
};

const actArgs: Record<ActName, z.ZodType<Record<string, unknown>>> = {
  keep: z.object({ dealId }).passthrough().transform((a) => ({ dealId: a.dealId })),
  pass: z.object({ dealId }).passthrough().transform((a) => ({ dealId: a.dealId })),
  stage_move: z.object({ dealId, stage: z.enum(STAGES) }).passthrough().transform((a) => ({ dealId: a.dealId, stage: a.stage })),
  change_criteria: z.object({ question: z.string().min(1).max(40), value: z.string().min(1).max(80) }).passthrough().transform((a) => ({ question: a.question, value: a.value })),
  save_feed: saveFeedArgs,
  run_report: z.object({ dealId, expectedPricePence: z.number().int().min(0).max(10_000_000).optional() }).passthrough().transform((a) => ({ dealId: a.dealId, ...(a.expectedPricePence === undefined ? {} : { expectedPricePence: a.expectedPricePence }) })),
};

const readBody = z.object({ academyUserId: academyId, read: z.string().min(1).max(40), args: z.unknown().optional() });
const actBody = z.object({ academyUserId: academyId, action: z.string().min(1).max(40), args: z.unknown().optional(), idempotencyKey: z.string().min(1).max(128) });
const undoBody = z.object({ academyUserId: academyId, undoToken: z.string().min(1).max(128) });

export interface ReadAnswer {
  ok: boolean;
  code?: string;
  data?: unknown;
}
export interface ActAnswer {
  ok: boolean;
  code: string;
  summary: string;
  undoToken?: string;
}
export interface UndoAnswer {
  ok: boolean;
  code: string;
}

/** What an act did, before it is stored against its idempotency key. */
export type ActOutcome = ActAnswer;

export type Claim = { kind: 'new' } | { kind: 'done'; result: ActAnswer } | { kind: 'running' };

export interface AiDeps {
  /** academy_links: the owner profile id for an academy profile id, or null (no linked row). */
  findOwner(academyUserId: string): Promise<string | null>;
  read(owner: string, name: ReadName, args: Record<string, unknown>): Promise<ReadAnswer>;
  act(owner: string, action: ActName, args: Record<string, unknown>): Promise<ActOutcome>;
  undo(owner: string, token: string): Promise<UndoAnswer>;
  /** What run_report would charge this member for this deal right now, or null when it cannot be read. */
  reportPrice(owner: string, dealId: string): Promise<ReportPrice | null>;
  /** Idempotency: claim a key for an owner, or read the first answer. */
  claim(owner: string, key: string, action: string): Promise<Claim>;
  finish(owner: string, key: string, result: ActAnswer): Promise<void>;
}

export interface Handled<T> {
  status: number;
  body: T;
}

const NOT_LINKED = { ok: false, code: 'not_linked' } as const;
const bad = <T extends object>(code = 'bad_request'): Handled<T> => ({ status: 400, body: { ok: false, code } as unknown as T });

/** Logs a code only: never a message that could hold a lead, address or text. */
function logFailure(where: string, err: unknown): void {
  console.error(`[stayful-ai] ${where} failed:`, err instanceof Error ? err.name : 'unknown');
}

export async function handleRead(raw: unknown, deps: AiDeps): Promise<Handled<ReadAnswer>> {
  const b = readBody.safeParse(raw);
  if (!b.success) return bad();
  try {
    const owner = await deps.findOwner(b.data.academyUserId);
    if (!owner) return { status: 200, body: NOT_LINKED };
    if (!(READ_NAMES as readonly string[]).includes(b.data.read)) return { status: 200, body: { ok: false, code: 'unknown_read' } };
    const name = b.data.read as ReadName;
    const args = readArgs[name].safeParse(b.data.args ?? {});
    if (!args.success) return { status: 200, body: { ok: false, code: 'bad_args' } };
    const answer = await deps.read(owner, name, args.data);
    if (name !== 'deal_facts' || !answer.ok || !answer.data || typeof answer.data !== 'object') return { status: 200, body: answer };
    // No price, no card: a price that cannot be read is null, and the academy then refuses the report card.
    let price: ReportPrice | null = null;
    try {
      price = await deps.reportPrice(owner, String(args.data.dealId));
    } catch (err) {
      logFailure('price', err);
    }
    return { status: 200, body: { ...answer, data: { ...(answer.data as object), reportPrice: price?.reportPrice ?? null, reportPricePence: price?.reportPricePence ?? null } } };
  } catch (err) {
    logFailure('read', err);
    return { status: 200, body: { ok: false, code: 'unavailable' } };
  }
}

export async function handleAct(raw: unknown, deps: AiDeps): Promise<Handled<ActAnswer | { ok: false; code: string }>> {
  const b = actBody.safeParse(raw);
  if (!b.success) return bad();
  try {
    const owner = await deps.findOwner(b.data.academyUserId);
    if (!owner) return { status: 200, body: { ...NOT_LINKED, summary: '' } };
    if (!(ACT_NAMES as readonly string[]).includes(b.data.action)) return { status: 200, body: { ok: false, code: 'unknown_action', summary: '' } };
    const action = b.data.action as ActName;
    const args = actArgs[action].safeParse(b.data.args ?? {});
    if (!args.success) return { status: 200, body: { ok: false, code: 'bad_args', summary: '' } };

    // The price is checked again now, before anything is claimed or charged: the card the member tapped showed another one.
    if (action === 'run_report' && args.data.expectedPricePence !== undefined) {
      let live: ReportPrice | null = null;
      try {
        live = await deps.reportPrice(owner, String(args.data.dealId));
      } catch (err) {
        logFailure('price', err);
      }
      if (priceChanged(args.data.expectedPricePence as number, live)) return { status: 200, body: { ok: false, code: 'price_changed', summary: '' } };
    }

    // The same key again returns the first answer and runs nothing.
    const claim = await deps.claim(owner, b.data.idempotencyKey, action);
    if (claim.kind === 'done') return { status: 200, body: claim.result };
    if (claim.kind === 'running') return { status: 200, body: { ok: false, code: 'in_progress', summary: '' } };

    let result: ActAnswer;
    try {
      result = await deps.act(owner, action, args.data);
    } catch (err) {
      // Stored as final: whether anything was charged is not known, so the same key never runs it again.
      logFailure('act', err);
      result = { ok: false, code: 'failed', summary: '' };
    }
    await deps.finish(owner, b.data.idempotencyKey, result);
    return { status: 200, body: result };
  } catch (err) {
    logFailure('act', err);
    return { status: 200, body: { ok: false, code: 'unavailable', summary: '' } };
  }
}

export async function handleUndo(raw: unknown, deps: AiDeps): Promise<Handled<UndoAnswer>> {
  const b = undoBody.safeParse(raw);
  if (!b.success) return bad();
  try {
    const owner = await deps.findOwner(b.data.academyUserId);
    if (!owner) return { status: 200, body: NOT_LINKED };
    return { status: 200, body: await deps.undo(owner, b.data.undoToken) };
  } catch (err) {
    logFailure('undo', err);
    return { status: 200, body: { ok: false, code: 'unavailable' } };
  }
}

// ── Undo: what si-actions' undo did, in the contract's five codes ──────────────────────────────

export interface StepSnap {
  action: StepKind;
  status: StepStatus;
  finished_at: string | null;
  undone_at: string | null;
  before: Record<string, unknown> | null;
}

/**
 * The contract's code for an undo, from the instruction's steps before and after si-actions' undo ran.
 * undone: some step was put back. changed_since: a step was open but left alone (the deal or answer moved since).
 * already_undone / too_late / not_undoable: nothing was open, and why.
 */
export function undoCodeFor(before: readonly StepSnap[], after: readonly StepSnap[], now: Date, undoHours: number): UndoCode {
  const key = (s: StepSnap, i: number) => `${i}:${s.action}`;
  const afterBy = new Map(after.map((s, i) => [key(s, i), s]));
  const undoable = before.map((s, i) => ({ s, i })).filter(({ s }) => UNDOABLE_KINDS.has(s.action));
  if (undoable.length === 0) return 'not_undoable';
  const putBack = undoable.some(({ s, i }) => !s.undone_at && Boolean(afterBy.get(key(s, i))?.undone_at));
  if (putBack) return 'undone';
  const open = (s: StepSnap) => undoOpen({ kind: s.action, status: s.status, finishedAt: s.finished_at, undoneAt: s.undone_at, before: s.before }, now, undoHours);
  if (undoable.some(({ s }) => open(s))) return 'changed_since';
  if (undoable.some(({ s }) => s.status === 'done' && s.undone_at)) return 'already_undone';
  if (undoable.some(({ s }) => s.status === 'done')) return 'too_late';
  return 'not_undoable';
}

/** A deterministic note a unit test can pin: the codes the academy may ever see. */
export const KNOWN_ACT_CODES = ['done', 'running', 'not_linked', 'unknown_action', 'bad_args', 'in_progress', 'switched_off', 'rate_limited', 'failed', 'unavailable', 'seat_paused', 'insufficient_credit', 'needs_card', 'cap', 'declined', 'processing', 'blocked', 'nothing_done', 'price_changed', 'not_member', 'feed_limit'] as const;
