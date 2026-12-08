import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { apiUrl, fetchCallDetail } from '../../api';
import IntelligenceCards from '../../components/IntelligenceCards';
import RangePicker from '../../components/RangePicker';
import { DirIcon, Level, Pager, dirLabel, riskVar } from '../../components/kit';
import { useCallsData, useDashData, pct, rangeWords, who } from '../../lib/data';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration, prettyCategory, riskOf } from '../../lib/format';

/* Design 4 · Top menu: reads like a written briefing; the call log is an inbox with a preview pane. */

export function Dashboard() {
  const d = useDashData();
  const { p, range } = d;
  const words = rangeWords(range);
  return (
    <div className="br">
      {d.error && <div className="alert">{d.error}. Make sure the backend API is running.</div>}
      <section className="br-lead">
        <div className="br-lead-top">
          <span className="eyebrow">Briefing · {new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          <RangePicker range={range} params={d.params} setParams={d.setParams} />
        </div>
        <h1>
          In {words}, <mark>{p.calls ?? 0} calls</mark> were recorded. <mark className="bad">{p.high_risk ?? 0} {p.high_risk === 1 ? 'was' : 'were'} high-risk</mark>,
          {' '}{d.flagged} flagged in total, and the average risk score was <mark>{p.avg_score ?? 0}</mark> out of 100.
        </h1>
        <p>{pct(p.analysed, p.calls)}% of these calls are analysed. Today so far: {d.today?.calls ?? 0} calls, {d.today?.high_risk ?? 0} high-risk. Average call length {fmtDuration(p.avg_duration_s)}; {d.dir.in} incoming and {d.dir.out} outgoing.</p>
      </section>

      <IntelligenceCards data={d.data} rangeLabel={rangeWords(range)} />

      <div className="br-cols">
        <section className="br-col">
          <h2>1. Needs attention</h2>
          {d.alerts.length === 0 ? <p className="muted">Nothing flagged in {words}.</p> : d.alerts.map((c) => (
            <Link key={c.id} to={`/calls/${c.id}`} className="br-item" style={{ '--c': riskVar(riskOf(c)) }}>
              <span className="br-score">{c.score}</span>
              <span><b>{who(c)}</b><small>{c.one_line_summary || c.summary}</small><Level call={c} /></span>
            </Link>
          ))}
          <Link to={d.linkTo({ sort: 'risk' })} className="xlink">All flagged calls <ArrowRight size={14} /></Link>
        </section>
        <section className="br-col">
          <h2>2. What was found</h2>
          {d.categories.length === 0 ? <p className="muted">No findings in {words}.</p> : (
            <ol className="br-list">{d.categories.slice(0, 6).map((c) => <li key={c.category}><span>{prettyCategory(c.category)}</span><b>{c.count}</b></li>)}</ol>
          )}
          <h2 className="br-gap">3. Risk mix</h2>
          <ul className="br-list">{RISK_LEVELS.map((l) => <li key={l}><Link to={d.linkTo({ risk_level: l })}><Level level={l} /></Link><b>{d.countOf(l)}</b></li>)}</ul>
        </section>
        <section className="br-col">
          <h2>4. Latest calls</h2>
          {d.recent.slice(0, 7).map((c) => (
            <Link key={c.id} to={`/calls/${c.id}`} className="br-line">
              <span className="muted">{fmtDateTime(callTime(c))}</span><b>{who(c)}</b><Level call={c} />
            </Link>
          ))}
          <Link to="/calls" className="xlink">Open call log <ArrowRight size={14} /></Link>
        </section>
      </div>
    </div>
  );
}

function Preview({ call }) {
  const [detail, setDetail] = useState(null);
  useEffect(() => {
    let alive = true;
    setDetail(null);
    if (call) fetchCallDetail(call.id).then((x) => { if (alive) setDetail(x); }).catch(() => {});
    return () => { alive = false; };
  }, [call?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!call) return <section className="br-pane br-empty muted">Pick a call on the left to preview it.</section>;
  const findings = detail?.analysis?.findings || [];
  return (
    <section className="br-pane">
      <div className="br-pane-head">
        <div>
          <span className="eyebrow">{fmtDateTime(callTime(call))} · {dirLabel(call)} · {fmtDuration(call.duration_s)}</span>
          <h2>{who(call)}</h2>
          {call.contact_name && <span className="muted">{call.phone_number}</span>}
        </div>
        <div className="br-pane-score"><span className="eyebrow">Risk score</span><b>{call.score ?? '–'}</b><Level call={call} /></div>
      </div>
      {detail?.audio_url && <audio className="audio" controls preload="metadata" src={apiUrl(detail.audio_url)} />}
      <div>
        <span className="eyebrow">Summary</span>
        <p className="br-pane-sum">{call.summary || call.one_line_summary || 'No summary yet.'}</p>
      </div>
      <div>
        <span className="eyebrow">Findings ({findings.length})</span>
        {findings.length === 0 ? <p className="muted">{detail ? 'No findings for this call.' : 'Loading…'}</p> : findings.slice(0, 4).map((f) => (
          <div key={f.finding_id} className="br-find" style={{ '--c': riskVar(f.severity) }}>
            <b>{prettyCategory(f.category)}</b> <Level level={f.severity} />
            {f.evidence_quote_english && <q>{f.evidence_quote_english}</q>}
          </div>
        ))}
      </div>
      <Link to={`/calls/${call.id}`} className="btn btn-primary br-open">Open full transcript and analysis <ArrowRight size={15} /></Link>
    </section>
  );
}

export function Calls() {
  const d = useCallsData({ pageSize: 15 });
  const [picked, setPicked] = useState(null);
  const current = d.rows.find((c) => c.id === picked) || d.rows[0];
  return (
    <div className="br-inbox">
      <section className="br-listpane">
        <div className="br-listhead">
          <div className="br-title"><h1>Calls</h1><span className="muted">{d.loading ? 'Loading…' : `${d.total} in ${rangeWords(d.range)}`}</span></div>
          <label className="search"><Search size={15} /><input type="search" placeholder="Search name, number or summary" value={d.text} onChange={(e) => d.setText(e.target.value)} aria-label="Search calls" /></label>
          <div className="br-chips">
            {[['', 'All', d.period?.calls], ...RISK_LEVELS.map((l) => [l, l[0] + l.slice(1).toLowerCase(), d.countOf(l)])].map(([v, t, n]) => (
              <button key={t} type="button" aria-pressed={d.risk === v} onClick={() => d.set('risk_level', v)}>{t} <span>{n ?? '–'}</span></button>
            ))}
          </div>
          <div className="br-selects">
            <select className="select" value={d.range.key} onChange={(e) => d.setMany({ range: e.target.value, from: '', to: '' })} aria-label="Date range">
              <option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="90d">Last 90 days</option><option value="all">All time</option>
              {d.range.key === 'custom' && <option value="custom">{d.range.label}</option>}
            </select>
            <select className="select" value={d.direction} onChange={(e) => d.set('direction', e.target.value)} aria-label="Direction"><option value="">Both directions</option><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option></select>
            <select className="select" value={d.sort} onChange={(e) => d.set('sort', e.target.value === 'risk' ? 'risk' : '')} aria-label="Sort"><option value="recent">Newest</option><option value="risk">Highest risk</option></select>
          </div>
        </div>
        <div className="br-rows">
          {d.rows.length === 0 ? <p className="muted br-none">{d.loading ? 'Loading…' : 'No calls match.'}</p> : d.rows.map((c) => (
            <button key={c.id} type="button" className={`br-row ${current?.id === c.id ? 'on' : ''}`} onClick={() => setPicked(c.id)} style={{ '--c': riskVar(riskOf(c)) }}>
              <span className="br-badge">{c.score ?? '–'}</span>
              <span className="br-row-main"><b>{who(c)}</b><small>{c.one_line_summary || c.summary || 'No summary yet'}</small></span>
              <span className="br-row-end"><DirIcon call={c} size={13} />{fmtDateTime(callTime(c))}</span>
            </button>
          ))}
        </div>
        <Pager d={d} />
      </section>
      <Preview call={current} />
    </div>
  );
}
