import type { DashboardData, EmailActivity, EmailContent, NoteSummary } from '../types';
import type { StatusHistoryMap } from '../lib/statusHistory';
import { loadEmailContent, loadLeadEmails, loadLeadNotes, loadLeadStatusHistory, loadLiveData, type Progress } from './liveSource';
import { isInsideZoho, openRecordInNewTab } from './zohoSdk';

/**
 * Single entry point for dashboard data. READ ONLY: nothing here creates,
 * edits or deletes CRM records. Data is read live from Zoho CRM via the
 * Widget JS SDK, so the dashboard must run as a widget inside Zoho CRM.
 */
export async function loadDashboardData(progress?: Progress): Promise<DashboardData> {
  if (!isInsideZoho()) throw new Error('Open this dashboard inside Zoho CRM to see your leads.');
  return loadLiveData(progress);
}

/** Emails for one lead, fetched on demand. */
export function getLeadEmails(leadId: string): Promise<EmailActivity[]> {
  return loadLeadEmails(leadId);
}

/** Notes of one lead (count + newest added time), fetched on demand. */
export function getLeadNotes(leadId: string): Promise<NoteSummary> {
  return loadLeadNotes(leadId);
}

/** Newest Lead Status History change per lead (when each lead last changed status). */
export function getLeadStatusHistory(leadIds: string[]): Promise<StatusHistoryMap> {
  return loadLeadStatusHistory(leadIds);
}

/** Full content of one email, fetched from Zoho and cached per email. */
const contentCache = new Map<string, Promise<EmailContent>>();
export function getEmailContent(email: EmailActivity): Promise<EmailContent> {
  let p = contentCache.get(email.id);
  if (!p) {
    p = loadEmailContent(email);
    contentCache.set(email.id, p);
    p.catch(() => contentCache.delete(email.id)); // allow retry
  }
  return p;
}

/** Open the lead in Zoho CRM in a new browser tab. */
export function openLeadInZoho(leadId: string): void {
  openRecordInNewTab('Leads', leadId);
}
