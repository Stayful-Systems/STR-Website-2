import { registrarConfigured } from "@/lib/domains/registrar";
import { memberDomainView } from "@/lib/domains/member-view";
import { ownDomainRecords } from "@/lib/domains/own-domain-run";
import { createLiveStore, liveDomainEngine, readDomainSettings } from "@/lib/domains/store-server";
import { getVercel } from "@/lib/domains/vercel";
import type { WebsiteRow } from "@/lib/websites/store-server";
import { DnsRecords } from "./DnsRecords";
import { DomainPicker } from "./DomainPicker";
import { OwnDomainForm } from "./OwnDomainForm";

/**
 * Batch 33: the web address part of a live website's setup page: the picker
 * (for a live site with no address yet, whether it was approved a minute ago
 * or last month), or where the address has got to. Server side: it reads the
 * site's own domain row (the site comes from who is signed in) and shows plain
 * words only: never a price, a registrar reference or an error.
 */
export async function DomainSection({ site }: { site: WebsiteRow }) {
  if (site.status !== "live") return null;
  const store = createLiveStore();
  const [row, released, settings] = await Promise.all([store.domainForSite(site.id), store.releasedBefore(site.id), readDomainSettings()]);
  const buyingOn = registrarConfigured();
  // Academy Batch 5 Phase 3: an own domain waiting for its DNS records shows them (read from Vercel, never stored).
  const waitingOnDns = row?.source === "own" && row.status === "connecting";
  let records: Awaited<ReturnType<typeof ownDomainRecords>> = [];
  if (row && waitingOnDns) {
    try {
      records = await ownDomainRecords(getVercel(), row.name);
    } catch {
      records = [];
    }
  }
  const view = memberDomainView({ siteStatus: site.status, row: row ? { status: row.status, name: row.name, source: row.source } : null, records, releasedBefore: released, buyingOn });
  // "Use a domain I already own": under the picker, and on its own when no registrar is set up, while the admin switch is on and the site has no address.
  const ownForm = settings.byoOn && !row ? <OwnDomainForm /> : null;

  switch (view.kind) {
    case "choose": {
      const offer = await liveDomainEngine().offerNames({ websiteId: site.id });
      if (!offer.ok) {
        if (offer.reason === "not_configured") return ownForm;
        return (
          <>
            <p className="mt-6 text-sm text-muted-foreground">We can&rsquo;t suggest a web address just now. Please check back later.</p>
            {ownForm}
          </>
        );
      }
      return (
        <>
          <DomainPicker names={offer.names} again={view.again} />
          {ownForm}
        </>
      );
    }
    case "dns_needed":
      return <DnsRecords name={view.name} records={view.records} />;
    case "setting_up":
      return (
        <div className="mt-6 rounded-lg border border-border p-4 text-sm">
          <p className="font-medium text-foreground">Setting up {view.name}</p>
          <p className="mt-1 text-muted-foreground">This usually takes under an hour. Your website keeps working at its current address, and we email you when the new one is live.</p>
        </div>
      );
    case "live":
      return (
        <div className="mt-6 rounded-lg border border-border p-4 text-sm">
          <p className="font-medium text-foreground">Your web address is live</p>
          <p className="mt-1">
            <a href={view.address} className="font-medium underline underline-offset-2" target="_blank" rel="noreferrer">
              {view.address}
            </a>
          </p>
          <p className="mt-1 text-muted-foreground">The old address sends visitors here, so links you have already shared keep working.</p>
        </div>
      );
    case "waiting":
      return (
        <div className="mt-6 rounded-lg border border-border p-4 text-sm">
          <p className="font-medium text-foreground">Waiting for Stayful</p>
          <p className="mt-1 text-muted-foreground">You chose {view.name}. We are setting it up and will email you when it is live. Your website keeps working at its current address.</p>
        </div>
      );
    default:
      return ownForm;
  }
}
