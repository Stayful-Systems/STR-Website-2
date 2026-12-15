import 'server-only';

/**
 * A paid open: the member asks to see a deal's address, photos and listing
 * link. VERIFY BEFORE CHARGE — the page is read first (or a check from the
 * last six hours reused), and only a listing still on the market is charged
 * and unlocked. A listing that has just gone is retired on the spot and the
 * member sees "just gone", charged nothing.
 *
 * The deal_opens row is inserted as `pending` BEFORE the debit and flipped to
 * `open` after it, with the row id as the ledger's action_id: a crash between
 * the two is recovered by actionAlreadyCharged rather than charged twice.
 * Admins are never charged (and get no transaction). Shadow credit mode is
 * honoured the way the picks run does it: the balance pre-check applies only
 * when enforcing; the debit itself is allowed to go negative to cover the
 * race between the check and the charge.
 */
import { createAdminClient, hasServiceRole } from '../supabase/admin';
import { getBalance, debit, refund, actionAlreadyCharged, InsufficientCreditError } from '../credit/ledger';
import { isEnforcing } from '../credit/http';
import { afterDebit } from '../credit/after-debit';
import { getBillingSettings } from '../credit/unit-costs';
import { runMetered } from '../credit/context';
import { serverFetchEnabled } from '../listing/fetch';
import { postcodeAreaOf } from '../listing/normalise';
import { houseSpend } from '../deal-charges/paid';
import { openPricePence } from './ladder';
import { openProfitFor } from '../btl/view';
import { parseBtlCard } from '../btl/card';
import { openDecision, hasRecentLiveCheck, pendingOpenInFlight, type FetchOutcome } from './status';
import { retiredReasonFor } from './status';
import { applyLiveResult, fetchDealPage, loadDealById, loadScreenContext, loadSourcedListings, revalidateDeals, DEAL_COLUMNS, type Admin } from './server';
import { snapshotFromDeal } from './record';
import { PAID_VISIBILITY, type DealVisibility, dealVisibleTo } from './visibility';
import type { DealOpenRow, DealRow, VerifiedVia } from './types';
import type { ListingSnapshot } from '../listing/types';
import { KEPT_STATUS, type PipelineStatus } from '../listing/pipeline';
import { isFreeStandoutOpen, noteMemberActed } from '../standout/saved-server';

/** Fetch-backed opens one member may make in an hour: enough to browse, not enough to trip the shared breaker. */
export const OPENS_WITH_FETCH_PER_HOUR = 20;

export type OpenOutcome =
  | { ok: true; alreadyOpen: boolean; verifiedVia: VerifiedVia | null; chargedBasePence: number }
  | { ok: false; code: 'missing' | 'gone' | 'just_gone' | 'checking' | 'held' | 'insufficient_credit' | 'rate_limited' | 'failed'; requiredPence?: number; availablePence?: number };

const OPEN_COLUMNS = 'id, user_id, canonical_url, deal_id, status, opened_at, charged_base_pence, transaction_id, verified_via, status_at_open, band_at_open, annual_profit_at_open, checked_listing_id, saved_at, fetched';

/** The account's open row for a deal (any status), or null. */
export async function existingOpen(admin: Admin, userId: string, canonicalUrl: string): Promise<DealOpenRow | null> {
  const { data } = await admin.from('deal_opens').select(OPEN_COLUMNS).eq('user_id', userId).eq('canonical_url', canonicalUrl).maybeSingle();
  return (data as DealOpenRow | null) ?? null;
}

async function flipToOpen(admin: Admin, row: DealOpenRow, transactionId: number | null): Promise<boolean> {
  const { error } = await admin.from('deal_opens').update({ status: 'open', transaction_id: transactionId }).eq('id', row.id);
  if (error) console.error('[marketplace] open flip failed:', error.message);
  return !error;
}

/**
 * `userId` is the ACCOUNT that opens and pays — a team member's owner — so
 * one unlock opens the deal for the whole team and survives a member being
 * removed. `memberId` is the team member who pressed the button, recorded on
 * the debit for the owner's usage history.
 */
export async function openDeal(input: { userId: string; adminUser: boolean; dealId: string; memberId?: string | null; visibility: DealVisibility; profileId?: string | null; /** Batch 17: a deal_charges id. The card paid for this open, so no credit is touched (price 0, no debit). */ paidByCharge?: string }): Promise<OpenOutcome> {
  if (!hasServiceRole()) return { ok: false, code: 'failed' };
  const admin = createAdminClient();
  const now = new Date();
  const deal = await loadDealById(admin, input.dealId);
  if (!deal) return { ok: false, code: 'missing' };

  // ── Already theirs? Free forever, even after it has gone. ──
  const existing = await existingOpen(admin, input.userId, deal.canonical_url);
  if (existing?.status === 'open') return { ok: true, alreadyOpen: true, verifiedVia: existing.verified_via, chargedBasePence: Number(existing.charged_base_pence) };
  if (existing?.status === 'pending') {
    // Crash recovery: the debit may have gone through before the flip.
    if (input.adminUser || (await actionAlreadyCharged(existing.id))) {
      await flipToOpen(admin, existing, existing.transaction_id);
      return { ok: true, alreadyOpen: true, verifiedVia: existing.verified_via, chargedBasePence: Number(existing.charged_base_pence) };
    }
    // Not charged yet and still fresh: another request (a second tab, a
    // teammate) is opening this deal right now and will charge for it. Going
    // on would charge the same open twice; the member tries again in a moment.
    if (pendingOpenInFlight(existing.opened_at, now)) return { ok: false, code: 'failed' };
  }
  // Early access: an account that has never paid cannot open a deal inside
  // its window by any route. Checked after the "already theirs" branch so a
  // pool pick they were charged for stays open to them.
  if (!dealVisibleTo({ id: deal.id, live_since: deal.live_since }, input.visibility)) return { ok: false, code: 'missing' };
  if (deal.status === 'retired') return { ok: false, code: 'gone' };
  if (deal.status === 'pending_verify') return { ok: false, code: 'checking' };
  // On the shortlist for its own check (Batch 16), or its Project check (Batch 17): not yet a deal to open.
  if (deal.status === 'pending_check') return { ok: false, code: 'held' };

  // ── Price and balance, before any fetch ──
  const settings = await getBillingSettings();
  // Batch 25: a deal Stayful Intelligence saved for this account opens free (that deal only; the ladder is untouched).
  const freeStandout = !input.adminUser && (await isFreeStandoutOpen(input.userId, deal.id));
  const pence = houseSpend(input.adminUser, input.paidByCharge) || freeStandout ? 0 : openPricePence(await openBasisOf(admin, deal), settings.dealOpenLadder);
  if (pence > 0 && isEnforcing()) {
    const bal = await getBalance(input.userId).catch(() => null);
    if (!bal || bal.spendableBasePence < pence) return { ok: false, code: 'insufficient_credit', requiredPence: pence, availablePence: Math.max(0, Math.round(bal?.spendableBasePence ?? 0)) };
  }

  // ── Verify ──
  const fetchable = serverFetchEnabled(deal.source);
  let fetch: FetchOutcome | null = null;
  let status: ListingSnapshot['status'] | null = null;
  let fetched = false;
  let verifiedDeal: DealRow = deal;
  if (fetchable && !hasRecentLiveCheck(deal.last_checked_live_at, now)) {
    // The member's own fetch cap protects the portal breaker everyone shares.
    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    const { count } = await admin.from('deal_opens').select('id', { count: 'exact', head: true }).eq('user_id', input.userId).eq('fetched', true).gte('opened_at', hourAgo);
    if ((count ?? 0) >= OPENS_WITH_FETCH_PER_HOUR && !input.adminUser) return { ok: false, code: 'rate_limited' };
    const ctx = await loadScreenContext(10_000);
    const sourced = (await loadSourcedListings(admin, [deal.canonical_url])).get(deal.canonical_url);
    if (ctx && sourced) {
      fetched = true;
      const res = await runMetered({ userId: null, admin: false, action: 'deal_open_verify', actionId: existing?.id ?? crypto.randomUUID() }, () => fetchDealPage(deal));
      if (res === null) {
        fetch = 'unavailable';
      } else if (!res.ok) {
        fetch = res.code === 'not_found' ? 'not_found' : 'unavailable';
        // Record the failure the same way the recheck would (retire on not_found, back off otherwise).
        const outcome = await applyLiveResult(admin, deal, sourced.listing, res, ctx, now);
        if (outcome.kind === 'retired') fetch = 'ok_gone';
      } else {
        status = res.snapshot.status ?? null;
        const outcome = await applyLiveResult(admin, deal, sourced.listing, res, ctx, now);
        if (outcome.kind === 'retired') {
          fetch = 'ok_gone';
          status = (retiredReasonFor(status) ? status : null) as ListingSnapshot['status'] | null;
        } else if (outcome.kind === 'live') {
          fetch = 'ok_live';
          verifiedDeal = outcome.deal;
        } else {
          fetch = 'unavailable';
        }
      }
    }
  }
  const decision = openDecision({ fetchable, fetch, status, lastCheckedLiveAt: deal.last_checked_live_at, lastConfirmedAt: deal.last_confirmed_at, now });
  if (decision.kind === 'just_gone') {
    revalidateDeals();
    return { ok: false, code: 'just_gone' };
  }
  if (decision.kind === 'checking') {
    const { error } = await admin.from('marketplace_deals').update({ check_requested_at: now.toISOString(), next_check_due_at: now.toISOString(), updated_at: now.toISOString() }).eq('canonical_url', deal.canonical_url);
    if (error) console.error('[marketplace] check request failed:', error.message);
    return { ok: false, code: 'checking' };
  }

  // ── Insert pending, debit, flip ──
  let row = existing;
  if (!row) {
    const insert = {
      user_id: input.userId,
      canonical_url: deal.canonical_url,
      deal_id: deal.id,
      status: 'pending',
      charged_base_pence: pence,
      verified_via: input.adminUser ? 'admin' : decision.verifiedVia,
      status_at_open: 'available',
      band_at_open: verifiedDeal.band,
      annual_profit_at_open: verifiedDeal.annual_profit,
      fetched,
      // Saved profiles (Batch 13): the opener's active profile, only when they pay for themselves.
      ...(input.profileId && !input.memberId ? { profile_id: input.profileId } : {}),
    };
    const { data, error } = await admin.from('deal_opens').insert(insert).select(OPEN_COLUMNS).single();
    if (error) {
      if (error.code === '23505') {
        // Double submit: the other request owns the row; read it back and follow the same path.
        const again = await existingOpen(admin, input.userId, deal.canonical_url);
        if (again?.status === 'open') return { ok: true, alreadyOpen: true, verifiedVia: again.verified_via, chargedBasePence: Number(again.charged_base_pence) };
        return { ok: false, code: 'failed' };
      }
      console.error('[marketplace] open insert failed:', error.message);
      return { ok: false, code: 'failed' };
    }
    row = data as DealOpenRow;
  } else {
    // Batch 21 (B26): the refresh is conditional on the row's opened_at, so of
    // two requests taking over the same stale pending row only one goes on to
    // debit; the other finds it refreshed and stands down.
    const { data: taken, error } = await admin.from('deal_opens').update({ charged_base_pence: pence, verified_via: input.adminUser ? 'admin' : decision.verifiedVia, band_at_open: verifiedDeal.band, annual_profit_at_open: verifiedDeal.annual_profit, fetched: row.fetched || fetched, opened_at: now.toISOString() }).eq('id', row.id).eq('opened_at', row.opened_at).select('id');
    if (error) {
      console.error('[marketplace] pending refresh failed:', error.message);
      return { ok: false, code: 'failed' };
    }
    if ((taken?.length ?? 0) === 0) return { ok: false, code: 'failed' };
  }

  let transactionId: number | null = null;
  if (pence > 0) {
    try {
      transactionId = await debit(input.userId, pence, {
        allowNegative: true,
        meta: { action: 'deal_open', action_id: row.id, provider: 'marketplace', unit: 'deal_open', quantity: 1, unit_cost_pence: 0, markup: 1, raw_cost_pence: 0, description: `Deal sheet: ${[verifiedDeal.town, verifiedDeal.postcode_area].filter(Boolean).join(', ')} (${verifiedDeal.kind === 'rent' ? 'rent-to-rent' : 'to buy'})`, ...(input.memberId ? { member_id: input.memberId } : {}), ...(input.profileId && !input.memberId ? { profile_id: input.profileId } : {}) },
      });
    } catch (err) {
      if (err instanceof InsufficientCreditError) {
        await admin.from('deal_opens').delete().eq('id', row.id).eq('status', 'pending');
        return { ok: false, code: 'insufficient_credit', requiredPence: err.requiredPence, availablePence: Math.max(0, Math.round(err.availablePence)) };
      }
      console.error('[marketplace] open debit failed:', (err as Error)?.message ?? err);
      await admin.from('deal_opens').delete().eq('id', row.id).eq('status', 'pending');
      return { ok: false, code: 'failed' };
    }
    void afterDebit(input.userId).catch(() => {});
  }
  // The deal could have been retired by a concurrent recheck between the verify and here.
  const latest = await loadDealById(admin, deal.id);
  if (latest?.status === 'retired' || !(await flipToOpen(admin, row, transactionId))) {
    if (transactionId !== null) {
      try {
        await refund(transactionId, undefined, 'Deal went off market before unlock');
      } catch (err) {
        console.error('[marketplace] refund failed:', (err as Error)?.message ?? err);
      }
    }
    await admin.from('deal_opens').delete().eq('id', row.id).eq('status', 'pending');
    return { ok: false, code: latest?.status === 'retired' ? 'just_gone' : 'failed' };
  }
  // Batch 25: the label on a deal Stayful Intelligence saved comes off once it is opened.
  if (freeStandout) await noteMemberActed(input.userId, deal.id, 'opened');
  return { ok: true, alreadyOpen: false, verifiedVia: input.adminUser ? 'admin' : decision.verifiedVia, chargedBasePence: pence };
}

// ── The sheet ──

export interface DealSheetPrivate {
  address: string | null;
  postcode: string | null;
  listingUrl: string;
  photos: string[];
  snapshot: ListingSnapshot;
  open: DealOpenRow;
}

export interface DealSheet {
  deal: DealRow;
  listing: import('../listing/sourcing').SourcedListing | null;
  /** Only when the member has an open row (or is an admin). */
  priv: DealSheetPrivate | null;
}

/**
 * The listing behind a deal, with its private facts (address, postcode,
 * photos): the sourced row, the last page read, and the snapshot the sheet
 * and a Full analysis work from. Server-side only, and ungated: the CALLER
 * decides who may see any of it (dealSheet: an open; a Full analysis: to
 * check it can run before anything is charged, never shown).
 */
export async function dealListingFor(admin: Admin, deal: DealRow): Promise<{ listing: import('../listing/sourcing').SourcedListing | null; live: ListingSnapshot | null; snapshot: ListingSnapshot | null }> {
  const sourced = (await loadSourcedListings(admin, [deal.canonical_url])).get(deal.canonical_url) ?? null;
  const listing = sourced?.listing ?? null;
  const { data: snapRow } = await admin.from('listing_snapshots').select('snapshot').eq('canonical_url', deal.canonical_url).maybeSingle();
  const live = (snapRow?.snapshot as ListingSnapshot | undefined) ?? null;
  const snapshot = listing ? snapshotFromDeal(listing, live) : live;
  return { listing, live, snapshot };
}

export async function dealSheet(dealId: string, userId: string, adminUser: boolean, visibility: DealVisibility): Promise<DealSheet | null> {
  if (!hasServiceRole()) return null;
  const admin = createAdminClient();
  const deal = await loadDealById(admin, dealId);
  if (!deal) return null;
  const open = await existingOpen(admin, userId, deal.canonical_url);
  const unlocked = open?.status === 'open' || adminUser;
  // Inside its early-access window a deal does not exist for an account
  // that has never paid — unless it is already theirs (a pool pick).
  if (!unlocked && !dealVisibleTo({ id: deal.id, live_since: deal.live_since }, visibility)) return null;
  if (!unlocked) return { deal, listing: null, priv: null };
  const { listing, live, snapshot } = await dealListingFor(admin, deal);
  if (!snapshot) return { deal, listing, priv: null };
  const photos = [...new Set([...(live?.photos ?? []), ...(deal.photos ?? []), ...(deal.photo ? [deal.photo] : [])])];
  const openRow: DealOpenRow = open ?? { id: 'admin', user_id: userId, canonical_url: deal.canonical_url, deal_id: deal.id, status: 'open', opened_at: new Date().toISOString(), charged_base_pence: 0, transaction_id: null, verified_via: 'admin', status_at_open: null, band_at_open: null, annual_profit_at_open: null, checked_listing_id: null, saved_at: null, fetched: false };
  return {
    deal,
    listing,
    priv: { address: listing?.address ?? snapshot.displayAddress ?? null, postcode: listing?.postcode ?? snapshot.postcode ?? null, listingUrl: listing?.sourceUrl ?? deal.canonical_url, photos, snapshot, open: openRow },
  };
}

/**
 * Puts an opened deal on the person's OWN pipeline (checked_listings is
 * personal), at no charge and outside the daily resolve cap. `accountId` is
 * whose opens to look in: the team owner's for a member, since unlocks are
 * the team's.
 *
 * Insert-if-absent: a row the person already has for this listing (one they
 * checked or saved before) keeps its snapshot, quick view and re-check
 * stamps. Only its stage moves, and only when `stage` is given. A new row
 * starts at `stage`, else Kept. The snapshot is the live page's when there
 * is one, else a minimal one built from the listing.
 */
export async function saveOpenedDealToPipeline(userId: string, dealId: string, adminUser: boolean, accountId: string = userId, stage?: PipelineStatus): Promise<{ ok: true; checkedListingId: string; created: boolean } | { ok: false; code: 'missing' | 'not_open' | 'failed' }> {
  if (!hasServiceRole()) return { ok: false, code: 'failed' };
  // No visibility gate: the save needs an open, and an open is forever.
  const sheet = await dealSheet(dealId, accountId, adminUser, PAID_VISIBILITY);
  if (!sheet) return { ok: false, code: 'missing' };
  if (!sheet.priv) return { ok: false, code: 'not_open' };
  const admin = createAdminClient();
  const s = sheet.priv.snapshot;
  // The deal's own key, so the row always matches the deal it came from.
  const canonicalUrl = sheet.deal.canonical_url;
  const nowIso = new Date().toISOString();

  const existing = async (): Promise<{ id: string; status: string } | null> => {
    const { data, error } = await admin.from('checked_listings').select('id, status').eq('user_id', userId).eq('canonical_url', canonicalUrl).maybeSingle();
    if (error) console.error('[marketplace] pipeline read failed:', error.message);
    return (data as { id: string; status: string } | null) ?? null;
  };
  const moveTo = async (id: string, from: string): Promise<boolean> => {
    if (!stage || stage === from) return true;
    const { error } = await admin.from('checked_listings').update({ status: stage, updated_at: nowIso }).eq('id', id).eq('user_id', userId);
    if (error) console.error('[marketplace] pipeline stage failed:', error.message);
    return !error;
  };

  let checkedListingId: string;
  let created = false;
  const had = await existing();
  if (had) {
    if (!(await moveTo(had.id, had.status))) return { ok: false, code: 'failed' };
    checkedListingId = had.id;
  } else {
    const row = {
      user_id: userId,
      canonical_url: canonicalUrl,
      source: s.source,
      kind: s.kind,
      postcode: s.postcode ?? null,
      postcode_area: postcodeAreaOf(s.outcode ?? s.postcode) ?? sheet.deal.postcode_area,
      lat: s.lat ?? null,
      lng: s.lng ?? null,
      snapshot: { ...s, canonicalUrl },
      quick_estimate: null,
      deal: sheet.deal.deal ?? null,
      status: stage ?? KEPT_STATUS,
      listing_status: s.status ?? null,
      // Not a resolve: the daily cap counts last_checked_at, and this save spent nothing.
      last_checked_at: null,
      rechecked_at: null,
      updated_at: nowIso,
    };
    const { data, error } = await admin.from('checked_listings').insert(row).select('id').single();
    if (error?.code === '23505') {
      // A double submit got there first: use its row, and still apply the stage.
      const again = await existing();
      if (!again || !(await moveTo(again.id, again.status))) return { ok: false, code: 'failed' };
      checkedListingId = again.id;
    } else if (error || !data?.id) {
      console.error('[marketplace] pipeline save failed:', error?.message);
      return { ok: false, code: 'failed' };
    } else {
      checkedListingId = String(data.id);
      created = true;
    }
  }
  // The open row is the team's, so it records only the first save; the
  // pipeline row itself is looked up per person (by canonical_url).
  if (sheet.priv.open.id !== 'admin' && !sheet.priv.open.checked_listing_id) {
    const { error: upErr } = await admin.from('deal_opens').update({ checked_listing_id: checkedListingId, saved_at: nowIso }).eq('id', sheet.priv.open.id).is('checked_listing_id', null);
    if (upErr) console.error('[marketplace] saved update failed:', upErr.message);
  }
  return { ok: true, checkedListingId, created };
}

export interface OpenedDeal {
  open: DealOpenRow;
  deal: DealRow | null;
}

export async function listOpened(userId: string): Promise<OpenedDeal[]> {
  if (!hasServiceRole()) return [];
  const admin = createAdminClient();
  const { data, error } = await admin.from('deal_opens').select(OPEN_COLUMNS).eq('user_id', userId).eq('status', 'open').order('opened_at', { ascending: false }).limit(200);
  if (error) {
    console.error('[marketplace] listOpened failed:', error.message);
    return [];
  }
  const opens = (data ?? []) as DealOpenRow[];
  const ids = [...new Set(opens.map((o) => o.deal_id))];
  const deals = new Map<string, DealRow>();
  for (let i = 0; i < ids.length; i += 150) {
    // An open is forever, so no visibility gate: the member paid for these.
    const { data: rows } = await admin.from('marketplace_deals').select(DEAL_COLUMNS).in('id', ids.slice(i, i + 150));
    for (const d of (rows ?? []) as unknown as DealRow[]) deals.set(d.id, d);
  }
  return opens.map((open) => ({ open, deal: deals.get(open.deal_id) ?? null }));
}

/**
 * Batch 28: the figure the open ladder reads for this row (btl/view.ts
 * openProfitFor, the rule the card's price follows): its annual profit, or
 * for a deal in the pool only as a buy-to-let deal, its middle cashflow
 * over a year. Read without the buy-to-let card (schema behind), such a deal
 * opens at the ladder's first rung.
 */
export async function openBasisOf(admin: ReturnType<typeof createAdminClient>, deal: DealRow): Promise<number | null> {
  if (deal.kind !== 'sale' || deal.band === 'qualified') return openProfitFor({ ...deal, project: null });
  const { data, error } = await admin.from('marketplace_deals').select('btl, project').eq('id', deal.id).maybeSingle();
  const row = !error && data ? (data as { btl?: unknown; project?: unknown }) : null;
  return openProfitFor({ ...deal, project: row?.project ?? null, btl: parseBtlCard(row?.btl ?? null) });
}
