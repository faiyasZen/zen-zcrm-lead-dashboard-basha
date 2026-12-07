import { AnimatePresence, motion } from 'motion/react';
import { CalendarClock, CloudOff, Info, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityFeed } from './components/ActivityFeed';
import { HealthCards } from './components/HealthCards';
import { ClosedReasons, FollowUpGaps, LeadFlowChart } from './components/Insights';
import { LayoutTabs } from './components/LayoutTabs';
import { LeadDrawer } from './components/LeadDrawer';
import { LeadsModal, type Count, type LeadListRequest } from './components/LeadsModal';
import { OwnerScorecard } from './components/OwnerScorecard';
import { StatusBoard } from './components/StatusBoard';
import { TopBar, type Page } from './components/TopBar';
import { EmptyState } from './components/ui/primitives';
import { DATE_RANGES, inRange } from './lib/date';
import { canEscalate, isEscalated, newestEmail, notModifiedRecently } from './lib/escalation';
import { cachedEmailCount, cachedNewestEmail, rememberNewestEmail } from './lib/escalationCache';
import { buildLeadViews, isOpenItem, isTouch, latestTouch, type TouchPoint } from './lib/metrics';
import { cachedNoteCount, cachedNotes, rememberNotes } from './lib/noteCache';
import { isStatusStuck, type StatusHistoryMap } from './lib/statusHistory';
import { getLeadEmails, getLeadNotes, getLeadStatusHistory, loadDashboardData, openLeadInZoho } from './services/dataSource';
import type { DashboardData, DateRange, EmailActivity, LeadView, NoteSummary } from './types';

/** Leads whose emails the activity feed loads per click (one Deluge call each). */
const EMAIL_BATCH = 50;
const EMAIL_CONCURRENCY = 4;

export default function App() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<DateRange>('all');
  const [layoutId, setLayoutId] = useState('');
  const [list, setList] = useState<LeadListRequest | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  // Kept when switching layouts.
  const [view, setView] = useState<View>('leads');
  // Top-level page: Lead Pulse (default) or Owner Scorecard.
  const [page, setPage] = useState<Page>('pulse');
  const [progress, setProgress] = useState('Loading…');
  // Live mode: emails are fetched when a lead is opened.
  const [emails, setEmails] = useState<Record<string, EmailActivity[] | 'loading' | 'error'>>({});
  const [emailErrors, setEmailErrors] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, NoteSummary | 'loading' | 'error'>>({});
  // Newest Lead Status History change per open lead (loaded in the background after the leads).
  const [statusHistory, setStatusHistory] = useState<StatusHistoryMap | 'loading' | 'error'>('loading');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await loadDashboardData(setProgress));
      setEmails({});
      setNotes({});
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load lead data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const now = data?.fetchedAt ?? 0;
  const layouts = useMemo(() => (data ? [...data.layouts].sort((a, b) => a.name.localeCompare(b.name)) : []), [data]);
  const layout = layouts.find((l) => l.id === layoutId) ?? layouts[0];
  const views = useMemo(() => (data ? buildLeadViews(data, data.fetchedAt) : new Map<string, LeadView>()), [data]);
  const rangeViews = useMemo(() => [...views.values()].filter((v) => inRange(v.lead.createdAt, range, now)), [views, range, now]);
  const layoutAll = useMemo(() => [...views.values()].filter((v) => v.layout.id === layout?.id), [views, layout]);
  const layoutViews = useMemo(() => rangeViews.filter((v) => v.layout.id === layout?.id), [rangeViews, layout]);
  const allViews = useMemo(() => [...views.values()], [views]);
  const rangeLabel = DATE_RANGES.find((r) => r.id === range)!.label;
  const openActivityCount = useMemo(
    () => layoutAll.reduce((n, v) => n + [...v.tasks, ...v.meetings].filter(isOpenItem).length, 0),
    [layoutAll],
  );

  const stats = data && layout ? data.layoutStats[layout.id] : undefined;
  // Zoho's exact counts apply to 'All time'; date ranges are counted from the loaded leads.
  const exact = range === 'all' ? stats : undefined;
  const layoutTotals = useMemo(
    () => (data && range === 'all' ? Object.fromEntries(Object.entries(data.layoutStats).map(([id, s]) => [id, s.total])) : undefined),
    [data, range],
  );

  const viewsRef = useRef(views);
  viewsRef.current = views;

  // One Deluge call per lead; results are cached for the drawer and the activity feed.
  const inFlight = useRef(new Set<string>());
  const fetchEmails = useCallback(async (id: string) => {
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);
    setEmails((m) => ({ ...m, [id]: 'loading' }));
    try {
      const list = await getLeadEmails(id);
      setEmails((m) => ({ ...m, [id]: list }));
      // Remembered in the browser so the next reload doesn't ask Zoho again for this lead.
      rememberNewestEmail(id, viewsRef.current.get(id)?.lead.lastActivityAt, newestEmail(list, Date.now()), list.length);
    } catch (err) {
      console.warn('[Zoho] emails failed', err);
      setEmailErrors((m) => ({ ...m, [id]: err instanceof Error ? err.message : String(err) }));
      setEmails((m) => ({ ...m, [id]: 'error' }));
    } finally {
      inFlight.current.delete(id);
    }
  }, []);

  // Notes (count + newest added time), for escalation and the rows of an open lead list; cached in the browser like emails.
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const notesInFlight = useRef(new Set<string>());
  const fetchNotes = useCallback(async (id: string) => {
    if (notesInFlight.current.has(id)) return;
    notesInFlight.current.add(id);
    setNotes((m) => ({ ...m, [id]: 'loading' }));
    try {
      const summary = await getLeadNotes(id);
      setNotes((m) => ({ ...m, [id]: summary }));
      rememberNotes(id, viewsRef.current.get(id)?.lead.lastActivityAt, summary);
    } catch (err) {
      console.warn('[Zoho] notes failed', err);
      setNotes((m) => ({ ...m, [id]: 'error' }));
    } finally {
      notesInFlight.current.delete(id);
    }
  }, []);

  useEffect(() => {
    // A failed load is retried when the lead is opened again.
    if (!leadId || (emails[leadId] && emails[leadId] !== 'error')) return;
    void fetchEmails(leadId);
  }, [leadId]);

  // Activity feed: emails of the layout's leads, newest leads first, in batches.
  const feedViews = useMemo(
    () => layoutAll.map((v) => (Array.isArray(emails[v.lead.id]) ? { ...v, emails: emails[v.lead.id] as EmailActivity[] } : v)),
    [layoutAll, emails],
  );
  const emailProgress = useMemo(() => {
    let tried = 0;
    let loading = 0;
    let failed = 0;
    for (const v of layoutAll) {
      const e = emails[v.lead.id];
      if (e === undefined) continue;
      tried++;
      if (e === 'loading') loading++;
      else if (e === 'error') failed++;
    }
    return { total: layoutAll.length, tried, loading, failed };
  }, [layoutAll, emails]);
  const loadFeedEmails = useCallback(() => {
    const queue = [...layoutAll]
      .filter((v) => emails[v.lead.id] === undefined)
      .sort((a, b) => Date.parse(b.lead.createdAt) - Date.parse(a.lead.createdAt))
      .slice(0, EMAIL_BATCH)
      .map((v) => v.lead.id);
    const worker = async () => {
      while (queue.length) await fetchEmails(queue.shift()!);
    };
    void Promise.all(Array.from({ length: EMAIL_CONCURRENCY }, worker));
  }, [layoutAll, emails, fetchEmails]);

  const emailsRef = useRef(emails);
  emailsRef.current = emails;

  // Escalated: open leads (all layouts) where the lead's Modified_Time, newest email and newest note are all 24+ hours old.
  // Only leads not modified in 24 hours can escalate, so only their emails & notes are checked: in the background,
  // newest leads first. Leads with no activity since their last check use the browser cache (no Zoho call).
  const openLeadCount = useMemo(() => [...views.values()].filter(canEscalate).length, [views]);
  const escalationLeads = useMemo(
    () =>
      [...views.values()]
        .filter((v) => canEscalate(v) && notModifiedRecently(v, now))
        .sort((a, b) => Date.parse(b.lead.createdAt) - Date.parse(a.lead.createdAt)),
    [views, now],
  );
  useEffect(() => {
    let alive = true;
    const queue = escalationLeads.map((v) => v.lead.id);
    const worker = async () => {
      while (alive && queue.length) {
        const id = queue.shift()!;
        const activity = viewsRef.current.get(id)?.lead.lastActivityAt;
        // Skip what is already loaded (or loading) by the drawer, feed or a lead list, and unchanged cached data.
        const needEmails = emailsRef.current[id] === undefined && cachedNewestEmail(id, activity, now) === undefined;
        const needNotes = notesRef.current[id] === undefined && cachedNotes(id, activity, now) === undefined;
        await Promise.all([needEmails && fetchEmails(id), needNotes && fetchNotes(id)]);
      }
    };
    void Promise.all(Array.from({ length: EMAIL_CONCURRENCY }, worker));
    return () => {
      alive = false;
    };
  }, [escalationLeads, fetchEmails, fetchNotes, now]);
  // Lead Status History of open leads: one bulk read per dashboard load.
  useEffect(() => {
    if (!views.size) return;
    let alive = true;
    setStatusHistory('loading');
    const ids = [...views.values()].filter(canEscalate).map((v) => v.lead.id);
    getLeadStatusHistory(ids)
      .then((map) => alive && setStatusHistory(map))
      .catch((err) => {
        console.warn('[Zoho] Lead Status History failed', err);
        if (alive) setStatusHistory('error');
      });
    return () => {
      alive = false;
    };
  }, [views]);
  const statusSince = typeof statusHistory === 'object' ? statusHistory : undefined;

  const escalated = useMemo(() => {
    const leadIds: string[] = [];
    let checked = 0;
    for (const v of escalationLeads) {
      const e = emails[v.lead.id];
      const n = notes[v.lead.id];
      if (e === 'error' || n === 'error') {
        checked++; // emails or notes could not be loaded: unknown, so never escalated
        continue;
      }
      // Data loaded in this session wins; otherwise the browser cache, if still valid.
      const email = Array.isArray(e) ? newestEmail(e, now) : cachedNewestEmail(v.lead.id, v.lead.lastActivityAt, now);
      const note = typeof n === 'object' ? n : cachedNotes(v.lead.id, v.lead.lastActivityAt, now);
      if (email === undefined || note === undefined) continue; // not checked yet
      checked++;
      if (isEscalated(v, email, note.newestAt, now)) leadIds.push(v.lead.id);
    }
    // Also escalated: open leads whose newest Lead Status History change is 24+ hours old (status not moved).
    if (statusSince) {
      const have = new Set(leadIds);
      const stuck = [...views.values()]
        .filter((v) => !have.has(v.lead.id) && canEscalate(v) && isStatusStuck(statusSince[v.lead.id], now))
        .sort((a, b) => Date.parse(b.lead.createdAt) - Date.parse(a.lead.createdAt));
      for (const v of stuck) leadIds.push(v.lead.id);
    }
    return { leadIds, count: leadIds.length, checked, toCheck: escalationLeads.length, open: openLeadCount };
  }, [escalationLeads, emails, notes, now, openLeadCount, statusSince, views]);
  const openEscalated = () =>
    setList({
      title: 'Escalated',
      subtitle:
        `All layouts · no update, email or note in 24 hrs, or status unchanged 24+ hrs` +
        (escalated.checked < escalated.toCheck ? ` · checked ${escalated.checked} of ${escalated.toCheck} leads so far` : '') +
        (statusHistory === 'loading' ? ' · loading status history…' : statusHistory === 'error' ? ' · status history unavailable' : ''),
      leadIds: escalated.leadIds,
      color: '#e11d48',
      byLayout: true,
    });

  // Last touch per lead of the open list: most recent of Modified_Time, newest email and newest note
  // (emails & notes loaded this session, else the browser cache; not known yet = left out until loaded).
  const listTouches = useMemo(() => {
    const touches = new Map<string, TouchPoint>();
    for (const id of list?.leadIds ?? []) {
      const v = views.get(id);
      if (!v) continue;
      const activity = v.lead.lastActivityAt;
      const e = emails[id];
      const email = Array.isArray(e) ? newestEmail(e, now) : cachedNewestEmail(id, activity, now);
      const n = notes[id];
      const note = typeof n === 'object' ? n : cachedNotes(id, activity, now);
      const touch = latestTouch(v, email?.at, note?.newestAt);
      if (touch) touches.set(id, touch);
    }
    return touches;
  }, [list, views, emails, notes, now]);

  // Email count per lead of the open list: emails loaded this session, else the browser cache. Missing = not checked.
  const listEmailCounts = useMemo(() => {
    const counts = new Map<string, Count>();
    for (const id of list?.leadIds ?? []) {
      const e = emails[id];
      if (Array.isArray(e)) counts.set(id, e.length);
      else if (e === 'loading' || e === 'error') counts.set(id, e);
      else {
        const cached = cachedEmailCount(id, views.get(id)?.lead.lastActivityAt, now);
        if (cached !== undefined) counts.set(id, cached);
      }
    }
    return counts;
  }, [list, emails, views, now]);
  // Note count per lead of the open list: counted this session, else the browser cache. Missing = not counted.
  const listNoteCounts = useMemo(() => {
    const counts = new Map<string, Count>();
    for (const id of list?.leadIds ?? []) {
      const n = notes[id];
      const count = typeof n === 'object' ? n.count : (n ?? cachedNoteCount(id, views.get(id)?.lead.lastActivityAt, now));
      if (count !== undefined) counts.set(id, count);
    }
    return counts;
  }, [list, notes, views, now]);
  // The list asks for the rows it shows whose counts are unknown (one Zoho call each, a few at a time).
  const requestedCounts = useRef(new Set<string>());
  const loadCountsFor = useCallback(
    (need: { emails: string[]; notes: string[] }) => {
      const queue = [
        ...need.emails.filter((id) => emailsRef.current[id] === undefined).map((id) => ({ key: `email:${id}`, run: () => fetchEmails(id) })),
        ...need.notes.filter((id) => notesRef.current[id] === undefined).map((id) => ({ key: `note:${id}`, run: () => fetchNotes(id) })),
      ].filter((job) => !requestedCounts.current.has(job.key));
      if (!queue.length) return;
      for (const job of queue) requestedCounts.current.add(job.key);
      const worker = async () => {
        while (queue.length) {
          const job = queue.shift()!;
          try {
            await job.run();
          } finally {
            requestedCounts.current.delete(job.key);
          }
        }
      };
      void Promise.all(Array.from({ length: Math.min(EMAIL_CONCURRENCY, queue.length) }, worker));
    },
    [fetchEmails, fetchNotes],
  );

  const drawerView = useMemo(() => {
    const base = leadId ? views.get(leadId) : undefined;
    if (!base) return null;
    const e = emails[base.lead.id];
    if (!Array.isArray(e)) return base;
    // A sent/received email newer than the last task or meeting becomes the last touch.
    const lastEmail = e.find((m) => isTouch(m, now));
    const newer = lastEmail && (!base.lastTouch || Date.parse(lastEmail.at) > Date.parse(base.lastTouch.at));
    return { ...base, emails: e, ...(newer ? { lastTouch: lastEmail } : {}) };
  }, [leadId, views, emails, now]);
  const emailState = leadId && typeof emails[leadId] === 'string' ? (emails[leadId] as 'loading' | 'error') : undefined;

  const openList = (title: string, subtitle: string, items: LeadView[], color?: string) =>
    setList({ title, subtitle: `${layout.name} · ${subtitle}`, leadIds: items.map((v) => v.lead.id), color });

  // Esc closes the top-most overlay first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (leadId) setLeadId(null);
      else if (list) setList(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [leadId, list]);

  return (
    <div className="min-h-screen">
      <TopBar range={range} onRangeChange={setRange} onRefresh={load} refreshing={loading} fetchedAt={data?.fetchedAt} page={page} onPageChange={setPage} />

      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 pb-10">
        {error ? (
          <div className="bg-white rounded-2xl border border-slate-200 mt-4">
            <EmptyState icon={CloudOff} title="Couldn't load leads" hint={error} />
            <div className="pb-8 text-center">
              <button onClick={load} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold">Try again</button>
            </div>
          </div>
        ) : !data || !layout ? (
          <Skeleton message={progress} />
        ) : page === 'owners' ? (
          <OwnerScorecard
            views={allViews}
            layouts={layouts}
            range={range}
            rangeLabel={rangeLabel}
            now={now}
            escalatedIds={escalated.leadIds}
            onSelectLead={setLeadId}
            onOpenList={(title, subtitle, items, color) => setList({ title, subtitle, leadIds: items.map((v) => v.lead.id), color, byLayout: true })}
          />
        ) : (
          <>
            <LayoutTabs
              layouts={layouts}
              selectedId={layout.id}
              onSelect={setLayoutId}
              views={rangeViews}
              totals={layoutTotals}
              escalated={escalated}
              onOpenEscalated={openEscalated}
            />

            <ViewTabs
              view={view}
              onChange={setView}
              leadCount={exact?.total ?? layoutViews.length}
              activityCount={openActivityCount}
            />

            {stats && stats.loaded < stats.total && (
              <div className="mb-4 flex items-start gap-2 rounded-xl bg-sky-50 ring-1 ring-sky-200 px-3.5 py-2.5 text-xs text-sky-800">
                <Info className="w-4 h-4 shrink-0 mt-px" />
                <span>
                  {layout.name} has <b>{stats.total.toLocaleString()}</b> leads. Totals and status counts for <i>All time</i> are exact from Zoho;
                  lead lists, follow-up health and activities use the newest <b>{stats.loaded.toLocaleString()}</b>.
                </span>
              </div>
            )}

            <AnimatePresence mode="wait">
              {view === 'leads' ? (
                <motion.div
                  key={`leads-${layout.id}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25 }}
                  className="space-y-5 min-w-0"
                >
                  <HealthCards views={layoutViews} total={exact?.total} rangeLabel={rangeLabel} onOpen={(t, s, items) => openList(t, s, items)} />
                  <StatusBoard
                    layout={layout}
                    views={layoutViews}
                    exactCounts={exact?.counts ?? undefined}
                    onOpen={(s, items) => openList(s.label, rangeLabel, items, s.color)}
                  />
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <FollowUpGaps views={layoutViews} onOpen={(t, s, items) => openList(t, s, items)} />
                    <ClosedReasons views={layoutViews} onOpen={(t, s, items) => openList(t, s, items, '#f43f5e')} />
                  </div>
                  <LeadFlowChart rangeViews={layoutViews} layoutViews={layoutAll} range={range} now={now} />
                </motion.div>
              ) : (
                <motion.div
                  key={`activity-${layout.id}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25 }}
                >
                  <ActivityFeed
                    views={feedViews}
                    emailProgress={emailProgress}
                    onLoadEmails={loadFeedEmails}
                    layoutName={layout.name}
                    range={range}
                    rangeLabel={rangeLabel}
                    now={now}
                    onSelectLead={setLeadId}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </main>

      <LeadsModal request={list} views={views} layouts={layouts} touches={listTouches} statusSince={statusSince} emailCounts={listEmailCounts} noteCounts={listNoteCounts} onNeedCounts={loadCountsFor} now={now} onClose={() => setList(null)} onSelectLead={setLeadId} />
      <LeadDrawer
        view={drawerView}
        now={now}
        emailState={emailState}
        emailError={leadId ? emailErrors[leadId] : undefined}
        onOpenInZoho={openLeadInZoho}
        onClose={() => setLeadId(null)}
      />
    </div>
  );
}

type View = 'leads' | 'activities';

function ViewTabs({ view, onChange, leadCount, activityCount }: { view: View; onChange: (v: View) => void; leadCount: number; activityCount: number }) {
  const tabs: { id: View; label: string; icon: typeof Users; count: number; hint: string }[] = [
    { id: 'leads', label: 'Leads', icon: Users, count: leadCount, hint: 'leads' },
    { id: 'activities', label: 'Activities', icon: CalendarClock, count: activityCount, hint: 'open tasks & meetings' },
  ];
  return (
    <div className="mt-5 mb-5 flex" role="tablist" aria-label="Dashboard view">
      <div className="inline-flex p-1 rounded-2xl bg-white ring-1 ring-slate-200 shadow-sm">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = view === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
              onClick={() => onChange(t.id)}
              title={`${t.count} ${t.hint}`}
              className={`relative flex items-center gap-2 px-4 sm:px-5 py-2 rounded-xl text-sm font-semibold transition-colors ${active ? 'text-white' : 'text-slate-600 hover:text-slate-900'}`}
            >
              {active && (
                <motion.span layoutId="view-tab" className="absolute inset-0 rounded-xl bg-slate-900" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
              )}
              <Icon className="relative w-4 h-4" />
              <span className="relative">{t.label}</span>
              <span className={`relative rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-500'}`}>
                {t.count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Skeleton({ message }: { message: string }) {
  const block = 'bg-white/70 rounded-2xl animate-pulse';
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading">
      <p className="text-xs font-medium text-slate-500 flex items-center gap-2">
        <span className="w-3.5 h-3.5 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
        {message}
      </p>
      <div className="flex gap-3">{[0, 1, 2].map((i) => <div key={i} className={`${block} h-[76px] flex-1`} />)}</div>
      <div className={`${block} h-11 w-64`} />
      <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-5 gap-3">{[0, 1, 2, 3, 4].map((i) => <div key={i} className={`${block} h-32`} />)}</div>
      <div className={`${block} h-80`} />
    </div>
  );
}
