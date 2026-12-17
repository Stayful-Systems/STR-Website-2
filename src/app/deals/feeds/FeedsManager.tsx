"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { createFeed, deleteFeed, renameFeed, updateFeedFilters } from "./actions";
import { FeedFilterFields } from "./FeedFilterFields";
import { FEED_NAME_MAX, MAX_FEEDS } from "@/lib/member-feeds/limits";
import type { FeedFilters } from "@/lib/member-feeds/filters";

export interface FeedCardData {
  id: string;
  name: string;
  summary: string;
  filters: FeedFilters;
  /** "?type=r2r&areas=M" or "" */
  search: string;
}

const MESSAGES: Record<string, string> = {
  not_member: "Custom deal feeds are for Stayful Academy members.",
  bad_name: `Give the feed a name of 1 to ${FEED_NAME_MAX} letters.`,
  feed_limit: `You have ${MAX_FEEDS} feeds, the most you can have. Delete one to make another.`,
  not_found: "That feed is not there any more. Refresh the page.",
  failed: "Something went wrong. Please try again.",
};

type Mode = { kind: "new" } | { kind: "rename" | "edit" | "delete"; id: string } | null;

const btn = "inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-card px-4 text-base font-medium text-foreground hover:bg-muted";
const primary = "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";
const field = "min-h-11 w-full rounded-md border border-border bg-card px-3 text-base";

export function FeedsManager({ feeds }: { feeds: FeedCardData[] }) {
  const [mode, setMode] = useState<Mode>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const full = feeds.length >= MAX_FEEDS;

  function run(action: (fd: FormData) => Promise<{ ok: true } | { code: string }>, fd: FormData) {
    setMessage(null);
    start(async () => {
      const r = await action(fd);
      if ("ok" in r) setMode(null);
      else setMessage(MESSAGES[r.code] ?? MESSAGES.failed);
    });
  }

  const empty: FeedFilters = { kind: "both", types: [], areas: [], beds: "any", minPrice: null, maxPrice: null, minProfit: null, minUplift: null };

  return (
    <div className="space-y-4">
      {message && <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-base text-foreground">{message}</p>}

      {feeds.length === 0 && mode?.kind !== "new" && (
        <p className="text-base text-muted-foreground">You have no feeds yet. Make one to see only the deals that fit your plan.</p>
      )}

      <ul className="space-y-3">
        {feeds.map((f) => (
          <li key={f.id} className="rounded-xl border border-border bg-card p-4">
            <h2 className="break-words text-lg font-semibold text-foreground">{f.name}</h2>
            <p className="mt-1 break-words text-base text-muted-foreground">{f.summary}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href={`/deals/feeds/${f.id}${f.search}`} className={primary}>Open</Link>
              <button type="button" className={btn} onClick={() => setMode({ kind: "rename", id: f.id })}>Rename</button>
              <button type="button" className={btn} onClick={() => setMode({ kind: "edit", id: f.id })}>Edit filters</button>
              <button type="button" className={btn} onClick={() => setMode({ kind: "delete", id: f.id })}>Delete</button>
            </div>

            {mode?.kind === "rename" && mode.id === f.id && (
              <form action={(fd) => run(renameFeed, fd)} className="mt-3 space-y-2">
                <input type="hidden" name="id" value={f.id} />
                <label className="block text-sm text-muted-foreground">
                  <span className="block">Feed name</span>
                  <input name="name" defaultValue={f.name} maxLength={FEED_NAME_MAX} required className={field} />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={pending} className={primary}>Save name</button>
                  <button type="button" className={btn} onClick={() => setMode(null)}>Cancel</button>
                </div>
              </form>
            )}

            {mode?.kind === "edit" && mode.id === f.id && (
              <form action={(fd) => run(updateFeedFilters, fd)} className="mt-3 space-y-3">
                <input type="hidden" name="id" value={f.id} />
                <FeedFilterFields filters={f.filters} />
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={pending} className={primary}>Save filters</button>
                  <button type="button" className={btn} onClick={() => setMode(null)}>Cancel</button>
                </div>
              </form>
            )}

            {mode?.kind === "delete" && mode.id === f.id && (
              <form action={(fd) => run(deleteFeed, fd)} className="mt-3 space-y-2">
                <input type="hidden" name="id" value={f.id} />
                <p className="text-base text-foreground">Delete this feed? This cannot be undone. Deals you have unlocked stay unlocked.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={pending} className={primary}>Yes, delete it</button>
                  <button type="button" className={btn} onClick={() => setMode(null)}>Keep it</button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>

      {mode?.kind === "new" ? (
        <form action={(fd) => run(createFeed, fd)} className="space-y-3 rounded-xl border border-border bg-card p-4">
          <h2 className="text-lg font-semibold text-foreground">New feed</h2>
          <label className="block text-sm text-muted-foreground">
            <span className="block">Feed name</span>
            <input name="name" data-ai-guide="create_deal_feed.name" maxLength={FEED_NAME_MAX} required placeholder="For example, Manchester two-beds" className={field} />
          </label>
          <FeedFilterFields filters={empty} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" data-ai-guide="create_deal_feed.save" disabled={pending} className={primary}>Save feed</button>
            <button type="button" className={btn} onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div>
          <button type="button" data-ai-guide="create_deal_feed.new" disabled={full} onClick={() => setMode({ kind: "new" })} className={primary}>New feed</button>
          {full && <p className="mt-2 text-base text-muted-foreground">You have {MAX_FEEDS} feeds, the most you can have. Delete one to make another.</p>}
        </div>
      )}
    </div>
  );
}
