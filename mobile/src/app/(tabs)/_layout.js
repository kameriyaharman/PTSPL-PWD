import { Text } from 'react-native';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { getSession } from '../../lib/api';
import { C } from '../../lib/ui';

const icon = (e) => {
  const TabIcon = ({ color }) => <Text style={{ fontSize: 18, color }}>{e}</Text>;
  TabIcon.displayName = 'TabIcon';
  return TabIcon;
};

export default function TabsLayout() {
  const { token, user } = getSession();
  if (!token || !user) return <Redirect href="/login" />;
  const eng = user.role === 'ENGINEER';
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: C.navy, tabBarInactiveTintColor: '#94a3b8', tabBarLabelStyle: { fontSize: 11, fontWeight: '600' } }}>
      <Tabs.Screen name="index" options={{ title: eng ? 'Home' : 'Dashboard', tabBarIcon: icon(eng ? '⌂' : '▦') }} />
      <Tabs.Screen name="sites" options={{ title: 'My Sites', tabBarIcon: icon('📍'), href: eng ? undefined : null }} />
      <Tabs.Screen name="states" options={{ title: 'States', tabBarIcon: icon('🗺'), href: eng ? null : undefined }} />
      <Tabs.Screen name="team" options={{ title: 'Engineers', tabBarIcon: icon('👷'), href: eng ? null : undefined }} />
      <Tabs.Screen name="reports" options={{ title: eng ? 'Reports' : 'Approvals', tabBarIcon: icon(eng ? '📄' : '✔') }} />
      <Tabs.Screen name="more" options={{ title: eng ? 'More' : 'Profile', tabBarIcon: icon('👤') }} />
    </Tabs>
  );
}
