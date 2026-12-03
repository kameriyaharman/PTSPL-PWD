'use client';
import { useCallback, useEffect, useState } from 'react';

export const API = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/$/, '') + '/api';

export const getToken = () => (typeof window === 'undefined' ? null : localStorage.getItem('ptspl_token'));
export const getUser = () => { try { return JSON.parse(localStorage.getItem('ptspl_user') || 'null'); } catch { return null; } };
export function setSession(token, user) { localStorage.setItem('ptspl_token', token); localStorage.setItem('ptspl_user', JSON.stringify(user)); }
export function logout() { localStorage.removeItem('ptspl_token'); localStorage.removeItem('ptspl_user'); window.location.href = '/login'; }

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = {};
  const t = getToken();
  if (t) headers.Authorization = 'Bearer ' + t;
  if (body && !form) headers['Content-Type'] = 'application/json';
  const r = await fetch(API + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  if (r.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/login')) { logout(); throw new Error('Session expired'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Request failed (' + r.status + ')'); e.data = j; e.status = r.status; throw e; }
  return j;
}

/** Download a file endpoint with auth (PDF / PPT / Excel / ZIP). */
export async function download(path, fallbackName) {
  // big reports take a while to build; a dropped mobile connection shows up as "Failed to fetch" — try once more, then explain
  let r;
  for (let i = 0; ; i++) {
    try { r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + getToken() } }); break; }
    catch (e) { if (i >= 1) throw new Error('Network dropped while the file was being prepared. Please check the connection and tap again — the second try is quicker.'); await new Promise((ok) => setTimeout(ok, 1500)); }
  }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Download failed'); }
  const cd = r.headers.get('content-disposition') || '';
  const name = (cd.match(/filename="([^"]+)"/) || [])[1] || fallbackName || 'download';
  const blob = await r.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export const photoUrl = (id, w) => `${API}/photos/${id}/file?token=${encodeURIComponent(getToken() || '')}${w ? '&w=' + w : ''}`;

export function useApi(path, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try { setData(await api(path)); setError(null); } catch (e) { setError(e.message); } finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => { load(); }, [load]);
  return { data, error, loading, reload: load, setData };
}

export const fmtDate = (d, time) => {
  if (!d) return '—';
  const x = new Date(d);
  if (isNaN(x)) return String(d);
  return x.toLocaleString('en-IN', { day: '2-digit', month: 'short', ...(String(d).length > 10 ? {} : { year: 'numeric' }), ...(time ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}), timeZone: 'Asia/Kolkata' });
};
export const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export const STATUS = {
  DRAFT: ['Draft', 'grey'], SUBMITTED: ['Submitted', 'blue'], RETURNED: ['Returned', 'red'], APPROVED: ['Approved', 'teal'],
  VERIFIED_LOCKED: ['Verified & Locked', 'green'], BILLED: ['Billed', 'purple'], SUPERSEDED: ['Superseded', 'grey'],
};
export const ROLE_LABEL = { ADMIN: 'Admin', SUPERVISOR: 'Supervisor', CENTRAL: 'Central Team', FINANCE: 'Finance', ENGINEER: 'Engineer' };
