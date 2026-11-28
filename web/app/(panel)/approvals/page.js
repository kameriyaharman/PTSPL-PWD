'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useApi, fmtDate } from '@/lib/api';
import { Page, Card, Table, StatusBadge, Kpi } from '@/lib/ui';

export default function Approvals() {
  const [tab, setTab] = useState('SUBMITTED');
  const { data } = useApi('/reports?status=' + tab, [tab]);
  const { data: all } = useApi('/reports?status=SUBMITTED');
  const flags = (all || []).filter((r) => r.flagCount).length;
  const exc = (all || []).filter((r) => r.pendingExceptions).length;
  return (
    <Page title="Supervisor Approvals" sub="Review compliance flags (gradient, lux, wheelchair) → approve, return or allow exceptions">
      <div className="kpis"><Kpi l="Waiting" v={all?.length} c="blue" /><Kpi l="With flags" v={flags} c="amber" /><Kpi l="Exception requests" v={exc} /></div>
      <div className="tabs">{[['SUBMITTED', 'Waiting approval'], ['RETURNED', 'Returned'], ['APPROVED', 'Approved — awaiting central']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      <Card flush>
        <Table rows={data} onRow={(r) => (window.location.href = '/reports/' + r.id)} cols={[
          { t: 'Report', r: (r) => <Link href={'/reports/' + r.id}>{r.reportNo}</Link> }, { t: 'Branch', r: (r) => `${r.branchName} · ${r.solId}` }, { t: 'State', k: 'state' },
          { t: 'Engineer', k: 'engineerName' }, { t: 'Done', k: 'doneCount', num: 1 }, { t: 'Flags', r: (r) => (r.flagCount ? <span className="flag">⚑ {r.flagCount}</span> : <span className="ok">Ready</span>) },
          { t: 'Exceptions', r: (r) => (r.pendingExceptions ? <span className="warn">{r.pendingExceptions} pending</span> : '') },
          { t: 'Signed sheets', k: 'signedSheets', num: 1 }, { t: 'Submitted', r: (r) => fmtDate(r.submittedAt, 1) }, { t: 'Status', r: (r) => <StatusBadge s={r.status} /> },
        ]} />
      </Card>
    </Page>
  );
}
