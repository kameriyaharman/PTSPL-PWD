import { useEffect, useState } from 'react';
import { View, Text, Pressable, TextInput } from 'react-native';
import { api } from '../../lib/api';
import { Screen, Card, Muted, Row, C, st, Kpi } from '../../lib/ui';

export default function States() {
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);
  useEffect(() => { api('/states').then(setList).catch(() => {}); }, []);
  const open = async (s) => setSel(await api('/states/' + encodeURIComponent(s)));
  if (sel) return (
    <Screen title={sel.state} sub={`${sel.branches} branches · ${sel.atms} ATMs · ${sel.engineers} engineers`} right={<Pressable onPress={() => setSel(null)}><Text style={{ color: '#fff' }}>✕</Text></Pressable>}>
      <Row style={{ marginBottom: 10 }}><Kpi l="Completed" v={sel.completed} c={C.green} /><Kpi l="In progress" v={sel.inProgress} c={C.amber} /></Row>
      <Row style={{ marginBottom: 10 }}><Kpi l="Not started" v={sel.notStarted} /><Kpi l="Unassigned" v={sel.unassigned} c={C.red} /></Row>
      <Card title="Districts">
        {sel.districts.map((d) => <Row key={d.district} style={{ paddingVertical: 7, borderBottomWidth: 1, borderColor: '#f1f5f9' }}><View style={{ flex: 1 }}><Text style={{ fontWeight: '700' }}>{d.district}</Text><Muted>{d.branches} branches · {d.engineers.join(', ') || 'unassigned'}</Muted></View><Text style={{ fontWeight: '700' }}>{d.done}/{d.branches}</Text></Row>)}
      </Card>
    </Screen>
  );
  return (
    <Screen title="All States" sub={`${list.length} states · ${list.reduce((s, x) => s + x.branches, 0)} branches`}>
      <TextInput value={q} onChangeText={setQ} placeholder="🔍 Type state name" style={[st.input, { marginBottom: 12 }]} />
      {list.filter((s) => !q || (s.state || '').toLowerCase().includes(q.toLowerCase())).map((s) => {
        const pct = s.branches ? Math.round((s.completed / s.branches) * 100) : 0;
        return (
          <Pressable key={s.state} style={st.listItem} onPress={() => open(s.state)}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700' }}>{s.state}</Text><Muted>{s.engineers} engineers · {s.branches} branches</Muted>
              <View style={{ height: 6, backgroundColor: '#eef2f7', borderRadius: 9, marginTop: 6 }}><View style={{ width: pct + '%', height: 6, backgroundColor: C.green, borderRadius: 9 }} /></View>
            </View>
            <View style={{ alignItems: 'flex-end' }}><Text style={{ fontWeight: '800' }}>{pct}%</Text><Muted>{s.completed}/{s.branches}</Muted></View>
          </Pressable>
        );
      })}
    </Screen>
  );
}
