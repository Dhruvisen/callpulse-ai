import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { apiUrl, fetchCallDetail } from '../../api';
import { RiskBadge, Skeleton, StatusPill } from '../../components/ui';
import { Level } from '../../components/kit';
import { callTime, fmtDuration, fmtSize, parseTranscript, prettyCategory, riskOf } from '../../lib/format';
import './classic.css';

/* Design 2 · Classic ERP, call record: a form header, then numbered sections as plain tables. */

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));
const mmss = (sec) => { const s = Math.max(0, Math.floor(Number(sec) || 0)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const join = (xs) => list(xs).map(text).filter(Boolean).join(', ');

function Section({ title, count, children }) {
  return (
    <section className="cx-sheet cx-sec">
      <h2 className="cx-h"><span>{title}</span>{count != null && <span className="cx-meta">{count}</span>}</h2>
      {children}
    </section>
  );
}

const Field = ({ label, children }) => <div className="cx-field"><span>{label}</span><b>{children || '–'}</b></div>;

export default function ClassicDetail() {
  const { id } = useParams();
  const { tick } = useOutletContext();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    fetchCallDetail(id).then((r) => { if (alive) { setD(r); setError(''); } }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [id, tick]);

  const back = <Link to="/calls" className="cx-link cx-noprint"><ArrowLeft size={14} /> Back to call register</Link>;
  if (error && !d) return <div className="cx">{back}<div className="alert">{error}</div></div>;
  if (!d) return <div className="cx">{back}<Skeleton h={200} /></div>;

  const a = d.analysis || {};
  const done = d.analysis_status === 'completed';
  const risk = a.overall_risk || {};
  const cs = a.customer_sentiment || {};
  const sent = a.sentiment_summary || {};
  const verdict = a.daily_verdict || {};
  const findings = list(a.findings);
  const flags = list(a.red_flags);
  const params = list(a.parameters).filter((p) => p.applicable !== false);
  const coaching = list(a.coaching);
  const signals = list(a.watch_signals);
  const lines = parseTranscript(d.text);
  const flagged = Object.entries(a.category_scorecard || {}).filter(([, v]) => v?.flagged);
  const when = callTime(d);
  const level = risk.risk_level || (done ? 'CLEAN' : null);

  return (
    <div className="cx cx-record">
      <div className="cx-title">
        <div><h1>Call record #{d.id}</h1><p>{d.contact_name || d.phone_number || 'Unknown contact'}{when ? ` · ${when.toLocaleString()}` : ''}</p></div>
        <div className="cx-actions">{back}<button type="button" className="btn btn-sm cx-noprint" onClick={() => window.print()}><Printer size={14} /> Print</button></div>
      </div>

      <section className="cx-sheet">
        <h2 className="cx-h"><span>Record header</span>{level ? <RiskBadge level={level} /> : <StatusPill status={d.analysis_status} />}</h2>
        <div className="cx-fields">
          <Field label="Contact">{d.contact_name}</Field>
          <Field label="Number">{d.phone_number}</Field>
          <Field label="Date and time">{when ? when.toLocaleString() : ''}</Field>
          <Field label="Direction">{d.direction === 'outgoing' ? 'Outgoing' : 'Incoming'}</Field>
          <Field label="Length">{fmtDuration(d.duration_s || d.audio_seconds)}</Field>
          <Field label="Risk level">{level ? <Level level={level} /> : 'Pending'}</Field>
          <Field label="Risk score">{d.score != null ? `${d.score} / 100` : ''}</Field>
          <Field label="QA score">{a.call_score != null ? `${a.call_score} / 100` : ''}</Field>
          <Field label="Department">{a.department ? `${prettyCategory(a.department)}${a.department_inferred ? ' (inferred)' : ''}` : ''}</Field>
          <Field label="Language">{a.primary_language}</Field>
          <Field label="Outcome">{a.outcome}</Field>
          <Field label="Customer sentiment">{cs.start || cs.end ? `${cs.start || '?'} → ${cs.end || '?'}` : ''}</Field>
          <Field label="Agent sentiment">{a.agent_sentiment}</Field>
          <Field label="Findings / signals">{`${findings.length} / ${signals.length}`}</Field>
          <Field label="Transcript"><StatusPill status={d.transcript_status} /></Field>
          <Field label="Analysis"><StatusPill status={d.analysis_status} /></Field>
        </div>
        {d.audio_url && <div className="cx-audio cx-noprint"><audio className="audio" controls preload="metadata" src={apiUrl(d.audio_url)} /></div>}
      </section>

      <div className="cx-numbered">
        {!done ? (
          <Section title="Analysis">
            {d.analysis_error && <div className="alert">Analysis error: {d.analysis_error}</div>}
            <p className="cx-pad muted">Analysis is {d.analysis_status}. Transcription is {d.transcript_status}. Results appear here when the analysis finishes.</p>
          </Section>
        ) : (
          <>
            <Section title="Summary and verdict">
              <div className="cx-body">
                <div className={`cx-verdict ${['CRITICAL', 'HIGH'].includes(risk.risk_level) || risk.requires_immediate_escalation ? 'action' : 'ok'}`}>
                  <b>{risk.requires_immediate_escalation ? 'Marked for escalation' : `${prettyCategory(risk.risk_level || 'CLEAN')} risk`}</b>
                  <span>{(risk.requires_immediate_escalation && risk.escalation_reason) || risk.one_line_summary || 'No risk summary.'}</span>
                </div>
                <p className="cx-text">{a.summary || 'No summary.'}</p>
                <table className="cx-table cx-kv"><tbody>
                  <tr className="static"><th>Result</th><td>{verdict.clean_day !== false ? 'Clean' : 'Flagged'}{verdict.action_required ? ' · action required' : ''}</td></tr>
                  {flagged.length > 0 && <tr className="static"><th>Areas flagged</th><td>{flagged.map(([k]) => prettyCategory(k)).join(', ')}</td></tr>}
                  {sent.overall_morale && <tr className="static"><th>Mood</th><td>{cs.end || sent.overall_morale}</td></tr>}
                  {list(sent.key_grievances).length > 0 && <tr className="static"><th>Concerns</th><td>{join(sent.key_grievances)}</td></tr>}
                  {list(sent.notable_positives).length > 0 && <tr className="static"><th>Positives</th><td>{join(sent.notable_positives)}</td></tr>}
                  {sent.hr_worthy_notes && <tr className="static"><th>Notes</th><td>{sent.hr_worthy_notes}</td></tr>}
                </tbody></table>
              </div>
            </Section>

            <Section title="Risk findings" count={findings.length}>
              {findings.length === 0 ? <p className="cx-pad muted">No risk findings in this call.</p> : (
                <div className="cx-scroll"><table className="cx-table">
                  <thead><tr><th>#</th><th>Category</th><th>Severity</th><th>Time</th><th className="num">Confidence</th><th>Evidence and reasoning</th><th>Entities</th></tr></thead>
                  <tbody>{findings.map((f, i) => {
                    const e = f.entities || {};
                    const ents = [['People', e.persons], ['Companies', e.companies], ['Amounts', e.amounts], ['Dates', e.dates_commitments], ['Numbers', e.phone_numbers]].filter(([, v]) => list(v).length);
                    return (
                      <tr key={f.finding_id || i} className="static">
                        <td className="muted">{i + 1}</td><td className="strong">{prettyCategory(f.category)}</td><td><Level level={String(f.severity || 'MEDIUM').toUpperCase()} /></td>
                        <td className="nowrap">{f.timestamp || '–'}</td><td className="num">{f.confidence != null ? `${Math.round(Number(f.confidence) * 100)}%` : '–'}</td>
                        <td>{f.evidence_quote_original && <q>{f.evidence_quote_original}</q>}{f.evidence_quote_english && <small className="cx-subtext">{f.evidence_quote_english}</small>}{f.context_reasoning && <span className="cx-reason">{f.context_reasoning}</span>}</td>
                        <td>{ents.map(([k, v]) => <small key={k} className="cx-subtext"><b>{k}:</b> {join(v)}</small>)}</td>
                      </tr>
                    );
                  })}</tbody>
                </table></div>
              )}
            </Section>

            {flags.length > 0 && (
              <Section title="Red flags" count={flags.length}>
                <div className="cx-scroll"><table className="cx-table">
                  <thead><tr><th>#</th><th>Type</th><th>Evidence</th><th>Note</th></tr></thead>
                  <tbody>{flags.map((rf, i) => <tr key={i} className="static"><td className="muted">{i + 1}</td><td className="strong">{prettyCategory(rf.type)}</td><td>{rf.evidence ? <q>{rf.evidence}</q> : '–'}</td><td>{rf.note || '–'}</td></tr>)}</tbody>
                </table></div>
              </Section>
            )}

            {params.length > 0 && (
              <Section title="QA scorecard" count={`${params.length} parameters`}>
                <div className="cx-scroll"><table className="cx-table">
                  <thead><tr><th>Parameter</th><th className="num">Weight</th><th className="num">Score</th><th>Reason</th><th>Evidence</th></tr></thead>
                  <tbody>{params.map((p, i) => (
                    <tr key={p.key || i} className="static">
                      <td className="strong">{p.parameter || prettyCategory(p.key)}</td><td className="num">{p.weight ?? 1}</td>
                      <td className="num"><span className={`cx-score ${p.score >= 4 ? 'ok' : p.score >= 3 ? 'watch' : 'action'}`}>{p.score ?? '–'}/5</span></td>
                      <td>{p.reason || '–'}</td><td>{p.evidence ? <q>{p.evidence}</q> : '–'}</td>
                    </tr>
                  ))}
                  {a.call_score != null && <tr className="cx-total"><td>Overall QA score</td><td /><td className="num">{a.call_score}/100</td><td colSpan={2} /></tr>}
                  </tbody>
                </table></div>
              </Section>
            )}

            {coaching.length > 0 && (
              <Section title="Coaching" count={coaching.length}>
                <div className="cx-scroll"><table className="cx-table">
                  <thead><tr><th>Parameter</th><th>Agent said</th><th>Should say</th><th>Tip</th></tr></thead>
                  <tbody>{coaching.map((c, i) => <tr key={i} className="static"><td className="strong">{prettyCategory(c.parameter)}</td><td>{c.agent_said ? <q>{c.agent_said}</q> : '–'}</td><td>{c.should_say ? <q>{c.should_say}</q> : '–'}</td><td>{c.tip || '–'}</td></tr>)}</tbody>
                </table></div>
              </Section>
            )}

            {signals.length > 0 && (
              <Section title="Watch signals" count={signals.length}>
                <div className="cx-scroll"><table className="cx-table">
                  <thead><tr><th>Category</th><th>Time</th><th className="num">Confidence</th><th>Note</th></tr></thead>
                  <tbody>{signals.map((w, i) => <tr key={i} className="static"><td className="strong">{prettyCategory(w.category)}</td><td className="nowrap">{w.timestamp || '–'}</td><td className="num">{w.confidence != null ? `${Math.round(Number(w.confidence) * 100)}%` : '–'}</td><td>{w.note}</td></tr>)}</tbody>
                </table></div>
              </Section>
            )}

            {(a.best_moment?.evidence || a.worst_moment?.evidence) && (
              <Section title="Best and worst moments">
                <table className="cx-table"><thead><tr><th>Moment</th><th>Evidence</th><th>Why</th></tr></thead><tbody>
                  {a.best_moment?.evidence && <tr className="static"><td className="strong">Best</td><td><q>{a.best_moment.evidence}</q></td><td>{a.best_moment.why}</td></tr>}
                  {a.worst_moment?.evidence && <tr className="static"><td className="strong">Worst</td><td><q>{a.worst_moment.evidence}</q></td><td>{a.worst_moment.why}</td></tr>}
                </tbody></table>
              </Section>
            )}
          </>
        )}

        <Section title="Transcript" count={lines.length || null}>
          {d.transcript_error && <div className="alert">Transcript error: {d.transcript_error}</div>}
          {lines.length === 0 ? <p className="cx-pad muted">No transcript yet. It appears when the speech-to-text step finishes.</p> : (
            <div className="cx-scroll cx-tall"><table className="cx-table">
              <thead><tr><th>Time</th><th>Speaker</th><th>Text</th></tr></thead>
              <tbody>{lines.map((l) => <tr key={l.id} className="static"><td className="nowrap muted">{l.start != null ? mmss(l.start) : ''}</td><td className="strong nowrap">{l.speaker || ''}</td><td>{l.text}</td></tr>)}</tbody>
            </table></div>
          )}
        </Section>

        <Section title="Processing information">
          <table className="cx-table cx-kv"><tbody>
            <tr className="static"><th>Audio source</th><td>{d.audio_source || '–'}</td><th>File size</th><td>{fmtSize(d.file_size)}</td></tr>
            <tr className="static"><th>Processing time</th><td>{d.processing_ms ? `${(d.processing_ms / 1000).toFixed(1)} s` : '–'}</td><th>Device</th><td>{d.device_id || '–'}</td></tr>
            <tr className="static"><th>Uploaded</th><td>{d.created_at ? new Date(d.created_at).toLocaleString() : '–'}</td><th>Risk (list view)</th><td>{riskOf(d) ? prettyCategory(riskOf(d)) : 'Pending'}</td></tr>
          </tbody></table>
        </Section>
      </div>
    </div>
  );
}
