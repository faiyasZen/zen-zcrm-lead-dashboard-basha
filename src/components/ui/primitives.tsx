import { animate, useMotionValue, useTransform, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import {
  AlarmClock,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  CircleSlash,
  Globe2,
  Mail,
  Megaphone,
  MoonStar,
  Phone,
  Target,
  UserX,
  Users,
  CheckSquare,
  Video,
  type LucideIcon,
} from 'lucide-react';
import type { ActivityKind, FollowUpState, StatusDef } from '../../types';

/* ------------------------------------------------------------------ */
/* Numbers                                                             */
/* ------------------------------------------------------------------ */

export function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => Math.round(v).toLocaleString());
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.7, ease: [0.22, 1, 0.36, 1] });
    return () => c.stop();
  }, [mv, value]);
  return <motion.span className={`tabular-nums ${className ?? ''}`}>{text}</motion.span>;
}

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

const AVATAR_TONES = [
  'bg-indigo-100 text-indigo-700',
  'bg-sky-100 text-sky-700',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-800',
  'bg-rose-100 text-rose-700',
  'bg-violet-100 text-violet-700',
  'bg-teal-100 text-teal-700',
];

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const dims = size === 'lg' ? 'w-12 h-12 text-base' : size === 'sm' ? 'w-7 h-7 text-[10px]' : 'w-9 h-9 text-xs';
  return (
    <span className={`${dims} ${AVATAR_TONES[h % AVATAR_TONES.length]} rounded-full grid place-items-center font-semibold shrink-0`}>
      {initials}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Status                                                              */
/* ------------------------------------------------------------------ */

export function StatusChip({ status, className = '' }: { status: StatusDef; className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 max-w-full rounded-full px-2.5 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-slate-900/5 ${className}`}
      style={{ backgroundColor: `${status.color}26` }}
      title={status.label}
    >
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: status.color }} />
      <span className="truncate">{status.label}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Follow-up health                                                    */
/* ------------------------------------------------------------------ */

export const FOLLOW_UP_META: Record<
  FollowUpState,
  { label: string; hint: string; icon: LucideIcon; badge: string; bar: string; text: string }
> = {
  'on-track': { label: 'On track', hint: 'Next step is scheduled and nothing is overdue', icon: CheckCircle2, badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15', bar: 'bg-emerald-500', text: 'text-emerald-600' },
  overdue: { label: 'Overdue', hint: 'A task or meeting has passed its due time', icon: AlarmClock, badge: 'bg-rose-50 text-rose-700 ring-rose-600/15', bar: 'bg-rose-500', text: 'text-rose-600' },
  never: { label: 'Never contacted', hint: 'No completed task, meeting or email yet', icon: UserX, badge: 'bg-violet-50 text-violet-700 ring-violet-600/15', bar: 'bg-violet-500', text: 'text-violet-600' },
  stale: { label: 'Gone quiet', hint: 'No touch in 7+ days and nothing scheduled', icon: MoonStar, badge: 'bg-amber-50 text-amber-800 ring-amber-600/20', bar: 'bg-amber-500', text: 'text-amber-600' },
  'no-next-step': { label: 'No next step', hint: 'Contacted recently, but nothing is scheduled', icon: CalendarClock, badge: 'bg-sky-50 text-sky-700 ring-sky-600/15', bar: 'bg-sky-500', text: 'text-sky-600' },
  converted: { label: 'Converted', hint: 'Lead converted', icon: BadgeCheck, badge: 'bg-indigo-50 text-indigo-700 ring-indigo-600/15', bar: 'bg-indigo-500', text: 'text-indigo-600' },
  closed: { label: 'Closed', hint: 'Lead closed without converting', icon: CircleSlash, badge: 'bg-slate-100 text-slate-600 ring-slate-500/15', bar: 'bg-slate-400', text: 'text-slate-500' },
};

export function FollowUpBadge({ state }: { state: FollowUpState }) {
  const m = FOLLOW_UP_META[state];
  const Icon = m.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap ${m.badge}`}>
      <Icon className="w-3 h-3" />
      {m.label}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Activities                                                          */
/* ------------------------------------------------------------------ */

export const ACTIVITY_META: Record<ActivityKind, { label: string; plural: string; icon: LucideIcon; tone: string }> = {
  task: { label: 'Task', plural: 'Tasks', icon: CheckSquare, tone: 'bg-sky-50 text-sky-600 ring-sky-600/10' },
  meeting: { label: 'Meeting', plural: 'Meetings', icon: Video, tone: 'bg-violet-50 text-violet-600 ring-violet-600/10' },
  email: { label: 'Email', plural: 'Emails', icon: Mail, tone: 'bg-amber-50 text-amber-600 ring-amber-600/10' },
};

export function ActivityIcon({ kind, overdue }: { kind: ActivityKind; overdue?: boolean }) {
  const m = ACTIVITY_META[kind];
  const Icon = m.icon;
  return (
    <span className={`w-8 h-8 rounded-lg grid place-items-center ring-1 ring-inset shrink-0 ${overdue ? 'bg-rose-50 text-rose-600 ring-rose-600/15' : m.tone}`}>
      <Icon className="w-4 h-4" />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Layout look                                                         */
/* ------------------------------------------------------------------ */

interface LayoutLook {
  icon: LucideIcon;
  /** Brand logo in public/ (path without leading slash). Falls back to `icon` if the file is missing. */
  logo?: string;
  gradient: string;
  soft: string;
  ring: string;
}

const LAYOUT_LOOKS: Record<string, LayoutLook> = {
  Prospect: { icon: Target, gradient: 'from-indigo-500 to-violet-500', soft: 'bg-indigo-50 text-indigo-600', ring: 'ring-indigo-500/30' },
  ZenMarketers: { icon: Megaphone, gradient: 'from-fuchsia-500 to-rose-500', soft: 'bg-fuchsia-50 text-fuchsia-600', ring: 'ring-fuchsia-500/30' },
  Zoho: { icon: Globe2, logo: 'logos/zoho.svg', gradient: 'from-amber-500 to-orange-500', soft: 'bg-amber-50 text-amber-600', ring: 'ring-amber-500/30' },
};

/**
 * Square layout badge: the brand logo on a white tile when one is configured,
 * otherwise the icon (gradient when active, soft tint when not).
 */
export function LayoutBadge({ look, active, size = 'md' }: { look: LayoutLook; active: boolean; size?: 'sm' | 'md' }) {
  const [logoFailed, setLogoFailed] = useState(false);
  const Icon = look.icon;
  const box = size === 'sm' ? 'w-7 h-7 rounded-lg' : 'w-10 h-10 rounded-xl';
  if (look.logo && !logoFailed) {
    // Wordmark logos are wide, so the tile is wider than the icon tile.
    const logoBox = size === 'sm' ? 'w-11 h-6 rounded-md' : 'w-16 h-10 rounded-xl';
    return (
      <span className={`${logoBox} grid place-items-center bg-white ring-1 ring-slate-200 shrink-0 overflow-hidden transition-shadow ${active ? 'shadow-md' : ''}`}>
        <img
          src={`${import.meta.env.BASE_URL}${look.logo}`}
          alt=""
          className="w-[86%] h-[86%] object-contain"
          onError={() => setLogoFailed(true)}
        />
      </span>
    );
  }
  return (
    <span className={`${box} grid place-items-center shrink-0 transition-all ${active ? `bg-gradient-to-br ${look.gradient} text-white shadow-md` : look.soft}`}>
      <Icon className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-5 h-5'} />
    </span>
  );
}

const FALLBACK_LOOKS: LayoutLook[] = [
  { icon: Users, gradient: 'from-sky-500 to-cyan-500', soft: 'bg-sky-50 text-sky-600', ring: 'ring-sky-500/30' },
  { icon: Phone, gradient: 'from-emerald-500 to-teal-500', soft: 'bg-emerald-50 text-emerald-600', ring: 'ring-emerald-500/30' },
];

export function layoutLook(name: string, index = 0) {
  return LAYOUT_LOOKS[name] ?? FALLBACK_LOOKS[index % FALLBACK_LOOKS.length];
}

/* ------------------------------------------------------------------ */
/* Misc                                                                */
/* ------------------------------------------------------------------ */

export function EmptyState({ icon: Icon, title, hint }: { icon: LucideIcon; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-4">
      <span className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-400 grid place-items-center mb-3">
        <Icon className="w-5 h-5" />
      </span>
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      {hint && <p className="text-xs text-slate-500 mt-1 max-w-xs">{hint}</p>}
    </div>
  );
}

export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={`bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.08)] ${className}`}>
      {children}
    </section>
  );
}

export function CardHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}
