import { AnimatePresence, motion } from 'motion/react';
import {
  AlarmClock,
  Building2,
  CalendarClock,
  CalendarPlus,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  Flag,
  LayoutList,
  ListTodo,
  Mail,
  MapPin,
  MessagesSquare,
  Paperclip,
  Phone,
  Tag,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getEmailContent } from '../services/dataSource';
import { dayAndTime, relative, shortDate } from '../lib/date';
import { isOpenItem, isOverdue, openWorkLabel } from '../lib/metrics';
import type { Activity, ActivityKind, EmailActivity, EmailContent, LeadView } from '../types';
import { CloseButton, Drawer } from './ui/overlays';
import { ACTIVITY_META, ActivityIcon, Avatar, EmptyState, FOLLOW_UP_META, LayoutBadge, StatusChip, layoutLook } from './ui/primitives';

interface Props {
  view: LeadView | null;
  now: number;
  /** Live mode: emails are fetched on open. */
  emailState?: 'loading' | 'error';
  /** Error text when emails failed to load. */
  emailError?: string;
  /** Live mode: open the record in Zoho CRM. */
  onOpenInZoho?: (leadId: string) => void;
  onClose: () => void;
}

type Tab = 'all' | ActivityKind;
const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: 'all', label: 'All', icon: LayoutList },
  { id: 'task', label: 'Tasks', icon: ACTIVITY_META.task.icon },
  { id: 'meeting', label: 'Meetings', icon: ACTIVITY_META.meeting.icon },
  { id: 'email', label: 'Emails', icon: ACTIVITY_META.email.icon },
];

export function LeadDrawer({ view, now, emailState, emailError, onOpenInZoho, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('all');
  useEffect(() => setTab('all'), [view?.lead.id]);

  return (
    <Drawer open={!!view} onClose={onClose} label={view?.lead.name ?? 'Lead'}>
      {view && (
        <Content view={view} now={now} tab={tab} setTab={setTab} onClose={onClose} emailState={emailState} emailError={emailError} onOpenInZoho={onOpenInZoho} />
      )}
    </Drawer>
  );
}

function Content({
  view,
  now,
  tab,
  setTab,
  onClose,
  emailState,
  emailError,
  onOpenInZoho,
}: { view: LeadView; now: number; tab: Tab; setTab: (t: Tab) => void; onClose: () => void } & Pick<Props, 'emailState' | 'emailError' | 'onOpenInZoho'>) {
  const { lead, layout, status } = view;
  const look = layoutLook(layout.name);
  const meta = FOLLOW_UP_META[view.followUp];
  const MetaIcon = meta.icon;
  const emailsLoading = emailState === 'loading';

  const all: Activity[] = [...view.tasks, ...view.meetings, ...view.emails];
  const counts: Record<Tab, number> = { all: all.length, task: view.tasks.length, meeting: view.meetings.length, email: view.emails.length };
  const list = tab === 'all' ? all : all.filter((a) => a.kind === tab);
  const open = list.filter(isOpenItem).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const done = list.filter((a) => !isOpenItem(a)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const openWork = openWorkLabel(view);

  return (
    <>
      {/* ---------- Header ---------- */}
      <header className="shrink-0 bg-white border-b border-slate-200/70">
        <div className={`h-1 bg-gradient-to-r ${look.gradient}`} />
        <div className="px-5 pt-3 flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500">
            <LayoutBadge look={look} active={false} size="sm" />
            {layout.name} lead
          </span>
          <div className="flex items-center gap-1">
            {onOpenInZoho && (
              <button
                onClick={() => onOpenInZoho(lead.id)}
                className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 transition"
                title="Open this lead in Zoho CRM"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open in CRM
              </button>
            )}
            <CloseButton onClick={onClose} />
          </div>
        </div>

        <div className="px-5 pt-2 pb-4 flex items-start gap-3.5">
          <Avatar name={lead.name} size="lg" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-slate-900 leading-tight truncate" title={lead.name}>{lead.name}</h2>
            <p className="text-sm text-slate-500 flex items-center gap-1.5 mt-0.5 min-w-0">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{lead.company || '—'}</span>
            </p>
            <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
              <StatusChip status={status} className="max-w-[16rem]" />
            </div>
          </div>
        </div>

        {(lead.email || lead.phone) && (
          <div className="px-5 pb-4 flex flex-wrap gap-2">
            {lead.email && <ContactPill href={`mailto:${lead.email}`} icon={Mail} text={lead.email} />}
            {lead.phone && <ContactPill href={`tel:${lead.phone.replace(/\s+/g, '')}`} icon={Phone} text={lead.phone} />}
          </div>
        )}
      </header>

      {/* ---------- Body ---------- */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Follow-up health */}
        <section className="bg-white rounded-2xl border border-slate-200/70 overflow-hidden">
          <div className={`flex items-start gap-3 px-4 py-3.5 ${meta.badge.split(' ').filter((c) => c.startsWith('bg-')).join(' ')}`}>
            <span className={`w-9 h-9 rounded-xl bg-white grid place-items-center shrink-0 shadow-sm ${meta.text}`}>
              <MetaIcon className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <p className={`text-sm font-bold ${meta.text}`}>{meta.label}</p>
              <p className="text-xs text-slate-600 mt-0.5">{meta.hint}</p>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-slate-100 border-t border-slate-100">
            <Metric
              label="Last touch"
              value={view.lastTouch ? relative(view.lastTouch.at, now) : 'None yet'}
              sub={view.lastTouch?.subject ?? 'No completed activity'}
              muted={!view.lastTouch}
            />
            <Metric
              label="Next step"
              value={view.nextStep ? dayAndTime(view.nextStep.at, now) : 'Not scheduled'}
              sub={view.nextStep?.subject}
              muted={!view.nextStep}
            />
            <Metric
              label="Open work"
              value={openWork ? openWork.text.split(' · ')[0] : 'None'}
              sub={openWork?.overdue ? `${view.overdue.length} overdue` : undefined}
              danger={!!openWork?.overdue}
              muted={!openWork}
            />
          </div>

          {view.overdue.length > 0 && (
            <div className="border-t border-rose-100 bg-rose-50/50 px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500 mb-1.5 flex items-center gap-1">
                <AlarmClock className="w-3 h-3" /> Overdue
              </p>
              <ul className="space-y-1">
                {view.overdue.slice(0, 3).map((a) => (
                  <li key={a.id} className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="text-slate-800 truncate" title={a.subject}>{a.subject}</span>
                    <span className="text-rose-600 font-semibold whitespace-nowrap">{relative(a.at, now).replace(' ago', ' late')}</span>
                  </li>
                ))}
                {view.overdue.length > 3 && <li className="text-[11px] text-rose-500">+{view.overdue.length - 3} more</li>}
              </ul>
            </div>
          )}
        </section>

        {/* Details */}
        <section className="bg-white rounded-2xl border border-slate-200/70">
          <h3 className="px-4 pt-3.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Lead details</h3>
          <dl className="px-4 pb-2 divide-y divide-slate-100">
            <Field icon={UserRound} label="Owner" value={lead.owner || '—'} />
            <Field icon={Tag} label="Lead source" value={lead.leadSource || '—'} />
            <Field icon={CalendarPlus} label="Created" value={shortDate(lead.createdAt)} hint={relative(lead.createdAt, now)} />
            <Field icon={Flag} label={layout.statusField.replace('_', ' ')} value={status.label} />
            {lead.lostReason && <Field icon={AlarmClock} label="Closed reason" value={lead.lostReason} />}
          </dl>
        </section>

        {/* Activity */}
        <section className="bg-white rounded-2xl border border-slate-200/70">
          <div className="px-4 pt-3.5 pb-3 flex items-center justify-between">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Activity</h3>
            <span className="text-[11px] text-slate-400 tabular-nums">{emailsLoading ? 'loading emails…' : `${counts.all} total`}</span>
          </div>
          <div className="px-3 pb-3">
            <div className="grid grid-cols-4 p-1 rounded-xl bg-slate-100" role="tablist" aria-label="Activity type">
              {TABS.map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                const loading = emailsLoading && (t.id === 'email' || t.id === 'all');
                return (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(t.id)}
                    className={`relative py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    {active && <motion.span layoutId="drawer-tab" className="absolute inset-0 rounded-lg bg-white shadow-sm" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                    <span className="relative flex items-center justify-center gap-1">
                      <Icon className="w-3.5 h-3.5 hidden sm:block" />
                      {t.label}
                      <span className={`tabular-nums ${active ? 'text-indigo-600' : 'text-slate-400'}`}>{loading && t.id === 'email' ? '…' : counts[t.id]}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.15 }}
              className="pb-2"
            >
              {tab === 'email' && emailsLoading ? (
                <Loading />
              ) : tab === 'email' && emailState === 'error' ? (
                <EmptyState icon={Mail} title="Couldn't load emails" hint={emailError ? `Zoho said: ${emailError}. Close and reopen the lead to retry.` : "Zoho did not return this lead's emails. Close and reopen the lead to retry."} />
              ) : list.length === 0 ? (
                <EmptyState
                  icon={tab === 'all' ? ListTodo : ACTIVITY_META[tab].icon}
                  title={tab === 'all' ? 'No activity yet' : `No ${ACTIVITY_META[tab].plural.toLowerCase()}`}
                  hint="Nothing is logged for this lead in Zoho CRM."
                />
              ) : (
                <>
                  {open.length > 0 && <Timeline title="Open" items={open} now={now} />}
                  {done.length > 0 && <Timeline title="History" items={done} now={now} />}
                  {tab === 'all' && emailsLoading && <Loading compact />}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </section>
      </div>

      {/* ---------- Footer ---------- */}
      <footer className="shrink-0 px-5 py-2.5 bg-white border-t border-slate-200/70 flex items-center justify-between text-[11px] text-slate-400">
        <span className="flex items-center gap-1">
          <Eye className="w-3 h-3" /> Read-only · edit in Zoho CRM
        </span>
        <span>Esc to close</span>
      </footer>
    </>
  );
}

/* ------------------------------------------------------------------ */

function Timeline({ title, items, now }: { title: string; items: Activity[]; now: number }) {
  return (
    <div className="px-4 pt-1">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 py-2">
        {title} <span className="font-semibold text-slate-300">· {items.length}</span>
      </p>
      <ol>
        {items.map((a, i) => (
          <TimelineItem key={a.id} a={a} now={now} last={i === items.length - 1} />
        ))}
      </ol>
    </div>
  );
}

function TimelineItem({ a, now, last }: { a: Activity; now: number; last: boolean }) {
  const late = isOverdue(a, now);
  const future = Date.parse(a.at) > now;
  const [expanded, setExpanded] = useState(false);
  const isEmail = a.kind === 'email';
  const tone =
    a.status === 'Completed' || a.status === 'Replied' || a.status === 'Received'
      ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/15'
      : a.status === 'Cancelled' || a.status === 'Bounced' || a.status === 'Not sent'
        ? 'bg-slate-100 text-slate-500 ring-slate-500/10'
        : late
          ? 'bg-rose-50 text-rose-700 ring-rose-600/15'
          : 'bg-sky-50 text-sky-700 ring-sky-600/15';
  const when =
    a.kind === 'task' ? (a.status === 'Completed' ? 'Done ' : 'Due ') : a.kind === 'email' ? (a.direction === 'received' ? 'Received ' : 'Sent ') : future ? 'Starts ' : '';
  return (
    <li className="relative flex gap-3 pb-3">
      {!last && <span className="absolute left-4 top-9 bottom-0 w-px bg-slate-200" aria-hidden />}
      <ActivityIcon kind={a.kind} overdue={late} />
      <div
        className={`min-w-0 flex-1 rounded-xl border px-3 py-2.5 ${late ? 'border-rose-200 bg-rose-50/30' : expanded ? 'border-indigo-200 bg-white shadow-sm' : 'border-slate-100 bg-slate-50/50'} ${isEmail ? 'cursor-pointer hover:border-indigo-200 transition' : ''}`}
        {...(isEmail && {
          role: 'button',
          tabIndex: 0,
          'aria-expanded': expanded,
          onClick: (e: React.MouseEvent) => {
            // Don't collapse while selecting text or clicking inside the message.
            if ((e.target as HTMLElement).closest('[data-email-body]') || window.getSelection()?.toString()) return;
            setExpanded((x) => !x);
          },
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              setExpanded((x) => !x);
            }
          },
        })}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-[13px] font-medium text-slate-800 leading-snug line-clamp-2" title={a.subject}>{a.subject}</p>
          <span className={`text-[10px] font-semibold rounded-full px-2 py-0.5 whitespace-nowrap ring-1 ring-inset ${tone}`}>
            {late ? 'Overdue' : a.status}
          </span>
        </div>
        <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span className={`inline-flex items-center gap-1 ${late ? 'text-rose-600 font-medium' : ''}`}>
            {a.kind === 'meeting' ? <CalendarClock className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
            {when}
            {dayAndTime(a.at, now)}
            {(future || late) && <span className="opacity-80">· {relative(a.at, now)}</span>}
          </span>
          {a.kind === 'meeting' && a.location && a.location !== '—' && (
            <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" />{a.location}</span>
          )}
          {a.kind === 'task' && /high/i.test(a.priority) && <span className="text-orange-600 font-medium">{a.priority} priority</span>}
          {a.kind === 'email' && (a.direction === 'received' ? a.from : a.to) && (
            <span className="truncate max-w-[16rem]" title={a.direction === 'received' ? a.from : a.to}>
              {a.direction === 'received' ? `from ${a.from}` : `to ${a.to}`}
            </span>
          )}
          {a.kind === 'email' && a.attachments && (
            <span className="inline-flex items-center gap-0.5"><Paperclip className="w-3 h-3" />attachment</span>
          )}
          {a.owner && <span className="inline-flex items-center gap-1"><UserRound className="w-3 h-3" />{a.owner}</span>}
        </div>
        {a.kind === 'email' && a.summary && !expanded && (
          <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-2 border-l-2 border-slate-200 pl-2" title={a.summary}>{a.summary}</p>
        )}
        {a.kind === 'email' && (a.conversation || a.sentiment || a.intent) && (
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            {a.conversation && (
              <span
                className="inline-flex items-center gap-1 rounded-md bg-indigo-50 text-indigo-700 px-1.5 py-0.5 text-[10px] font-semibold"
                title="Zoho lists a conversation once. Replies are inside this thread — open the lead in CRM to read them all."
              >
                <MessagesSquare className="w-3 h-3" /> Conversation · has replies
              </span>
            )}
            {a.sentiment && (
              <span className="rounded-md bg-slate-100 text-slate-600 px-1.5 py-0.5 text-[10px] font-medium" title="Zia sentiment">
                Sentiment: {a.sentiment}
              </span>
            )}
            {a.intent && (
              <span className="rounded-md bg-slate-100 text-slate-600 px-1.5 py-0.5 text-[10px] font-medium" title="Zia intent">
                Intent: {a.intent}
              </span>
            )}
          </div>
        )}
        {a.kind === 'email' && (
          <>
            {expanded && <EmailBody email={a} />}
            <span className="mt-2 inline-flex items-center gap-0.5 text-[11px] font-semibold text-indigo-600">
              {expanded ? 'Hide message' : 'Read message'}
              <ChevronDown className={`w-3 h-3 transition-transform ${expanded ? 'rotate-180' : ''}`} />
            </span>
          </>
        )}
      </div>
    </li>
  );
}

/** Full email content, loaded from Zoho when the email is opened. */
function EmailBody({ email }: { email: EmailActivity }) {
  const [state, setState] = useState<{ data?: EmailContent; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState({});
    getEmailContent(email).then(
      (data) => alive && setState({ data }),
      (err) => alive && setState({ error: err instanceof Error ? err.message : String(err) }),
    );
    return () => { alive = false; };
  }, [email.id, attempt]);

  const { data, error } = state;
  return (
    <div data-email-body className="mt-2.5 rounded-lg border border-slate-200 bg-white overflow-hidden cursor-auto">
      {!data && !error && (
        <p className="py-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <span className="w-3.5 h-3.5 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" /> Loading message…
        </p>
      )}
      {error && (
        <div className="px-3 py-3 text-xs text-rose-700 bg-rose-50">
          <p className="font-semibold">Couldn't load this message</p>
          <p className="mt-0.5 text-rose-600 break-words">{error}</p>
          <button onClick={() => setAttempt((n) => n + 1)} className="mt-1.5 font-semibold text-rose-800 hover:underline">Try again</button>
        </div>
      )}
      {data && (
        <>
          <dl className="px-3 py-2 border-b border-slate-100 bg-slate-50/70 text-[11px] space-y-0.5">
            {data.from && <HeaderLine label="From" value={data.from} />}
            {data.to && <HeaderLine label="To" value={data.to} />}
            {data.cc && <HeaderLine label="Cc" value={data.cc} />}
          </dl>
          {!data.content ? (
            <p className="px-3 py-4 text-xs text-slate-400 italic">This email has no message body.</p>
          ) : data.isHtml ? (
            <HtmlFrame html={data.content} />
          ) : (
            <p className="px-3 py-3 text-[12px] leading-relaxed text-slate-700 whitespace-pre-wrap break-words">{data.content}</p>
          )}
          {data.attachments.length > 0 && (
            <div className="px-3 py-2 border-t border-slate-100 flex flex-wrap gap-1.5">
              {data.attachments.map((f, i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                  <Paperclip className="w-3 h-3" />
                  {f.name}
                  {f.size ? <span className="text-slate-400">· {formatSize(f.size)}</span> : null}
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function HeaderLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2 min-w-0">
      <dt className="w-9 shrink-0 text-slate-400">{label}</dt>
      <dd className="text-slate-700 break-words min-w-0">{value}</dd>
    </div>
  );
}

/** Email HTML in a sandboxed iframe: no scripts run, styles can't leak into the dashboard. */
function HtmlFrame({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);
  const doc =
    '<!doctype html><html><head><meta charset="utf-8"><base target="_blank">' +
    '<style>html,body{margin:0;padding:10px 12px;font:13px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;color:#334155;word-wrap:break-word;overflow-wrap:anywhere}' +
    'img{max-width:100%;height:auto}table{max-width:100%}a{color:#4f46e5}blockquote{margin:6px 0;padding-left:10px;border-left:2px solid #e2e8f0;color:#64748b}</style>' +
    `</head><body>${html}</body></html>`;
  const measure = () => {
    const d = ref.current?.contentDocument;
    if (d?.documentElement) setHeight(Math.min(Math.max(d.documentElement.scrollHeight, 60), 560));
  };
  return (
    <iframe
      ref={ref}
      title="Email message"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={doc}
      onLoad={() => {
        measure();
        // Images load after the document: re-measure as they arrive.
        ref.current?.contentDocument?.querySelectorAll('img').forEach((img) => img.addEventListener('load', measure));
      }}
      style={{ height }}
      className="w-full block border-0"
    />
  );
}

const formatSize = (b: number) => (b >= 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function Metric({ label, value, sub, danger, muted }: { label: string; value: string; sub?: string; danger?: boolean; muted?: boolean }) {
  return (
    <div className="px-3 py-3 min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`text-[13px] font-semibold mt-1 truncate ${danger ? 'text-rose-600' : muted ? 'text-slate-400' : 'text-slate-900'}`} title={value}>
        {value}
      </p>
      {sub && <p className={`text-[11px] truncate mt-0.5 ${danger ? 'text-rose-500' : 'text-slate-500'}`} title={sub}>{sub}</p>}
    </div>
  );
}

function Field({ icon: Icon, label, value, hint }: { icon: LucideIcon; label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-sm">
      <dt className="flex items-center gap-2 text-slate-500 text-xs shrink-0">
        <Icon className="w-3.5 h-3.5 text-slate-400" /> {label}
      </dt>
      <dd className="text-slate-800 font-medium text-right truncate min-w-0" title={value}>
        {value}
        {hint && <span className="text-slate-400 font-normal"> · {hint}</span>}
      </dd>
    </div>
  );
}

function ContactPill({ href, icon: Icon, text }: { href: string; icon: LucideIcon; text: string }) {
  return (
    <a
      href={href}
      className="inline-flex items-center gap-1.5 max-w-full rounded-lg bg-slate-50 ring-1 ring-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-white hover:ring-indigo-300 hover:text-indigo-700 transition"
      title={text}
    >
      <Icon className="w-3.5 h-3.5 shrink-0 text-slate-400" />
      <span className="truncate">{text}</span>
    </a>
  );
}

function Loading({ compact }: { compact?: boolean }) {
  return (
    <p className={`${compact ? 'py-3' : 'py-10'} text-center text-xs text-slate-500 flex items-center justify-center gap-2`}>
      <span className="w-3.5 h-3.5 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" /> Loading emails from Zoho…
    </p>
  );
}
