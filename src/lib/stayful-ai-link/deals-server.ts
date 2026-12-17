import 'server-only';

/**
 * Batch 22, Phase 4c: the live wiring for deals-core.ts. Market Explorer's own snapshot (getAreaCards), the /deals grid's own
 * query (listDeals under dealVisibilityFor, so dupe hiding, early access and passes apply as they do on the page), and the
 * Batch 3 feed store (create_member_feed under its advisory lock). Nothing here is a new query.
 *
 * Never logs a deal address, a figure or a feed's contents: a code or an error name at most.
 */
import { createAdminClient } from '../supabase/admin';
import { isAdminEmail } from '../admin';
import { getAreaCards } from '../market/cached';
import { listDeals } from '../marketplace/queries';
import { dealVisibilityFor } from '../marketplace/tier';
import { areaDealView, type DealCard } from '../marketplace/grid';
import { getBillingSettings } from '../credit/unit-costs';
import { feedAccess } from '../member-feeds/access';
import { createFeed, deleteFeed, getFeed, listFeeds } from '../member-feeds/store';
import type { ActAnswer, ReadAnswer, UndoAnswer } from './core';
import { readActionConfig } from '@/lib/si-actions/store-server';
import { actSaveFeed, dealSearchArgs, marketExplorerArgs, readDealSearch, readMarketExplorer, readMyFeeds, saveFeedArgs, undoSaveFeed, FEED_TOKEN, type FeedsDeps } from './deals-core';

type Admin = ReturnType<typeof createAdminClient>;

export function liveFeedsDeps(admin: Admin): FeedsDeps {
  return {
    access: (owner) => feedAccess(owner),
    list: (owner) => listFeeds(owner, admin as never),
    create: (owner, name, filters) => createFeed(owner, name, filters, admin as never),
    get: (owner, id) => getFeed(owner, id, admin as never),
    remove: (owner, id) => deleteFeed(owner, id, admin as never),
    now: () => new Date(),
    undoHours: async () => (await readActionConfig(admin)).undoHours,
  };
}

export const DEALS_READS = ['market_explorer', 'deal_search', 'my_feeds'] as const;
export type DealsRead = (typeof DEALS_READS)[number];
export const isDealsRead = (n: string): n is DealsRead => (DEALS_READS as readonly string[]).includes(n);

export async function dealsReadLive(admin: Admin, owner: string, name: DealsRead, args: Record<string, unknown>): Promise<ReadAnswer> {
  try {
    if (name === 'market_explorer') return await readMarketExplorer(marketExplorerArgs.parse(args), () => getAreaCards() as never);
    if (name === 'my_feeds') return await readMyFeeds(owner, liveFeedsDeps(admin));
    const { data } = await admin.from('profiles').select('email').eq('id', owner).maybeSingle();
    const email = (data as { email?: string | null } | null)?.email;
    const visibility = await dealVisibilityFor(owner, isAdminEmail(email));
    const widths = (await getBillingSettings()).dealPricing.profitRangePct;
    const now = new Date();
    return await readDealSearch(dealSearchArgs.parse(args), {
      list: (f) => listDeals(f, visibility, { userId: owner }),
      // No photo link and no address: areaDealView reads public columns only, and dealRow keeps a closed set.
      view: (c) => areaDealView(c as DealCard, null, now, widths),
    });
  } catch (err) {
    console.error('[stayful-ai] deals read failed:', err instanceof Error ? err.name : 'unknown');
    return { ok: false, code: 'unavailable' };
  }
}

export async function saveFeedLive(admin: Admin, owner: string, args: Record<string, unknown>): Promise<ActAnswer> {
  return actSaveFeed(owner, saveFeedArgs.parse(args), liveFeedsDeps(admin));
}

export const isFeedToken = (t: string): boolean => FEED_TOKEN.test(t);
export const undoFeedLive = (admin: Admin, owner: string, token: string): Promise<UndoAnswer> => undoSaveFeed(owner, token, liveFeedsDeps(admin));

