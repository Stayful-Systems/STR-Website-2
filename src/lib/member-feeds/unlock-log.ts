/**
 * Count unlocks that start from a saved feed (Batch 3, I4) without touching
 * openDealAction. That action returns nothing: it always ends in a redirect,
 * which Next throws as an error whose `digest` is "NEXT_REDIRECT;<type>;<url>;<status>;".
 * The open went through when the redirect is not a failure landing: no `msg`,
 * `msg=opened` or `msg=stage_failed` (the open went through, the stage did not).
 * Anything else (insufficient_credit, failed, gone, missing, the login page) logs nothing.
 */

export function redirectUrlOf(err: unknown): string | null {
  const digest = err && typeof err === "object" ? (err as { digest?: unknown }).digest : null;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT;")) return null;
  return digest.split(";")[2] ?? null;
}

export function openSucceeded(url: string | null): boolean {
  if (!url || !url.startsWith("/") || url.startsWith("/login")) return false;
  const q = url.indexOf("?");
  const msg = q < 0 ? null : new URLSearchParams(url.slice(q + 1)).get("msg");
  return msg === null || msg === "opened" || msg === "stage_failed";
}

/** Runs the open, then (best effort, only on success) the log; always hands back exactly what the open did. */
export async function openAndLog(open: () => Promise<void>, log: () => Promise<void>): Promise<void> {
  let thrown: unknown;
  try {
    await open();
  } catch (err) {
    thrown = err;
  }
  if (thrown !== undefined && openSucceeded(redirectUrlOf(thrown))) {
    try {
      await log();
    } catch (err) {
      console.error("[feeds] unlock log failed:", err instanceof Error ? err.message : "unknown");
    }
  }
  if (thrown !== undefined) throw thrown;
}
