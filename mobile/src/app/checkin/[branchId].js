import { useEffect, useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as S from '../../lib/store';
import { getLocation, distanceM, stamp } from '../../lib/gps';
import { openReport } from '../../lib/reports';
import { Screen, Card, Btn, Row, Muted, C, Select, Badge } from '../../lib/ui';

const VISIT = ['On site — work in progress', 'Survey + measurement', 'Waiting for branch access', 'Work completed'];

export default function Checkin() {
  const { branchId } = useLocalSearchParams();
  const [b, setB] = useState(null);
  const [loc, setLoc] = useState(null);
  const [err, setErr] = useState('');
  const [att, setAtt] = useState(null);
  const [visit, setVisit] = useState(VISIT[0]);
  const [busy, setBusy] = useState(false);
  const fix = async () => { setErr(''); try { setLoc(await getLocation()); } catch (e) { setErr(e.message); } };
  useEffect(() => {
    (async () => {
      const list = (await S.cacheGet('branches')) || [];
      setB(list.find((x) => String(x.id) === String(branchId)));
      setAtt(await S.cacheGet('checkin:' + branchId + ':' + new Date().toDateString()));
      fix();
    })();
  }, [branchId]);
  if (!b) return <Screen title="Check-in"><Muted>Loading…</Muted></Screen>;
  const dist = loc ? distanceM(loc.lat, loc.lng, b.lat, b.lng) : null;
  const ok = dist === null || dist <= 100;
  const checkin = async () => {
    if (!ok) { const go = await new Promise((r) => Alert.alert('Far from branch', `You are ${dist} m from the branch location. Check in anyway?`, [{ text: 'Cancel', onPress: () => r(false) }, { text: 'Check in', onPress: () => r(true) }])); if (!go) return; }
    setBusy(true);
    const rec = { clientId: S.uid(), branchId: b.id, lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy, at: new Date().toISOString(), visitStatus: visit, distanceM: dist };
    await S.enqueue('CHECKIN', { body: rec });
    await S.cacheSet('checkin:' + branchId + ':' + new Date().toDateString(), rec);
    setAtt(rec); setBusy(false);
  };
  const checkout = async () => {
    const l = await getLocation().catch(() => ({}));
    await S.enqueue('CHECKOUT', { checkinClientId: att.clientId, body: { at: new Date().toISOString(), lat: l.lat, lng: l.lng, visitStatus: 'Visit closed' } });
    const rec = { ...att, checkoutAt: new Date().toISOString() };
    await S.cacheSet('checkin:' + branchId + ':' + new Date().toDateString(), rec); setAtt(rec);
  };
  return (
    <Screen title="Check-in & Attendance" sub={`Module: Attendance & Site Visit`}
      footer={att ? <><Btn kind="ghost" title="Check-out" disabled={!!att.checkoutAt} onPress={checkout} /><Btn title="Start Site Report →" onPress={async () => { try { router.replace(`/report/${await openReport(b)}`); } catch (e) { Alert.alert('', e.message); } }} /></>
        : <Btn title={busy ? 'Saving…' : '📍 Check-in now'} disabled={!loc || busy} onPress={checkin} />}>
      <Card>
        <Text style={{ fontWeight: '800', fontSize: 17 }}>{b.name} · {b.solId}</Text>
        <Muted>{[b.address, b.city].filter(Boolean).join(', ')} · {b.vertical} · {b.atmCount} ATM</Muted>
      </Card>
      <Card title="GPS check-in">
        {err ? <Text style={{ color: C.red, marginBottom: 8 }}>{err}</Text> : null}
        {loc ? (
          <View style={{ backgroundColor: '#0f172a', borderRadius: 10, padding: 12 }}>
            <Text style={{ color: '#fff', fontWeight: '700' }}>{loc.address || 'Location'}</Text>
            <Text style={{ color: '#cbd5e1', fontSize: 12 }}>Lat {loc.lat.toFixed(4)}° Long {loc.lng.toFixed(4)}° · {loc.accuracy}m</Text>
            <Text style={{ color: '#cbd5e1', fontSize: 12 }}>{stamp(loc.at)} · SOL {b.solId}</Text>
          </View>
        ) : <Muted>Getting GPS fix…</Muted>}
        <Row style={{ marginTop: 10 }}>
          <Text style={{ flex: 1 }}>Accuracy {loc?.accuracy ?? '—'} m</Text>
          <Text style={{ fontWeight: '700', color: ok ? C.green : C.red }}>{dist === null ? 'Branch coords not set' : `Distance ${dist} m ${ok ? '✓' : '✗'}`}</Text>
        </Row>
        <Btn small kind="ghost" title="↻ Refresh GPS" onPress={fix} style={{ marginTop: 10, alignSelf: 'flex-start' }} />
      </Card>
      <Card title="Attendance / site visit">
        <Row style={{ marginBottom: 10 }}>
          <View style={{ flex: 1 }}><Muted>CHECK-IN</Muted><Text style={{ fontSize: 20, fontWeight: '800' }}>{att ? new Date(att.at).toTimeString().slice(0, 5) : '—'}</Text></View>
          <View style={{ flex: 1 }}><Muted>CHECK-OUT</Muted><Text style={{ fontSize: 20, fontWeight: '800' }}>{att?.checkoutAt ? new Date(att.checkoutAt).toTimeString().slice(0, 5) : '—'}</Text></View>
        </Row>
        <Select label="Visit status" value={visit} options={VISIT} onChange={setVisit} />
        {att ? <Badge c="green">✓ Check-in saved on phone · will sync</Badge> : null}
      </Card>
    </Screen>
  );
}
