'use client';
import { useState } from 'react';
import { useApi, fmtDate } from '@/lib/api';
import { Page, Card, Table, Badge, Bar } from '@/lib/ui';

export default function Progress() {
  const [date, setDate] = useState('');
  const { data } = useApi('/progress' + (date ? '?date=' + date : ''), [date]);
  return (
    <Page title="Daily Work Progress" sub="Day-wise site progress from engineers' daily reports" actions={<input type="date" value={date} onChange={(e) => setDate(e.target.value)} />}>
      <Card flush>
        <Table rows={data} cols={[
          { t: 'Date', r: (d) => fmtDate(d.date) }, { t: 'Engineer', k: 'userName' }, { t: 'Branch', r: (d) => (d.branchName ? `${d.branchName} ${d.solId}` : '—') }, { t: 'Work today', k: 'workDone' },
          { t: 'Progress', r: (d) => <div style={{ minWidth: 90 }}><div className="small">{d.progressPct}%</div><Bar pct={d.progressPct} /></div> }, { t: 'Tomorrow', k: 'tomorrow' },
          { t: 'Status', r: (d) => <Badge c={d.status === 'Delay' ? 'red' : d.status === 'Done' ? 'green' : 'blue'}>{d.status}</Badge> },
        ]} />
      </Card>
    </Page>
  );
}
