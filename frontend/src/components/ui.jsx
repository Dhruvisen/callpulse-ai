import { SearchX } from 'lucide-react';
import { RISK_LEVELS, riskOf } from '../lib/format';

export function RiskBadge({ call, level }) {
  const l = level || riskOf(call);
  if (!l) return <span className="badge badge-neutral">{call?.analysis_status || 'pending'}</span>;
  return <span className={`badge badge-${RISK_LEVELS.includes(l) ? l : 'neutral'}`}>{l}</span>;
}

export function StatusPill({ status }) {
  const cls = { completed: 'badge-ok', failed: 'badge-CRITICAL', processing: 'badge-warn', pending: 'badge-neutral', skipped: 'badge-neutral' }[status] || 'badge-neutral';
  return <span className={`badge ${cls}`}>{status || '-'}</span>;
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
