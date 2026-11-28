'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useApi, fmtDate } from '@/lib/api';
import { Page, Card, Table, StatusBadge } from '@/lib/ui';

export default function Verification() {
  const [f, setF] = useState('APPROVED');
  const { data } = useApi('/reports?status=' + f, [f]);
  return (
    <Page title="Verification & Lock" sub="MU-06 · MU-09 · MU-10 — Central Team compares the system sheet with the signed scan, then verifies → report & quantities locked">
      <div className="tabs">{[['APPROVED', 'Pending verify'], ['VERIFIED_LOCKED', 'Verified & locked'], ['BILLED', 'Billed'], ['RETURNED', 'Returned / discrepancy'], ['SUPERSEDED', 'Superseded revisions']].map(([k, l]) => <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{l}</button>)}</div>
      <Card flush>
        <Table rows={data} onRow={(r) => (window.location.href = '/reports/' + r.id)} cols={[
          { t: 'Report', r: (r) => <Link href={'/reports/' + r.id}>{r.reportNo}</Link> }, { t: 'Branch', r: (r) => `${r.branchName} · ${r.solId}` },
          { t: 'Engineer', k: 'engineerName' }, { t: 'Supervisor', r: (r) => (r.approvedAt ? 'Approved ' + fmtDate(r.approvedAt) : r.status === 'RETURNED' ? 'Returned' : '—') },
          { t: 'Signed sheets', r: (r) => (r.signedSheets ? `${r.signedSheets} uploaded` : <span className="err">none</span>) },
          { t: 'Central verify', r: (r) => (r.verifiedAt ? fmtDate(r.verifiedAt, 1) : r.verifierRemark ? <span className="err">Discrepancy</span> : 'Pending') },
          { t: 'Lock', r: (r) => (r.lockedAt ? '🔒 Locked' : '—') }, { t: 'Status', r: (r) => <StatusBadge s={r.status} /> },
        ]} />
      </Card>
    </Page>
  );
}
