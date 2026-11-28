'use client';
import { useState } from 'react';
import { STATUS, photoUrl } from './api';

export function Badge({ children, c = 'grey' }) { return <span className={'b ' + c}>{children}</span>; }
export function StatusBadge({ s }) { const [l, c] = STATUS[s] || [s || '—', 'grey']; return <Badge c={c}>{l}</Badge>; }

const WS = { COMPLETED: 'green', WIP: 'amber', NOT_STARTED: 'grey', EXISTING: 'blue', NOT_FEASIBLE: 'red', NOT_APPLICABLE: 'grey' };
const WL = { COMPLETED: 'Completed', WIP: 'WIP', NOT_STARTED: 'Not Started', EXISTING: 'Existing', NOT_FEASIBLE: 'Not Feasible', NOT_APPLICABLE: 'Not Applicable' };
export function WorkBadge({ s }) { return <Badge c={WS[s] || 'grey'}>{WL[s] || s}</Badge>; }

export function Kpi({ l, v, s, c }) {
  return <div className="kpi"><div className="l">{l}</div><div className="v" style={c ? { color: `var(--${c})` } : null}>{v ?? '—'}</div>{s ? <div className="s">{s}</div> : null}</div>;
}

export function Card({ title, actions, children, flush }) {
  return (
    <div className={'card' + (flush ? ' flush' : '')}>
      {(title || actions) && <div className="hd"><h2 style={{ margin: 0 }}>{title}</h2><div className="row">{actions}</div></div>}
      {children}
    </div>
  );
}

export function Page({ title, sub, actions, children }) {
  return (
    <>
      <div className="top"><div><h1>{title}</h1>{sub ? <div className="sub">{sub}</div> : null}</div><div className="row">{actions}</div></div>
      {children}
    </>
  );
}

export function Table({ cols, rows, empty = 'No records', onRow, keyField = 'id' }) {
  return (
    <div className="tw">
      <table className="t">
        <thead><tr>{cols.map((c) => <th key={c.k || c.t} className={c.num ? 'num' : ''}>{c.t}</th>)}</tr></thead>
        <tbody>
          {(!rows || !rows.length) && <tr><td colSpan={cols.length} className="empty">{rows ? empty : 'Loading…'}</td></tr>}
          {(rows || []).map((r, i) => (
            <tr key={r[keyField] ?? i} onClick={onRow ? () => onRow(r) : undefined} style={onRow ? { cursor: 'pointer' } : null}>
              {cols.map((c) => <td key={c.k || c.t} className={c.num ? 'num' : ''}>{c.r ? c.r(r) : r[c.k] ?? '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Modal({ title, onClose, children, wide }) {
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'modal' + (wide ? ' wide' : '')}>
        <div className="hd"><h2 style={{ margin: 0 }}>{title}</h2><button className="btn sm" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

export function F({ label, children, span }) { return <label className="f" style={span ? { gridColumn: `span ${span}` } : null}>{label}{children}</label>; }

export function Bar({ pct, c }) { return <div className="bar"><i style={{ width: Math.min(100, Math.max(0, pct || 0)) + '%', background: c ? `var(--${c})` : undefined }} /></div>; }

export function Photo({ p, onOpen }) {
  return (
    <div className="ph" onClick={() => onOpen && onOpen(p)}>
      {p.mime === 'application/pdf' ? <div style={{ aspectRatio: '4/3', display: 'grid', placeItems: 'center', fontSize: 30 }}>📄</div> : <img src={photoUrl(p.id, 400)} alt={p.label || ''} loading="lazy" />}
      <div className="c">{[p.stage, p.label || p.photoKey].filter(Boolean).join(' · ')}</div>
    </div>
  );
}

export function Lightbox({ p, onClose }) {
  if (!p) return null;
  return (
    <div className="modal-bg" onClick={onClose} style={{ alignItems: 'center' }}>
      {p.mime === 'application/pdf' ? <a className="btn p" href={photoUrl(p.id)} target="_blank" rel="noreferrer">Open PDF</a>
        : <img src={photoUrl(p.id)} alt="" style={{ maxWidth: '94vw', maxHeight: '90vh', borderRadius: 8 }} />}
    </div>
  );
}

/** Small helper for forms: [state, bind(key)] */
export function useForm(init) {
  const [v, setV] = useState(init);
  const bind = (k, opt = {}) => ({
    value: v[k] ?? '',
    onChange: (e) => setV((o) => ({ ...o, [k]: opt.num ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value })),
  });
  return [v, setV, bind];
}

export function useAsync() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const run = async (fn, okMsg) => {
    setBusy(true); setMsg(null);
    try { const r = await fn(); if (okMsg) setMsg({ ok: true, t: okMsg }); return r; } catch (e) { setMsg({ ok: false, t: e.message, data: e.data }); return undefined; } finally { setBusy(false); }
  };
  const Msg = () => (msg ? <div className={'alert' + (msg.ok ? ' ok' : '')}>{msg.t}</div> : null);
  return { busy, msg, setMsg, run, Msg };
}
