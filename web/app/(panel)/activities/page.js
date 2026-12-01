'use client';
import { useEffect, useMemo, useState } from 'react';
import { api, useApi, fmtDate } from '@/lib/api';
import { Page, Card, F, useAsync, Badge } from '@/lib/ui';
import { compute, allFields, gradientLabel } from '@/lib/engine/activity';
import { check } from '@/lib/engine/expr';

const TYPES = ['number', 'yesno', 'select', 'multiselect', 'text', 'formula', 'rows', 'checklist'];
const LIMIT_LABELS = { gradient: 'Ramp gradient 1:x (min)', hr_dia: 'Handrail Ø mm', hr_h_min: 'Handrail height min mm', hr_h_max: 'Handrail height max mm', lux_min: 'Lux min', lux_max: 'Lux max', wc_width: 'Wheelchair width mm', wc_length: 'Wheelchair length mm', gps_distance: 'GPS distance max m' };

export default function ActivityMaster() {
  const { data, reload } = useApi('/activities');
  const [code, setCode] = useState('01');
  const [cfg, setCfg] = useState(null);
  const [tab, setTab] = useState('fields');
  const [limits, setLimits] = useState(null);
  const { data: versions, reload: rv } = useApi('/activities/' + code + '/versions', [code]);
  const A = useAsync();
  useEffect(() => { if (data) { setCfg(JSON.parse(JSON.stringify(data.activities.find((a) => a.code === code)))); setLimits(data.limits); } }, [data, code]);
  if (!data || !cfg) return <div className="muted">Loading…</div>;
  const up = (patch) => setCfg({ ...cfg, ...patch });
  const upSec = (si, fi, patch) => { const s = JSON.parse(JSON.stringify(cfg.sections)); if (fi === null) s[si] = { ...s[si], ...patch }; else s[si].fields[fi] = { ...s[si].fields[fi], ...patch }; up({ sections: s }); };
  const save = () => A.run(async () => { await api('/activities/' + code, { method: 'PUT', body: cfg }); await reload(); await rv(); }, 'Saved as new version — reports already started keep their old formula');
  return (
    <Page title={`Activity Master · ${cfg.code} ${cfg.name}`} sub="22 modules · versioned — old reports keep old formula · configure fields, units, formulas, limits, photos and reasons without code"
      actions={<><select value={code} onChange={(e) => setCode(e.target.value)}>{data.activities.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select><Badge c="blue">v{cfg.version}</Badge><button className="btn p" disabled={A.busy} onClick={save}>Save new version</button></>}>
      <A.Msg />
      <Card title="General">
        <div className="form">
          <F label="Name"><input value={cfg.name} onChange={(e) => up({ name: e.target.value })} /></F>
          <F label="Short name"><input value={cfg.short || ''} onChange={(e) => up({ short: e.target.value })} /></F>
          <F label="UOM"><input value={cfg.uom} onChange={(e) => up({ uom: e.target.value })} /></F>
          <F label="Applies to"><select value={cfg.appliesTo.join('+')} onChange={(e) => up({ appliesTo: e.target.value.split('+') })}><option value="BRANCH+ATM">Branch & ATM</option><option value="BRANCH">Branch only</option><option value="ATM">ATM only</option></select></F>
          <F label="Billable"><select value={cfg.billable === false ? 'n' : 'y'} onChange={(e) => up({ billable: e.target.value === 'y' })}><option value="y">Yes</option><option value="n">No (reading only)</option></select></F>
          <F label="Material group"><input value={cfg.group || ''} onChange={(e) => up({ group: e.target.value || null })} /></F>
          <F label="BOQ code"><input value={cfg.boqCode || ''} onChange={(e) => up({ boqCode: e.target.value })} /></F>
          <F label="Active"><select value={cfg.active === false ? 'n' : 'y'} onChange={(e) => up({ active: e.target.value === 'y' })}><option value="y">Active</option><option value="n">Disabled</option></select></F>
        </div>
        <div className="form" style={{ marginTop: 10 }}>
          <F label="Installed quantity formula" span={2}><input value={cfg.qtyExpr || ''} onChange={(e) => up({ qtyExpr: e.target.value })} placeholder="e.g. area — blank = engineer enters actual qty" /><ExprErr e={cfg.qtyExpr} /></F>
          <F label="Measurement summary (utilisation sheet)" span={2}><input value={cfg.measure || ''} onChange={(e) => up({ measure: e.target.value })} placeholder="{run_ft}×{width_ft} ft" /></F>
        </div>
      </Card>
      <div className="tabs">{[['fields', 'Fields & formulas'], ['checks', 'Compliance checks'], ['photos', 'Required GPS photos'], ['reasons', 'NA / non-feasibility reasons'], ['test', 'Test formulas'], ['limits', 'Compliance limits'], ['versions', 'Versions']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>

      {tab === 'fields' && cfg.sections.map((s, si) => (
        <Card key={si} title={<input value={s.title} onChange={(e) => upSec(si, null, { title: e.target.value })} style={{ fontWeight: 600, width: 360 }} />} actions={<button className="btn sm" onClick={() => upSec(si, null, { fields: [...s.fields, { key: 'new_field', label: 'New field', type: 'number' }] })}>＋ Field</button>}>
          <div className="tw"><table className="t">
            <thead><tr><th>Key</th><th>Label</th><th>Type</th><th>Unit</th><th>Req.</th><th>Formula / options / row formula</th><th /></tr></thead>
            <tbody>{s.fields.map((f, fi) => (
              <tr key={fi}>
                <td><input value={f.key} onChange={(e) => upSec(si, fi, { key: e.target.value.replace(/[^a-z0-9_]/gi, '_') })} style={{ width: 110 }} /></td>
                <td><input value={f.label} onChange={(e) => upSec(si, fi, { label: e.target.value })} style={{ width: 210 }} /></td>
                <td><select value={f.type} onChange={(e) => upSec(si, fi, { type: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></td>
                <td><input value={f.unit || ''} onChange={(e) => upSec(si, fi, { unit: e.target.value })} style={{ width: 60 }} /></td>
                <td><input type="checkbox" checked={!!f.required} onChange={(e) => upSec(si, fi, { required: e.target.checked })} disabled={f.type === 'formula'} /></td>
                <td>
                  {f.type === 'formula' && <><input value={f.expr || ''} onChange={(e) => upSec(si, fi, { expr: e.target.value })} style={{ width: 300 }} /><ExprErr e={f.expr} /></>}
                  {(f.type === 'select' || f.type === 'multiselect') && <input value={(f.options || []).join(', ')} onChange={(e) => upSec(si, fi, { options: e.target.value.split(',').map((x) => x.trim()) })} style={{ width: 300 }} placeholder="Option A, Option B" />}
                  {f.type === 'checklist' && <input value={(f.items || []).join(', ')} onChange={(e) => upSec(si, fi, { items: e.target.value.split(',').map((x) => x.trim()) })} style={{ width: 300 }} />}
                  {f.type === 'rows' && <div className="small"><input value={f.rowExpr || ''} onChange={(e) => upSec(si, fi, { rowExpr: e.target.value })} style={{ width: 300 }} placeholder="row formula e.g. length * width" /><ExprErr e={f.rowExpr} /><div className="muted">Row fields: {(f.rowFields || []).map((r) => `${r.key}(${r.type})`).join(', ')} · totals as <code>{f.key}_total</code>, <code>{f.key}_count</code></div></div>}
                </td>
                <td><button className="btn sm r" onClick={() => upSec(si, null, { fields: s.fields.filter((_, i) => i !== fi) })}>✕</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        </Card>
      ))}
      {tab === 'fields' && <div className="small muted">Formula functions: <code>if(c,a,b)</code> <code>min</code> <code>max</code> <code>round(x,d)</code> <code>abs</code>. Yes/No fields are 1/0. Select options are <code>key__option_name</code>. Limits are <code>lim_gradient</code>, <code>lim_lux_min</code> …</div>}

      {tab === 'checks' && (
        <Card actions={<button className="btn sm" onClick={() => up({ checks: [...(cfg.checks || []), { key: 'new', label: 'New check', expr: '', level: 'flag', message: '' }] })}>＋ Check</button>}>
          <table className="t"><thead><tr><th>Label</th><th>Pass when</th><th>Only if</th><th>Level</th><th>Message when failing</th><th /></tr></thead>
            <tbody>{(cfg.checks || []).map((c, i) => {
              const set = (p) => { const x = [...cfg.checks]; x[i] = { ...c, ...p }; up({ checks: x }); };
              return (<tr key={i}>
                <td><input value={c.label} onChange={(e) => set({ label: e.target.value, key: c.key || e.target.value })} /></td>
                <td><input value={c.expr} onChange={(e) => set({ expr: e.target.value })} style={{ width: 240 }} /><ExprErr e={c.expr} /></td>
                <td><input value={c.when || ''} onChange={(e) => set({ when: e.target.value })} style={{ width: 120 }} /></td>
                <td><select value={c.level} onChange={(e) => set({ level: e.target.value })}><option value="flag">Flag (review)</option><option value="error">Block completion</option></select></td>
                <td><input value={c.message} onChange={(e) => set({ message: e.target.value })} style={{ width: 260 }} /></td>
                <td><button className="btn sm r" onClick={() => up({ checks: cfg.checks.filter((_, j) => j !== i) })}>✕</button></td>
              </tr>);
            })}</tbody></table>
        </Card>
      )}

      {tab === 'photos' && (
        <Card actions={<button className="btn sm" onClick={() => up({ photos: [...cfg.photos, { key: 'p' + (cfg.photos.length + 1), label: 'New photo', stage: 'POST', required: true }] })}>＋ Photo</button>}>
          <table className="t"><thead><tr><th>#</th><th>Key</th><th>Photo</th><th>Stage</th><th>Required</th><th /></tr></thead>
            <tbody>{cfg.photos.map((p, i) => {
              const set = (x) => { const a = [...cfg.photos]; a[i] = { ...p, ...x }; up({ photos: a }); };
              return (<tr key={i}><td>{i + 1}</td><td><input value={p.key} onChange={(e) => set({ key: e.target.value })} style={{ width: 70 }} /></td><td><input value={p.label} onChange={(e) => set({ label: e.target.value })} style={{ width: 320 }} /></td>
                <td><select value={p.stage} onChange={(e) => set({ stage: e.target.value })}><option value="PRE">Before</option><option value="WIP">WIP</option><option value="POST">After</option></select></td>
                <td><input type="checkbox" checked={p.required !== false} onChange={(e) => set({ required: e.target.checked })} /></td>
                <td><button className="btn sm r" onClick={() => up({ photos: cfg.photos.filter((_, j) => j !== i) })}>✕</button></td></tr>);
            })}</tbody></table>
        </Card>
      )}

      {tab === 'reasons' && (
        <div className="grid g3">
          {[['notFeasibleReasons', 'Non-feasibility reasons'], ['naReasons', 'Not applicable reasons'], ['existingReasons', 'Existing item reasons']].map(([k, l]) => (
            <Card key={k} title={l}><textarea style={{ width: '100%', minHeight: 180 }} value={(cfg[k] || []).join('\n')} onChange={(e) => up({ [k]: e.target.value.split('\n') })} /><div className="small muted">One per line</div></Card>
          ))}
        </div>
      )}

      {tab === 'test' && <Tester cfg={cfg} limits={limits} />}

      {tab === 'limits' && limits && (
        <Card title="Compliance limits (apply to all activities)">
          <div className="form">{Object.keys(LIMIT_LABELS).map((k) => <F key={k} label={LIMIT_LABELS[k]}><input type="number" value={limits[k]} onChange={(e) => setLimits({ ...limits, [k]: e.target.value })} /></F>)}</div>
          <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" disabled={A.busy} onClick={() => A.run(async () => { setLimits(await api('/settings/limits', { method: 'PUT', body: limits })); }, 'Limits saved')}>Save limits</button></div>
        </Card>
      )}

      {tab === 'versions' && <Card>{(versions || []).map((v) => <div key={v.id} className="row small" style={{ marginBottom: 4 }}><Badge c="blue">v{v.version}</Badge>{v.name}<span className="muted">{fmtDate(v.createdAt, 1)}</span></div>)}</Card>}
    </Page>
  );
}

function ExprErr({ e }) { if (!e) return null; const m = check(e); return m ? <div className="err small">{m}</div> : null; }

function Tester({ cfg, limits }) {
  const [vals, setVals] = useState({});
  const [status, setStatus] = useState('COMPLETED');
  const res = useMemo(() => { try { return compute(cfg, { status, values: vals }, limits); } catch (e) { return { error: e.message }; } }, [cfg, vals, status, limits]);
  const inputs = allFields(cfg).filter((f) => ['number', 'yesno', 'select'].includes(f.type));
  return (
    <Card title="Try the formulas with sample values">
      <div className="form">
        <F label="Status"><select value={status} onChange={(e) => setStatus(e.target.value)}>{['COMPLETED', 'WIP', 'NOT_APPLICABLE'].map((s) => <option key={s}>{s}</option>)}</select></F>
        {inputs.map((f) => (
          <F key={f.key} label={f.label + (f.unit ? ` (${f.unit})` : '')}>
            {f.type === 'number' && <input type="number" value={vals[f.key] ?? ''} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />}
            {f.type === 'yesno' && <select value={vals[f.key] ? 'y' : 'n'} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value === 'y' })}><option value="n">No</option><option value="y">Yes</option></select>}
            {f.type === 'select' && <select value={vals[f.key] || ''} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}><option value="" />{(f.options || []).map((o) => <option key={o}>{o}</option>)}</select>}
          </F>
        ))}
      </div>
      {res.error ? <div className="alert">{res.error}</div> : (
        <div style={{ marginTop: 12 }}>
          {Object.entries(res.computed).map(([k, v]) => { const f = allFields(cfg).find((x) => x.key === k); return <div key={k} className="small">{f ? f.label : k}: <b>{f && f.display === 'ratio' ? gradientLabel(v) : v}</b></div>; })}
          <div style={{ marginTop: 6 }}>Installed quantity: <b>{res.qty} {cfg.uom}</b></div>
          {res.checks.filter((c) => c.relevant).map((c) => <div key={c.key} className={'small ' + (c.pass ? 'ok' : 'flag')}>{c.pass ? '✓' : '⚑'} {c.pass ? c.label : c.message}</div>)}
        </div>
      )}
    </Card>
  );
}
