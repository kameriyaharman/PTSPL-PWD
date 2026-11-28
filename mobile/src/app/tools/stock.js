import { useEffect, useState } from 'react';
import { Text, Alert } from 'react-native';
import { router } from 'expo-router';
import * as S from '../../lib/store';
import { Screen, Card, Field, Seg, Select, Btn, Muted, Row } from '../../lib/ui';

export default function Stock() {
  const [mats, setMats] = useState([]);
  const [van, setVan] = useState([]);
  const [branches, setBranches] = useState([]);
  const [v, setV] = useState({ type: 'USAGE', qty: '' });
  const [m, setM] = useState(null);
  const [b, setB] = useState(null);
  useEffect(() => { (async () => { setMats((await S.cacheGet('materials')) || []); setVan((await S.cacheGet('van')) || []); setBranches((await S.cacheGet('branches')) || []); })(); }, []);
  const save = async () => {
    await S.enqueue('STOCK', { body: { clientId: S.uid(), type: v.type, materialId: m.id, qty: Number(v.qty), branchId: b ? b.id : null, ref: v.ref } });
    Alert.alert('Saved', 'Material transaction will sync automatically.'); router.back();
  };
  return (
    <Screen title="Material Usage" sub="Inventory & Materials" footer={<Btn title="Save" disabled={!m || !(Number(v.qty) > 0)} onPress={save} />}>
      <Card title="Material transaction">
        <Seg label="Type" options={['USAGE', 'RETURN']} labels={['Usage', 'Return']} value={v.type} onChange={(x) => setV({ ...v, type: x })} />
        <Select label="Material" req value={m ? `${m.name} (${m.uom})` : ''} options={mats.map((x) => `${x.name} (${x.uom})`)} onChange={(l) => setM(mats.find((x) => `${x.name} (${x.uom})` === l))} />
        <Field label="Quantity" req keyboard="num" value={v.qty} onChange={(x) => setV({ ...v, qty: x })} />
        <Select label="Branch / store" value={b ? `${b.name} ${b.solId}` : ''} options={branches.map((x) => `${x.name} ${x.solId}`)} onChange={(l) => setB(branches.find((x) => `${x.name} ${x.solId}` === l))} />
        <Field label="Reference" value={v.ref} onChange={(x) => setV({ ...v, ref: x })} />
      </Card>
      <Card title="My stock (van)">
        {van.map((x) => <Row key={x.material} style={{ marginBottom: 4 }}><Text style={{ flex: 1 }}>{x.material}</Text><Text style={{ fontWeight: '700' }}>{x.balance} {x.uom}</Text></Row>)}
        {!van.length && <Muted>No material issued to you yet.</Muted>}
        <Muted style={{ marginTop: 6 }}>Site usage from locked reports is posted automatically.</Muted>
      </Card>
    </Screen>
  );
}
