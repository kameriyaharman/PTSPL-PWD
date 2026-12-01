import { useCallback, useState } from 'react';
import { View, Text, Pressable, Alert } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as S from '../../../lib/store';
import { getSession } from '../../../lib/api';
import { areasOf, editable, entryOf, updateSiteDetails } from '../../../lib/reports';
import { getLocation } from '../../../lib/gps';
import { compute } from '../../../engine/activity';
import { Screen, Card, Seg, Badge, Muted, Row, C, st, STATUS_C, REPORT_C, Btn, Field } from '../../../lib/ui';

const SL = { COMPLETED: 'Completed', WIP: 'WIP', NOT_STARTED: 'Not Started', EXISTING: 'Existing', NOT_FEASIBLE: 'Not Feasible', NOT_APPLICABLE: 'Not Applicable' };

export default function ReportHome() {
  const { rid } = useLocalSearchParams();
  const [r, setR] = useState(null);
  const [acts, setActs] = useState(null);
  const [area, setArea] = useState('BRANCH');
  const load = useCallback(async () => { setR(await S.getReport(rid)); setActs(await S.cacheGet('activities')); }, [rid]);
  useFocusEffect(useCallback(() => { load(); return S.subscribe(load); }, [load]));
  if (!r || !acts) return <Screen title="Report"><Muted>Loading… (first open needs one sync of the activity master)</Muted></Screen>;
  const can = editable(r);
  const areas = areasOf(r);
  const cur = areas.includes(area) ? area : areas[0];
  const list = acts.activities.filter((a) => a.active !== false && a.appliesTo.includes(cur));
  const done = list.filter((a) => { const s = (r.activities[a.code + '|' + cur] || {}).status; return s && s !== 'NOT_STARTED' && s !== 'WIP'; }).length;
  const [rl, rc] = REPORT_C[r.status || 'DRAFT'] || ['Draft', 'amber'];
  const setWorkArea = async (wa) => {
    if (!can) return;
    await S.patchReport(rid, { workArea: wa });
    await S.enqueue('UPDATE_REPORT', { localId: rid, body: { workArea: wa } });
  };
  return (
    <Screen title="Site Report" sub={`SOL ${r.branch.solId} · ${r.reportNo}`} right={<Badge c={rc}>{rl}</Badge>}
      footer={<><Btn kind="ghost" title="Material sheet" onPress={() => router.push(`/report/${rid}/material`)} /><Btn title={can ? 'BM sign-off & Submit →' : 'Status →'} onPress={() => router.push(`/report/${rid}/bm`)} /></>}>
      {r.status === 'RETURNED' && <Card style={{ borderColor: '#fecaca', backgroundColor: '#fef2f2' }}><Text style={{ color: C.red, fontWeight: '700' }}>Returned — {r.verifierRemark || r.supervisorRemark}</Text></Card>}
      {!can && <Card style={{ backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' }}><Text style={{ color: C.green, fontWeight: '700' }}>{r.status === 'VERIFIED_LOCKED' || r.status === 'BILLED' ? '🔒 Locked — quantities verified. Changes need an authorised revision.' : 'Submitted — read only until supervisor decides.'}</Text></Card>}
      <Card title="Site details">
        <Text style={{ fontWeight: '800', fontSize: 16 }}>{r.branch.name} · {r.branch.solId}</Text>
        <Muted>{[r.branch.address, r.branch.city, r.branch.pin].filter(Boolean).join(', ')}</Muted>
        <Muted>Vertical: {r.branch.vertical || '—'} · ATM: {r.branch.atmCount ? `${r.branch.atmCount} ${(r.branch.atmIds || []).join(', ')}` : 'none'}</Muted>
        <Muted style={{ marginTop: 4 }}>Engineer: {getSession().user.name}</Muted>
        {can && <SiteEditor branch={r.branch} />}
        <View style={{ marginTop: 10 }}>
          <Seg label="Work area to report" options={['BRANCH', 'ATM', 'BOTH']} labels={['Branch', 'ATM', 'Both']} value={r.workArea} onChange={setWorkArea} />
        </View>
      </Card>
      {areas.length > 1 && <Seg options={areas} labels={areas.map((a) => `${a === 'ATM' ? 'ATM' : 'Branch'} ${acts.activities.filter((x) => x.appliesTo.includes(a)).length}`)} value={cur} onChange={setArea} />}
      <Card title={`Activity checklist · ${cur === 'ATM' ? 'ATM' : 'Branch'} · ${done}/${list.length} done`}>
        {list.map((a) => {
          const e = r.activities[a.code + '|' + cur];
          const s = e ? e.status : 'NOT_STARTED';
          const flags = (e && e.flags && e.flags.length) || 0;
          let qty = null;
          if (e && a.billable !== false) { try { qty = compute(a, entryOf(r, a.code, cur), acts.limits).qty; } catch (x) { /* ignore */ } }
          return (
            <Pressable key={a.code} onPress={() => router.push(`/report/${rid}/activity?code=${a.code}&area=${cur}`)} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderColor: '#f1f5f9', gap: 10 }}>
              <Text style={{ width: 24, color: C.muted, fontWeight: '700' }}>{a.code}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '600' }}>{a.name}</Text>
                {qty !== null && s !== 'NOT_STARTED' ? <Muted>{qty} {a.uom}{flags ? `  ⚑ ${flags} flag` : ''}</Muted> : flags ? <Muted style={{ color: C.amber }}>⚑ {flags} flag</Muted> : null}
              </View>
              <Badge c={STATUS_C[s]}>{SL[s]}</Badge>
            </Pressable>
          );
        })}
      </Card>
      <Card title="How every activity works">
        <Muted>Select activity → check applicability → BEFORE photo → measurements → installed qty (auto) → WIP / AFTER photos → quality check → Save (offline OK). Existing / Not Feasible / Not Applicable need a reason + supporting photo. Completed only when all mandatory fields & photos are done.</Muted>
      </Card>
    </Screen>
  );
}

/** ATM IDs and branch GPS — the engineer fills these at the site (admin may leave them blank). */
function SiteEditor({ branch }) {
  const [open, setOpen] = useState(!(branch.atmIds || []).length && branch.lat === null);
  const [atm, setAtm] = useState((branch.atmIds || []).join(', '));
  const [busy, setBusy] = useState(false);
  const hasGps = branch.lat !== null && branch.lat !== undefined;
  const saveAtm = async () => {
    const ids = [...new Set(atm.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean))];
    await updateSiteDetails(branch.id, { atmIds: ids });
    Alert.alert('Saved', ids.length ? `${ids.length} ATM saved — ATM tab is now in the checklist.` : 'No ATM at this branch.');
  };
  const saveGps = async () => {
    setBusy(true);
    try {
      const l = await getLocation();
      await updateSiteDetails(branch.id, { lat: l.lat, lng: l.lng });
      Alert.alert('Branch location saved', `Lat ${l.lat.toFixed(5)}  Long ${l.lng.toFixed(5)} (±${l.accuracy || '?'} m)`);
    } catch (e) { Alert.alert('GPS', e.message); } finally { setBusy(false); }
  };
  if (!open) return <Pressable onPress={() => setOpen(true)}><Text style={{ color: C.blue, fontWeight: '600', marginTop: 8 }}>✎ Edit ATM IDs / branch location</Text></Pressable>;
  return (
    <View style={{ marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: C.line }}>
      <Field label="ATM IDs at this branch (comma separated, blank = no ATM)" value={atm} onChange={setAtm} placeholder="e.g. S1BW016025, S1BW016026" />
      {!atm.trim() && <Pressable onPress={() => setAtm(String(branch.solId))}><Text style={{ color: C.blue, fontWeight: '600', marginBottom: 8 }}>ATM ID same as SOL ID ({branch.solId}) — tap to use</Text></Pressable>}
      <Btn kind="ghost" small title="Save ATM IDs" onPress={saveAtm} />
      <Muted style={{ marginTop: 10 }}>Branch GPS: {hasGps ? `${Number(branch.lat).toFixed(5)}, ${Number(branch.lng).toFixed(5)}` : 'not set — stand at the branch entrance and save'}</Muted>
      <Btn kind="ghost" small busy={busy} title={hasGps ? '📍 Update branch location to my GPS' : '📍 Save my GPS as branch location'} onPress={saveGps} style={{ marginTop: 6 }} />
      <Pressable onPress={() => setOpen(false)}><Muted style={{ textAlign: 'center', marginTop: 8 }}>Close</Muted></Pressable>
    </View>
  );
}
