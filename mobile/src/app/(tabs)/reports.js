import { useCallback, useState } from 'react';
import { View, Text, Pressable, Alert, Linking } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as S from '../../lib/store';
import { api, getSession, fileUrl } from '../../lib/api';
import { Screen, Card, Badge, Muted, Row, C, st, REPORT_C, Btn, Seg, Field } from '../../lib/ui';

export default function Reports() {
  return getSession().user.role === 'ENGINEER' ? <MyReports /> : <Approvals />;
}

function MyReports() {
  const [list, setList] = useState([]);
  const load = useCallback(async () => setList(Object.values(await S.listReports()).sort((a, b) => (b.localUpdatedAt || '').localeCompare(a.localUpdatedAt || ''))), []);
  useFocusEffect(useCallback(() => { load(); return S.subscribe(load); }, [load]));
  return (
    <Screen title="My Reports" sub="Drafts, submitted and locked reports">
      {list.map((r) => {
        const [l, c] = REPORT_C[r.status || 'DRAFT'] || ['Draft', 'amber'];
        return (
          <Pressable key={r.localId} style={st.listItem} onPress={() => router.push(`/report/${r.localId}`)}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700' }}>{r.branch.name} · {r.branch.solId}</Text>
              <Muted>{r.reportNo}{r.serverId ? '' : ' · not yet on server'}</Muted>
              {r.serverId ? <Row style={{ marginTop: 6 }}>
                <Pressable onPress={() => Linking.openURL(fileUrl(`/reports/${r.serverId}/pdf`))}><Text style={{ color: C.blue, fontWeight: '700' }}>⬇ PDF</Text></Pressable>
                <Pressable onPress={() => Linking.openURL(fileUrl(`/reports/${r.serverId}/ppt`))}><Text style={{ color: C.blue, fontWeight: '700', marginLeft: 14 }}>⬇ PPT</Text></Pressable>
              </Row> : null}
            </View>
            <Badge c={c}>{l}</Badge>
          </Pressable>
        );
      })}
      {!list.length && <Muted style={{ textAlign: 'center', marginTop: 30 }}>No reports yet — open a site from My Sites.</Muted>}
    </Screen>
  );
}

function Approvals() {
  const role = getSession().user.role;
  const [tab, setTab] = useState(role === 'CENTRAL' ? 'APPROVED' : 'SUBMITTED');
  const [rows, setRows] = useState(null);
  const [sel, setSel] = useState(null);
  const [remark, setRemark] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { setRows(await api('/reports?status=' + tab)); } catch (e) { setRows([]); } }, [tab]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const act = async (path, body, msg) => {
    setBusy(true);
    try { await api(path, { method: 'POST', body }); setSel(null); setRemark(''); await load(); Alert.alert(msg); } catch (e) { Alert.alert('Error', e.message); } finally { setBusy(false); }
  };
  const openSel = async (r) => { try { setSel(await api('/reports/' + r.id)); } catch (e) { Alert.alert('', e.message); } };
  return (
    <Screen title={role === 'CENTRAL' ? 'Central Verification' : 'Supervisor Approvals'} sub={`${rows ? rows.length : '…'} in queue`}>
      <Seg options={['SUBMITTED', 'APPROVED', 'RETURNED']} labels={['Waiting', 'Approved', 'Returned']} value={tab} onChange={setTab} />
      {(rows || []).map((r) => (
        <Pressable key={r.id} style={st.listItem} onPress={() => openSel(r)}>
          <View style={{ flex: 1 }}>
            <Row><Text style={{ fontWeight: '700', flex: 1 }}>{r.branchName} · {r.solId}</Text>{r.flagCount ? <Badge c="amber">{r.flagCount} flags</Badge> : <Badge c="green">Ready</Badge>}</Row>
            <Muted>{r.engineerName} · {r.doneCount} done{r.pendingExceptions ? ` · ${r.pendingExceptions} exception` : ''} · {r.signedSheets} signed sheets</Muted>
          </View>
        </Pressable>
      ))}
      {sel && (
        <Card title={`${sel.report.reportNo} · review`}>
          {sel.validation.flags.map((f, i) => <Text key={i} style={{ color: C.amber, marginBottom: 3 }}>⚑ {f.activityCode} {f.name} ({f.workArea}) — {f.msg}</Text>)}
          {sel.exceptions.map((x) => <Text key={x.id} style={{ marginBottom: 3 }}>Exception {x.activityCode} {x.workArea}: <Text style={{ fontWeight: '700' }}>{x.decision}</Text> — {x.reason}</Text>)}
          {sel.consolidation.materials.map((m) => <Row key={m.material}><Text style={{ flex: 1 }}>{m.material}</Text><Text style={{ fontWeight: '700' }}>{m.total} {m.uom}</Text></Row>)}
          <Field label="Remark" value={remark} onChange={setRemark} multiline />
          {sel.report.status === 'SUBMITTED' && ['ADMIN', 'SUPERVISOR'].includes(role) && <>
            {sel.exceptions.filter((x) => x.decision === 'PENDING').map((x) => (
              <Row key={x.id} style={{ marginBottom: 8 }}>
                <Btn small kind="ghost" title={`Allow ${x.activityCode}`} disabled={!remark} onPress={() => act(`/exceptions/${x.id}/decide`, { decision: 'ALLOWED', remark, followUpDate: x.installBy }, 'Exception allowed').then(() => openSel(sel.report))} />
                <Btn small kind="red" title={`Reject ${x.activityCode}`} disabled={!remark} onPress={() => act(`/exceptions/${x.id}/decide`, { decision: 'REJECTED', remark }, 'Exception rejected').then(() => openSel(sel.report))} />
              </Row>
            ))}
            <Row><Btn kind="red" title="Return" busy={busy} disabled={!remark} onPress={() => act(`/reports/${sel.report.id}/return`, { remark }, 'Returned to engineer')} /><Btn kind="green" title="Approve" busy={busy} disabled={sel.exceptions.some((x) => x.decision === 'PENDING')} onPress={() => act(`/reports/${sel.report.id}/approve`, { remark }, 'Approved')} /></Row>
          </>}
          {sel.report.status === 'APPROVED' && ['ADMIN', 'CENTRAL'].includes(role) && (
            <Row><Btn kind="red" title="Discrepancy" busy={busy} disabled={!remark} onPress={() => act(`/reports/${sel.report.id}/return`, { remark }, 'Returned with discrepancy')} />
              <Btn kind="green" title="Verify & Lock 🔒" busy={busy} disabled={!remark} onPress={() => Alert.alert('Verify & lock', 'Signed sheet matches system quantities, BM sign + stamp present, report ID matches?', [{ text: 'Cancel' }, { text: 'Yes, lock', onPress: () => act(`/reports/${sel.report.id}/verify`, { qtyMatch: true, signPresent: true, idMatch: true, remark }, 'Verified & locked') }])} /></Row>
          )}
          <Btn small kind="ghost" title="Open full PDF" onPress={() => Linking.openURL(fileUrl(`/reports/${sel.report.id}/pdf`))} style={{ marginTop: 10, alignSelf: 'flex-start' }} />
        </Card>
      )}
    </Screen>
  );
}
