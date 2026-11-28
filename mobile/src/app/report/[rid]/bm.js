import { useCallback, useEffect, useState } from 'react';
import { View, Text, Alert, Modal, Pressable } from 'react-native';
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { WebView } from 'react-native-webview';
import NetInfo from '@react-native-community/netinfo';
import * as S from '../../../lib/store';
import { api } from '../../../lib/api';
import { syncNow } from '../../../lib/sync';
import { captureGpsPhoto } from '../../../lib/gps';
import { consolidate, finalValidation, editable } from '../../../lib/reports';
import { Screen, Card, Field, Btn, Muted, Row, C, Select, Badge, GpsPhoto, Label } from '../../../lib/ui';

const SITE = ['Completed', 'Completed with exceptions', 'Partially completed', 'Work pending'];
const SIG_HTML = `<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"></head><body style="margin:0;background:#fff">
<canvas id="c" style="width:100vw;height:220px;border-bottom:1px dashed #94a3b8;touch-action:none"></canvas>
<div style="display:flex;gap:8px;padding:10px"><button onclick="clr()" style="flex:1;padding:12px">Clear</button><button onclick="done()" style="flex:1;padding:12px;background:#0f2a4a;color:#fff;border:0;border-radius:8px">Use signature</button></div>
<script>var c=document.getElementById('c'),x=c.getContext('2d'),d=false,used=false;c.width=c.clientWidth*2;c.height=440;x.scale(2,2);x.lineWidth=2.2;x.lineCap='round';x.strokeStyle='#0f172a';
function p(e){var r=c.getBoundingClientRect(),t=e.touches?e.touches[0]:e;return[t.clientX-r.left,t.clientY-r.top]}
c.addEventListener('touchstart',function(e){d=true;used=true;var q=p(e);x.beginPath();x.moveTo(q[0],q[1]);e.preventDefault()});
c.addEventListener('touchmove',function(e){if(!d)return;var q=p(e);x.lineTo(q[0],q[1]);x.stroke();e.preventDefault()});
c.addEventListener('touchend',function(){d=false});
function clr(){x.clearRect(0,0,c.width,c.height);used=false}
function done(){if(!used)return;window.ReactNativeWebView.postMessage(c.toDataURL('image/png'))}</script></body></html>`;

export default function BmSubmit() {
  const { rid } = useLocalSearchParams();
  const [r, setR] = useState(null);
  const [acts, setActs] = useState(null);
  const [bm, setBm] = useState({});
  const [sig, setSig] = useState(false);
  const [busy, setBusy] = useState(false);
  const [xReq, setXReq] = useState(null);
  const load = useCallback(async () => { const rep = await S.getReport(rid); setR(rep); setBm(rep.bm || {}); setActs(await S.cacheGet('activities')); }, [rid]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => S.subscribe(async () => setR(await S.getReport(rid))), [rid]);
  if (!r || !acts) return <Screen title="BM Verification"><Muted>Loading…</Muted></Screen>;
  const can = editable(r);
  const c = consolidate(r, acts.activities, acts.limits);
  const v = finalValidation(r, acts.activities, acts.limits);
  const sheets = r.photos.filter((p) => p.kind === 'SIGNED_SHEET');
  const sign = r.photos.find((p) => p.kind === 'BM_SIGN');
  const pendingWork = c.lines.filter((l) => ['NOT_STARTED', 'WIP'].includes(l.res.status)).length;

  const saveBm = async (extra = {}) => {
    await S.patchReport(rid, { bm, ...extra });
    await S.enqueue('UPDATE_REPORT', { localId: rid, body: { bm, siteStatus: extra.siteStatus ?? r.siteStatus, remarks: extra.remarks ?? r.remarks } });
  };
  const onSig = async (dataUrl) => {
    setSig(false);
    const uri = await S.writeBase64Png(dataUrl.split(',')[1]);
    const ph = { clientId: S.uid(), uri, kind: 'BM_SIGN', label: 'BM signature', takenAt: new Date().toISOString() };
    await S.patchReport(rid, (cur) => ({ bm, bmSignedAt: new Date().toISOString(), photos: [...cur.photos.filter((p) => p.kind !== 'BM_SIGN'), ph] }));
    await S.enqueue('UPDATE_REPORT', { localId: rid, body: { bm } });
    await S.enqueue('UPLOAD_PHOTO', { localId: rid, clientId: ph.clientId });
    await S.enqueue('UPDATE_REPORT', { localId: rid, body: { bmAcknowledge: true } });
  };
  const addSheet = async (gallery) => {
    try {
      const ph = await captureGpsPhoto({ kind: 'SIGNED_SHEET', label: sheets.length ? 'BM Work Completion & Sign-off' : 'Material Utilisation sheet (signed + stamped)' }, { gallery });
      if (!ph) return;
      await S.patchReport(rid, (cur) => ({ photos: [...cur.photos, { ...ph, lat: undefined }] }));
      await S.enqueue('UPLOAD_PHOTO', { localId: rid, clientId: ph.clientId });
    } catch (e) { Alert.alert('Upload', e.message); }
  };
  const requestException = async (issue, reason, installBy) => {
    const body = { clientId: S.uid(), activityCode: issue.code, workArea: issue.area, reason, installBy: installBy || null };
    await S.patchReport(rid, (cur) => ({ exceptions: [...(cur.exceptions || []), { ...body, decision: 'PENDING' }] }));
    await S.enqueue('EXCEPTION', { localId: rid, body });
    setXReq(null);
  };
  const submit = async () => {
    const net = await NetInfo.fetch();
    if (!net.isConnected) return Alert.alert('Offline', 'Everything is saved on the phone. Submit needs network — try again when connected.');
    setBusy(true);
    try {
      await syncNow();
      const q = await S.queue();
      const mine = q.filter((x) => x.payload.localId === rid);
      if (mine.length) throw new Error(`${mine.length} records still syncing${mine.some((x) => x.failed) ? ' (some failed: ' + mine.find((x) => x.failed).error + ')' : ''}. Wait and retry.`);
      const rep = await S.getReport(rid);
      const out = await api(`/reports/${rep.serverId}/submit`, { method: 'POST' });
      const full = await api('/reports/' + rep.serverId);
      await S.saveReport(S.fromServer(full, { ...rep, dirty: false }));
      Alert.alert('Submitted for approval', `${out.reportNo}\n\nNext: supervisor approval → central team verifies signed sheets → locked 🔒 → finance billing`, [{ text: 'Back to Home', onPress: () => router.replace('/') }]);
    } catch (e) {
      const iss = e.data && e.data.validation ? e.data.validation.issues.map((i) => `${i.activityCode} ${i.name} ${i.workArea}: ${i.msg}`).join('\n') : '';
      Alert.alert('Cannot submit', e.message + (iss ? '\n\n' + iss : ''));
    } finally { setBusy(false); }
  };

  return (
    <Screen title="BM Verification" sub={`Module 20–21 · SOL ${r.branch.solId} · ${r.reportNo}`}
      footer={can ? <><Btn kind="ghost" title="Save Draft" onPress={() => saveBm()} /><Btn kind="green" title="Submit for Approval" busy={busy} disabled={!v.ok} onPress={submit} /></> : null}>
      <Card title="Branch manager details">
        <Field label="BM name" req value={bm.name} onChange={(x) => setBm({ ...bm, name: x })} editable={can} />
        <Field label="Employee no." req value={bm.empNo} onChange={(x) => setBm({ ...bm, empNo: x })} editable={can} />
        <Field label="Mobile" req keyboard="phone" value={bm.mobile} onChange={(x) => setBm({ ...bm, mobile: x })} editable={can} />
        <Row><Text style={{ flex: 1 }}>Pending work</Text><Text style={{ fontWeight: '700' }}>{pendingWork} item(s)</Text></Row>
      </Card>
      <Card title="Activity-wise quantities (review)">
        {c.materials.map((m) => <Row key={m.material} style={{ marginBottom: 5 }}><Text style={{ flex: 1 }}>{m.material}</Text><Text style={{ fontWeight: '700' }}>{m.total} {m.uom}</Text></Row>)}
      </Card>
      <Card title="BM remarks & digital signature">
        <Field value={bm.remarks} onChange={(x) => setBm({ ...bm, remarks: x })} multiline placeholder="Work done satisfactorily…" editable={can} />
        {sign ? <View style={{ width: '60%' }}><GpsPhoto p={sign} label="BM signature" /></View> : null}
        {r.bmSignedAt ? <Badge c="green">✓ Acknowledged {new Date(r.bmSignedAt).toLocaleString()}</Badge> : <Muted>BM must review all quantities above before signing.</Muted>}
        {can && <Btn small kind="ghost" title={sign ? 'Re-sign' : '✍ BM signs here'} onPress={() => setSig(true)} style={{ marginTop: 10, alignSelf: 'flex-start' }} />}
      </Card>
      <Card title="Upload physically signed sheets">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          {sheets.map((p) => <GpsPhoto key={p.clientId} p={p} label={p.label} />)}
        </View>
        {can && <Row><Btn small kind="ghost" title="📷 Scan / photo" onPress={() => addSheet(false)} /><Btn small kind="ghost" title="🖼 From gallery" onPress={() => addSheet(true)} /></Row>}
        <Muted style={{ marginTop: 6 }}>Material Utilisation sheet + BM Work Completion & Sign-off, signed & stamped.</Muted>
      </Card>
      <Card title="Overall">
        <Select label="Site status" value={r.siteStatus} options={SITE} onChange={(x) => saveBm({ siteStatus: x })} />
        <Field label="Remarks" value={r.remarks} onChange={(x) => S.patchReport(rid, { remarks: x })} multiline editable={can} />
      </Card>
      <Card title="Final validation">
        {v.issues.map((i, k) => (
          <Row key={k} style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: '#f1f5f9' }}>
            <Text style={{ color: C.red, fontWeight: '800' }}>!</Text>
            <View style={{ flex: 1 }}><Text style={{ fontWeight: '600' }}>{i.code} {i.name}{i.area !== 'ALL' ? ` · ${i.area === 'ATM' ? 'ATM' : 'Branch'}` : ''}</Text><Muted>{i.msg}</Muted></View>
            {i.code !== '20' && can ? <>
              <Pressable onPress={() => router.push(`/report/${rid}/activity?code=${i.code}&area=${i.area}`)}><Text style={{ color: C.blue, fontWeight: '700' }}>Fix ›</Text></Pressable>
              <Pressable onPress={() => setXReq(i)}><Text style={{ color: C.amber, fontWeight: '700', marginLeft: 8 }}>Exception</Text></Pressable></> : null}
          </Row>
        ))}
        {v.flags.map((f, k) => <Text key={'f' + k} style={{ color: C.amber, marginTop: 4 }}>⚑ {f.code} {f.name}: {f.msg}</Text>)}
        {(r.exceptions || []).map((x, k) => <Text key={'x' + k} style={{ marginTop: 4 }}>Exception {x.activityCode} {x.workArea}: <Text style={{ fontWeight: '700' }}>{x.decision}</Text> — {x.reason}</Text>)}
        {v.ok ? <Text style={{ color: C.green, fontWeight: '700', marginTop: 6 }}>✓ All checks passed — ready to submit</Text> : <Muted style={{ marginTop: 6 }}>Incomplete report cannot be submitted. Fix the items above, or request a supervisor exception.</Muted>}
      </Card>

      <Modal visible={sig} animationType="slide" onRequestClose={() => setSig(false)}>
        <View style={{ flex: 1, paddingTop: 40, backgroundColor: '#fff' }}>
          <Text style={{ fontSize: 17, fontWeight: '800', padding: 14 }}>BM digital signature — {bm.name || ''}</Text>
          <WebView originWhitelist={['*']} source={{ html: SIG_HTML }} onMessage={(ev) => onSig(ev.nativeEvent.data)} style={{ flex: 1 }} />
          <Btn kind="ghost" title="Cancel" onPress={() => setSig(false)} style={{ margin: 14, flex: 0 }} />
        </View>
      </Modal>
      {xReq && <ExceptionModal issue={xReq} onClose={() => setXReq(null)} onSave={requestException} />}
    </Screen>
  );
}

function ExceptionModal({ issue, onClose, onSave }) {
  const [reason, setReason] = useState('');
  const [date, setDate] = useState('');
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,.5)', justifyContent: 'center', padding: 18 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 14, padding: 16 }}>
          <Text style={{ fontWeight: '800', fontSize: 16, marginBottom: 8 }}>Request exception · {issue.code} {issue.name}</Text>
          <Field label="Reason" req value={reason} onChange={setReason} multiline placeholder="Material delay, install by 05 Dec" />
          <Field label="Install by (YYYY-MM-DD)" value={date} onChange={setDate} placeholder="2026-12-05" />
          <Label>Supervisor decides; executed qty stays 0 in billing until revision.</Label>
          <Row style={{ marginTop: 10 }}><Btn kind="ghost" title="Cancel" onPress={onClose} /><Btn title="Request" disabled={!reason} onPress={() => onSave(issue, reason, /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null)} /></Row>
        </View>
      </View>
    </Modal>
  );
}
