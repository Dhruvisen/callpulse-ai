import { Bell, ListChecks, PhoneCall, PhoneOutgoing, ShieldAlert, ShieldCheck } from 'lucide-react';
import { prettyCategory } from '../lib/format';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/** 6-card Call Intelligence summary (status pills, quality, red flags, sales, support, sentiment). */
export default function IntelligenceCards({ data, rangeLabel = 'selected period' }) {
  const s = data?.stats || {};
  const p = data?.period || {};
  const intel = data?.intelligence || {};
  const totalSent = (intel.sent_pos || 0) + (intel.sent_neu || 0) + (intel.sent_neg || 0);
  const posPct = pct(intel.sent_pos || 0, totalSent);
  const neuPct = pct(intel.sent_neu || 0, totalSent);
  const negPct = totalSent ? Math.max(0, 100 - posPct - neuPct) : 0;
  const qScore = intel.avg_quality_score ?? 0;
  const qLabel = !intel.quality_scored_calls ? 'Pending re-analysis' : qScore >= 75 ? 'Good' : qScore >= 50 ? 'Moderate' : 'Needs review';
  const salesPct = pct(intel.sales_ready || 0, intel.sales_total || 0);
  const supPct = pct(intel.support_resolved || 0, intel.support_total || 0);
  const topCats = (intel.red_flag_types?.length ? intel.red_flag_types : (p.categories || [])).slice(0, 4);
  const redFlagCount = intel.red_flag_count || p.high_risk || 0;

  return (
    <section className="intel-grid" aria-label="Call intelligence summary">
      <div className="card intel-card">
        <div className="eyebrow"><PhoneCall size={14} />Total calls analyzed</div>
        <div className="intel-val">{p.calls ?? s.total_calls ?? 0}<small>matching {rangeLabel}</small></div>
        <div className="intel-pills">
          <span className="intel-pill ok"><span>Completed</span><b>{intel.completed ?? 0}</b></span>
          <span className="intel-pill warn"><span>Processing</span><b>{intel.processing ?? 0}</b></span>
          <span className="intel-pill info"><span>Pending</span><b>{intel.pending ?? 0}</b></span>
          <span className="intel-pill bad"><span>Failed</span><b>{intel.failed ?? 0}</b></span>
        </div>
      </div>

      <div className="card intel-card">
        <div className="eyebrow"><ListChecks size={14} />Avg quality score</div>
        <div className="intel-val">{qScore}<small>/ 100</small></div>
        <div className="intel-bar"><div className="intel-bar-fill" style={{ width: `${Math.min(100, qScore)}%` }} /></div>
        <div className="intel-foot"><span>{intel.quality_scored_calls || 0} scored calls</span><b>{qLabel}</b></div>
      </div>

      <div className="card intel-card">
        <div className="eyebrow"><ShieldAlert size={14} />Active red flags</div>
        <div className="intel-val">{redFlagCount}<small>red flags &amp; high risk</small></div>
        {topCats.length === 0 ? (
          <div className="muted">No flagged categories in {rangeLabel}</div>
        ) : (
          <div className="intel-tags">
            {topCats.map((c) => <span key={c.category} className="intel-tag">{prettyCategory(c.category)} <b>{c.count}</b></span>)}
          </div>
        )}
      </div>

      <div className="card intel-card">
        <div className="eyebrow"><PhoneOutgoing size={14} />Sales conversion readiness</div>
        <div className="intel-val">{intel.sales_total ? `${salesPct}%` : '–'}<small>{intel.sales_ready ?? 0}/{intel.sales_total ?? 0} sales calls</small></div>
        <div className="intel-bar"><div className="intel-bar-fill" style={{ width: `${salesPct}%` }} /></div>
        <div className="intel-foot"><span>Closing score ≥ 4</span><b>{intel.sales_total ? (salesPct >= 70 ? 'Strong' : salesPct >= 45 ? 'Moderate' : 'Low') : 'No sales calls yet'}</b></div>
      </div>

      <div className="card intel-card">
        <div className="eyebrow"><ShieldCheck size={14} />Support resolution rate</div>
        <div className="intel-val">{intel.support_total ? `${supPct}%` : '–'}<small>{intel.support_resolved ?? 0}/{intel.support_total ?? 0} support calls</small></div>
        <div className="intel-bar"><div className="intel-bar-fill" style={{ width: `${supPct}%`, background: 'rgb(var(--success))' }} /></div>
        <div className="intel-foot"><span>Outcome = resolved</span><b>{intel.support_total ? (supPct >= 80 ? 'Met SLA (80%)' : 'Below SLA (80%)') : 'No support calls yet'}</b></div>
      </div>

      <div className="card intel-card">
        <div className="eyebrow"><Bell size={14} />Avg customer sentiment</div>
        <div className="intel-val">{totalSent ? `${posPct}%` : '–'}<small>{totalSent ? 'Positive (end of call)' : 'No sentiment data yet'}</small></div>
        <div className="intel-bar">
          <div style={{ width: `${posPct}%`, background: 'rgb(var(--success))' }} />
          <div style={{ width: `${neuPct}%`, background: 'rgb(var(--primary))' }} />
          <div style={{ width: `${negPct}%`, background: 'rgb(var(--destructive))' }} />
        </div>
        <div className="intel-foot">
          <span style={{ color: 'rgb(var(--success))' }}>Pos {posPct}%</span>
          <span>Neu {neuPct}%</span>
          <span style={{ color: 'rgb(var(--destructive))' }}>Neg {negPct}%</span>
        </div>
      </div>
    </section>
  );
}
