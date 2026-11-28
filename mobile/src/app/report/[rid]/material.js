import { useEffect, useState } from 'react';
import { View, Text, Linking, Alert } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as S from '../../../lib/store';
import { fileUrl } from '../../../lib/api';
import { consolidate } from '../../../lib/reports';
import { executionStatus } from '../../../engine/activity';
import { Screen, Card, Btn, Muted, Row, C } from '../../../lib/ui';

const Cell = ({ children, w, b, right }) => <Text style={{ width: w, fontSize: 12, fontWeight: b ? '700' : '400', textAlign: right ? 'right' : 'left' }}>{children}</Text>;

export default function Material() {
  const { rid } = useLocalSearchParams();
  const [r, setR] = useState(null);
  const [acts, setActs] = useState(null);
  useEffect(() => { (async () => { setR(await S.getReport(rid)); setActs(await S.cacheGet('activities')); })(); }, [rid]);
  if (!r || !acts) return <Screen title="Material"><Muted>Loading…</Muted></Screen>;
  const c = consolidate(r, acts.activities, acts.limits);
  const print = async () => {
    const q = await S.queue();
    if (!r.serverId || q.some((x) => x.payload.localId === rid)) return Alert.alert('Sync first', 'Connect to the internet and let pending records sync, then print — the sheet is generated from the synced data.');
    Linking.openURL(fileUrl(`/reports/${r.serverId}/utilisation.pdf`));
  };
  return (
    <Screen title="Material Consumption" sub={`Module 19 · SOL ${r.branch.solId}`} footer={<Btn title="🖨 Print utilisation + BM sign-off sheet" onPress={print} />}>
      <Muted style={{ marginBottom: 10 }}>Read-only — built from activity modules. Edit in the source module.</Muted>
      <Card>
        <Row style={{ borderBottomWidth: 1, borderColor: C.line, paddingBottom: 6 }}><Cell w="36%" b>Material</Cell><Cell w="14%" b>UOM</Cell><Cell w="16%" b right>Branch</Cell><Cell w="16%" b right>ATM</Cell><Cell w="16%" b right>Total</Cell></Row>
        {c.materials.map((m) => <Row key={m.material} style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: '#f1f5f9' }}><Cell w="36%">{m.material}</Cell><Cell w="14%">{m.uom}</Cell><Cell w="16%" right>{m.BRANCH}</Cell><Cell w="16%" right>{m.ATM || '—'}</Cell><Cell w="16%" b right>{m.total}</Cell></Row>)}
        {!c.materials.length && <Muted>No quantities entered yet.</Muted>}
      </Card>
      <Card title="Material utilisation & actual measurement sheet">
        {c.lines.filter((l) => l.cfg.billable !== false).map((l) => (
          <View key={l.cfg.code + l.area} style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: '#f1f5f9' }}>
            <Row><Text style={{ flex: 1, fontWeight: '600' }}>{l.cfg.short || l.cfg.name} · {l.area === 'ATM' ? 'ATM' : 'B'}</Text><Text style={{ fontWeight: '700' }}>{l.res.qty} {l.cfg.uom}</Text></Row>
            <Muted>{executionStatus(l.res.status, l.res.qty)}{l.e.reason ? ' · ' + l.e.reason : ''}</Muted>
          </View>
        ))}
        <Muted style={{ marginTop: 8 }}>Prints immediately before the BM sign-off sheet. BM signs & stamps the printed copy.</Muted>
      </Card>
    </Screen>
  );
}
