/** Pure mirror of the Batch 3 member feeds rules in supabase/schema.sql (the database enforces them; this is for tests and screens). */
export const MAX_FEEDS = 3;
export const FEED_NAME_MAX = 60;
export const NEW_WINDOW_MINUTES = 30;

export function canCreateFeed(count: number): boolean {
  return count < MAX_FEEDS;
}

/** Returns the trimmed name, or null when it is empty or longer than FEED_NAME_MAX after trimming. */
export function validateFeedName(name: string): string | null {
  const t = name.trim();
  return t.length >= 1 && t.length <= FEED_NAME_MAX ? t : null;
}

/** True when opening the feed should move last_opened_at into previous_opened_at (first open, or 30+ minutes since the last). */
export function shouldShiftOpened(lastOpenedAt: Date | null, now: Date): boolean {
  if (!lastOpenedAt) return true;
  return lastOpenedAt.getTime() < now.getTime() - NEW_WINDOW_MINUTES * 60_000;
}
