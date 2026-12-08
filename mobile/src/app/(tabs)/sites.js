import { useCallback, useState } from 'react';
import { View, Text, Pressable, FlatList, RefreshControl, Alert, TextInput } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as S from '../../lib/store';
import { syncNow, refreshCaches } from '../../lib/sync';
import { api } from '../../lib/api';
import { openReport } from '../../lib/reports';
import { Screen, Badge, Muted, C, st, REPORT_C, Btn, Row } from '../../lib/ui';

export default function Sites() {
  const params = useLocalSearchParams();
  const [branches, setBranches] = useState([]);
  const [locals, setLocals] = useState({});
  const [q, setQ] = useState(params.branch || '');
  const [sel, setSel] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { setBranches((await S.cacheGet('branches')) || []); setLocals(await S.listReports()); }, []);
  useFocusEffect(useCallback(() => { load(); return S.subscribe(load); }, [load]));
  const refresh = async () => { setRefreshing(true); await syncNow({ full: true }); await load(); setRefreshing(false); };
  const statusOf = (b) => { const l = Object.values(locals).find((r) => r.branchId === b.id && r.status !== 'SUPERSEDED'); return (l && l.status) || b.reportStatus || null; };
  const rows = branches.filter((b) => !q || `${b.solId} ${b.name} ${b.city}`.toLowerCase().includes(q.toLowerCase()));
  const open = async (b) => {
    try { const id = await openReport(b); setSel(null); router.push(`/report/${id}`); } catch (e) { Alert.alert('Cannot open report', e.message); }
  };
  const searchAll = async () => {
    setBusy(true);
    try { setFound({ q, rows: await api('/branches/lookup?search=' + encodeURIComponent(q.trim())) }); } catch (e) { Alert.alert('Search needs internet', e.message); } finally { setBusy(false); }
  };
  const take = (b) => Alert.alert('Assign to me?', `${b.name} · SOL ${b.solId}\n${[b.city, b.state].filter(Boolean).join(', ')}`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Assign to me', onPress: async () => {
      try { await api(`/branches/${b.id}/claim`, { method: 'POST' }); await refreshCaches(); await load(); setFound(null); Alert.alert('Done', `${b.name} added to My Sites`); } catch (e) { Alert.alert('Cannot assign', e.message); }
    } },
  ]);
  const showFound = found && found.q === q;
  const searchFooter = q.trim().length >= 2 ? (
    <View style={{ marginTop: 6 }}>
      {!showFound && <Btn kind="ghost" busy={busy} title={`🔎 Search all branches for "${q.trim()}"`} onPress={searchAll} />}
      {showFound && <Text style={{ fontWeight: '700', marginVertical: 8 }}>All branches · {found.rows.length} found</Text>}
      {showFound && found.rows.filter((b) => !rows.some((x) => x.id === b.id)).map((b) => (
        <View key={b.id} style={st.listItem}>
          <Text style={{ fontSize: 22 }}>🏦</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', fontSize: 15 }}>{b.name} · {b.solId}</Text>
            <Muted>{[b.city, b.state].filter(Boolean).join(', ')} · {b.engineerName ? 'Assigned: ' + b.engineerName : 'Unassigned'}</Muted>
          </View>
          {b.engineerId ? <Badge c="grey">Taken</Badge> : <Btn small title="Assign to me" onPress={() => take(b)} />}
        </View>
      ))}
    </View>
  ) : null;
  return (
    <Screen title="My Sites" sub="Your sites · search SOL to take a new branch" scroll={false}>
      <View style={{ padding: 14, paddingBottom: 0 }}>
        <TextInput value={q} onChangeText={setQ} placeholder="🔍 Search branch / SOL ID" style={st.input} placeholderTextColor="#94a3b8" />
      </View>
      <FlatList data={rows} keyExtractor={(b) => String(b.id)} contentContainerStyle={{ padding: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        ListEmptyComponent={q ? null : <Muted style={{ textAlign: 'center', marginTop: 30 }}>No sites yet. Type a SOL ID above and tap “Search all branches” to take one, or pull to refresh.</Muted>}
        ListFooterComponent={searchFooter}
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
