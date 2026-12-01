import { useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowRight, BarChart3, CheckCircle2, PhoneCall } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fetchCalls, fetchDashboard } from '../api';
import { Empty, RiskBadge, Skeleton } from '../components/ui';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration, prettyCategory } from '../lib/format';

const col = (name, a = 1) => `rgb(var(--${name}) / ${a})`;
const RISK_COLOR = { CRITICAL: col('risk-critical'), HIGH: col('risk-high'), MEDIUM: col('risk-medium'), LOW: col('risk-low'), CLEAN: col('risk-clean') };
const tooltipStyle = { background: col('popover'), border: `1px solid ${col('border')}`, borderRadius: 8, fontSize: 12, color: col('foreground') };
// recharts paints each tooltip row black unless told otherwise, which is invisible in dark mode
const tooltipText = { color: col('foreground') };
const axis = { fontSize: 11, fill: col('muted-foreground') };

function Kpi({ label, icon: Icon, danger, value, sub, loading }) {
  return (
    <div className="card">
      <div className="kpi-label"><span>{label}</span><span className={`kpi-icon ${danger ? 'danger' : ''}`}><Icon size={16} /></span></div>
      {loading ? <div style={{ marginTop: 12 }}><Skeleton h={32} w="55%" /></div> : <div className="kpi-value tabular-nums" style={danger ? { color: col('risk-critical') } : undefined}>{value}</div>}
      <div className="kpi-sub tabular-nums">{loading ? <Skeleton h={12} w="70%" /> : sub}</div>
    </div>
  );
}

export default function Dashboard() {
  const { tick } = useOutletContext();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [recent, setRecent] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true; // ignore a late answer instead of cancelling the request (cancelled requests clutter the Network tab)
    Promise.all([fetchDashboard(), fetchCalls({ limit: 8 })])
      .then(([d, c]) => { if (alive) { setData(d); setRecent(c.items || []); setError(''); } })
      .catch((e) => { if (alive) setError(e.message || 'Could not load the dashboard'); });
    return () => { alive = false; };
  }, [tick]);

  const loading = !data && !error;
  const s = data?.stats || {};
  const risk = data?.risk_distribution || [];
  const categories = (data?.categories || []).map((c) => ({ ...c, label: prettyCategory(c.category) }));
  const trend = (data?.daily_trend || []).map((t) => ({ ...t, day: t.date.slice(5) }));
  const analysed = risk.reduce((n, r) => n + r.count, 0);

  return (
    <>
      {error && <div className="alert">{error}. Make sure the backend API is running.</div>}

      <section className="kpi-grid" aria-label="Key metrics">
        <Kpi loading={loading} label="Total calls" icon={PhoneCall} value={s.total_calls ?? 0} sub={`Average duration ${fmtDuration(s.avg_duration_s)}`} />
        <Kpi loading={loading} label="Analysed" icon={CheckCircle2} value={s.analyzed_calls ?? 0} sub={`${s.pending_calls ?? 0} in queue · ${s.failed_calls ?? 0} failed`} />
        <Kpi loading={loading} label="Average risk score" icon={Activity} value={<>{s.avg_score ?? 0}<span style={{ fontSize: 14, fontWeight: 500, color: col('muted-foreground') }}> / 100</span></>} sub="Lower is cleaner" />
        <Kpi loading={loading} label="Red flags" icon={AlertTriangle} danger={(s.red_flags || 0) > 0} value={s.red_flags ?? 0} sub="Critical or high-risk calls" />
      </section>

      <section className="grid-3">
        <div className="card">
          <h2 className="card-title">Daily calls &amp; average risk score</h2>
          {trend.length === 0 ? <Empty icon={BarChart3} title="No calls yet" hint="Calls appear here as soon as the phone uploads them." /> : (
            <div className="chart">
              <ResponsiveContainer>
                <ComposedChart data={trend} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke={col('border')} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="day" tick={axis} tickLine={false} axisLine={false} />
                  <YAxis yAxisId="l" allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
                  <YAxis yAxisId="r" orientation="right" domain={[0, 100]} tick={axis} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} itemStyle={tooltipText} labelStyle={tooltipText} cursor={{ fill: col('accent', .5) }} />
                  <Bar isAnimationActive={false} yAxisId="l" dataKey="calls" name="Calls" fill={col('primary', .85)} radius={[5, 5, 0, 0]} maxBarSize={38} />
                  <Line isAnimationActive={false} yAxisId="r" dataKey="avg_score" name="Avg risk score" stroke={col('risk-high')} strokeWidth={2} dot={{ r: 3 }} type="monotone" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card">
          <h2 className="card-title">Risk distribution</h2>
          {analysed === 0 ? <Empty icon={BarChart3} title="Nothing analysed yet" /> : (
            <>
              <div className="chart" style={{ height: 150 }}>
                <ResponsiveContainer>
                  <PieChart>
                    <Tooltip contentStyle={tooltipStyle} itemStyle={tooltipText} labelStyle={tooltipText} />
                    <Pie isAnimationActive={false} data={risk.filter((r) => r.count > 0)} dataKey="count" nameKey="level" innerRadius={42} outerRadius={66} paddingAngle={risk.filter((r) => r.count > 0).length > 1 ? 2 : 0} stroke="none">
                      {risk.filter((r) => r.count > 0).map((r) => <Cell key={r.level} fill={RISK_COLOR[r.level]} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="legend">
                {RISK_LEVELS.map((lvl) => {
                  const n = risk.find((r) => r.level === lvl)?.count || 0;
                  return (
                    <button key={lvl} type="button" onClick={() => navigate(`/calls?risk_level=${lvl}`)} title={`Show ${lvl} calls`}>
                      <span className="sw" style={{ background: RISK_COLOR[lvl] }} /> {lvl}<span className="n tabular-nums">{n}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="card">
          <h2 className="card-title">Top finding categories</h2>
          {categories.length === 0 ? <Empty icon={CheckCircle2} title="No risk findings" hint="Nothing suspicious was found in the analysed calls." /> : (
            <div className="chart">
              <ResponsiveContainer>
                <BarChart data={categories} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
                  <XAxis type="number" allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="label" width={118} tick={axis} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} itemStyle={tooltipText} labelStyle={tooltipText} cursor={{ fill: col('accent', .5) }} />
                  <Bar isAnimationActive={false} dataKey="count" name="Findings" fill={col('risk-high')} radius={[0, 5, 5, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <h2 className="card-title">
          <span>Recent calls</span>
          <Link to="/calls" className="btn btn-sm">View all <ArrowRight size={13} /></Link>
        </h2>
        {recent.length === 0 ? <Empty icon={PhoneCall} title={loading ? 'Loading…' : 'No calls yet'} /> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Contact</th><th>When</th><th>Direction</th><th>Duration</th><th>Risk</th><th>Summary</th></tr></thead>
              <tbody>
                {recent.map((c) => (
                  <tr key={c.id} onClick={() => navigate(`/calls/${c.id}`)}>
                    <td><div style={{ fontWeight: 600 }}>{c.contact_name || c.phone_number || 'Unknown'}</div>{c.contact_name && <div className="muted">{c.phone_number}</div>}</td>
                    <td className="muted">{fmtDateTime(callTime(c))}</td>
                    <td><span className="badge badge-neutral">{c.direction}</span></td>
                    <td className="tabular-nums">{fmtDuration(c.duration_s)}</td>
                    <td><RiskBadge call={c} /></td>
                    <td className="summary-cell" title={c.one_line_summary || ''}>{c.one_line_summary || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
