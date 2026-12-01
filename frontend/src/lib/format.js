export const RISK_LEVELS = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'CLEAN'];

export function fmtDuration(sec) {
  const s = Math.round(Number(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  return m > 0 ? `${m}m ${r}s` : `${r}s`;
}

export function fmtSize(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

/** Recordings are named YYYYMMDD_HHMMSS_<source>.<ext>: that is the real call start. Falls back to the upload time. */
export function callTime(call) {
  // anchored on real date/time ranges: the key also contains a 13-digit upload number that must not match
  const m = /(?<![0-9])(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])_([01]\d|2[0-3])([0-5]\d)([0-5]\d)(?![0-9])/.exec(call?.audio_key || '');
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return call?.created_at ? new Date(call.created_at) : null;
}

export function fmtDateTime(d) {
  if (!d || Number.isNaN(d.getTime())) return '-';
  const sameYear = d.getFullYear() === new Date().getFullYear(); // the year only when it adds information
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), hour: '2-digit', minute: '2-digit' });
}

/** The risk level to show: analysed calls without an explicit level are CLEAN, others show their pipeline state. */
export function riskOf(call) {
  if (call?.risk_level) return call.risk_level;
  return call?.analysis_status === 'completed' ? 'CLEAN' : null;
}

/** One state for the two queues (transcription, then analysis). */
export function pipelineState(call) {
  const s = [call?.transcript_status, call?.analysis_status];
  for (const k of ['failed', 'processing', 'pending']) if (s.includes(k)) return k;
  return s.every((x) => x === 'skipped') || call?.analysis_status === 'skipped' ? 'skipped' : 'completed';
}

export function prettyCategory(c) {
  return String(c || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (x) => x.toUpperCase());
}

/**
 * Transcript lines look like "Speaker 1 [5.0s - 10.0s]: text" (or "[5.0s - 10.0s]: text" without diarization).
 */
export function parseTranscript(text) {
  const out = [];
  for (const [i, raw] of String(text || '').split('\n').entries()) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(?:([^[\]:]+?)\s*)?(?:\[\s*([\d.]+)s?\s*-\s*([\d.]+)s?\s*\])?\s*:\s*(.*)$/.exec(line);
    if (m && m[4]) out.push({ id: i, speaker: (m[1] || '').trim() || null, start: m[2], end: m[3], text: m[4].trim() });
    else out.push({ id: i, speaker: null, start: null, end: null, text: line });
  }
  return out;
}
