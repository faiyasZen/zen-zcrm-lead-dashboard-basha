import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Search, SearchX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { countBy, pct } from '../lib/metrics';
import type { LayoutDef, LeadView, StatusDef } from '../types';
import { Card, CardHeader, EmptyState } from './ui/primitives';

interface Props {
  layout: LayoutDef;
  views: LeadView[];
  /** Exact counts from Zoho (All time). Falls back to counting the loaded leads. */
  exactCounts?: Record<string, number>;
  onOpen: (status: StatusDef, items: LeadView[]) => void;
}

type Sort = 'az' | 'count';
const COLLAPSED = 12;

export function StatusBoard({ layout, views, exactCounts, onOpen }: Props) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('az');
  const [hideEmpty, setHideEmpty] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const counts = useMemo(
    () => (exactCounts ? new Map(Object.entries(exactCounts)) : countBy(views, (v) => v.lead.status)),
    [views, exactCounts],
  );
  const total = exactCounts ? Object.values(exactCounts).reduce((a, b) => a + b, 0) : views.length;

  // Picklist values plus any value found on records but missing from the picklist.
  const statuses = useMemo(() => {
    const known = new Set(layout.statuses.map((s) => s.value));
    const extra: StatusDef[] = [
      ...views.filter((v) => !known.has(v.lead.status)).map((v) => v.status),
      ...Object.keys(exactCounts ?? {})
        .filter((k) => !known.has(k))
        .map((k): StatusDef => ({ value: k, label: k || 'No status', color: '#cbd5e1', outcome: 'open' })),
    ];
    const unique = [...layout.statuses, ...new Map(extra.map((s) => [s.value, s])).values()];
    const q = query.trim().toLowerCase();
    return unique
      .filter((s) => !q || s.label.toLowerCase().includes(q))
      .filter((s) => !hideEmpty || counts.get(s.value))
      .sort((a, b) =>
        sort === 'count'
          ? (counts.get(b.value) ?? 0) - (counts.get(a.value) ?? 0) || a.label.localeCompare(b.label)
          : a.label.localeCompare(b.label),
      );
  }, [layout, views, exactCounts, counts, query, sort, hideEmpty]);

  const searching = query.trim() !== '';
  const shown = expanded || searching ? statuses : statuses.slice(0, COLLAPSED);
  const hidden = statuses.length - shown.length;
  const max = Math.max(1, ...counts.values());

  return (
    <Card>
      <CardHeader
        title="Lead status"
        subtitle={`${layout.statuses.length} statuses on ${layout.name} · ${layout.statusField.replace('_', ' ')} field · click a count to see the leads`}
      />

      <div className="px-5 pb-3 flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a status…"
            className="w-full h-9 pl-9 pr-3 rounded-xl bg-slate-50 ring-1 ring-slate-200 text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:bg-white transition"
          />
        </label>
        <div className="flex p-0.5 rounded-lg bg-slate-100 text-xs font-medium">
          {(['az', 'count'] as Sort[]).map((s) => (
            <button
              key={s}
              onClick={() => setSort(s)}
              className={`px-2.5 py-1.5 rounded-md transition ${sort === s ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}
            >
              {s === 'az' ? 'A–Z' : 'Most leads'}
            </button>
          ))}
        </div>
        <button
          onClick={() => setHideEmpty((h) => !h)}
          className={`h-8 px-2.5 rounded-lg text-xs font-medium ring-1 transition ${
            hideEmpty ? 'bg-indigo-50 text-indigo-700 ring-indigo-200' : 'bg-white text-slate-600 ring-slate-200 hover:text-slate-900'
          }`}
        >
          Hide empty
        </button>
      </div>

      {statuses.length === 0 ? (
        <EmptyState icon={SearchX} title="No matching status" hint="Try a different search, or turn off “Hide empty”." />
      ) : (
        <motion.div layout className="px-5 pb-4 grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2.5">
          <AnimatePresence initial={false}>
            {shown.map((s) => {
              const n = counts.get(s.value) ?? 0;
              return (
                <motion.button
                  layout
                  key={s.value}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.2 }}
                  disabled={!n}
                  onClick={() => onOpen(s, views.filter((v) => v.lead.status === s.value))}
                  className="group relative text-left rounded-xl border border-slate-200/80 bg-white p-3 hover:border-slate-300 hover:shadow-md hover:shadow-slate-900/5 hover:-translate-y-0.5 transition-all disabled:opacity-55 disabled:hover:translate-y-0 disabled:hover:shadow-none disabled:cursor-default overflow-hidden"
                  title={`${s.label}: ${n} lead${n === 1 ? '' : 's'}`}
                >
                  <span className="absolute left-0 top-0 bottom-0 w-1" style={{ backgroundColor: s.color }} />
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-medium text-slate-600 leading-snug line-clamp-2 min-h-[2.5em]">{s.label}</p>
                    {s.outcome !== 'open' && (
                      <span className={`text-[9px] font-semibold uppercase tracking-wide rounded px-1 py-0.5 shrink-0 ${s.outcome === 'converted' ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-100 text-slate-500'}`}>
                        {s.outcome === 'converted' ? 'Won' : 'Closed'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-end justify-between mt-1.5">
                    <span className="text-2xl font-bold text-slate-900 tabular-nums group-hover:text-indigo-600 transition-colors">{n}</span>
                    <span className="text-[11px] text-slate-400 tabular-nums mb-1">{pct(n, total)}%</span>
                  </div>
                  <div className="h-1 rounded-full bg-slate-100 mt-2 overflow-hidden">
                    <motion.div
                      className="h-full rounded-full"
                      style={{ backgroundColor: s.color }}
                      initial={{ width: 0 }}
                      animate={{ width: `${(n / max) * 100}%` }}
                      transition={{ duration: 0.6 }}
                    />
                  </div>
                </motion.button>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}

      {!searching && statuses.length > COLLAPSED && (
        <div className="border-t border-slate-100">
          <button
            onClick={() => setExpanded((e) => !e)}
            className="w-full flex items-center justify-center gap-1.5 py-3 text-xs font-semibold text-indigo-600 hover:text-indigo-800 hover:bg-slate-50/80 rounded-b-2xl transition"
          >
            {expanded ? 'Show fewer statuses' : `Show ${hidden} more status${hidden === 1 ? '' : 'es'}`}
            <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
        </div>
      )}
    </Card>
  );
}
