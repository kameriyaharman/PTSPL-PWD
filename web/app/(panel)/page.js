'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useApi, download, getUser } from '@/lib/api';
import { Page, Table, StatusBadge } from '@/lib/ui';

// report pipeline, in order — colours validated for colour-blind separation; every segment also carries its label
const STAGES = [
  ['DRAFT', 'Draft', '#d97706'], ['SUBMITTED', 'Submitted', '#2563eb'], ['RETURNED', 'Returned', '#dc2626'],
  ['APPROVED', 'Approved', '#0891b2'], ['VERIFIED_LOCKED', 'Verified & locked', '#16a34a'], ['BILLED', 'Billed', '#7c3aed'],
];
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const n = (v) => Number(v || 0).toLocaleString('en-IN');
const initials = (s) => String(s || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

function Ring({ value, size = 132, stroke = 12 }) {
  const r = (size - stroke) / 2; const c = 2 * Math.PI * r; const v = Math.max(0, Math.min(100, value));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${v}% branches completed`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.16)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#4ade80" strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={`${(c * v) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dasharray .8s ease' }} />
      <text x="50%" y="47%" textAnchor="middle" fill="#fff" fontSize="28" fontWeight="800">{v}%</text>
      <text x="50%" y="63%" textAnchor="middle" fill="#bcd0e8" fontSize="11">completed</text>
    </svg>
  );
}

function Tile({ icon, label, value, sub, tone, href }) {
  const body = (
    <div className={'db-tile ' + (tone || '')}>
      <div className="db-ic" aria-hidden>{icon}</div>
      <div style={{ minWidth: 0 }}>
        <div className="db-tl">{label}</div>
        <div className="db-tv">{value}</div>
        {sub ? <div className="db-ts">{sub}</div> : null}
      </div>
    </div>
  );
  return href ? <Link href={href} className="db-link">{body}</Link> : body;
}

function Meter({ value, tone = 'green', title }) {
  const v = Math.max(0, Math.min(100, value || 0));
  return <div className={'db-meter ' + tone} title={title}><i style={{ width: v + '%' }} /></div>;
}

export default function Dashboard() {
  const [state, setState] = useState('');
  const [allStates, setAllStates] = useState(false);
  const { data: d, error } = useApi('/dashboard' + (state ? '?state=' + encodeURIComponent(state) : ''), [state]);
  const { data: recent } = useApi('/reports?limit=8');
  const me = getUser() || {};
  const mixTotal = d ? STAGES.reduce((a, [k]) => a + (d.statusMix[k] || 0), 0) : 0;
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const topMax = d ? Math.max(1, ...d.topEngineers.map((e) => e.sites || 0)) : 1;

  return (
    <Page title="Dashboard & MIS Analytics" sub={d ? `Equitas PWD project · ${n(d.branches)} branches · ${n(d.atms)} ATMs` : ''}
      actions={<>
        <select value={state} onChange={(e) => setState(e.target.value)}><option value="">All states</option>{(d?.states || []).map((s) => <option key={s.state}>{s.state}</option>)}</select>
        <button className="btn p" onClick={() => download('/dashboard/excel' + (state ? '?state=' + state : ''))}>⬇ MIS Excel</button>
      </>}>
      {error && <div className="alert">{error}</div>}
      {!d && !error && <div className="db-skel" />}
      {d && (
        <>
          {/* hero */}
          <section className="db-hero">
            <div className="db-hero-l">
              <div className="db-hello">{hello}{me.name ? `, ${me.name.split(' ')[0]}` : ''} 👋</div>
              <div className="db-date">{today}{state ? ` · ${state}` : ''}</div>
              <div className="db-hero-stats">
                <div><b>{n(d.branches)}</b><span>Branches</span></div>
                <div><b>{n(d.atms)}</b><span>ATMs</span></div>
                <div><b>{n(d.completed)}</b><span>Completed</span></div>
                <div><b>{d.engineersOnSite}/{d.engineersTotal}</b><span>Engineers on site today</span></div>
              </div>
            </div>
            <div className="db-hero-r"><Ring value={pct(d.completed, d.branches)} /></div>
          </section>

          {/* KPI tiles */}
          <div className="db-tiles">
            <Tile icon="✅" tone="green" label="Branches done" value={n(d.completed)} sub={`${pct(d.completed, d.branches)}% of ${n(d.branches)}`} href="/exports?status=APPROVED,VERIFIED_LOCKED,BILLED" />
            <Tile icon="🛠️" tone="amber" label="In progress" value={n(d.inProgress)} sub={`${n(d.notStarted)} not started`} href="/exports?status=DRAFT,SUBMITTED,RETURNED" />
            <Tile icon="📝" tone="blue" label="Awaiting approval" value={n(d.awaitingApproval)} sub={d.flagged ? `⚑ ${d.flagged} flagged` : 'No flags'} href="/approvals" />
            <Tile icon="🔒" tone="teal" label="Verified & locked" value={n(d.verifiedLocked)} sub="Ready for billing" href="/exports?status=VERIFIED_LOCKED,BILLED" />
            <Tile icon="🎫" tone={d.overdueTickets ? 'red' : 'purple'} label="Open tickets" value={n(d.openTickets)} sub={d.overdueTickets ? `${d.overdueTickets} overdue` : 'None overdue'} href="/tickets" />
            <Tile icon="👷" tone="navy" label="Engineers on site" value={`${d.engineersOnSite}/${d.engineersTotal}`} sub="Checked in today" href="/attendance" />
          </div>

          {/* pipeline */}
          <div className="card db-card">
            <div className="hd"><h2>Report pipeline</h2><span className="muted small">{n(mixTotal)} reports</span></div>
            {mixTotal ? (
              <div className="db-stack" role="img" aria-label="Reports by status">
                {STAGES.map(([k, l, c]) => (d.statusMix[k] ? <i key={k} style={{ flexGrow: d.statusMix[k], background: c }} title={`${l}: ${d.statusMix[k]} (${pct(d.statusMix[k], mixTotal)}%)`} /> : null))}
              </div>
            ) : <div className="empty">No reports yet.</div>}
            <div className="db-legend">
              {STAGES.map(([k, l, c]) => (
                <div key={k} className="db-lg"><span className="db-dot" style={{ background: c }} /><span>{l}</span><b>{n(d.statusMix[k])}</b></div>
              ))}
            </div>
          </div>

          <div className="grid g2">
            <div className="card db-card">
              <div className="hd"><h2>State-wise completion</h2><span className="muted small">{d.states.length} states</span></div>
              {[...d.states].sort((a, b) => b.done - a.done || b.engineers - a.engineers || b.branches - a.branches).slice(0, allStates ? 999 : 8).map((s) => {
                const p = pct(s.done, s.branches);
                return (
                  <div key={s.state} className="db-row">
                    <div className="row small"><b>{s.state}</b><span className="muted">· {s.engineers} engineers</span><span className="sp" /><span className="muted">{s.done}/{s.branches}</span><b className="db-pc">{p}%</b></div>
                    <Meter value={p} tone={p >= 75 ? 'green' : p >= 35 ? 'blue' : 'amber'} title={`${s.state}: ${p}%`} />
                  </div>
                );
              })}
              {d.states.length > 8 && <button className="btn sm" onClick={() => setAllStates(!allStates)}>{allStates ? 'Show fewer' : `Show all ${d.states.length} states`}</button>}
              {!d.states.length && <div className="empty">No branches yet — import the Branch Master.</div>}
            </div>

            <div className="card db-card">
              <div className="hd"><h2>Top engineers this month</h2><Link className="btn sm" href="/engineers">All →</Link></div>
              {d.topEngineers.length ? d.topEngineers.map((e, i) => (
                <Link key={e.id} href={'/engineers/' + e.id} className="db-eng">
                  <span className="db-rank">{i + 1}</span>
                  <span className="db-av">{initials(e.name)}</span>
                  <span className="db-en">
                    <span className="row small"><b>{e.name}</b><span className="sp" /><span className="muted">{e.done} done / {e.sites} sites{e.avgDays != null ? ` · ${e.avgDays} d avg` : ''}</span></span>
                    <Meter value={pct(e.sites, topMax)} tone="navy" title={`${e.sites} sites`} />
                  </span>
                </Link>
              )) : <div className="empty">No site work this month yet.</div>}
            </div>
          </div>

          {d.works && <WorksCard works={d.works} />}

          <div className="card db-card">
            <div className="hd"><h2>Material executed vs BOQ</h2><span className="muted small">Planned from admin BOQ · executed from site reports</span></div>
            <div className="db-mats">
              {d.materials.map((m) => (
                <div key={m.material} className="db-mat">
                  <div className="row small"><b>{m.material}</b><span className="sp" /><b className="db-pc">{m.pct === null ? '—' : m.pct + '%'}</b></div>
                  <Meter value={m.pct || 0} tone={m.pct === null ? 'grey' : m.pct > 100 ? 'red' : m.pct >= 75 ? 'green' : 'blue'} title={`${m.material}: ${m.pct ?? '—'}%`} />
                  <div className="db-ts">{n(m.executed)} of {n(m.planned)} {m.uom}</div>
                </div>
              ))}
              {!d.materials.length && <div className="empty">No BOQ uploaded yet.</div>}
            </div>
          </div>

          <div className="card flush db-card">
            <div className="hd"><h2>Recent site reports</h2><Link className="btn sm" href="/exports">All reports →</Link></div>
            <Table cols={[{ t: 'Report', k: 'reportNo', r: (r) => <Link href={'/reports/' + r.id}><b>{r.reportNo}</b></Link> }, { t: 'Branch', r: (r) => `${r.branchName} · ${r.solId}` }, { t: 'State', k: 'state' }, { t: 'Engineer', k: 'engineerName' }, { t: 'Flags', k: 'flagCount', r: (r) => (r.flagCount ? <span className="flag">⚑ {r.flagCount}</span> : '') }, { t: 'Status', r: (r) => <StatusBadge s={r.status} /> }]} rows={recent} />
          </div>
        </>
      )}
    </Page>
  );
}

/* Ramps / handrails built — PAN India (client 31 Dec). Done = approved / verified / billed reports; in progress = draft / submitted / returned. */
function WorksCard({ works }) {
  const [open, setOpen] = useState(false);
  const fmt = (x) => Number(x || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const states = [...new Set(works.flatMap((w) => w.byState.map((s) => s.state)))].sort();
  const csv = () => {
    const head = ['State', ...works.flatMap((w) => [w.label + ' (nos)', w.label + ' (' + w.uom + ')'])];
    const rows = states.map((st) => [st, ...works.flatMap((w) => { const r = w.byState.find((x) => x.state === st); return [r ? r.done.n : 0, r ? r.done.q : 0]; })]);
    rows.push(['PAN India', ...works.flatMap((w) => [w.done.n, w.done.q])]);
    const blob = new Blob([[head, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'PTSPL_Ramps_Handrails_PAN_India.csv'; a.click();
  };
  return (
    <div className="card db-card">
      <div className="hd"><h2>Ramps &amp; handrails built — PAN India</h2><span className="muted small">From completed reports (approved / verified / billed)</span><span className="sp" />
        <button className="btn sm" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'State-wise'}</button><button className="btn sm" onClick={csv}>⬇ Excel (CSV)</button></div>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        {works.map((w) => (
          <div key={w.code} className="card" style={{ flex: '1 1 180px', margin: 0, padding: 12 }}>
            <div className="muted small">{w.label}</div>
            <div style={{ fontSize: 28, fontWeight: 800, lineHeight: 1.2 }}>{fmt(w.done.n)} <span className="small muted" style={{ fontWeight: 400 }}>nos</span></div>
            <div><b>{fmt(w.done.q)}</b> {w.uom}</div>
            <div className="muted small">{w.code === '23' ? 'branches' : `Branch ${fmt(w.branch.n)} · ATM ${fmt(w.atm.n)}`}{w.wip.n ? ` · +${fmt(w.wip.n)} in progress (${fmt(w.wip.q)} ${w.uom})` : ''}</div>
          </div>
        ))}
      </div>
      {open && (
        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          <table className="t"><thead><tr><th>State</th>{works.map((w) => <th key={w.code} className="num">{w.label}<br /><span className="muted small">nos · {w.uom}</span></th>)}</tr></thead>
            <tbody>
              {states.map((st) => <tr key={st}><td>{st}</td>{works.map((w) => { const r = w.byState.find((x) => x.state === st); return <td key={w.code} className="num">{r && r.done.n ? `${fmt(r.done.n)} · ${fmt(r.done.q)}` : '—'}{r && r.wip.n ? <div className="muted small">+{fmt(r.wip.n)} in progress</div> : null}</td>; })}</tr>)}
              <tr><td><b>PAN India</b></td>{works.map((w) => <td key={w.code} className="num"><b>{fmt(w.done.n)} · {fmt(w.done.q)}</b></td>)}</tr>
            </tbody></table>
        </div>
      )}
    </div>
  );
}
