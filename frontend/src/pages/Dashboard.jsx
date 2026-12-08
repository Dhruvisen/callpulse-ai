import { useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { ArrowUpDown, Bell, CalendarDays, ChevronLeft, ChevronRight, Clock, Hourglass, ListChecks, PhoneCall, PhoneIncoming, PhoneOutgoing, ShieldAlert, ShieldCheck, Timer, ArrowDownUp } from 'lucide-react';
import { fetchCalls, fetchDashboard } from '../api';
import IntelligenceCards from '../components/IntelligenceCards';
import RangePicker from '../components/RangePicker';
import { Delta, RISK_META, Skeleton } from '../components/ui';
import { callTime, fmtDateTime, fmtDuration, prettyCategory, riskOf } from '../lib/format';
import { iso, readRange } from '../lib/range';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const monthStart = (d) => new Date(d.getFullYear(), d.getMonth(), 1);

function Cell({ icon: Icon, label, value, unit, sub, loading, children }) {
  return (
    <div className="hc">
      <div className="eyebrow"><Icon size={14} />{label}</div>
      {loading ? <Skeleton h={28} w="40%" /> : <div className="hc-v">{value}{unit && <small>{unit}</small>}</div>}
      {sub && <div className="hc-s">{sub}</div>}
      {children}
    </div>
  );
}

function Box({ icon: Icon, title, count, links, children, className = '' }) {
  return (
    <section className={`card box ${className}`}>
      <header className="box-head">
        <div className="box-t"><Icon size={16} />{title}{count != null && <span className="pill">{count}</span>}</div>
        {links && <div className="box-links">{links}</div>}
      </header>
      {children}
    </section>
  );
}

/** Month calendar: each day shows its number of calls, tinted by the worst risk that day. */
function MonthBox({ month, setMonth, data, navigate }) {
  const days = Object.fromEntries((data?.daily_trend || []).map((d) => [d.date, d]));
  const p = data?.period || {};
  const first = monthStart(month);
  const lead = first.getDay();
  const n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const today = iso(new Date());
  const cells = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => iso(new Date(first.getFullYear(), first.getMonth(), i + 1)))];
  const v = (d, k) => Number(d?.[k]) || 0; // missing fields count as 0
  const tone = (d) => (!d || !d.calls ? '' : v(d, 'critical') + v(d, 'high') ? 'bad' : v(d, 'medium') + v(d, 'low') ? 'warn' : 'ok');
  const sum = (k) => (data?.daily_trend || []).reduce((a, d) => a + v(d, k), 0);
  const label = first.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  const atNow = first >= monthStart(new Date());
  return (
    <Box icon={CalendarDays} title="This month" links={(
      <>
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => setMonth(new Date(first.getFullYear(), first.getMonth() - 1, 1))}><ChevronLeft size={14} /></button>
        <b className="month-label">{label}</b>
        <button type="button" className="icon-btn" aria-label="Next month" disabled={atNow} onClick={() => setMonth(new Date(first.getFullYear(), first.getMonth() + 1, 1))}><ChevronRight size={14} /></button>
        <Link to="/calls">Call log <ChevronRight size={13} /></Link>
      </>
    )}>
      <div className="month">
        <div>
          <div className="cal">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="cal-h">{d}</span>)}
            {cells.map((d, i) => (d ? (
              <button key={d} type="button" className={`cal-d ${tone(days[d])} ${d === today ? 'today' : ''}`} disabled={!days[d]?.calls}
                title={days[d]?.calls ? `${days[d].calls} calls` : 'No calls'}
                onClick={() => navigate(`/calls?range=custom&from=${d}&to=${d}`)}>
                <span>{Number(d.slice(8))}</span>{days[d]?.calls ? <i>{days[d].calls}</i> : null}
              </button>
            ) : <span key={`e${i}`} />))}
          </div>
          <div className="cal-legend"><span className="lg bad">High-risk day</span><span className="lg warn">Medium / low</span><span className="lg ok">Clean</span><span className="lg none">No calls</span></div>
        </div>
        <div className="sofar">
          <div className="eyebrow">So far this month</div>
          {[['Calls', p.calls ?? 0, 'blue'], ['Critical / high', sum('critical') + sum('high'), 'bad'], ['Medium / low', sum('medium') + sum('low'), 'warn'], ['Clean', sum('clean'), 'ok'], ['Not analysed', sum('not_analysed'), 'none']].map(([k, v, t]) => (
            <div key={k} className="sofar-row"><span className={`lg ${t}`}>{k}</span><b>{v}</b></div>
          ))}
          <div className="sofar-box"><span className="eyebrow">Average risk score</span><span><b>{p.avg_score ?? 0}</b> of 100</span></div>
        </div>
      </div>
    </Box>
  );
}

export default function Dashboard() {
  const { tick } = useOutletContext();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const range = readRange(params);
  const today = iso(new Date());
  const [month, setMonth] = useState(monthStart(new Date()));
  const [data, setData] = useState(null);
  const [todayData, setTodayData] = useState(null);
  const [monthData, setMonthData] = useState(null);
  const [recent, setRecent] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [dir, setDir] = useState({ in: 0, out: 0 });
  const [error, setError] = useState('');
  const mFrom = iso(month);
  const mTo = iso(new Date(month.getFullYear(), month.getMonth() + 1, 0));

  useEffect(() => {
    let alive = true; // a refresh keeps the previous numbers on screen until the new ones arrive
    Promise.all([
      fetchDashboard({ start: range.start, end: range.end }),
      fetchDashboard({ start: today, end: today }),
      fetchCalls({ limit: 6 }),
      fetchCalls({ order: 'risk', limit: 4 }),
      fetchCalls({ direction: 'incoming', limit: 1, start: range.key === 'all' ? '' : range.start, end: range.end }),
      fetchCalls({ direction: 'outgoing', limit: 1, start: range.key === 'all' ? '' : range.start, end: range.end }),
    ])
      .then(([d, t, r, a, inc, out]) => {
        if (!alive) return;
        setData(d); setTodayData(t.period); setRecent(r.items || []); setDir({ in: inc.total ?? 0, out: out.total ?? 0 });
        setAlerts((a.items || []).filter((x) => ['CRITICAL', 'HIGH'].includes(x.risk_level))); setError('');
      })
      .catch((e) => { if (alive) setError(e.message || 'Could not load the dashboard'); });
    return () => { alive = false; };
  }, [tick, range.start, range.end, today]);

  useEffect(() => {
    let alive = true;
    fetchDashboard({ start: mFrom, end: mTo }).then((d) => { if (alive) setMonthData(d); }).catch(() => {});
    return () => { alive = false; };
  }, [tick, mFrom, mTo]);

  const loading = !data && !error;
  const s = data?.stats || {};
  const p = data?.period || {};
  const prev = p.prev;
  const mix = p.risk_distribution || [];
  const flagged = mix.filter((r) => r.level !== 'CLEAN').reduce((n, r) => n + r.count, 0);
  const vs = range.key === 'all' ? '' : `vs previous ${range.days} days`;
  const notAnalysed = (s.total_calls ?? 0) - (s.analyzed_calls ?? 0);
  const last = recent[0];
  const now = new Date();
  const linkTo = (extra) => `/calls?${new URLSearchParams({ range: range.key, ...(range.key === 'custom' ? { from: range.from, to: range.to } : {}), ...extra })}`;

  const tiles = [
    [PhoneCall, 'All calls', `${s.total_calls ?? 0} recorded`, '/calls?range=all'],
    [ShieldAlert, 'High-risk calls', `${p.high_risk ?? 0} in ${range.label}`, linkTo({ sort: 'risk' })],
    [CalendarDays, "Today's calls", `${todayData?.calls ?? 0} so far today`, `/calls?range=custom&from=${today}&to=${today}`],
    [Hourglass, 'Not analysed', `${notAnalysed} waiting or skipped`, '/calls?range=all&status=not_analysed'],
    [ArrowUpDown, 'Highest risk first', 'Sorted by risk score', '/calls?range=all&sort=risk'],
    [PhoneOutgoing, 'Outgoing calls', 'Calls made', '/calls?range=all&direction=outgoing'],
  ];

  return (
    <div className="hr">
      {error && <div className="alert">{error}. Make sure the backend API is running.</div>}

      <section className="card hero">
        <div className="hero-top">
          <div className="hero-mark"><ShieldCheck size={20} /></div>
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">{now.toLocaleDateString(undefined, { weekday: 'long' })}, {now.toLocaleDateString('en-GB')}</div>
            <h1>{greet()}</h1>
            <div className="hero-sub">Call analysis · {s.total_calls ?? 0} calls recorded · <Link to="/calls">Open call log</Link></div>
          </div>
          <RangePicker range={range} params={params} setParams={setParams} />
        </div>
        <div className="hero-grid four">
          <Cell icon={CalendarDays} label="Calls today" loading={loading} value={todayData?.calls ?? 0} sub={`${todayData?.high_risk ?? 0} high-risk · ${todayData?.analysed ?? 0} analysed`} />
          <Cell icon={Clock} label="Last call" loading={loading} value={last ? fmtDateTime(callTime(last)) : '–'} sub={last ? `${last.contact_name || last.phone_number} · ${last.direction}` : 'No calls yet'} />
          <Cell icon={ArrowDownUp} label="Incoming vs outgoing" loading={loading}
            value={<>{dir.in}<small>in</small><span className="hc-sep">·</span>{dir.out}<small>out</small></>}
            sub={dir.in + dir.out ? `${pct(dir.in, dir.in + dir.out)}% incoming · ${range.key === 'all' ? 'all time' : range.key === 'custom' ? range.label : `last ${range.days} days`}` : `No calls in ${range.label}`} />
          <Cell icon={Timer} label="Average call" loading={loading} value={fmtDuration(p.avg_duration_s)} unit="per call" sub={range.key === 'all' ? 'All time' : range.key === 'custom' ? range.label : `Last ${range.days} days`} />
        </div>
        <div className="hero-grid four">
          <Cell icon={PhoneCall} label="Calls recorded" loading={loading} value={p.calls ?? 0} unit={range.key === 'all' ? 'all time' : range.key === 'custom' ? range.label : `last ${range.days} days`}>
            <Delta now={p.calls} prev={prev?.calls} neutral label={vs} />
          </Cell>
          <Cell icon={ShieldAlert} label="High-risk calls" loading={loading} value={p.high_risk ?? 0} unit={`${pct(p.high_risk, p.analysed)}% of analysed`}>
            <Delta now={p.high_risk} prev={prev?.high_risk} upIsBad label={vs} />
          </Cell>
          <Cell icon={ListChecks} label="Average risk score" loading={loading} value={p.avg_score ?? 0} unit="of 100">
            <Delta now={p.avg_score} prev={prev?.avg_score} upIsBad label={vs} />
          </Cell>
          <Cell icon={ShieldCheck} label="Analysis coverage" loading={loading} value={`${pct(p.analysed, p.calls)}%`} unit={`${p.analysed ?? 0} of ${p.calls ?? 0}`} sub="Calls with a finished analysis" />
        </div>
      </section>

      <div className="tiles">
        {tiles.map(([Icon, t, sub, to]) => (
          <Link key={t} to={to} className="card tile"><span className="tile-ic"><Icon size={16} /></span><span><b>{t}</b><small>{sub}</small></span></Link>
        ))}
      </div>

      <IntelligenceCards data={data} rangeLabel={range.label} />

      <div className="hr-grid">
        <div className="hr-main">
          <Box icon={ShieldAlert} title="Flagged calls" count={flagged} className="flagged"
            links={<Link to={linkTo({ sort: 'risk' })}>Open flagged calls <ChevronRight size={13} /></Link>}>
            <div className="flag-tiles">
              {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((lvl) => {
                const n = mix.find((r) => r.level === lvl)?.count || 0;
                const { icon: Icon, label } = RISK_META[lvl];
                return (
                  <button key={lvl} type="button" className="flag-tile" style={{ '--c': `var(--risk-${lvl.toLowerCase()})` }} onClick={() => navigate(linkTo({ risk_level: lvl }))}>
                    <span><b><Icon size={14} strokeWidth={2.25} />{label}</b><small>{pct(n, p.analysed)}% of analysed · {range.label}</small></span>
                    <em>{n}</em>
                  </button>
                );
              })}
            </div>
          </Box>

          <Box icon={PhoneCall} title="Recent calls" links={<><Link to="/calls">All calls <ChevronRight size={13} /></Link><Link to="/calls?range=all&sort=risk">By risk <ChevronRight size={13} /></Link></>}>
            <div className="req">
              {recent.length === 0 ? <div className="box-empty">{loading ? 'Loading…' : 'No calls yet.'}</div> : recent.map((c) => {
                const lvl = riskOf(c);
                return (
                  <Link key={c.id} to={`/calls/${c.id}`} className="req-row">
                    <span className="req-ic">{c.direction === 'outgoing' ? <PhoneOutgoing size={15} /> : <PhoneIncoming size={15} />}</span>
                    <span className="req-main"><b>{c.contact_name || c.phone_number || 'Unknown'}</b><small>{c.contact_name ? `${c.phone_number} · ` : ''}{fmtDuration(c.duration_s)}</small></span>
                    <span className="req-col">{c.direction === 'outgoing' ? 'Outgoing' : 'Incoming'}<small>Direction</small></span>
                    <span className="req-col">{c.score != null ? Math.round(c.score) : '–'}<small>Risk score</small></span>
                    <span className="req-when">{fmtDateTime(callTime(c))}</span>
                    <span className="req-state" style={{ '--c': lvl ? `var(--risk-${lvl.toLowerCase()})` : 'var(--muted-foreground)' }}>{lvl ? RISK_META[lvl].label : 'Not analysed'}</span>
                  </Link>
                );
              })}
            </div>
          </Box>

        </div>

        <aside className="hr-side">
          <Box icon={ListChecks} title="Top finding categories" count={(p.categories || []).reduce((n, c) => n + c.count, 0)}>
            <div className="side-list">
              {(p.categories || []).length === 0 ? <div className="box-empty">Nothing flagged in {range.label}.</div> : (p.categories || []).slice(0, 6).map((c, i) => (
                <div key={c.category} className="side-row"><span className="ini">{i + 1}</span><span><b>{prettyCategory(c.category)}</b><small>{c.count} {c.count === 1 ? 'finding' : 'findings'}</small></span></div>
              ))}
            </div>
          </Box>
          <Box icon={Bell} title="High-risk alerts" links={<Link to="/calls?range=all&sort=risk">All <ChevronRight size={13} /></Link>}>
            <div className="side-list">
              {alerts.length === 0 ? <div className="box-empty">No critical or high-risk calls.</div> : alerts.map((c) => (
                <Link key={c.id} to={`/calls/${c.id}`} className="alert-row" style={{ '--c': `var(--risk-${c.risk_level.toLowerCase()})` }}>
                  <Bell size={14} />
                  <span><b>{c.contact_name || c.phone_number} · {RISK_META[c.risk_level].label}</b><small className="two">{c.one_line_summary || c.summary}</small><small>{fmtDateTime(callTime(c))} · score {c.score}</small></span>
                </Link>
              ))}
            </div>
          </Box>
        </aside>
      </div>

      <MonthBox month={month} setMonth={setMonth} data={monthData} navigate={navigate} />
    </div>
  );
}
