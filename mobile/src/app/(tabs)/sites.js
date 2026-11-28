import { useCallback, useState } from 'react';
import { View, Text, Pressable, FlatList, RefreshControl, Alert, TextInput } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as S from '../../lib/store';
import { syncNow } from '../../lib/sync';
import { openReport } from '../../lib/reports';
import { Screen, Badge, Muted, C, st, REPORT_C, Btn, Row } from '../../lib/ui';

export default function Sites() {
  const params = useLocalSearchParams();
  const [branches, setBranches] = useState([]);
  const [locals, setLocals] = useState({});
  const [q, setQ] = useState(params.branch || '');
  const [sel, setSel] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => { setBranches((await S.cacheGet('branches')) || []); setLocals(await S.listReports()); }, []);
  useFocusEffect(useCallback(() => { load(); return S.subscribe(load); }, [load]));
  const refresh = async () => { setRefreshing(true); await syncNow(); await load(); setRefreshing(false); };
  const statusOf = (b) => { const l = Object.values(locals).find((r) => r.branchId === b.id && r.status !== 'SUPERSEDED'); return (l && l.status) || b.reportStatus || null; };
  const rows = branches.filter((b) => !q || `${b.solId} ${b.name} ${b.city}`.toLowerCase().includes(q.toLowerCase()));
  const open = async (b) => {
    try { const id = await openReport(b); setSel(null); router.push(`/report/${id}`); } catch (e) { Alert.alert('Cannot open report', e.message); }
  };
  return (
    <Screen title="My Sites" sub="Only sites assigned to you" scroll={false}>
      <View style={{ padding: 14, paddingBottom: 0 }}>
        <TextInput value={q} onChangeText={setQ} placeholder="🔍 Search branch / SOL ID" style={st.input} placeholderTextColor="#94a3b8" />
      </View>
      <FlatList data={rows} keyExtractor={(b) => String(b.id)} contentContainerStyle={{ padding: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        ListEmptyComponent={<Muted style={{ textAlign: 'center', marginTop: 30 }}>No sites assigned yet. Pull to refresh when online.</Muted>}
        renderItem={({ item: b }) => {
          const s = statusOf(b); const [l, c] = s ? REPORT_C[s] || [s, 'grey'] : ['Scheduled', 'grey'];
          return (
            <Pressable style={st.listItem} onPress={() => setSel(b)}>
              <Text style={{ fontSize: 22 }}>🏦</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', fontSize: 15 }}>{b.name} · {b.solId}</Text>
                <Muted>{b.nextVisit ? new Date(b.nextVisit).toDateString().slice(4, 10) + ' · ' : ''}{b.vertical || ''} · {b.atmCount ? b.atmCount + ' ATM' : 'no ATM'}</Muted>
              </View>
              <Badge c={c}>{l}</Badge>
            </Pressable>
          );
        }} />
      {sel && (
        <View style={{ padding: 14, backgroundColor: '#fff', borderTopWidth: 1, borderColor: C.line }}>
          <Text style={{ fontWeight: '800', fontSize: 16 }}>{sel.name} · {sel.solId}</Text>
          <Muted style={{ marginBottom: 10 }}>{[sel.address, sel.city, sel.pin].filter(Boolean).join(', ')}</Muted>
          <Row>
            <Btn kind="ghost" title="📍 GPS Check-in" onPress={() => { setSel(null); router.push(`/checkin/${sel.id}`); }} />
            <Btn title="Site Report →" onPress={() => open(sel)} />
          </Row>
          <Pressable onPress={() => setSel(null)}><Muted style={{ textAlign: 'center', marginTop: 10 }}>Close</Muted></Pressable>
        </View>
      )}
    </Screen>
  );
}
