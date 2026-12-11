import { useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import RangePicker from '../../components/RangePicker';
import { Delta, RISK_META } from '../../components/ui';
import { Level, riskVar } from '../../components/kit';
import { useDashData, greet, pct, rangeWords, who } from '../../lib/data';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration, prettyCategory, riskOf } from '../../lib/format';
import { buildInsights } from './Command';
import Scene3D from './Scene3D';
import { Calls as TriageCalls } from './Triage';
import './triage.css';
import './depth.css';

/* Design 10 · 3D. A live WebGL hero (Scene3D), cards that tilt toward the pointer, and raised "keycap" edges.
   The call list and call page reuse design 9's layouts with the depth styling from depth.css. */

const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Any element that tilts toward the pointer and shows a moving glare. Children with .d-pop float above it. */
function Tilt({ as: Tag = 'div', max = 9, className = '', children, ...rest }) {
  const ref = useRef(null);
  const move = (e) => {
    if (calm || !ref.current) return;
    const el = ref.current; const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5; const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `perspective(900px) rotateX(${(-py * max).toFixed(2)}deg) rotateY(${(px * max).toFixed(2)}deg) translateY(-3px)`;
    el.style.setProperty('--gx', `${(px + 0.5) * 100}%`);
    el.style.setProperty('--gy', `${(py + 0.5) * 100}%`);
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ''; };
  return <Tag ref={ref} className={`d-tilt ${className}`} onMouseMove={move} onMouseLeave={leave} onBlur={leave} {...rest}>{children}</Tag>;
}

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
  const counts = RISK_LEVELS.map((l) => d.countOf(l));

  const q = intel.avg_quality_score ?? 0;
  const salesPct = pct(intel.sales_ready || 0, intel.sales_total || 0);
  const supPct = pct(intel.support_resolved || 0, intel.support_total || 0);
  const sentTotal = (intel.sent_pos || 0) + (intel.sent_neu || 0) + (intel.sent_neg || 0);
  const pipeTotal = (intel.completed || 0) + (intel.processing || 0) + (intel.pending || 0) + (intel.failed || 0);
  const cards = [
    ['var(--primary)', 'Quality score', intel.quality_scored_calls ? `${q}` : '–', intel.quality_scored_calls ? `out of 100 · ${intel.quality_scored_calls} calls scored` : 'Pending re-analysis', !intel.quality_scored_calls ? null : q >= 75 ? ['Good', 'good'] : q >= 50 ? ['Moderate', 'warn'] : ['Needs review', 'bad']],
    ['var(--series-1)', 'Sales readiness', intel.sales_total ? `${salesPct}%` : '–', intel.sales_total ? `${intel.sales_ready ?? 0} of ${intel.sales_total} sales calls` : 'No sales calls yet', !intel.sales_total ? null : salesPct >= 70 ? ['Strong', 'good'] : salesPct >= 45 ? ['Moderate', 'warn'] : ['Low', 'bad']],
    ['var(--success)', 'Support resolved', intel.support_total ? `${supPct}%` : '–', intel.support_total ? `${intel.support_resolved ?? 0} of ${intel.support_total} · ${supPct >= 80 ? 'meets' : 'below'} 80% target` : 'No support calls yet', !intel.support_total ? null : supPct >= 80 ? ['Meets target', 'good'] : ['Below target', 'bad']],
    ['var(--series-2)', 'Positive sentiment', sentTotal ? `${pct(intel.sent_pos || 0, sentTotal)}%` : '–', sentTotal ? `${intel.sent_neu || 0} neutral · ${intel.sent_neg || 0} negative` : 'No sentiment data yet', null],
    ['var(--risk-critical)', 'Red flags', `${intel.red_flag_count ?? 0}`, (intel.red_flag_types || []).slice(0, 2).map((c) => `${prettyCategory(c.category)} ${c.count}`).join(' · ') || 'None recorded', null],
    ['var(--risk-low)', 'Analysis progress', `${pct(intel.completed || 0, pipeTotal)}%`, `${intel.processing ?? 0} processing · ${intel.pending ?? 0} pending · ${intel.failed ?? 0} failed`, null],
  ];

  return (
    <div className="tg">
      {d.error && <div className="alert">{d.error}. Make sure the backend API is running.</div>}

      <section className="tg-banner d-hero">
        <div className="tg-banner-top">
          <span className="tg-pillnote"><Sparkles size={14} />{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          <div className="tg-range"><RangePicker range={range} params={d.params} setParams={d.setParams} /></div>
        </div>
        <div className="d-hero-grid">
          <div className="d-hero-text">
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
          </div>
          <div className="d-stage">
            <Scene3D counts={counts} />
            <div className="d-core-label"><b>{p.avg_score ?? 0}</b><span>avg risk</span></div>
            <ul className="d-legend" aria-label="Planets: one per risk level, larger means more calls">
              {RISK_LEVELS.map((l) => (
                <li key={l}><button type="button" style={{ '--c': riskVar(l) }} onClick={() => navigate(d.linkTo({ risk_level: l }))}><i />{RISK_META[l].label}<b>{d.countOf(l)}</b></button></li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section aria-label="Risk levels">
        <div className="tg-risks d-deck">
          {RISK_LEVELS.map((l) => (
            <Tilt key={l} as="button" type="button" className="tg-risk" style={{ '--c': riskVar(l) }} onClick={() => navigate(d.linkTo({ risk_level: l }))} aria-label={`${d.countOf(l)} ${RISK_META[l].label} calls. Open the call log.`}>
              <span className="tg-risk-l d-pop"><i />{RISK_META[l].label}</span>
              <b className="d-pop d-pop-2">{d.countOf(l)}</b>
              <small className="d-pop">{pct(d.countOf(l), analysed)}% of analysed</small>
            </Tilt>
          ))}
        </div>
      </section>

      <section aria-label="Call intelligence">
        <div className="tg-sect"><h2>Call intelligence</h2><span>Quality, sales, support and sentiment</span></div>
        <div className="tg-icards d-deck">
          {cards.map(([c, t, v, n, chip]) => (
            <Tilt key={t} className="tg-icard" max={6} style={{ '--c': c }}>
              <div className="d-pop"><span className="tg-icard-t">{t}{chip && <em className={chip[1]}>{chip[0]}</em>}</span><b>{v}</b><small>{n}</small></div>
            </Tilt>
          ))}
        </div>
      </section>

      <div className="tg-split">
        <section>
          <div className="tg-sect"><h2>Needs attention</h2><Link to={d.linkTo({ sort: 'risk' })} className="tg-link">All flagged calls <ArrowRight size={14} /></Link></div>
          <div className="tg-stack">
            {d.alerts.length === 0 ? <p className="tg-none tg-wide">Nothing flagged in {words}.</p> : d.alerts.slice(0, 5).map((c) => (
              <Tilt key={c.id} as={Link} to={`/calls/${c.id}`} max={3} className="tg-alert" style={{ '--c': riskVar(riskOf(c)) }}>
                <span className="tg-badge d-pop">{c.score}</span>
                <span className="tg-alert-main"><b>{who(c)}</b><small>{c.one_line_summary || c.summary || 'No summary yet.'}</small></span>
                <span className="tg-alert-end"><Level call={c} /><small>{fmtDateTime(callTime(c))}</small></span>
              </Tilt>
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

/** The call list is design 9's, styled with depth.css. */
export const Calls = TriageCalls;
