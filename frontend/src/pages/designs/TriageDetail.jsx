import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, Quote, ShieldCheck } from 'lucide-react';
import { apiUrl, fetchCallDetail } from '../../api';
import { RISK_META, RiskBadge, Skeleton, StatusPill } from '../../components/ui';
import { DirIcon, riskVar } from '../../components/kit';
import { callTime, fmtDuration, fmtSize, parseTranscript, prettyCategory } from '../../lib/format';

/* Design 9 · Triage. Shared case view (used by the dashboard preview and the call page) and the call page itself:
   analysis on the left, the transcript always visible on the right. */

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));
const mmss = (sec) => { const s = Math.max(0, Math.floor(Number(sec) || 0)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const tone = (s) => (s >= 4 ? 'var(--risk-clean)' : s >= 3 ? 'var(--risk-medium)' : 'var(--risk-critical)');

function Chips({ label, items }) {
  const xs = list(items).map(text).filter(Boolean);
  if (!xs.length) return null;
  return <div className="tg-chips"><span>{label}</span>{xs.map((x, i) => <em key={i}>{x}</em>)}</div>;
}

function Block({ title, count, children, to }) {
  return (
    <section className="tg-block">
      <h3><span>{title}</span>{count != null && <small>{count}</small>}{to}</h3>
      {children}
    </section>
  );
}

/** The analysis of one call. `compact` keeps the first few items of each list (dashboard preview). */
export function CaseAnalysis({ d, compact = false }) {
  const a = d.analysis || {};
  const risk = a.overall_risk || {};
  const findings = list(a.findings);
  const flags = list(a.red_flags);
  const params = list(a.parameters).filter((p) => p.applicable !== false);
  const coaching = list(a.coaching);
  const signals = list(a.watch_signals);
  const cs = a.customer_sentiment || {};
  const sent = a.sentiment_summary || {};
  const serious = risk.requires_immediate_escalation || ['CRITICAL', 'HIGH'].includes(risk.risk_level);
  const cap = (xs, n) => (compact ? xs.slice(0, n) : xs);
  if (d.analysis_status !== 'completed') {
    return (
      <div className="tg-pending">
        {d.analysis_error && <div className="alert">Analysis error: {d.analysis_error}</div>}
        <p>Analysis is {d.analysis_status}. Transcription is {d.transcript_status}. Results appear here when the analysis finishes.</p>
      </div>
    );
  }
  const lowest = params.slice().sort((x, y) => (x.score ?? 9) - (y.score ?? 9));
  return (
    <div className="tg-case">
      <div className={`tg-verdict ${serious ? 'bad' : 'ok'}`}>
        {serious ? <AlertTriangle size={18} /> : <ShieldCheck size={18} />}
        <div>
          <b>{risk.requires_immediate_escalation ? 'Marked for escalation' : `${RISK_META[risk.risk_level]?.label || 'Clean'} risk`}</b>
          <span>{(risk.requires_immediate_escalation && risk.escalation_reason) || risk.one_line_summary || 'No risk summary.'}</span>
        </div>
      </div>

      <Block title="Summary">
        <p className="tg-text">{a.summary || 'No summary.'}</p>
        <div className="tg-tags">
          {a.department && <em>{prettyCategory(a.department)}{a.department_inferred ? ' (inferred)' : ''}</em>}
          {a.primary_language && <em>Language: {a.primary_language}</em>}
          {a.outcome && <em>Outcome: {a.outcome}</em>}
          {(cs.start || cs.end) && <em>Customer: {cs.start || '?'} → {cs.end || '?'}</em>}
          {a.agent_sentiment && <em>Agent: {a.agent_sentiment}</em>}
        </div>
      </Block>

      <Block title="Risk findings" count={findings.length}>
        {findings.length === 0 ? <p className="tg-none">No risk findings in this call.</p> : cap(findings, 3).map((f, i) => {
          const e = f.entities || {};
          return (
            <article key={f.finding_id || i} className="tg-item" style={{ '--c': riskVar(String(f.severity || 'MEDIUM')) }}>
              <header><RiskBadge level={f.severity || 'MEDIUM'} /><b>{prettyCategory(f.category)}</b><small>{f.timestamp ? `at ${f.timestamp}` : ''}{f.confidence != null ? ` · ${Math.round(Number(f.confidence) * 100)}% confidence` : ''}</small></header>
              {f.evidence_quote_original && <blockquote><Quote size={13} />{f.evidence_quote_original}</blockquote>}
              {f.evidence_quote_english && !compact && <p className="tg-muted">{f.evidence_quote_english}</p>}
              {f.context_reasoning && <p>{f.context_reasoning}</p>}
              {!compact && <><Chips label="People" items={e.persons} /><Chips label="Companies" items={e.companies} /><Chips label="Amounts" items={e.amounts} /><Chips label="Dates" items={e.dates_commitments} /><Chips label="Numbers" items={e.phone_numbers} /></>}
            </article>
          );
        })}
        {compact && findings.length > 3 && <p className="tg-more">+ {findings.length - 3} more in the full record</p>}
      </Block>

      {flags.length > 0 && (
        <Block title="Red flags" count={flags.length}>
          {cap(flags, 2).map((rf, i) => (
            <article key={i} className="tg-item" style={{ '--c': 'var(--risk-critical)' }}>
              <header><b>{prettyCategory(rf.type)}</b></header>
              {rf.evidence && <blockquote><Quote size={13} />{rf.evidence}</blockquote>}
              {rf.note && <p>{rf.note}</p>}
            </article>
          ))}
        </Block>
      )}

      {params.length > 0 && (
        <Block title={compact ? 'Weakest QA areas' : 'QA scorecard'} count={compact ? `${params.length} scored` : params.length}>
          {a.call_score != null && <p className="tg-score">QA score <b>{a.call_score}</b>/100</p>}
          {cap(compact ? lowest : params, 3).map((p, i) => (
            <article key={p.key || i} className="tg-item" style={{ '--c': tone(p.score) }}>
              <header><span className="tg-pill">{p.score ?? '–'}/5</span><b>{p.parameter || prettyCategory(p.key)}</b><small>weight {p.weight ?? 1}</small></header>
              {p.reason && <p>{p.reason}</p>}
              {p.evidence && !compact && <blockquote><Quote size={13} />{p.evidence}</blockquote>}
            </article>
          ))}
        </Block>
      )}

      {coaching.length > 0 && (
        <Block title="Coaching" count={coaching.length}>
          {cap(coaching, 2).map((c, i) => (
            <article key={i} className="tg-item" style={{ '--c': 'var(--risk-medium)' }}>
              <header><b>{prettyCategory(c.parameter)}</b></header>
              {c.agent_said && <blockquote><Quote size={13} />Agent said: {c.agent_said}</blockquote>}
              {c.should_say && <p><b>Should say:</b> {c.should_say}</p>}
              {c.tip && <p className="tg-muted">{c.tip}</p>}
            </article>
          ))}
        </Block>
      )}

      {!compact && signals.length > 0 && (
        <Block title="Watch signals" count={signals.length}>
          {signals.map((w, i) => (
            <article key={i} className="tg-item" style={{ '--c': 'var(--risk-medium)' }}>
              <header><b>{prettyCategory(w.category)}</b><small>{w.timestamp ? `at ${w.timestamp}` : ''}{w.confidence != null ? ` · ${Math.round(Number(w.confidence) * 100)}%` : ''}</small></header>
              <p>{w.note}</p>
            </article>
          ))}
        </Block>
      )}

      {!compact && (a.best_moment?.evidence || a.worst_moment?.evidence) && (
        <div className="tg-two">
          {a.best_moment?.evidence && <Block title="Best moment"><blockquote><Quote size={13} />{a.best_moment.evidence}</blockquote><p className="tg-muted">{a.best_moment.why}</p></Block>}
          {a.worst_moment?.evidence && <Block title="Worst moment"><blockquote><Quote size={13} />{a.worst_moment.evidence}</blockquote><p className="tg-muted">{a.worst_moment.why}</p></Block>}
        </div>
      )}

      {!compact && (sent.overall_morale || cs.end || a.daily_verdict) && (
        <Block title="Sentiment and verdict">
          <p className="tg-text">Mood: <b>{cs.end || sent.overall_morale || '–'}</b> · Result: <b>{a.daily_verdict?.clean_day !== false ? 'Clean' : 'Flagged'}</b>{a.daily_verdict?.action_required ? ' · action required' : ''}</p>
          <Chips label="Concerns" items={sent.key_grievances} />
          <Chips label="Positives" items={sent.notable_positives} />
          {sent.hr_worthy_notes && <p className="tg-muted">{sent.hr_worthy_notes}</p>}
        </Block>
      )}
    </div>
  );
}

export default function TriageDetail() {
  const { id } = useParams();
  const { tick } = useOutletContext();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    fetchCallDetail(id).then((r) => { if (alive) { setD(r); setError(''); } }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [id, tick]);

  const back = <Link to="/calls" className="tg-back"><ArrowLeft size={15} /> All calls</Link>;
  if (error && !d) return <div className="tg">{back}<div className="alert">{error}</div></div>;
  if (!d) return <div className="tg">{back}<Skeleton h={240} /></div>;

  const a = d.analysis || {};
  const level = a.overall_risk?.risk_level || (d.analysis_status === 'completed' ? 'CLEAN' : null);
  const when = callTime(d);
  const lines = parseTranscript(d.text);
  const speakers = [...new Set(lines.map((l) => l.speaker).filter(Boolean))];

  return (
    <div className="tg">
      {back}
      <header className="tg-hero" style={{ '--c': riskVar(level) }}>
        <span className="tg-bigscore">{d.score ?? '–'}</span>
        <div className="tg-hero-main">
          <h1>{d.contact_name || d.phone_number || `Call #${d.id}`}</h1>
          <p>{d.contact_name ? `${d.phone_number} · ` : ''}<DirIcon call={d} size={13} /> {d.direction === 'outgoing' ? 'Outgoing' : 'Incoming'} · {fmtDuration(d.duration_s || d.audio_seconds)}{when ? ` · ${when.toLocaleString()}` : ''}</p>
        </div>
        <div className="tg-hero-end">{level ? <RiskBadge level={level} /> : <StatusPill status={d.analysis_status} />}<small>risk score, out of 100</small></div>
      </header>

      <div className="tg-detail">
        <div className="tg-left">
          <CaseAnalysis d={d} />
          <Block title="Call information">
            <dl className="tg-dl">
              {[['Transcript', <StatusPill key="t" status={d.transcript_status} />], ['Analysis', <StatusPill key="a" status={d.analysis_status} />], ['Audio source', d.audio_source || '–'], ['File size', fmtSize(d.file_size)], ['Processing time', d.processing_ms ? `${(d.processing_ms / 1000).toFixed(1)} s` : '–'], ['Device', d.device_id || '–'], ['Uploaded', d.created_at ? new Date(d.created_at).toLocaleString() : '–']].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </Block>
        </div>
        <aside className="tg-right">
          {d.audio_url && <audio className="audio" controls preload="metadata" src={apiUrl(d.audio_url)} />}
          <Block title="Transcript" count={lines.length || null}>
            {d.transcript_error && <div className="alert">Transcript error: {d.transcript_error}</div>}
            {lines.length === 0 ? <p className="tg-none">No transcript yet. It appears when the speech-to-text step finishes.</p> : (
              <div className="tg-ts">
                {lines.map((l, i) => {
                  const side = Math.max(0, speakers.indexOf(l.speaker)) % 2;
                  const same = i > 0 && lines[i - 1].speaker === l.speaker;
                  return (
                    <div key={l.id} className={`tg-line s${side}`}>
                      {!same && <span>{l.speaker || 'Speaker'}{l.start != null && <small>{mmss(l.start)}</small>}</span>}
                      <p>{l.text}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </Block>
        </aside>
      </div>
    </div>
  );
}

export const OpenRecord = ({ id }) => <Link to={`/calls/${id}`} className="btn btn-primary btn-sm">Open full record <ArrowRight size={14} /></Link>;
