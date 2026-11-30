/**
 * Batch 70: the query-string rules for the Reports tab and the zip download.
 * Pure: no I/O, no server-only.
 */
export const PAGE_SIZE = 50;
export const ZIP_CAP = 100;
export type ReportSort = 'newest' | 'oldest' | 'address' | 'cost';

const SORTS: readonly ReportSort[] = ['newest', 'oldest', 'address', 'cost'];
const MAX_Q = 80;
const MAX_PAGE = 10000;
const MAX_IDS = 500;
const MAX_MONTHS = 36;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

export type SearchParamsLike = URLSearchParams | Record<string, string | string[] | undefined>;

function all(sp: SearchParamsLike, key: string): string[] {
  if (sp instanceof URLSearchParams) return sp.getAll(key);
  const v = sp[key];
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

function first(sp: SearchParamsLike, key: string): string {
  return all(sp, key)[0] ?? '';
}

function cleanQ(raw: string): string {
  return raw.trim().slice(0, MAX_Q).trim();
}

export function parseReportsQuery(sp: SearchParamsLike): { q: string; sort: ReportSort; page: number } {
  const q = cleanQ(first(sp, 'q'));
  const s = first(sp, 'sort') as ReportSort;
  const sort: ReportSort = SORTS.includes(s) ? s : 'newest';
  const raw = first(sp, 'page').trim();
  let page = /^\d+$/.test(raw) ? Number(raw) : 1;
  if (!Number.isFinite(page) || page < 1) page = 1;
  if (page > MAX_PAGE) page = MAX_PAGE;
  return { q, sort, page };
}

/** Escape \ % _ for an SQL ilike with escape '\'. */
export function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function splitList(sp: SearchParamsLike, key: string): string[] {
  return all(sp, key)
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter(Boolean);
}

export function parseZipRequest(sp: SearchParamsLike): { ids: string[]; months: string[]; q: string } {
  const ids: string[] = [];
  const seenIds = new Set<string>();
  for (const raw of splitList(sp, 'ids')) {
    const id = raw.toLowerCase();
    if (!UUID_RE.test(id) || seenIds.has(id)) continue;
    seenIds.add(id);
    if (ids.length < MAX_IDS) ids.push(id);
  }
  const months: string[] = [];
  for (const raw of splitList(sp, 'months')) {
    const m = MONTH_RE.exec(raw);
    if (!m) continue;
    const year = Number(m[1]);
    const mon = Number(m[2]);
    if (year < 2020 || year > 2100 || mon < 1 || mon > 12) continue;
    if (!months.includes(raw) && months.length < MAX_MONTHS) months.push(raw);
  }
  return { ids, months, q: cleanQ(first(sp, 'q')) };
}

const MONTH_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
});

/** 'YYYY-MM' of an instant, read in Europe/London. */
export function ukMonthKey(iso: string | Date): string {
  const d = iso instanceof Date ? iso : new Date(iso);
  const parts = MONTH_FMT.formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value ?? '';
  const m = parts.find((p) => p.type === 'month')?.value ?? '';
  return `${y}-${m}`;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function monthLabel(key: string): string {
  const m = MONTH_RE.exec(key);
  if (!m) return key;
  const name = MONTH_NAMES[Number(m[2]) - 1];
  return name ? `${name} ${m[1]}` : key;
}

/** Contiguous runs of the same UK month, in the input order. */
export function groupByMonth<T extends { createdAt: string }>(
  rows: T[],
): Array<{ month: string; label: string; rows: T[] }> {
  const out: Array<{ month: string; label: string; rows: T[] }> = [];
  for (const row of rows) {
    const month = ukMonthKey(row.createdAt);
    const last = out[out.length - 1];
    if (last && last.month === month) last.rows.push(row);
    else out.push({ month, label: monthLabel(month), rows: [row] });
  }
  return out;
}

export function buildZipHref(req: { ids: string[]; months: string[]; q: string }): string {
  const p = new URLSearchParams();
  if (req.ids.length) p.set('ids', req.ids.join(','));
  if (req.months.length) p.set('months', req.months.join(','));
  if (req.q) p.set('q', req.q);
  const s = p.toString();
  return s ? `/leads/reports/zip?${s}` : '/leads/reports/zip';
}

export function pageHref(req: { q: string; sort: ReportSort; page: number }): string {
  const p = new URLSearchParams();
  if (req.q) p.set('q', req.q);
  if (req.sort !== 'newest') p.set('sort', req.sort);
  if (req.page > 1) p.set('page', String(req.page));
  const s = p.toString();
  return s ? `/leads/reports?${s}` : '/leads/reports';
}
