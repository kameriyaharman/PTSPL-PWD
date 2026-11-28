import { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, StyleSheet, Image, ActivityIndicator, Modal, FlatList } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { photoUrl } from './api';
import { stamp } from './gps';
import * as S from './store';

export const C = { navy: '#0f2a4a', navy2: '#163a63', bg: '#f4f6fa', card: '#fff', ink: '#0f172a', muted: '#64748b', line: '#e2e8f0', blue: '#2563eb', green: '#16a34a', red: '#dc2626', amber: '#d97706', teal: '#0d9488', purple: '#7c3aed' };

export function Screen({ title, sub, children, right, scroll = true, footer }) {
  const ins = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[st.head, { paddingTop: ins.top + 8 }]}>
        <View style={{ flex: 1 }}>
          {sub ? <Text style={st.headSub} numberOfLines={1}>{sub}</Text> : null}
          <Text style={st.headTitle} numberOfLines={1}>{title}</Text>
        </View>
        {right}
      </View>
      {scroll ? <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">{children}</ScrollView> : <View style={{ flex: 1 }}>{children}</View>}
      {footer ? <View style={[st.footer, { paddingBottom: ins.bottom + 8 }]}>{footer}</View> : null}
    </View>
  );
}

export const Card = ({ children, style, title }) => (
  <View style={[st.card, style]}>{title ? <Text style={st.cardTitle}>{title}</Text> : null}{children}</View>
);

export function Btn({ title, onPress, kind = 'primary', disabled, busy, small, style }) {
  const bg = { primary: C.navy, green: C.green, red: '#fff', ghost: '#fff' }[kind];
  const fg = { primary: '#fff', green: '#fff', red: C.red, ghost: C.navy }[kind];
  return (
    <Pressable onPress={disabled || busy ? null : onPress} style={({ pressed }) => [st.btn, small && st.btnSm, { backgroundColor: bg, borderColor: kind === 'red' ? '#fecaca' : kind === 'ghost' ? C.line : bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontWeight: '700', fontSize: small ? 13 : 15 }}>{title}</Text>}
    </Pressable>
  );
}

export function Label({ children, req }) { return <Text style={st.label}>{children}{req ? ' *' : ''}</Text>; }

export function Field({ label, req, value, onChange, unit, keyboard, multiline, placeholder, editable = true, secure }) {
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Label req={req}>{label}{unit ? ` (${unit.toUpperCase()})` : ''}</Label> : null}
      <TextInput style={[st.input, multiline && { minHeight: 70, textAlignVertical: 'top' }, !editable && { backgroundColor: '#f1f5f9' }]} value={value === undefined || value === null ? '' : String(value)}
        onChangeText={onChange} keyboardType={keyboard === 'num' ? 'decimal-pad' : keyboard === 'phone' ? 'phone-pad' : 'default'} multiline={multiline} placeholder={placeholder} placeholderTextColor="#94a3b8" editable={editable} secureTextEntry={secure} autoCapitalize="none" />
    </View>
  );
}

export function Seg({ label, req, options, value, onChange, labels }) {
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Label req={req}>{label}</Label> : null}
      <View style={st.seg}>
        {options.map((o, i) => {
          const on = value === o;
          return <Pressable key={String(o)} onPress={() => onChange(o)} style={[st.segBtn, on && st.segOn]}><Text style={[st.segTxt, on && { color: '#fff' }]}>{labels ? labels[i] : String(o)}</Text></Pressable>;
        })}
      </View>
    </View>
  );
}

export const YesNo = ({ label, req, value, onChange }) => (
  <Seg label={label} req={req} options={[true, false]} labels={['Yes', 'No']} value={value === true || value === 'yes' ? true : value === false || value === 'no' ? false : undefined} onChange={onChange} />
);

export function Select({ label, req, value, options, onChange, placeholder = 'Select…' }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Label req={req}>{label}</Label> : null}
      <Pressable style={st.input} onPress={() => setOpen(true)}><Text style={{ color: value ? C.ink : '#94a3b8' }}>{value || placeholder}  ▾</Text></Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={st.modalBg} onPress={() => setOpen(false)}>
          <View style={st.sheet}>
            <Text style={st.cardTitle}>{label}</Text>
            <FlatList data={options} keyExtractor={(o) => String(o)} renderItem={({ item }) => (
              <Pressable style={st.opt} onPress={() => { onChange(item); setOpen(false); }}><Text style={{ fontSize: 15, color: item === value ? C.blue : C.ink, fontWeight: item === value ? '700' : '400' }}>{item}</Text></Pressable>
            )} />
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const BC = { green: ['#dcfce7', '#15803d'], red: ['#fee2e2', '#b91c1c'], amber: ['#fef3c7', '#b45309'], blue: ['#dbeafe', '#1d4ed8'], grey: ['#f1f5f9', '#475569'], teal: ['#ccfbf1', '#0f766e'], purple: ['#ede9fe', '#6d28d9'] };
export const Badge = ({ children, c = 'grey' }) => <View style={[st.badge, { backgroundColor: BC[c][0] }]}><Text style={{ color: BC[c][1], fontSize: 11.5, fontWeight: '700' }}>{children}</Text></View>;

export const STATUS_C = { COMPLETED: 'green', WIP: 'amber', NOT_STARTED: 'grey', EXISTING: 'blue', NOT_FEASIBLE: 'red', NOT_APPLICABLE: 'grey' };
export const REPORT_C = { DRAFT: ['Draft', 'amber'], SUBMITTED: ['Submitted', 'blue'], RETURNED: ['Returned', 'red'], APPROVED: ['Approved', 'teal'], VERIFIED_LOCKED: ['Locked 🔒', 'green'], BILLED: ['Billed', 'purple'], SUPERSEDED: ['Superseded', 'grey'] };

export function Row({ children, style }) { return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>{children}</View>; }
export const Muted = ({ children, style }) => <Text style={[{ color: C.muted, fontSize: 12.5 }, style]}>{children}</Text>;

/** Photo tile with the same GPS overlay the server burns into the image. */
export function GpsPhoto({ p, label, solId, onPress, onLong }) {
  const src = p && (p.uri ? { uri: p.uri } : p.serverId ? { uri: photoUrl(p.serverId) } : null);
  return (
    <Pressable onPress={onPress} onLongPress={onLong} style={st.photo}>
      {src ? (
        <View>
          <Image source={src} style={{ width: '100%', aspectRatio: 4 / 3, backgroundColor: '#cbd5e1' }} />
          {p.stage ? <View style={[st.stage, { backgroundColor: { PRE: C.blue, WIP: C.amber, POST: C.green }[p.stage] || C.muted }]}><Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>{p.stage}</Text></View> : null}
          {p.uri && p.lat ? <View style={st.overlay}><Text style={st.ovTxt} numberOfLines={1}>{p.address}</Text><Text style={st.ovTxt}>Lat {Number(p.lat).toFixed(4)}° Long {Number(p.lng).toFixed(4)}° · {p.accuracy || '?'}m</Text><Text style={st.ovTxt}>{stamp(p.takenAt)}{solId ? ' · SOL ' + solId : ''}</Text></View> : null}
          {!p.serverId ? <View style={st.pending}><Text style={{ fontSize: 10, color: '#fff' }}>⟳ not synced</Text></View> : null}
        </View>
      ) : (
        <View style={st.empty}><Text style={{ fontSize: 26 }}>📷</Text><Text style={{ color: C.muted, fontSize: 11 }}>GPS photo</Text></View>
      )}
      <Text style={st.photoLbl} numberOfLines={2}>{label}</Text>
    </Pressable>
  );
}

/** Live count of the sync queue, for headers. */
export function useQueueCount() {
  const [n, setN] = useState(0);
  useEffect(() => { const f = async () => setN((await S.queue()).length); f(); return S.subscribe(f); }, []);
  return n;
}

export const st = StyleSheet.create({
  head: { backgroundColor: C.navy, paddingHorizontal: 16, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  headTitle: { color: '#fff', fontSize: 19, fontWeight: '700' },
  headSub: { color: '#94a3b8', fontSize: 12 },
  footer: { flexDirection: 'row', gap: 10, padding: 12, backgroundColor: '#fff', borderTopWidth: 1, borderColor: C.line },
  card: { backgroundColor: C.card, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: C.line },
  cardTitle: { fontSize: 12, fontWeight: '800', color: C.muted, letterSpacing: 0.6, marginBottom: 10, textTransform: 'uppercase' },
  btn: { paddingVertical: 13, paddingHorizontal: 16, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, flexGrow: 1, flexShrink: 1, minHeight: 48 },
  btnSm: { paddingVertical: 8, paddingHorizontal: 12, flexGrow: 0, minHeight: 36 },
  label: { fontSize: 11.5, fontWeight: '800', color: C.muted, marginBottom: 5, letterSpacing: 0.4, textTransform: 'uppercase' },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 9, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15, backgroundColor: '#fff', color: C.ink },
  seg: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  segBtn: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: 9, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff' },
  segOn: { backgroundColor: C.navy, borderColor: C.navy },
  segTxt: { fontSize: 14, color: C.ink, fontWeight: '600' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, alignSelf: 'flex-start' },
  modalBg: { flex: 1, backgroundColor: 'rgba(15,23,42,.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '70%' },
  opt: { paddingVertical: 13, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  photo: { width: '48.5%', backgroundColor: '#fff', borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: C.line, marginBottom: 10 },
  photoLbl: { fontSize: 12, padding: 6, color: C.ink, fontWeight: '600' },
  empty: { aspectRatio: 4 / 3, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc', borderBottomWidth: 1, borderColor: C.line, borderStyle: 'dashed' },
  overlay: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,.55)', padding: 4 },
  ovTxt: { color: '#fff', fontSize: 8.5 },
  stage: { position: 'absolute', top: 5, right: 5, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  pending: { position: 'absolute', top: 5, left: 5, backgroundColor: 'rgba(217,119,6,.9)', paddingHorizontal: 5, paddingVertical: 2, borderRadius: 4 },
  listItem: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: C.line, flexDirection: 'row', alignItems: 'center', gap: 12 },
  kpiBox: { flex: 1, backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: C.line },
  kpiV: { fontSize: 24, fontWeight: '800', color: C.ink },
  kpiL: { fontSize: 11.5, color: C.muted },
});

export const Kpi = ({ l, v, c }) => <View style={st.kpiBox}><Text style={[st.kpiV, c && { color: c }]}>{v ?? '—'}</Text><Text style={st.kpiL}>{l}</Text></View>;
