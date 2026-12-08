import { useState } from 'react';
import { Alert } from 'react-native';
import { router } from 'expo-router';
import { api } from '../../lib/api';
import { Screen, Card, Field, Btn, Muted } from '../../lib/ui';

/** Any user changes their own password (needs internet). */
export default function ChangePassword() {
  const [v, setV] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const ok = v.current && v.next.length >= 8 && v.next === v.confirm;
  const save = async () => {
    setBusy(true);
    try {
      await api('/auth/change-password', { method: 'POST', body: { current: v.current, next: v.next } });
      Alert.alert('Password changed', 'Use the new password next time you login.'); router.back();
    } catch (e) { Alert.alert('Not changed', e.status === 0 ? 'No internet — try again when online' : e.message); } finally { setBusy(false); }
  };
  return (
    <Screen title="Change password" footer={<Btn title={busy ? 'Saving…' : 'Change password'} disabled={!ok || busy} onPress={save} />}>
      <Card>
        <Field label="Current password" req secure value={v.current} onChange={(x) => setV({ ...v, current: x })} />
        <Field label="New password (min 8 characters)" req secure value={v.next} onChange={(x) => setV({ ...v, next: x })} />
        <Field label="Confirm new password" req secure value={v.confirm} onChange={(x) => setV({ ...v, confirm: x })} />
        {v.confirm && v.next !== v.confirm ? <Muted>New passwords do not match.</Muted> : <Muted>Needs internet. Forgot your password? Ask the admin to reset it.</Muted>}
      </Card>
    </Screen>
  );
}
