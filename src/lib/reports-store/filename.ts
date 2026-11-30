/**
 * Batch 70: file names for downloaded reports. Pure: no I/O, no server-only.
 */
const DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
});
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function ukDate(createdAt: string | Date): string {
  const d = createdAt instanceof Date ? createdAt : new Date(createdAt);
  const parts = DATE_FMT.formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${Number(get('day'))} ${MON[Number(get('month')) - 1] ?? ''} ${get('year')}`;
}

function clean(address: string | null): string {
  let s = String(address ?? '').normalize('NFC');
  s = s.replace(/[^\p{L}\p{N} ,.'&()-]/gu, ' ');
  s = s.replace(/\.{2,}/g, '.');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/^[. ]+|[. ]+$/g, '');
  if (s.length > 120) s = s.slice(0, 120).trim().replace(/^[. ]+|[. ]+$/g, '');
  s = s.replace(/\.{2,}/g, '.');
  return s || 'Report';
}

export function reportFileName(address: string | null, createdAt: string | Date): string {
  return `${clean(address)} – ${ukDate(createdAt)}.pdf`;
}

export function uniqueNames(names: string[]): string[] {
  const taken = new Set(names.map((n) => n.toLowerCase()));
  const used = new Set<string>();
  return names.map((name) => {
    if (!used.has(name.toLowerCase())) {
      used.add(name.toLowerCase());
      return name;
    }
    const dot = name.toLowerCase().endsWith('.pdf') ? name.length - 4 : name.length;
    const base = name.slice(0, dot);
    const ext = name.slice(dot);
    let n = 2;
    let candidate = `${base} (${n})${ext}`;
    while (used.has(candidate.toLowerCase()) || taken.has(candidate.toLowerCase())) {
      n += 1;
      candidate = `${base} (${n})${ext}`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}
