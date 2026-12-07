/**
 * The daily form-lead check (report-check.ts decides; this carries it out). One run: the waiting rows oldest first, each
 * decided, at most `perRun` reports run (each awaited, inside the time budget). A report is only prepared right before it
 * runs, so nothing is ever left half made: a row the budget did not reach stays waiting for the next run.
 *
 * Pure apart from the deps: no network, no database, no server-only.
 */
import { decideRow, formInput, type CheckDecision, type CheckFacts, type CheckRow, type CheckSummary } from './report-check.ts';
import type { AnalysisInput } from '../analysis/input.ts';

export type CheckedState = 'used_calculator' | 'report_run' | 'report_skipped';

export interface ReportCheckDeps {
  waitHours(): Promise<number>;
  perRun(): Promise<number>;
  /** Rows in state awaiting_calculator, oldest first. */
  waitingRows(limit: number): Promise<CheckRow[]>;
  facts(row: CheckRow): Promise<CheckFacts>;
  leadEmail(leadId: string): Promise<string | null>;
  /** Writes the form's answers to the lead (input, postcode, bedrooms) and inserts its report row (awaiting_address). False: not prepared. */
  prepareReport(row: CheckRow, input: AnalysisInput): Promise<boolean>;
  /** runWebsiteReport: its hooks send the lead (enqueueAdLeadPush) and email the operator and the landlord. */
  runReport(leadId: string): Promise<string | null>;
  /** A report that cannot run: its report row is written as failed, so the lead goes in as report_failed (never charged). */
  recordUnrunnable(row: CheckRow): Promise<boolean>;
  pushAdLead(leadId: string): Promise<unknown>;
  notifyOperator(leadId: string): Promise<unknown>;
  /** Moves the row on (only from awaiting_calculator); false when another run moved it first. */
  markRow(rowId: string, state: CheckedState, code: string | null, atIso: string): Promise<boolean>;
  now(): Date;
  log?(event: string, fields: Record<string, unknown>): void;
}

export async function runReportCheck(deps: ReportCheckDeps, opts: { dry?: boolean; budgetMs?: number } = {}): Promise<CheckSummary> {
  const dry = opts.dry === true;
  const start = deps.now().getTime();
  const budget = opts.budgetMs ?? 240_000;
  const log = deps.log ?? (() => {});
  const [waitHours, perRun] = await Promise.all([deps.waitHours(), deps.perRun()]);
  const rows = await deps.waitingRows(200);
  const s: CheckSummary = { dry, looked: 0, notYet: 0, usedCalculator: 0, ran: 0, skipped: 0, waiting: 0, failed: 0, ...(dry ? { would: [] } : {}) };
  let runs = 0;
  for (const row of rows) {
    if (deps.now().getTime() - start > budget) break;
    s.looked += 1;
    let d: CheckDecision;
    try {
      d = decideRow(row, await deps.facts(row), deps.now(), waitHours);
    } catch {
      s.failed += 1;
      log('form_check_failed', { rowId: row.rowId, code: 'facts' });
      continue;
    }
    if (d.kind === 'run' && runs >= perRun) d = { kind: 'wait', code: 'day_full' };
    if (dry) {
      s.would!.push({ rowId: row.rowId, decision: d.kind, ...('code' in d ? { code: d.code } : {}) });
      if (d.kind === 'run') runs += 1;
      continue;
    }
    const at = deps.now().toISOString();
    try {
      if (d.kind === 'not_yet') s.notYet += 1;
      else if (d.kind === 'wait') s.waiting += 1;
      else if (d.kind === 'used_calculator') {
        if (await deps.markRow(row.rowId, 'used_calculator', null, at)) s.usedCalculator += 1;
      } else if (d.kind === 'skip') {
        if (!(await deps.markRow(row.rowId, 'report_skipped', d.code, at))) continue;
        if (await deps.recordUnrunnable(row)) {
          await deps.pushAdLead(row.leadId).catch(() => {});
          await deps.notifyOperator(row.leadId).catch(() => {});
        }
        s.skipped += 1;
      } else {
        const input = formInput({ postcode: d.postcode, bedrooms: d.bedrooms, email: await deps.leadEmail(row.leadId) });
        if (!(await deps.prepareReport(row, input))) {
          s.failed += 1;
          log('form_check_failed', { rowId: row.rowId, code: 'prepare' });
          continue;
        }
        if (!(await deps.markRow(row.rowId, 'report_run', null, at))) continue;
        runs += 1;
        await deps.runReport(row.leadId).catch(() => null);
        s.ran += 1;
      }
    } catch {
      s.failed += 1;
      log('form_check_failed', { rowId: row.rowId, code: 'step' });
    }
  }
  return s;
}
