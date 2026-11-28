'use client';
import { useState } from 'react';
import { api, useApi, download, fmtDate } from '@/lib/api';
import { Page, Card, Table, Kpi, F, useAsync } from '@/lib/ui';

const gb = (b) => (b / 1024 ** 3 >= 1 ? (b / 1024 ** 3).toFixed(2) + ' GB' : (b / 1024 ** 2).toFixed(1) + ' MB');

export default function System() {
  const { data: s } = useApi('/sync/status');
  const [file, setFile] = useState(null);
  const [pv, setPv] = useState(null);
  const [confirm, setConfirm] = useState('');
  const A = useAsync();
  const fd = (extra = {}) => { const f = new FormData(); f.append('file', file); Object.entries(extra).forEach(([k, v]) => f.append(k, v)); return f; };
  return (
    <Page title="Backup, Storage & Sync" sub="Backup of all modules incl. users and audit · restore with preview · offline devices pending sync">
      <A.Msg />
      {s && (
        <div className="kpis">
          <Kpi l="Photo storage" v={gb(s.photoBytes)} s={`${s.photoCount} files`} /><Kpi l="Database" v={gb(s.dbBytes)} />
          <Kpi l="Devices synced today" v={`${s.syncedToday}/${s.devices.length}`} /><Kpi l="Pending upload" v={`${s.pendingDevices} devices`} s={`${s.pendingPhotos} photos`} c={s.pendingDevices ? 'amber' : null} />
          <Kpi l="Failed items" v={s.failed.length} c={s.failed.length ? 'red' : null} /><Kpi l="Last backup" v={s.lastBackup ? fmtDate(s.lastBackup.at) : 'never'} />
        </div>
      )}
      <div className="grid g2">
        <Card title="Backup">
          <div className="small muted" style={{ marginBottom: 10 }}>Downloads every table (branches, reports, activities, users, audit, billing …) as one JSON file. Photos stay on the server volume — Railway volume snapshots cover those.</div>
          <button className="btn p" disabled={A.busy} onClick={() => A.run(() => download('/backup'), 'Backup downloaded')}>⬇ Backup now</button>
        </Card>
        <Card title="Restore (preview first)">
          <input type="file" accept=".json" onChange={(e) => { setFile(e.target.files[0]); setPv(null); }} />
          <div className="row" style={{ marginTop: 8 }}><button className="btn" disabled={!file || A.busy} onClick={() => A.run(async () => setPv(await api('/restore/preview', { method: 'POST', form: fd() })))}>Preview</button></div>
          {pv && (
            <>
              <div className="small" style={{ margin: '8px 0' }}>Backup from {fmtDate(pv.createdAt, 1)}</div>
              <Table keyField="t" rows={Object.keys(pv.backup).map((t) => ({ t, b: pv.backup[t], c: pv.current[t] }))} cols={[{ t: 'Table', k: 't' }, { t: 'In backup', k: 'b', num: 1 }, { t: 'Current', k: 'c', num: 1 }]} />
              <div className="alert" style={{ marginTop: 8 }}>Restore replaces ALL current data with the backup. This cannot be undone from here — download a fresh backup first.</div>
              <F label='Type "RESTORE" to confirm'><input value={confirm} onChange={(e) => setConfirm(e.target.value)} /></F>
              <div className="row" style={{ marginTop: 8 }}><span className="sp" /><button className="btn r" disabled={confirm !== 'RESTORE' || A.busy} onClick={() => A.run(async () => { await api('/restore/commit', { method: 'POST', form: fd({ confirm }) }); setPv(null); }, 'Restore complete')}>Restore</button></div>
            </>
          )}
        </Card>
      </div>
      <Card title="Devices (engineer app)" flush>
        <Table keyField="deviceId" rows={s?.devices} cols={[{ t: 'User', k: 'name' }, { t: 'Device', k: 'deviceId' }, { t: 'App', k: 'appVersion' }, { t: 'Pending records', k: 'pending', num: 1 }, { t: 'Pending photos', k: 'pendingPhotos', num: 1 }, { t: 'Last sync', r: (d) => fmtDate(d.at, 1) }]} />
      </Card>
      {s?.failed?.length > 0 && <Card title="Failed items" flush><Table rows={s.failed} cols={[{ t: 'User', k: 'user' }, { t: 'Item', k: 'label' }, { t: 'Error', k: 'error' }]} /></Card>}
    </Page>
  );
}
