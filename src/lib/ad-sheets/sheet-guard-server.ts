import 'server-only';

import { createAdminClient, hasServiceRole } from '../supabase/admin';
import { readAdAccount } from '../leaddb/ad-account-server';
import { adSheetsEnabled } from './quiet-server';
import { sheetGuard, type GuardLink, type SheetGuard } from './sheet-guard.ts';

/**
 * The lead form sheet guard for one owner (sheet-guard.ts), read live. Fails OPEN to 'off' only when the switch itself
 * cannot be read as on (the feature off means no rule); a database error reading the link reads as 'needed' for a lead
 * database customer, so ads are never handed over on a failed read. Logs a code at most.
 */
export async function readSheetGuard(ownerId: string): Promise<SheetGuard> {
  if (!hasServiceRole()) return 'off';
  const enabled = await adSheetsEnabled();
  if (!enabled) return 'off';
  const account = await readAdAccount(ownerId).catch(() => null);
  if (!account) return 'off';
  const { data, error } = await createAdminClient().from('ad_sheet_links').select('state, ever_active').eq('owner_id', ownerId).maybeSingle();
  if (error) {
    console.error('[ad-sheets] guard read failed:', error.code ?? 'error');
    return 'needed';
  }
  const r = data as { state: NonNullable<GuardLink>['state']; ever_active: boolean | null } | null;
  return sheetGuard({ enabled, leadDb: true, link: r ? { state: r.state, everActive: r.ever_active === true } : null });
}
