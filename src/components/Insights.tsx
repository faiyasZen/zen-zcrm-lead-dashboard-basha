import { motion } from 'motion/react';
import { PartyPopper, ShieldCheck } from 'lucide-react';
import { useMemo } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { rangeStart, startOfDay } from '../lib/date';
import { closedReason, countBy, isTouch, pct } from '../lib/metrics';
import type { DateRange, FollowUpState, LeadView } from '../types';
import { Card, CardHeader, EmptyState, FOLLOW_UP_META } from './ui/primitives';

type Open = (title: string, subtitle: string, items: LeadView[]) => void;

/* ------------------------------------------------------------------ */
/* Why leads are not followed up                                       */
/* ------------------------------------------------------------------ */

const GAPS: FollowUpState[] = ['overdue', 'never', 'stale', 'no-next-step'];

export function FollowUpGaps({ views, onOpen }: { views: LeadView[]; onOpen: Open }) {
  const open = views.filter((v) => v.status.outcome === 'open');
  const counts = countBy(open, (v) => v.followUp);
  const needing = GAPS.reduce((s, g) => s + (counts.get(g) ?? 0), 0);

  return (
    <Card>
      <CardHeader
        title="Why leads aren't followed up"
        subtitle={open.length ? `${needing} of ${open.length} open leads need attention` : 'No open leads in this period'}
      />
      {needing === 0 ? (
        <EmptyState icon={ShieldCheck} title="Every open lead is on track" hint="Each one has a next step scheduled and nothing overdue." />
      ) : (
        <ul className="px-3 pb-3">
          {GAPS.map((g, i) => {
            const m = FOLLOW_UP_META[g];
            const Icon = m.icon;
            const n = counts.get(g) ?? 0;
            return (
              <li key={g}>
                <button
                  disabled={!n}
                  onClick={() => onOpen(m.label, m.hint, open.filter((v) => v.followUp === g))}
                  className="w-full flex items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-slate-50 transition disabled:opacity-50 disabled:hover:bg-transparent"
                >
                  <span className={`w-9 h-9 rounded-xl grid place-items-center ring-1 ring-inset shrink-0 ${m.badge}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-slate-800">{m.label}</span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums">{n}</span>
                    </span>
                    <span className="block text-[11px] text-slate-500 truncate">{m.hint}</span>
                    <span className="block h-1 rounded-full bg-slate-100 mt-1.5 overflow-hidden">
                      <motion.span
                        className={`block h-full rounded-full ${m.bar}`}
                        initial={{ width: 0 }}
                        animate={{ width: `${pct(n, open.length)}%` }}
                        transition={{ delay: i * 0.06, duration: 0.6 }}
                      />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Why leads did not convert                                           */
/* ------------------------------------------------------------------ */

export function ClosedReasons({ views, onOpen }: { views: LeadView[]; onOpen: Open }) {
  const closed = views.filter((v) => v.status.outcome === 'closed');
  const converted = views.filter((v) => v.status.outcome === 'converted').length;
  const reasons = [...countBy(closed, closedReason)].sort((a, b) => b[1] - a[1]);
  const stuck = [...countBy(views.filter((v) => v.status.outcome === 'open'), (v) => v.status.label)]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  return (
    <Card>
      <CardHeader
        title="Why leads didn't convert"
        subtitle={`${converted} converted · ${closed.length} closed · ${pct(converted, converted + closed.length)}% win rate`}
      />
      {closed.length === 0 ? (
        <EmptyState icon={PartyPopper} title="No closed leads" hint="Nothing was lost in this period." />
      ) : (
        <ul className="px-5 pb-2 space-y-2.5">
          {reasons.map(([reason, n], i) => (
            <li key={reason}>
              <button
                onClick={() => onOpen(reason, 'Closed without converting', closed.filter((v) => closedReason(v) === reason))}
                className="w-full text-left group"
              >
                <span className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-slate-700 group-hover:text-slate-900 truncate">{reason}</span>
                  <span className="font-semibold text-slate-900 tabular-nums">{n}</span>
                </span>
                <span className="block h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden">
                  <motion.span
                    className="block h-full rounded-full bg-gradient-to-r from-rose-400 to-orange-400"
                    initial={{ width: 0 }}
                    animate={{ width: `${pct(n, reasons[0][1])}%` }}
                    transition={{ delay: i * 0.05, duration: 0.6 }}
                  />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {stuck.length > 0 && (
        <div className="mx-5 mb-5 mt-3 rounded-xl bg-slate-50 p-3">
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">Most open leads are sitting in</p>
          <div className="flex flex-wrap gap-1.5">
            {stuck.map(([label, n]) => (
              <span key={label} className="inline-flex items-center gap-1.5 rounded-full bg-white ring-1 ring-slate-200 px-2.5 py-1 text-[11px] text-slate-700">
                {label} <b className="text-slate-900 tabular-nums">{n}</b>
              </span>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* New leads vs follow-ups over time                                   */
/* ------------------------------------------------------------------ */

const HOUR = 3_600_000;
const DAY = 86_400_000;

export function LeadFlowChart({
  rangeViews,
  layoutViews,
  range,
  now,
}: {
  /** Layout leads created in the range. */
  rangeViews: LeadView[];
  /** All layout leads (their activities are bucketed by activity date). */
  layoutViews: LeadView[];
  range: DateRange;
  now: number;
}) {
  const data = useMemo(() => {
    const step = range === 'today' ? 2 * HOUR : range === 'all' ? 7 * DAY : DAY;
    const earliest = Math.min(now, ...layoutViews.map((v) => Date.parse(v.lead.createdAt)));
    const start = rangeStart(range, now) ?? startOfDay(earliest);
    const buckets: { label: string; from: number; leads: number; followUps: number }[] = [];
    const fmt = new Intl.DateTimeFormat(undefined, range === 'today' ? { hour: 'numeric' } : { month: 'short', day: 'numeric' });
    for (let t = start; t <= now; t += step) buckets.push({ label: fmt.format(t), from: t, leads: 0, followUps: 0 });
    const idx = (t: number) => Math.min(buckets.length - 1, Math.floor((t - start) / step));

    for (const v of rangeViews) buckets[idx(Date.parse(v.lead.createdAt))].leads++;
    for (const v of layoutViews)
      for (const a of [...v.tasks, ...v.meetings, ...v.emails]) {
        const t = Date.parse(a.at);
        if (t >= start && isTouch(a, now)) buckets[idx(t)].followUps++;
      }
    return buckets;
  }, [rangeViews, layoutViews, range, now]);

  return (
    <Card>
      <CardHeader
        title="New leads vs follow-ups"
        subtitle="Leads created compared with completed tasks, meetings and emails"
        right={
          <div className="flex items-center gap-3 text-[11px] text-slate-500 shrink-0">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-indigo-500" /> New leads</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Follow-ups</span>
          </div>
        }
      />
      <div className="h-56 px-2 pb-3">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
            <defs>
              <linearGradient id="gLeads" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6366f1" stopOpacity={0.28} />
                <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gFollow" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity={0.22} />
                <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#f1f5f9" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#94a3b8' }} minTickGap={24} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#94a3b8' }} width={40} />
            <Tooltip
              cursor={{ stroke: '#cbd5e1', strokeDasharray: 4 }}
              contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', boxShadow: '0 8px 24px -8px rgba(15,23,42,.15)', fontSize: 12 }}
            />
            <Area type="monotone" dataKey="followUps" name="Follow-ups" stroke="#10b981" strokeWidth={2} fill="url(#gFollow)" />
            <Area type="monotone" dataKey="leads" name="New leads" stroke="#6366f1" strokeWidth={2} fill="url(#gLeads)" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
