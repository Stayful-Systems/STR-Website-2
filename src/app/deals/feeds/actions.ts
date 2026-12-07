'use server';

import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { feedAccess } from '@/lib/member-feeds/access';
import * as store from '@/lib/member-feeds/store';
import { createFeedWith, deleteFeedWith, renameFeedWith, updateFeedFiltersWith, type ActionResult, type FeedDeps } from '@/lib/member-feeds/actions-core';

/** Server actions for My deal feeds. Each checks the signed-in user, then membership, then the rules in actions-core. */

const deps: FeedDeps = {
  access: feedAccess,
  getFeed: (p, id) => store.getFeed(p, id),
  create: (p, n, f) => store.createFeed(p, n, f),
  update: (p, id, n, f) => store.updateFeed(p, id, n, f),
  remove: (p, id) => store.deleteFeed(p, id),
  revalidate: () => revalidatePath('/deals/feeds'),
};

async function userId(): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id ?? null;
}

type Raw = Record<string, string | string[] | undefined>;

/** The form's values in the same names /deals uses (type, areas, beds, minPrice...). */
function rawFrom(fd: FormData): Raw {
  const out: Raw = {};
  for (const key of ['type', 'areas']) out[key] = fd.getAll(key).map(String);
  for (const key of ['kind', 'beds', 'minPrice', 'maxPrice', 'minProfit', 'minUplift']) {
    const v = fd.get(key);
    if (typeof v === 'string') out[key] = v;
  }
  return out;
}

const text = (fd: FormData, k: string) => String(fd.get(k) ?? '');

export async function createFeed(fd: FormData): Promise<ActionResult> {
  const id = await userId();
  if (!id) return { code: 'not_member' };
  return createFeedWith(deps, id, text(fd, 'name'), rawFrom(fd));
}

export async function renameFeed(fd: FormData): Promise<ActionResult> {
  const id = await userId();
  if (!id) return { code: 'not_member' };
  return renameFeedWith(deps, id, text(fd, 'id'), text(fd, 'name'));
}

export async function updateFeedFilters(fd: FormData): Promise<ActionResult> {
  const id = await userId();
  if (!id) return { code: 'not_member' };
  return updateFeedFiltersWith(deps, id, text(fd, 'id'), rawFrom(fd));
}

export async function deleteFeed(fd: FormData): Promise<ActionResult> {
  const id = await userId();
  if (!id) return { code: 'not_member' };
  return deleteFeedWith(deps, id, text(fd, 'id'));
}
