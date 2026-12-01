/** Date range shared by Dashboard and Calls, kept in the URL (?range=7d|30d|90d|all|custom&from=&to=). */
export const RANGES = [['7d', '7D', 7], ['30d', '30D', 30], ['90d', '90D', 90], ['all', 'All'], ['custom', 'Custom']];

export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };

export function readRange(params, fallback = '30d') {
  const key = RANGES.some(([k]) => k === params.get('range')) ? params.get('range') : fallback;
  const today = iso(new Date());
  if (key === 'all') return { key, start: 'all', end: today, label: 'all time', days: null };
  if (key === 'custom') {
    const from = params.get('from') || daysAgo(29);
    const to = params.get('to') || today;
    const days = Math.round((new Date(to) - new Date(from)) / 864e5) + 1;
    return { key, start: from, end: to, from, to, label: `${fmtDay(from)} – ${fmtDay(to)}`, days };
  }
  const n = RANGES.find(([k]) => k === key)[2];
  return { key, start: daysAgo(n - 1), end: today, label: `the last ${n} days`, days: n };
}

export function fmtDay(isoDay) {
  return new Date(`${isoDay}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
