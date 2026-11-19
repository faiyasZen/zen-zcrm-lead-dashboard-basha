import { AnimatePresence, motion } from 'motion/react';
import { CalendarClock, CloudOff, Info, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityFeed } from './components/ActivityFeed';
import { HealthCards } from './components/HealthCards';
import { ClosedReasons, FollowUpGaps, LeadFlowChart } from './components/Insights';
import { LayoutTabs } from './components/LayoutTabs';
import { LeadDrawer } from './components/LeadDrawer';
import { LeadsModal, type LeadListRequest } from './components/LeadsModal';
import { StatusBoard } from './components/StatusBoard';
import { TopBar } from './components/TopBar';
import { EmptyState } from './components/ui/primitives';
import { DATE_RANGES, inRange } from './lib/date';
import { canEscalate, isUnanswered, newestEmail } from './lib/escalation';
import { cachedNewestEmail, rememberNewestEmail } from './lib/escalationCache';
import { buildLeadViews, isOpenItem, isTouch } from './lib/metrics';
import { getLeadEmails, loadDashboardData, openLeadInZoho } from './services/dataSource';
import type { DashboardData, DateRange, EmailActivity, LeadView } from './types';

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
  const [progress, setProgress] = useState('Loading…');
  // Live mode: emails are fetched when a lead is opened.
  const [emails, setEmails] = useState<Record<string, EmailActivity[] | 'loading' | 'error'>>({});
  const [emailErrors, setEmailErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await loadDashboardData(setProgress));
      setEmails({});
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
      rememberNewestEmail(id, viewsRef.current.get(id)?.lead.lastActivityAt, newestEmail(list, Date.now()));
    } catch (err) {
      console.warn('[Zoho] emails failed', err);
      setEmailErrors((m) => ({ ...m, [id]: err instanceof Error ? err.message : String(err) }));
      setEmails((m) => ({ ...m, [id]: 'error' }));
    } finally {
      inFlight.current.delete(id);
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

  // Escalated: open leads (all layouts) whose newest email has no reply after 24 hours, or no email 24 hours after creation.
  // Their emails are checked in the background after the dashboard data, newest leads first.
  // Leads with no activity since their last check use the browser cache (no Zoho call).
  const emailsRef = useRef(emails);
  emailsRef.current = emails;
  const escalationLeads = useMemo(
    () => [...views.values()].filter(canEscalate).sort((a, b) => Date.parse(b.lead.createdAt) - Date.parse(a.lead.createdAt)),
    [views],
  );
  useEffect(() => {
    let alive = true;
    const queue = escalationLeads.map((v) => v.lead.id);
    const worker = async () => {
      while (alive && queue.length) {
        const id = queue.shift()!;
        // Skip leads already loaded (or loading) by the drawer or the activity feed, and unchanged cached ones.
        if (emailsRef.current[id] !== undefined) continue;
        if (cachedNewestEmail(id, viewsRef.current.get(id)?.lead.lastActivityAt, now) !== undefined) continue;
        await fetchEmails(id);
      }
    };
    void Promise.all(Array.from({ length: EMAIL_CONCURRENCY }, worker));
    return () => {
      alive = false;
    };
  }, [escalationLeads, fetchEmails, now]);
  const escalated = useMemo(() => {
    const leadIds: string[] = [];
    let checked = 0;
    for (const v of escalationLeads) {
      const e = emails[v.lead.id];
      // Emails loaded in this session win; otherwise the browser cache, if still valid.
      if (e === 'error') {
        checked++; // emails could not be loaded: unknown, so never escalated
        continue;
      }
      const newest = Array.isArray(e) ? newestEmail(e, now) : cachedNewestEmail(v.lead.id, v.lead.lastActivityAt, now);
      if (newest === undefined) continue; // not checked yet
      checked++;
      // No email at all: escalated once the lead itself is over 24 hours old.
      if (isUnanswered(newest, v.lead.createdAt, now)) leadIds.push(v.lead.id);
    }
    return { leadIds, count: leadIds.length, checked, total: escalationLeads.length };
  }, [escalationLeads, emails, now]);
  const openEscalated = () =>
    setList({
      title: 'Escalated',
      subtitle:
        escalated.checked < escalated.total
          ? `All layouts · no email / no reply in 24 hrs · checked ${escalated.checked} of ${escalated.total} leads so far`
          : 'All layouts · no email / no reply in 24 hrs',
      leadIds: escalated.leadIds,
      color: '#e11d48',
      byLayout: true,
    });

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
      <TopBar range={range} onRangeChange={setRange} onRefresh={load} refreshing={loading} fetchedAt={data?.fetchedAt} />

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

      <LeadsModal request={list} views={views} layouts={layouts} now={now} onClose={() => setList(null)} onSelectLead={setLeadId} />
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
