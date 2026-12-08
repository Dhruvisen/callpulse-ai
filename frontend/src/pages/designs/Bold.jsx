import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Search, X } from 'lucide-react';
import IntelligenceCards from '../../components/IntelligenceCards';
import RangePicker from '../../components/RangePicker';
import { Avatar, Delta, RISK_META } from '../../components/ui';
import { DirIcon, Level, Pager, dirLabel, riskVar } from '../../components/kit';
import { useCallsData, useDashData, pct, rangeWords, who } from '../../lib/data';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration, prettyCategory, riskOf } from '../../lib/format';

/* Design 6 · Bold: a coloured banner with three huge numbers, then a ranked list. Calls: toolbar with removable chips. */

export function Dashboard() {
  const d = useDashData();
  const navigate = useNavigate();
  const { p, prev, range } = d;
  const vs = range.key === 'all' ? '' : 'vs previous period';
  return (
    <div className="bd">
      {d.error && <div className="alert">{d.error}. Make sure the backend API is running.</div>}
      <section className="bd-banner">
        <div className="bd-banner-top">
          <div><span>CallVault · {rangeWords(range)}</span><h1>Call risk overview</h1></div>
          <RangePicker range={range} params={d.params} setParams={d.setParams} />
        </div>
        <div className="bd-big">
          <div><b>{p.calls ?? 0}</b><span>calls recorded</span><Delta now={p.calls} prev={prev?.calls} neutral label={vs} /></div>
          <div><b>{p.high_risk ?? 0}</b><span>high-risk calls</span><Delta now={p.high_risk} prev={prev?.high_risk} upIsBad label={vs} /></div>
          <div><b>{p.avg_score ?? 0}</b><span>average risk score</span><Delta now={p.avg_score} prev={prev?.avg_score} upIsBad label={vs} /></div>
        </div>
      </section>

      <IntelligenceCards data={d.data} rangeLabel={rangeWords(range)} />

      <div className="bd-ladder">
        {RISK_LEVELS.map((l) => {
          const { icon: Icon, label } = RISK_META[l];
          return (
            <button key={l} type="button" className="bd-step" style={{ '--c': riskVar(l) }} onClick={() => navigate(d.linkTo({ risk_level: l }))}>
              <span className="bd-step-l"><Icon size={16} strokeWidth={2.4} />{label}</span>
              <b>{d.countOf(l)}</b><small>{pct(d.countOf(l), p.analysed)}% of analysed</small>
            </button>
          );
        })}
      </div>

      <div className="bd-grid">
        <section className="bd-panel">
          <header><h2>Top risk calls</h2><Link to={d.linkTo({ sort: 'risk' })} className="xlink">All <ArrowRight size={14} /></Link></header>
          {d.alerts.length === 0 ? <p className="muted bd-pad">No flagged calls in {rangeWords(range)}.</p> : d.alerts.map((c, i) => (
            <Link key={c.id} to={`/calls/${c.id}`} className="bd-rank" style={{ '--c': riskVar(riskOf(c)) }}>
              <span className="bd-pos">#{i + 1}</span>
              <span className="bd-ring">{c.score}</span>
              <span className="bd-rank-main"><b>{who(c)}</b><small>{c.one_line_summary || c.summary}</small></span>
              <span className="bd-rank-end"><Level call={c} /><small>{fmtDateTime(callTime(c))}</small></span>
            </Link>
          ))}
        </section>
        <div className="bd-side">
          <section className="bd-panel bd-today">
            <header><h2>Today</h2></header>
            <div className="bd-today-n"><b>{d.today?.calls ?? 0}</b><span>calls so far</span></div>
            <div className="bd-kv"><span>High-risk today</span><b>{d.today?.high_risk ?? 0}</b></div>
            <div className="bd-kv"><span>Incoming / outgoing</span><b>{d.dir.in} / {d.dir.out}</b></div>
            <div className="bd-kv"><span>Average call</span><b>{fmtDuration(p.avg_duration_s)}</b></div>
            <div className="bd-kv"><span>Not analysed</span><b>{d.notAnalysed}</b></div>
          </section>
          <section className="bd-panel">
            <header><h2>Top findings</h2></header>
            {d.categories.length === 0 ? <p className="muted bd-pad">None in {rangeWords(range)}.</p> : d.categories.slice(0, 5).map((c, i) => (
              <div key={c.category} className="bd-kv"><span><em>{i + 1}</em>{prettyCategory(c.category)}</span><b>{c.count}</b></div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}

export function Calls() {
  const d = useCallsData({ pageSize: 20 });
  const navigate = useNavigate();
  const chips = [
    d.risk && [`${RISK_META[d.risk]?.label} risk`, () => d.set('risk_level', '')],
    d.direction && [d.direction === 'outgoing' ? 'Outgoing' : 'Incoming', () => d.set('direction', '')],
    d.status && [d.status === 'not_analysed' ? 'Not analysed' : d.status[0].toUpperCase() + d.status.slice(1), () => d.set('status', '')],
    d.sort === 'risk' && ['Highest risk first', () => d.set('sort', '')],
    d.q && [`“${d.q}”`, () => { d.setText(''); d.set('search', ''); }],
  ].filter(Boolean);
  return (
    <div className="bd">
      <section className="bd-banner slim">
        <div className="bd-banner-top">
          <div><span>{rangeWords(d.range)}</span><h1>Call log <em>{d.loading ? '' : d.total}</em></h1></div>
          <RangePicker range={d.range} params={d.params} setParams={d.setParams} />
        </div>
        <div className="bd-tabs" role="tablist" aria-label="Risk level">
          {[['', 'All', d.period?.calls], ...RISK_LEVELS.map((l) => [l, RISK_META[l].label, d.countOf(l)])].map(([v, t, n]) => (
            <button key={t} type="button" role="tab" aria-selected={d.risk === v} onClick={() => d.set('risk_level', v)}>{t}<span>{n ?? '–'}</span></button>
          ))}
        </div>
      </section>
      {d.error && <div className="alert">{d.error}</div>}

      <div className="bd-tools">
        <label className="search"><Search size={15} /><input type="search" placeholder="Search name, number or summary" value={d.text} onChange={(e) => d.setText(e.target.value)} aria-label="Search calls" /></label>
        <select className="select" value={d.direction} onChange={(e) => d.set('direction', e.target.value)} aria-label="Direction"><option value="">All directions</option><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option></select>
        <select className="select" value={d.status} onChange={(e) => d.set('status', e.target.value)} aria-label="Analysis"><option value="">Any analysis state</option><option value="completed">Analysed</option><option value="not_analysed">Not analysed</option><option value="failed">Failed</option></select>
        <select className="select" value={d.sort} onChange={(e) => d.set('sort', e.target.value === 'risk' ? 'risk' : '')} aria-label="Sort"><option value="recent">Newest first</option><option value="risk">Highest risk first</option></select>
      </div>
      {chips.length > 0 && (
        <div className="bd-chips">
          <span className="muted">Active filters:</span>
          {chips.map(([t, off]) => <button key={t} type="button" className="bd-chip" onClick={off}>{t}<X size={13} aria-label={`Remove ${t}`} /></button>)}
          <button type="button" className="xlink" onClick={d.clear}>Clear all</button>
        </div>
      )}

      <section className="bd-panel">
        {d.rows.length === 0 ? <p className="muted bd-pad">{d.loading ? 'Loading…' : 'No calls match these filters.'}</p> : d.rows.map((c) => (
          <button key={c.id} type="button" className="bd-callrow" onClick={() => navigate(`/calls/${c.id}`)} style={{ '--c': riskVar(riskOf(c)) }}>
            <span className="bd-ring">{c.score ?? '–'}</span>
            <span className="bd-who"><Avatar name={c.contact_name} number={c.phone_number} /><span><b>{who(c)}</b><small>{c.contact_name ? c.phone_number : ''}</small></span></span>
            <span className="bd-sum">{c.one_line_summary || c.summary || 'No summary yet.'}</span>
            <span className="bd-meta"><DirIcon call={c} size={13} />{dirLabel(c)} · {fmtDuration(c.duration_s)}<small>{fmtDateTime(callTime(c))}</small></span>
            <Level call={c} />
          </button>
        ))}
        <Pager d={d} />
      </section>
    </div>
  );
}
