'use server';

import { revalidatePath } from 'next/cache';
import { chooseProblemText } from '@/lib/domains/member-view';
import { connectOwnDomain, connectProblemText } from '@/lib/domains/own-domain-run';
import { createLiveStore, liveDomainEngine } from '@/lib/domains/store-server';
import { getVercel } from '@/lib/domains/vercel';
import { appHostOf } from '@/lib/domains/redirect';
import { websiteActor } from './context';

/**
 * Batch 33: the member picks their web address.
 *
 * The site is found by WHO IS SIGNED IN (websiteActor: the account owner's own
 * website), never from the form: the only thing read from the form is the
 * chosen name, and the engine accepts it only if it is in the list this site
 * was offered in the last 24 hours (website_domain_offers). So a member cannot
 * choose, change or buy anything for another member's site, or any name that
 * was not suggested. The name cannot change once it is being bought.
 */

export interface DomainChoiceState {
  error?: string;
  chosen?: boolean;
}

const refresh = () => revalidatePath('/leads/setup/website', 'layout');

export async function chooseDomainAction(_prev: DomainChoiceState, formData: FormData): Promise<DomainChoiceState> {
  const r = await websiteActor();
  if (!r.ok) return { error: r.reason === 'signed_out' ? 'Please sign in again.' : 'We could not do that just now. Please try again.' };
  const name = formData.get('name');
  if (typeof name !== 'string' || !name) return { error: 'Please choose one of the addresses below.' };

  const engine = liveDomainEngine();
  const result = await engine.chooseName({ websiteId: r.actor.site.id, name });
  if (!result.ok) {
    // Stale or unknown suggestions: fetch fresh ones so the page shows something to pick.
    if (result.reason === 'offer_expired' || result.reason === 'not_offered') await engine.offerNames({ websiteId: r.actor.site.id }, { refresh: true }).catch(() => undefined);
    refresh();
    return { error: chooseProblemText(result.reason) };
  }
  refresh();
  return { chosen: true };
}

export interface OwnDomainState {
  error?: string;
  connected?: boolean;
}

/**
 * Academy Batch 5 Phase 3: the member connects a domain they already own. Same rule as the picker: the site is the
 * signed-in owner's own (websiteActor), and the only thing read from the form is the typed name. connectOwnDomain
 * refuses while the admin switch is off, when the site is not live, when it already has a domain, and for any name
 * that is not a plain .co.uk, .uk or .com. It never calls the registrar: Stayful does not buy, renew or charge it.
 */
export async function connectOwnDomainAction(_prev: OwnDomainState, formData: FormData): Promise<OwnDomainState> {
  const r = await websiteActor();
  if (!r.ok) return { error: r.reason === 'signed_out' ? 'Please sign in again.' : 'We could not do that just now. Please try again.' };
  const name = formData.get('name');
  if (typeof name !== 'string' || !name.trim() || name.length > 253) return { error: connectProblemText('bad_name') };
  const result = await connectOwnDomain({ store: createLiveStore(), vercel: () => getVercel(), appHost: appHostOf(process.env.NEXT_PUBLIC_SITE_URL) }, { websiteId: r.actor.site.id, name });
  refresh();
  if (!result.ok) return { error: connectProblemText(result.reason) };
  return { connected: true };
}
