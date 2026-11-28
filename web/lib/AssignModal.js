'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { Table, Modal, F, useAsync } from '@/lib/ui';

export default function AssignModal({ engineers, onClose, preset }) {
  const [eng, setEng] = useState(preset || '');
  const [district, setDistrict] = useState('');
  const [transfer, setTransfer] = useState(false);
  const [sel, setSel] = useState([]);
  const [target, setTarget] = useState('');
  const e = engineers.find((x) => String(x.id) === String(eng));
  const { data: branches } = useApi(e ? `/branches?state=${encodeURIComponent(e.state || '')}${transfer ? '' : '&unassigned=1'}${district ? '&district=' + encodeURIComponent(district) : ''}` : null, [eng, district, transfer]);
  const A = useAsync();
  const districts = [...new Set((branches || []).map((b) => b.district).filter(Boolean))];
  return (
    <Modal title="Assign / transfer sites" onClose={onClose} wide>
      <A.Msg />
      <div className="form">
        <F label="Engineer"><select value={eng} onChange={(x) => { setEng(x.target.value); setSel([]); }}><option value="">Select…</option>{engineers.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.state}</option>)}</select></F>
        <F label="District"><select value={district} onChange={(x) => setDistrict(x.target.value)}><option value="">All</option>{districts.map((d) => <option key={d}>{d}</option>)}</select></F>
        <F label="Transfer from another engineer?"><select value={transfer ? 'y' : 'n'} onChange={(x) => setTransfer(x.target.value === 'y')}><option value="n">No — unassigned only</option><option value="y">Yes — show all</option></select></F>
        <F label="Target date"><input type="date" value={target} onChange={(x) => setTarget(x.target.value)} /></F>
      </div>
      <div style={{ maxHeight: 360, overflowY: 'auto', marginTop: 12 }}>
        <Table rows={e ? branches : []} empty={e ? 'No branches' : 'Select an engineer'} cols={[
          { t: '', r: (b) => <input type="checkbox" checked={sel.includes(b.id)} onChange={(x) => setSel(x.target.checked ? [...sel, b.id] : sel.filter((i) => i !== b.id))} /> },
          { t: 'Branch', r: (b) => `${b.name} · ${b.solId}` }, { t: 'District', k: 'district' }, { t: 'Vertical', k: 'vertical' }, { t: 'ATM', k: 'atmCount', num: 1 }, { t: 'Current engineer', r: (b) => b.engineerName || '—' },
        ]} />
      </div>
      <div className="row" style={{ marginTop: 12 }}><span className="sp" /><button className="btn p" disabled={!sel.length || A.busy} onClick={() => A.run(async () => { await api('/branches/assign', { method: 'POST', body: { engineerId: Number(eng), branchIds: sel, targetDate: target || null } }); setSel([]); }, `Assigned ${sel.length} site(s)`)}>Assign {sel.length} site(s)</button></div>
    </Modal>
  );
}
