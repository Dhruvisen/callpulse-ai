import { RANGES, iso } from '../lib/range';

/** Segmented range control; Custom reveals two date fields. Writes to the URL so the view is shareable. */
export default function RangePicker({ range, params, setParams }) {
  const set = (patch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    next.delete('page');
    setParams(next, { replace: true });
  };
  const today = iso(new Date());
  return (
    <div className="range">
      <div className="seg" role="group" aria-label="Date range">
        {RANGES.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={range.key === k}
            onClick={() => set(k === 'custom' ? { range: k, from: range.start === 'all' ? '' : range.start, to: range.end } : { range: k, from: '', to: '' })}>
            {label}
          </button>
        ))}
      </div>
      {range.key === 'custom' && (
        <div className="range-dates">
          <input className="input" type="date" value={range.from} max={range.to} aria-label="From" onChange={(e) => e.target.value && set({ from: e.target.value })} />
          <span className="muted">to</span>
          <input className="input" type="date" value={range.to} min={range.from} max={today} aria-label="To" onChange={(e) => e.target.value && set({ to: e.target.value })} />
        </div>
      )}
    </div>
  );
}
