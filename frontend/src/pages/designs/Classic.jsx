import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import IntelligenceCards from '../../components/IntelligenceCards';
import RangePicker from '../../components/RangePicker';
import { Delta } from '../../components/ui';
import { DirIcon, Level, Pager, dirLabel } from '../../components/kit';
import { useCallsData, useDashData, pct, rangeWords, who } from '../../lib/data';
import { RISK_LEVELS, callTime, fmtDateTime, fmtDuration, prettyCategory } from '../../lib/format';

/* Design 2 · Classic ERP: a report sheet. Figures in a ruled grid, everything else in plain tables. */

export function Dashboard() {
  const d = useDashData();
  const navigate = useNavigate();
  const { p, s, prev, range } = d;
  const vs = range.key === 'all' ? '' : 'vs previous period';
  const figures = [
    ['Calls recorded', p.calls ?? 0, <Delta key="a" now={p.calls} prev={prev?.calls} neutral label={vs} />],
    ['High-risk calls', p.high_risk ?? 0, <Delta key="b" now={p.high_risk} prev={prev?.high_risk} upIsBad label={vs} />],
    ['Average risk score', `${p.avg_score ?? 0} / 100`, <Delta key="c" now={p.avg_score} prev={prev?.avg_score} upIsBad label={vs} />],
    ['Analysis coverage', `${pct(p.analysed, p.calls)}%`, `${p.analysed ?? 0} of ${p.calls ?? 0} analysed`],
    ['Calls today', d.today?.calls ?? 0, `${d.today?.high_risk ?? 0} high-risk`],
    ['Incoming / outgoing', `${d.dir.in} / ${d.dir.out}`, `${pct(d.dir.in, d.dir.in + d.dir.out)}% incoming`],
    ['Average call length', fmtDuration(p.avg_duration_s), rangeWords(range)],
    ['Not analysed', d.notAnalysed, `${s.failed_calls ?? 0} failed · ${s.pending_calls ?? 0} waiting`],
  ];
  return (
    <div className="cl">
      {d.error && <div className="alert">{d.error}. Make sure the backend API is running.</div>}
      <div className="cl-title">
        <div><h1>Call risk report</h1><p>Period: {rangeWords(range)} · generated {new Date().toLocaleString()}</p></div>
        <RangePicker range={range} params={d.params} setParams={d.setParams} />
      </div>

      <section className="cl-sheet">
        <h2 className="cl-h">Key figures</h2>
        <div className="cl-figs">
          {figures.map(([k, v, sub]) => (
            <div key={k} className="cl-fig"><span>{k}</span><b>{d.loading ? '…' : v}</b><small>{sub}</small></div>
          ))}
        </div>
      </section>

      <IntelligenceCards data={d.data} rangeLabel={rangeWords(range)} />

      <div className="cl-two">
        <section className="cl-sheet">
          <h2 className="cl-h">Risk summary <Link to={d.linkTo({ sort: 'risk' })}>Open in call log <ChevronRight size={13} /></Link></h2>
          <table className="cl-table">
            <thead><tr><th>Risk level</th><th className="num">Calls</th><th className="num">Share of analysed</th></tr></thead>
            <tbody>
              {RISK_LEVELS.map((l) => (
                <tr key={l} onClick={() => navigate(d.linkTo({ risk_level: l }))}>
                  <td><Level level={l} /></td><td className="num strong">{d.countOf(l)}</td><td className="num">{pct(d.countOf(l), p.analysed)}%</td>
                </tr>
              ))}
              <tr className="cl-total"><td>Total analysed</td><td className="num strong">{p.analysed ?? 0}</td><td className="num">100%</td></tr>
            </tbody>
          </table>
        </section>
        <section className="cl-sheet">
          <h2 className="cl-h">Finding categories</h2>
          <table className="cl-table">
            <thead><tr><th>#</th><th>Category</th><th className="num">Findings</th></tr></thead>
            <tbody>
              {d.categories.length === 0 ? <tr><td colSpan={3} className="muted">Nothing flagged in {rangeWords(range)}.</td></tr>
                : d.categories.slice(0, 7).map((c, i) => (
                  <tr key={c.category}><td className="muted">{i + 1}</td><td>{prettyCategory(c.category)}</td><td className="num strong">{c.count}</td></tr>
                ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className="cl-sheet">
        <h2 className="cl-h">Latest calls <Link to="/calls">Full call log <ChevronRight size={13} /></Link></h2>
        <div className="cl-scroll">
          <table className="cl-table">
            <thead><tr><th>Date &amp; time</th><th>Contact</th><th>Number</th><th>Direction</th><th className="num">Length</th><th>Risk</th><th className="num">Score</th><th>Summary</th></tr></thead>
            <tbody>
              {d.recent.map((c) => (
                <tr key={c.id} onClick={() => navigate(`/calls/${c.id}`)}>
                  <td className="nowrap">{fmtDateTime(callTime(c))}</td><td className="strong nowrap">{who(c)}</td><td className="muted nowrap">{c.contact_name ? c.phone_number : ''}</td>
                  <td className="nowrap">{dirLabel(c)}</td><td className="num">{fmtDuration(c.duration_s)}</td><td><Level call={c} /></td>
                  <td className="num strong">{c.score ?? '–'}</td><td className="cl-sum"><span className="cl-clamp">{c.one_line_summary || c.summary || '–'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Radio({ name, value, current, onPick, children }) {
  return (
    <label className="cl-opt"><input type="radio" name={name} checked={current === value} onChange={() => onPick(value)} />{children}</label>
  );
}

export function Calls() {
  const d = useCallsData({ pageSize: 25 });
  const navigate = useNavigate();
  return (
    <div className="cl">
      <div className="cl-title">
        <div><h1>Call register</h1><p>{d.loading ? 'Loading…' : `${d.total} records · ${rangeWords(d.range)}`}</p></div>
        <RangePicker range={d.range} params={d.params} setParams={d.setParams} />
      </div>
      {d.error && <div className="alert">{d.error}</div>}
      <div className="cl-split">
        <aside className="cl-sheet cl-filters">
          <h2 className="cl-h">Filters {d.filtered && <button type="button" className="xlink" onClick={d.clear}>Reset</button>}</h2>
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
        <section className="cl-sheet cl-grow">
          <div className="cl-scroll">
            <table className="cl-table">
              <thead><tr><th>#</th><th>Date &amp; time</th><th>Contact</th><th>Direction</th><th className="num">Length</th><th>Risk</th><th className="num">Score</th><th>Summary</th></tr></thead>
              <tbody>
                {d.rows.length === 0 ? <tr><td colSpan={8} className="muted cl-empty">{d.loading ? 'Loading…' : 'No calls match these filters.'}</td></tr>
                  : d.rows.map((c, i) => (
                    <tr key={c.id} onClick={() => navigate(`/calls/${c.id}`)}>
                      <td className="muted">{d.page * d.pageSize + i + 1}</td>
                      <td className="nowrap">{fmtDateTime(callTime(c))}</td>
                      <td className="nowrap"><b>{who(c)}</b>{c.contact_name && <small className="cl-sub">{c.phone_number}</small>}</td>
                      <td className="nowrap"><span className="dir"><DirIcon call={c} size={13} />{dirLabel(c)}</span></td>
                      <td className="num">{fmtDuration(c.duration_s)}</td>
                      <td><Level call={c} /></td>
                      <td className="num strong">{c.score ?? '–'}</td>
                      <td className="cl-sum"><span className="cl-clamp">{c.one_line_summary || c.summary || '–'}</span></td>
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
