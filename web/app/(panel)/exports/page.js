'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useApi, download, fmtDate, STATUS } from '@/lib/api';
import { Page, Card, Table, StatusBadge, F, useAsync } from '@/lib/ui';

const QUICK = [['APPROVED,VERIFIED_LOCKED,BILLED', 'Completed (approved + verified + billed)'], ['DRAFT,SUBMITTED,RETURNED', 'In progress (draft + submitted + returned)'], ['VERIFIED_LOCKED,BILLED', 'Verified & locked + billed']];
export default function Exports() {
  const [f, setF] = useState({ state: '', status: '', engineerId: '', from: '', to: '' });
  // dashboard tiles open this page pre-filtered (?status=A,B)
  useEffect(() => { const st = new URLSearchParams(window.location.search).get('status'); if (st) setF((x) => ({ ...x, status: st })); }, []);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data: rows } = useApi('/reports?' + qs, [qs]);
  const { data: states } = useApi('/states');
  const { data: users } = useApi('/users?role=ENGINEER');
  const A = useAsync();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Page title="Reports & Export" sub="Bulk PDF / PowerPoint / Excel by state, engineer, date or status">
      <A.Msg />
      <Card>
        <div className="form">
          <F label="State"><select value={f.state} onChange={set('state')}><option value="">All</option>{(states || []).map((s) => <option key={s.state}>{s.state}</option>)}</select></F>
          <F label="Status"><select value={f.status} onChange={set('status')}><option value="">All current</option>{QUICK.map(([k, l]) => <option key={k} value={k}>{l}</option>)}{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></F>
          <F label="Engineer"><select value={f.engineerId} onChange={set('engineerId')}><option value="">All</option>{(users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></F>
          <F label="From"><input type="date" value={f.from} onChange={set('from')} /></F>
          <F label="To"><input type="date" value={f.to} onChange={set('to')} /></F>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <span className="muted small">{rows ? rows.length + ' reports match' : ''}</span><span className="sp" />
          <button className="btn" disabled={A.busy} onClick={() => A.run(() => download('/export/pdf?' + qs))}>⬇ PDF (ZIP)</button>
          <button className="btn" disabled={A.busy} onClick={() => A.run(() => download('/export/ppt?' + qs))}>⬇ PPT (ZIP)</button>
          <button className="btn p" disabled={A.busy} onClick={() => A.run(() => download('/export/excel?' + qs))}>⬇ Excel</button>
        </div>
        {A.busy && <div className="small muted" style={{ marginTop: 6 }}>Preparing files… large selections take a minute.</div>}
      </Card>
      <Card title="Report register" flush>
        <Table rows={rows} cols={[
          { t: 'Report', r: (r) => <Link href={'/reports/' + r.id}>{r.reportNo}</Link> }, { t: 'Branch', r: (r) => `${r.branchName} · ${r.solId}` }, { t: 'State', k: 'state' }, { t: 'Engineer', k: 'engineerName' },
          { t: 'Updated', r: (r) => fmtDate(r.updatedAt, 1) }, { t: 'Status', r: (r) => <StatusBadge s={r.status} /> },
          { t: 'Files', r: (r) => <div className="row"><button className="btn sm" onClick={() => A.run(() => download(`/reports/${r.id}/pdf`))}>PDF</button><button className="btn sm" onClick={() => A.run(() => download(`/reports/${r.id}/ppt`))}>PPT</button></div> },
        ]} />
      </Card>
    </Page>
  );
}
