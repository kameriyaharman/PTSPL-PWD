'use client';
import { useState } from 'react';
import { api, useApi, download, fmtDate, inr, API, getToken } from '@/lib/api';

const viewPo = (id) => window.open(`${API}/reports/${id}/po-doc?inline=1&token=${encodeURIComponent(getToken() || '')}`, '_blank', 'noopener');
import { Page, Card, Table, Modal, F, useForm, useAsync, Kpi } from '@/lib/ui';
import CsvImport from '@/lib/CsvImport';


export default function Billing() {
  const [tab, setTab] = useState('sheets');
  const [bsState, setBsState] = useState('');
  const { data: sheets } = useApi('/billing-sheets' + (bsState ? '?state=' + encodeURIComponent(bsState) : ''), [bsState]);
  const { data: states } = useApi('/states');
  const { data: rates, reload: rr } = useApi('/rates');
  const { data: runs, reload: rruns } = useApi('/billing/runs');
  const { data: master } = useApi('/activities');
  const [f, setF] = useState({ state: '', from: '', to: '' });
  const [ws, setWs] = useState(null);
  const [run, setRun] = useState(null);
  const [addRate, setAddRate] = useState(false);
  const [imp, setImp] = useState(false);
  const [rv, setRv, bindR] = useForm({ boqCode: '', item: '', activityCode: '', uom: '', poNo: '', rate: '', effectiveFrom: '' });
  const A = useAsync();
  const preview = () => A.run(async () => setWs(await api('/billing/preview', { method: 'POST', body: f })));
  return (
    <Page title="Billing (PO / BOQ)" sub="Only verified & locked quantities are billable · verified qty × approved PO rate · no quantity re-entry">
      <A.Msg />
      <div className="tabs">{[['sheets', 'Report-wise billing sheet'], ['work', 'Billing worksheet'], ['runs', 'Billing runs'], ['rates', 'PO / BOQ rate master']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'sheets' && (
        <>
          <Card>
            <div className="row">
              <F label="State"><select value={bsState} onChange={(e) => setBsState(e.target.value)}><option value="">All</option>{(states || []).map((s) => <option key={s.state}>{s.state}</option>)}</select></F>
              <span className="sp" />
              <button className="btn p" onClick={() => download('/billing-sheets.xlsx' + (bsState ? '?state=' + encodeURIComponent(bsState) : ''))}>⬇ All billing sheets (Excel)</button>
            </div>
            <div className="muted small">Every submitted report: installed qty × rate + fixed contingency. Provisional until the report is verified & locked.</div>
          </Card>
          {sheets && <div className="kpis"><Kpi l="Reports" v={sheets.length} /><Kpi l="Total (before tax)" v={inr(sheets.reduce((a, r) => a + r.total, 0))} c="green" /><Kpi l="Final (verified)" v={inr(sheets.filter((r) => r.final).reduce((a, r) => a + r.total, 0))} /></div>}
          <Card className="flush">
            <Table cols={[{ t: 'Report', r: (r) => <a href={'/reports/' + r.id}><b>{r.reportNo}</b></a> }, { t: 'Branch', r: (r) => `${r.branchName} · ${r.solId}` }, { t: 'State', k: 'state' }, { t: 'Submitted', r: (r) => fmtDate(r.submittedAt) },
              { t: 'Status', r: (r) => (r.final ? 'Final' : 'Provisional') }, { t: 'PO', r: (r) => (r.hasPo
                ? <span style={{ whiteSpace: 'nowrap' }}><span className="b green" title="PO uploaded" style={{ fontWeight: 700 }}>✅ PO uploaded</span>
                  {(r.poNo || r.poDate) && <div className="small muted">{r.poNo || ''}{r.poDate ? ' · ' + fmtDate(r.poDate) : ''}</div>}
                  <div className="row" style={{ gap: 6, marginTop: 4, flexWrap: 'nowrap' }}><button className="btn sm" title="View PO" onClick={() => viewPo(r.id)}>📎 View</button><a href={'/reports/' + r.id} className="muted small" title="Change PO">✎ Change</a></div></span>
                : r.poNo
                  ? <span style={{ whiteSpace: 'nowrap' }}><span className="b amber">PO no. {r.poNo}</span><div className="small"><a href={'/reports/' + r.id}>📎 Upload PO file</a></div></span>
                  : <a href={'/reports/' + r.id} className="muted small">➕ add PO</a>) }, { t: 'Amount', r: (r) => <b>{inr(r.total)}</b> },
              { t: '', r: (r) => <><button className="btn sm" onClick={() => download(`/reports/${r.id}/billing.pdf`)}>PDF</button> <button className="btn sm" onClick={() => download(`/reports/${r.id}/billing.xlsx`)}>Excel</button></> }]} rows={sheets} />
          </Card>
        </>
      )}
      {tab === 'work' && (
        <>
          <Card>
            <div className="form">
              <F label="State"><select value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}><option value="">All</option>{(states || []).map((s) => <option key={s.state}>{s.state}</option>)}</select></F>
              <F label="Verified from"><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></F>
              <F label="Verified to"><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></F>
              <button className="btn p" disabled={A.busy} onClick={preview}>Build worksheet</button>
            </div>
          </Card>
          {ws && (
            <>
              <div className="kpis">
                <Kpi l="Locked reports" v={ws.reports} /><Kpi l="Lines" v={ws.lines.length} /><Kpi l="Total (before tax)" v={inr(ws.total)} c="green" />
                <Kpi l="Already billed — skipped" v={ws.checks.alreadyBilled} /><Kpi l="Unlocked excluded" v={ws.checks.unlockedExcluded} /><Kpi l="Duplicate keys" v={ws.checks.duplicateKeys} c={ws.checks.duplicateKeys ? 'red' : 'green'} />
              </div>
              {ws.checks.missingRate.length > 0 && <div className="alert">No approved rate for: {ws.checks.missingRate.map((m) => `${m.reportNo} ${m.item}`).join(', ')} — add it in the rate master.</div>}
              <Card title="Billing worksheet" flush actions={<button className="btn g" disabled={!ws.lines.length || A.busy} onClick={() => A.run(async () => { const r = await api('/billing/runs', { method: 'POST', body: f }); setWs(null); await rruns(); setTab('runs'); setRun(r.id); }, 'Billing run created — reports marked Billed')}>Create billing run</button>}>
                <Table rows={ws.lines} keyField="sourceKey" cols={[{ t: 'Branch', r: (l) => `${l.branchName} ${l.solId}` }, { t: 'Item', k: 'item' }, { t: 'B/ATM', r: (l) => (l.workArea === 'ATM' ? 'ATM' : 'B') }, { t: 'Verified qty', num: 1, r: (l) => `${l.qty} ${l.uom}` }, { t: 'Rate', num: 1, r: (l) => inr(l.rate) }, { t: 'Amount', num: 1, r: (l) => inr(l.amount) }, { t: 'Source key', r: (l) => <code>{l.sourceKey}</code> }]} />
              </Card>
            </>
          )}
        </>
      )}
      {tab === 'runs' && (
        <Card flush>
          <Table rows={runs} onRow={(r) => setRun(r.id)} cols={[{ t: 'Run', k: 'name' }, { t: 'State', k: 'state' }, { t: 'Lines', k: 'lines', num: 1 }, { t: 'Total', num: 1, r: (r) => inr(r.total) }, { t: 'Created', r: (r) => fmtDate(r.createdAt, 1) }, { t: 'By', k: 'createdBy' }, { t: '', r: (r) => <button className="btn sm" onClick={(e) => { e.stopPropagation(); A.run(() => download(`/billing/runs/${r.id}/excel`)); }}>⬇ Excel</button> }]} />
        </Card>
      )}
      {tab === 'rates' && (
        <Card title="Approved PO / BOQ rate master" flush actions={<><button className="btn" onClick={() => setImp(true)}>⬆ Import CSV</button><button className="btn p" onClick={() => setAddRate(true)}>＋ Rate / PO</button></>}>
          <Table rows={rates} cols={[{ t: 'BOQ code', k: 'boqCode' }, { t: 'Item', k: 'item' }, { t: 'Activity', k: 'activityCode' }, { t: 'UOM', k: 'uom' }, { t: 'PO no.', k: 'poNo' }, { t: 'Rate', num: 1, r: (r) => inr(r.rate) }, { t: 'Effective', r: (r) => fmtDate(r.effectiveFrom) }, { t: 'Active', r: (r) => <input type="checkbox" checked={r.active} onChange={(e) => A.run(async () => { await api('/rates/' + r.id, { method: 'PUT', body: { active: e.target.checked } }); await rr(); })} /> }]} />
        </Card>
      )}
      {addRate && (
        <Modal title="Add approved rate" onClose={() => setAddRate(false)}>
          <A.Msg />
          <div className="form">
            <F label="Activity"><select {...bindR('activityCode')} onChange={(e) => { const a = master.activities.find((x) => x.code === e.target.value); setRv({ ...rv, activityCode: e.target.value, item: a?.name || '', uom: a?.uom || '', boqCode: a?.boqCode || '' }); }}><option value="">Select…</option>{(master?.activities || []).filter((a) => a.billable !== false).map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select></F>
            <F label="BOQ code"><input {...bindR('boqCode')} /></F><F label="Item"><input {...bindR('item')} /></F><F label="UOM"><input {...bindR('uom')} /></F>
            <F label="PO no."><input {...bindR('poNo')} placeholder="PO-EQ-2026-114" /></F><F label="Rate (₹)"><input type="number" {...bindR('rate')} /></F><F label="Effective from"><input type="date" {...bindR('effectiveFrom')} /></F>
          </div>
          <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" disabled={A.busy} onClick={() => A.run(async () => { await api('/rates', { method: 'POST', body: rv }); setAddRate(false); await rr(); })}>Save</button></div>
        </Modal>
      )}
      {imp && <CsvImport kind="rates" title="Import PO / BOQ rates" onClose={() => setImp(false)} onDone={rr} />}
      {run && <RunModal id={run} onClose={() => setRun(null)} />}
    </Page>
  );
}

function RunModal({ id, onClose }) {
  const { data } = useApi('/billing/runs/' + id);
  return (
    <Modal wide title={data ? `${data.name} · ${inr(data.total)}` : 'Billing run'} onClose={onClose}>
      {data && <div className="small muted" style={{ marginBottom: 8 }}>Rate snapshot stored with this run ({data.rateSnapshot.length} rates). Each source line billed once per revision.</div>}
      <Table rows={data?.lines} cols={[{ t: 'Branch', r: (l) => `${l.branchName} ${l.solId}` }, { t: 'Item', k: 'item' }, { t: 'B/ATM', r: (l) => (l.workArea === 'ATM' ? 'ATM' : 'B') }, { t: 'Qty', num: 1, r: (l) => `${l.qty} ${l.uom}` }, { t: 'Rate', num: 1, r: (l) => inr(l.rate) }, { t: 'Amount', num: 1, r: (l) => inr(l.amount) }, { t: 'PO', k: 'poNo' }, { t: 'Key', r: (l) => <code>{l.sourceKey}</code> }]} />
    </Modal>
  );
}
