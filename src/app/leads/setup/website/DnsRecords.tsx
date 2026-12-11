import type { DnsRecord } from "@/lib/domains/own-domain-run";

/**
 * Academy Batch 5 Phase 3: the DNS records a member adds where they bought their own domain, as plain steps and a
 * simple table. Server-rendered text only (no script), so each value can be selected and copied. The table scrolls
 * inside its own box on a phone, never the page.
 */
export function DnsRecords({ name, records }: { name: string; records: DnsRecord[] }) {
  return (
    <div className="mt-6 rounded-lg border border-border p-4 text-sm" data-dns-needed>
      <p className="font-medium text-foreground">Finish connecting {name}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>Sign in where you bought the domain.</li>
        <li>Open its DNS settings.</li>
        <li>Add these records, exactly as shown.</li>
        <li>Save. It can take up to a day. We email you when your address is live, and your website keeps working at its current address until then.</li>
      </ol>
      {records.length === 0 ? (
        <p className="mt-3 text-muted-foreground">We could not read the records just now. Please check back in a few minutes.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[18rem] border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-medium">Type</th>
                <th scope="col" className="py-2 pr-3 font-medium">Name / host</th>
                <th scope="col" className="py-2 font-medium">Value</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={`${r.type}-${r.host}`} className="border-b border-border/60 align-top">
                  <td className="py-2 pr-3 font-medium text-foreground">{r.type}</td>
                  <td className="py-2 pr-3"><code className="select-all break-all">{r.host}</code></td>
                  <td className="py-2"><code className="select-all break-all">{r.value}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        &ldquo;@&rdquo; means the bare address ({name}); &ldquo;www&rdquo; means www.{name}. If a record of the same type is already there, replace it.
      </p>
    </div>
  );
}
