import { AnimatePresence, motion } from 'motion/react';
import {
  AlarmClock,
  CalendarCheck,
  CheckSquare,
  Flag,
  LayoutList,
  ListTodo,
  Search,
  UserRound,
  Users,
  Video,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { dayAndTime, inRange, relative } from '../lib/date';
import { isOpenItem, isOverdue, NEEDS_FOLLOW_UP, pct } from '../lib/metrics';
import type { DateRange, LayoutDef, LeadView, MeetingActivity, TaskActivity } from '../types';
import { ActivityIcon, AnimatedNumber, Avatar, Card, EmptyState, LayoutBadge, layoutLook, StatusChip } from './ui/primitives';

interface Props {
  /** Every loaded lead, all layouts, all dates. */
  views: LeadView[];
  layouts: LayoutDef[];
  range: DateRange;
  rangeLabel: string;
  now: number;
  /** Escalated lead ids (all layouts). */
  escalatedIds: string[];
  onSelectLead: (leadId: string) => void;
  /** Opens the lead list modal for an owner KPI. */
  onOpenList: (title: string, subtitle: string, items: LeadView[], color?: string) => void;
}

type OpenActivity = TaskActivity | MeetingActivity;
type Item = { a: OpenActivity; v: LeadView; owner: string };
type Kind = 'all' | 'task' | 'meeting';

const NO_OWNER = 'Unassigned';
const PAGE = 30;

/** Zoho task priorities, most urgent first. Meetings have no priority and rank as Normal. */
const PRIORITY_RANK: Record<string, number> = { highest: 0, high: 1, normal: 2, low: 3, lowest: 4 };
const priorityRank = (a: OpenActivity) => (a.kind === 'task' ? (PRIORITY_RANK[a.priority.trim().toLowerCase()] ?? 2) : 2);
const PRIORITY_TONE = [
  'bg-rose-100 text-rose-700 ring-rose-600/20',
  'bg-orange-50 text-orange-700 ring-orange-600/20',
  'bg-slate-100 text-slate-600 ring-slate-500/15',
  'bg-sky-50 text-sky-700 ring-sky-600/15',
  'bg-slate-50 text-slate-500 ring-slate-400/15',
];

const KINDS: { id: Kind; label: string; icon: LucideIcon }[] = [
  { id: 'all', label: 'All', icon: LayoutList },
  { id: 'task', label: 'Tasks', icon: CheckSquare },
  { id: 'meeting', label: 'Meetings', icon: Video },
];

interface OwnerRow {
  owner: string;
  leads: LeadView[];
  open: LeadView[];
  converted: LeadView[];
  closed: LeadView[];
  needs: LeadView[];
  escalated: LeadView[];
  openActs: number;
  overdueActs: number;
  highActs: number;
}

export function OwnerScorecard({ views, layouts, range, rangeLabel, now, escalatedIds, onSelectLead, onOpenList }: Props) {
  const [layoutId, setLayoutId] = useState<string>('all');
  const [owner, setOwner] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const scoped = useMemo(() => (layoutId === 'all' ? views : views.filter((v) => v.layout.id === layoutId)), [views, layoutId]);
  const scopeLabel = layoutId === 'all' ? 'All layouts' : (layouts.find((l) => l.id === layoutId)?.name ?? '');

  // Every not-completed task and scheduled meeting (any date), owned by the activity owner.
  const openItems = useMemo(() => {
    const items: Item[] = [];
    for (const v of scoped)
      for (const a of [...v.tasks, ...v.meetings])
        if (isOpenItem(a)) items.push({ a, v, owner: a.owner || v.lead.owner || NO_OWNER });
    // Priority first, then the most overdue / soonest due.
    return items.sort((x, y) => priorityRank(x.a) - priorityRank(y.a) || Date.parse(x.a.at) - Date.parse(y.a.at));
  }, [scoped]);

  const rows = useMemo(() => {
    const escalated = new Set(escalatedIds);
    const map = new Map<string, OwnerRow>();
    const row = (name: string) => {
      let r = map.get(name);
      if (!r) {
        r = { owner: name, leads: [], open: [], converted: [], closed: [], needs: [], escalated: [], openActs: 0, overdueActs: 0, highActs: 0 };
        map.set(name, r);
      }
      return r;
    };
    // Lead KPIs follow the date range (lead created time), like the Lead Pulse view.
    for (const v of scoped) {
      if (!inRange(v.lead.createdAt, range, now)) continue;
      const r = row(v.lead.owner || NO_OWNER);
      r.leads.push(v);
      if (v.status.outcome === 'open') {
        r.open.push(v);
        if (NEEDS_FOLLOW_UP.includes(v.followUp)) r.needs.push(v);
        if (escalated.has(v.lead.id)) r.escalated.push(v);
      } else if (v.status.outcome === 'converted') r.converted.push(v);
      else r.closed.push(v);
    }
    // Open activities are of any date.
    for (const i of openItems) {
      const r = row(i.owner);
      r.openActs++;
      if (isOverdue(i.a, now)) r.overdueActs++;
      if (priorityRank(i.a) <= 1) r.highActs++;
    }
    return [...map.values()].sort((a, b) => b.openActs - a.openActs || b.leads.length - a.leads.length || a.owner.localeCompare(b.owner));
  }, [scoped, openItems, escalatedIds, range, now]);

  const totals = useMemo(
    () => ({
      owners: rows.filter((r) => r.owner !== NO_OWNER).length,
      leads: rows.reduce((n, r) => n + r.leads.length, 0),
      openActs: openItems.length,
      overdue: openItems.filter((i) => isOverdue(i.a, now)).length,
      high: openItems.filter((i) => priorityRank(i.a) <= 1).length,
    }),
    [rows, openItems, now],
  );

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () => openItems.filter((i) => (!owner || i.owner === owner) && (!q || matches(i, q))),
    [openItems, owner, q],
  );
  const counts: Record<Kind, number> = {
    all: filtered.length,
    task: filtered.filter((i) => i.a.kind === 'task').length,
    meeting: filtered.filter((i) => i.a.kind === 'meeting').length,
  };
  const items = kind === 'all' ? filtered : filtered.filter((i) => i.a.kind === kind);

  const pickOwner = (name: string | null) => {
    setOwner((o) => (o === name ? null : name));
    setLimit(PAGE);
  };
  const openList = (r: OwnerRow, title: string, items: LeadView[], color?: string) =>
    onOpenList(`${r.owner} · ${title}`, `${scopeLabel} · ${rangeLabel}`, items, color);

  const kpis: { label: string; value: number; sub: string; icon: LucideIcon; tone: string }[] = [
    { label: 'Lead owners', value: totals.owners, sub: `${totals.leads.toLocaleString()} leads · ${rangeLabel}`, icon: Users, tone: 'bg-slate-900 text-white' },
    { label: 'Open activities', value: totals.openActs, sub: 'Tasks & meetings not completed', icon: ListTodo, tone: 'bg-sky-50 text-sky-600' },
    { label: 'Overdue', value: totals.overdue, sub: `${pct(totals.overdue, totals.openActs)}% of open activities`, icon: AlarmClock, tone: 'bg-rose-50 text-rose-600' },
    { label: 'High priority', value: totals.high, sub: 'Highest & High tasks open', icon: Flag, tone: 'bg-orange-50 text-orange-600' },
  ];

  return (
    <div className="space-y-5 min-w-0">
      {/* Layout scope */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Layout">
        {[{ id: 'all', name: 'All layouts' }, ...layouts].map((l, i) => {
          const active = layoutId === l.id;
          return (
            <button
              key={l.id}
              role="tab"
              aria-selected={active}
              onClick={() => { setLayoutId(l.id); setOwner(null); setLimit(PAGE); }}
              className={`flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold ring-1 transition ${
                active ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:text-slate-900'
              }`}
            >
              {l.id === 'all' ? <LayoutList className="w-3.5 h-3.5" /> : <LayoutBadge look={layoutLook(l.name, i - 1)} active={active} size="sm" />}
              {l.name}
            </button>
          );
        })}
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpis.map((k, i) => {
          const Icon = k.icon;
          return (
            <motion.div
              key={k.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05, duration: 0.35 }}
              className="bg-white rounded-2xl border border-slate-200/70 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{k.label}</span>
                <span className={`w-8 h-8 rounded-lg grid place-items-center ${k.tone}`}>
                  <Icon className="w-4 h-4" />
                </span>
              </div>
              <AnimatedNumber value={k.value} className="block text-3xl font-bold text-slate-900 mt-2 tracking-tight" />
              <p className="text-[11px] text-slate-500 mt-1 truncate" title={k.sub}>{k.sub}</p>
            </motion.div>
          );
        })}
      </div>

      {/* Owner KPIs */}
      <Card>
        <div className="px-5 pt-5 pb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Lead owner KPIs · {scopeLabel}</h2>
            <p className="text-xs text-slate-500 mt-0.5">Lead counts follow {rangeLabel.toLowerCase()}; open activities are of any date. Click a number to see the leads, an owner to filter activities.</p>
          </div>
          {owner && (
            <button onClick={() => pickOwner(null)} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-1 text-[11px] font-semibold hover:bg-indigo-100">
              {owner} <X className="w-3 h-3" />
            </button>
          )}
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={UserRound} title="No lead owners" hint={`No leads or open activities on ${scopeLabel.toLowerCase()} for ${rangeLabel.toLowerCase()}.`} />
        ) : (
          <div className="overflow-x-auto pb-2">
            <table className="w-full text-xs min-w-[920px]">
              <thead>
                <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-y border-slate-100">
                  <th className="text-left font-bold px-5 py-2">Owner</th>
                  <Th>Leads</Th>
                  <Th>Open</Th>
                  <Th>Converted</Th>
                  <Th>Closed</Th>
                  <Th>Needs follow-up</Th>
                  <Th>Escalated</Th>
                  <Th>Open activities</Th>
                  <Th>Overdue</Th>
                  <Th>High priority</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const active = owner === r.owner;
                  const conv = pct(r.converted.length, r.leads.length);
                  return (
                    <tr key={r.owner} className={`border-b border-slate-50 transition ${active ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}`}>
                      <td className="px-5 py-2.5">
                        <button onClick={() => pickOwner(r.owner)} className="flex items-center gap-2.5 min-w-0 text-left group" title="Filter open activities by this owner">
                          <Avatar name={r.owner} size="sm" />
                          <span className={`font-semibold truncate group-hover:text-indigo-700 ${active ? 'text-indigo-700' : 'text-slate-800'}`}>{r.owner}</span>
                        </button>
                      </td>
                      <Num value={r.leads.length} onClick={() => openList(r, 'Leads', r.leads)} />
                      <Num value={r.open.length} onClick={() => openList(r, 'Open leads', r.open)} />
                      <Num value={r.converted.length} sub={r.leads.length ? `${conv}%` : undefined} tone="text-indigo-600" onClick={() => openList(r, 'Converted', r.converted, '#6366f1')} />
                      <Num value={r.closed.length} tone="text-slate-500" onClick={() => openList(r, 'Closed', r.closed, '#94a3b8')} />
                      <Num value={r.needs.length} tone="text-amber-600" onClick={() => openList(r, 'Needs follow-up', r.needs, '#f59e0b')} />
                      <Num value={r.escalated.length} tone="text-rose-600" onClick={() => openList(r, 'Escalated', r.escalated, '#e11d48')} />
                      <Num value={r.openActs} tone="text-sky-700" onClick={() => pickOwner(r.owner)} />
                      <Num value={r.overdueActs} tone="text-rose-600" onClick={() => pickOwner(r.owner)} />
                      <Num value={r.highActs} tone="text-orange-600" onClick={() => pickOwner(r.owner)} />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Open activities, priority first */}
      <Card>
        <div className="px-5 pt-5 pb-4 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">
            Open activities{owner ? ` · ${owner}` : ''} · {scopeLabel}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Not completed tasks & scheduled meetings of any date · sorted by priority, then due date</p>
        </div>
        <div className="flex flex-wrap gap-1 px-4 border-b border-slate-100" role="tablist" aria-label="Activity type">
          {KINDS.map((k) => {
            const Icon = k.icon;
            const active = kind === k.id;
            return (
              <button
                key={k.id}
                role="tab"
                aria-selected={active}
                onClick={() => { setKind(k.id); setLimit(PAGE); }}
                className={`relative flex items-center gap-1.5 px-3 py-3 text-sm font-semibold transition-colors ${active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}
              >
                <Icon className="w-4 h-4" />
                {k.label}
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${active ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-500'}`}>{counts[k.id]}</span>
                {active && <motion.span layoutId="owner-kind" className="absolute left-2 right-2 -bottom-px h-0.5 rounded-full bg-indigo-600" />}
              </button>
            );
          })}
          <div className="relative ml-auto self-center w-full sm:w-64 py-2 sm:py-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }}
              placeholder="Search activities, leads, owners…"
              aria-label="Search open activities"
              className="w-full rounded-lg bg-slate-50 ring-1 ring-slate-200 focus:ring-2 focus:ring-indigo-500 focus:bg-white outline-none pl-8 pr-7 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button onClick={() => { setQuery(''); setLimit(PAGE); }} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="px-3 py-2 min-h-[240px]">
          {items.length === 0 ? (
            <EmptyState
              icon={q ? Search : CalendarCheck}
              title={q ? 'No matches' : 'Nothing open'}
              hint={q ? `Nothing matches "${query.trim()}".` : `No open ${kind === 'all' ? 'tasks or meetings' : kind === 'task' ? 'tasks' : 'meetings'}${owner ? ` for ${owner}` : ''}.`}
            />
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={`${kind}-${owner ?? ''}-${layoutId}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                {items.slice(0, limit).map((i) => (
                  <ActivityRow key={i.a.id} item={i} now={now} onClick={() => onSelectLead(i.v.lead.id)} />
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
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th className="text-right font-bold px-3 py-2 whitespace-nowrap">{children}</th>;
}

function Num({ value, sub, tone = 'text-slate-900', onClick }: { value: number; sub?: string; tone?: string; onClick: () => void }) {
  return (
    <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
      <button onClick={onClick} disabled={!value} className={`font-bold rounded-md px-1.5 py-0.5 hover:bg-white hover:ring-1 hover:ring-slate-200 disabled:cursor-default disabled:hover:bg-transparent disabled:hover:ring-0 ${value ? tone : 'text-slate-300'}`}>
        {value.toLocaleString()}
      </button>
      {sub && <span className="ml-1 text-[10px] font-medium text-slate-400">{sub}</span>}
    </td>
  );
}

function ActivityRow({ item: { a, v, owner }, now, onClick }: { item: Item; now: number; onClick: () => void }) {
  const late = isOverdue(a, now);
  const rank = priorityRank(a);
  return (
    <button
      onClick={onClick}
      className="w-full text-left grid grid-cols-[auto_minmax(0,1fr)] md:grid-cols-[auto_minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 rounded-xl px-3 py-2.5 hover:bg-slate-50 transition group"
    >
      <ActivityIcon kind={a.kind} overdue={late} />
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-slate-800 truncate group-hover:text-indigo-700">{a.subject}</p>
        <p className={`text-[11px] tabular-nums ${late ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
          {dayAndTime(a.at, now)}
          {late && ` · ${relative(a.at, now).replace(' ago', ' late')}`}
          {a.kind === 'meeting' && !late && a.location && ` · ${a.location}`}
        </p>
      </div>
      <div className="col-start-2 md:col-start-auto flex items-center gap-2 min-w-0">
        <Avatar name={v.lead.name} size="sm" />
        <span className="min-w-0">
          <span className="block text-xs font-medium text-slate-800 truncate">{v.lead.name}</span>
          <span className="block text-[11px] text-slate-500 truncate">{v.lead.company}</span>
        </span>
      </div>
      <div className="col-start-2 md:col-start-auto flex items-center gap-1.5 min-w-0 text-xs text-slate-600">
        <UserRound className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <span className="truncate">{owner}</span>
      </div>
      <div className="col-start-2 md:col-start-auto flex items-center gap-2 min-w-0">
        <StatusChip status={v.status} className="max-w-full" />
      </div>
      <div className="col-start-2 md:col-start-auto justify-self-start md:justify-self-end flex items-center gap-1.5">
        {a.kind === 'task' && (
          <span className={`inline-flex items-center gap-1 text-[10px] font-semibold rounded-full px-2 py-0.5 ring-1 ring-inset whitespace-nowrap ${PRIORITY_TONE[rank]}`}>
            <Flag className="w-2.5 h-2.5" />
            {a.priority}
          </span>
        )}
        <span className={`text-[10px] font-semibold rounded-full px-2 py-0.5 whitespace-nowrap ${late ? 'bg-rose-50 text-rose-700' : 'bg-sky-50 text-sky-700'}`}>
          {late ? 'Overdue' : a.status}
        </span>
      </div>
    </button>
  );
}

function matches({ a, v, owner }: Item, q: string): boolean {
  const fields: (string | undefined)[] = [a.subject, a.status, owner, v.lead.name, v.lead.company, v.lead.email, v.lead.phone, v.status?.label];
  if (a.kind === 'task') fields.push(a.priority);
  else fields.push(a.location);
  return fields.some((f) => typeof f === 'string' && f.toLowerCase().includes(q));
}
