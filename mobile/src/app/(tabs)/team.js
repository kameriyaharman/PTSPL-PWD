import { useEffect, useState } from 'react';
import { View, Text, Pressable, Linking } from 'react-native';
import { api } from '../../lib/api';
import { Screen, Card, Badge, Muted, Row, st, Seg } from '../../lib/ui';

export default function Team() {
  const [list, setList] = useState([]);
  const [live, setLive] = useState([]);
  const [tab, setTab] = useState('All');
  useEffect(() => { api('/users?role=ENGINEER').then(setList).catch(() => {}); api('/attendance/live').then(setLive).catch(() => {}); }, []);
  const rows = list.filter((u) => tab === 'All' || (tab === 'At site' ? u.today !== 'Absent' : u.today === 'Absent'));
  return (
    <Screen title="Engineers" sub={`${list.length} engineers · live GPS check-ins today`}>
      <Seg options={['All', 'At site', 'Absent']} value={tab} onChange={setTab} />
      {rows.map((u) => {
        const l = live.find((x) => x.id === u.id);
        return (
          <View key={u.id} style={st.listItem}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontWeight: '800' }}>{u.name.split(' ').map((x) => x[0]).join('').slice(0, 2)}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700' }}>{u.name}</Text>
              <Muted>{u.state} · {u.sites} sites · {u.done} done</Muted>
              {l && l.checkin ? <Muted>{l.checkin.branchName} {l.checkin.solId} · {new Date(l.checkin.checkinAt).toTimeString().slice(0, 5)} · {l.checkin.distanceM ?? '?'} m</Muted> : null}
            </View>
            <View style={{ alignItems: 'flex-end', gap: 6 }}>
              <Badge c={u.today === 'Absent' ? 'red' : 'green'}>{u.today}</Badge>
              {u.mobile ? <Pressable onPress={() => Linking.openURL('tel:' + u.mobile)}><Text>📞</Text></Pressable> : null}
            </View>
          </View>
        );
      })}
      <Card><Muted>Add engineers and assign sites from the web panel (Engineers → Assign / transfer sites).</Muted></Card>
    </Screen>
  );
}
