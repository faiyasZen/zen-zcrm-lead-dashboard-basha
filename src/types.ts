/** Where a status leaves the lead: still being worked, converted, or closed. */
export type Outcome = 'open' | 'converted' | 'closed';

export interface StatusDef {
  /** Picklist actual_value as stored on the record. */
  value: string;
  /** display_value shown to users. */
  label: string;
  /** Picklist colour_code. */
  color: string;
  outcome: Outcome;
}

export interface LayoutDef {
  id: string;
  name: string;
  description: string;
  /** API name of the status picklist on this layout. */
  statusField: 'Lead_Status' | 'Stage';
  statuses: StatusDef[];
}

/** A lead's notes, as far as the dashboard needs them. */
export interface NoteSummary {
  count: number;
  /** Created_Time (added time) of the newest note; null when the lead has no notes. */
  newestAt: string | null;
}

export interface Lead {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  owner: string;
  leadSource: string;
  layoutId: string;
  status: string;
  createdAt: string; // ISO
  /** Zoho Modified_Time: changes whenever the lead record is edited. */
  modifiedAt?: string;
  /** Zoho Last_Activity_Time: changes when an email, task, meeting or note is added. */
  lastActivityAt?: string;
  /** Why a closed lead did not convert (Zoho has no such field; the closed status is used instead). */
  lostReason?: string;
  /** Zoho Converted__s flag. */
  converted?: boolean;
}

export type ActivityKind = 'task' | 'meeting' | 'email';

/** Zoho task statuses: Not Started, Deferred, In Progress, Completed, Waiting on someone else. */
export type TaskStatus = string;
export type MeetingStatus = 'Scheduled' | 'Completed' | 'Cancelled';
export type EmailStatus = 'Sent' | 'Opened' | 'Replied' | 'Bounced' | 'Received' | 'Not sent';

interface ActivityBase {
  id: string;
  leadId: string;
  subject: string;
  owner: string;
  /** Task due date, meeting start, or email sent time (ISO). */
  at: string;
}

export interface TaskActivity extends ActivityBase {
  kind: 'task';
  status: TaskStatus;
  priority: string;
}

export interface MeetingActivity extends ActivityBase {
  kind: 'meeting';
  status: MeetingStatus;
  endAt: string;
  location: string;
}

export interface EmailActivity extends ActivityBase {
  kind: 'email';
  status: EmailStatus;
  to: string;
  from?: string;
  /** Sent by us, or received from the lead. */
  direction?: 'sent' | 'received';
  /** Short preview of the body. */
  summary?: string;
  /** Zoho message_id: used to fetch the full message on demand. */
  messageId?: string;
  /** Zoho user id of the mailbox owner (needed for other users' emails). */
  ownerId?: string;
  attachments?: boolean;
  /** Zoho returns one entry per conversation; replies are inside the thread. */
  threadId?: string;
  conversation?: boolean;
  /** Zia insights, when available. */
  sentiment?: string;
  intent?: string;
}

export type Activity = TaskActivity | MeetingActivity | EmailActivity;

/** Full content of one email, fetched when it is opened. */
export interface EmailContent {
  /** HTML (or plain text) body. */
  content: string;
  isHtml: boolean;
  from?: string;
  to?: string;
  cc?: string;
  attachments: { name: string; size?: number }[];
}

export interface DashboardData {
  layouts: LayoutDef[];
  leads: Lead[];
  activities: Activity[];
  /** When the data was fetched (ms). */
  fetchedAt: number;
  /** Per layout id: exact totals from Zoho and how many leads were loaded. */
  layoutStats: Record<string, LayoutStats>;
}

export interface LayoutStats {
  /** Exact number of leads on the layout. */
  total: number;
  /** Exact count per status value ('' = no status), or null if Zoho could not count. */
  counts: Record<string, number> | null;
  /** Leads loaded into the dashboard (newest first). */
  loaded: number;
}

export type DateRange = 'all' | 'today' | '7d' | '30d';

export type FollowUpState =
  | 'on-track'
  | 'overdue'
  | 'stale'
  | 'no-next-step'
  | 'never'
  | 'converted'
  | 'closed';

/** A lead with everything the dashboard derives from its activities. */
export interface LeadView {
  lead: Lead;
  layout: LayoutDef;
  status: StatusDef;
  tasks: TaskActivity[];
  meetings: MeetingActivity[];
  emails: EmailActivity[];
  lastTouch?: Activity;
  nextStep?: Activity;
  overdue: Activity[];
  followUp: FollowUpState;
}
