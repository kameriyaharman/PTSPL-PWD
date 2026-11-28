'use client';
import { useEffect, useRef, useState } from 'react';
import { useApi, fmtDate, todayIST } from '@/lib/api';
import { Page, Card, Table, Badge, Kpi } from '@/lib/ui';
import 'leaflet/dist/leaflet.css';

function LiveMap({ rows }) {
  const ref = useRef(null);
  const map = useRef(null);
  useEffect(() => {
    let L; let layer;
    (async () => {
      L = (await import('leaflet')).default;
      if (!map.current) {
        map.current = L.map(ref.current).setView([22.5, 79], 5);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(map.current);
      }
      layer = L.layerGroup().addTo(map.current);
      const pts = [];
      rows.filter((r) => r.checkin && r.checkin.lat).forEach((r) => {
        const ll = [r.checkin.lat, r.checkin.lng]; pts.push(ll);
        L.circleMarker(ll, { radius: 8, color: r.checkin.checkoutAt ? '#64748b' : '#16a34a', fillOpacity: 0.8 })
          .bindTooltip(`${r.name} · ${r.checkin.branchName || ''} ${r.checkin.solId || ''} · ${r.checkin.distanceM ?? '?'} m`, { permanent: true, direction: 'right' }).addTo(layer);
      });
      if (pts.length) map.current.fitBounds(pts, { padding: [40, 40], maxZoom: 12 });
    })();
    return () => { if (layer) layer.remove(); };
  }, [rows]);
  return <div id="map" ref={ref} />;
}

export default function Attendance() {
  const [date, setDate] = useState(todayIST());
  const { data: live } = useApi('/attendance/live?date=' + date, [date]);
  const { data: reg } = useApi('/attendance?date=' + date, [date]);
  const at = (live || []).filter((r) => r.checkin).length;
  return (
    <Page title="Attendance & Engineer GPS Check-in" sub="GPS check-in / check-out with distance from branch" actions={<input type="date" value={date} onChange={(e) => setDate(e.target.value)} />}>
      <div className="kpis"><Kpi l="Checked-in" v={at} c="green" /><Kpi l="No check-in" v={(live || []).length - at} c="red" /><Kpi l="Engineers" v={(live || []).length} /></div>
      <div className="grid g2">
        <Card title="Live engineer map">{live && <LiveMap rows={live} />}</Card>
        <Card title="Engineers today" flush>
          <Table rows={live} cols={[{ t: 'Engineer', k: 'name' }, { t: 'State', k: 'state' }, { t: 'Branch', r: (r) => (r.checkin ? `${r.checkin.branchName} ${r.checkin.solId}` : '—') }, { t: 'Status', r: (r) => <Badge c={r.checkin ? (r.checkin.checkoutAt ? 'grey' : 'green') : 'red'}>{r.status}</Badge> }, { t: 'Call', r: (r) => (r.mobile ? <a href={'tel:' + r.mobile}>📞</a> : '') }]} />
        </Card>
      </div>
      <Card title="Attendance register" flush>
        <Table rows={reg} cols={[
          { t: 'Engineer', k: 'userName' }, { t: 'Branch', r: (r) => `${r.branchName || '—'} ${r.solId || ''}` }, { t: 'Check-in', r: (r) => fmtDate(r.checkinAt, 1) }, { t: 'Check-out', r: (r) => (r.checkoutAt ? fmtDate(r.checkoutAt, 1) : '—') },
          { t: 'GPS', r: (r) => (r.distanceM === null ? <span className="muted">no branch coords</span> : <span className={r.distanceM <= 100 ? 'ok' : 'err'}>{r.distanceM} m {r.distanceM <= 100 ? '✓' : '✗'}</span>) },
          { t: 'Accuracy', r: (r) => (r.accuracy ? Math.round(r.accuracy) + ' m' : '—') }, { t: 'Status', k: 'visitStatus' },
        ]} />
      </Card>
    </Page>
  );
}
