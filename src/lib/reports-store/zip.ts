/**
 * Batch 70 (Phase 3): the reports zip builder. No Supabase, no PDF library here: the renderer is injected.
 * A report that cannot be made never breaks the zip; it is listed in not-included.txt instead.
 */
import { reportFileName } from './filename.ts';
import type { PdfBrand } from '../pdf/theme.ts';

export const ZIP_DEADLINE_MS = 240_000;

export type ZipLead = { id: string; createdAt: string; title: string };

type Entry = { name: string; bytes: Uint8Array };

/** Like uniqueNames, but one name at a time (a failed report does not use up a name). */
export function makeNameTracker(): (name: string) => string {
  const used = new Set<string>();
  return (name) => {
    let candidate = name;
    if (used.has(candidate.toLowerCase())) {
      const dot = name.toLowerCase().endsWith('.pdf') ? name.length - 4 : name.length;
      const base = name.slice(0, dot);
      const ext = name.slice(dot);
      let n = 2;
      candidate = `${base} (${n})${ext}`;
      while (used.has(candidate.toLowerCase())) {
        n += 1;
        candidate = `${base} (${n})${ext}`;
      }
    }
    used.add(candidate.toLowerCase());
    return candidate;
  };
}

function dayOf(createdAt: string): string {
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

function line(lead: ZipLead): string {
  const day = dayOf(lead.createdAt);
  const title = String(lead.title ?? '').replace(/[\r\n]+/g, ' ').trim() || 'Report';
  return day ? `${title} – ${day}` : title;
}

export async function* reportZipEntries(
  leads: readonly ZipLead[],
  opts: {
    render: (lead: ZipLead) => Promise<Uint8Array | Buffer | null>;
    deadlineAt: number;
    nowMs?: () => number;
    onIncluded?: (id: string) => void;
  },
): AsyncGenerator<Entry> {
  const nowMs = opts.nowMs ?? Date.now;
  const unique = makeNameTracker();
  const failed: ZipLead[] = [];
  const timedOut: ZipLead[] = [];
  for (const lead of leads) {
    if (nowMs() >= opts.deadlineAt) {
      timedOut.push(lead);
      continue;
    }
    let bytes: Uint8Array | null = null;
    try {
      const out = await opts.render(lead);
      bytes = out && out.length > 0 ? new Uint8Array(out.buffer, out.byteOffset, out.byteLength) : null;
    } catch {
      bytes = null;
    }
    if (!bytes) {
      failed.push(lead);
      continue;
    }
    yield { name: unique(reportFileName(lead.title, lead.createdAt)), bytes };
    try {
      opts.onIncluded?.(lead.id);
    } catch {
      // a callback problem never breaks the zip
    }
  }
  if (failed.length > 0 || timedOut.length > 0) {
    const out: string[] = ['These reports are not in this zip.', ''];
    if (failed.length > 0) {
      out.push('Could not be made:', ...failed.map(line), '');
    }
    if (timedOut.length > 0) {
      out.push('Took too long — download fewer at a time:', ...timedOut.map(line), '');
    }
    yield { name: 'not-included.txt', bytes: new TextEncoder().encode(out.join('\r\n')) };
  }
}

type LoadedLead = { result: unknown; email: string | null; funnelBrand: unknown };

export function makePdfRenderer(deps: {
  load: (id: string) => Promise<LoadedLead | null>;
  brandFor: (rawBrand: unknown) => Promise<PdfBrand>;
  renderPdf: (result: never, opts: { brand: PdfBrand; preparedFor?: string }) => Promise<Buffer>;
}): (lead: ZipLead) => Promise<Buffer | null> {
  const brands = new Map<string, Promise<PdfBrand>>();
  return async (lead) => {
    const row = await deps.load(lead.id);
    if (!row) return null;
    const r = row.result as { property?: unknown; financials?: unknown } | null;
    if (!r || !r.property || !r.financials) return null;
    let key: string;
    try {
      key = JSON.stringify(row.funnelBrand ?? null) ?? 'null';
    } catch {
      key = 'unkeyed';
    }
    let brand = brands.get(key);
    if (!brand) {
      brand = deps.brandFor(row.funnelBrand);
      brands.set(key, brand);
      brand.catch(() => brands.delete(key));
    }
    return deps.renderPdf(row.result as never, { brand: await brand, preparedFor: row.email ?? undefined });
  };
}

/** The zip's chunks as a web stream, pulled one at a time. `onDone` runs once, after the last chunk or on a failure or cancel. */
export function entriesStream(chunks: AsyncGenerator<Uint8Array>, onDone: (completed: boolean) => void | Promise<void>): ReadableStream<Uint8Array> {
  let finished = false;
  const done = async (completed: boolean) => {
    if (finished) return;
    finished = true;
    try {
      await onDone(completed);
    } catch {
      // a callback problem never breaks the download
    }
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await chunks.next();
        if (next.done) {
          // Wait for the follow-up (deletion clock, activity) before closing, so the function is not stopped first.
          await done(true);
          controller.close();
        } else {
          controller.enqueue(next.value);
        }
      } catch (err) {
        await done(false);
        controller.error(err);
      }
    },
    async cancel() {
      await done(false);
      try {
        await chunks.return(undefined);
      } catch {
        // already closed
      }
    },
  });
}
