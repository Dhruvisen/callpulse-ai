import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, RefreshCw, ShieldAlert, Volume2 } from 'lucide-react';
import { apiUrl, fetchCallDetail, reanalyzeCall } from '../api';
import { Empty, Fact, RiskBadge, Skeleton, StatusPill } from '../components/ui';
import { callTime, fmtDateTime, fmtDuration, fmtSize, parseTranscript, prettyCategory } from '../lib/format';

const TABS = ['Analysis', 'Transcript', 'Pipeline'];
const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));

function Chips({ label, items }) {
  const xs = list(items).map(text).filter(Boolean);
  if (!xs.length) return null;
  return (
    <div className="chips" style={{ alignItems: 'center' }}>
      <span className="muted">{label}:</span>
      {xs.map((x, i) => <span key={i} className="badge badge-neutral">{x}</span>)}
    </div>
  );
}

function Finding({ f }) {
  const e = f.entities || {};
  return (
    <div className={`finding sev-${f.severity}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="chips" style={{ alignItems: 'center' }}>
          <span className={`badge badge-${f.severity || 'MEDIUM'}`}>{f.severity || 'MEDIUM'}</span>
          <strong>{prettyCategory(f.category)}</strong>
          {f.timestamp && <span className="muted tabular-nums">at {f.timestamp}</span>}
        </div>
        {f.confidence != null && <span className="muted tabular-nums">Confidence {Math.round(Number(f.confidence) * 100)}%</span>}
      </div>
      {f.evidence_quote_original && <div className="quote">“{f.evidence_quote_original}”</div>}
      {f.evidence_quote_english && <div className="muted">English: {f.evidence_quote_english}</div>}
      {f.context_reasoning && <p>{f.context_reasoning}</p>}
      <Chips label="People" items={e.persons} />
      <Chips label="Companies" items={e.companies} />
      <Chips label="Amounts" items={e.amounts} />
      <Chips label="Commitments" items={e.dates_commitments} />
      <Chips label="Numbers" items={e.phone_numbers} />
      {f.recommended_action && <p><strong>Recommended: </strong>{f.recommended_action}</p>}
      {f.false_positive_check && <p className="muted">False-positive check: {f.false_positive_check}</p>}
    </div>
  );
}

function AnalysisTab({ d }) {
  const a = d.analysis || {};
  const risk = a.overall_risk || {};
  const meta = a.analysis_meta || {};
  const findings = list(a.findings);
  const signals = list(a.watch_signals);
  const sent = a.sentiment_summary || {};
  const verdict = a.daily_verdict || {};
  const flagged = Object.entries(a.category_scorecard || {}).filter(([, v]) => v?.flagged);

  if (d.analysis_status !== 'completed') {
    return (
      <>
        {d.analysis_error && <div className="alert">Analysis error: {d.analysis_error}</div>}
        <Empty icon={ShieldAlert} title={`Analysis ${d.analysis_status}`} hint={`Transcription is ${d.transcript_status}. Results appear here when the analysis finishes.`} />
      </>
    );
  }
  const escalate = risk.requires_immediate_escalation;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className={`banner ${escalate || ['CRITICAL', 'HIGH'].includes(risk.risk_level) ? '' : 'ok'}`}>
        {escalate || ['CRITICAL', 'HIGH'].includes(risk.risk_level) ? <AlertTriangle size={20} color="rgb(var(--risk-critical))" /> : <CheckCircle2 size={20} color="rgb(var(--risk-clean))" />}
        <div>
          <strong>{escalate ? 'Immediate escalation recommended' : risk.risk_level === 'CLEAN' ? 'No risk detected' : `${prettyCategory(risk.risk_level)} risk`}</strong>
          <div className="muted" style={{ fontSize: 13 }}>{escalate && risk.escalation_reason ? risk.escalation_reason : risk.one_line_summary}</div>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title">Executive summary</h3>
        <p>{a.summary || 'No summary.'}</p>
        <div className="chips" style={{ marginTop: 12 }}>
          {meta.transcript_quality && <span className="badge badge-neutral">Transcript quality: {meta.transcript_quality}</span>}
          {list(meta.languages_detected).map((l) => <span key={l} className="badge badge-neutral">{l}</span>)}
          {meta.recorded_on_whose_phone && <span className="badge badge-neutral">Recorded on: {meta.recorded_on_whose_phone}</span>}
        </div>
      </div>

      <div className="card">
        <h3 className="card-title"><span>Risk findings ({findings.length})</span></h3>
        {findings.length === 0 ? <Empty icon={CheckCircle2} title="No risk findings" /> : findings.map((f, i) => <Finding key={f.finding_id || i} f={f} />)}
      </div>

      {signals.length > 0 && (
        <div className="card">
          <h3 className="card-title">Watch signals ({signals.length})</h3>
          {signals.map((w, i) => (
            <div key={i} className="finding">
              <div className="chips" style={{ alignItems: 'center' }}>
                <strong>{prettyCategory(w.category)}</strong>
                {w.timestamp && <span className="muted tabular-nums">at {w.timestamp}</span>}
                {w.confidence != null && <span className="muted tabular-nums">· {Math.round(Number(w.confidence) * 100)}%</span>}
              </div>
              <p>{w.note}</p>
            </div>
          ))}
        </div>
      )}

      <div className="two-col">
        <div className="card">
          <h3 className="card-title">Sentiment</h3>
          <div className="chips" style={{ marginBottom: 10 }}>{sent.overall_morale && <span className="badge badge-neutral">Morale: {sent.overall_morale}</span>}</div>
          <Chips label="Grievances" items={sent.key_grievances} />
          <Chips label="Positives" items={sent.notable_positives} />
          {sent.hr_worthy_notes && <p className="muted" style={{ marginTop: 10 }}>{sent.hr_worthy_notes}</p>}
        </div>
        <div className="card">
          <h3 className="card-title">Verdict</h3>
          <div className="chips" style={{ marginBottom: 10 }}>
            <span className={`badge ${verdict.clean_day ? 'badge-CLEAN' : 'badge-warn'}`}>{verdict.clean_day ? 'Clean' : 'Needs review'}</span>
            {verdict.action_required && <span className="badge badge-HIGH">Action required</span>}
          </div>
          {list(verdict.priority_actions).length > 0 && <ul className="list">{list(verdict.priority_actions).map((x, i) => <li key={i}>{text(x)}</li>)}</ul>}
          {flagged.length > 0 && <div className="chips" style={{ marginTop: 10 }}>{flagged.map(([k, v]) => <span key={k} className={`badge badge-${v.max_severity || 'MEDIUM'}`}>{prettyCategory(k)} ×{v.finding_count}</span>)}</div>}
          {a.personal_calls_summary?.count > 0 && <p className="muted" style={{ marginTop: 10 }}>Personal call: {a.personal_calls_summary.note}</p>}
        </div>
      </div>
    </div>
  );
}

function TranscriptTab({ d }) {
  const [raw, setRaw] = useState(false);
  const lines = parseTranscript(d.text);
  const segments = list(d.segments);
  const speakers = [...new Set(lines.map((l) => l.speaker).filter(Boolean))];
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center' }}>
        <span className="muted">Model {d.model || '-'} · decoding {d.decode_mode || '-'} · {speakers.length ? `${speakers.length} speakers` : 'no speaker labels'}</span>
        {segments.length > 0 && <button type="button" className="btn btn-sm" onClick={() => setRaw((v) => !v)}>{raw ? 'Show final transcript' : 'Show raw Hindi / Gujarati / English'}</button>}
      </div>
      {d.transcript_error && <div className="alert" style={{ marginBottom: 12 }}>Transcript error: {d.transcript_error}</div>}
      {raw ? (
        <div className="chat">
          {segments.map((s, i) => (
            <div key={i} className="finding">
              <div className="muted tabular-nums">{s.speaker ? `${s.speaker} · ` : ''}{s.start}s – {s.end}s</div>
              {['gu', 'hi', 'en'].map((k) => <div key={k}><strong>{k}:</strong> {s[k] || '-'}</div>)}
            </div>
          ))}
        </div>
      ) : lines.length === 0 ? <Empty title="No transcript yet" hint="It appears when the speech-to-text step finishes." /> : (
        <div className="chat">
          {lines.map((l) => (
            <div key={l.id} className={`bubble-row ${speakers.length > 1 && l.speaker === speakers[1] ? 'right' : ''}`}>
              <div className="bubble-meta">{l.speaker && <strong>{l.speaker}</strong>}{l.start != null && <span className="tabular-nums">{l.start}s – {l.end}s</span>}</div>
              <div className="bubble">{l.text}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PipelineTab({ d, onAction, busy }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card facts">
        <Fact label="Transcription"><StatusPill status={d.transcript_status} /></Fact>
        <Fact label="Analysis"><StatusPill status={d.analysis_status} /></Fact>
        <Fact label="Audio source">{d.audio_source || '-'}</Fact>
        <Fact label="File size">{fmtSize(d.file_size)}</Fact>
        <Fact label="Audio length">{fmtDuration(d.audio_seconds ?? d.duration_s)}</Fact>
        <Fact label="Processing time">{d.processing_ms ? `${(d.processing_ms / 1000).toFixed(1)} s` : '-'}</Fact>
        <Fact label="Device">{d.device_id}</Fact>
        <Fact label="Uploaded">{d.created_at ? new Date(d.created_at).toLocaleString() : '-'}</Fact>
        <Fact label="Audio key">{d.audio_key || '-'}</Fact>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" className="btn" disabled={busy} onClick={() => onAction(false)}><RefreshCw size={14} className={busy ? 'spin' : ''} /> Re-run analysis</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onAction(true)}><RefreshCw size={14} className={busy ? 'spin' : ''} /> Re-run transcription + analysis</button>
      </div>
    </div>
  );
}

export default function CallDetail() {
  const { id } = useParams();
  const { tick, refresh } = useOutletContext();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useSearchParams();
  const tab = TABS.includes(search.get('tab')) ? search.get('tab') : 'Analysis';
  const setTab = (t) => setSearch(t === 'Analysis' ? {} : { tab: t }, { replace: true });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true; // ignore a late answer instead of cancelling the request
    fetchCallDetail(id).then((r) => { if (alive) { setD(r); setError(''); } }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [id, tick]);

  const rerun = async (full) => {
    setBusy(true);
    try { await reanalyzeCall(id, full); refresh(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  if (error && !d) return <><Link to="/calls" className="back"><ArrowLeft size={15} /> Back to calls</Link><div className="alert">{error}</div></>;
  if (!d) return <><Link to="/calls" className="back"><ArrowLeft size={15} /> Back to calls</Link><div className="card"><Skeleton h={90} /></div></>;

  return (
    <>
      <Link to="/calls" className="back"><ArrowLeft size={15} /> Back to calls</Link>
      {error && <div className="alert">{error}</div>}

      <section className="card" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 16, alignItems: 'center' }}>
        <div style={{ minWidth: 0 }}>
          <div className="chips" style={{ alignItems: 'center', marginBottom: 14 }}>
            <h2 style={{ fontSize: 20, fontWeight: 650, letterSpacing: '-.015em' }}>{d.contact_name || d.phone_number || `Call #${d.id}`}</h2>
            <RiskBadge call={{ ...d, risk_level: d.analysis?.overall_risk?.risk_level }} />
          </div>
          <div className="facts">
            <Fact label="Number">{d.phone_number || '-'}</Fact>
            <Fact label="When">{fmtDateTime(callTime(d))}</Fact>
            <Fact label="Direction">{d.direction}</Fact>
            <Fact label="Duration">{fmtDuration(d.duration_s || d.audio_seconds)}</Fact>
          </div>
        </div>
        <div style={{ textAlign: 'center', paddingRight: 8 }}>
          <div className="muted">Risk score</div>
          <div className="score-ring tabular-nums">{d.score ?? '-'}<span style={{ fontSize: 14, fontWeight: 500, color: 'rgb(var(--muted-foreground))' }}>/100</span></div>
        </div>
      </section>

      {d.audio_url && (
        <section className="card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Volume2 size={18} color="rgb(var(--primary))" style={{ flexShrink: 0 }} />
          <audio className="audio" controls preload="metadata" src={apiUrl(d.audio_url)} />
        </section>
      )}

      <div className="tabs" role="tablist">
        {TABS.map((t) => <button key={t} type="button" role="tab" className="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}{t === 'Analysis' && list(d.analysis?.findings).length ? ` (${list(d.analysis.findings).length})` : ''}</button>)}
      </div>
      {tab === 'Analysis' && <AnalysisTab d={d} />}
      {tab === 'Transcript' && <TranscriptTab d={d} />}
      {tab === 'Pipeline' && <PipelineTab d={d} onAction={rerun} busy={busy} />}
    </>
  );
}
