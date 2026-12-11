/**
 * Academy Batch 5 Phase 3: a member connects a domain they ALREADY own (behind the billing_settings switch
 * domain_byo_enabled, default off). Never calls the registrar: Stayful does not buy, renew or charge it, and the member
 * sets the DNS records at their own registrar.
 *
 *   connectOwnDomain({ websiteId, name })
 *     refuses when the switch is off, the site is not live, the site already has an active domain row, the name is
 *     invalid or ours, or the name is another site's. Otherwise: the bare name and www.<name> are added to the Vercel
 *     project, a row is inserted (source 'own', status 'connecting'), and the DNS records Vercel wants are returned as
 *     plain data. The cron then advances connecting -> live once Vercel verifies it (the same path as a bought domain).
 *
 *   ownDomainRecords(vercel, name)   the records to show again later (the setup page reads them every visit)
 *
 * Pure of server-only and the network: every dependency is injected, so the tests run it with the fakes.
 */
import { normaliseOwnDomain, validOwnDomain } from './name.ts';
import { StoreConflict, type DomainStore } from './purchase-server.ts';
import type { VercelDomains } from './vercel.ts';

/** One DNS record the member adds where they bought the domain. */
export interface DnsRecord {
  type: 'A' | 'CNAME';
  /** "@" is the bare domain; "www" is www.<name>. */
  host: string;
  value: string;
}

export type ConnectReason = 'off' | 'no_site' | 'not_live' | 'has_domain' | 'bad_name' | 'name_taken' | 'unavailable' | 'conflict';

export type ConnectResult =
  | { ok: true; domainId: string; name: string; records: DnsRecord[] }
  | { ok: false; reason: ConnectReason };

export interface OwnDomainDeps {
  store: DomainStore;
  /** Throws VercelError('not_configured') when nothing is set up. */
  vercel: () => VercelDomains;
  /** The app's own host, so it can never be connected as a member's domain. */
  appHost?: string;
}

/** The records Vercel asks for this project, as plain data. Empty when Vercel cannot say (the page shows "we will email you"). */
export async function ownDomainRecords(vercel: VercelDomains, name: string): Promise<DnsRecord[]> {
  try {
    const cfg = await vercel.domainConfig(name);
    const records: DnsRecord[] = [];
    const ip = cfg.recommendedIPv4[0];
    if (ip) records.push({ type: 'A', host: '@', value: ip });
    if (cfg.recommendedCNAME) records.push({ type: 'CNAME', host: 'www', value: cfg.recommendedCNAME });
    return records;
  } catch {
    return [];
  }
}

export async function connectOwnDomain(deps: OwnDomainDeps, input: { websiteId: string; name: string }): Promise<ConnectResult> {
  const { store } = deps;
  const settings = await store.settings();
  if (!settings.byoOn) return { ok: false, reason: 'off' };
  const site = await store.site(input.websiteId);
  if (!site) return { ok: false, reason: 'no_site' };
  if (site.status !== 'live') return { ok: false, reason: 'not_live' };

  const name = normaliseOwnDomain(input.name);
  if (!validOwnDomain(name, deps.appHost)) return { ok: false, reason: 'bad_name' };

  if (await store.domainForSite(site.id)) return { ok: false, reason: 'has_domain' };
  // Checked before Vercel is touched: a name another site holds must never be added to, or later removed from, the project by us.
  if (await store.domainByName(name)) return { ok: false, reason: 'name_taken' };

  let vercel: VercelDomains;
  try {
    vercel = deps.vercel();
    await vercel.addDomain(name);
    await vercel.addWwwRedirect(name);
  } catch {
    return { ok: false, reason: 'unavailable' };
  }

  let row;
  try {
    row = await store.insertOwnDomain({ websiteId: site.id, ownerId: site.userId, name });
  } catch (e) {
    if (e instanceof StoreConflict) return { ok: false, reason: 'conflict' };
    throw e;
  }
  return { ok: true, domainId: row.id, name, records: await ownDomainRecords(vercel, name) };
}

/** The plain-English message for a refused connect. */
export function connectProblemText(reason: ConnectReason): string {
  switch (reason) {
    case 'off':
      return 'Connecting your own web address is not available yet.';
    case 'not_live':
      return 'Your website needs to be live first.';
    case 'has_domain':
      return 'Your website already has a web address.';
    case 'bad_name':
      return 'Please type a web address ending .co.uk, .uk or .com, such as yourcompany.co.uk.';
    case 'name_taken':
    case 'conflict':
      return 'That web address is already connected to another website.';
    default:
      return 'We could not connect that address just now. Please try again in a minute.';
  }
}
