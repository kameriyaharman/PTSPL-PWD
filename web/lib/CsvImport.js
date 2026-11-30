'use client';
import { useState } from 'react';
import { api, download } from './api';
import { Modal, Kpi, useAsync } from './ui';

const HELP = {
  users: 'Columns: Employee ID, Name, Email, Mobile, Role (ADMIN / SUPERVISOR / CENTRAL / FINANCE / ENGINEER), State, Districts (separate with ;), Password (blank = auto). Supervisors need a state.',
  rates: 'Columns: BOQ Code, Item, Activity Code (01–15), UOM, PO No, Rate, Effective From (YYYY-MM-DD).',
  materials: 'Columns: Name, Code, UOM, Group. Group is only for materials that come from activity quantities (Ramp, SS 304 Handrail …) — leave blank for raw stock items.',
  stock: 'Columns: Date (YYYY-MM-DD), Material (exact name), Type (INWARD / ISSUE / RETURN), Qty, Store, Issued To Emp ID (for ISSUE / RETURN), Ref. Import Materials first.',
  boq: 'Columns: SOL ID, then one column per activity and work area — e.g. “01 Ramp (Branch)”, “01 Ramp (ATM)”. Blank cell = leave as is, 0 = planned zero. Updates planned qty of existing branches. OPTIONAL — if you leave it blank, the engineer enters planned qty in the app (your import later overrides it).',
  branchupdate: 'Columns: SOL ID, ATM IDs (separate with ;), Lat, Lng, Engineer Emp ID, Target Date (YYYY-MM-DD). Only filled cells are changed; blank cells keep the current value. ALL OPTIONAL — the engineer can take the branch (Assign to me), enter ATM IDs and save the branch GPS from the app.',
  vendors: 'Columns: Name, Service, Mobile, Email, GSTIN (15 characters), Address, Status.',
  schedules: 'Columns: Date (YYYY-MM-DD), SOL ID, Engineer Emp ID (blank = branch engineer), Priority (High / Medium / Low), Objective. Import branches and users first.',
};

/** Generic CSV / Excel import with sample download, preview and commit. */
export default function CsvImport({ kind, title, onClose, onDone }) {
  const [file, setFile] = useState(null);
  const [pv, setPv] = useState(null);
  const [res, setRes] = useState(null);
  const A = useAsync();
  const fd = () => { const f = new FormData(); f.append('file', file); return f; };
  const csv = (rows, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = name; a.click();
  };
  return (
    <Modal title={title} onClose={onClose}>
      <A.Msg />
      <div className="small muted" style={{ marginBottom: 10 }}>{HELP[kind]}</div>
      <div className="row" style={{ marginBottom: 10 }}>
        <button className="btn" onClick={() => A.run(() => download(`/import/${kind}/sample`))}>⬇ Sample CSV</button>
        <input type="file" accept=".csv,.xlsx" onChange={(e) => { setFile(e.target.files[0]); setPv(null); setRes(null); }} />
        <span className="sp" />
        <button className="btn" disabled={!file || A.busy} onClick={() => A.run(async () => setPv(await api(`/import/${kind}/preview`, { method: 'POST', form: fd() })))}>Preview</button>
      </div>
      {pv && !res && (
        <>
          <div className="kpis"><Kpi l="Rows in file" v={pv.total} /><Kpi l="Valid — will import" v={pv.validCount} c="green" /><Kpi l="Rejected" v={pv.rejected.length} c={pv.rejected.length ? 'red' : null} /></div>
          {pv.rejected.length > 0 && <div className="alert">{pv.rejected.slice(0, 6).map((r) => <div key={r.row}>Row {r.row} {r.key}: {r.errors.join(', ')}</div>)}{pv.rejected.length > 6 && '…'}</div>}
          <div className="row">
            <button className="btn" disabled={!pv.rejected.length} onClick={() => csv([['Row', 'Key', 'Errors'], ...pv.rejected.map((r) => [r.row, r.key, r.errors.join('; ')])], `rejected_${kind}.csv`)}>⬇ Rejected rows</button>
            <span className="sp" />
            <button className="btn p" disabled={!pv.validCount || A.busy} onClick={() => A.run(async () => { const r = await api(`/import/${kind}/commit`, { method: 'POST', form: fd() }); setRes(r); if (onDone) await onDone(); }, 'Import complete')}>Import {pv.validCount} valid</button>
          </div>
        </>
      )}
      {res && (
        <>
          <div className="alert ok">Imported {res.imported} row(s){res.rejected.length ? `, ${res.rejected.length} rejected` : ''}.</div>
          {res.credentials && (
            <>
              <div className="small" style={{ marginBottom: 6 }}>Login details — share with each user on WhatsApp / email. Auto-generated passwords are shown only now.</div>
              <button className="btn p" onClick={() => csv([['Employee ID', 'Email', 'Password'], ...res.credentials.map((c) => [c.empId, c.email, c.password])], 'user_logins.csv')}>⬇ Download login details</button>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
