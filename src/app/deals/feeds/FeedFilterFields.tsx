import { AREA_META } from "@/lib/market/areas";
import { AVAILABLE_DEAL_TYPES, DEAL_TYPE_LABELS } from "@/lib/profile/deal-types";
import type { FeedFilters } from "@/lib/member-feeds/filters";

const BEDS = ["any", "1", "2", "3", "4+"] as const;

/**
 * The same filter fields as the /deals filter bar (same names and the same
 * values: type, beds, minPrice, maxPrice, minProfit, minUplift, areas), but
 * with no page-specific parts (category tabs, area counts, Apply). The bar
 * is a GET form tied to /deals, so the feed form posts these to its action.
 * 16px text and 44px tall controls for a phone.
 */
export function FeedFilterFields({ filters }: { filters: FeedFilters }) {
  const box = "min-h-11 w-full rounded-md border border-border bg-card px-3 text-base";
  const shown = filters.types.length === 0 ? AVAILABLE_DEAL_TYPES : filters.types;
  const money = (name: string, label: string, value: number | null, step: number, unit: string) => (
    <label className="block text-sm text-muted-foreground">
      <span className="block">{label}</span>
      <input name={name} type="number" inputMode="numeric" min={0} step={step} defaultValue={value ?? ""} placeholder={unit} className={box} />
    </label>
  );
  return (
    <div className="space-y-3">
      <fieldset data-ai-guide="create_deal_feed.filters" className="text-sm text-muted-foreground">
        <legend className="mb-1 block">Deals</legend>
        <span className="flex flex-wrap gap-2">
          {AVAILABLE_DEAL_TYPES.map((t) => (
            <label key={t} className="flex min-h-11 items-center gap-2 rounded-md border border-border bg-card px-3 text-base text-foreground">
              <input type="checkbox" name="type" value={t} defaultChecked={shown.includes(t)} className="h-5 w-5" />
              {DEAL_TYPE_LABELS[t]}
            </label>
          ))}
        </span>
      </fieldset>
      <label className="block text-sm text-muted-foreground">
        <span className="block">Bedrooms</span>
        <select name="beds" defaultValue={filters.beds} className={box}>
          {BEDS.map((b) => (
            <option key={b} value={b}>{b === "any" ? "Any" : b}</option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {money("minPrice", "Min price", filters.minPrice, 1000, "£")}
        {money("maxPrice", "Max price", filters.maxPrice, 1000, "£")}
        {money("minProfit", "Min profit a year", filters.minProfit, 1000, "£")}
        {money("minUplift", "Min value gain % (buy)", filters.minUplift, 5, "%")}
      </div>
      <details className="text-sm text-muted-foreground">
        <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-md border border-border bg-card px-3 text-base text-foreground">
          {filters.areas.length === 0 ? "All areas" : `${filters.areas.length} area${filters.areas.length === 1 ? "" : "s"} chosen`}
        </summary>
        <div className="mt-1 max-h-64 overflow-auto rounded-md border border-border bg-card p-1">
          {AREA_META.map((a) => (
            <label key={a.code} className="flex min-h-11 items-center gap-3 rounded px-2 text-base text-foreground hover:bg-muted">
              <input type="checkbox" name="areas" value={a.code} defaultChecked={filters.areas.includes(a.code)} className="h-5 w-5" />
              {a.name}
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}
