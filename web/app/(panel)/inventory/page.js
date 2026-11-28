'use client';
import { useState } from 'react';
import { api, useApi, fmtDate, todayIST } from '@/lib/api';
import { Page, Card, Table, Badge, Modal, F, useForm, useAsync } from '@/lib/ui';
import CsvImport from '@/lib/CsvImport';


export default function Inventory() {
  const { data: txns, reload } = useApi('/stock');
  const { data: bal, reload: rb } = useApi('/stock/balance');
  const { data: mats, reload: rm } = useApi('/materials');
  const { data: users } = useApi('/users?role=ENGINEER');
  const { data: branches } = useApi('/branches');
  const [show, setShow] = useState(false);
  const [newMat, setNewMat] = useState(false);
  const [imp, setImp] = useState(null);
  const [v, setV, bind] = useForm({ type: 'INWARD', materialId: '', qty: '', store: 'Jaipur store', branchId: '', issuedToId: '', ref: '', date: todayIST() });
  const [m, setM, bindM] = useForm({ name: '', uom: 'Nos', code: '' });
  const A = useAsync();
  const stores = [...new Set((bal?.store || []).map((s) => s.store))];
  const TC = { INWARD: 'green', ISSUE: 'blue', USAGE: 'amber', RETURN: 'purple' };
  return (
    <Page title="Inventory & Materials" sub="Stock ledger · store balance — site usage is posted automatically from locked activity quantities"
      actions={<><button className="btn" onClick={() => setImp('materials')}>⬆ Import materials</button><button className="btn" onClick={() => setImp('stock')}>⬆ Import stock</button><button className="btn" onClick={() => setNewMat(true)}>＋ Material</button><button className="btn p" onClick={() => setShow(true)}>＋ Transaction</button></>}>
      <A.Msg />
      <div className="grid g3">
        {stores.map((s) => (
          <Card key={s} title={'Store stock · ' + s}>
            {(bal.store || []).filter((x) => x.store === s).map((x) => <div key={x.material} className="row small" style={{ marginBottom: 4 }}><span>{x.material}</span><span className="sp" /><b className={x.balance < 0 ? 'err' : ''}>{x.balance.toLocaleString('en-IN')} {x.uom}</b></div>)}
          </Card>
        ))}
        {!stores.length && <Card title="Store stock"><div className="muted small">Record an INWARD transaction to start a store ledger.</div></Card>}
      </div>
      <Card title="Material ledger" flush>
        <Table rows={txns} cols={[
          { t: 'Date', r: (t) => fmtDate(t.date) }, { t: 'Material', k: 'material' }, { t: 'Type', r: (t) => <Badge c={TC[t.type]}>{t.type}</Badge> }, { t: 'Qty', num: 1, r: (t) => `${t.qty} ${t.uom}` },
          { t: 'Branch / Store', r: (t) => (t.branchName ? `${t.branchName} ${t.solId}` : t.store || '—') }, { t: 'Issued to', k: 'issuedTo' }, { t: 'Ref', r: (t) => t.ref || (t.sourceKey ? 'auto' : '') },
        ]} />
      </Card>
      {imp && <CsvImport kind={imp} title={imp === 'stock' ? 'Import opening stock / inward / issue' : 'Import materials'} onClose={() => setImp(null)} onDone={async () => { await rm(); await reload(); await rb(); }} />}
      {show && (
        <Modal title="Material transaction" onClose={() => setShow(false)}>
          <A.Msg />
          <div className="form">
            <F label="Type"><select {...bind('type')}><option value="INWARD">Inward</option><option value="ISSUE">Issue</option><option value="USAGE">Usage</option><option value="RETURN">Return</option></select></F>
            <F label="Material *"><select {...bind('materialId')}><option value="">Select…</option>{(mats || []).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.uom})</option>)}</select></F>
            <F label="Quantity *"><input type="number" {...bind('qty')} /></F>
            <F label="Date"><input type="date" {...bind('date')} /></F>
            <F label="Store"><input {...bind('store')} list="stores" /><datalist id="stores">{stores.map((s) => <option key={s} value={s} />)}</datalist></F>
            {v.type !== 'INWARD' && <F label="Branch"><select {...bind('branchId')}><option value="">—</option>{(branches || []).map((b) => <option key={b.id} value={b.id}>{b.name} {b.solId}</option>)}</select></F>}
            {v.type !== 'INWARD' && <F label="Issued to"><select {...bind('issuedToId')}><option value="">—</option>{(users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></F>}
            <F label="Reference"><input {...bind('ref')} placeholder="PO-8841 / IS-221" /></F>
          </div>
          <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" disabled={A.busy} onClick={() => A.run(async () => { await api('/stock', { method: 'POST', body: { ...v, branchId: v.branchId || null, issuedToId: v.issuedToId || null, store: v.type === 'USAGE' ? null : v.store } }); setShow(false); await reload(); await rb(); })}>Save</button></div>
        </Modal>
      )}
      {newMat && (
        <Modal title="New material" onClose={() => setNewMat(false)}>
          <A.Msg />
          <div className="form"><F label="Name"><input {...bindM('name')} /></F><F label="UOM"><input {...bindM('uom')} /></F><F label="Code"><input {...bindM('code')} /></F></div>
          <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" onClick={() => A.run(async () => { await api('/materials', { method: 'POST', body: m }); setNewMat(false); setM({ name: '', uom: 'Nos', code: '' }); await rm(); })}>Save</button></div>
        </Modal>
      )}
    </Page>
  );
}
