'use client';
import { useState } from 'react';
import { useApi, download, fmtDate } from '@/lib/api';
import { Page, Card, Table } from '@/lib/ui';

const short = (o) => (o ? Object.entries(o).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ').slice(0, 140) : '');

export default function Audit() {
  const [search, setSearch] = useState('');
  const [user, setUser] = useState('');
  const qs = new URLSearchParams(Object.entries({ search, user, limit: 500 }).filter(([, v]) => v)).toString();
  const { data } = useApi('/audit?' + qs, [qs]);
  return (
    <Page title="Activity & Audit Log" sub="Every change logged with user, time and old → new value" actions={<button className="btn" onClick={() => download('/audit/excel')}>⬇ Export</button>}>
      <Card><div className="row"><input placeholder="Search action / record" value={search} onChange={(e) => setSearch(e.target.value)} /><input placeholder="User" value={user} onChange={(e) => setUser(e.target.value)} /></div></Card>
      <Card flush>
        <Table rows={data} cols={[{ t: 'Time', r: (a) => fmtDate(a.at, 1) }, { t: 'User', k: 'userName' }, { t: 'Action', k: 'action' }, { t: 'Record', r: (a) => `${a.entity} ${a.recordId || ''}` }, { t: 'Before → After', r: (a) => <span className="small">{short(a.before)}{a.after ? <> → <b>{short(a.after)}</b></> : null}</span> }]} />
      </Card>
    </Page>
  );
}
