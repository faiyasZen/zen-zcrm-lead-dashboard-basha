import type { EmailActivity, EmailStatus, LeadView } from '../types';

/**
 * Escalated leads: open leads whose newest email has gone unanswered for 24 hours,
 * whichever side sent it, or with no email at all 24 hours after the lead was created.
 */

/** An email with no reply for this long escalates the lead. */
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

/** Leads whose emails are checked for escalation. */
export const canEscalate = (v: LeadView): boolean =>
  !EXCLUDED_STATUSES.has(v.status.value) && !EXCLUDED_STATUSES.has(v.status.label);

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

/**
 * True when the newest email is older than 24 hours and its conversation has no reply,
 * or, when the lead has no email at all, the lead itself was created over 24 hours ago.
 */
export const isUnanswered = (newest: NewestEmail | null, leadCreatedAt: string, now: number): boolean => {
  if (!newest) {
    const created = Date.parse(leadCreatedAt);
    return !!created && now - created >= ESCALATE_AFTER_MS;
  }
  return newest.status !== 'Replied' && now - Date.parse(newest.at) >= ESCALATE_AFTER_MS;
};
