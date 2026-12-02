import 'server-only';

import { createAdminClient } from '../supabase/admin';
import { postcodeAreaOf } from '../listing/normalise';
import { enqueueAdLeadPush } from '../leaddb/ad-deliver';
import { runWebsiteReport } from '../websites/report-server';
import { calculatorStopped } from '../websites/calculator-server';
import { isCalculatorMode } from '../websites/calculator';
import { ukDayWindow } from '../websites/calculator-limit';
import { readAdCalcReportsPerDay } from '../websites/calc-settings-server';
import { notifySheetLead } from './notify-server';
import { DEFAULT_REPORT_WAIT_HOURS, DEFAULT_REPORTS_PER_RUN, type CheckRow, type CheckSummary } from './report-check.ts';
import { runReportCheck, type ReportCheckDeps } from './report-check-run.ts';

/**
 * The daily form-lead check on the live database (report-check.ts, report-check-run.ts). Logs carry ids and codes only,
 * never a name, email, phone, postcode or answer.
 */

const db = () => createAdminClient();
/** A calculator lead made up to this long before the sheet row counts as the same visit (the row is read up to an hour later). */
const MATCH_BEFORE_MS = 6 * 3_600_000;

type Site = { id: string; funnelId: string; userId: string; mode: unknown };

async function numberSetting(key: string, fallback: number, max: number): Promise<number> {
  const { data } = await db().from('billing_settings').select('value').eq('key', key).maybeSingle();
  const n = Number((data as { value: unknown } | null)?.value);
  return Number.isFinite(n) && n >= 1 && n <= max ? Math.floor(n) : fallback;
}

export function supabaseReportCheckDeps(): ReportCheckDeps {
  const sites = new Map<string, Site | null>();
  const siteOf = async (ownerId: string): Promise<Site | null> => {
    if (sites.has(ownerId)) return sites.get(ownerId)!;
    const { data } = await db().from('websites').select('id, funnel_id, user_id, mode').eq('user_id', ownerId).maybeSingle();
    const r = data as { id: string; funnel_id: string; user_id: string; mode: unknown } | null;
    const site = r && isCalculatorMode(r.mode) ? { id: r.id, funnelId: r.funnel_id, userId: r.user_id, mode: r.mode } : null;
    sites.set(ownerId, site);
    return site;
  };
  const hasReport = async (leadId: string) => {
    const { data } = await db().from('website_reports').select('lead_id').eq('lead_id', leadId).maybeSingle();
    return Boolean(data);
  };
  return {
    waitHours: () => numberSetting('ad_sheet_report_wait_hours', DEFAULT_REPORT_WAIT_HOURS, 24 * 14),
    perRun: () => numberSetting('ad_sheet_reports_per_run', DEFAULT_REPORTS_PER_RUN, 50),

    async waitingRows(limit) {
      const { data, error } = await db().from('ad_sheet_rows').select('id, owner_id, lead_id, created_at, answers').eq('state', 'awaiting_calculator').not('lead_id', 'is', null).order('created_at', { ascending: true }).limit(limit);
      if (error) throw new Error(`ad_sheet_rows ${error.code ?? 'error'}`);
      return ((data ?? []) as { id: string; owner_id: string; lead_id: string; created_at: string; answers: Record<string, string> | null }[]).map((r) => ({
        rowId: r.id,
        ownerId: r.owner_id,
        leadId: r.lead_id,
        createdAt: r.created_at,
        answers: r.answers,
      }));
    },

    async facts(row) {
      const site = await siteOf(row.ownerId);
      const { data: lead } = await db().from('leads').select('email, phone, postcode').eq('id', row.leadId).eq('user_id', row.ownerId).maybeSingle();
      const l = lead as { email: string | null; phone: string | null; postcode: string | null } | null;
      const leadHasReport = await hasReport(row.leadId);
      let calculatorLeadId: string | null = null;
      if (site && l && !leadHasReport) {
        const since = new Date(new Date(row.createdAt).getTime() - MATCH_BEFORE_MS).toISOString();
        for (const [col, v] of [['email', l.email], ['phone', l.phone]] as const) {
          if (!v || calculatorLeadId) continue;
          const { data: hits } = await db().from('leads').select('id').eq('user_id', row.ownerId).eq('funnel_id', site.funnelId).eq(col, v).neq('id', row.leadId).gte('created_at', since).limit(5);
          for (const h of (hits ?? []) as { id: string }[]) {
            if (await hasReport(h.id)) {
              calculatorLeadId = h.id;
              break;
            }
          }
        }
      }
      let overCap = false;
      if (site) {
        const w = ukDayWindow(new Date());
        const { count } = await db().from('website_reports').select('lead_id', { count: 'exact', head: true }).eq('website_id', site.id).gte('created_at', w.startIso).lt('created_at', w.endIso);
        overCap = (count ?? 0) >= (await readAdCalcReportsPerDay());
      }
      return {
        leadHasReport,
        calculatorLeadId,
        postcode: l?.postcode ?? null,
        // No calculator site any more (or no lead): treated as stopped, so nothing runs and the row waits.
        stopped: !site || !l || (await calculatorStopped({ mode: site.mode, userId: site.userId } as Parameters<typeof calculatorStopped>[0])),
        overCap,
      };
    },

    async leadEmail(leadId) {
      const { data } = await db().from('leads').select('email').eq('id', leadId).maybeSingle();
      return (data as { email: string | null } | null)?.email ?? null;
    },

    async prepareReport(row: CheckRow, input) {
      const site = await siteOf(row.ownerId);
      if (!site) return false;
      const { data: saved, error } = await db()
        .from('leads')
        .update({ address: input.property.address, postcode: input.property.postcode, postcode_area: postcodeAreaOf(input.property.postcode), bedrooms: input.property.bedrooms, input })
        .eq('id', row.leadId)
        .eq('user_id', row.ownerId)
        .eq('funnel_id', site.funnelId)
        .is('address', null)
        .select('id');
      if (error || (saved ?? []).length === 0) return false;
      const { data: ins, error: insError } = await db().from('website_reports').upsert({ lead_id: row.leadId, website_id: site.id, state: 'awaiting_address' }, { onConflict: 'lead_id', ignoreDuplicates: true }).select('lead_id');
      return !insError && (ins ?? []).length > 0;
    },

    async runReport(leadId) {
      const st = await runWebsiteReport(leadId);
      return st?.state ?? null;
    },

    async recordUnrunnable(row) {
      const site = await siteOf(row.ownerId);
      if (!site) return false;
      const { data, error } = await db().from('website_reports').upsert({ lead_id: row.leadId, website_id: site.id, state: 'failed', completed_at: new Date().toISOString() }, { onConflict: 'lead_id', ignoreDuplicates: true }).select('lead_id');
      return !error && (data ?? []).length > 0;
    },

    pushAdLead: (leadId) => enqueueAdLeadPush(leadId),
    notifyOperator: (leadId) => notifySheetLead(leadId),

    async markRow(rowId, state, code, atIso) {
      const { data, error } = await db().from('ad_sheet_rows').update({ state, report_code: code, checked_at: atIso }).eq('id', rowId).eq('state', 'awaiting_calculator').select('id');
      if (error) throw new Error(`ad_sheet_rows ${error.code ?? 'error'}`);
      return (data ?? []).length > 0;
    },

    now: () => new Date(),
    log: (event, fields) => console.error(`[ad-sheets] ${event}`, JSON.stringify(fields)),
  };
}

export function runReportCheckLive(opts: { dry?: boolean } = {}): Promise<CheckSummary> {
  return runReportCheck(supabaseReportCheckDeps(), opts);
}
