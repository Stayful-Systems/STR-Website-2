import 'server-only';

import { createAdminClient, hasServiceRole } from '../supabase/admin';
import { createSupabaseServerClient } from '../supabase/server';
import { domainIsLiveFor, domainOfSite } from '../domains/store-server';
import { ownSite, parseSiteSettings, siteById } from '../websites/store-server';
import { isBatch5Build } from '../academy-build/hold-server';
import { readPushedBedrooms } from '../leaddb/ad-profile-server';
import { linkMissingLeads } from './attribution-server';
import { generatePack } from './generate-server';
import { adPackAdminRunner, type AdPackAdminRunner, type RegenSource } from './admin-run.ts';
import { ADMIN_PACK_LIMIT, buildAdminView, type AdminAdInput, type AdminLinkInput, type AdminOwnerInput, type AdminRenderInput, type AdminView } from './admin-view.ts';
import { appHost } from './links.ts';
import { writeHouseOwnerIds } from './house-owners-server';
import { PACK_COLUMNS, toPackRow } from './rows.ts';
import type { PackRow } from './store-types.ts';

/**
 * Batch 38: what /admin/ad-packs shows and does. Service role only.
 *
 * Reads (light, limited): ad_packs (newest first, 200 at most), the owners'
 * email (profiles) and company name (websites.settings), the packs' ads
 * (id, pack, version, angle, code), the packs' video renders (38b: voice, state,
 * attempts, short error code, cost) and the link rows of those owners
 * (owner, pack ad, match only: never a lead's id or contact details).
 *
 * Writes: none here. The actions go through generatePack (by:'admin') and
 * linkMissingLeads, which write only the pack, its ads and files, its run
 * rows and ad_pack_lead_links. Nothing writes `leads`.
 *
 * Logs carry a table name and an error code, never a lead, a text or an address.
 */

export type AdPacksAdminData = { available: boolean; readError: string | null; view: AdminView; linksTruncated: boolean };

const EMPTY: AdminView = { rows: [], totals: { packs: 0, taggedLeads: 0, untagged: 0, unplaced: 0, costPence: 0 } };

const PAGE = 1000;
/** Link rows read in all (20 pages). The table's own counts say so when it is cut off. */
const MAX_LINK_PAGES = 20;

export async function loadAdPacksAdmin(): Promise<AdPacksAdminData> {
  if (!hasServiceRole()) return { available: false, readError: null, view: EMPTY, linksTruncated: false };
  const db = createAdminClient();
  const packsRes = await db.from('ad_packs').select(PACK_COLUMNS).order('created_at', { ascending: false }).limit(ADMIN_PACK_LIMIT);
  if (packsRes.error) {
    console.error('[ad-packs] admin packs read failed:', packsRes.error.code ?? 'error');
    return { available: true, readError: 'Could not read the packs just now.', view: EMPTY, linksTruncated: false };
  }
  const packs: PackRow[] = ((packsRes.data ?? []) as unknown as Record<string, unknown>[]).map(toPackRow);
  if (packs.length === 0) return { available: true, readError: null, view: EMPTY, linksTruncated: false };

  const ownerIds = [...new Set(packs.map((p) => p.ownerId))];
  const packIds = packs.map((p) => p.id);
  const [profiles, sites, adsRes, rendersRes] = await Promise.all([
    db.from('profiles').select('id, email').in('id', ownerIds),
    db.from('websites').select('user_id, settings').in('user_id', ownerIds),
    db.from('ad_pack_ads').select('id, pack_id, version, angle, code').in('pack_id', packIds).limit(5000),
    // 38b: the notice video's renders. States, counts and short codes only: never the files or a sandbox id.
    db.from('ad_pack_renders').select('pack_id, version, voice_key, state, attempts, error_code, cost_pence').in('pack_id', packIds).limit(5000),
  ]);

  let readError: string | null = null;
  for (const [name, res] of [['profiles', profiles], ['websites', sites], ['ad_pack_ads', adsRes], ['ad_pack_renders', rendersRes]] as const) {
    if (res.error) {
      console.error(`[ad-packs] admin ${name} read failed:`, res.error.code ?? 'error');
      readError = 'Some details could not be read just now.';
    }
  }

  const owners = new Map<string, AdminOwnerInput>();
  for (const id of ownerIds) owners.set(id, { company: null, email: null });
  for (const r of (profiles.data ?? []) as { id: string; email: string | null }[]) {
    const o = owners.get(r.id);
    if (o) o.email = r.email ?? null;
  }
  for (const r of (sites.data ?? []) as { user_id: string; settings: unknown }[]) {
    const o = owners.get(r.user_id);
    if (o) o.company = parseSiteSettings(r.settings).companyName || null;
  }
  const ads = ((adsRes.data ?? []) as { id: string; pack_id: string; version: number; angle: string; code: string }[]).map(
    (a): AdminAdInput => ({ id: a.id, packId: a.pack_id, version: a.version, angle: a.angle, code: a.code }),
  );

  const renders = ((rendersRes.data ?? []) as { pack_id: string; version: number | string; voice_key: string | null; state: string; attempts: number | string | null; error_code: string | null; cost_pence: number | string | null }[]).map(
    (r): AdminRenderInput => ({ packId: r.pack_id, version: Number(r.version) || 1, voiceKey: r.voice_key ?? '', state: r.state, attempts: Number(r.attempts) || 0, errorCode: r.error_code ?? null, costPence: Number(r.cost_pence) || 0 }),
  );

  // Link rows, a page at a time (the database returns 1000 at most). Only owner, ad and match.
  const links: AdminLinkInput[] = [];
  let linksTruncated = false;
  for (let page = 0; page < MAX_LINK_PAGES; page++) {
    const { data, error } = await db
      .from('ad_pack_lead_links')
      .select('owner_id, pack_ad_id, match')
      .in('owner_id', ownerIds)
      .order('lead_id', { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) {
      console.error('[ad-packs] admin links read failed:', error.code ?? 'error');
      readError = 'The lead counts could not be read just now.';
      break;
    }
    const rows = (data ?? []) as { owner_id: string; pack_ad_id: string | null; match: string }[];
    for (const r of rows) links.push({ ownerId: r.owner_id, packAdId: r.pack_ad_id, match: r.match });
    if (rows.length < PAGE) break;
    if (page === MAX_LINK_PAGES - 1) linksTruncated = true;
  }

  return { available: true, readError, view: buildAdminView({ packs, owners, ads, links, renders }), linksTruncated };
}

/**
 * The inputs of an admin regenerate, read afresh each time: the owner's
 * CURRENT website settings (company, logo, colour, fee, areas, photo), their
 * live domain, and the pack's stored area key and photos.
 */
export async function readRegenSource(packId: string): Promise<RegenSource> {
  if (!hasServiceRole()) return { ok: false, code: 'unreadable' };
  const { data, error } = await createAdminClient().from('ad_packs').select(PACK_COLUMNS).eq('id', packId).maybeSingle();
  if (error) {
    console.error('[ad-packs] admin pack read failed:', error.code ?? 'error');
    return { ok: false, code: 'unreadable' };
  }
  if (!data) return { ok: false, code: 'no_pack' };
  const pack = toPackRow(data as unknown as Record<string, unknown>);
  if (!pack.areaKey) return { ok: false, code: 'no_area' };

  const site = (pack.websiteId ? await siteById(pack.websiteId) : null) ?? (await ownSite(pack.ownerId));
  if (!site || site.userId !== pack.ownerId) return { ok: false, code: 'no_site' };

  // Batch 55: a lead database pack is rebuilt from the owner's calculator site and this app's own host (no domain row exists).
  // The Academy path below is unchanged.
  if (pack.route === 'leaddb') {
    if (site.mode !== 'calculator') return { ok: false, code: 'no_site' };
    let host: string;
    try {
      host = appHost();
    } catch {
      return { ok: false, code: 'unreadable' };
    }
    const c = site.settings;
    const bedrooms = await readPushedBedrooms(pack.ownerId);
    return {
      ok: true,
      ownerId: pack.ownerId,
      company: c.companyName,
      wasApproved: pack.approvedAt !== null,
      input: {
        areaKey: pack.areaKey,
        photos: pack.photos ?? [],
        brand: { company: c.companyName, logoUrl: c.logoUrl, brandColour: c.brandColour, feePct: c.managementFeePct, areas: c.areas, photoUrl: c.photoUrl },
        domain: host,
        websiteId: site.id,
        route: 'leaddb',
        sitePath: site.slug,
        typeOnly: c.logoUrl === null,
        // Batch 55 step 5 (55c A1): the lowest bedroom count the lead database pushed, when there is one.
        ...(bedrooms !== null ? { bedrooms } : {}),
      },
    };
  }

  const domain = await domainOfSite(site.id);
  const domainLive = Boolean(domain && domain.status === 'live' && (await domainIsLiveFor(site.id, domain.name)));
  const s = site.settings;

  // Academy Batch 5: a done-for-you build has no domain; its ads link to this app's own /s/<slug> (as the operator's own
  // generate does). Tried only when there is no live domain and the owner has an academy_builds row and a live site.
  if (!domainLive && site.status === 'live' && (await isBatch5Build(pack.ownerId))) {
    let host: string;
    try {
      host = appHost();
    } catch {
      return { ok: false, code: 'unreadable' };
    }
    return {
      ok: true,
      ownerId: pack.ownerId,
      company: s.companyName,
      wasApproved: pack.approvedAt !== null,
      input: {
        areaKey: pack.areaKey,
        photos: pack.photos ?? [],
        brand: { company: s.companyName, logoUrl: s.logoUrl, brandColour: s.brandColour, feePct: s.managementFeePct, areas: s.areas, photoUrl: s.photoUrl },
        domain: host,
        websiteId: site.id,
        sitePath: site.slug,
        academyBuild: true,
        typeOnly: s.logoUrl === null,
      },
    };
  }
  if (!domain || !domainLive) return { ok: false, code: 'no_domain' };

  return {
    ok: true,
    ownerId: pack.ownerId,
    company: s.companyName,
    wasApproved: pack.approvedAt !== null,
    input: {
      // The stored area key is what the last version was checked against (after any fall-back it is the postcode area).
      areaKey: pack.areaKey,
      photos: pack.photos ?? [],
      brand: { company: s.companyName, logoUrl: s.logoUrl, brandColour: s.brandColour, feePct: s.managementFeePct, areas: s.areas, photoUrl: s.photoUrl },
      domain: domain.name,
      websiteId: site.id,
      // A pack with no logo can only have been made with the name in type only.
      typeOnly: s.logoUrl === null,
    },
  };
}

/** The runner over the real wiring: the verified session user, the generator and attribution. */
export function liveAdPackAdminRunner(): AdPackAdminRunner {
  return adPackAdminRunner({
    currentUser: async () => {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase.auth.getUser();
      return data.user ?? null;
    },
    readRegenSource,
    generate: (req) => generatePack(req),
    linkMissing: (opts) => linkMissingLeads(opts),
    writeHouseOwners: (ids) => writeHouseOwnerIds(ids),
    audit: (line) => console.info(`[admin] ad-packs: ${line}`),
  });
}
