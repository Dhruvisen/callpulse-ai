import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import IntelligenceCards from '../../components/IntelligenceCards';
import RangePicker from '../../components/RangePicker';
import { Level, Pager, dirLabel, riskVar } from '../../components/kit';
import { useCallsData, useDashData, pct, rangeWords, who } from '../../lib/data';
import { RISK_LEVELS, callTime, fmtDuration, prettyCategory, riskOf } from '../../lib/format';
import { iso } from '../../lib/range';

/* Design 5 · Minimal: editorial. Big type, thin rules, no boxes. The call log is a timeline by day. */

const time = (c) => callTime(c)?.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) || '';
const dayTitle = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

export function Dashboard() {
  const d = useDashData();
  const { p, range } = d;
  return (
    <div className="mn">
      {d.error && <div className="alert">{d.error}. Make sure the backend API is running.</div>}
      <header className="mn-head">
        <span className="mn-kicker">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
        <h1>Call risk, {rangeWords(range)}</h1>
        <RangePicker range={range} params={d.params} setParams={d.setParams} />
      </header>

      <div className="mn-figs">
        {[['calls recorded', p.calls ?? 0], ['high-risk', p.high_risk ?? 0], ['average score', p.avg_score ?? 0], ['analysed', `${pct(p.analysed, p.calls)}%`]].map(([k, v]) => (
          <div key={k}><b>{d.loading ? '–' : v}</b><span>{k}</span></div>
        ))}
      </div>

      <IntelligenceCards data={d.data} rangeLabel={rangeWords(range)} />

      <div className="mn-cols">
        <section>
          <h2>Flagged</h2>
          {d.alerts.length === 0 ? <p className="mn-quiet">Nothing flagged in {rangeWords(range)}.</p> : d.alerts.map((c) => (
            <Link key={c.id} to={`/calls/${c.id}`} className="mn-entry">
              <span className="mn-num" style={{ color: `rgb(${riskVar(riskOf(c))})` }}>{c.score}</span>
              <span><b>{who(c)}</b> <Level call={c} /><p>{c.one_line_summary || c.summary}</p></span>
            </Link>
          ))}
        </section>
        <section>
          <h2>Findings</h2>
          {d.categories.length === 0 ? <p className="mn-quiet">None.</p> : (
            <ol className="mn-ol">{d.categories.slice(0, 6).map((c) => <li key={c.category}>{prettyCategory(c.category)} <span>{c.count}</span></li>)}</ol>
          )}
          <h2>By level</h2>
          <ol className="mn-ol plain">{RISK_LEVELS.map((l) => <li key={l}><Link to={d.linkTo({ risk_level: l })}><Level level={l} /></Link> <span>{d.countOf(l)}</span></li>)}</ol>
        </section>
        <section>
          <h2>Latest</h2>
          {d.recent.slice(0, 7).map((c) => (
            <Link key={c.id} to={`/calls/${c.id}`} className="mn-line"><span>{time(c)}</span><b>{who(c)}</b><Level call={c} /></Link>
          ))}
          <Link to="/calls" className="mn-more">The full call log →</Link>
        </section>
      </div>
    </div>
  );
}

export function Calls() {
  const d = useCallsData({ pageSize: 50, fallback: '30d' });
  const days = [...d.daily].filter((x) => x.calls).slice(-10);
  // group by the real call day (from the recording name), newest day first; keep the chosen order inside a day
  const byDay = new Map();
  for (const c of d.rows) {
    const t = callTime(c); const key = t ? iso(t) : 'unknown';
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(c);
  }
  const groups = [...byDay.entries()].sort(([a], [b]) => (a === 'unknown' ? 1 : b === 'unknown' ? -1 : b.localeCompare(a)))
    .map(([key, items]) => ({ key, items: d.sort === 'risk' ? items : [...items].sort((x, y) => (callTime(y) || 0) - (callTime(x) || 0)) }));
  const oneDay = d.range.key === 'custom' && d.range.from === d.range.to ? d.range.from : '';
  return (
    <div className="mn">
      <header className="mn-head">
        <span className="mn-kicker">Call log</span>
        <h1>{oneDay ? dayTitle(oneDay) : `Every call, ${rangeWords(d.range)}`}</h1>
        <RangePicker range={d.range} params={d.params} setParams={d.setParams} />
      </header>
      {d.error && <div className="alert">{d.error}</div>}

      {days.length > 0 && (
        <div className="mn-days" role="group" aria-label="Pick a day">
          {days.map((x) => (
            <button key={x.date} type="button" aria-pressed={oneDay === x.date} onClick={() => d.setMany({ range: 'custom', from: x.date, to: x.date })}>
              <small>{new Date(`${x.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short' })}</small>
              <b>{Number(x.date.slice(8))}</b>
              <small>{x.calls} {x.calls === 1 ? 'call' : 'calls'}</small>
            </button>
          ))}
        </div>
      )}

      <div className="mn-filter">
        <label className="mn-search"><Search size={15} /><input type="search" placeholder="Search" value={d.text} onChange={(e) => d.setText(e.target.value)} aria-label="Search calls" /></label>
        {[['', 'All'], ...RISK_LEVELS.map((l) => [l, l[0] + l.slice(1).toLowerCase()])].map(([v, t]) => (
          <button key={t} type="button" className="mn-word" aria-pressed={d.risk === v} onClick={() => d.set('risk_level', v)}>{t}{v && <sup>{d.countOf(v)}</sup>}</button>
        ))}
        <span className="mn-sep" />
        {[['', 'Both ways'], ['incoming', 'Incoming'], ['outgoing', 'Outgoing']].map(([v, t]) => (
          <button key={t} type="button" className="mn-word" aria-pressed={d.direction === v} onClick={() => d.set('direction', v)}>{t}</button>
        ))}
      </div>

      {groups.length === 0 && <p className="mn-quiet">{d.loading ? 'Loading…' : 'No calls match.'}</p>}
      {groups.map((g) => (
        <section key={g.key} className="mn-day">
          <h2>{g.key === 'unknown' ? 'Unknown date' : dayTitle(g.key)} <span>{g.items.length} {g.items.length === 1 ? 'call' : 'calls'}</span></h2>
          {g.items.map((c) => (
            <Link key={c.id} to={`/calls/${c.id}`} className="mn-ev">
              <span className="mn-t">{time(c)}</span>
              <span className="mn-dot" style={{ background: `rgb(${riskVar(riskOf(c))})` }} />
              <span className="mn-ev-main"><b>{who(c)}</b> <small>{dirLabel(c)} · {fmtDuration(c.duration_s)}</small><p>{c.one_line_summary || c.summary || 'No summary yet.'}</p></span>
              <span className="mn-ev-end"><b>{c.score ?? '–'}</b><Level call={c} /></span>
            </Link>
          ))}
        </section>
      ))}
      {d.pages > 1 && <Pager d={d} />}
    </div>
  );
}
