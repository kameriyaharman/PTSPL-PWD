'use client';
import { useState } from 'react';
import { api, useApi, fmtDate, todayIST } from '@/lib/api';
import { Page, Card, Table, Badge, F, useForm, useAsync } from '@/lib/ui';
import CsvImport from '@/lib/CsvImport';


export default function Schedule() {
  const from = todayIST();
  const [range, setRange] = useState({ from, to: new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10) });
  const { data, reload } = useApi(`/schedules?from=${range.from}&to=${range.to}`, [range.from, range.to]);
  const { data: branches } = useApi('/branches');
  const { data: users } = useApi('/users?role=ENGINEER');
  const [v, setV, bind] = useForm({ branchId: '', date: from, engineerId: '', priority: 'Medium', objective: '' });
  const A = useAsync();
  const [imp, setImp] = useState(false);
  const add = () => A.run(async () => { await api('/schedules', { method: 'POST', body: { ...v, engineerId: v.engineerId || null } }); setV({ ...v, objective: '' }); await reload(); }, 'Added to schedule');
  const pc = { High: 'red', Medium: 'amber', Low: 'grey' };
  return (
    <Page title="Inspection Schedule" sub="Plan → engineer checks in on GPS → visit status" actions={<button className="btn" onClick={() => setImp(true)}>⬆ Import CSV</button>}>
      {imp && <CsvImport kind="schedules" title="Import inspection schedule" onClose={() => setImp(false)} onDone={reload} />}
      <A.Msg />
      <Card title="Create inspection plan">
        <div className="form">
          <F label="Branch / SOL"><select {...bind('branchId')} onChange={(e) => { const b = (branches || []).find((x) => String(x.id) === e.target.value); setV({ ...v, branchId: e.target.value, engineerId: b?.engineerId || '' }); }}><option value="">Select…</option>{(branches || []).map((b) => <option key={b.id} value={b.id}>{b.name} · {b.solId}</option>)}</select></F>
          <F label="Visit date"><input type="date" {...bind('date')} /></F>
          <F label="Engineer"><select {...bind('engineerId')}><option value="">Branch engineer</option>{(users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></F>
          <F label="Priority"><select {...bind('priority')}><option>High</option><option>Medium</option><option>Low</option></select></F>
          <F label="Objective"><input {...bind('objective')} placeholder="Full installation" /></F>
          <button className="btn p" disabled={!v.branchId || A.busy} onClick={add}>＋ Add to schedule</button>
        </div>
      </Card>
      <Card title="Planned site visits" flush actions={<><input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /><input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></>}>
        <Table rows={data} cols={[
          { t: 'Date', r: (r) => fmtDate(r.date) }, { t: 'Branch / SOL', r: (r) => `${r.branchName} · ${r.solId}` }, { t: 'Engineer', k: 'engineerName' },
          { t: 'Priority', r: (r) => <Badge c={pc[r.priority]}>{r.priority}</Badge> }, { t: 'Objective', k: 'objective' },
          { t: 'Status', r: (r) => (r.checkinTime ? <Badge c="green">Checked-in {r.checkinTime}</Badge> : <Badge c={r.auto ? 'purple' : 'grey'}>{r.status}</Badge>) },
          { t: '', r: (r) => <button className="btn sm r" onClick={() => A.run(async () => { await api('/schedules/' + r.id, { method: 'DELETE' }); await reload(); })}>✕</button> },
        ]} />
      </Card>
    </Page>
  );
}
