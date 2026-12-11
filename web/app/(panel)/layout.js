'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { api, getUser, getToken, logout, ROLE_LABEL } from '@/lib/api';
import { Modal, F } from '@/lib/ui';

// Sidebar groups mirror the design (page 14). `roles` limits visibility; the server enforces permissions anyway.
const NAV = [
  ['OVERVIEW', [['/', '▦', 'Dashboard & MIS']]],
  ['OPERATIONS', [
    ['/schedule', '🗓', 'Inspection Schedule'], ['/attendance', '🕘', 'Attendance & GPS'], ['/engineers', '👷', 'Engineers'],
    ['/tickets', '🎫', 'Complaints & Tickets'], ['/inventory', '📦', 'Inventory & Materials', ['ADMIN']], ['/progress', '📈', 'Daily Work Progress'],
  ]],
  ['REPORT WORKFLOW', [
    ['/approvals', '✔', 'Approvals', ['ADMIN', 'SUPERVISOR']], ['/verification', '🔒', 'Verification & Lock', ['ADMIN', 'CENTRAL']],
    ['/gallery', '🖼', 'Photo Gallery'], ['/exports', '⬇', 'Reports & Export'], ['/accounts', '🧾', 'Final Reports & Billing', ['FINANCE', 'ADMIN']], ['/client', '🏦', 'Client Reports View', ['CLIENT', 'ADMIN']],
  ]],
  ['FINANCE', [['/billing', '💰', 'Billing (PO / BOQ)', ['ADMIN']], ['/expenses', '🧾', 'Expenses & Vendors', ['ADMIN']]]],
  ['MASTERS', [
    ['/branches', '🏦', 'Branch Master & BOQ'], ['/activities', '🧩', 'Activity & Formula Master', ['ADMIN']], ['/users', '👥', 'Users & Roles', ['ADMIN']],
  ]],
  ['SYSTEM', [['/audit', '⏱', 'Audit Log', ['ADMIN']], ['/system', '💾', 'Backup, Storage & Sync', ['ADMIN']]]],
];

export default function PanelLayout({ children }) {
  const path = usePathname();
  const [user, setUser] = useState(null);
  const [menu, setMenu] = useState(false);
  const [pw, setPw] = useState(false); // phone: side menu folds behind a button
  useEffect(() => { setMenu(false); }, [path]);
  useEffect(() => {
    if (!getToken()) { window.location.href = '/login'; return; }
    const u = getUser();
    const home = u && { FINANCE: '/accounts', CLIENT: '/client' }[u.role];
    if (home && !window.location.pathname.startsWith(home)) { window.location.replace(home); return; }
    setUser(u);
  }, []);
  if (!user) return null;
  const on = (href) => (href === '/' ? path === '/' : path.startsWith(href));
  return (
    <div className="shell">
      <aside className={'side' + (menu ? ' open' : '')}>
        <div className="sidetop">
          <div className="brand"><span className="brandlogo"><img src="/ptspl-logo.png" alt="Premium Tech Solutions" /></span><small>PWD Accessibility ERP</small></div>
          <button className="menubtn" onClick={() => setMenu(!menu)} aria-expanded={menu}>{menu ? '✕ Close' : '☰ Menu'}</button>
        </div>
        <div className="navlist">
        {NAV.map(([g, items]) => {
          // Accounts / Client see only what is explicitly given to them (client, 11 Dec)
          const restricted = ['FINANCE', 'CLIENT'].includes(user.role);
          const vis = items.filter((i) => (restricted ? !!i[3] && i[3].includes(user.role) : !i[3] || i[3].includes(user.role)));
          if (!vis.length) return null;
          return (
            <div key={g}>
              <div className="grp">{g}</div>
              {vis.map(([href, ic, label]) => <Link key={href} href={href} className={on(href) ? 'on' : ''}><span style={{ width: 18 }}>{ic}</span>{label}</Link>)}
            </div>
          );
        })}
        </div>
      </aside>
      <main className="main">
        <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 6 }}>
          <div className="who">👤 {user.name} · {ROLE_LABEL[user.role]}{user.state ? ' · ' + user.state : ''}</div>
          <button className="btn sm" onClick={() => setPw(true)}>🔑 Change password</button>
          <button className="btn sm" onClick={logout}>Logout</button>
        </div>
        {children}
        {pw && <PasswordModal onClose={() => setPw(false)} />}
      </main>
    </div>
  );
}

/** Any logged-in user changes their own password. */
function PasswordModal({ onClose }) {
  const [v, setV] = useState({ current: '', next: '', confirm: '' });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const ok = v.current && v.next.length >= 8 && v.next === v.confirm;
  const save = async () => {
    setBusy(true); setMsg(null);
    try { await api('/auth/change-password', { method: 'POST', body: { current: v.current, next: v.next } }); setMsg({ ok: true, t: 'Password changed. Use the new password next time you login.' }); }
    catch (e) { setMsg({ ok: false, t: e.message }); } finally { setBusy(false); }
  };
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal title="Change password" onClose={onClose}>
      {msg && <div className={'alert' + (msg.ok ? ' ok' : '')}>{msg.t}</div>}
      <div>
        <F label="Current password"><input type="password" value={v.current} onChange={set('current')} autoComplete="current-password" /></F>
        <F label="New password (min 8 characters)"><input type="password" value={v.next} onChange={set('next')} autoComplete="new-password" /></F>
        <F label="Confirm new password"><input type="password" value={v.confirm} onChange={set('confirm')} autoComplete="new-password" /></F>
      </div>
      {v.confirm && v.next !== v.confirm && <div className="muted small">New passwords do not match.</div>}
      <div className="row" style={{ marginTop: 12 }}><span className="sp" /><button className="btn" onClick={onClose}>Close</button><button className="btn p" disabled={!ok || busy} onClick={save}>{busy ? 'Saving…' : 'Change password'}</button></div>
    </Modal>
  );
}
