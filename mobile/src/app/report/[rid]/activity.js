import { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, Alert } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as S from '../../../lib/store';
import { distanceM, captureGpsPhoto } from '../../../lib/gps';
import { editable, plannedFor } from '../../../lib/reports';
import { validate, allFields, gradientLabel, STATUSES, STATUS_LABEL, NON_EXEC } from '../../../engine/activity';
import { evaluate } from '../../../engine/expr';
import { Screen, Card, Field, Seg, YesNo, Select, Btn, Muted, Row, C, GpsPhoto, Label, Badge } from '../../../lib/ui';

export default function ActivityForm() {
  const { rid, code, area } = useLocalSearchParams();
  const [r, setR] = useState(null);
  const [acts, setActs] = useState(null);
  const [branches, setBranches] = useState([]);
  const [e, setE] = useState(null);
  const [saving, setSaving] = useState(false);
  const tabs = useRef(null);

  useEffect(() => {
    (async () => {
      const rep = await S.getReport(rid); const a = await S.cacheGet('activities');
      setR(rep); setActs(a); setBranches((await S.cacheGet('branches')) || []);
      const cfg = a.activities.find((x) => x.code === code);
      const cur = rep.activities[code + '|' + area];
      const defaults = {};
      allFields(cfg).forEach((f) => { if (f.default !== undefined) defaults[f.key] = f.default; });
      if (cfg.code === '11' && !(cur && cur.values && cur.values.braille)) defaults.braille = (allFields(cfg).find((f) => f.key === 'braille').items || []).map(() => ({ required: true, installed: false }));
      setE(cur ? { ...cur, values: { ...defaults, ...cur.values } } : { applicable: true, status: 'NOT_STARTED', values: defaults, reason: '', remarks: '' });
    })();
  }, [rid, code, area]);

  const cfg = acts ? acts.activities.find((x) => x.code === code) : null;
  const pl = r && cfg ? plannedFor(r, code, area, branches) : { qty: null, fixed: false };
  // engineers only record what was installed — the admin's BOQ figure is not shown in the app (client, 3 Dec)
  const planned = null; void pl;
  const photos = r ? (r.photos || []).filter((p) => p.code === code && p.area === area && (p.kind || 'ACTIVITY') === 'ACTIVITY') : [];
  const entry = e ? { ...e, workArea: area, plannedQty: planned, photos: photos.map((p) => ({ key: p.key, id: p.serverId, uri: p.uri })) } : null;
  const res = cfg && entry ? validate(cfg, entry, { limits: acts.limits }) : null;
  if (!r || !cfg || !e) return <Screen title="Activity"><Muted>Loading…</Muted></Screen>;

  const can = editable(r);
  const list = acts.activities.filter((a) => a.active !== false && a.appliesTo.includes(area));
  const idx = list.findIndex((a) => a.code === code);
  const next = list[idx + 1];
  const setV = (k, v) => setE({ ...e, values: { ...e.values, [k]: v } });
  const nonExec = NON_EXEC.includes(e.status) || e.applicable === false;
  const reasons = e.status === 'NOT_FEASIBLE' ? cfg.notFeasibleReasons : e.status === 'EXISTING' ? cfg.existingReasons : cfg.naReasons;

  const save = async (goNext) => {
    setSaving(true);
    const status = e.applicable === false ? 'NOT_APPLICABLE' : e.status;
    const body = { ...e, status, actualQty: cfg.qtyExpr ? res.qty : e.actualQty, flags: res.issues.filter((i) => i.level === 'flag'), editedAt: new Date().toISOString() };
    await S.patchReport(rid, (cur) => ({ dirty: true, activities: { ...cur.activities, [code + '|' + area]: body } }));
    // Module 14 follows Module 13 when there is no staircase
    if (code === '13' && status === 'NOT_APPLICABLE') {
      const rep = await S.getReport(rid);
      const s14 = rep.activities['14|' + area];
      if (!s14 || s14.status === 'NOT_STARTED') {
        await S.patchReport(rid, (cur) => ({ activities: { ...cur.activities, ['14|' + area]: { applicable: false, status: 'NOT_APPLICABLE', values: {}, reason: e.reason, remarks: e.remarks || '', editedAt: new Date().toISOString() } } }));
        await S.enqueue('SAVE_ACTIVITY', { localId: rid, code: '14', area });
      }
    }
    await S.enqueue('SAVE_ACTIVITY', { localId: rid, code, area });
    setSaving(false);
    const errs = res.issues.filter((i) => i.level === 'error');
    if (status === 'COMPLETED' && errs.length) Alert.alert('Saved as draft', 'To mark Completed, fix:\n• ' + errs.map((x) => x.msg).join('\n• '));
    if (goNext && next) router.replace(`/report/${rid}/activity?code=${next.code}&area=${area}`);
    else router.back();
  };

  const takePhoto = async (p, gallery) => {
    if (!can) return;
    try {
      const got = await captureGpsPhoto({ kind: 'ACTIVITY', code, area, key: p.key, stage: p.stage, label: p.label }, { gallery, multiple: gallery, fallback: { lat: r.branch.lat, lng: r.branch.lng, address: [r.branch.city || r.branch.district, r.branch.state, r.branch.pin].filter(Boolean).join(', ') } });
      const list = (Array.isArray(got) ? got : got ? [got] : []).map((x) => ({ ...x, append: true }));
      if (!list.length) return;
      // warn when the photo was not taken at this branch (e.g. phone elsewhere, or an old gallery photo)
      const b = r.branch;
      const far = b.lat !== null && b.lat !== undefined ? list.map((x) => (x.lat ? distanceM(x.lat, x.lng, b.lat, b.lng) : null)).filter((d) => d !== null && d > 500) : [];
      const noGps = list.filter((x) => x.source === 'GALLERY_NO_GPS').length;
      if (far.length) Alert.alert('Photo location check', `${far.length} photo(s) were taken ${(Math.max(...far) / 1000).toFixed(1)} km away from ${b.name}. Supervisor will see this.`);
      else if (noGps) Alert.alert('No GPS in photo', `${noGps} gallery photo(s) have no saved location — your current location was used.`);
      // several photos per stage are allowed — each new one is added, nothing is replaced
      await S.patchReport(rid, (cur) => ({ photos: [...cur.photos, ...list] }));
      for (const ph of list) await S.enqueue('UPLOAD_PHOTO', { localId: rid, clientId: ph.clientId });
      setR(await S.getReport(rid));
    } catch (x) { Alert.alert('Photo', x.message); }
  };
  const removePhoto = (ph) => {
    if (!can) return;
    Alert.alert('Remove photo?', ph.label || '', [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: async () => {
      await S.patchReport(rid, (cur) => ({ photos: cur.photos.filter((x) => x.clientId !== ph.clientId) }));
      if (ph.uri) S.deleteLocalFile(ph.uri);
      if (ph.serverId) await S.enqueue('DELETE_PHOTO', { localId: rid, serverId: ph.serverId });
      setR(await S.getReport(rid));
    } }]);
  };
  const photoSlots = nonExec ? [{ key: 'support', label: 'Supporting GPS photo', stage: 'PRE' }] : cfg.photos;

  return (
    <Screen title={cfg.short || cfg.name} sub={`SOL ${r.branch.solId} · ${r.branch.name} · ${area === 'ATM' ? 'ATM' : 'Branch'}`}
      footer={can ? <><Btn kind="ghost" title="Save Draft" busy={saving} onPress={() => save(false)} /><Btn title={next ? 'Save & Next →' : 'Save'} busy={saving} onPress={() => save(true)} /></> : null}>
      <ScrollView ref={tabs} horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
        {list.map((a) => {
          const s = (r.activities[a.code + '|' + area] || {}).status;
          return <Pressable key={a.code} onLayout={a.code === code ? (ev) => tabs.current && tabs.current.scrollTo({ x: Math.max(0, ev.nativeEvent.layout.x - 40), animated: false }) : undefined} onPress={() => router.replace(`/report/${rid}/activity?code=${a.code}&area=${area}`)} style={{ paddingHorizontal: 10, paddingVertical: 6, marginRight: 6, borderRadius: 8, backgroundColor: a.code === code ? C.navy : '#fff', borderWidth: 1, borderColor: C.line }}>
            <Text style={{ color: a.code === code ? '#fff' : C.ink, fontSize: 12, fontWeight: '600' }}>{s && s !== 'NOT_STARTED' ? '✓ ' : ''}{a.short || a.name}</Text>
          </Pressable>;
        })}
      </ScrollView>

      <Card title="Common details">
        <Muted style={{ marginBottom: 10 }}>{r.branch.name} · SOL {r.branch.solId} · {r.branch.city || ''} · Work area: {area === 'ATM' ? 'ATM' : 'Branch'}</Muted>
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}><YesNo label="Applicable" value={e.applicable !== false} onChange={(v) => setE({ ...e, applicable: v, status: v ? (e.status === 'NOT_APPLICABLE' ? 'NOT_STARTED' : e.status) : 'NOT_APPLICABLE' })} /></View>
          <View style={{ flex: 1 }}><Label>UOM</Label><Text style={{ fontSize: 15, paddingVertical: 10 }}>{cfg.uom}</Text></View>
        </Row>
        <Select label="Work status" req value={STATUS_LABEL[e.applicable === false ? 'NOT_APPLICABLE' : e.status]} options={STATUSES.map((s) => STATUS_LABEL[s])}
          onChange={(l) => { const s = STATUSES.find((x) => STATUS_LABEL[x] === l); setE({ ...e, status: s, applicable: s !== 'NOT_APPLICABLE' }); }} />
        <Row>
          {planned !== null && <View style={{ flex: 1 }}><Field label="Planned qty (BOQ)" value={planned} editable={false} /></View>}
          <View style={{ flex: 1 }}>
            {cfg.billable === false ? <Field label="Actual installed" value="—" editable={false} />
              : cfg.qtyExpr ? <Field label="Actual installed (auto)" value={nonExec ? 0 : res.qty} editable={false} />
                : <Field label="Actual installed" req keyboard="num" value={e.actualQty} onChange={(v) => setE({ ...e, actualQty: v })} />}
          </View>
        </Row>
        {nonExec && <Select label="Reason" req value={e.reason} options={reasons || []} onChange={(v) => setE({ ...e, reason: v })} />}
        {e.status === 'COMPLETED' && <Muted>Completion date recorded automatically when status is Completed.</Muted>}
      </Card>

      {!nonExec && (cfg.sections || []).filter((sec) => shown(sec, res)).map((sec) => (
        <Card key={sec.title} title={sec.title}>
          {sec.fields.filter((f) => shown(f, res)).map((f) => <FieldInput key={f.key} f={f} v={e.values[f.key]} set={(v) => setV(f.key, v)} res={res} can={can} />)}
        </Card>
      ))}

      {!nonExec && res.checks.some((c) => c.relevant) && (
        <Card title="Compliance check">
          {res.checks.filter((c) => c.relevant).map((c) => <Row key={c.key} style={{ marginBottom: 6 }}><Text style={{ flex: 1 }}>{c.label}</Text><Badge c={c.pass ? 'green' : c.level === 'error' ? 'red' : 'amber'}>{c.pass ? 'OK' : c.level === 'error' ? 'Fix' : 'Flag – review'}</Badge></Row>)}
          {res.checks.some((c) => c.relevant && !c.pass && c.level === 'flag') && <Muted style={{ marginTop: 4 }}>Supervisor will review flagged items.</Muted>}
        </Card>
      )}

      <Card title={nonExec ? (e.status === 'NOT_APPLICABLE' ? 'Supporting photo (optional)' : 'Supporting photo') : 'GPS photos'}>
        {photoSlots.map((p, i) => {
          const have = photos.filter((x) => x.key === p.key);
          return (
            <View key={p.key} style={{ marginBottom: 12 }}>
              <Text style={{ fontWeight: '700', marginBottom: 6 }}>{i + 1}. {p.label}{p.required === false || (nonExec && e.status === 'NOT_APPLICABLE') ? ' (optional)' : ''}{have.length ? `  · ${have.length} photo${have.length > 1 ? 's' : ''}` : ''}</Text>
              {have.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                {have.map((ph, k) => <GpsPhoto key={ph.clientId || k} p={ph} solId={r.branch.solId} label={`${p.label} ${have.length > 1 ? k + 1 : ''}`} onPress={() => removePhoto(ph)} onLong={() => removePhoto(ph)} />)}
              </View>}
              {can && <Row style={{ gap: 8 }}>
                <View style={{ flex: 1 }}><Btn small kind="ghost" title={have.length ? '📷 Add more' : '📷 Camera'} onPress={() => takePhoto(p, false)} /></View>
                <View style={{ flex: 1 }}><Btn small kind="ghost" title="🖼 Gallery" onPress={() => takePhoto(p, true)} /></View>
              </Row>}
            </View>
          );
        })}
        <Muted>You can add several photos at each stage · tap a photo to remove it</Muted>
      </Card>

      {(nonExec || e.remarks || res.issues.some((i) => i.code === 'remarks')) && <Card title="Remarks">
        <Field value={e.remarks} onChange={(v) => setE({ ...e, remarks: v })} multiline placeholder={planned ? `Actual ${res.qty} vs planned ${planned}…` : 'Observations'} editable={can} />
        <Muted>{nonExec ? 'Explain why this item is not done.' : 'Required because a reading is flagged.'}</Muted>
      </Card>}

      {res.issues.length > 0 && (
        <Card title="Before marking Completed">
          {res.issues.map((i, k) => <Text key={k} style={{ color: i.level === 'flag' ? C.amber : C.red, marginBottom: 4 }}>{i.level === 'flag' ? '⚑' : '!'} {i.msg}</Text>)}
        </Card>
      )}
    </Screen>
  );
}

/** Hide a field / section whose showIf is false (e.g. Lift fields until Lift is ticked, Branch-only fields at an ATM). */
function shown(x, res) {
  if (!x.showIf) return true;
  try { return !!evaluate(x.showIf, res.vars || {}); } catch (_e) { return true; }
}

function FieldInput({ f, v, set, res, can }) {
  switch (f.type) {
    case 'number': return <Field label={f.label} unit={f.unit} req={f.required} keyboard="num" value={v} onChange={set} editable={can} />;
    case 'text': return <Field label={f.label} req={f.required} value={v} onChange={set} editable={can} />;
    case 'yesno': return <YesNo label={f.label} req={f.required} value={v} onChange={can ? set : () => {}} />;
    case 'multiselect': {
      const sel = Array.isArray(v) ? v : v ? [v] : [];
      const opts = f.options || [];
      const all = opts.length > 0 && opts.every((o) => sel.includes(o));
      const toggle = (o) => set(sel.includes(o) ? sel.filter((x) => x !== o) : [...sel, o]);
      return (
        <View style={{ marginBottom: 12 }}>
          <Label req={f.required}>{f.label} (select one or more)</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[...opts, 'All'].map((o) => { const on = o === 'All' ? all : sel.includes(o); return (
              <Pressable key={o} disabled={!can} onPress={() => (o === 'All' ? set(all ? [] : [...opts]) : toggle(o))} style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 9, borderWidth: 1, borderColor: on ? C.navy : C.line, backgroundColor: on ? C.navy : '#fff' }}>
                <Text style={{ color: on ? '#fff' : C.ink, fontWeight: '600' }}>{on ? '✓ ' : ''}{o}</Text>
              </Pressable>); })}
          </View>
        </View>
      );
    }
    case 'select': return (f.options || []).length <= 4 ? <Seg label={f.label} req={f.required} options={f.options} value={v} onChange={can ? set : () => {}} /> : <Select label={f.label} req={f.required} options={f.options} value={v} onChange={set} />;
    case 'formula': {
      const c = res.computed[f.key];
      const chk = f.display === 'ratio' ? res.checks.find((x) => x.key === 'gradient') : null;
      return (
        <View style={{ marginBottom: 12 }}>
          <Label>{f.label}{f.unit ? ` (${f.unit.toUpperCase()})` : ''}</Label>
          <View style={{ backgroundColor: '#f1f5f9', borderRadius: 9, padding: 11, flexDirection: 'row' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', flex: 1 }}>{f.display === 'ratio' ? gradientLabel(c) : c ?? '—'}</Text>
            {chk && chk.relevant ? <Text style={{ color: chk.pass ? C.green : C.amber, fontWeight: '700' }}>{chk.pass ? '✓' : '⚑'}</Text> : null}
          </View>
        </View>
      );
    }
    case 'rows': {
      const rows = Array.isArray(v) ? v : [];
      const upd = (i, k, val) => { const a = rows.map((x) => ({ ...x })); a[i][k] = val; set(a); };
      return (
        <View style={{ marginBottom: 12 }}>
          <Label req={f.required}>{f.label}</Label>
          {rows.map((row, i) => (
            <View key={i} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 10, marginBottom: 8 }}>
              <Row style={{ marginBottom: 6 }}><Text style={{ fontWeight: '700', flex: 1 }}>#{i + 1}</Text>
                <Text style={{ fontWeight: '700', color: f.rowResult ? ({ Pass: C.green, Fail: C.red, Review: C.amber }[f.rowResult[res.rowResults[f.key]?.[i]]] || C.ink) : C.ink }}>
                  {f.rowResult ? f.rowResult[res.rowResults[f.key]?.[i]] : Math.round((res.rowResults[f.key]?.[i] || 0) * 100) / 100}</Text>
                {can && <Pressable onPress={() => set(rows.filter((_, j) => j !== i))}><Text style={{ color: C.red, marginLeft: 10 }}>✕</Text></Pressable>}</Row>
              {(f.rowFields || []).map((rf) => rf.type === 'number' ? <Field key={rf.key} label={rf.label} keyboard="num" value={row[rf.key]} onChange={(x) => upd(i, rf.key, x)} editable={can} />
                : rf.type === 'yesno' ? <YesNo key={rf.key} label={rf.label} value={row[rf.key]} onChange={(x) => upd(i, rf.key, x)} />
                  : rf.type === 'select' ? <Select key={rf.key} label={rf.label} options={rf.options} value={row[rf.key]} onChange={(x) => upd(i, rf.key, x)} />
                    : <Field key={rf.key} label={rf.label} value={row[rf.key]} onChange={(x) => upd(i, rf.key, x)} editable={can} />)}
            </View>
          ))}
          {can && <Btn small kind="ghost" title="＋ Add" onPress={() => set([...rows, {}])} style={{ alignSelf: 'flex-start' }} />}
          {res.computed[f.key + '_total'] !== undefined && !f.rowResult ? <Text style={{ marginTop: 6, fontWeight: '700' }}>Total: {res.computed[f.key + '_total']}</Text> : null}
        </View>
      );
    }
    case 'checklist': {
      const items = Array.isArray(v) ? v : [];
      const upd = (i, k, val) => { const a = (f.items || []).map((_, j) => ({ ...(items[j] || { required: true, installed: false }) })); a[i][k] = val; set(a); };
      return (
        <View style={{ marginBottom: 12 }}>
          {(f.items || []).map((it, i) => (
            <Row key={it} style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: '#f1f5f9' }}>
              <Text style={{ flex: 1, fontWeight: '600' }}>{i + 1}. {it}</Text>
              <Pressable onPress={() => can && upd(i, 'installed', true)}><Badge c={items[i]?.installed ? 'green' : 'grey'}>{items[i]?.installed ? '✓ Installed' : 'Installed'}</Badge></Pressable>
              <Pressable onPress={() => can && upd(i, 'installed', false)}><Badge c={!items[i]?.installed ? 'red' : 'grey'}>Not installed</Badge></Pressable>
            </Row>
          ))}
          <Text style={{ marginTop: 6, fontWeight: '700' }}>{res.computed[f.key + '_installed']}/{(f.items || []).length} installed</Text>
          <Muted>The set is counted when all {(f.items || []).length} are installed.</Muted>
        </View>
      );
    }
    default: return null;
  }
}
