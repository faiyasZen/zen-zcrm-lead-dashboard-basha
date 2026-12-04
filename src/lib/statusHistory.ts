import { ESCALATE_AFTER_MS } from './escalation';

/**
 * Lead Status History (Zoho field-tracker module `Lead_Status_History`).
 * One row per Lead_Status change; the newest row's Modified_Time is when the lead
 * last changed status. A lead whose newest history row is 24+ hours old has had
 * no status progress in that time and is shown under Escalated.
 */

/** When an open lead last changed status. */
export interface StatusSince {
  /** Time of the newest Lead Status History row. */
  at: string;
  /** Status recorded on that row (the lead's current status is shown from the lead itself). */
  status: string;
  /** Who made that change. */
  by?: string;
}

/** Newest status change per lead id. A lead missing here has no history rows (e.g. from before tracking was on). */
export type StatusHistoryMap = Record<string, StatusSince>;

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

/** True when the lead's newest status change is 24 hours old or more. No history = unknown = false. */
export const isStatusStuck = (since: StatusSince | undefined, now: number): boolean => {
  const at = since ? Date.parse(since.at) : NaN;
  return !!at && now - at >= ESCALATE_AFTER_MS;
};

/** "5 hrs", "1 day", "3 days". */
export function durationLabel(fromIso: string, now: number): string {
  const ms = Math.max(0, now - Date.parse(fromIso));
  if (ms < DAY) {
    const h = Math.max(1, Math.floor(ms / HOUR));
    return `${h} hr${h === 1 ? '' : 's'}`;
  }
  const d = Math.floor(ms / DAY);
  return `${d} day${d === 1 ? '' : 's'}`;
}
