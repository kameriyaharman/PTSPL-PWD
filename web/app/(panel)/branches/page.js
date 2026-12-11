'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api, useApi, download, getUser, fmtDate } from '@/lib/api';
import { Page, Card, Table, Modal, F, useForm, useAsync, StatusBadge, Kpi } from '@/lib/ui';
import CsvImport from '@/lib/CsvImport';
import { PoFields, emptyPo, poFilled, savePo } from '@/lib/AssignModal';

export default function Branches() {
  const [search, setSearch] = useState('');
  const [state, setState] = useState('');
  const qs = new URLSearchParams(Object.entries({ search, state }).filter(([, v]) => v)).toString();
  const { data, reload } = useApi('/branches?' + qs, [qs]);
  const { data: states } = useApi('/states');
  const [edit, setEdit] = useState(null);
  const [imp, setImp] = useState(false);
  const [sel, setSel] = useState([]);
  const [poFor, setPoFor] = useState(false);
  const isAdminRole = (getUser() || {}).role === 'ADMIN';
  const [del, setDel] = useState(false);
  const [csv, setCsv] = useState(null);
  const admin = getUser().role === 'ADMIN';
  const atms = (data || []).reduce((s, b) => s + (b.atmCount || 0), 0);
  return (
    <Page title="Branch Master" sub={`${(data || []).length} branches · ${atms} ATMs`} actions={admin && <>
      <button className="btn" onClick={() => download('/branches-import-template')}>⬇ Template</button>
      <button className="btn" onClick={() => setImp(true)}>⬆ Import new branches</button>
      <button className="btn" onClick={() => setCsv('boq')}>⬆ Import BOQ</button>
      <button className="btn" onClick={() => setCsv('branchupdate')}>⬆ Update ATM / location / engineer</button>
      <button className="btn p" onClick={() => setEdit({})}>＋ Branch</button>
    </>}>
      <Card>
        <div className="row">
          <input placeholder="Search SOL / branch / city" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 260 }} />
          <select value={state} onChange={(e) => setState(e.target.value)}><option value="">All states</option>{(states || []).map((s) => <option key={s.state}>{s.state}</option>)}</select>
          <span className="sp" />
          {admin && <>
            <button className="btn sm" onClick={() => setSel((data || []).map((b) => b.id))}>Select all shown ({(data || []).length})</button>
            {sel.length > 0 && <button className="btn sm" onClick={() => setSel([])}>Clear ({sel.length})</button>}
            {isAdminRole && <button className="btn sm" disabled={!sel.length} onClick={() => setPoFor(true)}>📎 Attach PO to selected</button>}
            <button className="btn sm r" disabled={!sel.length} onClick={() => setDel(true)}>🗑 Delete selected</button>
          </>}
        </div>
      </Card>
      <Card flush>
        <Table rows={data} onRow={(b) => setEdit(b)} cols={[
          ...(admin ? [{ t: '', k: 'sel', r: (b) => <input type="checkbox" checked={sel.includes(b.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setSel(e.target.checked ? [...sel, b.id] : sel.filter((i) => i !== b.id))} /> }] : []),
          { t: 'SOL ID', k: 'solId' }, { t: 'Branch', k: 'name' }, { t: 'State / District', r: (b) => `${b.state || ''} / ${b.district || ''}` }, { t: 'Vertical', k: 'vertical' },
          { t: 'ATM', k: 'atmCount', num: 1 }, { t: 'Engineer', r: (b) => b.engineerName || <span className="muted">unassigned</span> }, { t: 'BOQ lines', k: 'boqLines', num: 1 },
          { t: 'Next visit', r: (b) => fmtDate(b.nextVisit) },
          ...(isAdminRole ? [{ t: 'PO', r: (b) => (b.poFile ? <span className="b green" title={[b.poNo, b.poDate && fmtDate(b.poDate)].filter(Boolean).join(' · ')}>✅ PO uploaded</span> : b.poNo ? <span className="b amber">PO {b.poNo}</span> : <span className="muted small">—</span>) }] : []), { t: 'Report', r: (b) => (b.reportId ? <Link href={'/reports/' + b.reportId} onClick={(e) => e.stopPropagation()}><StatusBadge s={b.reportStatus} /></Link> : <span className="muted small">not started</span>) },
        ]} />
      </Card>
      {poFor && <PoModal ids={sel} onClose={() => setPoFor(false)} onDone={async () => { setPoFor(false); setSel([]); await reload(); }} />}
      {edit && <BranchModal b={edit} admin={admin} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await reload(); }} />}
      {csv && <CsvImport kind={csv} title={csv === 'boq' ? 'Import BOQ planned quantity (existing branches)' : 'Update branches — ATM IDs, location, engineer'} onClose={() => setCsv(null)} onDone={reload} />}
      {del && <DeleteModal ids={sel} onClose={() => setDel(false)} onDone={async () => { setSel([]); await reload(); }} />}
      {imp && <ImportModal onClose={() => setImp(false)} onDone={reload} />}
    </Page>
  );
}

function BranchModal({ b, admin, onClose, onSaved }) {
  const { data: full } = useApi(b.id ? '/branches/' + b.id : null);
  const { data: master } = useApi('/activities');
  const { data: users } = useApi('/users?role=ENGINEER');
  const [v, , bind] = useForm({ solId: '', name: '', client: 'Equitas SFB', address: '', city: '', district: '', state: '', pin: '', vertical: 'Liability', atmIds: '', lat: '', lng: '', engineerId: '', ...b, atmIds: (b.atmIds || []).join(', ') });
  const [boq, setBoq] = useState(null);
  const A = useAsync();
  const boqVal = (code, area) => { const src = boq || full?.boq || []; const l = src.find((x) => x.activityCode === code && x.workArea === area); return l ? l.plannedQty : ''; };
  const setB = (code, area, val) => { const src = [...(boq || full?.boq || [])].filter((x) => !(x.activityCode === code && x.workArea === area)); src.push({ activityCode: code, workArea: area, plannedQty: val }); setBoq(src); };
  const save = () => A.run(async () => {
    const ids = String(v.atmIds || '').split(/[,;]/).map((s) => s.trim()).filter(Boolean);
    const body = { ...v, atmIds: ids, atmCount: ids.length, lat: v.lat === '' ? null : Number(v.lat), lng: v.lng === '' ? null : Number(v.lng), engineerId: v.engineerId || null };
    ['id', 'engineerName', 'boqLines', 'reportStatus', 'reportId', 'nextVisit', 'createdAt', 'updatedAt', 'boq', 'reports'].forEach((k) => delete body[k]);
    const saved = await api(b.id ? '/branches/' + b.id : '/branches', { method: b.id ? 'PUT' : 'POST', body });
    if (boq) await api(`/branches/${saved.id}/boq`, { method: 'PUT', body: { lines: boq } });
    await onSaved();
  });
  return (
    <Modal wide title={b.id ? `${b.name} · ${b.solId}` : 'New branch'} onClose={onClose}>
      <A.Msg />
      <div className="form">
        <F label="SOL ID *"><input {...bind('solId')} disabled={!admin} /></F><F label="Branch *"><input {...bind('name')} disabled={!admin} /></F><F label="Client"><input {...bind('client')} disabled={!admin} /></F>
        <F label="Vertical"><select {...bind('vertical')} disabled={!admin}><option>Liability</option><option>Asset</option></select></F>
        <F label="City"><input {...bind('city')} disabled={!admin} /></F><F label="District"><input {...bind('district')} disabled={!admin} /></F><F label="State *"><input {...bind('state')} disabled={!admin} /></F><F label="PIN *"><input {...bind('pin')} disabled={!admin} /></F>
        <F label="ATM IDs (comma)"><input {...bind('atmIds')} disabled={!admin} /></F><F label="Latitude"><input {...bind('lat')} disabled={!admin} /></F><F label="Longitude"><input {...bind('lng')} disabled={!admin} /></F>
        <F label="Engineer"><select {...bind('engineerId')} disabled={!admin}><option value="">Unassigned</option>{(users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></F>
      </div>
      <F label="Address"><input {...bind('address')} disabled={!admin} /></F>
      <h3 style={{ marginTop: 14 }}>BOQ planned quantity (optional — leave blank and the engineer enters it in the app)</h3>
      <div className="tw" style={{ maxHeight: 300, overflowY: 'auto' }}>
        <table className="t"><thead><tr><th>Activity</th><th>UOM</th><th>Branch</th><th>ATM</th></tr></thead><tbody>
          {(master?.activities || []).filter((a) => a.billable !== false).map((a) => (
            <tr key={a.code}><td>{a.code} {a.name}</td><td>{a.uom}</td>
              {['BRANCH', 'ATM'].map((ar) => <td key={ar}>{a.appliesTo.includes(ar) ? <input type="number" style={{ width: 90 }} disabled={!admin} value={boqVal(a.code, ar)} onChange={(e) => setB(a.code, ar, e.target.value)} /> : '—'}</td>)}</tr>
          ))}
        </tbody></table>
      </div>
      {full?.reports?.length > 0 && <div className="row small" style={{ marginTop: 10 }}>Reports: {full.reports.map((r) => <Link key={r.id} href={'/reports/' + r.id}>{r.reportNo} ({r.status})</Link>)}</div>}
      {admin && <div className="row" style={{ marginTop: 12 }}><span className="sp" /><button className="btn p" disabled={A.busy} onClick={save}>Save branch</button></div>}
    </Modal>
  );
}

function ImportModal({ onClose, onDone }) {
  const [file, setFile] = useState(null);
  const [pv, setPv] = useState(null);
  const A = useAsync();
  const fd = () => { const f = new FormData(); f.append('file', file); return f; };
  const rejCsv = () => {
    const rows = [['Row', 'SOL ID', 'Branch', 'Errors'], ...pv.rejected.map((r) => [r.row, r.solId, r.name, r.errors.join('; ')])];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' })); a.download = 'rejected_rows.csv'; a.click();
  };
  return (
    <Modal title="Import branches (Excel / CSV)" onClose={onClose}>
      <A.Msg />
      <div className="small muted" style={{ marginBottom: 8 }}>Columns: SOL ID, Branch, State, PIN, District, City, Vertical, ATM IDs, Lat, Lng, Engineer Emp ID, and BOQ columns like “01 Ramp (Branch)”, “01 Ramp (ATM)”. Download the template for the exact headers. Required: SOL ID, Branch, State, PIN. Everything else is optional — ATM IDs, Lat/Lng, Engineer and BOQ quantities can be left blank; the engineer fills them from the app at the site. Duplicate SOL IDs are rejected.</div>
      <div className="row"><button className="btn" onClick={() => A.run(() => download('/import/branches/sample'))}>⬇ Sample CSV</button><button className="btn" onClick={() => A.run(() => download('/branches-import-template'))}>⬇ Excel template</button></div>
      <input type="file" accept=".xlsx,.csv" style={{ marginTop: 10 }} onChange={(e) => { setFile(e.target.files[0]); setPv(null); }} />
      <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn" disabled={!file || A.busy} onClick={() => A.run(async () => setPv(await api('/branches/import/preview', { method: 'POST', form: fd() })))}>Preview</button></div>
      {pv && (
        <>
          <div className="kpis" style={{ marginTop: 10 }}><Kpi l="Rows in file" v={pv.total} /><Kpi l="Valid — will import" v={pv.validCount} c="green" /><Kpi l="Rejected" v={pv.rejected.length} c={pv.rejected.length ? 'red' : null} /><Kpi l="BOQ columns" v={pv.boqColumns} /></div>
          {pv.rejected.length > 0 && <div className="alert">{pv.rejected.slice(0, 5).map((r) => <div key={r.row}>Row {r.row} {r.solId}: {r.errors.join(', ')}</div>)}{pv.rejected.length > 5 && '…'}</div>}
          <div className="row"><button className="btn" onClick={rejCsv} disabled={!pv.rejected.length}>⬇ Rejected rows</button><span className="sp" /><button className="btn p" disabled={!pv.validCount || A.busy} onClick={() => A.run(async () => { const r = await api('/branches/import/commit', { method: 'POST', form: fd() }); setPv(null); await onDone(); return r; }, 'Import complete')}>Import {pv.validCount} valid</button></div>
        </>
      )}
    </Modal>
  );
}

function DeleteModal({ ids, onClose, onDone }) {
  const [confirm, setConfirm] = useState('');
  const A = useAsync();
  return (
    <Modal title={`Delete ${ids.length} branches`} onClose={onClose}>
      <A.Msg />
      <div className="alert">Deletes the selected branches with their BOQ and planned visits. Branches that already have a site report, check-in or ticket are kept. This cannot be undone — take a backup first (System → Backup now).</div>
      <F label='Type "DELETE" to confirm'><input value={confirm} onChange={(e) => setConfirm(e.target.value)} /></F>
      <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn r" disabled={confirm !== 'DELETE' || A.busy} onClick={() => A.run(async () => { const r = await api('/branches/bulk-delete', { method: 'POST', body: { ids, confirm } }); await onDone(); return r; }, 'Deleted')}>Delete</button></div>
    </Modal>
  );
}

function PoModal({ ids, onClose, onDone }) {
  const [v, setV] = useState(emptyPo());
  const A = useAsync();
  return (
    <Modal title={`Attach PO to ${ids.length} branch(es)`} onClose={onClose}>
      <A.Msg />
      <div className="muted small" style={{ marginBottom: 8 }}>The PO is kept with the branch — it shows on that branch's billing sheet and for the Accounts Team automatically, whenever the report is done. Engineers don't see it. Attaching again replaces the earlier PO.</div>
      <PoFields v={v} setV={setV} />
      <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" disabled={!poFilled(v) || A.busy} onClick={() => A.run(async () => { await savePo(ids, v); await onDone(); }, 'PO attached')}>{A.busy ? 'Saving…' : `Attach to ${ids.length} branch(es)`}</button></div>
    </Modal>
  );
}
