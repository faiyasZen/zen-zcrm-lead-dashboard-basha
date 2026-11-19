import { motion } from 'motion/react';
import { BadgeCheck, CheckCircle2, CircleSlash, Flame, Users, type LucideIcon } from 'lucide-react';
import { closedReason, countBy, NEEDS_FOLLOW_UP, pct } from '../lib/metrics';
import type { LeadView } from '../types';
import { AnimatedNumber } from './ui/primitives';

interface Props {
  views: LeadView[];
  /** Exact layout total from Zoho (All time), when more leads exist than were loaded. */
  total?: number;
  rangeLabel: string;
  onOpen: (title: string, subtitle: string, items: LeadView[]) => void;
}

interface Kpi {
  key: string;
  label: string;
  value: number;
  sub: string;
  icon: LucideIcon;
  tone: string;
  bar: string;
  share: number;
  items: LeadView[];
}

export function HealthCards({ views, total, rangeLabel, onOpen }: Props) {
  const open = views.filter((v) => v.status.outcome === 'open');
  const onTrack = open.filter((v) => v.followUp === 'on-track');
  const needs = open.filter((v) => NEEDS_FOLLOW_UP.includes(v.followUp));
  const overdue = open.filter((v) => v.followUp === 'overdue').length;
  const converted = views.filter((v) => v.status.outcome === 'converted');
  const closed = views.filter((v) => v.status.outcome === 'closed');
  const topReason = [...countBy(closed, closedReason)].sort((a, b) => b[1] - a[1])[0]?.[0];

  const kpis: Kpi[] = [
    { key: 'total', label: 'Total leads', value: total ?? views.length, sub: total && total > views.length ? `newest ${views.length.toLocaleString()} analysed` : `${open.length} still open`, icon: Users, tone: 'bg-slate-900 text-white', bar: 'bg-slate-800', share: 100, items: views },
    { key: 'track', label: 'On track', value: onTrack.length, sub: `${pct(onTrack.length, open.length)}% of open leads`, icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-600', bar: 'bg-emerald-500', share: pct(onTrack.length, open.length), items: onTrack },
    { key: 'needs', label: 'Needs follow-up', value: needs.length, sub: overdue ? `${overdue} overdue` : 'Nothing overdue', icon: Flame, tone: 'bg-rose-50 text-rose-600', bar: 'bg-rose-500', share: pct(needs.length, open.length), items: needs },
    { key: 'conv', label: 'Converted', value: converted.length, sub: `${pct(converted.length, views.length)}% conversion`, icon: BadgeCheck, tone: 'bg-indigo-50 text-indigo-600', bar: 'bg-indigo-500', share: pct(converted.length, views.length), items: converted },
    { key: 'closed', label: 'Closed', value: closed.length, sub: topReason ? `Top: ${topReason}` : 'No closed leads', icon: CircleSlash, tone: 'bg-slate-100 text-slate-500', bar: 'bg-slate-400', share: pct(closed.length, views.length), items: closed },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-5 gap-3">
      {kpis.map((k, i) => {
        const Icon = k.icon;
        return (
          <motion.button
            key={k.key}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05, duration: 0.35 }}
            whileHover={{ y: -2 }}
            onClick={() => onOpen(k.label, rangeLabel, k.items)}
            disabled={!k.value}
            className={`group text-left bg-white rounded-2xl border border-slate-200/70 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-lg hover:shadow-slate-900/5 transition-shadow disabled:cursor-default disabled:hover:shadow-none ${
              i === 0 ? 'col-span-2 sm:col-span-1' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">{k.label}</span>
              <span className={`w-8 h-8 rounded-lg grid place-items-center ${k.tone}`}>
                <Icon className="w-4 h-4" />
              </span>
            </div>
            <AnimatedNumber value={k.value} className="block text-3xl font-bold text-slate-900 mt-2 tracking-tight" />
            <p className="text-[11px] text-slate-500 mt-1 truncate" title={k.sub}>{k.sub}</p>
            <div className="h-1 rounded-full bg-slate-100 mt-3 overflow-hidden">
              <motion.div
                className={`h-full rounded-full ${k.bar}`}
                initial={{ width: 0 }}
                animate={{ width: `${k.share}%` }}
                transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          </motion.button>
        );
      })}
    </div>
  );
}
