'use client';
import { useState } from 'react';
import { useApi, download, fmtDate } from '@/lib/api';
import { Page, Card, Table, useAsync } from '@/lib/ui';

/** Finance (client, 10 Dec): only completed — verified & locked / billed — reports, as PDF or PPT. Nothing else. */
export default function Completed() {
  const [q, setQ] = useState('');
  const { data: rows } = useApi('/reports');
  const A = useAsync();
  const done = (rows || []).filter((r) => ['VERIFIED_LOCKED', 'BILLED'].includes(r.status));
  const shown = done.filter((r) => !q || `${r.reportNo} ${r.branchName} ${r.solId} ${r.state} ${r.engineerName}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Page title="Completed Reports" sub="Verified & locked reports — download PDF or PowerPoint">
      <A.Msg />
      <Card>
        <div className="row">
          <input placeholder="Search report no., branch, SOL, state…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 360 }} />
          <span className="sp" /><span className="muted small">{rows ? `${shown.length} of ${done.length} completed reports` : 'Loading…'}</span>
        </div>
      </Card>
      <Card className="flush">
        <Table cols={[
          { t: 'Report', r: (r) => <b>{r.reportNo}</b> },
          { t: 'Branch', r: (r) => `${r.branchName} · ${r.solId}` },
          { t: 'State', k: 'state' },
          { t: 'Engineer', k: 'engineerName' },
          { t: 'Verified', r: (r) => fmtDate(r.verifiedAt || r.lockedAt) },
          { t: '', r: (r) => <><button className="btn sm" disabled={A.busy} onClick={() => A.run(() => download(`/reports/${r.id}/pdf`))}>⬇ PDF</button> <button className="btn sm" disabled={A.busy} onClick={() => A.run(() => download(`/reports/${r.id}/ppt`))}>⬇ PPT</button></> },
        ]} rows={rows ? shown : null} />
      </Card>
    </Page>
  );
}
