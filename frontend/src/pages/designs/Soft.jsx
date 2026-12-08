import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Clock, Search, ShieldCheck } from 'lucide-react';
import IntelligenceCards from '../../components/IntelligenceCards';
import RangePicker from '../../components/RangePicker';
import { Avatar, RISK_META } from '../../components/ui';
import { DirIcon, Level, Pager, dirLabel, riskVar } from '../../components/kit';
import { useCallsData, useDashData, greet, pct, rangeWords, who } from '../../lib/data';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration, riskOf } from '../../lib/format';

/* Design 3 · Soft cards: everything is a card you can tap. Risk levels are big cards, calls are cards too. */

function CallCard({ c }) {
  const lvl = riskOf(c);
  return (
    <Link to={`/calls/${c.id}`} className="sf-call" style={{ '--c': riskVar(lvl) }}>
      <div className="sf-call-top">
        <Avatar name={c.contact_name} number={c.phone_number} />
        <span className="sf-call-who"><b>{who(c)}</b><small>{c.contact_name ? c.phone_number : dirLabel(c)}</small></span>
        <span className="sf-score"><b>{c.score ?? '–'}</b><small>score</small></span>
      </div>
      <p className="sf-call-sum">{c.one_line_summary || c.summary || 'No summary yet.'}</p>
      <div className="sf-call-foot"><Level call={c} /><span><DirIcon call={c} size={13} /> {fmtDateTime(callTime(c))}</span></div>
    </Link>
  );
}

function LevelCard({ level, n, sub, active, onClick }) {
  const meta = level ? RISK_META[level] : { icon: ShieldCheck, label: 'All calls' };
  const Icon = level === 'NA' ? Clock : meta?.icon || ShieldCheck;
  const label = level === 'NA' ? 'Not analysed' : meta.label;
  return (
    <button type="button" className={`sf-level ${active ? 'on' : ''}`} style={{ '--c': level && level !== 'NA' ? riskVar(level) : 'var(--primary)' }} onClick={onClick} aria-pressed={active}>
      <span className="sf-level-ic"><Icon size={18} strokeWidth={2.25} /></span>
      <b>{n}</b><span className="sf-level-l">{label}</span><small>{sub}</small>
    </button>
  );
}

export function Dashboard() {
  const d = useDashData();
  const navigate = useNavigate();
  const { p, range } = d;
  return (
    <div className="sf">
      {d.error && <div className="alert">{d.error}. Make sure the backend API is running.</div>}
      <header className="sf-head">
        <div><h1>{greet()}</h1><p>Here is how calls look for {rangeWords(range)}.</p></div>
        <RangePicker range={range} params={d.params} setParams={d.setParams} />
      </header>

      <div className="sf-pills">
        {[['Calls', p.calls ?? 0], ['High-risk', p.high_risk ?? 0], ['Avg score', p.avg_score ?? 0], ['Analysed', `${pct(p.analysed, p.calls)}%`], ['Today', d.today?.calls ?? 0], ['Avg length', fmtDuration(p.avg_duration_s)]].map(([k, v]) => (
          <div key={k} className="sf-pill"><b>{d.loading ? '…' : v}</b><span>{k}</span></div>
        ))}
      </div>

      <IntelligenceCards data={d.data} rangeLabel={rangeWords(range)} />

      <section>
        <div className="sf-sec"><h2>Calls by risk</h2><span className="muted">Tap a card to see those calls</span></div>
        <div className="sf-levels">
          {RISK_LEVELS.map((l) => <LevelCard key={l} level={l} n={d.countOf(l)} sub={`${pct(d.countOf(l), p.analysed)}% of analysed`} onClick={() => navigate(d.linkTo({ risk_level: l }))} />)}
          <LevelCard level="NA" n={d.notAnalysed} sub="Waiting or skipped" onClick={() => navigate('/calls?range=all&status=not_analysed')} />
        </div>
      </section>

      <section>
        <div className="sf-sec"><h2>Needs your attention</h2><Link to={d.linkTo({ sort: 'risk' })} className="xlink">See all <ArrowRight size={14} /></Link></div>
        {d.alerts.length === 0 ? <div className="sf-calm"><ShieldCheck size={18} /> No flagged calls in {rangeWords(range)}.</div>
          : <div className="sf-grid">{d.alerts.slice(0, 6).map((c) => <CallCard key={c.id} c={c} />)}</div>}
      </section>

      <section>
        <div className="sf-sec"><h2>Latest calls</h2><Link to="/calls" className="xlink">Call log <ArrowRight size={14} /></Link></div>
        <div className="sf-grid">{d.recent.slice(0, 6).map((c) => <CallCard key={c.id} c={c} />)}</div>
      </section>
    </div>
  );
}

export function Calls() {
  const d = useCallsData({ pageSize: 12 });
  const levels = [['', d.period?.calls ?? 0], ...RISK_LEVELS.map((l) => [l, d.countOf(l)])];
  return (
    <div className="sf">
      <header className="sf-head">
        <div><h1>Calls</h1><p>{d.loading ? 'Loading…' : `${d.total} calls · ${rangeWords(d.range)}`}</p></div>
        <RangePicker range={d.range} params={d.params} setParams={d.setParams} />
      </header>
      {d.error && <div className="alert">{d.error}</div>}
      <div className="sf-levels">
        {levels.map(([l, n]) => <LevelCard key={l || 'all'} level={l} n={n} sub={l ? 'Tap to filter' : rangeWords(d.range)} active={d.risk === l} onClick={() => d.set('risk_level', l)} />)}
      </div>
      <div className="sf-bar">
        <label className="search"><Search size={15} /><input type="search" placeholder="Search name, number or summary" value={d.text} onChange={(e) => d.setText(e.target.value)} aria-label="Search calls" /></label>
        <div className="seg" role="group" aria-label="Direction">
          {[['', 'Both'], ['incoming', 'Incoming'], ['outgoing', 'Outgoing']].map(([v, t]) => <button key={t} type="button" aria-pressed={d.direction === v} onClick={() => d.set('direction', v)}>{t}</button>)}
        </div>
        <div className="seg" role="group" aria-label="Sort">
          {[['recent', 'Newest'], ['risk', 'Riskiest']].map(([v, t]) => <button key={t} type="button" aria-pressed={d.sort === v} onClick={() => d.set('sort', v === 'risk' ? 'risk' : '')}>{t}</button>)}
        </div>
      </div>
      {d.rows.length === 0 ? <div className="sf-calm">{d.loading ? 'Loading calls…' : 'No calls match. Try another card or period.'}</div>
        : <div className="sf-grid">{d.rows.map((c) => <CallCard key={c.id} c={c} />)}</div>}
      <Pager d={d} />
    </div>
  );
}
