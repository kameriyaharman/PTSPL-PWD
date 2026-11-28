import { useEffect, useState } from 'react';
import { View, Alert } from 'react-native';
import { router } from 'expo-router';
import * as S from '../../lib/store';
import { captureGpsPhoto } from '../../lib/gps';
import { Screen, Card, Field, Select, Btn, GpsPhoto, Muted, Seg } from '../../lib/ui';

const TYPES = ['Local conveyance', 'Material freight', 'Civil labour', 'Fabrication', 'Accommodation', 'Food', 'Other'];

export default function Expense() {
  const [branches, setBranches] = useState([]);
  const [b, setB] = useState(null);
  const [e, setE] = useState({ type: TYPES[0], amount: '', billNo: '' });
  const [photo, setPhoto] = useState(null);
  const [p, setP] = useState({ workDone: '', progressPct: '', tomorrow: '', status: 'On track' });
  useEffect(() => { S.cacheGet('branches').then((x) => setBranches(x || [])); }, []);
  const submit = async () => {
    if (Number(e.amount) > 0) await S.enqueue('EXPENSE', { body: { clientId: S.uid(), branchId: b ? b.id : null, type: e.type, amount: Number(e.amount), billNo: e.billNo }, photo: photo ? { ...photo, kind: 'EXPENSE' } : null });
    if (p.workDone) await S.enqueue('PROGRESS', { body: { clientId: S.uid(), branchId: b ? b.id : null, workDone: p.workDone, progressPct: Number(p.progressPct) || 0, tomorrow: p.tomorrow, status: p.status } });
    Alert.alert('Saved', 'Will sync automatically.'); router.back();
  };
  return (
    <Screen title="Expense & Daily Progress" sub="Expenses · Daily Work Progress" footer={<Btn title="Submit" disabled={!(Number(e.amount) > 0) && !p.workDone} onPress={submit} />}>
      <Select label="Branch" value={b ? `${b.name} · ${b.solId}` : ''} options={branches.map((x) => `${x.name} · ${x.solId}`)} onChange={(l) => setB(branches.find((x) => `${x.name} · ${x.solId}` === l))} />
      <Card title="Expense / bill">
        <Select label="Expense type" value={e.type} options={TYPES} onChange={(x) => setE({ ...e, type: x })} />
        <Field label="Amount (₹)" req keyboard="num" value={e.amount} onChange={(x) => setE({ ...e, amount: x })} />
        <Field label="Bill no." value={e.billNo} onChange={(x) => setE({ ...e, billNo: x })} />
        <View style={{ width: '60%' }}><GpsPhoto p={photo || {}} label="Bill photo" onPress={async () => { try { setPhoto(await captureGpsPhoto({ kind: 'EXPENSE' })); } catch (x) { Alert.alert('', x.message); } }} /></View>
      </Card>
      <Card title="Daily work progress">
        <Field label="Work done today" req value={p.workDone} onChange={(x) => setP({ ...p, workDone: x })} multiline placeholder="Ramp complete, handrail 80%" />
        <Field label="Progress %" keyboard="num" value={p.progressPct} onChange={(x) => setP({ ...p, progressPct: x })} />
        <Field label="Tomorrow" value={p.tomorrow} onChange={(x) => setP({ ...p, tomorrow: x })} />
        <Seg label="Status" options={['On track', 'Delay', 'Done']} value={p.status} onChange={(x) => setP({ ...p, status: x })} />
        <Muted>Activities updated today are visible in the daily report on the web panel.</Muted>
      </Card>
    </Screen>
  );
}
