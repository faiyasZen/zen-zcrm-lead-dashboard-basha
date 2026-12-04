/**
 * Live dashboard data from Zoho CRM — READ ONLY.
 *
 *   layouts   ZOHO.CRM.META.getLayouts('Leads')            (minus Standard)
 *   counts    COQL  select <status>, COUNT(id) ... group by  (exact, per layout)
 *   leads     COQL  per layout, newest first (search API as fallback)
 *   tasks     COQL  Tasks  where What_Id in (<lead ids>)
 *   meetings  COQL  Events where What_Id in (<lead ids>)
 *   emails    Leads/<id>/Emails related list, loaded when a lead is opened
 *   notes     Leads/<id>/Notes related list, counted for the rows of a lead list
 *   status    COQL  Lead_Status_History where Full_Name in (<open lead ids>)  (newest change per lead)
 */
import { outcomeOf } from '../config/layouts';
import type { StatusHistoryMap } from '../lib/statusHistory';
import type {
  Activity,
  DashboardData,
  EmailActivity,
  EmailContent,
  EmailStatus,
  LayoutDef,
  LayoutStats,
  Lead,
  MeetingActivity,
  NoteSummary,
  StatusDef,
  TaskActivity,
} from '../types';
import {
  coql,
  executeFunction,
  getAllRecords,
  getLayouts,
  getRelatedRecords,
  initZoho,
  pool,
  prepareRecordLinks,
  searchByCriteria,
  type Page,
  type ZohoRecord,
} from './zohoSdk';

export type Progress = (message: string) => void;

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

const HIDDEN_LAYOUTS = ['Standard', 'Standard__s'];
const STATUS_FIELDS = ['Lead_Status', 'Stage'] as const;
const NONE = '-None-';
/** Newest leads loaded per layout. Totals and status counts stay exact beyond this. */
export const MAX_LEADS_PER_LAYOUT = 2000;
const PAGE = 200;
/** COQL "in (...)" accepts at most 50 values. */
const IN_CHUNK = 50;
const PARALLEL = 4;

const LEAD_FIELDS = [
  'First_Name', 'Last_Name', 'Full_Name', 'Email', 'Phone', 'Mobile', 'Company', 'Lead_Source',
  'Lead_Status', 'Stage', 'Owner', 'Created_Time', 'Modified_Time', 'Last_Activity_Time', 'Layout', 'Converted__s',
];
const TASK_FIELDS = ['Subject', 'Due_Date', 'Status', 'Priority', 'Owner', 'What_Id', 'Closed_Time', 'Created_Time'];
const EVENT_FIELDS = ['Event_Title', 'Start_DateTime', 'End_DateTime', 'Venue', 'Owner', 'What_Id'];

/** Fallback colours for picklist values without a Zoho colour. */
const PALETTE = ['#60a5fa', '#a78bfa', '#f472b6', '#fbbf24', '#34d399', '#f87171', '#22d3ee', '#fb923c', '#94a3b8'];

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

export async function loadLiveData(progress: Progress = () => {}): Promise<DashboardData> {
  progress('Connecting to Zoho CRM…');
  await initZoho();
  void prepareRecordLinks(); // for 'Open in CRM' in a new tab

  progress('Reading lead layouts…');
  const layouts = await getLeadLayouts();
  if (!layouts.length) throw new Error('No visible Leads layouts found (Standard is hidden).');

  const layoutStats: Record<string, LayoutStats> = {};
  const leads: Lead[] = [];
  for (const layout of layouts) {
    progress(`Loading ${layout.name} leads…`);
    const [counts, records] = await Promise.all([getStatusCounts(layout), getLeadsOnLayout(layout)]);
    const mapped = records.map((r) => mapLead(r, layout));
    leads.push(...mapped);
    const countedTotal = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
    layoutStats[layout.id] = { total: Math.max(countedTotal, mapped.length), counts, loaded: mapped.length };
  }

  progress(`Loading tasks & meetings for ${leads.length.toLocaleString()} leads…`);
  const activities = await getActivities(leads.map((l) => l.id), (done, total) =>
    progress(`Loading tasks & meetings… ${Math.round((done / total) * 100)}%`),
  );

  return { layouts, leads, activities, fetchedAt: Date.now(), layoutStats };
}

/** Notes of one lead (Leads/<id>/Notes related list): how many, and when the newest was added. */
export async function loadLeadNotes(leadId: string): Promise<NoteSummary> {
  await initZoho();
  let count = 0;
  let newest = 0;
  for (let page = 1; ; page++) {
    let res: Page<ZohoRecord>;
    try {
      res = await getRelatedRecords('Leads', leadId, 'Notes', page, PAGE);
    } catch (err) {
      // A lead without notes is answered with 204 "no content", which the SDK may report as an error.
      if (/\b204\b|no\s*_?content/i.test(JSON.stringify((err as { zoho?: unknown })?.zoho ?? String(err)))) break;
      throw err;
    }
    count += res.data.length;
    for (const n of res.data) newest = Math.max(newest, Date.parse(n.Created_Time) || 0);
    if (!res.more || !res.data.length) break;
  }
  return { count, newestAt: newest ? new Date(newest).toISOString() : null };
}

/* ------------------------------------------------------------------ */
/* Lead Status History                                                 */
/* ------------------------------------------------------------------ */

/** Zoho field-tracker module of Lead_Status changes; `Full_Name` is its lookup to the lead. */
const STATUS_HISTORY_MODULE = 'Lead_Status_History';
const STATUS_HISTORY_FIELDS = ['Full_Name', 'Lead_Status', 'Moved_To__s', 'Modified_Time', 'Modified_By'];
/** Fallback scan: newest history rows read when COQL is refused (200 per page). */
const STATUS_HISTORY_SCAN_PAGES = 50;

/**
 * Newest Lead Status History row per lead: when each lead last changed status.
 * COQL `where Full_Name in (...)` in chunks of 50; if COQL is refused, scans the module newest first.
 */
export async function loadLeadStatusHistory(leadIds: string[]): Promise<StatusHistoryMap> {
  await initZoho();
  const out: StatusHistoryMap = {};
  if (!leadIds.length) return out;
  const keep = (r: ZohoRecord) => {
    const leadId = r.Full_Name?.id != null ? String(r.Full_Name.id) : '';
    const at = typeof r.Modified_Time === 'string' ? r.Modified_Time : '';
    if (!leadId || !at) return;
    const prev = out[leadId];
    if (prev && Date.parse(prev.at) >= Date.parse(at)) return;
    const moved = typeof r.Moved_To__s === 'string' && r.Moved_To__s !== NONE ? r.Moved_To__s : '';
    const status = typeof r.Lead_Status === 'string' && r.Lead_Status !== NONE ? r.Lead_Status : '';
    out[leadId] = { at, status: moved || status, by: r.Modified_By?.name ?? undefined };
  };
  try {
    const chunks: string[][] = [];
    for (let i = 0; i < leadIds.length; i += IN_CHUNK) chunks.push(leadIds.slice(i, i + IN_CHUNK));
    await pool(chunks, PARALLEL, async (ids) => {
      const list = ids.map((id) => `'${id}'`).join(', ');
      const rows = await coqlAll(`select ${STATUS_HISTORY_FIELDS.join(', ')} from ${STATUS_HISTORY_MODULE} where Full_Name in (${list})`);
      rows.forEach(keep);
    });
    return out;
  } catch (err) {
    console.warn('[Zoho] COQL Lead Status History failed, scanning newest history rows instead', err);
  }
  const wanted = new Set(leadIds);
  for (let page = 1; page <= STATUS_HISTORY_SCAN_PAGES; page++) {
    const { data, more } = await getAllRecords(STATUS_HISTORY_MODULE, page, 'Modified_Time');
    data.filter((r) => wanted.has(String(r.Full_Name?.id ?? ''))).forEach(keep);
    if (!more || !data.length) break;
  }
  return out;
}

/** Deluge standalone function (see zoho/get_lead_emails.dg) that runs zoho.crm.v8.getRelatedRecords. */
const EMAIL_FUNCTION = 'get_lead_emails_1';

/**
 * Emails of one lead, newest first, via the Deluge function:
 *   ZOHO.CRM.FUNCTIONS.execute('get_lead_emails', { arguments: '{"lead_id":"…"}' })
 * which returns { lead_id, count, emails: [...], error? }.
 */
export async function loadLeadEmails(leadId: string): Promise<EmailActivity[]> {
  await initZoho();
  const out = await executeFunction(EMAIL_FUNCTION, { lead_id: leadId });
  // Older function versions put a valid v8 response (key `Emails`) under `error`; accept it.
  let errObj: any = out?.error;
  if (typeof errObj === 'string') {
    try {
      errObj = JSON.parse(errObj);
    } catch {
      /* keep as string */
    }
  }
  const fallback: unknown[] | null = Array.isArray(errObj?.Emails)
    ? errObj.Emails
    : Array.isArray(errObj?.email_related_list)
      ? errObj.email_related_list
      : Array.isArray(errObj?.data)
        ? errObj.data
        : null;
  if (out?.error && !fallback) throw new Error(`${EMAIL_FUNCTION}: ${typeof out.error === 'string' ? out.error : JSON.stringify(out.error)}`);
  const list: unknown[] = fallback ?? (Array.isArray(out?.emails) ? out.emails : Array.isArray(out?.Emails) ? out.Emails : []);
  // Deluge may hand list items back as JSON strings.
  const all: ZohoRecord[] = list
    .map((e) => {
      if (typeof e !== 'string') return e as ZohoRecord;
      try {
        return JSON.parse(e) as ZohoRecord;
      } catch {
        return null;
      }
    })
    .filter((e): e is ZohoRecord => !!e);
  return all.map((e, i) => mapEmail(e, leadId, i)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}


/* ------------------------------------------------------------------ */
/* Layouts                                                             */
/* ------------------------------------------------------------------ */

async function getLeadLayouts(): Promise<LayoutDef[]> {
  const raw = await getLayouts('Leads');
  const isActive = (l: any) => (typeof l.status === 'string' ? l.status === 'active' : l.visible !== false);
  return raw
    .filter((l) => isActive(l) && !HIDDEN_LAYOUTS.includes(l.name) && !HIDDEN_LAYOUTS.includes(l.api_name))
    .map(toLayout)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function toLayout(raw: any): LayoutDef {
  const fields: any[] = (raw?.sections ?? []).flatMap((s: any) => s?.fields ?? []);
  const field = STATUS_FIELDS.map((api) => fields.find((f) => f?.api_name === api)).find((f) => f?.pick_list_values?.length);
  const statuses: StatusDef[] = (field?.pick_list_values ?? [])
    .filter((p: any) => p?.actual_value && p.actual_value !== NONE && p.type !== 'unused')
    .map((p: any, i: number) => ({
      value: String(p.actual_value),
      label: String(p.display_value ?? p.actual_value),
      color: p.colour_code || PALETTE[i % PALETTE.length],
      outcome: outcomeOf(String(p.actual_value)),
    }));
  return {
    id: String(raw.id),
    name: String(raw.name ?? raw.display_label ?? raw.id),
    description: '',
    statusField: (field?.api_name as LayoutDef['statusField']) ?? 'Lead_Status',
    statuses,
  };
}

/* ------------------------------------------------------------------ */
/* Leads                                                               */
/* ------------------------------------------------------------------ */

/** Zoho accepts the layout lookup as `Layout` or `Layout.id` depending on API version; remember which works. */
let layoutRef: string | null = null;

async function withLayoutRef<T>(run: (ref: string) => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (const ref of layoutRef ? [layoutRef] : ['Layout', 'Layout.id']) {
    try {
      const out = await run(ref);
      layoutRef = ref;
      return out;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

/** Exact counts per status: Layout == X group by status field. Null if COQL refuses. */
async function getStatusCounts(layout: LayoutDef): Promise<Record<string, number> | null> {
  const f = layout.statusField;
  try {
    return await withLayoutRef(async (ref) => {
      const { data } = await coql(`select ${f}, COUNT(id) from Leads where ${ref} = '${layout.id}' group by ${f}`);
      const counts: Record<string, number> = {};
      for (const row of data) {
        const value = typeof row[f] === 'string' && row[f] !== NONE ? row[f] : '';
        const key = Object.keys(row).find((k) => /^count\(/i.test(k));
        counts[value] = (counts[value] ?? 0) + Number(key ? row[key] : 0);
      }
      return counts;
    });
  } catch (err) {
    console.warn(`[Zoho] status counts for ${layout.name} failed`, err);
    return null;
  }
}

async function getLeadsOnLayout(layout: LayoutDef): Promise<ZohoRecord[]> {
  try {
    return await withLayoutRef(async (ref) => {
      const all: ZohoRecord[] = [];
      for (let offset = 0; offset < MAX_LEADS_PER_LAYOUT; offset += PAGE) {
        const { data, more } = await coql(
          `select ${LEAD_FIELDS.join(', ')} from Leads where ${ref} = '${layout.id}' order by Created_Time desc limit ${offset}, ${PAGE}`,
        );
        all.push(...data);
        if (!more) break;
      }
      return all;
    });
  } catch (err) {
    console.warn(`[Zoho] COQL leads for ${layout.name} failed, using search`, err);
    const all: ZohoRecord[] = [];
    for (let page = 1; page * PAGE <= MAX_LEADS_PER_LAYOUT; page++) {
      const { data, more } = await searchByCriteria('Leads', `(Layout:equals:${layout.id})`, page, PAGE);
      all.push(...data);
      if (!more) break;
    }
    return all;
  }
}

function mapLead(r: ZohoRecord, layout: LayoutDef): Lead {
  const name = r.Full_Name || [r.First_Name, r.Last_Name].filter(Boolean).join(' ') || 'Unnamed lead';
  const status = r[layout.statusField];
  return {
    id: String(r.id),
    name,
    company: r.Company ?? '',
    email: r.Email ?? '',
    phone: r.Phone ?? r.Mobile ?? '',
    owner: r.Owner?.name ?? '',
    leadSource: typeof r.Lead_Source === 'string' && r.Lead_Source !== NONE ? r.Lead_Source : '—',
    layoutId: layout.id,
    status: typeof status === 'string' && status !== NONE ? status : '',
    createdAt: r.Created_Time ?? new Date(0).toISOString(),
    modifiedAt: typeof r.Modified_Time === 'string' ? r.Modified_Time : undefined,
    lastActivityAt: typeof r.Last_Activity_Time === 'string' ? r.Last_Activity_Time : undefined,
    converted: r.Converted__s === true,
  };
}

/* ------------------------------------------------------------------ */
/* Tasks & meetings                                                    */
/* ------------------------------------------------------------------ */

let activityMethod: 'coql' | 'scan' | null = null;

async function getActivities(leadIds: string[], onChunk: (done: number, total: number) => void): Promise<Activity[]> {
  if (!leadIds.length) return [];
  if (activityMethod !== 'scan') {
    try {
      const chunks: string[][] = [];
      for (let i = 0; i < leadIds.length; i += IN_CHUNK) chunks.push(leadIds.slice(i, i + IN_CHUNK));
      let done = 0;
      const results = await pool(chunks, PARALLEL, async (ids) => {
        const list = ids.map((id) => `'${id}'`).join(', ');
        const [tasks, events] = await Promise.all([
          coqlAll(`select ${TASK_FIELDS.join(', ')} from Tasks where What_Id in (${list})`),
          coqlAll(`select ${EVENT_FIELDS.join(', ')} from Events where What_Id in (${list})`),
        ]);
        onChunk(++done, chunks.length);
        return [...tasks.map(mapTask), ...events.map(mapMeeting)];
      });
      activityMethod = 'coql';
      return results.flat().filter((a): a is TaskActivity | MeetingActivity => !!a);
    } catch (err) {
      console.warn('[Zoho] COQL activities failed, scanning recent Tasks/Events instead', err);
      activityMethod = 'scan';
    }
  }
  // Fallback: newest 2,000 tasks and events, kept when linked to a loaded lead.
  const wanted = new Set(leadIds);
  const scan = async (module: string, sortBy: string) => {
    const out: ZohoRecord[] = [];
    for (let page = 1; page <= 10; page++) {
      const { data, more } = await getAllRecords(module, page, sortBy);
      out.push(...data.filter((r) => wanted.has(String(r.What_Id?.id ?? ''))));
      if (!more) break;
    }
    return out;
  };
  const [tasks, events] = await Promise.all([scan('Tasks', 'Modified_Time'), scan('Events', 'Modified_Time')]);
  return [...tasks.map(mapTask), ...events.map(mapMeeting)].filter((a): a is TaskActivity | MeetingActivity => !!a);
}

async function coqlAll(query: string): Promise<ZohoRecord[]> {
  const out: ZohoRecord[] = [];
  for (let offset = 0; offset < 2000; offset += PAGE) {
    const { data, more } = await coql(`${query} limit ${offset}, ${PAGE}`);
    out.push(...data);
    if (!more) break;
  }
  return out;
}

/** Due_Date is a date only: a task is due at the end of that local day. */
function endOfLocalDay(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 0).getTime();
}

function mapTask(r: ZohoRecord): TaskActivity | null {
  const leadId = r.What_Id?.id;
  if (!leadId) return null;
  const status = String(r.Status ?? 'Not Started');
  const due = r.Due_Date ? endOfLocalDay(r.Due_Date) : Date.parse(r.Created_Time);
  // Completed tasks are placed when they were closed; open ones at their due date.
  const at = status === 'Completed' && r.Closed_Time ? Date.parse(r.Closed_Time) : due;
  return {
    id: `T${r.id}`,
    kind: 'task',
    leadId: String(leadId),
    subject: r.Subject || 'Task',
    owner: r.Owner?.name ?? '',
    at: new Date(at).toISOString(),
    status,
    priority: r.Priority ?? 'Normal',
  };
}

function mapMeeting(r: ZohoRecord): MeetingActivity | null {
  const leadId = r.What_Id?.id;
  if (!leadId || !r.Start_DateTime) return null;
  const start = Date.parse(r.Start_DateTime);
  return {
    id: `E${r.id}`,
    kind: 'meeting',
    leadId: String(leadId),
    subject: r.Event_Title || 'Meeting',
    owner: r.Owner?.name ?? '',
    at: new Date(start).toISOString(),
    endAt: r.End_DateTime ? new Date(Date.parse(r.End_DateTime)).toISOString() : new Date(start).toISOString(),
    // Zoho has no meeting status: past meetings count as held, future ones as scheduled.
    status: start > Date.now() ? 'Scheduled' : 'Completed',
    location: r.Venue || '—',
  };
}

/** "Name <mail>" / "mail" from Zoho's address objects ({ user_name, email }) or plain strings. */
function addresses(v: unknown): string {
  const one = (x: any) => {
    if (typeof x === 'string') return x.trim();
    const name = typeof x?.user_name === 'string' ? x.user_name.trim() : '';
    const email = typeof x?.email === 'string' ? x.email.trim() : '';
    return name && email ? `${name} <${email}>` : email || name;
  };
  return (Array.isArray(v) ? v.map(one) : [one(v)]).filter(Boolean).join(', ');
}

/**
 * Deluge standalone function (see zoho/get_email_message.dg) that reads one email's full message.
 * Set this to the function's API name exactly as Zoho shows it (Zoho may add a suffix like _1).
 */
const MESSAGE_FUNCTION = 'get_email_message';

/**
 * Full content of one email of a lead (GET /Leads/<id>/Emails/<message_id>), via:
 *   ZOHO.CRM.FUNCTIONS.execute('get_email_message', { arguments: '{"lead_id":"…","message_id":"…"}' })
 * which returns { email: {...}, error? }.
 */
export async function loadEmailContent(email: EmailActivity): Promise<EmailContent> {
  if (!email.messageId) throw new Error('Zoho did not return a message id for this email');
  const args = {
    lead_id: email.leadId,
    message_id: email.messageId,
  };
  const out = await executeFunction(MESSAGE_FUNCTION, args);
  const pickEmail = (o: any): ZohoRecord | undefined =>
    o?.email && typeof o.email === 'object' && !Array.isArray(o.email)
      ? o.email
      : Array.isArray(o?.Emails)
        ? o.Emails[0]
        : Array.isArray(o?.email_related_list)
          ? o.email_related_list[0]
          : Array.isArray(o?.data)
            ? o.data[0]
            : undefined;
  let e = pickEmail(out) ?? pickEmail(out?.error);
  if (typeof e === 'string') {
    try { e = JSON.parse(e); } catch { e = undefined; }
  }
  if (!e) {
    // Show Zoho's code, message and details (e.g. which parameter is invalid), not just "invalid data".
    const errs: any[] = Array.isArray(out?.error) ? out.error : out?.error ? [out.error] : [];
    const describe = (x: any) =>
      typeof x === 'string'
        ? x
        : [x?.code, x?.message, x?.details && Object.keys(x.details).length ? JSON.stringify(x.details) : '']
            .filter(Boolean)
            .join(' · ') || JSON.stringify(x);
    console.error(`[Zoho] ${MESSAGE_FUNCTION} failed · message ${email.messageId}`, out);
    throw new Error(errs.length ? [...new Set(errs.map(describe))].join(' | ') : 'Zoho returned no content for this email');
  }
  const raw = text(e.content) ?? text(e.html_content) ?? text(e.summary) ?? text(e.snippet) ?? '';
  // Zoho inline images (src="crm\img_id:…") are internal references the browser can't load: drop them.
  const body = raw.replace(/<img\b[^>]*\bsrc\s*=\s*["']?crm[\\/]img_id:[^>]*>/gi, '');
  const attachments: unknown[] = Array.isArray(e.attachments) ? e.attachments : [];
  return {
    content: body,
    isHtml: /<[a-z][\s\S]*>/i.test(body),
    from: addresses(e.from) || undefined,
    to: addresses(e.to) || undefined,
    cc: addresses(e.cc) || undefined,
    attachments: attachments.map((a: any) => ({ name: String(a?.name ?? a?.file_name ?? 'attachment'), size: typeof a?.size === 'number' ? a.size : Number(a?.size) || undefined })),
  };
}

/**
 * Lead Emails related-list record → EmailActivity. Zoho shape:
 *   { message_id, subject, summary, sent (true = sent by us, false = received),
 *     sent_time | time, from {user_name,email}, to [{user_name,email}], cc,
 *     owner {name,id}, status [{ type: sent|delivered|opened|clicked|replied|bounced|unsent|scheduled|failed }],
 *     has_attachment / attachments }
 */
function mapEmail(e: ZohoRecord, leadId: string, i: number): EmailActivity {
  const statusList = Array.isArray(e.status) ? e.status : e.status ? [e.status] : [];
  const types: string[] = statusList.map((s: any) => String(typeof s === 'string' ? s : (s?.type ?? '')).toLowerCase());
  const received = e.sent === false || types.includes('received') || e.incoming === true;
  const status: EmailStatus = received
    ? 'Received'
    : types.some((t) => t === 'bounced' || t === 'failed')
      ? 'Bounced'
      : types.includes('replied')
        ? 'Replied'
        : types.includes('opened') || types.includes('clicked')
          ? 'Opened'
          : types.some((t) => t === 'unsent' || t === 'scheduled' || t === 'draft')
            ? 'Not sent'
            : 'Sent';
  const time = e.sent_time || e.time || e.date_time || e.Modified_Time || e.created_time;
  return {
    // Index keeps ids unique: a message and its reply can share a message_id.
    id: `M${e.message_id ?? e.id ?? leadId}-${i}`,
    kind: 'email',
    leadId,
    subject: e.subject || '(no subject)',
    owner: e.owner?.name ?? (received ? '' : (e.from?.user_name ?? '')),
    at: time ? new Date(Date.parse(time)).toISOString() : new Date(0).toISOString(),
    status,
    to: addresses(e.to),
    from: addresses(e.from),
    direction: received ? 'received' : 'sent',
    // Zoho sends the preview as `snippet` (older docs: `summary`).
    summary: text(e.snippet) ?? text(e.summary),
    messageId: text(e.message_id) ?? (typeof e.message_id === 'number' ? String(e.message_id) : undefined),
    ownerId: e.owner?.id != null ? String(e.owner.id) : undefined,
    attachments: Boolean(e.has_attachment || (Array.isArray(e.attachments) && e.attachments.length)),
    // One entry per conversation: replies live inside the thread, not as separate entries.
    threadId: text(e.thread_id),
    conversation: Boolean(e.conversation),
    sentiment: zia(e.sentiment),
    intent: zia(e.intent),
  };
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Zia insight values can be a string or { value } / { type }. */
function zia(v: unknown): string | undefined {
  if (typeof v === 'string') return text(v);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return text(o.value) ?? text(o.type) ?? text(o.name);
  }
  return undefined;
}
