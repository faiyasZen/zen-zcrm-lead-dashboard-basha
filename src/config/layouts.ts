import type { Outcome } from '../types';

/**
 * Lead layouts and their status picklists are read live from Zoho CRM
 * (ZOHO.CRM.META.getLayouts). Only the outcome of each status is configured here.
 */

/** Statuses that end a lead. Everything else counts as still open. */
const CONVERTED = new Set(['Lead Converted', 'Closed Won']);
const CLOSED = new Set([
  'Not Interested',
  'Duplicate Lead',
  'Invalid Contact / Wrong Information',
  'Junk Lead',
  'Lost Lead',
  'Not Qualified',
  'Closed Lost',
]);

export const outcomeOf = (value: string): Outcome =>
  CONVERTED.has(value) ? 'converted' : CLOSED.has(value) ? 'closed' : 'open';

/** A lead with no touch for this many days and nothing scheduled has "gone quiet". */
export const STALE_AFTER_DAYS = 7;
