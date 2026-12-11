import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Quote } from 'lucide-react';
import { apiUrl, fetchCallDetail } from '../../api';
import { RISK_META, RiskBadge, Skeleton, StatusPill } from '../../components/ui';
import { DirIcon, riskVar } from '../../components/kit';
import { callTime, fmtDuration, fmtSize, parseTranscript, prettyCategory } from '../../lib/format';

/* Design 8 · Board, call page: a sticky caller panel on the left, the analysis in tabs on the right. */

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));
const mmss = (sec) => { const s = Math.max(0, Math.floor(Number(sec) || 0)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const scoreTone = (s) => (s >= 4 ? 'var(--risk-clean)' : s >= 3 ? 'var(--risk-medium)' : 'var(--risk-critical)');

function Chips({ label, items }) {
  const xs = list(items).map(text).filter(Boolean);
  if (!xs.length) return null;
  return <div className="bd8d-chips"><span>{label}</span>{xs.map((x, i) => <em key={i}>{x}</em>)}</div>;
}

function Card({ title, count, tone, children }) {
  return (
    <section className="bd8d-card" style={tone ? { '--c': tone } : undefined}>
      <h3>{title}{count != null && <span>{count}</span>}</h3>
      {children}
    </section>
  );
}

const Empty = ({ children }) => <p className="bd8d-empty">{children}</p>;

function Overview({ d, a }) {
  const risk = a.overall_risk || {};
  const cs = a.customer_sentiment || {};
  const sent = a.sentiment_summary || {};
  const verdict = a.daily_verdict || {};
  const flagged = Object.entries(a.category_scorecard || {}).filter(([, v]) => v?.flagged);
  const serious = risk.requires_immediate_escalation || ['CRITICAL', 'HIGH'].includes(risk.risk_level);
  if (d.analysis_status !== 'completed') {
    return (
      <Card title="Analysis">
        {d.analysis_error && <div className="alert">Analysis error: {d.analysis_error}</div>}
        <Empty>Analysis is {d.analysis_status}. Transcription is {d.transcript_status}. Results appear here when the analysis finishes.</Empty>
      </Card>
    );
  }
  return (
    <>
      <div className={`bd8d-verdict ${serious ? 'bad' : 'ok'}`}>
        <AlertTriangle size={18} />
        <div>
          <b>{risk.requires_immediate_escalation ? 'Marked for escalation' : `${RISK_META[risk.risk_level]?.label || 'Clean'} risk`}</b>
          <span>{(risk.requires_immediate_escalation && risk.escalation_reason) || risk.one_line_summary || 'No risk summary.'}</span>
        </div>
      </div>
      <Card title="Summary">
        <p className="bd8d-sum">{a.summary || 'No summary.'}</p>
        <div className="bd8d-tags">
          {a.department && <em>{prettyCategory(a.department)}{a.department_inferred ? ' (inferred)' : ''}</em>}
          {a.primary_language && <em>Language: {a.primary_language}</em>}
          {a.outcome && <em>Outcome: {a.outcome}</em>}
          {(cs.start || cs.end) && <em>Customer: {cs.start || '?'} → {cs.end || '?'}</em>}
          {a.agent_sentiment && <em>Agent: {a.agent_sentiment}</em>}
        </div>
      </Card>
      {(a.best_moment?.evidence || a.worst_moment?.evidence) && (
        <div className="bd8d-two">
          {a.best_moment?.evidence && <Card title="Best moment" tone="var(--risk-clean)"><blockquote><Quote size={14} />{a.best_moment.evidence}</blockquote><p>{a.best_moment.why}</p></Card>}
          {a.worst_moment?.evidence && <Card title="Worst moment" tone="var(--risk-critical)"><blockquote><Quote size={14} />{a.worst_moment.evidence}</blockquote><p>{a.worst_moment.why}</p></Card>}
        </div>
      )}
      <div className="bd8d-two">
        <Card title="Sentiment">
          <p className="bd8d-big">{cs.end || sent.overall_morale || '–'}</p>
          <Chips label="Concerns" items={sent.key_grievances} />
          <Chips label="Positives" items={sent.notable_positives} />
          {sent.hr_worthy_notes && <p className="bd8d-note">{sent.hr_worthy_notes}</p>}
        </Card>
        <Card title="Verdict">
          <p className="bd8d-big">{verdict.clean_day !== false ? 'Clean' : 'Flagged'}</p>
          {verdict.action_required && <p className="bd8d-note"><b>Action required.</b></p>}
          {flagged.length > 0 && <div className="bd8d-chips"><span>Areas</span>{flagged.map(([k]) => <em key={k}>{prettyCategory(k)}</em>)}</div>}
        </Card>
      </div>
    </>
  );
}

function Transcript({ d }) {
  const lines = parseTranscript(d.text);
  const speakers = [...new Set(lines.map((l) => l.speaker).filter(Boolean))];
  if (d.transcript_error) return <div className="alert">Transcript error: {d.transcript_error}</div>;
  if (!lines.length) return <Empty>No transcript yet. It appears when the speech-to-text step finishes.</Empty>;
  return (
    <Card title="Transcript" count={lines.length}>
      <div className="bd8d-ts">
        {lines.map((l, i) => {
          const side = Math.max(0, speakers.indexOf(l.speaker)) % 2;
          const same = i > 0 && lines[i - 1].speaker === l.speaker;
          return (
            <div key={l.id} className={`bd8d-line s${side}`}>
              {!same && <span className="bd8d-sp">{l.speaker || 'Speaker'}{l.start != null && <small>{mmss(l.start)}</small>}</span>}
              <p>{l.text}</p>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Quality({ a }) {
  const params = list(a.parameters).filter((p) => p.applicable !== false);
  const coaching = list(a.coaching);
  if (!params.length && !coaching.length) return <Empty>No quality scorecard for this call yet.</Empty>;
  return (
    <>
      {params.length > 0 && (
        <Card title="QA scorecard" count={params.length}>
          {a.call_score != null && <p className="bd8d-big">{a.call_score}<small>/100 overall</small></p>}
          <div className="bd8d-rows">
            {params.map((p, i) => (
              <div key={p.key || i} className="bd8d-row" style={{ '--c': scoreTone(p.score) }}>
                <span className="bd8d-pill">{p.score ?? '–'}/5</span>
                <div><b>{p.parameter || prettyCategory(p.key)}</b><small>weight {p.weight ?? 1}</small>{p.reason && <p>{p.reason}</p>}{p.evidence && <blockquote><Quote size={13} />{p.evidence}</blockquote>}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
      {coaching.length > 0 && (
        <Card title="Coaching" count={coaching.length}>
          <div className="bd8d-rows">
            {coaching.map((c, i) => (
              <div key={i} className="bd8d-row" style={{ '--c': 'var(--risk-medium)' }}>
                <span className="bd8d-pill">Tip</span>
                <div><b>{prettyCategory(c.parameter)}</b>
                  {c.agent_said && <blockquote><Quote size={13} />Agent said: {c.agent_said}</blockquote>}
                  {c.should_say && <p><b>Should say:</b> {c.should_say}</p>}
                  {c.tip && <small>{c.tip}</small>}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}

function Risks({ a }) {
  const findings = list(a.findings);
  const flags = list(a.red_flags);
  const signals = list(a.watch_signals);
  if (!findings.length && !flags.length && !signals.length) return <Empty>No risk findings, red flags or watch signals in this call.</Empty>;
  return (
    <>
      <Card title="Risk findings" count={findings.length}>
        {findings.length === 0 ? <Empty>No risk findings.</Empty> : (
          <div className="bd8d-rows">
            {findings.map((f, i) => {
              const e = f.entities || {};
              return (
                <div key={f.finding_id || i} className="bd8d-row" style={{ '--c': riskVar(String(f.severity || 'MEDIUM')) }}>
                  <RiskBadge level={f.severity || 'MEDIUM'} />
                  <div>
                    <b>{prettyCategory(f.category)}</b>
                    <small>{f.timestamp ? `at ${f.timestamp}` : ''}{f.confidence != null ? ` · ${Math.round(Number(f.confidence) * 100)}% confidence` : ''}</small>
                    {f.evidence_quote_original && <blockquote><Quote size={13} />{f.evidence_quote_original}</blockquote>}
                    {f.evidence_quote_english && <p className="bd8d-muted">{f.evidence_quote_english}</p>}
                    {f.context_reasoning && <p>{f.context_reasoning}</p>}
                    <Chips label="People" items={e.persons} /><Chips label="Companies" items={e.companies} /><Chips label="Amounts" items={e.amounts} />
                    <Chips label="Dates" items={e.dates_commitments} /><Chips label="Numbers" items={e.phone_numbers} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      {flags.length > 0 && (
        <Card title="Red flags" count={flags.length} tone="var(--risk-critical)">
          <div className="bd8d-rows">
            {flags.map((rf, i) => (
              <div key={i} className="bd8d-row" style={{ '--c': 'var(--risk-critical)' }}>
                <span className="bd8d-pill">Flag</span>
                <div><b>{prettyCategory(rf.type)}</b>{rf.evidence && <blockquote><Quote size={13} />{rf.evidence}</blockquote>}{rf.note && <p>{rf.note}</p>}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
      {signals.length > 0 && (
        <Card title="Watch signals" count={signals.length}>
          <div className="bd8d-rows">
            {signals.map((w, i) => (
              <div key={i} className="bd8d-row" style={{ '--c': 'var(--risk-medium)' }}>
                <span className="bd8d-pill">Watch</span>
                <div><b>{prettyCategory(w.category)}</b><small>{w.timestamp ? `at ${w.timestamp}` : ''}{w.confidence != null ? ` · ${Math.round(Number(w.confidence) * 100)}%` : ''}</small><p>{w.note}</p></div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}

function Details({ d }) {
  const rows = [
    ['Transcript', <StatusPill key="t" status={d.transcript_status} />], ['Analysis', <StatusPill key="a" status={d.analysis_status} />],
    ['Audio source', d.audio_source || '–'], ['File size', fmtSize(d.file_size)],
    ['Processing time', d.processing_ms ? `${(d.processing_ms / 1000).toFixed(1)} s` : '–'], ['Device', d.device_id || '–'],
    ['Uploaded', d.created_at ? new Date(d.created_at).toLocaleString() : '–'],
  ];
  return <Card title="Call details"><dl className="bd8d-dl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Card>;
}

export default function CommandDetail() {
  const { id } = useParams();
  const { tick } = useOutletContext();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview');

  useEffect(() => {
    let alive = true;
    fetchCallDetail(id).then((r) => { if (alive) { setD(r); setError(''); } }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [id, tick]);

  const back = <Link to="/calls" className="bd8d-back"><ArrowLeft size={15} /> All calls</Link>;
  if (error && !d) return <div className="bd8 bd8d">{back}<div className="alert">{error}</div></div>;
  if (!d) return <div className="bd8 bd8d">{back}<Skeleton h={220} /></div>;

  const a = d.analysis || {};
  const level = a.overall_risk?.risk_level || (d.analysis_status === 'completed' ? 'CLEAN' : null);
  const when = callTime(d);
  const lines = parseTranscript(d.text).length;
  const nFind = list(a.findings).length + list(a.red_flags).length + list(a.watch_signals).length;
  const nQa = list(a.parameters).filter((p) => p.applicable !== false).length + list(a.coaching).length;
  const tabs = [['overview', 'Overview'], ['transcript', 'Transcript', lines], ['quality', 'Quality & coaching', nQa], ['risks', 'Risks', nFind], ['details', 'Details']];

  return (
    <div className="bd8 bd8d">
      {back}
      <div className="bd8d-grid">
        <aside className="bd8d-side" style={{ '--c': riskVar(level) }}>
          <div className="bd8d-score">
            <span className="bd8d-scorebox">{d.score ?? '–'}</span>
            <div>{level ? <RiskBadge level={level} /> : <StatusPill status={d.analysis_status} />}<small>risk score, out of 100</small></div>
          </div>
          <h1>{d.contact_name || d.phone_number || `Call #${d.id}`}</h1>
          {d.contact_name && <p className="bd8d-muted">{d.phone_number}</p>}
          <dl className="bd8d-facts">
            <div><dt>When</dt><dd>{when ? `${when.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : '–'}</dd></div>
            <div><dt>Direction</dt><dd><DirIcon call={d} size={13} /> {d.direction === 'outgoing' ? 'Outgoing' : 'Incoming'}</dd></div>
            <div><dt>Length</dt><dd>{fmtDuration(d.duration_s || d.audio_seconds)}</dd></div>
            <div><dt>Findings</dt><dd>{list(a.findings).length}</dd></div>
            <div><dt>Watch signals</dt><dd>{list(a.watch_signals).length}</dd></div>
            {a.call_score != null && <div><dt>QA score</dt><dd>{a.call_score}/100</dd></div>}
          </dl>
          {d.audio_url && <audio className="audio" controls preload="metadata" src={apiUrl(d.audio_url)} />}
        </aside>

        <div className="bd8d-main">
          <div className="bd8d-tabs" role="tablist" aria-label="Call sections">
            {tabs.map(([k, t, n]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t}{n ? <span>{n}</span> : null}</button>
            ))}
          </div>
          <div className="bd8d-panel" role="tabpanel">
            {tab === 'overview' && <Overview d={d} a={a} />}
            {tab === 'transcript' && <Transcript d={d} />}
            {tab === 'quality' && <Quality a={a} />}
            {tab === 'risks' && <Risks a={a} />}
            {tab === 'details' && <Details d={d} />}
          </div>
        </div>
      </div>
    </div>
  );
}
