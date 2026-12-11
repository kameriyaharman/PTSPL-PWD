'use client';
import { useState } from 'react';
import { useApi, download, fmtDate, getToken, API } from '@/lib/api';
import { Page, Card, Table, F, useAsync } from '@/lib/ui';

const view = (path) => window.open(`${API}${path}?inline=1&token=${encodeURIComponent(getToken() || '')}`, '_blank', 'noopener');

/** Client (bank) access (client, 11 Dec): final completed branch reports only — view, PDF, PPT. No billing / PO / drafts. */
export default function ClientReports() {
  const [f, setF] = useState({ state: '', branch: '', sol: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data: rows } = useApi('/client/reports' + (qs ? '?' + qs : ''), [qs]);
  const { data: states } = useApi('/states');
  const A = useAsync();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Page title="Final Branch Reports" sub="Completed & verified accessibility reports — view or download as PDF / PowerPoint">
      <A.Msg />
      <Card>
        <div className="form">
          <F label="State"><select value={f.state} onChange={set('state')}><option value="">All</option>{(states || []).map((s) => <option key={s.state}>{s.state}</option>)}</select></F>
          <F label="Branch name"><input value={f.branch} onChange={set('branch')} placeholder="Branch" /></F>
          <F label="SOL ID"><input value={f.sol} onChange={set('sol')} placeholder="SOL" /></F>
        </div>
        <div className="muted small" style={{ marginTop: 8 }}>{rows ? `${rows.length} final report(s)` : 'Loading…'}</div>
      </Card>
      <Card className="flush">
        <Table cols={[
          { t: 'Report ID', r: (r) => <b>{r.reportNo}</b> }, { t: 'Branch', k: 'branchName' }, { t: 'SOL ID', k: 'solId' }, { t: 'State', k: 'state' },
          { t: 'Completed', r: (r) => fmtDate(r.verifiedAt || r.lockedAt) },
          { t: '', r: (r) => <><button className="btn sm" onClick={() => view(`/reports/${r.id}/pdf`)}>View</button> <button className="btn sm" disabled={A.busy} onClick={() => A.run(() => download(`/reports/${r.id}/pdf`))}>⬇ PDF</button> <button className="btn sm" disabled={A.busy} onClick={() => A.run(() => download(`/reports/${r.id}/ppt`))}>⬇ PPT</button></> },
        ]} rows={rows} />
      </Card>
    </Page>
  );
}
