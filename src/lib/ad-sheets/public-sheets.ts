/**
 * Public lead form sheets (Zac, 2 Dec 2026): the customer sets their Facebook lead form's Google Sheet to "Anyone with the
 * link can view" and pastes the link. We read it as anyone with the link could, through Google's CSV export, so no Google
 * account or key of ours is needed.
 *
 *   sheetMeta(id)                 the tab the link points at (its gid, else the first tab, gid 0), titled "gid:<n>"
 *   readRange(id, "gid:<n>", a, b) rows a..b (1-based, inclusive), every cell a string
 *
 * One fetch per sheet tab per client (the whole CSV is cached), so an import run asks Google once per sheet.
 * Answers: 404 → not_found; a login page (HTML), 401 or 403 → not_shared (the sheet is not public); 429 → rate_limited;
 * anything else → error. Logs nothing: callers log a link id and a code.
 *
 * Pure apart from the injected fetch: no server-only, no database.
 */
import { GoogleSheetsError, type SheetTab } from './google.ts';

export const PUBLIC_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;

export function exportUrl(spreadsheetId: string, gid: number): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${gid}`;
}

export const tabTitleOf = (gid: number): string => `gid:${gid}`;

export function gidOfTitle(title: string): number | null {
  const m = /^gid:(\d{1,12})$/.exec(String(title ?? ''));
  return m ? Number(m[1]) : null;
}

/** RFC 4180 CSV: quoted cells, doubled quotes, commas and line breaks inside quotes; CRLF or LF rows. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export type PublicSheetsDeps = { fetch?: typeof fetch };

export function createPublicSheets(deps: PublicSheetsDeps = {}) {
  const doFetch: typeof fetch = deps.fetch ?? ((...a) => fetch(...a));
  const cache = new Map<string, Promise<string[][]>>();

  function checkId(id: string): string {
    if (!PUBLIC_ID_RE.test(String(id ?? ''))) throw new GoogleSheetsError('not_found');
    return id;
  }

  async function load(spreadsheetId: string, gid: number): Promise<string[][]> {
    let res: Response;
    try {
      res = await doFetch(exportUrl(spreadsheetId, gid), { redirect: 'follow', headers: { accept: 'text/csv' } });
    } catch {
      throw new GoogleSheetsError('error');
    }
    if (res.status === 404) throw new GoogleSheetsError('not_found');
    if (res.status === 401 || res.status === 403) throw new GoogleSheetsError('not_shared');
    if (res.status === 429) throw new GoogleSheetsError('rate_limited');
    if (!res.ok) throw new GoogleSheetsError('error');
    const type = (res.headers.get('content-type') ?? '').toLowerCase();
    let text: string;
    try {
      text = await res.text();
    } catch {
      throw new GoogleSheetsError('error');
    }
    // A private sheet answers with Google's sign-in page, not a CSV.
    if (type.includes('text/html') || /^\s*<(!doctype|html)/i.test(text)) throw new GoogleSheetsError('not_shared');
    return parseCsv(text);
  }

  function rowsOf(spreadsheetId: string, gid: number): Promise<string[][]> {
    const key = `${spreadsheetId}#${gid}`;
    let p = cache.get(key);
    if (!p) {
      p = load(spreadsheetId, gid);
      cache.set(key, p);
      p.catch(() => cache.delete(key));
    }
    return p;
  }

  /** The tab the link points at; the gid comes from the pasted link (`gid`), else the first tab. */
  async function sheetMeta(spreadsheetId: string, gid: number | null = null): Promise<SheetTab[]> {
    const id = checkId(spreadsheetId);
    const g = gid ?? 0;
    await rowsOf(id, g); // proves the sheet is public and the tab exists
    return [{ gid: g, title: tabTitleOf(g) }];
  }

  async function readRange(spreadsheetId: string, tab: string, fromRow: number, toRow: number): Promise<string[][]> {
    const id = checkId(spreadsheetId);
    if (!Number.isInteger(fromRow) || !Number.isInteger(toRow) || fromRow < 1 || toRow < fromRow) throw new GoogleSheetsError('error');
    const gid = gidOfTitle(tab) ?? 0;
    const rows = await rowsOf(id, gid);
    return rows.slice(fromRow - 1, toRow).map((r) => r.map((c) => (c == null ? '' : String(c))));
  }

  return { sheetMeta, readRange, serviceAccountEmail: (): string | null => null, isPublic: true as const };
}
