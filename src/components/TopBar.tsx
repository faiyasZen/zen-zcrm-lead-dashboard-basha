import { motion } from 'motion/react';
import { Activity, Eye, RefreshCw, UsersRound } from 'lucide-react';
import { DATE_RANGES } from '../lib/date';
import type { DateRange } from '../types';

interface Props {
  range: DateRange;
  onRangeChange: (r: DateRange) => void;
  onRefresh: () => void;
  refreshing: boolean;
  fetchedAt?: number;
  /** Top-level page: Lead Pulse or the Owner Scorecard. */
  page?: Page;
  onPageChange?: (p: Page) => void;
}

export type Page = 'pulse' | 'owners';

const PAGES: { id: Page; label: string; icon: typeof Activity }[] = [
  { id: 'pulse', label: 'Lead Pulse', icon: Activity },
  { id: 'owners', label: 'Tasks', icon: UsersRound },
];

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export function TopBar({ range, onRangeChange, onRefresh, refreshing, fetchedAt, page = 'pulse', onPageChange }: Props) {
  return (
    <header className="max-w-[1400px] mx-auto px-4 sm:px-6 pt-5 pb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
      <div className="flex items-center gap-3 min-w-0 mr-auto">
        <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white grid place-items-center shadow-lg shadow-indigo-600/25">
          <Activity className="w-5 h-5" />
        </span>
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-slate-900 tracking-tight leading-tight">Lead Pulse</h1>
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <Eye className="w-3 h-3" /> Read-only follow-up overview
            {fetchedAt && <span className="hidden sm:inline">· updated {timeFmt.format(fetchedAt)}</span>}
          </p>
        </div>
        {onPageChange && (
          <div className="ml-2 flex p-1 rounded-xl bg-white ring-1 ring-slate-200 shadow-sm" role="tablist" aria-label="Page">
            {PAGES.map((p) => {
              const Icon = p.icon;
              const active = p.id === page;
              return (
                <button
                  key={p.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => onPageChange(p.id)}
                  className={`relative flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${active ? 'text-white' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  {active && (
                    <motion.span
                      layoutId="page-pill"
                      className="absolute inset-0 rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    />
                  )}
                  <Icon className="relative w-3.5 h-3.5" />
                  <span className="relative whitespace-nowrap">{p.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <span className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 px-2.5 py-1 text-[11px] font-semibold">
          <span className="relative flex w-1.5 h-1.5"><span className="absolute inset-0 rounded-full bg-emerald-500 animate-ping opacity-60" /><span className="relative w-1.5 h-1.5 rounded-full bg-emerald-500" /></span>
          Live · Zoho CRM
        </span>

        <div className="relative flex p-1 rounded-xl bg-white ring-1 ring-slate-200 shadow-sm" role="tablist" aria-label="Date range">
          {DATE_RANGES.map((r) => {
            const active = r.id === range;
            return (
              <button
                key={r.id}
                role="tab"
                aria-selected={active}
                onClick={() => onRangeChange(r.id)}
                className={`relative px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${active ? 'text-white' : 'text-slate-600 hover:text-slate-900'}`}
                title={r.label}
              >
                {active && (
                  <motion.span
                    layoutId="range-pill"
                    className="absolute inset-0 rounded-lg bg-slate-900"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
                <span className="relative">{r.short}</span>
              </button>
            );
          })}
        </div>

        <button
          onClick={onRefresh}
          disabled={refreshing}
          className="w-9 h-9 rounded-xl bg-white ring-1 ring-slate-200 shadow-sm grid place-items-center text-slate-500 hover:text-slate-900 disabled:opacity-60 transition-colors"
          title="Refresh"
          aria-label="Refresh data"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </header>
  );
}
