import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Phone, Search, Sparkles, Users, X } from 'lucide-react';
import { fetchCalls } from '../../api';
import RangePicker from '../../components/RangePicker';
import { Avatar, Delta, RISK_META } from '../../components/ui';
import { DirIcon, Level, Pager, dirLabel, riskVar } from '../../components/kit';
import { useCallsData, useDashData, greet, pct, rangeWords, who } from '../../lib/data';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration, prettyCategory, riskOf } from '../../lib/format';
import { buildInsights } from './Command';
import './triage.css';

/* Design 9 · Vibrant: a gradient banner, big rounded risk tiles and icon cards. No charts.
   The gradient and accents follow the Appearance swatches; text keeps its normal colour. */

export function Dashboard() {
  const d = useDashData();
  const navigate = useNavigate();
  const { p, prev, range, data } = d;
  const intel = data?.intelligence || {};
  const days = data?.daily_trend || [];
  const vs = range.key === 'all' ? '' : 'vs previous period';
  const words = rangeWords(range);
  const analysed = p.analysed ?? 0;
  const urgent = d.countOf('CRITICAL') + d.countOf('HIGH');
  const insights = buildInsights({ p, prev, d, intel, days, urgent, analysed });
  const findingsTotal = d.categories.reduce((n, c) => n + c.count, 0);

  const q = intel.avg_quality_score ?? 0;
  const salesPct = pct(intel.sales_ready || 0, intel.sales_total || 0);
  const supPct = pct(intel.support_resolved || 0, intel.support_total || 0);
  const sentTotal = (intel.sent_pos || 0) + (intel.sent_neu || 0) + (intel.sent_neg || 0);
  const pipeTotal = (intel.completed || 0) + (intel.processing || 0) + (intel.pending || 0) + (intel.failed || 0);
  const cards = [
    ['var(--primary)', 'Quality score', intel.quality_scored_calls ? `${q}` : '–', intel.quality_scored_calls ? `out of 100 · ${intel.quality_scored_calls} calls scored` : 'Pending re-analysis', !intel.quality_scored_calls ? null : q >= 75 ? ['Good', 'good'] : q >= 50 ? ['Moderate', 'warn'] : ['Needs review', 'bad']],
    ['var(--series-1)', 'Sales readiness', intel.sales_total ? `${salesPct}%` : '–', intel.sales_total ? `${intel.sales_ready ?? 0} of ${intel.sales_total} sales calls` : 'No sales calls yet', !intel.sales_total ? null : salesPct >= 70 ? ['Strong', 'good'] : salesPct >= 45 ? ['Moderate', 'warn'] : ['Low', 'bad']],
    ['var(--success)', 'Support resolved', intel.support_total ? `${supPct}%` : '–', intel.support_total ? `${intel.support_resolved ?? 0} of ${intel.support_total} · ${supPct >= 80 ? 'meets' : 'below'} 80% target` : 'No support calls yet', !intel.support_total ? null : supPct >= 80 ? ['Meets target', 'good'] : ['Below target', 'bad']],
    ['var(--series-2)', 'Positive sentiment', sentTotal ? `${pct(intel.sent_pos || 0, sentTotal)}%` : '–', sentTotal ? `${intel.sent_neu || 0} neutral · ${intel.sent_neg || 0} negative` : 'No sentiment data yet'],
    ['var(--risk-critical)', 'Red flags', `${intel.red_flag_count ?? 0}`, (intel.red_flag_types || []).slice(0, 2).map((c) => `${prettyCategory(c.category)} ${c.count}`).join(' · ') || 'None recorded'],
    ['var(--risk-low)', 'Analysis progress', `${pct(intel.completed || 0, pipeTotal)}%`, `${intel.processing ?? 0} processing · ${intel.pending ?? 0} pending · ${intel.failed ?? 0} failed`],
  ];

  return (
    <div className="tg">
      {d.error && <div className="alert">{d.error}. Make sure the backend API is running.</div>}

      <section className="tg-banner">
        <div className="tg-banner-top">
          <span className="tg-pillnote"><Sparkles size={14} />{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          <div className="tg-range"><RangePicker range={range} params={d.params} setParams={d.setParams} /></div>
        </div>
        <h1>{greet()}. {urgent > 0 ? <>{urgent} {urgent === 1 ? 'call needs' : 'calls need'} your attention.</> : 'No calls need urgent attention.'}</h1>
        <p>{d.loading ? 'Loading the latest analysis…' : `${p.calls ?? 0} calls in ${words}. ${d.flagged} flagged, ${pct(analysed, p.calls)}% analysed, ${d.today?.calls ?? 0} so far today.`}</p>
        <div className="tg-actions">
          <Link to={d.linkTo({ sort: 'risk' })} className="tg-btn solid">Review flagged calls <ArrowRight size={15} /></Link>
          <Link to="/calls" className="tg-btn">Open call log</Link>
        </div>
        <div className="tg-glass">
          <div><span>Calls recorded</span><b>{p.calls ?? 0}</b><Delta now={p.calls} prev={prev?.calls} neutral label={vs} /></div>
          <div><span>High-risk calls</span><b>{p.high_risk ?? 0}</b><Delta now={p.high_risk} prev={prev?.high_risk} upIsBad label={vs} /></div>
          <div><span>Average risk score</span><b>{p.avg_score ?? 0}<small>/100</small></b><Delta now={p.avg_score} prev={prev?.avg_score} upIsBad label={vs} /></div>
          <div><span>Average call length</span><b>{fmtDuration(p.avg_duration_s)}</b><em>{d.dir.in} in · {d.dir.out} out</em></div>
        </div>
      </section>

      <section aria-label="Risk levels">
        <div className="tg-risks">
          {RISK_LEVELS.map((l) => {
            const { label } = RISK_META[l];
            return (
              <button key={l} type="button" className="tg-risk" style={{ '--c': riskVar(l) }} onClick={() => navigate(d.linkTo({ risk_level: l }))} aria-label={`${d.countOf(l)} ${label} calls. Open the call log.`}>
                <span className="tg-risk-l"><i />{label}</span>
                <b>{d.countOf(l)}</b>
                <small>{pct(d.countOf(l), analysed)}% of analysed</small>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="Call intelligence">
        <div className="tg-sect"><h2>Call intelligence</h2><span>Quality, sales, support and sentiment</span></div>
        <div className="tg-icards">
          {cards.map(([c, t, v, n, chip]) => (
            <article key={t} className="tg-icard" style={{ '--c': c }}>
              <div><span className="tg-icard-t">{t}{chip && <em className={chip[1]}>{chip[0]}</em>}</span><b>{v}</b><small>{n}</small></div>
            </article>
          ))}
        </div>
      </section>

      <div className="tg-split">
        <section>
          <div className="tg-sect"><h2>Needs attention</h2><Link to={d.linkTo({ sort: 'risk' })} className="tg-link">All flagged calls <ArrowRight size={14} /></Link></div>
          <div className="tg-stack">
            {d.alerts.length === 0 ? <p className="tg-none tg-wide">Nothing flagged in {words}.</p> : d.alerts.slice(0, 5).map((c) => (
              <Link key={c.id} to={`/calls/${c.id}`} className="tg-alert" style={{ '--c': riskVar(riskOf(c)) }}>
                <span className="tg-badge">{c.score}</span>
                <span className="tg-alert-main"><b>{who(c)}</b><small>{c.one_line_summary || c.summary || 'No summary yet.'}</small></span>
                <span className="tg-alert-end"><Level call={c} /><small>{fmtDateTime(callTime(c))}</small></span>
              </Link>
            ))}
          </div>
        </section>
        <section>
          <div className="tg-sect"><h2>Top findings</h2><span>{findingsTotal} in total</span></div>
          <div className="tg-panel">
            {d.categories.length === 0 ? <p className="tg-none">None in {words}.</p> : (
              <ol className="tg-rank">{d.categories.slice(0, 5).map((c, i) => <li key={c.category}><em>{i + 1}</em><span>{prettyCategory(c.category)}</span><b>{c.count}</b><small>{pct(c.count, findingsTotal)}%</small></li>)}</ol>
            )}
          </div>
          <div className="tg-sect tg-gap"><h2>Latest calls</h2><Link to="/calls" className="tg-link">Call log <ArrowRight size={14} /></Link></div>
          <div className="tg-panel tg-latest">
            {d.recent.slice(0, 4).map((c) => (
              <Link key={c.id} to={`/calls/${c.id}`} style={{ '--c': riskVar(riskOf(c)) }}>
                <span className="tg-dot" /><span><b>{who(c)}</b><small>{fmtDateTime(callTime(c))}</small></span><Level call={c} />
              </Link>
            ))}
          </div>
        </section>
      </div>

      <section aria-label="Insights">
        <div className="tg-sect"><h2>Insights</h2><span>Worked out from {words}</span></div>
        <div className="tg-insights">
          {insights.map((i) => <article key={i.title} className={i.tone}><b>{i.title}</b><p>{i.body}</p></article>)}
        </div>
      </section>
    </div>
  );
}

const WORST = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'CLEAN'];

/** Calls grouped by contact for the current filters (latest 200 calls). */
function useContacts(d, enabled) {
  const [rows, setRows] = useState(null);
  const [capped, setCapped] = useState(false);
  const start = d.range.start === 'all' ? '' : d.range.start;
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    fetchCalls({ search: d.q, risk_level: d.risk, direction: d.direction, status: d.status, order: d.sort, start, end: d.range.end, limit: 200, offset: 0 })
      .then((r) => {
        if (!alive) return;
        const by = new Map();
        (r.items || []).forEach((c) => {
          const key = c.phone_number || c.contact_name || `call-${c.id}`;
          const g = by.get(key) || { key, name: c.contact_name, number: c.phone_number, calls: 0, scored: 0, sum: 0, high: 0, worst: 'CLEAN', last: null, inn: 0, out: 0 };
          g.calls += 1;
          if (c.score != null) { g.scored += 1; g.sum += Number(c.score); }
          const lvl = riskOf(c);
          if (lvl && ['CRITICAL', 'HIGH'].includes(lvl)) g.high += 1;
          if (lvl && WORST.indexOf(lvl) < WORST.indexOf(g.worst)) g.worst = lvl;
          if (!g.name && c.contact_name) g.name = c.contact_name;
          const t = callTime(c);
          if (t && (!g.last || t > g.last)) g.last = t;
          if (c.direction === 'outgoing') g.out += 1; else g.inn += 1;
          by.set(key, g);
        });
        setRows([...by.values()].sort((a, b) => b.high - a.high || (b.scored ? b.sum / b.scored : 0) - (a.scored ? a.sum / a.scored : 0) || b.calls - a.calls));
        setCapped((r.total ?? 0) > 200);
      })
      .catch(() => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, [enabled, d.q, d.risk, d.direction, d.status, d.sort, start, d.range.end, d.tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return { rows, capped };
}

export function Calls() {
  const d = useCallsData({ pageSize: 18 });
  const navigate = useNavigate();
  const [view, setView] = useState('calls');
  const contacts = useContacts(d, view === 'contacts');
  const chips = [
    d.risk && [`${RISK_META[d.risk]?.label} risk`, () => d.set('risk_level', '')],
    d.direction && [d.direction === 'outgoing' ? 'Outgoing' : 'Incoming', () => d.set('direction', '')],
    d.status && [d.status === 'not_analysed' ? 'Not analysed' : d.status[0].toUpperCase() + d.status.slice(1), () => d.set('status', '')],
    d.sort === 'risk' && ['Highest risk first', () => d.set('sort', '')],
    d.q && [`“${d.q}”`, () => { d.setText(''); d.set('search', ''); }],
  ].filter(Boolean);

  return (
    <div className="tg">
      <section className="tg-banner slim">
        <div className="tg-banner-top">
          <span className="tg-pillnote"><Sparkles size={14} />Call log</span>
          <div className="tg-range"><RangePicker range={d.range} params={d.params} setParams={d.setParams} /></div>
        </div>
        <h1>{d.loading ? 'Calls' : `${d.total} ${d.total === 1 ? 'call' : 'calls'}`}</h1>
        <p>{rangeWords(d.range)}{d.filtered ? ' · filtered' : ''}</p>
      </section>

      <div className="tg-pills" role="group" aria-label="Filter by risk level">
        <button type="button" aria-pressed={!d.risk} onClick={() => d.set('risk_level', '')}>All <b>{d.period?.calls ?? '–'}</b></button>
        {RISK_LEVELS.map((l) => <button key={l} type="button" aria-pressed={d.risk === l} style={{ '--c': riskVar(l) }} onClick={() => d.set('risk_level', d.risk === l ? '' : l)}><i />{RISK_META[l].label}<b>{d.countOf(l)}</b></button>)}
      </div>

      <div className="tg-toolbar">
        <div className="tg-switch" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'calls'} onClick={() => setView('calls')}><Phone size={14} /> Calls</button>
          <button type="button" aria-pressed={view === 'contacts'} onClick={() => setView('contacts')}><Users size={14} /> By contact</button>
        </div>
        <label className="search"><Search size={15} /><input type="search" placeholder="Search name, number or summary" value={d.text} onChange={(e) => d.setText(e.target.value)} aria-label="Search calls" /></label>
        <select className="select" value={d.direction} onChange={(e) => d.set('direction', e.target.value)} aria-label="Direction"><option value="">All directions</option><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option></select>
        <select className="select" value={d.status} onChange={(e) => d.set('status', e.target.value)} aria-label="Analysis"><option value="">Any analysis state</option><option value="completed">Analysed</option><option value="not_analysed">Not analysed</option><option value="failed">Failed</option></select>
        <select className="select" value={d.sort} onChange={(e) => d.set('sort', e.target.value === 'risk' ? 'risk' : '')} aria-label="Sort"><option value="recent">Newest first</option><option value="risk">Highest risk first</option></select>
      </div>
      {chips.length > 0 && (
        <div className="tg-chipbar">
          {chips.map(([t, off]) => <button key={t} type="button" onClick={off}>{t}<X size={12} aria-label={`Remove ${t}`} /></button>)}
          <button type="button" className="tg-clear" onClick={d.clear}>Clear all</button>
        </div>
      )}
      {d.error && <div className="alert">{d.error}</div>}

      {view === 'calls' ? (
        <>
          {d.rows.length === 0 ? <p className="tg-none tg-wide">{d.loading ? 'Loading…' : 'No calls match these filters.'}</p> : (
            <div className="tg-grid">
              {d.rows.map((c) => (
                <button key={c.id} type="button" className="tg-call" onClick={() => navigate(`/calls/${c.id}`)} style={{ '--c': riskVar(riskOf(c)) }}>
                  <span className="tg-call-top"><span className="tg-badge">{c.score ?? '–'}</span><Level call={c} /></span>
                  <span className="tg-call-who"><Avatar name={c.contact_name} number={c.phone_number} /><span><b>{who(c)}</b><small>{c.contact_name ? c.phone_number : ''}</small></span></span>
                  <span className="tg-call-sum">{c.one_line_summary || c.summary || 'No summary yet.'}</span>
                  <span className="tg-call-meta"><DirIcon call={c} size={12} />{dirLabel(c)} · {fmtDuration(c.duration_s)}<small>{fmtDateTime(callTime(c))}</small></span>
                </button>
              ))}
            </div>
          )}
          <Pager d={d} />
        </>
      ) : (
        <section className="tg-card tg-flush">
          {contacts.rows === null ? <p className="tg-none">Loading…</p> : contacts.rows.length === 0 ? <p className="tg-none">No contacts match these filters.</p> : (
            <div className="tg-scroll">
              <table className="tg-table">
                <thead><tr><th>Contact</th><th className="num">Calls</th><th className="num">Critical / High</th><th>Worst level</th><th className="num">Avg score</th><th>In / out</th><th>Last call</th></tr></thead>
                <tbody>
                  {contacts.rows.map((g) => (
                    <tr key={g.key} tabIndex={0} onClick={() => { d.setText(g.number || g.name || ''); setView('calls'); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') { d.setText(g.number || g.name || ''); setView('calls'); } }} title="Show this contact's calls">
                      <td><span className="tg-call-who"><Avatar name={g.name} number={g.number} /><span><b>{g.name || g.number || 'Unknown'}</b><small>{g.name ? g.number : ''}</small></span></span></td>
                      <td className="num strong">{g.calls}</td><td className={`num strong ${g.high ? 'hot' : ''}`}>{g.high}</td>
                      <td><Level level={g.worst} /></td><td className="num">{g.scored ? Math.round(g.sum / g.scored) : '–'}</td>
                      <td>{g.inn} / {g.out}</td><td className="nowrap">{fmtDateTime(g.last)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="tg-foot">{contacts.rows ? `${contacts.rows.length} contacts` : ''}{contacts.capped ? ' · based on the latest 200 matching calls' : ''}. Select a contact to see their calls.</p>
        </section>
      )}
    </div>
  );
}
