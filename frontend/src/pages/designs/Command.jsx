import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Search, X } from 'lucide-react';
import { fetchCalls } from '../../api';
import RangePicker from '../../components/RangePicker';
import { Avatar, Delta, RISK_META } from '../../components/ui';
import { DirIcon, Level, Pager, dirLabel, riskVar } from '../../components/kit';
import { useCallsData, useDashData, greet, pct, rangeWords, who } from '../../lib/data';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration, prettyCategory, riskOf } from '../../lib/format';

/* Design 8 · Board: no charts. The dashboard is a board with one lane per risk level (worst first),
   the call log is a day-by-day timeline. Own white + electric-blue palette in command.css. */

const LANE_SIZE = 3;
const num = (v) => Number(v) || 0;
const day = (s) => new Date(`${s}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function useLanes(range, tick) {
  const [lanes, setLanes] = useState({});
  useEffect(() => {
    let alive = true;
    const start = range.key === 'all' ? '' : range.start;
    Promise.all(RISK_LEVELS.map((l) => fetchCalls({ risk_level: l, order: 'risk', limit: LANE_SIZE, start, end: range.end })
      .then((r) => [l, { items: r.items || [], total: r.total ?? 0 }])))
      .then((rows) => { if (alive) setLanes(Object.fromEntries(rows)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [range.start, range.end, range.key, tick]);
  return lanes;
}

function dayLabel(date) {
  const d = new Date(date); const t = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  const y = new Date(t); y.setDate(t.getDate() - 1);
  if (same(d, t)) return 'Today';
  if (same(d, y)) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Plain-language findings worked out from the numbers on screen. */
export function buildInsights({ p, prev, d, intel, days, urgent, analysed }) {
  const out = [];
  const add = (tone, title, body) => out.push({ tone, title, body });
  if (prev && prev.avg_score != null) {
    const diff = p.avg_score - prev.avg_score;
    add(diff > 2 ? 'bad' : diff < -2 ? 'good' : 'flat', 'Risk trend', diff === 0 ? `Average risk score is ${p.avg_score}, unchanged from the previous period.` : `Average risk score is ${p.avg_score}, ${diff > 0 ? 'up' : 'down'} ${Math.abs(Math.round(diff * 10) / 10)} from the previous period (${prev.avg_score}).`);
  }
  add(urgent ? 'bad' : 'good', 'Escalation rate', analysed ? `${urgent} of ${analysed} analysed calls (${pct(urgent, analysed)}%) are Critical or High risk.` : 'No analysed calls yet.');
  const active = days.filter((x) => num(x.calls) > 0);
  if (active.length) {
    const busy = active.reduce((a, b) => (num(b.calls) > num(a.calls) ? b : a));
    const risky = active.reduce((a, b) => (num(b.critical) + num(b.high) > num(a.critical) + num(a.high) ? b : a));
    add('flat', 'Busiest day', `${day(busy.date)} had the most calls: ${busy.calls}, with an average risk score of ${busy.avg_score}.`);
    if (num(risky.critical) + num(risky.high) > 0) add('bad', 'Riskiest day', `${day(risky.date)} had ${num(risky.critical) + num(risky.high)} Critical or High calls out of ${risky.calls}.`);
    const perDay = Math.round((p.calls / Math.max(1, days.length)) * 10) / 10;
    add('flat', 'Daily volume', `About ${perDay} calls a day across ${days.length} days. Today has ${d.today?.calls ?? 0} so far.`);
  }
  const top = d.categories[0];
  if (top) {
    const all = d.categories.reduce((n, c) => n + c.count, 0);
    add('warn', 'Most common finding', `${prettyCategory(top.category)} appears ${top.count} ${top.count === 1 ? 'time' : 'times'}, ${pct(top.count, all)}% of all findings.`);
  }
  const neg = intel.sent_neg || 0; const sentTotal = (intel.sent_pos || 0) + (intel.sent_neu || 0) + neg;
  if (sentTotal) add(neg > (intel.sent_pos || 0) ? 'bad' : 'good', 'Customer mood', `${intel.sent_pos || 0} ${(intel.sent_pos || 0) === 1 ? 'customer' : 'customers'} ended positive, ${intel.sent_neu || 0} neutral and ${neg} negative.`);
  const gap = (p.calls ?? 0) - (p.analysed ?? 0);
  add(gap > 0 ? 'warn' : 'good', 'Analysis coverage', gap > 0 ? `${gap} ${gap === 1 ? 'call is' : 'calls are'} not analysed yet (${pct(p.analysed, p.calls)}% covered), with ${intel.failed ?? 0} failed.` : 'Every call in this period has been analysed.');
  const outPct = pct(d.dir.out, d.dir.in + d.dir.out);
  add('flat', 'Call direction', `${d.dir.in} incoming and ${d.dir.out} outgoing (${outPct}% outgoing). Average call length is ${fmtDuration(p.avg_duration_s)}.`);
  return out;
}

export function Dashboard() {
  const d = useDashData();
  const navigate = useNavigate();
  const lanes = useLanes(d.range, d.tick);
  const { p, prev, range, data } = d;
  const intel = data?.intelligence || {};
  const days = data?.daily_trend || [];
  const vs = range.key === 'all' ? '' : 'vs previous period';
  const words = rangeWords(range);
  const analysed = p.analysed ?? 0;
  const urgent = d.countOf('CRITICAL') + d.countOf('HIGH');
  const insights = buildInsights({ p, prev, d, intel, days, urgent, analysed });

  const q = intel.avg_quality_score ?? 0;
  const salesPct = pct(intel.sales_ready || 0, intel.sales_total || 0);
  const supPct = pct(intel.support_resolved || 0, intel.support_total || 0);
  const sentTotal = (intel.sent_pos || 0) + (intel.sent_neu || 0) + (intel.sent_neg || 0);
  const flags = intel.red_flag_types?.length ? intel.red_flag_types : [];
  const findingsTotal = d.categories.reduce((n, c) => n + c.count, 0);
  const pipeTotal = (intel.completed || 0) + (intel.processing || 0) + (intel.pending || 0) + (intel.failed || 0);
  const tableDays = days.filter((x) => num(x.calls) > 0).slice().reverse();

  const facts = [
    ['Quality score', intel.quality_scored_calls ? `${q}/100` : '–', intel.quality_scored_calls ? `${q >= 75 ? 'Good' : q >= 50 ? 'Moderate' : 'Needs review'} · ${intel.quality_scored_calls} calls scored` : 'Pending re-analysis'],
    ['Sales readiness', intel.sales_total ? `${salesPct}%` : '–', intel.sales_total ? `${intel.sales_ready ?? 0} of ${intel.sales_total} sales calls closing well` : 'No sales calls yet'],
    ['Support resolved', intel.support_total ? `${supPct}%` : '–', intel.support_total ? `${intel.support_resolved ?? 0} of ${intel.support_total} · ${supPct >= 80 ? 'meets' : 'below'} the 80% target` : 'No support calls yet'],
    ['Positive sentiment', sentTotal ? `${pct(intel.sent_pos || 0, sentTotal)}%` : '–', sentTotal ? `${intel.sent_pos || 0} positive · ${intel.sent_neu || 0} neutral · ${intel.sent_neg || 0} negative` : 'No sentiment data yet'],
    ['Red flags', intel.red_flag_count ?? 0, flags.length ? `${flags.length} types found` : 'None recorded'],
    ['Analysis progress', `${pct(intel.completed || 0, pipeTotal)}%`, `${intel.completed ?? 0} done · ${intel.processing ?? 0} processing · ${intel.pending ?? 0} pending · ${intel.failed ?? 0} failed`],
  ];

  return (
    <div className="bd8">
      {d.error && <div className="alert">{d.error}. Make sure the backend API is running.</div>}

      <header className="bd8-head">
        <div>
          <h1>{greet()}</h1>
          <p>{d.loading ? 'Loading the latest analysis…' : urgent > 0 ? `${urgent} ${urgent === 1 ? 'call needs' : 'calls need'} attention in ${words}.` : `No urgent calls in ${words}.`}</p>
        </div>
        <RangePicker range={range} params={d.params} setParams={d.setParams} />
      </header>

      <dl className="bd8-strip">
        <div><dt>Calls</dt><dd>{p.calls ?? 0}</dd><Delta now={p.calls} prev={prev?.calls} neutral label={vs} /></div>
        <div><dt>High-risk</dt><dd>{p.high_risk ?? 0}</dd><Delta now={p.high_risk} prev={prev?.high_risk} upIsBad label={vs} /></div>
        <div><dt>Average risk score</dt><dd>{p.avg_score ?? 0}</dd><Delta now={p.avg_score} prev={prev?.avg_score} upIsBad label={vs} /></div>
        <div><dt>Analysed</dt><dd>{pct(analysed, p.calls)}%</dd><span>{d.notAnalysed} not analysed</span></div>
        <div><dt>Today</dt><dd>{d.today?.calls ?? 0}</dd><span>{d.today?.high_risk ?? 0} high-risk</span></div>
        <div><dt>Average call</dt><dd>{fmtDuration(p.avg_duration_s)}</dd><Delta now={p.avg_duration_s} prev={prev?.avg_duration_s} neutral label={vs} /></div>
      </dl>

      <section aria-label="Key insights">
        <div className="bd8-sect"><h2>Key insights</h2><span>Worked out from {words}</span></div>
        <div className="bd8-insights">
          {insights.map((i) => <article key={i.title} className={i.tone}><b>{i.title}</b><p>{i.body}</p></article>)}
        </div>
      </section>

      <section aria-label="Calls by risk level">
        <div className="bd8-sect"><h2>Risk board</h2><span>Highest scores first in each lane</span></div>
        <div className="bd8-board">
          {RISK_LEVELS.map((l) => {
            const { icon: Icon, label } = RISK_META[l];
            const lane = lanes[l];
            const total = lane?.total ?? d.countOf(l);
            return (
              <div key={l} className="bd8-lane" style={{ '--c': riskVar(l) }}>
                <header>
                  <span><Icon size={15} strokeWidth={2.4} />{label}</span><b>{total}</b>
                </header>
                <p className="bd8-share">{pct(total, analysed)}% of analysed calls</p>
                <div className="bd8-cards">
                  {!lane ? <p className="bd8-empty">Loading…</p> : lane.items.length === 0 ? <p className="bd8-empty">No {label.toLowerCase()} calls.</p> : lane.items.map((c) => (
                    <Link key={c.id} to={`/calls/${c.id}`} className="bd8-card">
                      <div><b>{who(c)}</b><span className="bd8-score">{c.score ?? '–'}</span></div>
                      <p>{c.one_line_summary || c.summary || 'No summary yet.'}</p>
                      <small><DirIcon call={c} size={12} />{fmtDateTime(callTime(c))} · {fmtDuration(c.duration_s)}</small>
                    </Link>
                  ))}
                </div>
                {total > LANE_SIZE && <button type="button" className="bd8-all" onClick={() => navigate(d.linkTo({ risk_level: l, sort: 'risk' }))}>View all {total} <ArrowRight size={13} /></button>}
              </div>
            );
          })}
        </div>
      </section>

      <section aria-label="Call intelligence">
        <div className="bd8-sect"><h2>Call intelligence</h2><span>Quality, sales, support and sentiment</span></div>
        <div className="bd8-facts">
          {facts.map(([t, v, n]) => <div key={t}><span>{t}</span><b>{v}</b><small>{n}</small></div>)}
        </div>
      </section>

      <div className="bd8-two">
        <section aria-label="Top findings">
          <div className="bd8-sect"><h2>Top findings</h2><span>{findingsTotal} in total</span></div>
          {d.categories.length === 0 ? <p className="bd8-box muted">No findings in {words}.</p> : (
            <ol className="bd8-rank">
              {d.categories.map((c, i) => (
                <li key={c.category}><em>{i + 1}</em><span>{prettyCategory(c.category)}</span><b>{c.count}</b><small>{pct(c.count, findingsTotal)}%</small></li>
              ))}
            </ol>
          )}
          {flags.length > 0 && (
            <div className="bd8-tags"><span>Red flag types</span>{flags.map((c) => <em key={c.category}>{prettyCategory(c.category)} <b>{c.count}</b></em>)}</div>
          )}
        </section>

        <section aria-label="Latest calls">
          <div className="bd8-sect"><h2>Latest calls</h2><Link to="/calls" className="bd8-link">Open call log <ArrowRight size={13} /></Link></div>
          <ul className="bd8-latest">
            {d.recent.slice(0, 7).map((c) => (
              <li key={c.id}>
                <Link to={`/calls/${c.id}`} style={{ '--c': riskVar(riskOf(c)) }}>
                  <span className="bd8-score">{c.score ?? '–'}</span>
                  <span><b>{who(c)}</b><small>{fmtDateTime(callTime(c))}</small></span>
                  <Level call={c} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-label="Day by day">
        <div className="bd8-sect"><h2>Day by day</h2><span>Newest first, days with calls only</span></div>
        {tableDays.length === 0 ? <p className="bd8-box muted">No calls in {words}.</p> : (
          <div className="bd8-tablewrap">
            <table className="bd8-table">
              <thead><tr><th>Date</th><th>Calls</th><th>Avg score</th><th>Critical</th><th>High</th><th>Medium</th><th>Low</th><th>Clean</th><th>Not analysed</th></tr></thead>
              <tbody>
                {tableDays.map((x) => (
                  <tr key={x.date} onClick={() => navigate(`/calls?${new URLSearchParams({ range: 'custom', from: x.date, to: x.date })}`)} tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && navigate(`/calls?${new URLSearchParams({ range: 'custom', from: x.date, to: x.date })}`)}>
                    <th scope="row">{day(x.date)}</th><td>{x.calls}</td><td>{x.avg_score}</td>
                    {['critical', 'high', 'medium', 'low', 'clean'].map((k) => <td key={k} className={num(x[k]) ? `has ${k}` : 'zero'}>{num(x[k])}</td>)}
                    <td className={num(x.not_analysed) ? 'has na' : 'zero'}>{num(x.not_analysed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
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

  // Group the page by calendar day. When sorted by risk the order is kept as one group.
  const groups = [];
  d.rows.forEach((c) => {
    const key = d.sort === 'risk' ? 'Highest risk first' : dayLabel(callTime(c));
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.rows.push(c); else groups.push({ key, rows: [c] });
  });

  return (
    <div className="bd8">
      <header className="bd8-head">
        <div><h1>Calls</h1><p>{d.loading ? 'Loading…' : `${d.total} ${d.total === 1 ? 'call' : 'calls'} in ${rangeWords(d.range)}`}</p></div>
        <RangePicker range={d.range} params={d.params} setParams={d.setParams} />
      </header>

      <div className="bd8-filters">
        <div className="bd8-tabs" role="group" aria-label="Risk level">
          <button type="button" aria-pressed={!d.risk} onClick={() => d.set('risk_level', '')}>All <b>{d.period?.calls ?? '–'}</b></button>
          {RISK_LEVELS.map((l) => {
            const { icon: Icon, label } = RISK_META[l];
            return <button key={l} type="button" aria-pressed={d.risk === l} style={{ '--c': riskVar(l) }} onClick={() => d.set('risk_level', d.risk === l ? '' : l)}><Icon size={13} strokeWidth={2.4} />{label} <b>{d.countOf(l)}</b></button>;
          })}
        </div>
        <div className="bd8-tools">
          <label className="search"><Search size={15} /><input type="search" placeholder="Search name, number or summary" value={d.text} onChange={(e) => d.setText(e.target.value)} aria-label="Search calls" /></label>
          <select className="select" value={d.direction} onChange={(e) => d.set('direction', e.target.value)} aria-label="Direction"><option value="">All directions</option><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option></select>
          <select className="select" value={d.status} onChange={(e) => d.set('status', e.target.value)} aria-label="Analysis"><option value="">Any analysis state</option><option value="completed">Analysed</option><option value="not_analysed">Not analysed</option><option value="failed">Failed</option></select>
          <select className="select" value={d.sort} onChange={(e) => d.set('sort', e.target.value === 'risk' ? 'risk' : '')} aria-label="Sort"><option value="recent">Newest first</option><option value="risk">Highest risk first</option></select>
        </div>
        {chips.length > 0 && (
          <div className="bd8-chips">
            {chips.map(([t, off]) => <button key={t} type="button" onClick={off}>{t}<X size={12} aria-label={`Remove ${t}`} /></button>)}
            <button type="button" className="bd8-clear" onClick={d.clear}>Clear all</button>
          </div>
        )}
      </div>
      {d.error && <div className="alert">{d.error}</div>}

      {d.rows.length === 0 ? <p className="muted bd8-none">{d.loading ? 'Loading…' : 'No calls match these filters.'}</p> : groups.map((g) => (
        <section key={g.key} className="bd8-day">
          <h2>{g.key}<span>{g.rows.length}</span></h2>
          <div className="bd8-list">
            {g.rows.map((c) => (
              <button key={c.id} type="button" className="bd8-item" onClick={() => navigate(`/calls/${c.id}`)} style={{ '--c': riskVar(riskOf(c)) }}>
                <span className="bd8-time">{new Date(callTime(c)).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                <span className="bd8-who"><Avatar name={c.contact_name} number={c.phone_number} /><span><b>{who(c)}</b><small>{c.contact_name ? c.phone_number : ''}</small></span></span>
                <span className="bd8-sum">{c.one_line_summary || c.summary || 'No summary yet.'}</span>
                <span className="bd8-meta"><DirIcon call={c} size={13} />{dirLabel(c)} · {fmtDuration(c.duration_s)}</span>
                <span className="bd8-end"><span className="bd8-score">{c.score ?? '–'}</span><Level call={c} /></span>
              </button>
            ))}
          </div>
        </section>
      ))}
      <Pager d={d} />
    </div>
  );
}
