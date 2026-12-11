'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { api, useApi, download, fmtDate, getUser, inr, getToken, API } from '@/lib/api';
import { Page, Card, Table, StatusBadge, WorkBadge, Photo, Lightbox, Modal, F, useAsync, Badge } from '@/lib/ui';
import { allFields, gradientLabel } from '@/lib/engine/activity';

function fieldValue(f, v, computed) {
  if (f.type === 'formula') { const c = computed?.[f.key]; return c === undefined ? '—' : f.display === 'ratio' ? gradientLabel(c) : `${c}${f.unit ? ' ' + f.unit : ''}`; }
  if (v === undefined || v === null || v === '') return '—';
  if (f.type === 'yesno') return v === true || v === 'yes' ? 'Yes' : 'No';
  if (f.type === 'checklist') return (f.items || []).map((it, i) => `${it}: ${v[i]?.installed ? '✓' : v[i]?.required ? '✗' : 'n/a'}`).join(' · ');
  if (f.type === 'rows') return null;
  return `${v}${f.unit ? ' ' + f.unit : ''}`;
}

export default function ReportView() {
  const { id } = useParams();
  const me = getUser();
  const { data: r, reload, error } = useApi('/reports/' + id);
  const { data: master } = useApi('/activities');
  const { data: hist } = useApi('/reports/' + id + '/history');
  const canBill = (me && me.role) === 'ADMIN'; // billing is Admin-only (client, 6 Dec)
  const { data: bill } = useApi(canBill ? '/reports/' + id + '/billing' : null, [canBill]);
  const [open, setOpen] = useState(null);
  const [lb, setLb] = useState(null);
  const [dl, setDl] = useState(null);
  const [modal, setModal] = useState(null);
  const [remark, setRemark] = useState('');
  const [checks, setChecks] = useState({ qtyMatch: false, signPresent: false, idMatch: false });
  const A = useAsync();
  if (error) return <div className="alert">{error}</div>;
  if (!r || !master) return <div className="muted">Loading…</div>;
  const { report, branch, engineer, activities, photos, exceptions, consolidation: cons, validation } = r;
  const cfg = Object.fromEntries(master.activities.map((a) => [a.code, a]));
  const role = me.role;
  const canApprove = ['ADMIN', 'SUPERVISOR'].includes(role) && report.status === 'SUBMITTED';
  const canVerify = ['ADMIN', 'CENTRAL'].includes(role) && report.status === 'APPROVED';
  const canRevise = ['ADMIN', 'SUPERVISOR'].includes(role) && ['VERIFIED_LOCKED', 'BILLED'].includes(report.status);
  const pendingX = exceptions.filter((x) => x.decision === 'PENDING');
  const sheets = photos.filter((p) => p.kind === 'SIGNED_SHEET');
  const bm = report.bm || {};

  const act = (fn, msg) => A.run(async () => { await fn(); setModal(null); setRemark(''); await reload(); }, msg);

  return (
    <Page title={`${branch.name} · ${branch.solId}`} sub={`${report.reportNo} · Rev ${report.revision} · ${engineer.name} · submitted ${fmtDate(report.submittedAt, 1)}`}
      actions={<>
        <StatusBadge s={report.status} />
        <button className="btn" disabled={!!dl} onClick={() => { setDl('pdf'); A.run(() => download(`/reports/${id}/pdf`)).finally(() => setDl(null)); }}>{dl === 'pdf' ? 'Preparing…' : '⬇ PDF'}</button>
        <button className="btn" disabled={!!dl} onClick={() => { setDl('ppt'); A.run(() => download(`/reports/${id}/ppt`)).finally(() => setDl(null)); }}>{dl === 'ppt' ? 'Preparing…' : '⬇ PPT'}</button>
        <button className="btn" disabled={!!dl} onClick={() => { setDl('utilisation.pdf'); A.run(() => download(`/reports/${id}/utilisation.pdf`)).finally(() => setDl(null)); }}>{dl === 'utilisation.pdf' ? 'Preparing…' : '🖨 Utilisation sheet'}</button>
        {canBill && <button className="btn" disabled={!!dl} onClick={() => { setDl('billing.pdf'); A.run(() => download(`/reports/${id}/billing.pdf`)).finally(() => setDl(null)); }}>{dl === 'billing.pdf' ? 'Preparing…' : '₹ Billing sheet'}</button>}
      </>}>
      <A.Msg />
      {report.status === 'RETURNED' && <div className="alert">Returned: {report.verifierRemark || report.supervisorRemark}</div>}
      {report.lockedAt && <div className="alert ok">🔒 Verified & locked {fmtDate(report.lockedAt, 1)} by {r.verifiedByName} — {report.verifierRemark}. Changes need an authorised revision.</div>}

      {(canApprove || canVerify || canRevise) && (
        <Card title={canApprove ? 'Supervisor decision' : canVerify ? 'Central verification' : 'Authorised revision'}>
          {canApprove && (
            <div className="row">
              {pendingX.length > 0 && <span className="warn small">Decide {pendingX.length} exception request(s) below before approving.</span>}
              <span className="sp" />
              <button className="btn r" onClick={() => setModal('return')}>Return</button>
              <button className="btn g" disabled={pendingX.length > 0 || A.busy} onClick={() => setModal('approve')}>Approve</button>
            </div>
          )}
          {canVerify && (
            <div className="grid g2">
              <div>
                <h3>System sheet vs signed scan</h3>
                <Table cols={[{ t: 'Item', k: 'material' }, { t: 'System qty', r: (m) => `${m.total} ${m.uom}`, num: 1 }]} rows={cons.materials} keyField="material" />
                <div className="photos" style={{ marginTop: 10 }}>{sheets.map((p) => <Photo key={p.id} p={p} onOpen={setLb} />)}</div>
                {!sheets.length && <div className="alert">No signed sheet uploaded.</div>}
              </div>
              <div>
                <h3>Checks</h3>
                {[['qtyMatch', 'Quantities match signed sheet'], ['signPresent', 'BM signature + stamp on the signed sheet'], ['idMatch', 'Report ID / revision match']].map(([k, l]) => (
                  <label key={k} className="row" style={{ marginBottom: 8 }}><input type="checkbox" checked={checks[k]} onChange={(e) => setChecks({ ...checks, [k]: e.target.checked })} /> {l}</label>
                ))}
                <F label="Verifier remark *"><textarea value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Verified OK" /></F>
                <div className="row" style={{ marginTop: 10 }}>
                  <button className="btn r" disabled={!remark || A.busy} onClick={() => act(() => api(`/reports/${id}/return`, { method: 'POST', body: { remark } }), 'Returned with discrepancy')}>Discrepancy — return</button>
                  <span className="sp" />
                  <button className="btn g" disabled={!remark || !checks.qtyMatch || !checks.signPresent || !checks.idMatch || A.busy} onClick={() => act(() => api(`/reports/${id}/verify`, { method: 'POST', body: { ...checks, remark } }), 'Verified & locked')}>Verify & Lock 🔒</button>
                </div>
                <div className="small muted" style={{ marginTop: 6 }}>On verify → report + quantities locked; site usage posted to material ledger.</div>
              </div>
            </div>
          )}
          {canRevise && <div className="row"><span className="muted small">Locked quantities can only change through a new revision. A fresh BM acknowledgement will be required.</span><span className="sp" /><button className="btn" onClick={() => setModal('revise')}>＋ Authorised revision</button></div>}
        </Card>
      )}

      <div className="grid g2">
        {bill && (
          <Card title={`Billing sheet — ${inr(bill.total)} ${bill.final ? '(final)' : '(provisional until verified)'}`}>
            <Table cols={[{ t: 'Item', k: 'item' }, { t: 'Area', k: 'area' }, { t: 'UOM', k: 'uom' }, { t: 'Qty', k: 'qty' }, { t: 'Rate', r: (l) => inr(l.rate) }, { t: 'Amount', r: (l) => <b>{inr(l.amount)}</b> }]} rows={bill.lines} />
            <div className="row" style={{ marginTop: 8 }}><b>Total (excl. taxes): {inr(bill.total)}</b><span className="sp" />
              <button className="btn sm" onClick={() => download(`/reports/${id}/billing.xlsx`)}>⬇ Excel</button>
              <button className="btn sm" onClick={() => download(`/reports/${id}/billing.pdf`)}>⬇ PDF</button></div>
            {bill.missing.length > 0 && <div className="muted small" style={{ marginTop: 6 }}>No rate in Rate Master for: {bill.missing.join(', ')}</div>}
            <BillingInfo id={id} b={bill.billing} onSaved={() => A.setMsg({ ok: true, t: 'Billing details saved — they print on the billing sheet' })} />
          </Card>
        )}
        <Card title="Compliance flags">
          {validation.flags.length === 0 && <div className="muted small">No compliance flags.</div>}
          {validation.flags.map((f, i) => <div key={i} className="row small" style={{ marginBottom: 6 }}><Badge c="amber">⚑ Flag</Badge><b>{f.activityCode} {f.name}</b><span className="muted">{f.workArea === 'ATM' ? 'ATM' : 'Branch'}</span><span>{f.msg}</span></div>)}
          {report.status === 'DRAFT' || report.status === 'RETURNED' ? (
            <>
              <h3 style={{ marginTop: 12 }}>Final validation</h3>
              {validation.issues.map((f, i) => <div key={i} className="small err">! {f.activityCode} {f.name} {f.workArea !== 'ALL' ? `(${f.workArea})` : ''} — {f.msg}</div>)}
              {validation.ok && <div className="small ok">✓ Ready to submit</div>}
            </>
          ) : null}
        </Card>
        <Card title="Exception requests">
          {!exceptions.length && <div className="muted small">None.</div>}
          {exceptions.map((x) => (
            <div key={x.id} style={{ borderBottom: '1px solid var(--line)', padding: '6px 0' }}>
              <div className="row small"><b>{x.activityCode} {cfg[x.activityCode]?.name}</b><span className="muted">{x.workArea}</span><span className="sp" /><Badge c={x.decision === 'ALLOWED' ? 'green' : x.decision === 'REJECTED' ? 'red' : 'amber'}>{x.decision}</Badge></div>
              <div className="small">{x.reason}{x.installBy ? ` · install by ${fmtDate(x.installBy)}` : ''}</div>
              {x.remark && <div className="small muted">Supervisor: {x.remark}{x.followUpDate ? ` · follow-up ${fmtDate(x.followUpDate)}` : ''}</div>}
              {x.decision === 'PENDING' && ['ADMIN', 'SUPERVISOR'].includes(role) && <button className="btn sm" style={{ marginTop: 4 }} onClick={() => setModal({ x })}>Decide</button>}
            </div>
          ))}
        </Card>
      </div>

      <Card title="Activities" flush>
        <Table cols={[
          { t: '#', k: 'activityCode' }, { t: 'Activity', r: (a) => cfg[a.activityCode]?.name }, { t: 'Area', r: (a) => (a.workArea === 'ATM' ? 'ATM' : 'Branch') },
          { t: 'Status', r: (a) => <WorkBadge s={a.status} /> }, { t: 'Planned', num: 1, r: (a) => a.plannedQty ?? '—' },
          { t: 'Actual', num: 1, r: (a) => (cfg[a.activityCode]?.billable === false ? '—' : `${a.actualQty} ${a.uom}`) },
          { t: 'Flags', r: (a) => ((a.flags || []).length ? <span className="flag">⚑ {(a.flags || []).map((f) => f.msg).join('; ')}</span> : '') },
          { t: 'Photos', num: 1, r: (a) => photos.filter((p) => p.activityCode === a.activityCode && p.workArea === a.workArea).length },
        ]} rows={activities} onRow={(a) => setOpen(a)} />
      </Card>

      <div className="grid g2">
        <Card title="Material Utilisation & Actual Measurement" flush>
          <Table cols={[{ t: 'Item', k: 'item' }, { t: 'B/ATM', r: (l) => (l.workArea === 'ATM' ? 'ATM' : 'B') }, { t: 'UOM', k: 'uom' }, { t: 'Measure', k: 'measure' }, { t: 'Qty', k: 'qty', num: 1 }, { t: 'Status', k: 'exec' }, { t: 'Reason', r: (l) => l.reason || l.remarks }]} rows={cons.lines.filter((l) => l.billable)} keyField="key" />
        </Card>
        <Card title="Branch Manager verification">
          <Table cols={[{ t: 'Field', k: 'k' }, { t: 'Value', k: 'v' }]} keyField="k" rows={[
            { k: 'BM name', v: bm.name }, { k: 'Employee no.', v: bm.empNo }, { k: 'Mobile', v: bm.mobile }, { k: 'BM remarks', v: bm.remarks },
            { k: 'Overall site status', v: report.siteStatus }, { k: 'Remarks', v: report.remarks },
          ]} />
          <h3 style={{ marginTop: 12 }}>Signed sheets</h3>
          <div className="photos">{sheets.map((p) => <Photo key={p.id} p={p} onOpen={setLb} />)}</div>
          {!sheets.length && <div className="muted small">Not uploaded.</div>}
        </Card>
      </div>

      <Card title="Revision history & audit" flush>
        <Table cols={[{ t: 'Time', r: (l) => fmtDate(l.at, 1) }, { t: 'User', k: 'userName' }, { t: 'Action', k: 'action' }, { t: 'Record', k: 'recordId' }, { t: 'Before → After', r: (l) => <span className="small muted">{l.before ? JSON.stringify(l.before).slice(0, 80) : ''}{l.after ? ' → ' + JSON.stringify(l.after).slice(0, 80) : ''}</span> }]} rows={hist?.log} />
        {hist && hist.revisions.length > 1 && <div style={{ padding: 12 }} className="row small">Revisions: {hist.revisions.map((v) => <Link key={v.id} href={'/reports/' + v.id} className="b grey">{v.reportNo} · {v.status}</Link>)}</div>}
      </Card>

      {open && (() => {
        const c = cfg[open.activityCode] || {};
        const ph = photos.filter((p) => p.activityCode === open.activityCode && p.workArea === open.workArea);
        return (
          <Modal wide title={`${open.activityCode} · ${c.name} — ${open.workArea === 'ATM' ? 'ATM' : 'Branch'}`} onClose={() => setOpen(null)}>
            <div className="row" style={{ marginBottom: 10 }}><WorkBadge s={open.status} />{open.reason && <span className="small">Reason: {open.reason}</span>}{open.remarks && <span className="small muted">Remarks: {open.remarks}</span>}<span className="sp" />{c.billable !== false && <b>{open.actualQty} {open.uom}</b>}</div>
            {(c.sections || []).map((s) => (
              <div key={s.title} style={{ marginBottom: 10 }}>
                <h3>{s.title}</h3>
                <table className="t"><tbody>
                  {s.fields.map((f) => {
                    const v = (open.values || {})[f.key];
                    if (f.type === 'rows') return (
                      <tr key={f.key}><td>{f.label}</td><td>{Array.isArray(v) && v.length ? v.map((row, i) => <div key={i} className="small">{(f.rowFields || []).map((rf) => `${rf.label}: ${rf.type === 'yesno' ? (row[rf.key] ? 'Yes' : 'No') : row[rf.key] ?? '—'}`).join(' · ')}</div>) : '—'}</td></tr>
                    );
                    return <tr key={f.key}><td style={{ width: '40%' }}>{f.label}</td><td>{fieldValue(f, v, open.computed)}</td></tr>;
                  })}
                </tbody></table>
              </div>
            ))}
            {(open.flags || []).map((f, i) => <div key={i} className="flag small">⚑ {f.msg}</div>)}
            <h3 style={{ marginTop: 10 }}>GPS photos</h3>
            <div className="photos">{ph.map((p) => <Photo key={p.id} p={{ ...p, label: (c.photos || []).find((x) => x.key === p.photoKey)?.label || p.photoKey }} onOpen={setLb} />)}</div>
          </Modal>
        );
      })()}

      {modal === 'approve' && <Modal title="Approve report" onClose={() => setModal(null)}><F label="Remark (optional)"><textarea value={remark} onChange={(e) => setRemark(e.target.value)} /></F><div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn g" disabled={A.busy} onClick={() => act(() => api(`/reports/${id}/approve`, { method: 'POST', body: { remark } }), 'Approved — sent to Central Team')}>Approve</button></div></Modal>}
      {modal === 'return' && <Modal title="Return to engineer" onClose={() => setModal(null)}><F label="What needs correction? *"><textarea value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="e.g. Ramp gradient 1:9 recheck" /></F><div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn r" disabled={!remark || A.busy} onClick={() => act(() => api(`/reports/${id}/return`, { method: 'POST', body: { remark } }), 'Returned')}>Return</button></div></Modal>}
      {modal === 'revise' && <Modal title="Authorised revision" onClose={() => setModal(null)}><div className="alert info">Creates Rev {report.revision + 1} as Draft for the engineer. Old version is kept. Fresh BM acknowledgement and signed sheets are required. Billing will only pick up the change in quantity.</div><F label="Reason *"><textarea value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Exception closed — installed" /></F><div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" disabled={!remark || A.busy} onClick={() => A.run(async () => { const n = await api(`/reports/${id}/revise`, { method: 'POST', body: { reason: remark } }); window.location.href = '/reports/' + n.id; })}>Create revision</button></div></Modal>}
      {modal && modal.x && <ExceptionModal x={modal.x} name={cfg[modal.x.activityCode]?.name} onClose={() => setModal(null)} onDone={async () => { setModal(null); await reload(); }} />}
      <Lightbox p={lb} onClose={() => setLb(null)} />
    </Page>
  );
}

function ExceptionModal({ x, name, onClose, onDone }) {
  const [decision, setDecision] = useState('ALLOWED');
  const [remark, setRemark] = useState('');
  const [followUpDate, setFollow] = useState(x.installBy || '');
  const A = useAsync();
  return (
    <Modal title={`Exception · ${x.activityCode} ${name || ''}`} onClose={onClose}>
      <A.Msg />
      <div className="small" style={{ marginBottom: 10 }}>Engineer: {x.reason}</div>
      <div className="form">
        <F label="Decision"><select value={decision} onChange={(e) => setDecision(e.target.value)}><option value="ALLOWED">Allow</option><option value="REJECTED">Reject</option></select></F>
        {decision === 'ALLOWED' && <F label="Follow-up visit"><input type="date" value={followUpDate} onChange={(e) => setFollow(e.target.value)} /></F>}
      </div>
      <F label="Supervisor remark *"><textarea value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Allowed — bill only executed qty, revisit 05 Dec" /></F>
      <div className="small muted">Allowed → executed qty for this item stays 0 in billing until revision; follow-up visit is auto-scheduled.</div>
      <div className="row" style={{ marginTop: 10 }}><span className="sp" /><button className="btn p" disabled={!remark || A.busy} onClick={() => A.run(async () => { await api(`/exceptions/${x.id}/decide`, { method: 'POST', body: { decision, remark, followUpDate: followUpDate || null } }); await onDone(); })}>Save decision</button></div>
    </Modal>
  );
}

/** PO number / date and Bill-to / Ship-to for this report — printed on its billing sheet (Admin, 8 Dec) */
function BillingInfo({ id, b, onSaved }) {
  const [v, setV] = useState({ poNo: b.poNo || '', poDate: b.poDate ? String(b.poDate).slice(0, 10) : '', billTo: b.billTo || '', shipTo: b.shipTo || '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const [po, setPo] = useState(b.poDoc || null); const [upl, setUpl] = useState(false);
  const attach = async (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    setUpl(true); setErr(null);
    try {
      const fd = new FormData(); fd.append('file', f);
      const r = await fetch(`${API}/reports/${id}/po-doc`, { method: 'POST', headers: { Authorization: 'Bearer ' + getToken() }, body: fd });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Upload failed'); setPo(j.name); onSaved && onSaved();
    } catch (x) { setErr(x.message); } finally { setUpl(false); e.target.value = ''; }
  };
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async () => { setBusy(true); setErr(null); try { await api(`/reports/${id}/billing-info`, { method: 'PUT', body: v }); onSaved && onSaved(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <div style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
      <b className="small">PO & billing details</b>
      {err && <div className="alert">{err}</div>}
      <div className="grid g2" style={{ marginTop: 6 }}>
        <F label="PO number"><input value={v.poNo} onChange={set('poNo')} placeholder="e.g. PO-EQ-2026-114" /></F>
        <F label="PO date"><input type="date" value={v.poDate} onChange={set('poDate')} /></F>
        <F label="Bill to"><textarea rows={3} value={v.billTo} onChange={set('billTo')} placeholder="Company name, address, GSTIN" /></F>
        <F label="Ship to"><textarea rows={3} value={v.shipTo} onChange={set('shipTo')} placeholder={b.shipDefault || 'Branch address'} /></F>
      </div>
      <div className="row"><span className="muted small">Ship to blank = branch address.</span><span className="sp" /><button className="btn p sm" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save billing details'}</button></div>
      <div className="row" style={{ marginTop: 10 }}>
        <b className="small">PO document</b>
        <span className="muted small">{po ? '✓ ' + po + (b.poFrom === 'branch' ? ' (attached to the branch at assignment)' : '') : 'not attached'}</span><span className="sp" />
        {po && <button className="btn sm" onClick={() => window.open(`${API}/reports/${id}/po-doc?inline=1&token=${encodeURIComponent(getToken() || '')}`, '_blank', 'noopener')}>View PO</button>}
        <label className="btn sm">{upl ? 'Uploading…' : po ? 'Replace PO' : '📎 Attach PO (PDF / image)'}<input type="file" accept="application/pdf,image/*" hidden onChange={attach} disabled={upl} /></label>
      </div>
    </div>
  );
}
