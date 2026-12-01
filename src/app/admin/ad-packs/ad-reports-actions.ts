'use server';

import { revalidatePath } from 'next/cache';
import { isAdminEmail } from '@/lib/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { liveCronDeps } from '@/lib/ad-reports/alerts-server';
import { runAdReportsCron } from '@/lib/ad-reports/cron';
import { liveAdReportStore } from '@/lib/ad-reports/store';
import { planSetActive, type AdReportsAdminResult } from '@/lib/ad-reports/admin';

/**
 * Batch 69, Phase 8: /admin/ad-packs' ad reports actions. Each checks the admin
 * FIRST, from the verified session user (never an argument). The cron buttons
 * run the same core as /api/internal/ad-reports; "Set active" is the rollback
 * for a wrong contact-only switch and writes ad_report_accounts.state only.
 * Nothing returned or logged carries a landlord's details: counts, states and
 * owner ids. A 'use server' module exports only async functions.
 */

const NOT_ALLOWED = 'Not allowed, or something went wrong. Please try again.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function adminId(): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user || !isAdminEmail(user.email)) return null;
  return user.id ?? null;
}

export async function runAdReportsCronAction(dry: boolean): Promise<AdReportsAdminResult> {
  if (!(await adminId())) return { ok: false, message: NOT_ALLOWED };
  try {
    const result = await runAdReportsCron({ dry: dry === true, now: new Date() }, liveCronDeps());
    if (!result.dry) revalidatePath('/admin/ad-packs');
    const what = result.dry ? 'Dry run: nothing was changed or sent.' : 'Run finished.';
    return {
      ok: true,
      message: `${what} ${result.accounts} account${result.accounts === 1 ? '' : 's'} looked at, ${result.owners.length} with something to do${result.truncated ? ' (stopped early on time; run again)' : ''}.`,
      summary: JSON.stringify(result, null, 2),
    };
  } catch {
    console.error('[ad-reports] admin cron failed');
    return { ok: false, message: 'Could not run the job just now. Please try again.' };
  }
}

export async function setAdReportsActiveAction(ownerId: string, dry: boolean): Promise<AdReportsAdminResult> {
  const admin = await adminId();
  if (!admin) return { ok: false, message: NOT_ALLOWED };
  if (typeof ownerId !== 'string' || !UUID.test(ownerId)) return { ok: false, message: 'That is not a member.' };
  try {
    const store = liveAdReportStore();
    const acct = await store.account(ownerId);
    const plan = planSetActive(acct?.state ?? null);
    if (!plan.ok) return { ok: false, message: plan.message };
    if (dry === true) return { ok: true, message: `Dry run: ${plan.message}` };
    // Re-read just before the write: the cron or a card update may have moved the state.
    const fresh = await store.account(ownerId);
    const again = planSetActive(fresh?.state ?? null);
    if (!again.ok) return { ok: false, message: again.message };
    await store.upsertAccount(ownerId, { state: 'active' });
    console.info(`[admin] ad-reports: ${admin} set ${ownerId} active`);
    revalidatePath('/admin/ad-packs');
    return { ok: true, message: 'Set to active.' };
  } catch {
    return { ok: false, message: 'Could not do that just now. Nothing was changed.' };
  }
}
