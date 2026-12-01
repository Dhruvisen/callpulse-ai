import { AlertCircle, AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, Clock, Info, Loader2, Minus, MinusCircle, Phone, SearchX, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { RISK_LEVELS, riskOf } from '../lib/format';

/** Risk is a status scale: every level has its own icon, so colour is never the only signal. */
export const RISK_META = {
  CRITICAL: { icon: ShieldAlert, label: 'Critical' },
  HIGH: { icon: AlertTriangle, label: 'High' },
  MEDIUM: { icon: AlertCircle, label: 'Medium' },
  LOW: { icon: Info, label: 'Low' },
  CLEAN: { icon: ShieldCheck, label: 'Clean' },
};

export function RiskBadge({ call, level }) {
  const l = level || riskOf(call);
  if (!l || !RISK_LEVELS.includes(l)) return <StatusPill status={call?.analysis_status || 'pending'} />;
  const { icon: Icon, label } = RISK_META[l];
  return <span className={`badge badge-${l} has-icon`}><Icon size={13} strokeWidth={2.25} />{label}</span>;
}

const STATUS = {
  completed: ['badge-ok', CheckCircle2, 'Completed'],
  failed: ['badge-fail', XCircle, 'Failed'],
  processing: ['badge-warn', Loader2, 'Processing'],
  pending: ['badge-neutral', Clock, 'Pending'],
  skipped: ['badge-neutral', MinusCircle, 'Skipped'],
};

export function StatusPill({ status }) {
  const [cls, Icon, label] = STATUS[status] || ['badge-neutral', Clock, status || '-'];
  return <span className={`badge ${cls} has-icon`}><Icon size={13} strokeWidth={2.25} />{label}</span>;
}

export function Empty({ icon: Icon = SearchX, title, hint }) {
  return (
    <div className="empty">
      <Icon size={30} />
      <strong style={{ color: 'rgb(var(--foreground))' }}>{title}</strong>
      {hint && <span className="muted">{hint}</span>}
    </div>
  );
}

export function Skeleton({ h = 20, w = '100%' }) {
  return <div className="skeleton" style={{ height: h, width: w }} />;
}

export function Fact({ label, children }) {
  return (
    <div className="fact">
      <div className="k">{label}</div>
      <div className="v">{children}</div>
    </div>
  );
}

/** Initials in a neutral circle (no colour noise in tables). */
export function Avatar({ name, number }) {
  const words = String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return <span className="avatar" aria-hidden="true"><Phone size={14} /></span>; // unsaved number
  return <span className="avatar" aria-hidden="true">{words.slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>;
}

/**
 * Change against the previous period. `upIsBad` turns a rise red (risk) instead of green.
 * No previous period (all time) or nothing to compare -> renders nothing.
 */
export function Delta({ now, prev, upIsBad = false, neutral = false, suffix = '', label }) {
  if (prev == null) return null;
  const diff = Math.round((Number(now) - Number(prev)) * 10) / 10;
  const tone = diff === 0 || neutral ? 'flat' : (diff > 0) === upIsBad ? 'bad' : 'good';
  const Icon = diff === 0 ? Minus : diff > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="delta-line">
      <span className={`delta ${tone}`}><Icon size={13} strokeWidth={2.5} />{diff === 0 ? 'No change' : `${diff > 0 ? '+' : ''}${diff}${suffix}`}</span>
      <span className="muted">{label}</span>
    </span>
  );
}
