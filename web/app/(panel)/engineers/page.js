'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useApi, getUser } from '@/lib/api';
import { Page, Card, Table, Badge } from '@/lib/ui';
import AssignModal from '@/lib/AssignModal';

export default function Engineers() {
  const [state, setState] = useState('');
  const [tab, setTab] = useState('All');
  const { data } = useApi('/users?role=ENGINEER' + (state ? '&state=' + state : ''), [state]);
  const { data: states } = useApi('/states');
  const [assign, setAssign] = useState(false);
  const rows = (data || []).filter((u) => tab === 'All' || (tab === 'At site' ? u.today !== 'Absent' : u.today === 'Absent'));
  return (
    <Page title="Engineers" sub={`${(data || []).length} engineers`} actions={<>
      <select value={state} onChange={(e) => setState(e.target.value)}><option value="">All states</option>{(states || []).map((s) => <option key={s.state}>{s.state}</option>)}</select>
      <button className="btn" onClick={() => setAssign(true)}>🏦 Assign / transfer sites</button>
      {getUser().role === 'ADMIN' && <Link className="btn p" href="/users?new=ENGINEER">＋ Add Engineer</Link>}
    </>}>
      <div className="tabs">{['All', 'At site', 'Absent'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t} {data ? `(${(data || []).filter((u) => t === 'All' || (t === 'At site' ? u.today !== 'Absent' : u.today === 'Absent')).length})` : ''}</button>)}</div>
      <Card flush>
        <Table rows={rows} onRow={(u) => (window.location.href = '/engineers/' + u.id)} cols={[
          { t: 'Engineer', r: (u) => <b>{u.name}</b> }, { t: 'Emp ID', k: 'empId' }, { t: 'State', k: 'state' }, { t: 'Districts', r: (u) => (u.districts || []).join(', ') },
          { t: 'Sites', k: 'sites', num: 1 }, { t: 'Done', k: 'done', num: 1 }, { t: 'Today', r: (u) => <Badge c={u.today === 'Absent' ? 'red' : 'green'}>{u.today}</Badge> }, { t: 'Mobile', k: 'mobile' },
        ]} />
      </Card>
      {assign && <AssignModal engineers={data || []} onClose={() => setAssign(false)} />}
    </Page>
  );
}

