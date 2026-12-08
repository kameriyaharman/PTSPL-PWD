import { useCallback, useState } from 'react';
import { View, Text, Pressable, Alert } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as Application from 'expo-application';
import { getSession, clearSession } from '../../lib/api';
import * as S from '../../lib/store';
import { syncNow, retryFailed, syncState } from '../../lib/sync';
import { Screen, Card, Btn, Muted, Row, C, st } from '../../lib/ui';

function Item({ icon, t, s, to }) {
  return (
    <Pressable style={st.listItem} onPress={() => router.push(to)}><Text style={{ fontSize: 22 }}>{icon}</Text><View style={{ flex: 1 }}><Text style={{ fontWeight: '700' }}>{t}</Text><Muted>{s}</Muted></View><Text>›</Text></Pressable>
  );
}

export default function More() {
  const u = getSession().user;
  const [q, setQ] = useState([]);
  const load = useCallback(async () => setQ(await S.queue()), []);
  useFocusEffect(useCallback(() => { load(); return S.subscribe(load); }, [load]));
  const failed = q.filter((x) => x.failed);
  const logout = () => {
    if (q.length) return Alert.alert('Unsynced data', `${q.length} records are not synced yet. Logging out keeps them on this phone; they sync after you log in again.`, [{ text: 'Cancel' }, { text: 'Logout', onPress: doLogout }]);
    doLogout();
  };
  const doLogout = async () => { await clearSession(); router.replace('/login'); };
  const eng = u.role === 'ENGINEER';
  return (
    <Screen title={eng ? 'More' : 'Profile'} sub={`${u.name} · ${u.empId}`}>
      {eng && <>
        <Item icon="🎫" t="Complaint ticket" s="Raise an issue at a branch with priority & TAT" to="/tools/ticket" />
        <Item icon="📦" t="Material usage" s="Usage / return · my van stock" to="/tools/stock" />
        <Item icon="🧾" t="Expense & daily progress" s="Bill photo, amount, work done today" to="/tools/expense" />
      </>}
      <Card title="Sync & storage">
        <Row><Text style={{ flex: 1 }}>Waiting to sync</Text><Text style={{ fontWeight: '700' }}>{q.length}</Text></Row>
        <Row><Text style={{ flex: 1 }}>Photos pending</Text><Text style={{ fontWeight: '700' }}>{q.filter((x) => x.type === 'UPLOAD_PHOTO').length}</Text></Row>
        <Row><Text style={{ flex: 1 }}>Last sync</Text><Text>{syncState().lastSync ? syncState().lastSync.toLocaleTimeString() : '—'}</Text></Row>
        {failed.map((f) => <Text key={f.id} style={{ color: C.red, fontSize: 12, marginTop: 4 }}>✗ {f.type}: {f.error}</Text>)}
        <Row style={{ marginTop: 10 }}><Btn small title="⟳ Sync now" onPress={async () => { await syncNow({ full: true }); load(); }} />{failed.length ? <Btn small kind="ghost" title="Retry failed" onPress={retryFailed} /> : null}</Row>
      </Card>
      <Card title="Profile">
        <Text style={{ fontWeight: '700' }}>{u.name}</Text>
        <Muted>{u.email} · {u.mobile || ''}</Muted>
        <Muted>{u.role} · {u.state || ''} {(u.districts || []).join(', ')}</Muted>
        <Muted>Server: {getSession().server}</Muted>
        <Muted>App {Application.nativeApplicationVersion || ''}</Muted>
      </Card>
      <Item icon="🔑" t="Change password" s="Set a new password for your login" to="/tools/password" />
      <Btn kind="red" title="Logout" onPress={logout} />
    </Screen>
  );
}
