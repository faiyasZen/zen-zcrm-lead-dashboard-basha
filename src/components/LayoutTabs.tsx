import { motion } from 'motion/react';
import { Siren } from 'lucide-react';
import { pct } from '../lib/metrics';
import type { LayoutDef, LeadView } from '../types';
import { AnimatedNumber, LayoutBadge, layoutLook } from './ui/primitives';

interface Props {
  layouts: LayoutDef[];
  selectedId: string;
  onSelect: (id: string) => void;
  /** Leads in the current date range, all layouts. */
  views: LeadView[];
  /** Exact lead totals per layout id (All time). */
  totals?: Record<string, number>;
  /** Escalated leads (all layouts): open leads with no modification, email or note in 24 hours. */
  escalated?: EscalatedSummary;
  onOpenEscalated?: () => void;
}

export interface EscalatedSummary {
  /** Escalated leads found so far. */
  count: number;
  /** Leads not modified in 24 hours whose emails & notes have been checked / are to be checked. */
  checked: number;
  toCheck: number;
  /** Open leads (the ones that can escalate). */
  open: number;
}

export function LayoutTabs({ layouts, selectedId, onSelect, views, totals, escalated, onOpenEscalated }: Props) {
  return (
    <nav className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1 snap-x" role="tablist" aria-label="Lead layouts">
      {layouts.map((layout, i) => {
        const look = layoutLook(layout.name, i);
        const mine = views.filter((v) => v.layout.id === layout.id);
        const converted = mine.filter((v) => v.status.outcome === 'converted').length;
        const active = layout.id === selectedId;
        return (
          <button
            key={layout.id}
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(layout.id)}
            className={`group relative snap-start shrink-0 min-w-[200px] flex-1 text-left rounded-2xl p-4 transition-all ${
              active ? 'bg-white shadow-lg shadow-slate-900/5' : 'bg-white/60 hover:bg-white hover:shadow-md hover:shadow-slate-900/5'
            }`}
          >
            {active && (
              <motion.span
                layoutId="layout-tab-ring"
                className={`absolute inset-0 rounded-2xl ring-2 ${look.ring}`}
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              />
            )}
            <div className="relative flex items-center gap-3">
              <LayoutBadge look={look} active={active} />
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-semibold truncate ${active ? 'text-slate-900' : 'text-slate-700'}`}>{layout.name}</p>
                <p className="text-[11px] text-slate-500 truncate">{layout.statuses.length} statuses</p>
              </div>
              <div className="text-right">
                <AnimatedNumber value={totals?.[layout.id] ?? mine.length} className="text-xl font-bold text-slate-900 leading-none" />
                <p className="text-[10px] font-medium text-slate-400 mt-1">{pct(converted, mine.length)}% conv.</p>
              </div>
            </div>
          </button>
        );
      })}
      {escalated && (
        <button
          onClick={onOpenEscalated}
          title="Open leads not modified, with no email (sent or received) and no note added for 24 hours"
          className="group relative snap-start shrink-0 min-w-[200px] flex-1 text-left rounded-2xl p-4 transition-all bg-white/60 hover:bg-white hover:shadow-md hover:shadow-slate-900/5 ring-1 ring-inset ring-rose-200/70 hover:ring-rose-300"
        >
          <div className="relative flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0 bg-rose-50 text-rose-600 group-hover:bg-gradient-to-br group-hover:from-rose-500 group-hover:to-red-600 group-hover:text-white transition-all">
              <Siren className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold truncate text-slate-700">Escalated</p>
              <p className="text-[11px] text-slate-500 truncate">No update, email or note in 24 hrs</p>
            </div>
            <div className="text-right">
              <AnimatedNumber value={escalated.count} className={`text-xl font-bold leading-none ${escalated.count ? 'text-rose-600' : 'text-slate-900'}`} />
              <p className="text-[10px] font-medium text-slate-400 mt-1 whitespace-nowrap">
                {escalated.checked < escalated.toCheck ? `checking ${escalated.checked}/${escalated.toCheck}…` : `of ${escalated.open} open`}
              </p>
            </div>
          </div>
        </button>
      )}
    </nav>
  );
}
