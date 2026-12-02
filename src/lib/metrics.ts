import { STALE_AFTER_DAYS } from '../config/layouts';
import type {
  Activity,
  DashboardData,
  EmailActivity,
  FollowUpState,
  LeadView,
  MeetingActivity,
  StatusDef,
  TaskActivity,
} from '../types';

const DAY = 86_400_000;

/** A completed contact with the lead. */
export function isTouch(a: Activity, now: number): boolean {
  if (Date.parse(a.at) > now) return false;
  if (a.kind === 'task') return a.status === 'Completed';
  if (a.kind === 'meeting') return a.status === 'Completed';
  return a.status !== 'Bounced' && a.status !== 'Not sent';
}

/** Planned work that hasn't happened yet (may be overdue). */
export function isOpenItem(a: Activity): boolean {
  if (a.kind === 'task') return a.status !== 'Completed';
  if (a.kind === 'meeting') return a.status === 'Scheduled';
  return false;
}

export const isOverdue = (a: Activity, now: number) => isOpenItem(a) && Date.parse(a.at) < now;

const byTimeDesc = (a: Activity, b: Activity) => Date.parse(b.at) - Date.parse(a.at);
const byTimeAsc = (a: Activity, b: Activity) => Date.parse(a.at) - Date.parse(b.at);

/** Joins leads with their layout, status and activities, and works out follow-up health. */
export function buildLeadViews(data: DashboardData, now: number): Map<string, LeadView> {
  const layouts = new Map(data.layouts.map((l) => [l.id, l]));
  const acts = new Map<string, Activity[]>();
  for (const a of data.activities) {
    const list = acts.get(a.leadId);
    if (list) list.push(a);
    else acts.set(a.leadId, [a]);
  }

  const views = new Map<string, LeadView>();
  for (const lead of data.leads) {
    const layout = layouts.get(lead.layoutId);
    if (!layout) continue;
    let status: StatusDef =
      layout.statuses.find((s) => s.value === lead.status) ??
      { value: lead.status, label: lead.status || 'No status', color: '#cbd5e1', outcome: 'open' };
    // Zoho's Converted__s flag wins over the status picklist.
    if (lead.converted && status.outcome !== 'converted') status = { ...status, outcome: 'converted' };

    const all = (acts.get(lead.id) ?? []).slice().sort(byTimeDesc);
    const lastTouch = all.find((a) => isTouch(a, now));
    const open = all.filter(isOpenItem);
    const overdue = open.filter((a) => Date.parse(a.at) < now).sort(byTimeAsc);
    const nextStep = open.filter((a) => Date.parse(a.at) >= now).sort(byTimeAsc)[0];

    let followUp: FollowUpState;
    if (status.outcome !== 'open') followUp = status.outcome;
    else if (overdue.length) followUp = 'overdue';
    else if (!lastTouch) followUp = nextStep ? 'on-track' : 'never';
    else if (nextStep) followUp = 'on-track';
    else if (now - Date.parse(lastTouch.at) > STALE_AFTER_DAYS * DAY) followUp = 'stale';
    else followUp = 'no-next-step';

    views.set(lead.id, {
      lead,
      layout,
      status,
      tasks: all.filter((a): a is TaskActivity => a.kind === 'task'),
      meetings: all.filter((a): a is MeetingActivity => a.kind === 'meeting'),
      emails: all.filter((a): a is EmailActivity => a.kind === 'email'),
      lastTouch,
      nextStep,
      overdue,
      followUp,
    });
  }
  return views;
}

/** The most recent touch of a lead, and what it was. */
export interface TouchPoint {
  at: string;
  kind: 'modified' | 'email' | 'note';
}

export const TOUCH_LABEL: Record<TouchPoint['kind'], string> = {
  modified: 'Record modified',
  email: 'Email',
  note: 'Note added',
};

/**
 * Last touch of a lead: the most recent of its Modified_Time, newest email and newest note
 * (the same three times the Escalated check uses). Unknown or missing times are skipped.
 */
export function latestTouch(v: LeadView, emailAt?: string | null, noteAt?: string | null): TouchPoint | undefined {
  let best: TouchPoint | undefined;
  const consider = (at: string | null | undefined, kind: TouchPoint['kind']) => {
    if (at && Date.parse(at) && (!best || Date.parse(at) > Date.parse(best.at))) best = { at, kind };
  };
  consider(v.lead.modifiedAt, 'modified');
  consider(emailAt, 'email');
  consider(noteAt, 'note');
  return best;
}

export const NEEDS_FOLLOW_UP: FollowUpState[] = ['overdue', 'never', 'stale', 'no-next-step'];

export function countBy<T>(items: T[], key: (t: T) => string | undefined): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    if (k !== undefined) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

export const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/** Why a closed lead didn't convert: the reason field when there is one, else its closing status. */
export const closedReason = (v: LeadView): string => v.lead.lostReason ?? v.status.label;

/**
 * Open (not completed) tasks and meetings of a lead, e.g. "1 open task · overdue".
 * Shown next to "No completed activity" so a planned-but-not-done follow-up is visible.
 */
export function openWorkLabel(v: LeadView): { text: string; overdue: boolean } | null {
  const open = [...v.tasks, ...v.meetings].filter(isOpenItem);
  if (!open.length) return null;
  const tasks = open.filter((a) => a.kind === 'task').length;
  const what =
    tasks === open.length ? `open task${tasks > 1 ? 's' : ''}` : tasks === 0 ? `scheduled meeting${open.length > 1 ? 's' : ''}` : 'open items';
  const overdue = v.overdue.length > 0;
  return { text: `${open.length} ${what}${overdue ? ' · overdue' : ''}`, overdue };
}
