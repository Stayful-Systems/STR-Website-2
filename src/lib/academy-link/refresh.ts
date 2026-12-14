import type { AcademyAnswer } from "./member.ts";
import { stripeColumns } from "./stripe-columns.ts";

/**
 * Batch 17 backfill: re-ask the academy about every academy_links row and store the answer
 * (member_status, stripe ids, checked_at). `dry` counts and writes nothing. Logs ids/codes only.
 * Never touches deal_pm_id, profiles, website_build or the linking.
 */
export interface RefreshDeps {
  listLinks: () => Promise<{ academyUserId: string }[]>;
  ask: (academyUserId: string) => Promise<AcademyAnswer>;
  write: (academyUserId: string, columns: Record<string, unknown>) => Promise<boolean>;
  now: () => string;
}

export interface RefreshSummary {
  dry: boolean;
  links: number;
  asked: number;
  updated: number;
  withStripe: number;
  failed: number;
  failures: Record<string, number>;
}

export async function refreshAcademyLinks(deps: RefreshDeps, opts: { dry: boolean }): Promise<RefreshSummary> {
  const links = await deps.listLinks();
  const out: RefreshSummary = { dry: opts.dry, links: links.length, asked: 0, updated: 0, withStripe: 0, failed: 0, failures: {} };
  if (opts.dry) return out;
  for (const l of links) {
    out.asked += 1;
    const a = await deps.ask(l.academyUserId);
    if (!a.ok) {
      out.failed += 1;
      out.failures[a.reason] = (out.failures[a.reason] ?? 0) + 1;
      continue;
    }
    const cols = stripeColumns(a.status, a.stripe);
    if (cols.stripe_account || cols.stripe_customer_id) out.withStripe += 1;
    const ok = await deps.write(l.academyUserId, { member_status: a.status, ...cols, checked_at: deps.now() });
    if (ok) out.updated += 1;
    else {
      out.failed += 1;
      out.failures.write_failed = (out.failures.write_failed ?? 0) + 1;
    }
  }
  return out;
}
