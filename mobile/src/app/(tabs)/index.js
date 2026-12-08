import { useCallback, useState } from 'react';
import { View, Text, Pressable, RefreshControl, ScrollView } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { getSession, api } from '../../lib/api';
import * as S from '../../lib/store';
import { syncNow, syncState } from '../../lib/sync';
import { Screen, Card, Row, Kpi, Badge, Muted, C, st, useQueueCount, Btn } from '../../lib/ui';

export default function Home() {
  const user = getSession().user;
  return user.role === 'ENGINEER' ? <EngineerHome user={user} /> : <AdminHome user={user} />;
}

function greet() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }

function EngineerHome({ user }) {
  const [home, setHome] = useState(null);
  const [locals, setLocals] = useState({});
  const [refreshing, setRefreshing] = useState(false);
  const pending = useQueueCount();
  const load = useCallback(async () => {
    setHome(await S.cacheGet('home'));
    setLocals(await S.listReports());
  }, []);
  useFocusEffect(useCallback(() => { load(); return S.subscribe(load); }, [load]));
  const refresh = async () => { setRefreshing(true); await syncNow({ full: true }); await load(); setRefreshing(false); };
  const ss = syncState();
  const drafts = Object.values(locals).filter((r) => ['DRAFT', 'RETURNED'].includes(r.status || 'DRAFT')).length;
  const today = home?.attendance;
  return (
    <Screen title={`${greet()},`} sub={`PTSPL · ${user.state || ''}`} scroll={false}>
      <ScrollView contentContainerStyle={{ padding: 14 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: C.ink, marginBottom: 12 }}>{user.name}</Text>
        <Pressable style={[st.card, { backgroundColor: C.navy, borderColor: C.navy }]} onPress={() => router.push('/sites?checkin=1')}>
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>📍 {today && !today.checkoutAt ? 'Checked-in · open site' : 'GPS Check-in at branch'}</Text>
          <Text style={{ color: '#94a3b8', fontSize: 12, marginTop: 3 }}>{today ? `Today ${new Date(today.checkinAt).toLocaleTimeString().slice(0, 5)} · ${today.distanceM ?? '?'} m from branch` : 'Records attendance & site visit before the report starts'}</Text>
        </Pressable>
        <Row style={{ marginBottom: 12 }}>
          <Kpi l="Assigned sites" v={home?.assigned} />
          <Kpi l="Completed" v={home?.completed} c={C.green} />
        </Row>
        <Row style={{ marginBottom: 12 }}>
          <Kpi l="Drafts" v={drafts} c={C.amber} />
          <Kpi l="Returned" v={home?.returned?.length ?? 0} c={C.red} />
        </Row>
        {(home?.returned || []).map((r) => (
          <Pressable key={r.id} style={st.listItem} onPress={() => router.push(`/sites?branch=${r.solId}`)}>
            <Text style={{ fontSize: 20, color: C.red }}>!</Text>
            <View style={{ flex: 1 }}><Text style={{ fontWeight: '700' }}>{r.branchName} · {r.solId}</Text><Text style={{ color: C.red, fontSize: 12.5 }}>Returned — {r.verifierRemark || r.supervisorRemark}</Text></View><Text>›</Text>
          </Pressable>
        ))}
        <Pressable style={st.listItem} onPress={refresh}>
          <Text style={{ fontSize: 20 }}>⟳</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700' }}>{pending ? `${pending} records waiting to sync` : 'All data synced'}</Text>
            <Muted>{ss.lastSync ? 'Last sync ' + ss.lastSync.toLocaleTimeString().slice(0, 5) : 'Not synced yet'}{ss.lastError ? ' · ' + ss.lastError : ''}</Muted>
          </View><Text>›</Text>
        </Pressable>
        <Card title={`Today's schedule · ${new Date().toDateString().slice(4, 10)}`}>
          {(home?.schedule || []).map((s) => (
            <Pressable key={s.id} onPress={() => router.push(`/sites?branch=${s.solId}`)} style={{ paddingVertical: 6 }}>
              <Row><Text style={{ fontWeight: '700', flex: 1 }}>{s.branchName} · {s.solId}</Text><Badge c={s.priority === 'High' ? 'red' : 'amber'}>{s.priority}</Badge></Row>
              <Muted>Objective: {s.objective || '—'} · {s.status}</Muted>
            </Pressable>
          ))}
          {!(home?.schedule || []).length && <Muted>No visit scheduled today.</Muted>}
        </Card>
      </ScrollView>
    </Screen>
  );
}

function AdminHome({ user }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = async () => { try { const x = await api('/dashboard'); setD(x); await S.cacheSet('dash', x); setErr(''); } catch (e) { setD(await S.cacheGet('dash')); setErr(e.message); } };
  useFocusEffect(useCallback(() => { load(); }, []));
  return (
    <Screen title="Dashboard" sub={`PTSPL Admin · ${user.name}`}>
      {err ? <Muted style={{ color: C.red, marginBottom: 8 }}>{err}</Muted> : null}
      {d && (
        <>
          <Row style={{ marginBottom: 10 }}><Kpi l="Branches allocated" v={d.branches} /><Kpi l="Completed" v={d.completed} c={C.green} /></Row>
          <Row style={{ marginBottom: 10 }}><Kpi l="In progress" v={d.inProgress} c={C.amber} /><Kpi l="Not started" v={d.notStarted} /></Row>
          <Row style={{ marginBottom: 10 }}><Kpi l="Waiting approval" v={d.awaitingApproval} c={C.blue} /><Kpi l="Engineers on site" v={`${d.engineersOnSite}/${d.engineersTotal}`} /></Row>
          <Card title="Quick actions">
            <Row style={{ flexWrap: 'wrap' }}>
              <Btn small title="✔ Approve reports" onPress={() => router.push('/reports')} />
              <Btn small kind="ghost" title="👷 Engineers" onPress={() => router.push('/team')} />
              <Btn small kind="ghost" title="🗺 States" onPress={() => router.push('/states')} />
            </Row>
          </Card>
          <Card title="Material executed vs BOQ">
            {d.materials.map((m) => <Row key={m.material} style={{ marginBottom: 5 }}><Text style={{ flex: 1 }}>{m.material}</Text><Text style={{ fontWeight: '700' }}>{m.executed}/{m.planned} {m.uom}</Text></Row>)}
          </Card>
        </>
      )}
      <Btn kind="ghost" title="Refresh" onPress={load} />
    </Screen>
  );
}
