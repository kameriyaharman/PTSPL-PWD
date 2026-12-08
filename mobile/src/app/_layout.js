import { useEffect, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Stack, router } from 'expo-router';
import { Alert } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { loadSession, setKickedHandler } from '../lib/api';
import { startAutoSync, syncNow } from '../lib/sync';

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setKickedHandler((msg) => {
      router.replace('/login');
      Alert.alert('Logged out', (msg || 'This ID was logged in on another device.') + '\nData saved on this phone is kept and syncs when you login again.');
    });
    (async () => {
      const s = await loadSession();
      setReady(true);
      if (s.token) { startAutoSync(); syncNow({ full: true }); }
    })();
  }, []);
  if (!ready) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0f2a4a' }}><ActivityIndicator color="#fff" /></View>;
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }} />
    </SafeAreaProvider>
  );
}
