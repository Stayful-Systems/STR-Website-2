'use server';

import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isAdminEmail } from '@/lib/admin';
import { openDeal, saveOpenedDealToPipeline } from '@/lib/marketplace/open';
import { dealVisibilityFor } from '@/lib/marketplace/tier';
import { cleanPassReasons, isDealReaction, type DealReaction } from '@/lib/marketplace/reactions';
import { setDealReaction, setPassReasons } from '@/lib/marketplace/reactions-server';
import { createDealShare } from '@/lib/marketplace/share';
import { ensureReferralCode } from '@/lib/credit/referral';
import { siteUrl } from '@/lib/url';
import { payerFor } from '@/lib/team';
import { isPipelineStatus } from '@/lib/listing/pipeline';
import { dealReturnPath, myDealsFocusPath, withParam } from '@/lib/listing/return-path';
import { applyStageAfterOpen } from '@/lib/listing/stage-server';
import { activeProfileFor } from '@/lib/profiles/server';
import { logActivity } from '@/lib/activity/log';
import { noteRevealKeep } from '@/lib/intelligence/reveal-server';
import { todaysRateAction } from '@/app/welcome/actions';
import { payForDealLive, confirmViewFor } from '@/lib/deal-charges/pay-server';
import { readDealChargeSettings } from '@/lib/deal-charges/settings-server';
import { startDealCardSetup } from '@/lib/deal-charges/card-server';
import type { PayResult, ConfirmView } from '@/lib/deal-charges/pay-core';

const UUID = /^[0-9a-f-]{36}$/i;

async function member() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login?redirect=/deals');
  return { supabase, user, adminUser: isAdminEmail(user.email) };
}

/**
 * Open a deal sheet: verify the listing is still on the market, charge the
 * ladder price, unlock. Never from a bare link — the member presses the
 * button on the deal page.
 *
 * Two optional fields, sent only by My deals' "Open this deal to contact the
 * agent" (a stage past Kept needs the open): `stage`, applied to the member's
 * own pipeline once the open has gone through, and `back`, where to land
 * afterwards (a deal page or My deals only). Without them, nothing changes.
 */
export async function openDealAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  if (!UUID.test(id)) redirect('/deals?msg=missing');
  const { user, adminUser } = await member();
  // Academy Batch 17: while deal charges are on, an open is paid by card on the deal page's confirm sheet, never from
  // credit. Any other screen that still posts here lands on the deal page. Off (the default): unchanged.
  if ((await readDealChargeSettings()).enabled) redirect(`/deals/${encodeURIComponent(id)}`);
  // A team member opens deals for the team, on the owner's credit.
  const payer = await payerFor(user.id);
  if (payer.suspended) redirect(`/deals/${encodeURIComponent(id)}?msg=insufficient_credit`);
  let outcome;
  try {
    const visibility = await dealVisibilityFor(user.id, adminUser);
    const profileId = payer.memberId ? null : (await activeProfileFor(user.id))?.id ?? null;
    outcome = await openDeal({ userId: payer.payerId, adminUser, dealId: id, memberId: payer.memberId, visibility, profileId });
  } catch (err) {
    console.error('[deals] open failed:', err);
    redirect(`/deals/${encodeURIComponent(id)}?msg=failed`);
  }
  if (!outcome.ok) {
    if (outcome.code === 'missing') redirect('/deals?msg=missing');
    const extra = outcome.code === 'insufficient_credit' ? `&need=${outcome.requiredPence ?? 0}&have=${outcome.availablePence ?? 0}` : '';
    redirect(`/deals/${encodeURIComponent(id)}?msg=${outcome.code}${extra}`);
  }
  if (!outcome.alreadyOpen) logActivity(user.id, 'deal_open', { dealId: id, dedupeKey: `deal_open:${id}` });
  const stage = formData.get('stage');
  const staged = isPipelineStatus(stage) ? await applyStageAfterOpen({ userId: user.id, adminUser, dealId: id, payerId: payer.payerId, stage }) : true;
  if (isPipelineStatus(stage) && staged) logActivity(user.id, 'stage_move', { dealId: id, extras: { to: stage, via: 'open' } });
  const back = dealReturnPath(formData.get('back'));
  // The open went through either way; say so when the stage did not.
  if (!staged) redirect(withParam(back ?? `/deals/${encodeURIComponent(id)}`, 'msg', 'stage_failed'));
  if (back) redirect(outcome.alreadyOpen ? back : withParam(back, 'msg', 'opened'));
  redirect(`/deals/${encodeURIComponent(id)}${outcome.alreadyOpen ? '' : '?msg=opened'}`);
}

export async function savePipelineAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  if (!UUID.test(id)) redirect('/deals?msg=missing');
  const { user, adminUser } = await member();
  const payer = await payerFor(user.id);
  const result = await saveOpenedDealToPipeline(user.id, id, adminUser, payer.payerId);
  if (!result.ok) redirect(`/deals/${encodeURIComponent(id)}?msg=${result.code === 'missing' ? 'missing' : result.code === 'not_open' ? 'not_open' : 'save_failed'}`);
  // Batch 21 (E11): saving an opened deal to My deals is the member's doing (a Keep by another door).
  if (result.created) logActivity(user.id, 'stage_move', { dealId: id, extras: { to: 'kept', via: 'save', item: `l-${result.checkedListingId}` } });
  // The deal's place on My deals (the Explorer's listings pane still takes old links).
  redirect(myDealsFocusPath(`d-${id}`));
}

// ── Keep, Pass (and Share, below): called from the card's buttons ──
// These run from a client component, so they answer rather than redirect,
// and they never revalidate: a re-render would take the reason picker away
// from under the member. None of them touches credit.

export type ReactionActionResult = { ok: true; reaction: DealReaction | null } | { ok: false; error: 'signed_out' | 'missing' | 'gone' | 'failed' };

/** The signed-in member, or null. For actions a client calls: no redirect. */
async function signedIn() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user ? { user, adminUser: isAdminEmail(user.email) } : null;
}

/**
 * Sets the member's reaction to a deal to exactly `target` (null clears it).
 * The card works out the target from what it shows, so a replayed request
 * lands in the same state instead of flipping it back.
 */
export async function setDealReactionAction(dealId: unknown, target: unknown): Promise<ReactionActionResult> {
  if (typeof dealId !== 'string' || !UUID.test(dealId)) return { ok: false, error: 'missing' };
  if (target !== null && !isDealReaction(target)) return { ok: false, error: 'failed' };
  const me = await signedIn();
  if (!me) return { ok: false, error: 'signed_out' };
  // An account inside the early-access window cannot react to a deal it cannot see.
  const visibility = await dealVisibilityFor(me.user.id, me.adminUser);
  const profileId = (await activeProfileFor(me.user.id))?.id ?? null;
  const outcome = await setDealReaction(me.user.id, dealId, target, visibility, profileId);
  // Batch 22: the first Keep after the signup reveal records how long it took.
  const timing = outcome.ok && outcome.reaction === 'keep' ? await noteRevealKeep(me.user.id) : null;
  if (outcome.ok) logActivity(me.user.id, outcome.reaction ?? 'reaction_clear', { dealId, profileId, ...(timing ? { extras: { from: 'reveal', ms: timing.ms } } : {}) });
  return outcome.ok ? { ok: true, reaction: outcome.reaction } : { ok: false, error: outcome.code };
}

/** Why the member passed. Optional; only ever lands on a deal that is still a pass. */
export async function savePassReasonsAction(dealId: unknown, reasons: unknown): Promise<{ ok: boolean }> {
  if (typeof dealId !== 'string' || !UUID.test(dealId) || !Array.isArray(reasons)) return { ok: false };
  const me = await signedIn();
  if (!me) return { ok: false };
  const ok = await setPassReasons(me.user.id, dealId, reasons.slice(0, 20));
  if (ok) logActivity(me.user.id, 'pass_reasons', { dealId, profileId: (await activeProfileFor(me.user.id))?.id ?? null, extras: { reasons: cleanPassReasons(reasons.slice(0, 20)) } });
  return { ok };
}

export type ShareActionResult = { ok: true; url: string } | { ok: false; error: 'signed_out' | 'missing' | 'failed' };

/**
 * The member's public link to a deal (/d/<token>): what the card shows and
 * nothing more, with a join button carrying their referral code so both
 * sides get the referral credit. Free.
 */
export async function shareDealAction(dealId: unknown): Promise<ShareActionResult> {
  if (typeof dealId !== 'string' || !UUID.test(dealId)) return { ok: false, error: 'missing' };
  const me = await signedIn();
  if (!me) return { ok: false, error: 'signed_out' };
  const visibility = await dealVisibilityFor(me.user.id, me.adminUser);
  const share = await createDealShare(me.user.id, dealId, visibility);
  if (!share.ok) return { ok: false, error: share.code };
  logActivity(me.user.id, 'deal_share', { dealId });
  // The join button reads the sharer's code; make sure they have one. A
  // failure here must never cost them the link: the button falls back to a
  // plain sign-up.
  try {
    await ensureReferralCode(me.user.id);
  } catch (err) {
    console.warn('[deal-share] referral code failed:', (err as Error)?.message ?? err);
  }
  return { ok: true, url: siteUrl(`/d/${share.token}`) };
}

/**
 * Batch 30: "Use today's average" under a deal's profit range: back on the daily
 * average. Every figure on the card and the page behind it then reads the same rate.
 */
export async function resetRateAction(): Promise<void> {
  await member();
  await todaysRateAction();
}

// ── Academy Batch 17: unlocking a deal with the card ──
// Used only while deal_charge_enabled is on. While it is off payForDealAction answers 'off' after one settings read
// and the screen keeps calling openDealAction (credit), which is unchanged.

export type PayForDealResult = PayResult | { status: 'signed_out' };

/**
 * One tap on the confirm sheet: opens the deal and runs its full analysis for one card charge (src/lib/deal-charges).
 * Already unlocked (open and a full analysis, at any old price) costs nothing; an old open without a report costs one
 * charge and starts only the analysis. Awaits the fulfilment (the deal page's maxDuration covers it); 'processing'
 * means the card was charged and the cron is finishing the job.
 */
export async function payForDealAction(dealId: unknown): Promise<PayForDealResult> {
  if (typeof dealId !== 'string' || !UUID.test(dealId)) return { status: 'missing' };
  const me = await signedIn();
  if (!me) return { status: 'signed_out' };
  const payer = await payerFor(me.user.id);
  if (payer.suspended) return { status: 'declined', failure: 'seat_paused', message: 'Your seat on this account is paused.' };
  try {
    const result = await payForDealLive({ userId: me.user.id, accountId: payer.payerId, memberId: payer.memberId, adminUser: me.adminUser }, dealId);
    if (result.status === 'unlocked' && (result.chargeId || result.free)) logActivity(me.user.id, 'deal_open', { dealId, dedupeKey: `deal_open:${dealId}` });
    return result;
  } catch (err) {
    console.error('[deals] pay for deal failed:', (err as { code?: string })?.code ?? 'error');
    return { status: 'pending' };
  }
}

/** The confirm line's facts: the price (VAT on or off), the card it would be charged to, or what is needed to add one. */
export async function cardForConfirmAction(): Promise<ConfirmView | { enabled: false; signedOut: true }> {
  const me = await signedIn();
  if (!me) return { enabled: false, signedOut: true };
  const payer = await payerFor(me.user.id);
  return confirmViewFor(payer.payerId);
}

/** Starts the card form (Stripe setup mode) and says where to send the member. They come back to `returnPath`. */
export async function startDealCardAction(returnPath: unknown): Promise<{ ok: true; url: string } | { ok: false }> {
  if (typeof returnPath !== 'string') return { ok: false };
  const me = await signedIn();
  if (!me) return { ok: false };
  const payer = await payerFor(me.user.id);
  if (payer.suspended) return { ok: false };
  try {
    const r = await startDealCardSetup(payer.payerId, returnPath);
    return r.ok ? { ok: true, url: r.url } : { ok: false };
  } catch {
    return { ok: false };
  }
}
