import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Tabs, useRouter, useSegments } from 'expo-router';
import { useEffect } from 'react';
import { Animated, BackHandler, Dimensions, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';

import { T } from '../../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, gradients, useAccent } from '../../theme';
import { hapticsLight } from '../../lib/haptics';
import { WalkthroughTarget } from '../../walkthrough/target';

// Tab switches pan left/right: each scene translates by its progress relative
// to the active tab (-1 left … +1 right), so the incoming screen slides in from
// the direction of the tapped tab and the outgoing one slides out the other way.
const TAB_SLIDE = Dimensions.get('window').width;

const tabSceneStyleInterpolator = ({ current: { progress } }: { current: { progress: Animated.Value } }) => ({
  sceneStyle: {
    transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, TAB_SLIDE] }) }],
  },
});

const tabTransitionSpec = {
  animation: 'timing' as const,
  config: { duration: 180, easing: Easing.out(Easing.cubic) },
};

type RouteName = 'home' | 'workouts' | 'log' | 'progress' | 'profile';

const TAB_META: { name: RouteName; label: string; icon: React.ComponentProps<typeof Ionicons>['name']; iconActive: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { name: 'home', label: 'Home', icon: 'home-outline', iconActive: 'home' },
  { name: 'workouts', label: 'Workouts', icon: 'barbell-outline', iconActive: 'barbell' },
  { name: 'log', label: 'Log', icon: 'add', iconActive: 'add' },
  { name: 'progress', label: 'Progress', icon: 'stats-chart-outline', iconActive: 'stats-chart' },
  { name: 'profile', label: 'Profile', icon: 'person-outline', iconActive: 'person' },
];

function PulseTabBar({
  state,
  navigation,
}: {
  state: { index: number; routeNames: string[]; routes: { key: string; name: string }[] };
  navigation: { emit: (e: { type: string; target: string }) => { defaultPrevented?: boolean } };
}) {
  // keep the tab bar (FAB gradient, focused icon pill) in sync with the accent live
  useAccent();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    if (Platform.OS === 'android') {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        // Only intercept if we are actively viewing a top-level tab screen.
        // If a stack screen (settings, workout, gym-mode, history, etc.) is open,
        // do not intercept - allow that screen or stack navigator to handle back.
        const isTabScreen = segments[0] === '(tabs)' && segments.length <= 2;
        if (!isTabScreen) {
          return false;
        }

        const currentRoute = state?.routeNames?.[state?.index] ?? 'home';
        if (currentRoute !== 'home') {
          router.replace('/(tabs)/home');
          return true;
        }
        BackHandler.exitApp();
        return true;
      });
      return () => sub.remove();
    }
  }, [segments, state?.index, state?.routeNames, router]);

  return (
    <WalkthroughTarget
      id="nav-bar"
      style={[
        styles.bar,
        {
          marginBottom: Math.max(insets.bottom, 12),
        },
      ]}>
      {TAB_META.map(tab => {
        const focused = state.routeNames[state.index] === tab.name;
        const isCenter = tab.name === 'log';
        if (isCenter) {
          return (
            <View key={tab.name} style={styles.centerSlot}>
              <Pressable
                onPress={() => {
                  if (focused) return;
                  hapticsLight();
                  router.navigate('/(tabs)/log' as never);
                }}
                accessibilityRole="button"
                accessibilityLabel="Log"
                style={({ pressed }) => [pressed && { opacity: 0.85, transform: [{ scale: 0.95 }] }]}>
                <LinearGradient colors={[...gradients.accent]} style={[styles.fab, { boxShadow: `0 10px 30px ${colors.accent}59` }]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
                  <Ionicons name="add" size={30} color={colors.bg} />
                </LinearGradient>
              </Pressable>
              <T variant="micro" style={[styles.tabLabel, focused && styles.tabLabelActive]}>
                Log
              </T>
            </View>
          );
        }
        return (
          <Pressable
            key={tab.name}
            style={styles.tab}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={focused ? { selected: true } : undefined}
            onPress={() => {
              hapticsLight();
              const target = state.routes.find(r => r.name === tab.name)?.key ?? tab.name;
              const evt = navigation.emit({ type: 'tabPress', target });
              if (!focused && !evt.defaultPrevented) {
                router.navigate(`/(tabs)/${tab.name}` as never);
              }
            }}>
            <WalkthroughTarget id={`nav-${tab.name}`}>
              <View style={[styles.iconWrap, focused && { backgroundColor: colors.accent }]}>
                <Ionicons name={focused ? tab.iconActive : tab.icon} size={22} color={focused ? colors.bg : colors.textDim} />
              </View>
            </WalkthroughTarget>
            <T variant="micro" style={[styles.tabLabel, focused && styles.tabLabelActive]}>
              {tab.label}
            </T>
          </Pressable>
        );
      })}
    </WalkthroughTarget>
  );
}

export default function TabsLayout() {
  const accentKey = useAccent();
  return (
    <Tabs
      key={accentKey}
      screenOptions={{
        headerShown: false,
        animation: 'shift',
        transitionSpec: tabTransitionSpec,
        sceneStyleInterpolator: tabSceneStyleInterpolator,
      }}
      tabBar={(props) => (
        <PulseTabBar
          state={props.state as never}
          navigation={props.navigation as never}
        />
      )}>
      <Tabs.Screen name="home" />
      <Tabs.Screen name="workouts" />
      <Tabs.Screen name="log" />
      <Tabs.Screen name="progress" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24,
    marginHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    paddingHorizontal: 8,
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
  },
  tab: { flex: 1, alignItems: 'center', gap: 3 },
  iconWrap: {
    width: 40,
    height: 28,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerSlot: { flex: 1, alignItems: 'center', gap: 3, marginTop: -30 },
  fab: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: { fontSize: 11, color: colors.textMuted, fontFamily: 'Inter_500Medium', marginTop: 2 },
  tabLabelActive: { color: colors.text, fontFamily: 'Inter_600SemiBold' },
});
