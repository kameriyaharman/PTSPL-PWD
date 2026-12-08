import { useState } from 'react';
import { View, Text, KeyboardAvoidingView, Platform, Pressable, Image } from 'react-native';
import { router } from 'expo-router';
import * as Application from 'expo-application';
import { api, saveSession, setServer as saveServer, getSession, DEFAULT_SERVER } from '../lib/api';
import { startAutoSync, syncNow } from '../lib/sync';
import { Field, Btn, C, Muted } from '../lib/ui';

export default function Login() {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServer] = useState(getSession().server || DEFAULT_SERVER);
  const [showServer, setShowServer] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr('');
    try {
      await saveServer(server.trim());
      const r = await api('/auth/login', { method: 'POST', body: { login: login.trim(), password, client: 'app', deviceId: Application.getAndroidId ? Application.getAndroidId() : null } });
      await saveSession(r.token, r.user, server.trim());
      startAutoSync(); syncNow({ full: true });
      router.replace('/');
    } catch (e) { setErr(e.status === 0 ? 'Cannot reach server — check internet (first login needs network)' : e.message); } finally { setBusy(false); }
  };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.navy, justifyContent: 'center', padding: 22 }}>
      <View style={{ backgroundColor: '#fff', borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, marginBottom: 18 }}>
        <Image source={require('../../assets/ptspl-logo.png')} style={{ width: '100%', height: 80 }} resizeMode="contain" accessibilityLabel="Premium Tech Solutions Pvt. Ltd." />
      </View>
      <Text style={{ color: '#fff', fontSize: 24, fontWeight: '800' }}>PWD Accessibility App</Text>
      <Text style={{ color: '#94a3b8', marginBottom: 24 }}>PTSPL · Equitas SFB · Branch & ATM</Text>
      <View style={{ backgroundColor: '#fff', borderRadius: 14, padding: 18 }}>
        {err ? <Text style={{ color: C.red, marginBottom: 10 }}>{err}</Text> : null}
        <Field label="Employee ID / Email" req value={login} onChange={setLogin} placeholder="ENG014 · harman@ptspl.in" />
        <Field label="Password" req secure value={password} onChange={setPassword} />
        {showServer && <Field label="Server URL" value={server} onChange={setServer} />}
        <Btn title="Login" onPress={go} busy={busy} disabled={!login || !password} />
        <Muted style={{ marginTop: 12 }}>📴 Works offline — data saved on phone, auto-sync when network returns</Muted>
      </View>
      <Pressable onPress={() => setShowServer(!showServer)}><Text style={{ color: '#64748b', textAlign: 'center', marginTop: 16, fontSize: 12 }}>Server settings</Text></Pressable>
    </KeyboardAvoidingView>
  );
}
