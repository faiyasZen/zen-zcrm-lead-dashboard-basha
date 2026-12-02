import type { NewestEmail } from './escalation';

/**
 * Browser cache of each lead's newest email, so a reload only asks Zoho again for
 * leads that had activity since they were last checked (one Deluge call = API credits).
 * Per browser; if storage is unavailable the dashboard simply checks every lead.
 */

interface Entry {
  /** The lead's Last_Activity_Time when its emails were checked ('' if Zoho gave none). */
  activity: string;
  checkedAt: number;
  newest: NewestEmail | null;
  /** How many emails the lead had (missing in entries saved before counts were kept). */
  count?: number;
}

const KEY = 'zencrm.escalation.v1';
/** Safety net: re-check a lead after this long even if its activity time is unchanged. */
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** Without an activity time there is nothing to compare, so trust the entry only briefly. */
const MAX_AGE_NO_ACTIVITY_MS = 60 * 60 * 1000;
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
        if (e && typeof e.checkedAt === 'number' && e.checkedAt > cutoff) entries[id] = e;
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

/**
 * The lead's newest email as last checked, or undefined when it must be checked again
 * (never checked, activity since, or too old). `null` means "checked: no emails".
 */
export function cachedNewestEmail(leadId: string, activity: string | undefined, now: number): NewestEmail | null | undefined {
  const e = validEntry(leadId, activity, now);
  return e ? e.newest : undefined;
}

/** The lead's email count as last checked, or undefined when unknown or it must be checked again. */
export function cachedEmailCount(leadId: string, activity: string | undefined, now: number): number | undefined {
  return validEntry(leadId, activity, now)?.count;
}

function validEntry(leadId: string, activity: string | undefined, now: number): Entry | undefined {
  const e = all()[leadId];
  return e && isFresh(e, activity, now) ? e : undefined;
}

/** A cached check still holds: the lead had no activity since, and it isn't too old. */
export function isFresh(e: { activity: string; checkedAt: number }, activity: string | undefined, now: number): boolean {
  if (e.activity !== (activity ?? '')) return false;
  const maxAge = e.activity ? MAX_AGE_MS : MAX_AGE_NO_ACTIVITY_MS;
  return now - e.checkedAt <= maxAge;
}

export function rememberNewestEmail(leadId: string, activity: string | undefined, newest: NewestEmail | null, count: number): void {
  all()[leadId] = { activity: activity ?? '', checkedAt: Date.now(), newest, count };
  save();
}
