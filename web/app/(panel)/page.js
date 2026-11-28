'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useApi, download } from '@/lib/api';
import { Page, Kpi, Card, Table, Bar, StatusBadge } from '@/lib/ui';

export default function Dashboard() {
  const [state, setState] = useState('');
  const { data: d, error } = useApi('/dashboard' + (state ? '?state=' + encodeURIComponent(state) : ''), [state]);
  const { data: recent } = useApi('/reports?limit=8');
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const mix = d ? [['DRAFT', 'Draft'], ['SUBMITTED', 'Submitted'], ['RETURNED', 'Returned'], ['APPROVED', 'Approved'], ['VERIFIED_LOCKED', 'Verified & Locked'], ['BILLED', 'Billed']] : [];
  const mixTotal = d ? Object.values(d.statusMix).reduce((a, b) => a + b, 0) : 0;
  return (
    <Page title="Dashboard & MIS Analytics" sub={d ? `Equitas PWD project · ${d.branches} branches · ${d.atms} ATMs` : ''}
      actions={<>
        <select value={state} onChange={(e) => setState(e.target.value)}><option value="">All states</option>{(d?.states || []).map((s) => <option key={s.state}>{s.state}</option>)}</select>
        <button className="btn" onClick={() => download('/dashboard/excel' + (state ? '?state=' + state : ''))}>⬇ MIS Excel</button>
      </>}>
      {error && <div className="alert">{error}</div>}
      {d && (
        <>
          <div className="kpis">
            <Kpi l="Branches done" v={d.completed} s={pct(d.completed, d.branches) + '%'} c="green" />
            <Kpi l="In progress" v={d.inProgress} s={`${d.notStarted} not started`} />
            <Kpi l="Awaiting approval" v={d.awaitingApproval} s={`${d.flagged} flagged`} c="blue" />
            <Kpi l="Verified & locked" v={d.verifiedLocked} c="teal" />
            <Kpi l="Open tickets" v={d.openTickets} s={`${d.overdueTickets} overdue`} c={d.overdueTickets ? 'red' : null} />
            <Kpi l="Engineers on site" v={`${d.engineersOnSite}/${d.engineersTotal}`} s="today" />
          </div>
          <div className="grid g2">
            <Card title="State-wise completion">
              {d.states.map((s) => (
                <div key={s.state} style={{ marginBottom: 9 }}>
                  <div className="row small"><b>{s.state}</b><span className="muted">{s.engineers} engineers</span><span className="sp" /><span>{s.done}/{s.branches}</span></div>
                  <Bar pct={pct(s.done, s.branches)} />
                </div>
              ))}
              {!d.states.length && <div className="empty">No branches yet — import the Branch Master.</div>}
            </Card>
            <Card title="Report status mix">
              {mix.map(([k, l]) => (
                <div key={k} style={{ marginBottom: 9 }}>
                  <div className="row small"><span>{l}</span><span className="sp" /><b>{d.statusMix[k] || 0}</b></div>
                  <Bar pct={pct(d.statusMix[k] || 0, mixTotal)} c={k === 'RETURNED' ? 'red' : k === 'SUBMITTED' ? 'blue' : k === 'DRAFT' ? 'amber' : 'green'} />
                </div>
              ))}
            </Card>
          </div>
          <div className="grid g2">
            <Card title="Material executed vs BOQ" flush>
              <Table cols={[{ t: 'Material', k: 'material' }, { t: 'UOM', k: 'uom' }, { t: 'Planned (BOQ)', k: 'planned', num: 1, r: (r) => r.planned.toLocaleString('en-IN') }, { t: 'Executed', k: 'executed', num: 1, r: (r) => r.executed.toLocaleString('en-IN') }, { t: '%', k: 'pct', num: 1, r: (r) => (r.pct === null ? '—' : r.pct + '%') }]} rows={d.materials} keyField="material" />
            </Card>
            <Card title="Top engineers this month" flush>
              <Table cols={[{ t: 'Engineer', k: 'name', r: (r) => <Link href={'/engineers/' + r.id}>{r.name}</Link> }, { t: 'Sites', k: 'sites', num: 1 }, { t: 'Done', k: 'done', num: 1 }, { t: 'Avg days', k: 'avgDays', num: 1, r: (r) => r.avgDays ?? '—' }]} rows={d.topEngineers} />
            </Card>
          </div>
          <Card title="Recent site reports" flush actions={<Link className="btn sm" href="/exports">All reports →</Link>}>
            <Table cols={[{ t: 'Report', k: 'reportNo', r: (r) => <Link href={'/reports/' + r.id}>{r.reportNo}</Link> }, { t: 'Branch', r: (r) => `${r.branchName} · ${r.solId}` }, { t: 'State', k: 'state' }, { t: 'Engineer', k: 'engineerName' }, { t: 'Flags', k: 'flagCount', r: (r) => (r.flagCount ? <span className="flag">⚑ {r.flagCount}</span> : '') }, { t: 'Status', r: (r) => <StatusBadge s={r.status} /> }]} rows={recent} />
          </Card>
        </>
      )}
    </Page>
  );
}
