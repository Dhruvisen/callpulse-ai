import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, PhoneCall, RefreshCw } from 'lucide-react';
import { fetchCalls, reanalyzeCall } from '../api';
import { Empty, RiskBadge, StatusPill } from '../components/ui';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration, pipelineState } from '../lib/format';

const PAGE = 25;

export default function Calls() {
  const { tick, refresh } = useOutletContext();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const risk = params.get('risk_level') || '';
  const direction = params.get('direction') || '';
  const status = params.get('status') || '';
  const q = params.get('search') || '';
  const page = Math.max(0, Number(params.get('page') || 0));

  const [text, setText] = useState(q);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  useEffect(() => { // debounce typing into the URL
    const id = setTimeout(() => { if (text !== q) set('search', text); }, 300);
    return () => clearTimeout(id);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true; // ignore a late answer (e.g. after a filter change) instead of cancelling the request
    fetchCalls({ search: q, risk_level: risk, direction, status, limit: PAGE, offset: page * PAGE })
      .then((r) => { if (alive) { setRows(r.items || []); setTotal(r.total || 0); setError(''); setLoading(false); } })
      .catch((e) => { if (alive) { setError(e.message); setLoading(false); } });
    return () => { alive = false; };
  }, [q, risk, direction, status, page, tick]);

  const reanalyze = async (e, id) => {
    e.stopPropagation();
    try { await reanalyzeCall(id, false); refresh(); } catch (err) { setError(err.message); }
  };
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <section className="card">
      {error && <div className="alert" style={{ marginBottom: 14 }}>{error}</div>}
      <div className="filters">
        <input className="input" type="search" placeholder="Search number, contact, device or summary…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search calls" />
        <select className="select" value={risk} onChange={(e) => set('risk_level', e.target.value)} aria-label="Risk level">
          <option value="">All risk levels</option>
          {RISK_LEVELS.map((l) => <option key={l}>{l}</option>)}
        </select>
        <select className="select" value={direction} onChange={(e) => set('direction', e.target.value)} aria-label="Direction">
          <option value="">All directions</option>
          <option value="incoming">Incoming</option>
          <option value="outgoing">Outgoing</option>
        </select>
        <select className="select" value={status} onChange={(e) => set('status', e.target.value)} aria-label="Analysis status">
          <option value="">All statuses</option>
          {['completed', 'pending', 'processing', 'failed', 'skipped'].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
        </select>
        {(risk || direction || status || q) && <button type="button" className="btn" onClick={() => { setText(''); setParams({}, { replace: true }); }}>Clear</button>}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Contact</th><th>When</th><th>Direction</th><th>Duration</th><th>Status</th><th>Risk</th><th>Score</th><th>Summary</th><th /></tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={9}><Empty icon={PhoneCall} title={loading ? 'Loading calls…' : 'No calls match these filters'} hint={loading ? '' : 'Try clearing a filter.'} /></td></tr>
            ) : rows.map((c) => (
              <tr key={c.id} onClick={() => navigate(`/calls/${c.id}`)}>
                <td className="contact"><div style={{ fontWeight: 600 }}>{c.contact_name || c.phone_number || 'Unknown'}</div><div className="muted">{c.contact_name ? c.phone_number : `#${c.id}`}</div></td>
                <td className="muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(callTime(c))}</td>
                <td><span className="badge badge-neutral">{c.direction}</span></td>
                <td className="tabular-nums">{fmtDuration(c.duration_s)}</td>
                <td title={`Transcription: ${c.transcript_status} · Analysis: ${c.analysis_status}`}><StatusPill status={pipelineState(c)} /></td>
                <td><RiskBadge call={c} /></td>
                <td className="tabular-nums" style={{ fontWeight: 700 }}>{c.score ?? '-'}{c.findings_count > 0 && <span className="muted" style={{ fontWeight: 500 }}> · {c.findings_count} finding{c.findings_count > 1 ? 's' : ''}</span>}</td>
                <td className="summary-cell" title={c.one_line_summary || c.summary || ''}>{c.one_line_summary || c.summary || '-'}</td>
                <td><button type="button" className="btn btn-sm btn-icon" title="Re-run analysis" aria-label="Re-run analysis" onClick={(e) => reanalyze(e, c.id)}><RefreshCw size={13} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="pager">
        <span className="muted tabular-nums">{total === 0 ? '0 calls' : `${page * PAGE + 1}–${Math.min(total, (page + 1) * PAGE)} of ${total}`}</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => set('page', String(page - 1))}><ChevronLeft size={14} /> Prev</button>
          <span className="muted tabular-nums">Page {page + 1} / {pages}</span>
          <button type="button" className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => set('page', String(page + 1))}>Next <ChevronRight size={14} /></button>
        </div>
      </div>
    </section>
  );
}
