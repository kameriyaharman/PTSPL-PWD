import { useEffect, useState } from 'react';
import { View, Alert } from 'react-native';
import { router } from 'expo-router';
import * as S from '../../lib/store';
import { captureGpsPhoto } from '../../lib/gps';
import { Screen, Card, Field, Seg, Select, Btn, GpsPhoto, Muted } from '../../lib/ui';

const CATS = ['Ramp tile damaged', 'Anti-skid lifted', 'Handrail loose', 'Braille missing', 'Signage damaged', 'Lux low', 'Hearing loop fault', 'Other'];

export default function Ticket() {
  const [branches, setBranches] = useState([]);
  const [b, setB] = useState(null);
  const [v, setV] = useState(() => ({ category: CATS[0], priority: 'Medium', title: '', due: new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10) }));
  const [photo, setPhoto] = useState(null);
  useEffect(() => { S.cacheGet('branches').then((x) => setBranches(x || [])); }, []);
  const save = async () => {
    await S.enqueue('TICKET', { body: { clientId: S.uid(), branchId: b.id, ...v }, photo });
    Alert.alert('Ticket saved', 'It will sync automatically.'); router.back();
  };
  return (
    <Screen title="Complaint Ticket" sub="Complaints & Tickets" footer={<Btn title="Raise ticket" disabled={!b || !v.title} onPress={save} />}>
      <Card title="New complaint ticket">
        <Select label="Branch / SOL" req value={b ? `${b.name} · ${b.solId}` : ''} options={branches.map((x) => `${x.name} · ${x.solId}`)} onChange={(l) => setB(branches.find((x) => `${x.name} · ${x.solId}` === l))} />
        <Select label="Category" value={v.category} options={CATS} onChange={(x) => setV({ ...v, category: x })} />
        <Seg label="Priority" options={['Low', 'Medium', 'High']} value={v.priority} onChange={(x) => setV({ ...v, priority: x })} />
        <Field label="Issue" req value={v.title} onChange={(x) => setV({ ...v, title: x })} multiline />
        <Field label="Due / TAT (YYYY-MM-DD)" req value={v.due} onChange={(x) => setV({ ...v, due: x })} />
        <View style={{ width: '60%' }}><GpsPhoto p={photo || {}} label="Photo" onPress={async () => { try { setPhoto(await captureGpsPhoto({ kind: 'TICKET' })); } catch (e) { Alert.alert('', e.message); } }} /></View>
        <Muted>Saved on phone · auto-sync</Muted>
      </Card>
    </Screen>
  );
}
