import { AnimatePresence, motion } from 'motion/react';
import { AlarmClock, CalendarClock, ChevronRight, Clock, Eye, History, Layers, Mail, Search, SearchX, StickyNote, X, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { dayAndTime, relative } from '../lib/date';
import { countBy, openWorkLabel, TOUCH_LABEL, type TouchPoint } from '../lib/metrics';
import { durationLabel, isStatusStuck, type StatusHistoryMap, type StatusSince } from '../lib/statusHistory';
import type { FollowUpState, LayoutDef, LeadView } from '../types';
import { CloseButton, Modal } from './ui/overlays';
import { Avatar, EmptyState, FOLLOW_UP_META, FollowUpBadge, LayoutBadge, layoutLook, StatusChip } from './ui/primitives';

export interface LeadListRequest {
  title: string;
  subtitle: string;
  leadIds: string[];
  /** Accent colour (e.g. the status colour). */
  color?: string;
  /** The list spans several layouts: show layout tabs and each lead's layout. */
  byLayout?: boolean;
}

/** A per-lead count, or where loading it stands. */
export type Count = number | 'loading' | 'error';

interface Props {
  request: LeadListRequest | null;
  views: Map<string, LeadView>;
  /** All layouts, in the dashboard's tab order (keeps the same colours/icons). */
  layouts: LayoutDef[];
  /** Last touch per lead: most recent of Modified_Time, newest email and newest note. */
  touches: Map<string, TouchPoint>;
  /** Newest Lead Status History change per lead (undefined while loading or unavailable). */
  statusSince?: StatusHistoryMap;
  /** Emails per lead; a lead missing here has not been checked yet. */
  emailCounts: Map<string, Count>;
  /** Notes per lead; a lead missing here has not been counted yet. */
  noteCounts: Map<string, Count>;
  /** Load the counts of shown rows that are not known yet. */
  onNeedCounts: (need: { emails: string[]; notes: string[] }) => void;
  now: number;
  onClose: () => void;
  onSelectLead: (id: string) => void;
}

type Sort = 'newest' | 'touch' | 'name';
const SORTS: { id: Sort; label: string }[] = [
  { id: 'newest', label: 'Newest' },
  { id: 'touch', label: 'Untouched longest' },
  { id: 'name', label: 'A–Z' },
];
const PAGE = 30;
const DEFAULT_ACCENT = '#6366f1';
/** Order of follow-up states in the summary strip. */
const STATE_ORDER: FollowUpState[] = ['overdue', 'never', 'stale', 'no-next-step', 'on-track', 'converted', 'closed'];
const GRID = 'md:grid-cols-[minmax(0,2.4fr)_minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,0.6fr)_minmax(0,0.6fr)_20px]';

export function LeadsModal({ request, views, layouts, touches, statusSince, emailCounts, noteCounts, onNeedCounts, now, onClose, onSelectLead }: Props) {
  const [query, setQuery] = useState('');
  const [layoutId, setLayoutId] = useState<string | 'all'>('all');
  const [state, setState] = useState<FollowUpState | 'all'>('all');
  const [sort, setSort] = useState<Sort>('newest');
  const [limit, setLimit] = useState(PAGE);

  // Fresh filters each time a new list opens.
  useEffect(() => {
    setQuery('');
    setLayoutId('all');
    setState('all');
    setLimit(PAGE);
  }, [request]);

  const items = useMemo(
    () => (request?.leadIds ?? []).map((id) => views.get(id)).filter((v): v is LeadView => !!v),
    [request, views],
  );
  // Layout tabs (multi-layout lists only): layouts that have leads in this list, in tab order.
  const byLayout = !!request?.byLayout;
  const layoutCounts = useMemo(() => countBy(items, (v) => v.layout.id), [items]);
  const layoutTabs = byLayout ? layouts.map((l, i) => ({ layout: l, look: layoutLook(l.name, i) })).filter((t) => layoutCounts.get(t.layout.id)) : [];
  const lookById = useMemo(() => new Map(layouts.map((l, i) => [l.id, layoutLook(l.name, i)])), [layouts]);
  const layoutItems = useMemo(() => (layoutId === 'all' ? items : items.filter((v) => v.layout.id === layoutId)), [items, layoutId]);
  const selectLayout = (id: string | 'all') => {
    setLayoutId(id);
    setState('all');
    setLimit(PAGE);
  };

  const stateCounts = useMemo(() => countBy(layoutItems, (v) => v.followUp), [layoutItems]);
  const states = STATE_ORDER.filter((s) => stateCounts.get(s));

  // Read by the sort without being a dependency: the order is set when the list, filters or sort change,
  // not each time an email / note time arrives (rows would jump, and pull in more rows to load).
  const touchesRef = useRef(touches);
  touchesRef.current = touches;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Untouched longest first: by last touch; a lead with none counts as untouched since it was created.
    const touch = (v: LeadView) => Date.parse(touchesRef.current.get(v.lead.id)?.at ?? v.lead.createdAt) || 0;
    return layoutItems
      .filter((v) => state === 'all' || v.followUp === state)
      .filter((v) => !q || [v.lead.name, v.lead.company, v.lead.email, v.lead.owner].some((s) => s.toLowerCase().includes(q)))
      .sort((a, b) =>
        sort === 'name'
          ? a.lead.name.localeCompare(b.lead.name)
          : sort === 'touch'
            ? touch(a) - touch(b)
            : Date.parse(b.lead.createdAt) - Date.parse(a.lead.createdAt),
      );
  }, [layoutItems, query, state, sort]);

  const accent = request?.color ?? DEFAULT_ACCENT;
  const shown = useMemo(() => rows.slice(0, limit), [rows, limit]);

  // Email & note counts of the shown rows: load the ones not known yet ("Load more" asks for the next page).
  useEffect(() => {
    if (!request) return;
    const missing = (counts: Map<string, Count>) => shown.map((v) => v.lead.id).filter((id) => counts.get(id) === undefined);
    const need = { emails: missing(emailCounts), notes: missing(noteCounts) };
    if (need.emails.length || need.notes.length) onNeedCounts(need);
  }, [request, shown, emailCounts, noteCounts, onNeedCounts]);

  return (
    <Modal open={!!request} onClose={onClose} label={request?.title ?? 'Leads'}>
      {request && (
        <>
          {/* Header */}
          <div className="relative shrink-0 border-b border-slate-200/70" style={{ background: `linear-gradient(180deg, ${accent}1f 0%, ${accent}08 70%, #ffffff 100%)` }}>
            <div className="px-5 sm:px-6 pt-5 pb-4 flex items-start gap-3.5">
              <span
                className="w-11 h-11 rounded-2xl grid place-items-center shrink-0 bg-white shadow-sm ring-1 ring-slate-900/5"
                style={{ color: accent }}
              >
                <Layers className="w-5 h-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-bold text-slate-900 leading-tight truncate">{request.title}</h2>
                  <span className="rounded-full bg-slate-900 text-white text-[11px] font-semibold px-2 py-0.5 tabular-nums">
                    {items.length.toLocaleString()}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1 truncate">{request.subtitle}</p>
              </div>
              <CloseButton onClick={onClose} />
            </div>

            {/* Layout tabs — which layout the leads belong to */}
            {layoutTabs.length > 0 && (
              <div className="px-5 sm:px-6 pb-3 flex gap-2 overflow-x-auto" role="tablist" aria-label="Layouts">
                <LayoutTab active={layoutId === 'all'} onClick={() => selectLayout('all')} label="All layouts" count={items.length} />
                {layoutTabs.map(({ layout, look }) => (
                  <LayoutTab
                    key={layout.id}
                    active={layoutId === layout.id}
                    onClick={() => selectLayout(layout.id)}
                    label={layout.name}
                    count={layoutCounts.get(layout.id)!}
                    badge={<LayoutBadge look={look} active={layoutId === layout.id} size="sm" />}
                  />
                ))}
              </div>
            )}

            {/* Follow-up summary — doubles as filter */}
            {states.length > 1 && (
              <div className="px-5 sm:px-6 pb-4 flex gap-2 overflow-x-auto">
                <SummaryTile active={state === 'all'} onClick={() => setState('all')} label="All leads" count={layoutItems.length} dot="bg-slate-400" />
                {states.map((s) => (
                  <SummaryTile
                    key={s}
                    active={state === s}
                    onClick={() => setState(state === s ? 'all' : s)}
                    label={FOLLOW_UP_META[s].label}
                    count={stateCounts.get(s)!}
                    dot={FOLLOW_UP_META[s].bar}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Toolbar */}
          <div className="shrink-0 px-5 sm:px-6 py-3 flex flex-wrap items-center gap-2.5 bg-white">
            <label className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name, company, email or owner"
                className="w-full h-10 pl-10 pr-9 rounded-xl bg-slate-50 border border-slate-200 text-sm placeholder:text-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10 focus:bg-white transition"
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </label>
            <div className="flex p-1 rounded-xl bg-slate-100 text-xs font-semibold" role="radiogroup" aria-label="Sort">
              {SORTS.map((s) => (
                <button
                  key={s.id}
                  role="radio"
                  aria-checked={sort === s.id}
                  onClick={() => setSort(s.id)}
                  className={`relative px-3 py-1.5 rounded-lg whitespace-nowrap transition-colors ${sort === s.id ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}
                >
                  {sort === s.id && <motion.span layoutId="leads-sort" className="absolute inset-0 rounded-lg bg-white shadow-sm" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                  <span className="relative">{s.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Column header */}
          <div className={`hidden md:grid ${GRID} gap-4 px-6 py-2 bg-slate-50 border-y border-slate-200/70 text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0`}>
            <span>Lead</span>
            <span>Status & follow-up</span>
            <span>Last touch</span>
            <span>Next step</span>
            <span>Email</span>
            <span>Notes</span>
            <span />
          </div>

          {/* Rows */}
          <div className="flex-1 overflow-y-auto bg-white">
            {rows.length === 0 ? (
              <EmptyState icon={SearchX} title="No leads match" hint="Clear the search or choose another filter." />
            ) : (
              <ul className="p-2 md:p-0 md:divide-y md:divide-slate-100">
                <AnimatePresence initial={false}>
                  {shown.map((v, i) => (
                    <motion.li
                      key={v.lead.id}
                      layout="position"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 12) * 0.015 } }}
                      exit={{ opacity: 0 }}
                    >
                      <Row v={v} now={now} touched={touches.get(v.lead.id)} since={statusSince?.[v.lead.id]}emailCount={emailCounts.get(v.lead.id)} noteCount={noteCounts.get(v.lead.id)} layoutLabel={byLayout && layoutId === 'all' ? { name: v.layout.name, look: lookById.get(v.layout.id) } : undefined} onClick={() => onSelectLead(v.lead.id)} />
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}
            {rows.length > limit && (
              <div className="p-4 flex justify-center">
                <button
                  onClick={() => setLimit((l) => l + PAGE)}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:shadow-sm transition"
                >
                  Load {Math.min(PAGE, rows.length - limit)} more
                </button>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="shrink-0 px-5 sm:px-6 py-2.5 border-t border-slate-200/70 bg-slate-50/80 flex items-center justify-between text-[11px] text-slate-500">
            <span className="tabular-nums">
              Showing <b className="text-slate-700">{shown.length.toLocaleString()}</b> of {rows.length.toLocaleString()}
              {rows.length !== items.length && <> (filtered from {items.length.toLocaleString()})</>}
            </span>
            <span className="flex items-center gap-1">
              <Eye className="w-3 h-3" /> Read-only · click a lead for its activity
            </span>
          </div>
        </>
      )}
    </Modal>
  );
}

function Row({
  v,
  now,
  touched,
  since,
  emailCount,
  noteCount,
  layoutLabel,
  onClick,
}: {
  v: LeadView;
  now: number;
  /** Most recent of Modified_Time, newest email and newest note. */
  touched?: TouchPoint;
  /** Newest Lead Status History change of this lead. */
  since?: StatusSince;
  /** undefined = not checked yet (it is being requested). */
  emailCount?: Count;
  noteCount?: Count;
  /** Shown when the list mixes layouts. */
  layoutLabel?: { name: string; look?: ReturnType<typeof layoutLook> };
  onClick: () => void;
}) {
  const overdue = v.overdue.length;
  const open = touched ? null : openWorkLabel(v);
  return (
    <button
      onClick={onClick}
      className={`group w-full text-left grid grid-cols-1 ${GRID} md:items-center gap-x-4 gap-y-2.5 px-4 md:px-6 py-3.5 rounded-xl md:rounded-none border border-slate-100 md:border-0 mb-2 md:mb-0 hover:bg-indigo-50/40 transition-colors`}
    >
      {/* Lead */}
      <span className="flex items-center gap-3 min-w-0">
        <Avatar name={v.lead.name} />
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-900 truncate group-hover:text-indigo-700 transition-colors">{v.lead.name}</span>
          <span className="block text-xs text-slate-500 truncate">
            {v.lead.company || '—'}
            {v.lead.owner && <span className="text-slate-400"> · {v.lead.owner}</span>}
          </span>
          {layoutLabel && (
            <span className={`inline-block mt-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold max-w-full truncate ${layoutLabel.look?.soft ?? 'bg-slate-100 text-slate-600'}`}>
              {layoutLabel.name}
            </span>
          )}
        </span>
      </span>

      {/* Status + health */}
      <span className="flex flex-wrap md:flex-col md:items-start gap-1.5 min-w-0">
        <StatusChip status={v.status} className="max-w-full" />
        <FollowUpBadge state={v.followUp} />
        {since && v.status.outcome === 'open' && <StatusAge since={since} status={v.status.label} now={now} />}
      </span>

      {/* Last touch */}
      <span className="flex items-start gap-1.5 text-xs min-w-0">
        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-px" />
        <span className="md:hidden text-slate-400">Last touch</span>
        {touched ? (
          <span className="min-w-0" title={`${TOUCH_LABEL[touched.kind]} · ${new Date(touched.at).toLocaleString()}`}>
            <span className="block text-slate-700 truncate leading-tight">{relative(touched.at, now)}</span>
            <span className="block text-[11px] text-slate-400 truncate mt-0.5">{TOUCH_LABEL[touched.kind]}</span>
          </span>
        ) : (
          <span className="min-w-0" title="No modification, email or note recorded for this lead">
            <span className="block text-slate-400 leading-tight">No activity yet</span>
            {open && (
              <span className={`block text-[11px] font-medium mt-0.5 truncate ${open.overdue ? 'text-rose-600' : 'text-slate-500'}`}>
                {open.text}
              </span>
            )}
          </span>
        )}
      </span>

      {/* Next step */}
      <span className="flex items-center gap-1.5 text-xs min-w-0">
        {overdue ? (
          <>
            <AlarmClock className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <span className="rounded-md bg-rose-50 text-rose-700 font-semibold px-1.5 py-0.5 truncate" title={v.overdue[0].subject}>
              {overdue} overdue
            </span>
          </>
        ) : v.nextStep ? (
          <>
            <CalendarClock className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="text-slate-700 truncate" title={v.nextStep.subject}>{dayAndTime(v.nextStep.at, now)}</span>
          </>
        ) : (
          <>
            <CalendarClock className="w-3.5 h-3.5 text-slate-300 shrink-0" />
            <span className="text-slate-400">Nothing scheduled</span>
          </>
        )}
      </span>

      <CountCell icon={Mail} label="Emails" count={emailCount} errorHint="Emails could not be loaded — open the lead to retry" />
      <CountCell icon={StickyNote} label="Notes" count={noteCount} errorHint="Notes could not be loaded — reload the dashboard to retry" />

      <ChevronRight className="hidden md:block w-4 h-4 text-slate-300 group-hover:text-indigo-500 group-hover:translate-x-0.5 transition" />
    </button>
  );
}

/** How long the lead has been in its status (Lead Status History); 24+ hours = no action taken. */
function StatusAge({ since, status, now }: { since: StatusSince; status: string; now: number }) {
  const stuck = isStatusStuck(since, now);
  const age = durationLabel(since.at, now);
  const title = `Last status change ${new Date(since.at).toLocaleString()}${since.by ? ` by ${since.by}` : ''}`;
  return (
    <span
      className={`inline-flex items-center gap-1 max-w-full rounded-md px-1.5 py-0.5 text-[11px] font-medium ${stuck ? 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200' : 'text-slate-500'}`}
      title={title}
    >
      <History className="w-3 h-3 shrink-0" />
      <span className="truncate">{stuck ? `${status} for ${age} · no action taken` : `In ${status} for ${age}`}</span>
    </span>
  );
}

/** A lead's email or note count: the number, "…" while loading, "—" when it could not be loaded. */
function CountCell({ icon: Icon, label, count, errorHint }: { icon: LucideIcon; label: string; count?: Count; errorHint: string }) {
  return (
    <span className="flex items-center gap-1.5 text-xs min-w-0">
      <Icon className={`w-3.5 h-3.5 shrink-0 ${typeof count === 'number' && count > 0 ? 'text-indigo-500' : 'text-slate-300'}`} />
      <span className="md:hidden text-slate-400">{label}</span>
      {typeof count === 'number' ? (
        <span className={`tabular-nums ${count ? 'font-semibold text-slate-700' : 'text-slate-400'}`}>{count.toLocaleString()}</span>
      ) : count === 'error' ? (
        <span className="text-slate-400" title={errorHint}>—</span>
      ) : (
        <span className="text-slate-400 animate-pulse" title={`Loading ${label.toLowerCase()}…`}>…</span>
      )}
    </span>
  );
}

function LayoutTab({ active, onClick, label, count, badge }: { active: boolean; onClick: () => void; label: string; count: number; badge?: React.ReactNode }) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`shrink-0 flex items-center gap-2 rounded-xl pl-2 pr-3 py-1.5 border text-sm font-semibold transition-all ${
        active ? 'bg-white border-slate-300 text-slate-900 shadow-md shadow-slate-900/5 ring-2 ring-rose-200' : 'bg-white/70 border-slate-200 text-slate-600 hover:bg-white hover:border-slate-300'
      } ${badge ? '' : 'pl-3'}`}
    >
      {badge}
      <span className="whitespace-nowrap">{label}</span>
      <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${active ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500'}`}>
        {count.toLocaleString()}
      </span>
    </button>
  );
}

function SummaryTile({ active, onClick, label, count, dot }: { active: boolean; onClick: () => void; label: string; count: number; dot: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 min-w-[108px] text-left rounded-xl px-3 py-2 border transition-all ${
        active
          ? 'bg-slate-900 border-slate-900 text-white shadow-md shadow-slate-900/10'
          : 'bg-white/80 border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-white'
      }`}
    >
      <span className={`flex items-center gap-1.5 text-[11px] font-medium ${active ? 'text-white/70' : 'text-slate-500'}`}>
        <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
        {label}
      </span>
      <span className="block text-lg font-bold tabular-nums leading-tight mt-0.5">{count.toLocaleString()}</span>
    </button>
  );
}
