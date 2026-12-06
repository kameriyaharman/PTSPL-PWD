'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getUser, getToken, logout, ROLE_LABEL } from '@/lib/api';

// Sidebar groups mirror the design (page 14). `roles` limits visibility; the server enforces permissions anyway.
const NAV = [
  ['OVERVIEW', [['/', '▦', 'Dashboard & MIS']]],
  ['OPERATIONS', [
    ['/schedule', '🗓', 'Inspection Schedule'], ['/attendance', '🕘', 'Attendance & GPS'], ['/engineers', '👷', 'Engineers'],
    ['/tickets', '🎫', 'Complaints & Tickets'], ['/inventory', '📦', 'Inventory & Materials', ['ADMIN']], ['/progress', '📈', 'Daily Work Progress'],
  ]],
  ['REPORT WORKFLOW', [
    ['/approvals', '✔', 'Approvals', ['ADMIN', 'SUPERVISOR']], ['/verification', '🔒', 'Verification & Lock', ['ADMIN', 'CENTRAL']],
    ['/gallery', '🖼', 'Photo Gallery'], ['/exports', '⬇', 'Reports & Export'],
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
  const [menu, setMenu] = useState(false); // phone: side menu folds behind a button
  useEffect(() => { setMenu(false); }, [path]);
  useEffect(() => {
    if (!getToken()) { window.location.href = '/login'; return; }
    setUser(getUser());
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
          const vis = items.filter((i) => !i[3] || i[3].includes(user.role));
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
          <button className="btn sm" onClick={logout}>Logout</button>
        </div>
        {children}
      </main>
    </div>
  );
}
