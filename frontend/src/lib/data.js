import { useEffect, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { fetchCalls, fetchDashboard } from '../api';
import { iso, readRange } from './range';

export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
export const who = (c) => c?.contact_name || c?.phone_number || 'Unknown';
export const rangeWords = (range) => (range.key === 'all' ? 'all time' : range.key === 'custom' ? range.label : `the last ${range.days} days`);

/** Everything the dashboards show, for the date range in the URL. Shared by designs 2-6. */
export function useDashData() {
  const { tick } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const range = readRange(params);
  const today = iso(new Date());
  const [st, setSt] = useState({ data: null, today: null, recent: [], alerts: [], dir: { in: 0, out: 0 }, error: '' });

  useEffect(() => {
    let alive = true;
    const start = range.key === 'all' ? '' : range.start;
    Promise.all([
      fetchDashboard({ start: range.start, end: range.end }),
      fetchDashboard({ start: today, end: today }),
      fetchCalls({ limit: 8 }),
      fetchCalls({ order: 'risk', limit: 6, start, end: range.end }),
      fetchCalls({ direction: 'incoming', limit: 1, start, end: range.end }),
      fetchCalls({ direction: 'outgoing', limit: 1, start, end: range.end }),
    ]).then(([d, t, r, a, inc, out]) => {
      if (!alive) return;
      setSt({
        data: d, today: t.period, recent: r.items || [],
        alerts: (a.items || []).filter((x) => x.risk_level && x.risk_level !== 'CLEAN'),
        dir: { in: inc.total ?? 0, out: out.total ?? 0 }, error: '',
      });
    }).catch((e) => { if (alive) setSt((s) => ({ ...s, error: e.message || 'Could not load the dashboard' })); });
    return () => { alive = false; };
  }, [tick, range.start, range.end, range.key, today]);

  const s = st.data?.stats || {};
  const p = st.data?.period || {};
  const mix = p.risk_distribution || [];
  const countOf = (lvl) => mix.find((r) => r.level === lvl)?.count || 0;
  const linkTo = (extra) => `/calls?${new URLSearchParams({ range: range.key, ...(range.key === 'custom' ? { from: range.from, to: range.to } : {}), ...extra })}`;
  return {
    ...st, params, setParams, range, todayIso: today, s, p, prev: p.prev, mix, countOf, linkTo,
    loading: !st.data && !st.error,
    flagged: mix.filter((r) => r.level !== 'CLEAN').reduce((n, r) => n + r.count, 0),
    notAnalysed: (s.total_calls ?? 0) - (s.analyzed_calls ?? 0),
    categories: p.categories || [],
  };
}

/** The call list with every filter kept in the URL. Shared by designs 2-6. */
export function useCallsData({ pageSize = 20, fallback = 'all' } = {}) {
  const { tick } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const range = readRange(params, fallback);
  const risk = params.get('risk_level') || '';
  const direction = params.get('direction') || '';
  const status = params.get('status') || '';
  const sort = params.get('sort') === 'risk' ? 'risk' : 'recent';
  const q = params.get('search') || '';
  const page = Math.max(0, Number(params.get('page') || 0));
  const [text, setText] = useState(q);
  const [st, setSt] = useState({ rows: [], total: 0, loading: true, error: '' });
  const [counts, setCounts] = useState(null);
  const start = range.start === 'all' ? '' : range.start;

  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const setMany = (patch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    next.delete('page');
    setParams(next, { replace: true });
  };
  const clear = () => { setText(''); setMany({ search: '', direction: '', status: '', risk_level: '', sort: '' }); };

  useEffect(() => {
    const id = setTimeout(() => { if (text !== q) set('search', text); }, 300);
    return () => clearTimeout(id);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;
    fetchCalls({ search: q, risk_level: risk, direction, status, order: sort, start, end: range.end, limit: pageSize, offset: page * pageSize })
      .then((r) => { if (alive) setSt({ rows: r.items || [], total: r.total || 0, loading: false, error: '' }); })
      .catch((e) => { if (alive) setSt((s) => ({ ...s, loading: false, error: e.message })); });
    return () => { alive = false; };
  }, [q, risk, direction, status, sort, start, range.end, page, tick, pageSize]);

  useEffect(() => {
    let alive = true;
    fetchDashboard({ start: range.start, end: range.end }).then((d) => { if (alive) setCounts(d); }).catch(() => {});
    return () => { alive = false; };
  }, [range.start, range.end, tick]);

  const period = counts?.period || null;
  return {
    ...st, params, setParams, range, risk, direction, status, sort, q, page, text, setText, set, setMany, clear,
    pageSize, pages: Math.max(1, Math.ceil(st.total / pageSize)),
    period, daily: counts?.daily_trend || [],
    countOf: (lvl) => period?.risk_distribution?.find((r) => r.level === lvl)?.count ?? 0,
    filtered: Boolean(q || direction || status || risk || sort === 'risk'),
  };
}
