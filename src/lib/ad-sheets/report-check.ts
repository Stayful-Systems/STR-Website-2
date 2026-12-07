/**
 * Facebook lead-form leads of a lead database customer (Zac, 2 Dec 2026): "the form's thank-you button sends them to the
 * calculator; every day we check whether each lead on the sheet used it, and if not we run the report."
 *
 * The import (import.ts) saves such a row as `awaiting_calculator`, with its lead on the calculator funnel and nothing sent.
 * Once a day, for each row older than `ad_sheet_report_wait_hours`:
 *   used_calculator  the lead itself now has a report row (the landlord tapped through within the hour and the lead route
 *                    reused the lead), or the same owner has a calculator lead with the same email or phone made since the
 *                    row: that lead already went to the lead database and was charged once, so nothing more is done
 *   run              otherwise, with a postcode and a bedrooms answer: the report is run from the form's answers
 *                    (runWebsiteReport), and its own hooks send the lead as an ad lead with the report, charged like any
 *                    calculator lead (report_ran / low_data / repeat; nothing when there are no figures)
 *   skip             no bedrooms answer (or no postcode): sent as a lead whose report could not run, never charged
 *   wait             the customer's calculator is stopped, or today's report limit is reached: tried again tomorrow
 *
 * Pure: no network, no database, no server-only.
 */
import type { AnalysisInput } from '../analysis/input.ts';

export const DEFAULT_REPORT_WAIT_HOURS = 24;
export const DEFAULT_REPORTS_PER_RUN = 6;

/** The bedrooms answer of a form row, from any column whose header mentions bedrooms ("5 or more" is 5, "Studio" is 0). */
export function bedroomsFromAnswers(answers: Record<string, string> | null | undefined): number | null {
  if (!answers) return null;
  for (const [header, raw] of Object.entries(answers)) {
    if (!/bed\s*rooms?|bedroom|\bbeds?\b/i.test(header)) continue;
    const v = String(raw ?? '').trim().toLowerCase();
    if (v === '') continue;
    if (/studio/.test(v)) return 0;
    const m = /(\d{1,2})/.exec(v);
    if (!m) continue;
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 0 && n <= 10) return n;
  }
  return null;
}

export type CheckRow = {
  rowId: string;
  ownerId: string;
  leadId: string;
  createdAt: string;
  answers: Record<string, string> | null;
};

export type CheckFacts = {
  /** The row's lead has a report row on the calculator site (the landlord used the calculator on this very lead). */
  leadHasReport: boolean;
  /** Another calculator lead of the same owner with the same email or phone, made since the row. */
  calculatorLeadId: string | null;
  postcode: string | null;
  /** The customer's calculator is stopped (card, lapsed, cancelled, unpaid hold): no new report today. */
  stopped: boolean;
  /** Today's report limit for this customer is reached. */
  overCap: boolean;
};

export type CheckDecision =
  | { kind: 'not_yet' }
  | { kind: 'used_calculator'; leadId: string }
  | { kind: 'wait'; code: 'stopped' | 'day_full' }
  | { kind: 'skip'; code: 'no_bedrooms' | 'no_postcode' }
  | { kind: 'run'; bedrooms: number; postcode: string };

/** What to do with one waiting row now. */
export function decideRow(row: CheckRow, facts: CheckFacts, now: Date, waitHours: number): CheckDecision {
  const age = now.getTime() - new Date(row.createdAt).getTime();
  if (!(age >= waitHours * 3_600_000)) return { kind: 'not_yet' };
  if (facts.leadHasReport) return { kind: 'used_calculator', leadId: row.leadId };
  if (facts.calculatorLeadId) return { kind: 'used_calculator', leadId: facts.calculatorLeadId };
  if (facts.stopped) return { kind: 'wait', code: 'stopped' };
  if (!facts.postcode) return { kind: 'skip', code: 'no_postcode' };
  const bedrooms = bedroomsFromAnswers(row.answers);
  if (bedrooms === null) return { kind: 'skip', code: 'no_bedrooms' };
  if (facts.overCap) return { kind: 'wait', code: 'day_full' };
  return { kind: 'run', bedrooms, postcode: facts.postcode };
}

/** The report input from the form's answers: the postcode as the address line (a form never asks the street), its bedrooms. */
export function formInput(i: { postcode: string; bedrooms: number; email: string | null }): AnalysisInput {
  const bedrooms = Math.max(0, Math.min(10, Math.trunc(i.bedrooms)));
  return {
    property: { address: `Property in ${i.postcode}`, postcode: i.postcode, bedrooms, guests: Math.max(1, Math.min(16, Math.max(1, bedrooms) * 2)) },
    email: i.email,
    propertyType: 'flat',
    bathrooms: undefined,
    parkingSpaces: 0,
    hasParking: false,
    outdoorSpace: 'none',
    askingPrice: null,
    rentPcm: null,
    sourceListing: null,
    checkedListingId: null,
    fromDeal: false,
    enhancedRequested: false,
  };
}

export type CheckSummary = {
  dry: boolean;
  looked: number;
  notYet: number;
  usedCalculator: number;
  ran: number;
  skipped: number;
  waiting: number;
  failed: number;
  /** Dry run: what each row would get (ids and decisions only). */
  would?: { rowId: string; decision: CheckDecision['kind']; code?: string }[];
};
