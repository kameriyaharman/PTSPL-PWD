'use client';
import { useState } from 'react';
import { useApi, download, fmtDate, inr, getToken, API } from '@/lib/api';
import { Page, Card, Table, F, Kpi, useAsync } from '@/lib/ui';

const view = (path) => window.open(`${API}${path}?inline=1&token=${encodeURIComponent(getToken() || '')}`, '_blank', 'noopener');

/** Accounts Team (client, 11 Dec): final reports with PO, billing sheet and the BM-signed report — for invoicing. */
export default function Accounts() {
  const [f, setF] = useState({ state: '', branch: '', sol: '', poNo: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data: rows } = useApi('/accounts/reports' + (qs ? '?' + qs : ''), [qs]);
  const { data: states } = useApi('/states');
  const A = useAsync();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const dl = (p) => A.run(() => download(p));
  return (
    <Page title="Final Reports & Billing" sub="Branch-wise final reports with PO, billing sheet and BM-signed report">
      <A.Msg />
      <Card>
        <div className="form">
          <F label="State"><select value={f.state} onChange={set('state')}><option value="">All</option>{(states || []).map((s) => <option key={s.state}>{s.state}</option>)}</select></F>
          <F label="Branch"><input value={f.branch} onChange={set('branch')} placeholder="Branch name" /></F>
          <F label="SOL ID"><input value={f.sol} onChange={set('sol')} placeholder="SOL" /></F>
          <F label="PO number"><input value={f.poNo} onChange={set('poNo')} placeholder="PO no." /></F>
        </div>
        <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" disabled={A.busy || !rows || !rows.length} onClick={() => dl('/accounts/reports.xlsx' + (qs ? '?' + qs : ''))}>⬇ Billing sheet — all shown (Excel)</button></div>
      </Card>
      {rows && <div className="kpis"><Kpi l="Final reports" v={rows.length} /><Kpi l="Billing amount (before tax)" v={inr(rows.reduce((a, r) => a + r.total, 0))} c="green" /><Kpi l="PO uploaded" v={`${rows.filter((r) => r.hasPo).length} / ${rows.length}`} /></div>}
      <Card className="flush">
        <Table cols={[
          { t: 'Report ID', r: (r) => <b>{r.reportNo}</b> },
          { t: 'Branch', k: 'branchName' }, { t: 'SOL ID', k: 'solId' }, { t: 'State', k: 'state' },
          { t: 'Status', r: () => <span className="b green">Final</span> },
          { t: 'Purchase Order', r: (r) => (r.hasPo
            ? <><span className="b green" style={{ fontWeight: 700 }}>✅ PO uploaded</span><br /><span className="small">{r.poNo || ''}{r.poDate ? ' · ' + fmtDate(r.poDate) : ''}</span><br /><button className="btn sm" onClick={() => view(`/reports/${r.id}/po-doc`)}>View</button> <button className="btn sm" onClick={() => dl(`/reports/${r.id}/po-doc`)}>⬇</button></>
            : <span className="muted small">{r.poNo ? r.poNo + ' · ' : ''}not attached</span>) },
          { t: 'Billing amount', r: (r) => <><b>{inr(r.total)}</b><br /><button className="btn sm" onClick={() => dl(`/reports/${r.id}/billing.xlsx`)}>⬇ Excel</button></> },
          { t: 'Report (BM sign-off)', r: (r) => <><button className="btn sm" onClick={() => view(`/reports/${r.id}/pdf`)}>View</button> <button className="btn sm" onClick={() => dl(`/reports/${r.id}/pdf`)}>⬇ PDF</button></> },
        ]} rows={rows} />
      </Card>
    </Page>
  );
}
