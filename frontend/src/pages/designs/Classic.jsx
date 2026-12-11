import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronRight, Download, Minus, Printer, Search, XCircle } from 'lucide-react';
import RangePicker from '../../components/RangePicker';
import { Delta } from '../../components/ui';
import { DirIcon, Level, Pager, dirLabel } from '../../components/kit';
import { useCallsData, useDashData, pct, rangeWords, who } from '../../lib/data';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration, prettyCategory, riskOf } from '../../lib/format';
import { buildInsights } from './Command';
import './classic.css';

/* Design 2 · Classic ERP: a management report. Ruled sheets, plain tables, a KPI scorecard with status,
   a CSV export and a print layout. Colours come from the shared tokens, so the swatches and dark mode work. */

const num = (v) => Number(v) || 0;
const shortDay = (s) => new Date(`${s}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const ICON = { ok: CheckCircle2, watch: AlertCircle, action: XCircle, na: Minus };
const WORD = { ok: 'On track', watch: 'Watch', action: 'Action needed', na: 'No data' };

function Status({ s }) {
  const Icon = ICON[s];
  return <span className={`cx-status ${s}`}><Icon size={13} strokeWidth={2.4} />{WORD[s]}</span>;
}

function Sheet({ title, aside, children, className = '' }) {
  return (
    <section className={`cx-sheet ${className}`}>
      <h2 className="cx-h"><span>{title}</span>{aside}</h2>
      {children}
    </section>
  );
}

function ReportBar({ title, sub, children }) {
  return (
    <div className="cx-title">
      <div><h1>{title}</h1><p>{sub}</p></div>
      <div className="cx-actions">{children}<button type="button" className="btn btn-sm cx-noprint" onClick={() => window.print()}><Printer size={14} /> Print</button></div>
    </div>
  );
}

export function Dashboard() {
  const d = useDashData();
  const navigate = useNavigate();
  const { p, s, prev, range, data } = d;
  const intel = data?.intelligence || {};
  const days = data?.daily_trend || [];
  const vs = range.key === 'all' ? '' : 'vs previous period';
  const words = rangeWords(range);
  const analysed = p.analysed ?? 0;
  const urgent = d.countOf('CRITICAL') + d.countOf('HIGH');
  const insights = buildInsights({ p, prev, d, intel, days, urgent, analysed });
  const findingsTotal = d.categories.reduce((n, c) => n + c.count, 0);
  const tableDays = days.filter((x) => num(x.calls) > 0).slice().reverse();
  const go = (path) => () => navigate(path);

  const q = intel.avg_quality_score ?? 0;
  const salesPct = pct(intel.sales_ready || 0, intel.sales_total || 0);
  const supPct = pct(intel.support_resolved || 0, intel.support_total || 0);
  const sentTotal = (intel.sent_pos || 0) + (intel.sent_neu || 0) + (intel.sent_neg || 0);
  const posPct = pct(intel.sent_pos || 0, sentTotal);
  const pipeTotal = (intel.completed || 0) + (intel.processing || 0) + (intel.pending || 0) + (intel.failed || 0);
  const coverage = pct(analysed, p.calls);
  const escalation = pct(urgent, analysed);

  const figures = [
    ['Calls recorded', p.calls ?? 0, <Delta key="a" now={p.calls} prev={prev?.calls} neutral label={vs} />],
    ['High-risk calls', p.high_risk ?? 0, <Delta key="b" now={p.high_risk} prev={prev?.high_risk} upIsBad label={vs} />],
    ['Average risk score', `${p.avg_score ?? 0} / 100`, <Delta key="c" now={p.avg_score} prev={prev?.avg_score} upIsBad label={vs} />],
    ['Analysis coverage', `${coverage}%`, `${analysed} of ${p.calls ?? 0} analysed`],
    ['Calls today', d.today?.calls ?? 0, `${d.today?.high_risk ?? 0} high-risk`],
    ['Incoming / outgoing', `${d.dir.in} / ${d.dir.out}`, `${pct(d.dir.in, d.dir.in + d.dir.out)}% incoming`],
    ['Average call length', fmtDuration(p.avg_duration_s), <Delta key="d" now={p.avg_duration_s} prev={prev?.avg_duration_s} neutral label={vs} />],
    ['Not analysed', d.notAnalysed, `${s.failed_calls ?? 0} failed · ${s.pending_calls ?? 0} waiting`],
  ];

  // metric, actual, benchmark, status, basis
  const score = [
    ['Escalation rate', analysed ? `${escalation}%` : '–', '0 Critical or High', !analysed ? 'na' : urgent === 0 ? 'ok' : escalation >= 20 ? 'action' : 'watch', `${urgent} of ${analysed} analysed calls`],
    ['Average risk score', `${p.avg_score ?? 0} / 100`, 'Lower is better', !analysed ? 'na' : p.avg_score >= 60 ? 'action' : p.avg_score >= 30 ? 'watch' : 'ok', prev ? `Previous period ${prev.avg_score}` : 'No previous period'],
    ['Quality score', intel.quality_scored_calls ? `${q} / 100` : '–', '75 or more', !intel.quality_scored_calls ? 'na' : q >= 75 ? 'ok' : q >= 50 ? 'watch' : 'action', `${intel.quality_scored_calls || 0} calls scored`],
    ['Sales readiness', intel.sales_total ? `${salesPct}%` : '–', '70% or more', !intel.sales_total ? 'na' : salesPct >= 70 ? 'ok' : salesPct >= 45 ? 'watch' : 'action', `${intel.sales_ready ?? 0} of ${intel.sales_total ?? 0} sales calls`],
    ['Support resolution', intel.support_total ? `${supPct}%` : '–', '80% or more', !intel.support_total ? 'na' : supPct >= 80 ? 'ok' : supPct >= 60 ? 'watch' : 'action', `${intel.support_resolved ?? 0} of ${intel.support_total ?? 0} support calls`],
    ['Positive customer sentiment', sentTotal ? `${posPct}%` : '–', 'More positive than negative', !sentTotal ? 'na' : (intel.sent_pos || 0) >= (intel.sent_neg || 0) ? 'ok' : 'action', `${intel.sent_pos || 0} positive · ${intel.sent_neu || 0} neutral · ${intel.sent_neg || 0} negative`],
    ['Analysis coverage', `${coverage}%`, '100%', !p.calls ? 'na' : coverage === 100 ? 'ok' : coverage >= 80 ? 'watch' : 'action', `${d.notAnalysed} not analysed`],
    ['Analysis failures', intel.failed ?? 0, '0', intel.failed ? 'action' : 'ok', `${intel.processing ?? 0} processing · ${intel.pending ?? 0} pending`],
    ['Red flags recorded', intel.red_flag_count ?? 0, '0', intel.red_flag_count ? 'watch' : 'ok', (intel.red_flag_types || []).slice(0, 3).map((c) => `${prettyCategory(c.category)} ${c.count}`).join(' · ') || 'None'],
  ];
  const actions = score.filter((r) => r[3] === 'action').length;
  const watches = score.filter((r) => r[3] === 'watch').length;
  const overall = urgent > 0 || actions > 0 ? 'action' : watches > 0 ? 'watch' : 'ok';

  return (
    <div className="cx">
      {d.error && <div className="alert">{d.error}. Make sure the backend API is running.</div>}
      <ReportBar title="Call risk report" sub={`Period: ${words} · generated ${new Date().toLocaleString()} · ${pipeTotal} calls in the pipeline`}>
        <RangePicker range={range} params={d.params} setParams={d.setParams} />
      </ReportBar>

      <Sheet title="Executive summary" aside={<Status s={overall} />}>
        <div className="cx-exec">
          <div className={`cx-verdict ${overall}`}>
            <b>{overall === 'ok' ? 'No urgent items' : overall === 'watch' ? 'Items to watch' : 'Attention required'}</b>
            <span>{urgent} Critical or High calls · {actions} scorecard {actions === 1 ? 'item needs' : 'items need'} action · {watches} to watch</span>
            <Link to={d.linkTo({ sort: 'risk' })} className="cx-link">Review highest-risk calls <ChevronRight size={13} /></Link>
          </div>
          <ol className="cx-notes">
            {insights.map((i) => <li key={i.title} className={i.tone}><b>{i.title}.</b> {i.body}</li>)}
          </ol>
        </div>
      </Sheet>

      <Sheet title="Key figures">
        <div className="cx-figs">
          {figures.map(([k, v, sub]) => <div key={k} className="cx-fig"><span>{k}</span><b>{d.loading ? '…' : v}</b><small>{sub}</small></div>)}
        </div>
      </Sheet>

      <div className="cx-two">
        <Sheet title="Risk register" aside={<Link to={d.linkTo({ sort: 'risk' })} className="cx-link">Open in call log <ChevronRight size={13} /></Link>}>
          <table className="cx-table">
            <thead><tr><th>Risk level</th><th className="num">Calls</th><th className="num">Share</th></tr></thead>
            <tbody>
              {RISK_LEVELS.map((l) => (
                <tr key={l} onClick={go(d.linkTo({ risk_level: l }))} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate(d.linkTo({ risk_level: l }))}>
                  <td><Level level={l} /></td><td className="num strong">{d.countOf(l)}</td><td className="num">{pct(d.countOf(l), analysed)}%</td>
                </tr>
              ))}
              <tr className="cx-total"><td>Total analysed</td><td className="num">{analysed}</td><td className="num">100%</td></tr>
              <tr className="cx-sub"><td>Not analysed</td><td className="num">{d.notAnalysed}</td><td className="num">{pct(d.notAnalysed, p.calls)}%</td></tr>
            </tbody>
          </table>
        </Sheet>
        <Sheet title="Finding categories" aside={<span className="cx-meta">{findingsTotal} findings</span>}>
          <table className="cx-table">
            <thead><tr><th>#</th><th>Category</th><th className="num">Findings</th><th className="num">Share</th></tr></thead>
            <tbody>
              {d.categories.length === 0 ? <tr><td colSpan={4} className="muted cx-empty">Nothing flagged in {words}.</td></tr> : d.categories.map((c, i) => (
                <tr key={c.category} className="static"><td className="muted">{i + 1}</td><td>{prettyCategory(c.category)}</td><td className="num strong">{c.count}</td><td className="num">{pct(c.count, findingsTotal)}%</td></tr>
              ))}
            </tbody>
          </table>
        </Sheet>
      </div>

      <Sheet title="KPI scorecard" aside={<span className="cx-meta">{actions} action · {watches} watch</span>}>
        <div className="cx-scroll">
          <table className="cx-table">
            <thead><tr><th>Measure</th><th className="num">Actual</th><th>Benchmark</th><th>Status</th><th>Basis</th></tr></thead>
            <tbody>
              {score.map(([m, a, t, st, b]) => (
                <tr key={m} className="static"><td className="strong nowrap">{m}</td><td className="num strong">{a}</td><td className="muted nowrap">{t}</td><td><Status s={st} /></td><td className="muted">{b}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Sheet>

      <Sheet title="Priority calls" aside={<Link to={d.linkTo({ sort: 'risk' })} className="cx-link">All flagged calls <ChevronRight size={13} /></Link>}>
        <div className="cx-scroll">
          <table className="cx-table">
            <thead><tr><th>#</th><th>Date &amp; time</th><th>Contact</th><th>Risk</th><th className="num">Score</th><th>Summary</th></tr></thead>
            <tbody>
              {d.alerts.length === 0 ? <tr><td colSpan={6} className="muted cx-empty">No flagged calls in {words}.</td></tr> : d.alerts.map((c, i) => (
                <tr key={c.id} onClick={go(`/calls/${c.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate(`/calls/${c.id}`)}>
                  <td className="muted">{i + 1}</td><td className="nowrap">{fmtDateTime(callTime(c))}</td><td className="strong nowrap">{who(c)}</td>
                  <td><Level call={c} /></td><td className="num strong">{c.score ?? '–'}</td><td className="cx-sum"><span className="cx-clamp">{c.one_line_summary || c.summary || '–'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Sheet>

      <Sheet title="Day-wise summary" aside={<span className="cx-meta">Newest first</span>}>
        <div className="cx-scroll cx-tall">
          <table className="cx-table">
            <thead><tr><th>Date</th><th className="num">Calls</th><th className="num">Avg score</th><th className="num">Critical</th><th className="num">High</th><th className="num">Medium</th><th className="num">Low</th><th className="num">Clean</th><th className="num">Not analysed</th></tr></thead>
            <tbody>
              {tableDays.length === 0 ? <tr><td colSpan={9} className="muted cx-empty">No calls in {words}.</td></tr> : tableDays.map((x) => (
                <tr key={x.date} onClick={go(`/calls?${new URLSearchParams({ range: 'custom', from: x.date, to: x.date })}`)}>
                  <td className="strong nowrap">{shortDay(x.date)}</td><td className="num strong">{x.calls}</td><td className="num">{x.avg_score}</td>
                  {['critical', 'high', 'medium', 'low', 'clean'].map((k) => <td key={k} className={`num ${num(x[k]) ? `has ${k}` : 'zero'}`}>{num(x[k])}</td>)}
                  <td className={`num ${num(x.not_analysed) ? 'has' : 'zero'}`}>{num(x.not_analysed)}</td>
                </tr>
              ))}
              {tableDays.length > 0 && (
                <tr className="cx-total"><td>Total</td><td className="num">{tableDays.reduce((n, x) => n + num(x.calls), 0)}</td><td className="num">{p.avg_score ?? 0}</td>
                  {['critical', 'high', 'medium', 'low', 'clean', 'not_analysed'].map((k) => <td key={k} className="num">{tableDays.reduce((n, x) => n + num(x[k]), 0)}</td>)}</tr>
              )}
            </tbody>
          </table>
        </div>
      </Sheet>

      <Sheet title="Latest calls" aside={<Link to="/calls" className="cx-link">Full call register <ChevronRight size={13} /></Link>}>
        <div className="cx-scroll">
          <table className="cx-table">
            <thead><tr><th>Date &amp; time</th><th>Contact</th><th>Direction</th><th className="num">Length</th><th>Risk</th><th className="num">Score</th><th>Summary</th></tr></thead>
            <tbody>
              {d.recent.map((c) => (
                <tr key={c.id} onClick={go(`/calls/${c.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate(`/calls/${c.id}`)}>
                  <td className="nowrap">{fmtDateTime(callTime(c))}</td><td className="strong nowrap">{who(c)}</td><td className="nowrap">{dirLabel(c)}</td>
                  <td className="num">{fmtDuration(c.duration_s)}</td><td><Level call={c} /></td><td className="num strong">{c.score ?? '–'}</td>
                  <td className="cx-sum"><span className="cx-clamp">{c.one_line_summary || c.summary || '–'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Sheet>
    </div>
  );
}

function Radio({ name, value, current, onPick, children }) {
  return <label className="cx-opt"><input type="radio" name={name} checked={current === value} onChange={() => onPick(value)} />{children}</label>;
}

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
function exportCsv(rows) {
  const head = ['Date and time', 'Contact', 'Number', 'Direction', 'Length (s)', 'Risk level', 'Score', 'Summary'];
  const body = rows.map((c) => [fmtDateTime(callTime(c)), c.contact_name || '', c.phone_number || '', dirLabel(c), c.duration_s ?? '', riskOf(c) || 'Not analysed', c.score ?? '', c.one_line_summary || c.summary || '']);
  const blob = new Blob([[head, ...body].map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `call-register-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function Calls() {
  const d = useCallsData({ pageSize: 25 });
  const navigate = useNavigate();
  return (
    <div className="cx">
      <ReportBar title="Call register" sub={d.loading ? 'Loading…' : `${d.total} records · ${rangeWords(d.range)}${d.filtered ? ' · filtered' : ''}`}>
        <RangePicker range={d.range} params={d.params} setParams={d.setParams} />
        <button type="button" className="btn btn-sm cx-noprint" disabled={!d.rows.length} onClick={() => exportCsv(d.rows)}><Download size={14} /> Export page (CSV)</button>
      </ReportBar>
      {d.error && <div className="alert">{d.error}</div>}
      <div className="cx-split">
        <aside className="cx-sheet cx-filters cx-noprint">
          <h2 className="cx-h"><span>Filters</span>{d.filtered && <button type="button" className="cx-link" onClick={d.clear}>Reset</button>}</h2>
          <label className="search"><Search size={14} /><input type="search" placeholder="Name, number, summary" value={d.text} onChange={(e) => d.setText(e.target.value)} aria-label="Search calls" /></label>
          <fieldset><legend>Risk level</legend>
            <Radio name="risk" value="" current={d.risk} onPick={(v) => d.set('risk_level', v)}>All <em>{d.period?.calls ?? '–'}</em></Radio>
            {RISK_LEVELS.map((l) => <Radio key={l} name="risk" value={l} current={d.risk} onPick={(v) => d.set('risk_level', v)}><Level level={l} /><em>{d.countOf(l)}</em></Radio>)}
          </fieldset>
          <fieldset><legend>Direction</legend>
            {[['', 'Both'], ['incoming', 'Incoming'], ['outgoing', 'Outgoing']].map(([v, t]) => <Radio key={t} name="dir" value={v} current={d.direction} onPick={(x) => d.set('direction', x)}>{t}</Radio>)}
          </fieldset>
          <fieldset><legend>Analysis</legend>
            {[['', 'Any'], ['completed', 'Analysed'], ['not_analysed', 'Not analysed'], ['failed', 'Failed']].map(([v, t]) => <Radio key={t} name="st" value={v} current={d.status} onPick={(x) => d.set('status', x)}>{t}</Radio>)}
          </fieldset>
          <fieldset><legend>Sort</legend>
            {[['recent', 'Newest first'], ['risk', 'Highest risk first']].map(([v, t]) => <Radio key={t} name="sort" value={v} current={d.sort} onPick={(x) => d.set('sort', x === 'risk' ? 'risk' : '')}>{t}</Radio>)}
          </fieldset>
        </aside>
        <section className="cx-sheet cx-grow">
          <h2 className="cx-h"><span>Records</span><span className="cx-meta">{d.rows.length ? `${d.page * d.pageSize + 1}–${d.page * d.pageSize + d.rows.length} of ${d.total}` : ''}</span></h2>
          <div className="cx-scroll">
            <table className="cx-table">
              <thead><tr><th>#</th><th>Date &amp; time</th><th>Contact</th><th>Direction</th><th className="num">Length</th><th>Risk</th><th className="num">Score</th><th>Summary</th></tr></thead>
              <tbody>
                {d.rows.length === 0 ? <tr><td colSpan={8} className="muted cx-empty">{d.loading ? 'Loading…' : 'No calls match these filters.'}</td></tr>
                  : d.rows.map((c, i) => (
                    <tr key={c.id} onClick={() => navigate(`/calls/${c.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate(`/calls/${c.id}`)}>
                      <td className="muted">{d.page * d.pageSize + i + 1}</td>
                      <td className="nowrap">{fmtDateTime(callTime(c))}</td>
                      <td className="nowrap"><b>{who(c)}</b>{c.contact_name && <small className="cx-subtext">{c.phone_number}</small>}</td>
                      <td className="nowrap"><span className="cx-dir"><DirIcon call={c} size={13} />{dirLabel(c)}</span></td>
                      <td className="num">{fmtDuration(c.duration_s)}</td>
                      <td><Level call={c} /></td>
                      <td className="num strong">{c.score ?? '–'}</td>
                      <td className="cx-sum"><span className="cx-clamp">{c.one_line_summary || c.summary || '–'}</span></td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <Pager d={d} />
        </section>
      </div>
    </div>
  );
}
