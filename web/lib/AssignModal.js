'use client';
import { useState, useEffect } from 'react';
import { api, useApi, getUser, STATUS } from '@/lib/api';
import { Table, Modal, F, useAsync } from '@/lib/ui';

/** PO fields (number, date, file, bill to / ship to) — Admin attaches the client's PO to branches as soon as it arrives (client 11 Dec). */
export function PoFields({ v, setV }) {
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="form">
      <F label="PO number"><input value={v.poNo} onChange={set('poNo')} placeholder="e.g. 4500012345" /></F>
      <F label="PO date"><input type="date" value={v.poDate} onChange={set('poDate')} /></F>
      <F label="PO file (PDF / image)"><input type="file" accept="application/pdf,image/*" onChange={(e) => setV({ ...v, file: (e.target.files && e.target.files[0]) || null })} /></F>
      <F label="Bill to (optional)"><input value={v.billTo} onChange={set('billTo')} placeholder="Company, address, GSTIN" /></F>
    </div>
  );
}
export const emptyPo = () => ({ poNo: '', poDate: '', billTo: '', file: null });
export const poFilled = (v) => !!(v.poNo.trim() || v.poDate || v.file || v.billTo.trim());
export async function savePo(branchIds, v) {
  const fd = new FormData();
  fd.append('branchIds', JSON.stringify(branchIds));
  if (v.poNo.trim()) fd.append('poNo', v.poNo.trim());
  if (v.poDate) fd.append('poDate', v.poDate);
  if (v.billTo.trim()) fd.append('billTo', v.billTo.trim());
  if (v.file) fd.append('file', v.file);
  return api('/branches/po', { method: 'POST', form: fd });
}

function Picker({ rows, sel, setSel }) {
  const ids = (rows || []).map((b) => b.id);
  const all = ids.length > 0 && ids.every((i) => sel.includes(i));
  return <input type="checkbox" title="Select all" checked={all} onChange={(x) => setSel(x.target.checked ? ids : [])} />;
}

export default function AssignModal({ engineers, onClose, preset, mode: mode0 }) {
  const isAdmin = (getUser() || {}).role === 'ADMIN';
  const [mode, setMode] = useState(mode0 || 'assign');
  const A = useAsync();
  return (
    <Modal title="Assign / transfer sites" onClose={onClose} wide>
      <div className="tabs" style={{ marginBottom: 10 }}>
        <button className={mode === 'assign' ? 'on' : ''} onClick={() => setMode('assign')}>➕ Assign new sites</button>
        <button className={mode === 'transfer' ? 'on' : ''} onClick={() => setMode('transfer')}>🔁 Transfer / withdraw an engineer's sites</button>
      </div>
      <A.Msg />
      {mode === 'assign' ? <Assign engineers={engineers} preset={preset} A={A} isAdmin={isAdmin} /> : <Transfer engineers={engineers} preset={preset} A={A} />}
    </Modal>
  );
}

function Assign({ engineers, preset, A, isAdmin }) {
  const [eng, setEng] = useState(preset || '');
  const [district, setDistrict] = useState('');
  const [show, setShow] = useState('mine'); // mine = this engineer's + unassigned (ticked = assigned) · free = unassigned only · all = incl. other engineers'
  const [sel, setSel] = useState([]);
  const [target, setTarget] = useState('');
  const [po, setPo] = useState(emptyPo());
  const [n, setN] = useState(0);
  const [stateSel, setStateSel] = useState(null); // null = engineer's own state, '' = all states
  const e = engineers.find((x) => String(x.id) === String(eng));
  const { data: states } = useApi('/states', []);
  const st = stateSel === null ? (e && e.state) || '' : stateSel;
  const filt = show === 'mine' ? `&forEngineer=${eng}` : show === 'free' ? '&unassigned=1' : '';
  const { data: branches } = useApi(e ? `/branches?${st ? 'state=' + encodeURIComponent(st) : ''}${filt}${district ? '&district=' + encodeURIComponent(district) : ''}` : null, [eng, district, show, st, n]);
  // sites already with this engineer start ticked; untick = withdraw, tick = assign
  const mineIds = (branches || []).filter((b) => String(b.engineerId) === String(eng)).map((b) => b.id);
  const key = mineIds.join(',');
  useEffect(() => { setSel(mineIds); }, [key, eng]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = sel.filter((i) => !mineIds.includes(i));
  const drop = mineIds.filter((i) => !sel.includes(i));
  const poOn = isAdmin && poFilled(po);
  const go = () => {
    if (drop.length && !window.confirm(`Withdraw ${drop.length} site(s) from ${e.name}? They become unassigned.\n\nWork already synced (drafts, photos) stays saved and moves with the site.`)) return;
    A.run(async () => {
      if (add.length) await api('/branches/assign', { method: 'POST', body: { engineerId: Number(eng), branchIds: add, targetDate: target || null } });
      if (drop.length) await api('/branches/unassign', { method: 'POST', body: { branchIds: drop } });
      if (poOn) await savePo(add.length ? add : sel, po);
      setPo(emptyPo()); setN(n + 1);
    }, [add.length && `${add.length} site(s) assigned to ${e.name}`, drop.length && `${drop.length} withdrawn`, poOn && 'PO attached'].filter(Boolean).join(' · '));
  };
  const label = [add.length && `Assign ${add.length}`, drop.length && `Withdraw ${drop.length}`, !add.length && !drop.length && poOn && `Attach PO to ${sel.length}`].filter(Boolean).join(' + ') || 'No changes';
  return (
    <>
      <div className="form">
        <F label="Engineer"><select value={eng} onChange={(x) => { setEng(x.target.value); setStateSel(null); setDistrict(''); }}><option value="">Select…</option>{engineers.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.state}</option>)}</select></F>
        <F label="State"><select value={st} onChange={(x) => { setStateSel(x.target.value); setDistrict(''); }}><option value="">All states</option>{st && !(states || []).some((s) => s.state === st) && <option value={st}>{st}</option>}{(states || []).map((s) => <option key={s.state} value={s.state}>{s.state} ({s.branches})</option>)}</select></F>
        <F label="District"><select value={district} onChange={(x) => setDistrict(x.target.value)}><option value="">All</option>{[...new Set((branches || []).map((b) => b.district).filter(Boolean))].map((d) => <option key={d}>{d}</option>)}</select></F>
        <F label="Show"><select value={show} onChange={(x) => setShow(x.target.value)}><option value="mine">Assigned to this engineer + unassigned</option><option value="free">Unassigned only</option><option value="all">All sites (incl. other engineers')</option></select></F>
        <F label="Target date"><input type="date" value={target} onChange={(x) => setTarget(x.target.value)} /></F>
      </div>
      {e && branches && <div className="small" style={{ marginTop: 8 }}>☑ ticked = assigned to <b>{e.name}</b> ({mineIds.length} now). Tick to assign, untick to withdraw.</div>}
      <div style={{ maxHeight: 320, overflowY: 'auto', marginTop: 8 }}>
        <Table rows={e ? branches : []} empty={e ? 'No sites here — pick another state or "All sites"' : 'Select an engineer'} cols={[
          { t: <Picker rows={e ? branches : []} sel={sel} setSel={setSel} />, r: (b) => <input type="checkbox" checked={sel.includes(b.id)} onChange={(x) => setSel(x.target.checked ? [...sel, b.id] : sel.filter((i) => i !== b.id))} /> },
          { t: 'Branch', r: (b) => `${b.name} · ${b.solId}` }, { t: 'District', k: 'district' }, { t: 'Vertical', k: 'vertical' }, { t: 'ATM', k: 'atmCount', num: 1 },
          { t: 'Assigned to', r: (b) => (String(b.engineerId) === String(eng) ? <span className="b green">✓ {e && e.name}</span> : b.engineerName || <span className="muted">unassigned</span>) },
          ...(isAdmin ? [{ t: 'PO', r: (b) => (b.poFile ? <span className="b green">✅ PO uploaded</span> : b.poNo ? <span className="b amber">PO {b.poNo}</span> : <span className="muted small">—</span>) }] : []),
        ]} />
      </div>
      {isAdmin && (
        <div style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
          <b className="small">📎 Purchase Order</b> <span className="muted small">— optional; attach now if the client's PO has come. Goes on the newly assigned sites (or all ticked sites if none are new). It flows to the billing sheet & Accounts; engineers don't see it.</span>
          <PoFields v={po} setV={setPo} />
        </div>
      )}
      <div className="row" style={{ marginTop: 12 }}><span className="muted small">{e ? `${sel.length} ticked` : ''}</span><span className="sp" /><button className={'btn ' + (drop.length && !add.length ? 'danger' : 'p')} disabled={!eng || A.busy || (!add.length && !drop.length && !poOn)} onClick={go}>{label}</button></div>
    </>
  );
}

function Transfer({ engineers, preset, A }) {
  const [from, setFrom] = useState(preset || '');
  const [to, setTo] = useState('');
  const [sel, setSel] = useState([]);
  const [n, setN] = useState(0);
  const f = engineers.find((x) => String(x.id) === String(from));
  const t = engineers.find((x) => String(x.id) === String(to));
  const { data: rows } = useApi(from ? `/branches?engineerId=${from}` : null, [from, n]);
  const go = () => {
    const what = t ? `Transfer ${sel.length} site(s) from ${f.name} to ${t.name}?` : `Withdraw ${sel.length} site(s) from ${f.name}? They become unassigned until you give them to someone.`;
    if (!window.confirm(what + '\n\nWork already synced (drafts, photos) stays saved and moves with the site.')) return;
    A.run(async () => {
      if (t) await api('/branches/assign', { method: 'POST', body: { engineerId: Number(to), branchIds: sel } });
      else await api('/branches/unassign', { method: 'POST', body: { branchIds: sel } });
      setSel([]); setN(n + 1);
    }, t ? `${sel.length} site(s) moved from ${f.name} to ${t.name}` : `${sel.length} site(s) withdrawn from ${f.name}`);
  };
  return (
    <>
      <div className="form">
        <F label="From engineer (current)"><select value={from} onChange={(x) => { setFrom(x.target.value); setSel([]); }}><option value="">Select…</option>{engineers.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.state}{u.sites != null ? ` · ${u.sites} sites` : ''}</option>)}</select></F>
        <F label="Give to"><select value={to} onChange={(x) => setTo(x.target.value)}><option value="">— Withdraw only (leave unassigned) —</option>{engineers.filter((u) => String(u.id) !== String(from)).map((u) => <option key={u.id} value={u.id}>{u.name} · {u.state}</option>)}</select></F>
      </div>
      <div style={{ maxHeight: 360, overflowY: 'auto', marginTop: 12 }}>
        <Table rows={f ? rows : []} empty={f ? `${f.name} has no sites assigned` : 'Select the engineer whose sites you want to move'} cols={[
          { t: <Picker rows={f ? rows : []} sel={sel} setSel={setSel} />, r: (b) => <input type="checkbox" checked={sel.includes(b.id)} onChange={(x) => setSel(x.target.checked ? [...sel, b.id] : sel.filter((i) => i !== b.id))} /> },
          { t: 'Branch', r: (b) => `${b.name} · ${b.solId}` }, { t: 'District', k: 'district' }, { t: 'State', k: 'state' },
          { t: 'Report', r: (b) => (b.reportStatus ? (STATUS[b.reportStatus] || [b.reportStatus])[0] : <span className="muted">Not started</span>) },
        ]} />
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <span className="muted small">{f && rows ? `${rows.length} site(s) with ${f.name}${sel.length ? ` · ${sel.length} selected` : ''}` : ''}</span><span className="sp" />
        <button className={'btn ' + (t ? 'p' : 'danger')} disabled={!sel.length || !f || A.busy} onClick={go}>{t ? `Transfer ${sel.length} site(s) to ${t.name}` : `Withdraw ${sel.length} site(s)`}</button>
      </div>
      <div className="muted small" style={{ marginTop: 6 }}>Tip: ask the engineer to tap <b>Sync now</b> in the app first if possible, so anything still only on their phone reaches the server.</div>
    </>
  );
}
