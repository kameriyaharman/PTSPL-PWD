'use client';
import { useEffect, useState } from 'react';
import { api, useApi, fmtDate, ROLE_LABEL } from '@/lib/api';
import { Page, Card, Table, Badge, Modal, F, useForm, useAsync } from '@/lib/ui';
import CsvImport from '@/lib/CsvImport';


const MATRIX = [
  ['Create / edit site report', '✓', '—', '—', '—', 'Assigned only'], ['Approve / return / exception', '✓', '✓', '—', '—', '—'], ['Verify & lock', '✓', '—', '✓', '—', '—'],
  ['Authorised revision', '✓', '✓', '—', '—', '—'], ['Billing & PO rates', '✓', '—', '—', '✓', '—'], ['Masters & formulas', '✓', '—', '—', '—', '—'], ['Export all data', '✓', 'State', '✓', '✓', '—'],
];

export default function Users() {
  const { data, reload } = useApi('/users');
  const [edit, setEdit] = useState(null);
  const [role, setRole] = useState('');
  const [imp, setImp] = useState(false);
  const [pwMsg, setPwMsg] = useState(null);
  // admin resets anyone's password → a temporary one to share; that user is logged out and logs in with it
  const resetPw = async (u) => {
    if (!window.confirm(`Reset the password of ${u.name} (${u.empId})? They will be logged out and must login with the new temporary password.`)) return;
    try { const r = await api('/users/' + u.id + '/reset-password', { method: 'POST' }); setPwMsg({ ok: true, t: `New temporary password for ${u.name} (${u.empId}): ${r.tempPassword} — share it; they can change it after login (🔑 Change password).` }); }
    catch (e) { setPwMsg({ ok: false, t: e.message }); }
  };
  useEffect(() => { const n = new URLSearchParams(window.location.search).get('new'); if (n) setEdit({ role: n }); }, []);
  return (
    <Page title="Users, Roles & Permissions" sub="5 roles · state / branch scope enforced on the server · passwords hashed, no shared master password" actions={<><button className="btn" onClick={() => setImp(true)}>⬆ Import CSV</button><button className="btn p" onClick={() => setEdit({ role: 'ENGINEER' })}>＋ Add user</button></>}>
      {pwMsg && <div className={'alert' + (pwMsg.ok ? ' ok' : '')} style={{ userSelect: 'all' }}>{pwMsg.t}</div>}
      <Card title="Role permission matrix" flush>
        <Table keyField="0" rows={MATRIX.map((r) => ({ 0: r[0], r }))} cols={[{ t: 'Permission', r: (x) => x.r[0] }, ...['Admin', 'Supervisor', 'Central Team', 'Finance', 'Engineer'].map((h, i) => ({ t: h, r: (x) => x.r[i + 1] }))]} />
      </Card>
      <Card flush actions={<select value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>} title="Users">
        <Table rows={(data || []).filter((u) => !role || u.role === role)} onRow={setEdit} cols={[
          { t: 'Name', r: (u) => <b>{u.name}</b> }, { t: 'Emp ID', k: 'empId' }, { t: 'Email (login)', k: 'email' }, { t: 'Mobile', k: 'mobile' },
          { t: 'Role', r: (u) => <Badge c={u.role === 'ADMIN' ? 'purple' : u.role === 'ENGINEER' ? 'grey' : 'blue'}>{ROLE_LABEL[u.role]}</Badge> }, { t: 'State', k: 'state' },
          { t: 'Districts', r: (u) => (u.districts || []).join(', ') }, { t: 'Last login', r: (u) => fmtDate(u.lastLoginAt, 1) }, { t: 'Devices', r: (u) => (u.multiLogin ? <Badge c="blue">Multiple</Badge> : <span className="muted small">One</span>) }, { t: 'Active', r: (u) => (u.active ? '✓' : <span className="err">disabled</span>) },
          { t: 'Password', r: (u) => <button className="btn sm" onClick={(e) => { e.stopPropagation(); resetPw(u); }}>🔑 Reset</button> },
        ]} />
      </Card>
      {imp && <CsvImport kind="users" title="Import users (CSV / Excel)" onClose={() => setImp(false)} onDone={reload} />}
      {edit && <UserModal u={edit} onClose={() => setEdit(null)} onSaved={async () => { await reload(); }} />}
    </Page>
  );
}

function UserModal({ u, onClose, onSaved }) {
  const [v, setV, bind] = useForm({ name: '', empId: '', mobile: '', email: '', role: 'ENGINEER', state: '', districts: [], active: true, password: '', ...u, multiLogin: u.multiLogin !== undefined ? u.multiLogin : (u.role || 'ENGINEER') === 'ADMIN' });
  const [dist, setDist] = useState((u.districts || []).join(', '));
  const [temp, setTemp] = useState(null);
  const A = useAsync();
  const save = () => A.run(async () => {
    const body = { name: v.name, empId: v.empId, mobile: v.mobile, email: v.email, role: v.role, state: v.state || null, districts: dist.split(',').map((x) => x.trim()).filter(Boolean), active: v.active, multiLogin: !!v.multiLogin };
    if (v.password) body.password = v.password;
    const r = await api(u.id ? '/users/' + u.id : '/users', { method: u.id ? 'PUT' : 'POST', body });
    await onSaved();
    if (r.tempPassword) setTemp(r.tempPassword); else onClose();
  });
  return (
    <Modal title={u.id ? `Edit ${u.name}` : 'Add user'} onClose={onClose}>
      <A.Msg />
      {temp && <div className="alert ok">User created. Temporary password: <b>{temp}</b> — share it on WhatsApp / email; they can change it after login.</div>}
      <div className="form">
        <F label="Full name *"><input {...bind('name')} /></F><F label="Employee ID *"><input {...bind('empId')} placeholder="ENG061" /></F>
        <F label="Mobile *"><input {...bind('mobile')} /></F><F label="Email (login) *"><input {...bind('email')} /></F>
        <F label="Role"><select {...bind('role')}>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}{k === 'ENGINEER' ? ' — assigned sites only' : ''}</option>)}</select></F>
        <F label="State"><input {...bind('state')} placeholder="Rajasthan" /></F>
        <F label="Districts (comma)"><input value={dist} onChange={(e) => setDist(e.target.value)} placeholder="Udaipur, Rajsamand" /></F>
        <F label={u.id ? 'New password (optional)' : 'Password (blank = auto)'}><input type="text" {...bind('password')} /></F>
        <F label="Login on devices"><select value={v.multiLogin ? 'y' : 'n'} onChange={(e) => setV({ ...v, multiLogin: e.target.value === 'y' })}><option value="n">One device at a time (other device logs out)</option><option value="y">Multiple devices together (laptops / phones)</option></select></F>
        {u.id && <F label="Status"><select value={v.active ? 'y' : 'n'} onChange={(e) => setV({ ...v, active: e.target.value === 'y' })}><option value="y">Active</option><option value="n">Disabled</option></select></F>}
      </div>
      <div className="row" style={{ marginTop: 12 }}><span className="sp" />{!temp && <button className="btn p" disabled={A.busy || !v.name || !v.email || !v.empId} onClick={save}>Save user</button>}{temp && <button className="btn" onClick={onClose}>Done</button>}</div>
    </Modal>
  );
}
