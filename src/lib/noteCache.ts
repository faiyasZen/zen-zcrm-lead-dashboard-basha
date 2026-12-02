import type { NoteSummary } from '../types';
import { isFresh } from './escalationCache';

/**
 * Browser cache of each lead's notes (count + newest added time), so a reload only asks
 * Zoho again for leads that had activity since (adding a note changes Last_Activity_Time).
 * Per browser; if storage is unavailable the notes are simply loaded again.
 */

interface Entry {
  /** The lead's Last_Activity_Time when its notes were read ('' if Zoho gave none). */
  activity: string;
  checkedAt: number;
  count: number;
  /** Newest note's added time; null = no notes. Missing in entries saved before it was kept. */
  newestAt?: string | null;
}

const KEY = 'zencrm.notes.v1';
/** Entries not refreshed for this long are dropped (leads that left the dashboard). */
const DROP_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

let entries: Record<string, Entry> | null = null;

function all(): Record<string, Entry> {
  if (entries) return entries;
  entries = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const cutoff = Date.now() - DROP_AFTER_MS;
      for (const [id, e] of Object.entries(parsed as Record<string, Entry>)) {
        if (e && typeof e.checkedAt === 'number' && typeof e.count === 'number' && e.checkedAt > cutoff) entries[id] = e;
      }
    }
  } catch {
    /* storage blocked or corrupt: start empty */
  }
  return entries;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function save(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(all()));
    } catch {
      /* storage blocked or full: the cache just lasts for this page view */
    }
  }, 400);
}

function validEntry(leadId: string, activity: string | undefined, now: number): Entry | undefined {
  const e = all()[leadId];
  return e && isFresh(e, activity, now) ? e : undefined;
}

/** The lead's note count as last checked, or undefined when it must be read again. */
export function cachedNoteCount(leadId: string, activity: string | undefined, now: number): number | undefined {
  return validEntry(leadId, activity, now)?.count;
}

/** The lead's notes as last checked (with the newest added time), or undefined when they must be read again. */
export function cachedNotes(leadId: string, activity: string | undefined, now: number): NoteSummary | undefined {
  const e = validEntry(leadId, activity, now);
  return e && e.newestAt !== undefined ? { count: e.count, newestAt: e.newestAt } : undefined;
}

export function rememberNotes(leadId: string, activity: string | undefined, notes: NoteSummary): void {
  all()[leadId] = { activity: activity ?? '', checkedAt: Date.now(), count: notes.count, newestAt: notes.newestAt };
  save();
}
