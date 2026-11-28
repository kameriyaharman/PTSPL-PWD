'use client';
import { useState } from 'react';
import { useApi, fmtDate } from '@/lib/api';
import { Page, Card, Photo, Lightbox, F } from '@/lib/ui';

export default function Gallery() {
  const [f, setF] = useState({ sol: '', activity: '', stage: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data } = useApi('/gallery?' + qs, [qs]);
  const { data: master } = useApi('/activities');
  const [lb, setLb] = useState(null);
  const name = Object.fromEntries((master?.activities || []).map((a) => [a.code, a.short || a.name]));
  return (
    <Page title="Photo Gallery" sub="GPS photo evidence — search by SOL, activity and stage">
      <Card>
        <div className="form">
          <F label="SOL ID"><input value={f.sol} onChange={(e) => setF({ ...f, sol: e.target.value })} placeholder="16025" /></F>
          <F label="Activity"><select value={f.activity} onChange={(e) => setF({ ...f, activity: e.target.value })}><option value="">All</option>{(master?.activities || []).map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select></F>
          <F label="Stage"><select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}><option value="">All</option><option>PRE</option><option>WIP</option><option>POST</option></select></F>
        </div>
      </Card>
      <div className="photos">
        {(data || []).map((p) => <Photo key={p.id} p={{ ...p, label: `${p.solId} · ${p.activityCode ? p.activityCode + ' ' + (name[p.activityCode] || '') : p.kind} · ${fmtDate(p.takenAt)}` }} onOpen={setLb} />)}
      </div>
      {data && !data.length && <div className="empty">No photos found.</div>}
      <Lightbox p={lb} onClose={() => setLb(null)} />
    </Page>
  );
}
