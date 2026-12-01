import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, PhoneCall, PhoneIncoming, PhoneOutgoing, Search } from 'lucide-react';
import { fetchCalls, fetchDashboard } from '../api';
import RangePicker from '../components/RangePicker';
import { Avatar, Empty, RISK_META, RiskBadge, StatusPill } from '../components/ui';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration } from '../lib/format';
import { readRange } from '../lib/range';

const PAGE = 20;

export default function Calls() {
  const { tick } = useOutletContext();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const range = readRange(params, 'all');
  const risk = params.get('risk_level') || '';
  const direction = params.get('direction') || '';
  const status = params.get('status') || '';
  const sort = params.get('sort') === 'risk' ? 'risk' : 'recent';
  const q = params.get('search') || '';
  const page = Math.max(0, Number(params.get('page') || 0));

  const [text, setText] = useState(q);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const start = range.start === 'all' ? '' : range.start;

  useEffect(() => { // debounce typing into the URL
    const id = setTimeout(() => { if (text !== q) set('search', text); }, 300);
    return () => clearTimeout(id);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;
    fetchCalls({ search: q, risk_level: risk, direction, status, order: sort, start, end: range.end, limit: PAGE, offset: page * PAGE })
      .then((r) => { if (alive) { setRows(r.items || []); setTotal(r.total || 0); setError(''); setLoading(false); } })
      .catch((e) => { if (alive) { setError(e.message); setLoading(false); } });
    return () => { alive = false; };
  }, [q, risk, direction, status, sort, start, range.end, page, tick]);

  useEffect(() => { // risk tab counts for the selected period
    let alive = true;
    fetchDashboard({ start: range.start, end: range.end })
      .then((d) => { if (alive) setCounts(d.period || null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [range.start, range.end, tick]);

  const pages = Math.max(1, Math.ceil(total / PAGE));
  const countOf = (lvl) => counts?.risk_distribution?.find((r) => r.level === lvl)?.count;
  const filtered = q || direction || status;

  return (
    <div className="exec">
      <div className="page-head">
        <div>
          <h1>Calls</h1>
          <p>{loading ? 'Loading…' : `${total} ${total === 1 ? 'call' : 'calls'} in ${range.label}${risk ? ` · ${RISK_META[risk]?.label} risk` : ''}`}</p>
        </div>
        <RangePicker range={range} params={params} setParams={setParams} />
      </div>
      {error && <div className="alert">{error}</div>}

      <section className="card xtable">
        <div className="risk-tabs" role="tablist" aria-label="Risk level">
          <button type="button" role="tab" aria-selected={!risk} onClick={() => set('risk_level', '')}>All<span>{counts?.calls ?? '–'}</span></button>
          {RISK_LEVELS.map((l) => {
            const { icon: Icon, label } = RISK_META[l];
            return (
              <button key={l} type="button" role="tab" aria-selected={risk === l} onClick={() => set('risk_level', l)} style={{ '--c': `var(--risk-${l.toLowerCase()})` }}>
                <Icon size={14} strokeWidth={2.25} />{label}<span>{countOf(l) ?? '–'}</span>
              </button>
            );
          })}
        </div>

        <div className="toolbar">
          <label className="search">
            <Search size={15} />
            <input type="search" placeholder="Search by name, number or summary" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search calls" />
          </label>
          <select className="select" value={direction} onChange={(e) => set('direction', e.target.value)} aria-label="Direction">
            <option value="">All directions</option><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option>
          </select>
          <select className="select" value={status} onChange={(e) => set('status', e.target.value)} aria-label="Analysis status">
            <option value="">All statuses</option>
            <option value="not_analysed">Not analysed</option>
            {['completed', 'pending', 'processing', 'failed', 'skipped'].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
          <select className="select" value={sort} onChange={(e) => set('sort', e.target.value === 'risk' ? 'risk' : '')} aria-label="Sort">
            <option value="recent">Newest first</option><option value="risk">Highest risk first</option>
          </select>
          {filtered && <button type="button" className="xlink" onClick={() => { setText(''); const n = new URLSearchParams(params); ['search', 'direction', 'status', 'page'].forEach((k) => n.delete(k)); setParams(n, { replace: true }); }}>Clear filters</button>}
        </div>

        <div className="dt-wrap">
          <table className="dt">
            <thead>
              <tr><th>Contact</th><th>Date &amp; time</th><th>Direction</th><th className="num">Duration</th><th>Risk</th><th className="num">Score</th><th>Summary</th><th aria-label="Open" /></tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={8}><Empty icon={PhoneCall} title={loading ? 'Loading calls…' : 'No calls match'} hint={loading ? '' : 'Try another period or clear the filters.'} /></td></tr>
              ) : rows.map((c) => (
                <tr key={c.id} onClick={() => navigate(`/calls/${c.id}`)}>
                  <td><div className="who"><Avatar name={c.contact_name} number={c.phone_number} /><div><b>{c.contact_name || c.phone_number || 'Unknown'}</b>{c.contact_name && <span>{c.phone_number}</span>}</div></div></td>
                  <td className="nowrap">{fmtDateTime(callTime(c))}</td>
                  <td className="nowrap"><span className="dir">{c.direction === 'outgoing' ? <PhoneOutgoing size={14} /> : <PhoneIncoming size={14} />}{c.direction === 'outgoing' ? 'Outgoing' : 'Incoming'}</span></td>
                  <td className="num">{fmtDuration(c.duration_s)}</td>
                  <td>{c.analysis_status === 'completed' ? <RiskBadge call={c} /> : <StatusPill status={c.transcript_status !== 'completed' ? c.transcript_status : c.analysis_status} />}</td>
                  <td className="num strong">{c.score ?? '–'}</td>
                  <td className="clamp">{c.one_line_summary || c.summary || <span className="muted">No summary</span>}</td>
                  <td className="go"><ChevronRight size={16} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pager">
          <span className="muted">{total === 0 ? 'No calls' : `Showing ${page * PAGE + 1}–${Math.min(total, (page + 1) * PAGE)} of ${total}`}</span>
          <div className="pager-btns">
            <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => set('page', String(page - 1))}><ChevronLeft size={14} /> Previous</button>
            <span className="muted">Page {page + 1} of {pages}</span>
            <button type="button" className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => set('page', String(page + 1))}>Next <ChevronRight size={14} /></button>
          </div>
        </div>
      </section>
    </div>
  );
}
