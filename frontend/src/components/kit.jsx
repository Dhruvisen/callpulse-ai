import { ChevronLeft, ChevronRight, Clock, Phone, PhoneIncoming, PhoneOutgoing } from 'lucide-react';
import { RISK_META } from './ui';
import { riskOf } from '../lib/format';

/** Risk colour variable for a call or level; grey when the call is not analysed yet. */
export const riskVar = (lvl) => (lvl ? `var(--risk-${lvl.toLowerCase()})` : 'var(--muted-foreground)');

/** Level with its icon (colour is never the only signal). */
export function Level({ call, level, size = 13 }) {
  const l = level || riskOf(call);
  if (!l) return <span className="k-level" style={{ '--c': riskVar(null) }}><Clock size={size} />Not analysed</span>;
  const { icon: Icon, label } = RISK_META[l];
  return <span className="k-level" style={{ '--c': riskVar(l) }}><Icon size={size} strokeWidth={2.25} />{label}</span>;
}

export function DirIcon({ call, size = 14 }) {
  if (!call?.direction) return <Phone size={size} />;
  return call.direction === 'outgoing' ? <PhoneOutgoing size={size} /> : <PhoneIncoming size={size} />;
}

export const dirLabel = (c) => (c?.direction === 'outgoing' ? 'Outgoing' : 'Incoming');

export function Pager({ d }) {
  const { page, pages, total, pageSize, set } = d;
  return (
    <div className="k-pager">
      <span className="muted">{total === 0 ? 'No calls' : `Showing ${page * pageSize + 1}–${Math.min(total, (page + 1) * pageSize)} of ${total}`}</span>
      <span className="k-pager-btns">
        <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => set('page', String(page - 1))}><ChevronLeft size={14} /> Previous</button>
        <span className="muted">Page {page + 1} of {pages}</span>
        <button type="button" className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => set('page', String(page + 1))}>Next <ChevronRight size={14} /></button>
      </span>
    </div>
  );
}
