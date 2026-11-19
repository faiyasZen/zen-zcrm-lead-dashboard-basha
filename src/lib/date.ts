import type { DateRange } from '../types';

const DAY = 86_400_000;

export const DATE_RANGES: { id: DateRange; label: string; short: string }[] = [
  { id: 'all', label: 'All time', short: 'All' },
  { id: 'today', label: 'Today', short: 'Today' },
  { id: '7d', label: 'Last 7 days', short: '7 days' },
  { id: '30d', label: 'Last 30 days', short: '30 days' },
];

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Start of the range in ms, or null for "all". */
export function rangeStart(range: DateRange, now: number): number | null {
  switch (range) {
    case 'today':
      return startOfDay(now);
    case '7d':
      return startOfDay(now) - 6 * DAY;
    case '30d':
      return startOfDay(now) - 29 * DAY;
    default:
      return null;
  }
}

/** True when the timestamp is inside the range and not in the future. */
export function inRange(iso: string, range: DateRange, now: number): boolean {
  const t = Date.parse(iso);
  const start = rangeStart(range, now);
  return t <= now && (start === null || t >= start);
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fullFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** "3h ago", "in 2d", "just now". */
export function relative(iso: string, now: number): string {
  const diff = Date.parse(iso) - now;
  const abs = Math.abs(diff);
  const fmt = (n: number, u: string) => (diff < 0 ? `${n}${u} ago` : `in ${n}${u}`);
  if (abs < 60_000) return 'just now';
  if (abs < 3_600_000) return fmt(Math.round(abs / 60_000), 'm');
  if (abs < DAY) return fmt(Math.round(abs / 3_600_000), 'h');
  if (abs < 30 * DAY) return fmt(Math.round(abs / DAY), 'd');
  return fmt(Math.round(abs / (30 * DAY)), 'mo');
}

/** "Today, 3:30 PM", "Tomorrow, 9:00 AM", "Nov 4, 2:00 PM". */
export function dayAndTime(iso: string, now: number): string {
  const t = Date.parse(iso);
  const days = Math.round((startOfDay(t) - startOfDay(now)) / DAY);
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday' : dateFmt.format(t);
  return `${day}, ${timeFmt.format(t)}`;
}

export const shortDate = (iso: string) => fullFmt.format(Date.parse(iso));

export function daysBetween(a: number, b: number): number {
  return Math.floor(Math.abs(b - a) / DAY);
}
