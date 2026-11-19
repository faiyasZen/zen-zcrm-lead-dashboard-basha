import { AnimatePresence, motion } from 'motion/react';
import { CalendarCheck, History, LayoutList, CheckSquare, Mail, Search, Video, X, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { dayAndTime, inRange, relative, startOfDay } from '../lib/date';
import { isOpenItem, isOverdue } from '../lib/metrics';
import type { Activity, DateRange, LeadView } from '../types';
import { ActivityIcon, Avatar, Card, EmptyState, StatusChip } from './ui/primitives';

export interface EmailProgress {
  /** Leads in the layout. */
  total: number;
  /** Leads whose emails were requested (loaded, loading or failed). */
  tried: number;
  loading: number;
  failed: number;
}

interface Props {
  /** Leads of the selected layout (all dates; activities are filtered by their own date). */
  views: LeadView[];
  layoutName: string;
  range: DateRange;
  rangeLabel: string;
  now: number;
  onSelectLead: (leadId: string) => void;
  /** Emails are fetched per lead, in batches. */
  emailProgress?: EmailProgress;
  onLoadEmails?: () => void;
}

type Mode = 'upcoming' | 'recent';
type Kind = 'all' | 'task' | 'meeting' | 'email';
type Item = { a: Activity; v: LeadView };

const KINDS: { id: Kind; label: string; icon: LucideIcon }[] = [
  { id: 'all', label: 'All', icon: LayoutList },
  { id: 'task', label: 'Tasks', icon: CheckSquare },
  { id: 'meeting', label: 'Meetings', icon: Video },
  { id: 'email', label: 'Emails', icon: Mail },
];
const PAGE = 25;

export function ActivityFeed({ views, layoutName, range, rangeLabel, now, onSelectLead, emailProgress, onLoadEmails }: Props) {
  const [mode, setMode] = useState<Mode>('upcoming');
  const [kind, setKind] = useState<Kind>('all');
  const [limit, setLimit] = useState(PAGE);
  const [query, setQuery] = useState('');

  // Emails are past activity: load the first batch when "Recently done" is shown.
  const wantsEmails = mode === 'recent' && (kind === 'all' || kind === 'email');
  useEffect(() => {
    if (wantsEmails && emailProgress && emailProgress.tried === 0 && emailProgress.total > 0) onLoadEmails?.();
  }, [wantsEmails, emailProgress?.tried, emailProgress?.total]);

  // Items for the current mode (upcoming = open items, any date; recent = done in the range).
  const modeItems = useMemo(() => {
    const items: Item[] = [];
    for (const v of views) for (const a of [...v.tasks, ...v.meetings, ...v.emails]) items.push({ a, v });
    if (mode === 'upcoming')
      return items.filter((i) => isOpenItem(i.a)).sort((x, y) => Date.parse(x.a.at) - Date.parse(y.a.at));
    return items
      .filter((i) => !isOpenItem(i.a) && inRange(i.a.at, range, now))
      .sort((x, y) => Date.parse(y.a.at) - Date.parse(x.a.at));
  }, [views, mode, range, now]);

  // Search applies to every tab (All / Tasks / Meetings / Emails).
  const q = query.trim().toLowerCase();
  const searched = useMemo(() => (q ? modeItems.filter((i) => matches(i, q)) : modeItems), [modeItems, q]);

  const counts: Record<Kind, number> = {
    all: searched.length,
    task: searched.filter((i) => i.a.kind === 'task').length,
    meeting: searched.filter((i) => i.a.kind === 'meeting').length,
    email: searched.filter((i) => i.a.kind === 'email').length,
  };
  const emailsLoading = !!emailProgress?.loading;
  const moreEmailLeads = emailProgress ? emailProgress.total - emailProgress.tried : 0;
  const items = kind === 'all' ? searched : searched.filter((i) => i.a.kind === kind);
  const groups = group(items.slice(0, limit), mode, now);
  const overdue = mode === 'upcoming' ? items.filter((i) => isOverdue(i.a, now)).length : 0;

  return (
    <Card>
      <div className="px-5 pt-5 pb-4 border-b border-slate-100 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Tasks, meetings & emails · {layoutName}</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {mode === 'upcoming'
              ? overdue ? `${overdue} overdue · open items of any date` : 'Nothing overdue · open items of any date'
              : `Completed or cancelled · ${rangeLabel}`}
          </p>
        </div>
        <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 text-xs font-semibold min-w-[260px]">
          {(['upcoming', 'recent'] as Mode[]).map((m) => (
            <button
              key={m}
              onClick={() => { setMode(m); setLimit(PAGE); }}
              className={`relative py-1.5 px-3 rounded-lg transition-colors ${mode === m ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}
            >
              {mode === m && <motion.span layoutId="feed-mode" className="absolute inset-0 rounded-lg bg-white shadow-sm" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
              <span className="relative">{m === 'upcoming' ? 'Upcoming & overdue' : 'Recently done'}</span>
            </button>
          ))}
        </div>
      </div>

      {/* All / Tasks / Meetings */}
      <div className="flex flex-wrap gap-1 px-4 border-b border-slate-100" role="tablist" aria-label="Activity type">
        {KINDS.map((k) => {
          const Icon = k.icon;
          const active = kind === k.id;
          return (
            <button
              key={k.id}
              role="tab"
              aria-selected={active}
              onClick={() => {
                setKind(k.id);
                setLimit(PAGE);
                // Emails are never "upcoming".
                if (k.id === 'email') setMode('recent');
              }}
              className={`relative flex items-center gap-1.5 px-3 py-3 text-sm font-semibold transition-colors ${active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}
            >
              <Icon className="w-4 h-4" />
              {k.label}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${active ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-500'}`}>
                {counts[k.id]}
              </span>
              {active && <motion.span layoutId="feed-kind" className="absolute left-2 right-2 -bottom-px h-0.5 rounded-full bg-indigo-600" />}
            </button>
          );
        })}
        <div className="relative ml-auto self-center w-full sm:w-64 py-2 sm:py-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }}
            placeholder={`Search ${KINDS.find((k) => k.id === kind)!.label.toLowerCase()}…`}
            aria-label="Search activities"
            className="w-full rounded-lg bg-slate-50 ring-1 ring-slate-200 focus:ring-2 focus:ring-indigo-500 focus:bg-white outline-none pl-8 pr-7 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button onClick={() => { setQuery(''); setLimit(PAGE); }} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {wantsEmails && emailProgress && emailProgress.total > 0 && (
        <div className="mx-4 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-amber-50 ring-1 ring-amber-200 px-3 py-2 text-[11px] text-amber-800">
          <Mail className="w-3.5 h-3.5 shrink-0" />
          <span className="tabular-nums">
            {emailsLoading
              ? `Loading emails from Zoho… ${emailProgress.tried - emailProgress.loading}/${emailProgress.tried} leads`
              : `Emails loaded for the newest ${emailProgress.tried - emailProgress.failed} of ${emailProgress.total} leads`}
            {emailProgress.failed > 0 && ` · ${emailProgress.failed} failed`}
          </span>
          {emailsLoading && <span className="w-3 h-3 rounded-full border-2 border-amber-600 border-t-transparent animate-spin" />}
          {!emailsLoading && moreEmailLeads > 0 && (
            <button onClick={onLoadEmails} className="ml-auto font-semibold text-amber-900 hover:underline">
              Load emails for {Math.min(50, moreEmailLeads)} more leads
            </button>
          )}
        </div>
      )}

      <div className="px-3 py-2 min-h-[280px]">
        {items.length === 0 && q ? (
          <EmptyState icon={Search} title="No matches" hint={`Nothing matches "${query.trim()}".`} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={kind === 'email' ? Mail : mode === 'upcoming' ? CalendarCheck : History}
            title={kind === 'email' ? (emailsLoading ? 'Loading emails…' : 'No emails') : mode === 'upcoming' ? 'Nothing scheduled' : 'No completed activity'}
            hint={
              kind === 'email'
                ? `No emails in ${rangeLabel.toLowerCase()} for the leads loaded so far.`
                : mode === 'upcoming'
                  ? `No open ${kind === 'all' ? 'tasks or meetings' : kind === 'task' ? 'tasks' : 'meetings'} on ${layoutName}.`
                  : `Nothing was done in ${rangeLabel.toLowerCase()}.`
            }
          />
        ) : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={`${mode}-${kind}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              {groups.map(([heading, rows]) => (
                <div key={heading}>
                  <p className={`px-3 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wider ${heading === 'Overdue' ? 'text-rose-500' : 'text-slate-400'}`}>
                    {heading} <span className="font-semibold opacity-70">· {rows.length}</span>
                  </p>
                  {rows.map((i) => (
                    <FeedRow key={i.a.id} item={i} now={now} onClick={() => onSelectLead(i.v.lead.id)} />
                  ))}
                </div>
              ))}
            </motion.div>
          </AnimatePresence>
        )}
        {items.length > limit && (
          <button onClick={() => setLimit((l) => l + PAGE)} className="w-full py-3 mt-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800">
            Show more ({items.length - limit} left)
          </button>
        )}
      </div>
    </Card>
  );
}

function FeedRow({ item: { a, v }, now, onClick }: { item: Item; now: number; onClick: () => void }) {
  const late = isOverdue(a, now);
  const statusTone =
    a.status === 'Completed' || a.status === 'Replied' || a.status === 'Received'
      ? 'bg-emerald-50 text-emerald-700'
      : a.status === 'Cancelled' || a.status === 'Not sent'
        ? 'bg-slate-100 text-slate-500'
        : late || a.status === 'Bounced'
          ? 'bg-rose-50 text-rose-700'
          : 'bg-sky-50 text-sky-700';
  return (
    <button
      onClick={onClick}
      className="w-full text-left grid grid-cols-[auto_minmax(0,1fr)] md:grid-cols-[auto_minmax(0,1.6fr)_minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 rounded-xl px-3 py-2.5 hover:bg-slate-50 transition group"
    >
      <ActivityIcon kind={a.kind} overdue={late} />
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-slate-800 truncate group-hover:text-indigo-700">{a.subject}</p>
        <p className={`text-[11px] tabular-nums ${late ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
          {dayAndTime(a.at, now)}
          {late && ` · ${relative(a.at, now).replace(' ago', ' late')}`}
          {a.kind === 'meeting' && !late && ` · ${a.location}`}
          {a.kind === 'email' && (a.direction === 'received' ? (a.from ? ` · from ${a.from}` : '') : a.to ? ` · to ${a.to}` : '')}
        </p>
      </div>
      <div className="col-start-2 md:col-start-auto flex items-center gap-2 min-w-0">
        <Avatar name={v.lead.name} size="sm" />
        <span className="min-w-0">
          <span className="block text-xs font-medium text-slate-800 truncate">{v.lead.name}</span>
          <span className="block text-[11px] text-slate-500 truncate">{v.lead.company}</span>
        </span>
      </div>
      <div className="col-start-2 md:col-start-auto flex items-center gap-2 min-w-0">
        <StatusChip status={v.status} className="max-w-full" />
      </div>
      <span className={`col-start-2 md:col-start-auto justify-self-start md:justify-self-end text-[10px] font-semibold rounded-full px-2 py-0.5 whitespace-nowrap ${statusTone}`}>
        {late ? 'Overdue' : a.status}
      </span>
    </button>
  );
}

function matches({ a, v }: Item, q: string): boolean {
  const fields: (string | undefined)[] = [a.subject, a.status, v.lead.name, v.lead.company, v.lead.email, v.lead.phone, v.status?.label];
  if (a.kind === 'meeting') fields.push(a.location);
  if (a.kind === 'email') fields.push(a.from, a.to);
  return fields.some((f) => typeof f === 'string' && f.toLowerCase().includes(q));
}

function group(items: Item[], mode: Mode, now: number): [string, Item[]][] {
  const out = new Map<string, Item[]>();
  const today = startOfDay(now);
  for (const i of items) {
    const t = Date.parse(i.a.at);
    const day = startOfDay(t);
    let h: string;
    if (mode === 'upcoming' && t < now) h = 'Overdue';
    else if (day === today) h = 'Today';
    else if (day === today + 86_400_000) h = 'Tomorrow';
    else if (day === today - 86_400_000) h = 'Yesterday';
    else h = mode === 'upcoming' ? 'Later' : 'Earlier';
    const list = out.get(h);
    if (list) list.push(i);
    else out.set(h, [i]);
  }
  return [...out];
}
