'use client';
import { useState } from 'react';
import { api, useApi, fmtDate, todayIST } from '@/lib/api';
import { Page, Card, Table, Badge, Modal, F, useForm, useAsync } from '@/lib/ui';

const SC = { Open: 'red', 'In Progress': 'blue', 'On Hold': 'amber', Closed: 'green' };
const CATS = ['Ramp tile damaged', 'Anti-skid lifted', 'Handrail loose', 'Braille missing', 'Signage damaged', 'Lux low', 'Hearing loop fault', 'Other'];

export default function Tickets() {
  const [status, setStatus] = useState('');
  const { data, reload } = useApi('/tickets' + (status ? '?status=' + status : ''), [status]);
  const { data: branches } = useApi('/branches');
  const { data: users } = useApi('/users?role=ENGINEER');
  const [show, setShow] = useState(false);
  const [v, setV, bind] = useForm({ branchId: '', category: CATS[0], priority: 'Medium', title: '', assigneeId: '', due: todayIST() });
  const A = useAsync();
  const upd = (t, body) => A.run(async () => { await api('/tickets/' + t.id, { method: 'PUT', body }); await reload(); });
  return (
    <Page title="Complaints & Tickets" sub="Category, priority, assignee and TAT · Open / In Progress / On Hold / Closed" actions={<button className="btn p" onClick={() => setShow(true)}>＋ New ticket</button>}>
      <A.Msg />
      <div className="tabs">{['', 'Open', 'In Progress', 'On Hold', 'Closed'].map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{s || 'All'}</button>)}</div>
      <Card flush>
        <Table rows={data} cols={[
          { t: 'Ticket', k: 'ticketNo' }, { t: 'Branch', r: (t) => `${t.branchName} ${t.solId}` }, { t: 'Category', k: 'category' }, { t: 'Issue', k: 'title' },
          { t: 'Priority', r: (t) => <Badge c={t.priority === 'High' ? 'red' : t.priority === 'Medium' ? 'amber' : 'grey'}>{t.priority}</Badge> },
          { t: 'Assigned', r: (t) => <select value={t.assigneeId || ''} onChange={(e) => upd(t, { assigneeId: e.target.value || null })}><option value="">—</option>{(users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select> },
          { t: 'Due / TAT', r: (t) => <span className={t.status !== 'Closed' && t.due && t.due < todayIST() ? 'err' : ''}>{fmtDate(t.due)}</span> },
          { t: 'Status', r: (t) => <select value={t.status} onChange={(e) => upd(t, { status: e.target.value })} style={{ borderColor: `var(--${SC[t.status]})` }}>{Object.keys(SC).map((s) => <option key={s}>{s}</option>)}</select> },
        ]} />
      </Card>
      {show && (
        <Modal title="New complaint ticket" onClose={() => setShow(false)}>
          <A.Msg />
          <div className="form">
            <F label="Branch / SOL"><select {...bind('branchId')}><option value="">Select…</option>{(branches || []).map((b) => <option key={b.id} value={b.id}>{b.name} · {b.solId}</option>)}</select></F>
            <F label="Category"><select {...bind('category')}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></F>
            <F label="Priority"><select {...bind('priority')}><option>Low</option><option>Medium</option><option>High</option></select></F>
            <F label="Assign to"><select {...bind('assigneeId')}><option value="">Branch engineer</option>{(users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></F>
            <F label="Due / TAT"><input type="date" {...bind('due')} /></F>
          </div>
          <F label="Issue *"><textarea {...bind('title')} /></F>
          <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" disabled={!v.branchId || !v.title || A.busy} onClick={() => A.run(async () => { await api('/tickets', { method: 'POST', body: { ...v, assigneeId: v.assigneeId || null } }); setShow(false); setV({ ...v, title: '' }); await reload(); })}>Raise ticket</button></div>
        </Modal>
      )}
    </Page>
  );
}
