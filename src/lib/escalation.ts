import type { EmailActivity, EmailStatus, LeadView } from '../types';

/**
 * Escalated leads: open leads where ALL of these are 24 hours old or more:
 *   - the lead's Modified_Time (Created_Time when Zoho gives none),
 *   - the lead's newest email (a lead with no email passes this check),
 *   - the lead's newest note, by added time (a lead with no note passes this check).
 */

/** Every time must be at least this old. */
export const ESCALATE_AFTER_MS = 24 * 60 * 60 * 1000;

/** Lead statuses that are never escalated. */
const EXCLUDED_STATUSES = new Set([
  'Future Opportunity / Nurture',
  'No Response',
  'Not Interested',
  'Duplicate Lead',
  'Invalid Contact / Wrong Information',
  'Junk Lead',
  'Lost Lead',
]);

/** Open leads: the ones that can escalate. */
export const canEscalate = (v: LeadView): boolean =>
  !EXCLUDED_STATUSES.has(v.status.value) && !EXCLUDED_STATUSES.has(v.status.label);

/** True when the lead was last modified 24 hours ago or more: only these need their emails checked. */
export const notModifiedRecently = (v: LeadView, now: number): boolean => {
  const modified = Date.parse(v.lead.modifiedAt ?? v.lead.createdAt);
  return !!modified && now - modified >= ESCALATE_AFTER_MS;
};

/** A time is old enough when there is none, or it is 24 hours ago or more. */
const oldEnough = (at: string | null, now: number): boolean => !at || now - Date.parse(at) >= ESCALATE_AFTER_MS;

/** True when the lead was not modified in 24 hours, and its newest email and newest note (if any) are 24+ hours old. */
export const isEscalated = (v: LeadView, newestEmail: NewestEmail | null, newestNoteAt: string | null, now: number): boolean =>
  notModifiedRecently(v, now) && oldEnough(newestEmail?.at ?? null, now) && oldEnough(newestNoteAt, now);

/** The newest delivered email of a lead: all that escalation needs to know. */
export interface NewestEmail {
  at: string;
  status: EmailStatus;
}

/** Newest delivered email (sent or received), or null when the lead has none. */
export function newestEmail(emails: EmailActivity[], now: number): NewestEmail | null {
  let newest: EmailActivity | undefined;
  for (const e of emails) {
    const at = Date.parse(e.at);
    // Bounced / unsent emails never reached anyone; future ones are scheduled.
    if (e.status === 'Bounced' || e.status === 'Not sent' || !at || at > now) continue;
    if (!newest || at > Date.parse(newest.at)) newest = e;
  }
  return newest ? { at: newest.at, status: newest.status } : null;
}
