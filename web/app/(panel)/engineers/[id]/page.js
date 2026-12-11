'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useApi, fmtDate } from '@/lib/api';
import { Page, Card, Table, Kpi } from '@/lib/ui';
import AssignModal from '@/lib/AssignModal';

export default function EngineerProfile() {
  const { id } = useParams();
  const { data: u } = useApi('/users/' + id);
  const { data: reports } = useApi('/reports?engineerId=' + id);
  const { data: all } = useApi('/users?role=ENGINEER');
  const [assign, setAssign] = useState(false);
  if (!u) return <div className="muted">Loading…</div>;
  const s = u.stats || {};
  return (
    <Page title={u.name} sub={`${u.empId} · ${u.mobile || ''} · ${u.state || ''} · ${(u.districts || []).join(', ')}`} actions={<>{u.mobile && <a className="btn" href={'tel:' + u.mobile}>📞 Call</a>}<button className="btn p" onClick={() => setAssign(true)}>Assign sites</button><button className="btn" onClick={() => setAssign('transfer')}>🔁 Transfer / withdraw sites</button></>}>
      <div className="kpis"><Kpi l="Sites assigned" v={u.sites.length} /><Kpi l="Reports done" v={(s.APPROVED || 0) + (s.VERIFIED_LOCKED || 0) + (s.BILLED || 0)} c="green" /><Kpi l="Drafts" v={s.DRAFT || 0} /><Kpi l="Returned" v={s.RETURNED || 0} c="red" /></div>
      <div className="grid g2">
        <Card title="Recent check-ins" flush>
          <Table rows={u.checkins} cols={[{ t: 'Date', r: (c) => fmtDate(c.date) }, { t: 'Branch', r: (c) => `${c.branchName || '—'} ${c.solId || ''}` }, { t: 'In', r: (c) => fmtDate(c.checkinAt, 1).split(', ').pop() }, { t: 'Out', r: (c) => (c.checkoutAt ? fmtDate(c.checkoutAt, 1).split(', ').pop() : '—') }, { t: 'GPS', r: (c) => (c.distanceM ?? '—') + ' m' }]} />
        </Card>
        <Card title="Assigned sites" flush>
          <Table rows={u.sites} cols={[{ t: 'Branch', r: (b) => `${b.name} · ${b.solId}` }, { t: 'District', k: 'district' }, { t: 'Target', r: (b) => fmtDate(b.targetDate) }]} />
        </Card>
      </div>
      <Card title="Reports" flush>
        <Table rows={reports} cols={[{ t: 'Report', r: (r) => <Link href={'/reports/' + r.id}>{r.reportNo}</Link> }, { t: 'Branch', r: (r) => r.branchName }, { t: 'Status', k: 'status' }, { t: 'Updated', r: (r) => fmtDate(r.updatedAt, 1) }]} />
      </Card>
      {assign && <AssignModal engineers={all || []} preset={id} mode={assign === 'transfer' ? 'transfer' : 'assign'} onClose={() => { setAssign(false); window.location.reload(); }} />}
    </Page>
  );
}
