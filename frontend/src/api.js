const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function apiUrl(path) {
  return `${BASE}${path}`;
}

export async function fetchDashboard(params = {}, signal) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
  const res = await fetch(apiUrl(`/api/dashboard${qs.toString() ? `?${qs}` : ''}`), { signal });
  if (!res.ok) throw new Error(`Dashboard failed (${res.status})`);
  return res.json();
}

export async function fetchCalls(params = {}, signal) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v));
    }
  }
  const res = await fetch(apiUrl(`/api/calls?${qs.toString()}`), { signal });
  if (!res.ok) throw new Error(`Calls fetch failed (${res.status})`);
  return res.json();
}

export async function fetchCallDetail(id, signal) {
  const res = await fetch(apiUrl(`/api/calls/${id}`), { signal });
  if (!res.ok) throw new Error(`Call detail failed (${res.status})`);
  return res.json();
}

export async function reanalyzeCall(id, full = false) {
  const res = await fetch(apiUrl(`/api/calls/${id}/reanalyze?full=${full}`), { method: 'POST' });
  if (!res.ok) throw new Error(`Reanalyze failed (${res.status})`);
  return res.json();
}

export async function uploadCall(formData) {
  const res = await fetch(apiUrl('/api/calls'), { method: 'POST', body: formData });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
  return res.json();
}
