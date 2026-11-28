'use client';
import { useState } from 'react';
import { api, useApi, fmtDate, inr, getUser, todayIST, photoUrl } from '@/lib/api';
import { Page, Card, Table, Badge, Modal, F, useForm, useAsync } from '@/lib/ui';
import CsvImport from '@/lib/CsvImport';


const TYPES = ['Local conveyance', 'Material freight', 'Civil labour', 'Fabrication', 'Accommodation', 'Food', 'Other'];
const PAY = ['Pending', 'Part paid', 'Paid', 'Rejected'];

export default function Expenses() {
  const { data, reload } = useApi('/expenses');
  const { data: vendors, reload: rv } = useApi('/vendors');
  const { data: branches } = useApi('/branches');
  const [tab, setTab] = useState('exp');
  const [showE, setShowE] = useState(false);
  const [showV, setShowV] = useState(null);
  const [imp, setImp] = useState(false);
  const [e, setE, bindE] = useForm({ date: todayIST(), branchId: '', place: '', type: TYPES[0], amount: '', billNo: '', vendorId: '', remark: '' });
  const A = useAsync();
  const canEdit = getUser().role !== 'ENGINEER';
  const total = (data || []).reduce((s, x) => s + x.amount, 0);
  return (
    <Page title="Expenses & Vendors" sub="Expense / bill register with payment status, vendor directory" actions={<><button className="btn" onClick={() => setImp(true)}>⬆ Import vendors</button><button className="btn" onClick={() => setShowV({})}>＋ Vendor</button><button className="btn p" onClick={() => setShowE(true)}>＋ Expense</button></>}>
      <A.Msg />
      <div className="tabs">{[['exp', `Expense & bill register (${inr(total)})`], ['ven', 'Vendor management']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'exp' && (
        <Card flush>
          <Table rows={data} cols={[
            { t: 'Date', r: (x) => fmtDate(x.date) }, { t: 'Client / Branch', r: (x) => (x.branchName ? `${x.branchName} ${x.solId}` : x.place || '—') }, { t: 'Type', k: 'type' }, { t: 'By', k: 'userName' },
            { t: 'Vendor', k: 'vendorName' }, { t: 'Amount', num: 1, r: (x) => inr(x.amount) }, { t: 'Bill ref', k: 'billNo' },
            { t: 'Payment', r: (x) => (canEdit ? <select value={x.paymentStatus} onChange={(ev) => A.run(async () => { await api('/expenses/' + x.id, { method: 'PUT', body: { paymentStatus: ev.target.value } }); await reload(); })}>{PAY.map((p) => <option key={p}>{p}</option>)}</select> : <Badge>{x.paymentStatus}</Badge>) },
            { t: 'Bill', r: (x) => (x.photoId ? <a target="_blank" rel="noreferrer" href={photoUrl(x.photoId)}>📷</a> : '') },
          ]} />
        </Card>
      )}
      {tab === 'ven' && (
        <Card flush>
          <Table rows={vendors} onRow={(v) => setShowV(v)} cols={[{ t: 'Vendor', k: 'name' }, { t: 'Service', k: 'service' }, { t: 'Mobile', k: 'mobile' }, { t: 'Email', k: 'email' }, { t: 'GSTIN', k: 'gstin' }, { t: 'Status', r: (v) => <Badge c={v.status === 'Active' ? 'green' : 'grey'}>{v.status}</Badge> }]} />
        </Card>
      )}
      {showE && (
        <Modal title="Record expense / bill" onClose={() => setShowE(false)}>
          <A.Msg />
          <div className="form">
            <F label="Date"><input type="date" {...bindE('date')} /></F>
            <F label="Branch"><select {...bindE('branchId')}><option value="">— (store / other)</option>{(branches || []).map((b) => <option key={b.id} value={b.id}>{b.name} {b.solId}</option>)}</select></F>
            {!e.branchId && <F label="Place / store"><input {...bindE('place')} /></F>}
            <F label="Type"><select {...bindE('type')}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></F>
            <F label="Amount (₹) *"><input type="number" {...bindE('amount')} /></F>
            <F label="Bill no."><input {...bindE('billNo')} /></F>
            <F label="Vendor"><select {...bindE('vendorId')}><option value="">—</option>{(vendors || []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></F>
          </div>
          <F label="Remarks"><input {...bindE('remark')} /></F>
          <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" disabled={!e.amount || A.busy} onClick={() => A.run(async () => { await api('/expenses', { method: 'POST', body: { ...e, branchId: e.branchId || null, vendorId: e.vendorId || null } }); setShowE(false); setE({ ...e, amount: '', billNo: '', remark: '' }); await reload(); })}>Save</button></div>
        </Modal>
      )}
      {imp && <CsvImport kind="vendors" title="Import vendors" onClose={() => setImp(false)} onDone={rv} />}
      {showV && <VendorModal v={showV} onClose={() => setShowV(null)} onSaved={async () => { setShowV(null); await rv(); }} />}
    </Page>
  );
}

function VendorModal({ v, onClose, onSaved }) {
  const [x, , bind] = useForm({ name: '', service: '', mobile: '', email: '', gstin: '', address: '', status: 'Active', ...v });
  const A = useAsync();
  return (
    <Modal title={v.id ? 'Edit vendor' : 'New vendor'} onClose={onClose}>
      <A.Msg />
      <div className="form">
        <F label="Vendor name *"><input {...bind('name')} /></F><F label="Service"><input {...bind('service')} placeholder="Ramp civil · Rajasthan" /></F>
        <F label="Mobile"><input {...bind('mobile')} /></F><F label="Email"><input {...bind('email')} /></F><F label="GSTIN"><input {...bind('gstin')} /></F>
        <F label="Status"><select {...bind('status')}><option>Active</option><option>Inactive</option></select></F>
      </div>
      <F label="Address"><input {...bind('address')} /></F>
      <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" disabled={!x.name || A.busy} onClick={() => A.run(async () => { await api(v.id ? '/vendors/' + v.id : '/vendors', { method: v.id ? 'PUT' : 'POST', body: x }); await onSaved(); })}>Save</button></div>
    </Modal>
  );
}
