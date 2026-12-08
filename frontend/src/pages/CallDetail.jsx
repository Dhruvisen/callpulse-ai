import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Clock, FileText, Gauge, Info, ListChecks, MessageSquareText, Radar, ShieldAlert, ShieldCheck, Smile, Volume2 } from 'lucide-react';
import { apiUrl, fetchCallDetail } from '../api';
import { RISK_META, RiskBadge, Skeleton, StatusPill } from '../components/ui';
import { callTime, fmtDuration, fmtSize, parseTranscript, prettyCategory } from '../lib/format';

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));
const mmss = (sec) => { const s = Math.max(0, Math.floor(Number(sec) || 0)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const SPEAKER_COLORS = ['series-1', 'series-2']; // categorical slots 1 and 2: identity, not status

function Box({ icon: Icon, title, count, right, children, className = '' }) {
  return (
    <section className={`card box ${className}`}>
      <header className="box-head">
        <div className="box-t"><Icon size={16} />{title}{count != null && <span className="pill">{count}</span>}</div>
        {right}
      </header>
      <div className="box-body">{children}</div>
    </section>
  );
}

function Chips({ label, items }) {
  const xs = list(items).map(text).filter(Boolean);
  if (!xs.length) return null;
  return <div className="kv"><span>{label}</span><div className="chips">{xs.map((x, i) => <span key={i} className="badge badge-neutral">{x}</span>)}</div></div>;
}

function Transcript({ d }) {
  const lines = parseTranscript(d.text);
  const speakers = [...new Set(lines.map((l) => l.speaker).filter(Boolean))];
  const colorOf = (s) => `var(--${SPEAKER_COLORS[speakers.indexOf(s) % SPEAKER_COLORS.length] || 'muted-foreground'})`;
  return (
    <Box icon={MessageSquareText} title="Transcript" count={lines.length || null} className="ts-box">
      {speakers.length > 0 && (
        <div className="ts-legend">{speakers.map((s) => <span key={s}><i style={{ background: `rgb(${colorOf(s)})` }} />{s}</span>)}</div>
      )}
      {d.transcript_error && <div className="alert" style={{ margin: '0 0 10px' }}>Transcript error: {d.transcript_error}</div>}
      {lines.length === 0 ? <div className="box-empty">No transcript yet. It appears when the speech-to-text step finishes.</div> : (
        <div className="ts">
          {lines.map((l, i) => {
            const same = i > 0 && lines[i - 1].speaker === l.speaker;
            return (
              <div key={l.id} className={`ts-row ${same ? 'cont' : ''}`}>
                <span className="ts-time">{l.start != null ? mmss(l.start) : ''}</span>
                <span className="ts-who" style={{ '--sp': l.speaker ? colorOf(l.speaker) : 'var(--muted-foreground)' }}>{same ? '' : (l.speaker || '')}</span>
                <p className="ts-text">{l.text}</p>
              </div>
            );
          })}
        </div>
      )}
    </Box>
  );
}

function Finding({ f }) {
  const e = f.entities || {};
  return (
    <div className="fd" style={{ '--c': `var(--risk-${String(f.severity || 'MEDIUM').toLowerCase()})` }}>
      <div className="fd-head">
        <RiskBadge level={f.severity || 'MEDIUM'} />
        <b>{prettyCategory(f.category)}</b>
        <span className="muted">{f.timestamp ? `at ${f.timestamp}` : ''}{f.confidence != null ? ` · ${Math.round(Number(f.confidence) * 100)}% confidence` : ''}</span>
      </div>
      {f.evidence_quote_original && <blockquote>“{f.evidence_quote_original}”</blockquote>}
      {f.evidence_quote_english && <p className="muted">{f.evidence_quote_english}</p>}
      {f.context_reasoning && <p>{f.context_reasoning}</p>}
      <Chips label="People" items={e.persons} />
      <Chips label="Companies" items={e.companies} />
      <Chips label="Amounts" items={e.amounts} />
      <Chips label="Dates" items={e.dates_commitments} />
      <Chips label="Numbers" items={e.phone_numbers} />
    </div>
  );
}

function Analysis({ d }) {
  const a = d.analysis || {};
  const risk = a.overall_risk || {};
  const findings = list(a.findings);
  const signals = list(a.watch_signals);
  const sent = a.sentiment_summary || {};
  const cs = a.customer_sentiment || {};
  const params = list(a.parameters);
  const redFlags = list(a.red_flags);
  const coaching = list(a.coaching);
  const verdict = a.daily_verdict || {};
  const flagged = Object.entries(a.category_scorecard || {}).filter(([, v]) => v?.flagged);
  if (d.analysis_status !== 'completed') {
    return (
      <Box icon={ShieldAlert} title="Analysis">
        {d.analysis_error && <div className="alert" style={{ marginBottom: 10 }}>Analysis error: {d.analysis_error}</div>}
        <div className="box-empty">Analysis {d.analysis_status}. Transcription is {d.transcript_status}; the results appear here when the analysis finishes.</div>
      </Box>
    );
  }
  const serious = risk.requires_immediate_escalation || ['CRITICAL', 'HIGH'].includes(risk.risk_level);
  return (
    <>
      <Box icon={FileText} title="Summary" right={a.call_score != null ? <span className="pill">QA {a.call_score}/100</span> : null}>
        <div className={`verdict-line ${serious ? 'bad' : 'ok'}`}>
          {serious ? <AlertTriangle size={16} /> : <ShieldCheck size={16} />}
          <span><b>{risk.requires_immediate_escalation ? 'Marked for escalation' : `${RISK_META[risk.risk_level]?.label || 'Clean'} risk`}</b>{(risk.escalation_reason || risk.one_line_summary) && ` · ${risk.requires_immediate_escalation && risk.escalation_reason ? risk.escalation_reason : risk.one_line_summary}`}</span>
        </div>
        <div className="chips" style={{ marginBottom: 8 }}>
          {a.department && <span className="badge badge-neutral">{prettyCategory(a.department)}{a.department_inferred ? ' (inferred)' : ''}</span>}
          {a.primary_language && <span className="badge badge-neutral">Lang: {a.primary_language}</span>}
          {a.outcome && <span className="badge badge-neutral">Outcome: {a.outcome}</span>}
          {(cs.start || cs.end) && <span className="badge badge-neutral">Customer: {cs.start || '?'} → {cs.end || '?'}</span>}
          {a.agent_sentiment && <span className="badge badge-neutral">Agent: {a.agent_sentiment}</span>}
        </div>
        <p className="sum">{a.summary || 'No summary.'}</p>
      </Box>

      {params.length > 0 && (
        <Box icon={Gauge} title="QA Scorecard" count={params.filter((p) => p.applicable !== false).length}>
          <div className="fds">
            {params.filter((p) => p.applicable !== false).map((p, i) => (
              <div key={p.key || i} className="fd" style={{ '--c': p.score >= 4 ? 'var(--risk-clean)' : p.score >= 3 ? 'var(--risk-medium)' : 'var(--risk-critical)' }}>
                <div className="fd-head">
                  <span className={`badge ${p.score >= 4 ? 'badge-CLEAN' : p.score >= 3 ? 'badge-MEDIUM' : 'badge-CRITICAL'}`}>{p.score ?? '–'}/5</span>
                  <b>{p.parameter || prettyCategory(p.key)}</b>
                  <span className="muted">weight {p.weight ?? 1}</span>
                </div>
                {p.reason && <p>{p.reason}</p>}
                {p.evidence && <blockquote>“{p.evidence}”</blockquote>}
              </div>
            ))}
          </div>
        </Box>
      )}

      {redFlags.length > 0 && (
        <Box icon={AlertTriangle} title="Red flags" count={redFlags.length}>
          <div className="fds">
            {redFlags.map((rf, i) => (
              <div key={i} className="fd" style={{ '--c': 'var(--risk-critical)' }}>
                <div className="fd-head"><span className="badge badge-CRITICAL">{prettyCategory(rf.type)}</span></div>
                {rf.evidence && <blockquote>“{rf.evidence}”</blockquote>}
                {rf.note && <p>{rf.note}</p>}
              </div>
            ))}
          </div>
        </Box>
      )}

      {coaching.length > 0 && (
        <Box icon={ListChecks} title="Coaching (Hinglish)" count={coaching.length}>
          <div className="fds">
            {coaching.map((c, i) => (
              <div key={i} className="fd" style={{ '--c': 'var(--risk-medium)' }}>
                <div className="fd-head"><b>{prettyCategory(c.parameter)}</b></div>
                {c.agent_said && <blockquote>Agent said: “{c.agent_said}”</blockquote>}
                {c.should_say && <p><b>Should say:</b> “{c.should_say}”</p>}
                {c.tip && <p className="muted">Tip: {c.tip}</p>}
              </div>
            ))}
          </div>
        </Box>
      )}

      {(a.best_moment?.evidence || a.worst_moment?.evidence) && (
        <div className="two-box">
          {a.best_moment?.evidence && (
            <Box icon={ShieldCheck} title="Best moment">
              <blockquote style={{ margin: '0 0 6px' }}>“{a.best_moment.evidence}”</blockquote>
              <p className="muted">{a.best_moment.why}</p>
            </Box>
          )}
          {a.worst_moment?.evidence && (
            <Box icon={AlertTriangle} title="Worst moment">
              <blockquote style={{ margin: '0 0 6px' }}>“{a.worst_moment.evidence}”</blockquote>
              <p className="muted">{a.worst_moment.why}</p>
            </Box>
          )}
        </div>
      )}

      <Box icon={ShieldAlert} title="Risk findings" count={findings.length}>
        {findings.length === 0 ? <div className="box-empty">No risk findings in this call.</div> : <div className="fds">{findings.map((f, i) => <Finding key={f.finding_id || i} f={f} />)}</div>}
      </Box>

      {signals.length > 0 && (
        <Box icon={Radar} title="Watch signals" count={signals.length}>
          <div className="signals">
            {signals.map((w, i) => (
              <div key={i} className="signal"><b>{prettyCategory(w.category)}</b><span className="muted">{w.timestamp ? `at ${w.timestamp}` : ''}{w.confidence != null ? ` · ${Math.round(Number(w.confidence) * 100)}%` : ''}</span><p>{w.note}</p></div>
            ))}
          </div>
        </Box>
      )}

      {(sent.overall_morale || verdict.clean_day != null) && (
        <div className="two-box">
          <Box icon={Smile} title="Sentiment">
            <div className="kv"><span>Mood</span><div><span className="badge badge-neutral">{cs.end || sent.overall_morale || '–'}</span></div></div>
            <Chips label="Concerns" items={sent.key_grievances} />
            <Chips label="Positives" items={sent.notable_positives} />
            {sent.hr_worthy_notes && <p className="muted" style={{ marginTop: 6 }}>{sent.hr_worthy_notes}</p>}
          </Box>
          <Box icon={ListChecks} title="Verdict">
            <div className="kv"><span>Result</span><div className="chips"><span className={`badge ${verdict.clean_day !== false ? 'badge-CLEAN' : 'badge-warn'}`}>{verdict.clean_day !== false ? 'Clean' : 'Flagged'}</span>{verdict.action_required && <span className="badge badge-HIGH">Action required</span>}</div></div>
            {flagged.length > 0 && <div className="kv"><span>Areas</span><div className="chips">{flagged.map(([k, v]) => <span key={k} className={`badge badge-${v.max_severity || 'MEDIUM'}`}>{prettyCategory(k)}</span>)}</div></div>}
          </Box>
        </div>
      )}
    </>
  );
}

export default function CallDetail() {
  const { id } = useParams();
  const { tick } = useOutletContext();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true; // ignore a late answer instead of cancelling the request
    fetchCallDetail(id).then((r) => { if (alive) { setD(r); setError(''); } }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [id, tick]);

  const back = <Link to="/calls" className="back"><ArrowLeft size={15} /> Back to calls</Link>;
  if (error && !d) return <div className="hr">{back}<div className="alert">{error}</div></div>;
  if (!d) return <div className="hr">{back}<div className="card"><Skeleton h={120} /></div></div>;

  const a = d.analysis || {};
  const level = a.overall_risk?.risk_level || (d.analysis_status === 'completed' ? 'CLEAN' : null);
  const when = callTime(d);
  return (
    <div className="hr">
      {back}
      <section className="card hero">
        <div className="hero-top">
          <div className="hero-mark"><Volume2 size={20} /></div>
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">{when ? `${when.toLocaleDateString(undefined, { weekday: 'long' })}, ${when.toLocaleDateString('en-GB')} · ${when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : 'Call'}</div>
            <h1>{d.contact_name || d.phone_number || `Call #${d.id}`}</h1>
            <div className="hero-sub">{d.contact_name ? `${d.phone_number} · ` : ''}{d.direction === 'outgoing' ? 'Outgoing' : 'Incoming'} call · {fmtDuration(d.duration_s || d.audio_seconds)}</div>
          </div>
          <div className="hero-score">{level ? <RiskBadge level={level} /> : <StatusPill status={d.analysis_status} />}<span><b>{d.score ?? '–'}</b>/100</span></div>
        </div>
        <div className="hero-grid five">
          <div className="hc"><div className="eyebrow"><Gauge size={13} />Risk score</div><div className="hc-v">{d.score ?? '–'}<small>of 100</small></div></div>
          <div className="hc"><div className="eyebrow"><ShieldAlert size={13} />Risk level</div><div className="hc-v">{level ? RISK_META[level].label : 'Pending'}</div></div>
          <div className="hc"><div className="eyebrow"><ListChecks size={13} />Findings</div><div className="hc-v">{list(a.findings).length}</div></div>
          <div className="hc"><div className="eyebrow"><Radar size={13} />Watch signals</div><div className="hc-v">{list(a.watch_signals).length}</div></div>
          <div className="hc"><div className="eyebrow"><Clock size={13} />Call length</div><div className="hc-v">{fmtDuration(d.duration_s || d.audio_seconds)}</div></div>
        </div>
        {d.audio_url && <div className="hero-audio"><audio className="audio" controls preload="metadata" src={apiUrl(d.audio_url)} /></div>}
      </section>

      <div className="cd-grid">
        <Transcript d={d} />
        <div className="cd-side">
          <Analysis d={d} />
          <Box icon={Info} title="Call info">
            <div className="facts2">
              <span>Transcript</span><StatusPill status={d.transcript_status} />
              <span>Analysis</span><StatusPill status={d.analysis_status} />
              <span>Audio source</span><b>{d.audio_source || '–'}</b>
              <span>File size</span><b>{fmtSize(d.file_size)}</b>
              <span>Processing time</span><b>{d.processing_ms ? `${(d.processing_ms / 1000).toFixed(1)} s` : '–'}</b>
              <span>Device</span><b>{d.device_id}</b>
              <span>Uploaded</span><b>{d.created_at ? new Date(d.created_at).toLocaleString() : '–'}</b>
            </div>
          </Box>
        </div>
      </div>
    </div>
  );
}
