import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);
jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
  MaterialCommunityIcons: () => null,
}));
jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
    SafeAreaView: ({ children, style }: any) => React.createElement('SafeAreaView', { style }, children),
  };
});
const mockRouter = {
  navigate: jest.fn(),
  push: jest.fn(),
  back: jest.fn(),
  replace: jest.fn(),
  canGoBack: jest.fn(() => true),
};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
}));

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useEffect } from 'react';
import { Text } from 'react-native';

import {
  DEMO_HEATMAP_INTENSITY,
  WALKTHROUGH_STEPS,
  resolveBodyHeatmapIntensity,
} from '../../walkthrough/steps';
import { markWalkthroughPending, markWalkthroughSeen, shouldShowWalkthrough } from '../../walkthrough/storage';
import {
  WalkthroughProvider,
  useWalkthrough,
  useWalkthroughActions,
  useWalkthroughDemoHeatmap,
} from '../../walkthrough/context';
import { WalkthroughOverlay } from '../../walkthrough/overlay';

const MOCK_RECTS: Record<string, { x: number; y: number; width: number; height: number }> = {
  'home-today': { x: 20, y: 120, width: 320, height: 160 },
  'home-next-move': { x: 20, y: 300, width: 320, height: 140 },
  'workouts-templates-tab': { x: 20, y: 150, width: 320, height: 44 },
  'workouts-recommended': { x: 20, y: 220, width: 320, height: 180 },
  'workouts-all-templates': { x: 20, y: 260, width: 320, height: 150 },
  'progress-body-map': { x: 16, y: 150, width: 328, height: 420 },
  'profile-header': { x: 16, y: 100, width: 328, height: 180 },
  'profile-health': { x: 16, y: 180, width: 328, height: 420 },
  'settings-theme-units': { x: 16, y: 180, width: 328, height: 260 },
  'settings-data': { x: 16, y: 260, width: 328, height: 220 },
  'nav-home': { x: 80, y: 720, width: 40, height: 28 },
  'nav-workouts': { x: 150, y: 720, width: 40, height: 28 },
  'nav-progress': { x: 280, y: 720, width: 40, height: 28 },
  'nav-profile': { x: 350, y: 720, width: 40, height: 28 },
  'nav-bar': { x: 16, y: 690, width: 328, height: 66 },
};

function MockTargets() {
  const { registerTarget } = useWalkthroughActions();
  useEffect(() => {
    const cleanups = Object.entries(MOCK_RECTS).map(([id, rect]) =>
      registerTarget(id, (cb) => cb(rect)),
    );
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [registerTarget]);
  return null;
}

async function waitMs(ms: number) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function Probe() {
  const { active, stepIndex, step, totalSteps } = useWalkthrough();
  const demo = useWalkthroughDemoHeatmap();
  return (
    <Text accessibilityLabel="walkthrough-probe">
      {`${active}|${stepIndex}|${step?.id ?? 'none'}|${totalSteps}|demo:${demo}`}
    </Text>
  );
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('new-user walkthrough', () => {
  let renderer: ReactTestRenderer | null = null;

  beforeEach(async () => {
    jest.clearAllMocks();
    await mockAsyncStorage.clear();
  });

  afterEach(() => {
    if (renderer) {
      act(() => renderer!.unmount());
      renderer = null;
    }
  });

  function probeText() {
    return renderer!.root.findByProps({ accessibilityLabel: 'walkthrough-probe' }).props.children as string;
  }

  function clickLabel(label: string) {
    const node = renderer!.root.findAll(
      (n) => n.props?.accessibilityLabel === label && typeof n.props?.onPress === 'function',
    )[0];
    expect(node).toBeDefined();
    act(() => node.props.onPress());
  }

  it('persists pending/seen markers locally', async () => {
    await expect(shouldShowWalkthrough()).resolves.toBe(false);

    await markWalkthroughPending();
    await expect(shouldShowWalkthrough()).resolves.toBe(true);

    await markWalkthroughSeen();
    await expect(shouldShowWalkthrough()).resolves.toBe(false);

    // A later fresh onboarding on the same device re-arms it.
    await markWalkthroughPending();
    await expect(shouldShowWalkthrough()).resolves.toBe(true);
  });

  it('defines the 10-step tour path and tutorial-only demo heatmap data', () => {
    expect(WALKTHROUGH_STEPS.map((s) => s.id)).toEqual([
      'home-today',
      'home-next-move',
      'workouts-templates',
      'workouts-recommended',
      'workouts-all-templates',
      'progress-muscle',
      'profile-header',
      'profile-health',
      'settings-theme-units',
      'settings-data',
    ]);
    expect(WALKTHROUGH_STEPS.filter((s) => s.interactive).map((s) => s.id)).toEqual([
      'progress-muscle',
    ]);

    const levels = new Set(
      Object.values(DEMO_HEATMAP_INTENSITY).map((v) => Math.min(3, Math.max(1, Math.ceil(v * 3)))),
    );
    expect(levels).toEqual(new Set([1, 2, 3]));

    const real = { chest: 0.2 };
    expect(resolveBodyHeatmapIntensity(real, false)).toBe(real);
    expect(resolveBodyHeatmapIntensity(real, true)).toBe(DEMO_HEATMAP_INTENSITY);
  });

  it('does not start for an existing user without a pending marker', async () => {
    act(() => {
      renderer = create(
        <WalkthroughProvider pathname="/home">
          <Probe />
        </WalkthroughProvider>,
      );
    });
    await flushPromises();
    expect(probeText()).toBe('false|0|none|10|demo:false');
  });

  it('renders popup controls, navigates screens, and finishes on the last step', async () => {
    await markWalkthroughPending();
    act(() => {
      renderer = create(
        <WalkthroughProvider pathname="/home">
          <MockTargets />
          <Probe />
          <WalkthroughOverlay />
        </WalkthroughProvider>,
      );
    });
    await flushPromises();
    await waitMs(280);

    expect(
      renderer!.root.findAll(
        (n) => n.props?.accessibilityLabel === 'Close tutorial' && typeof n.props?.onPress === 'function',
      ),
    ).toHaveLength(1);
    expect(
      renderer!.root.findAll(
        (n) => n.props?.accessibilityLabel === 'Next step' && typeof n.props?.onPress === 'function',
      ),
    ).toHaveLength(1);
    expect(probeText()).toBe('true|0|home-today|10|demo:false');

    // Step 0 -> 1 (same Home screen)
    clickLabel('Next step');
    await waitMs(260);
    expect(probeText()).toBe('true|1|home-next-move|10|demo:false');

    // Step 1 -> 2 (navigate to Workouts)
    clickLabel('Next step');
    await waitMs(480);
    expect(mockRouter.navigate).toHaveBeenCalledWith('/(tabs)/workouts');
    expect(probeText()).toBe('true|2|workouts-templates|10|demo:false');

    // Steps 2 -> 3 -> 4 stay on Workouts
    clickLabel('Next step');
    await waitMs(260);
    clickLabel('Next step');
    await waitMs(260);
    expect(probeText()).toBe('true|4|workouts-all-templates|10|demo:false');

    // Step 4 -> 5 goes to Progress and enables demo heatmap
    clickLabel('Next step');
    await waitMs(480);
    expect(mockRouter.navigate).toHaveBeenCalledWith('/(tabs)/progress');
    expect(probeText()).toBe('true|5|progress-muscle|10|demo:true');

    // Step 5 -> 6 goes to Profile and demo is off again
    clickLabel('Next step');
    await waitMs(480);
    expect(mockRouter.navigate).toHaveBeenCalledWith('/(tabs)/profile');
    expect(probeText()).toBe('true|6|profile-header|10|demo:false');

    // Steps 6 -> 7 stays on Profile; BMI + Last 30 days share one combined step
    clickLabel('Next step');
    await waitMs(260);
    expect(probeText()).toBe('true|7|profile-health|10|demo:false');

    // Step 7 -> 8 opens Settings
    clickLabel('Next step');
    await waitMs(560);
    expect(mockRouter.push).toHaveBeenCalledWith('/settings');
    expect(probeText()).toBe('true|8|settings-theme-units|10|demo:false');

    // Back from Settings returns to Profile
    clickLabel('Previous step');
    await waitMs(560);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(probeText()).toBe('true|7|profile-health|10|demo:false');

    // Forward again then Finish on the last step
    clickLabel('Next step');
    await waitMs(560);
    clickLabel('Next step');
    await waitMs(260);
    expect(probeText()).toBe('true|9|settings-data|10|demo:false');
    clickLabel('Finish tutorial');

    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/home');
    expect(
      renderer!.root.findAll(
        (n) => n.props?.accessibilityLabel === 'Close tutorial' && typeof n.props?.onPress === 'function',
      ),
    ).toHaveLength(0);
    expect(probeText()).toBe('false|0|none|10|demo:false');
    await expect(shouldShowWalkthrough()).resolves.toBe(false);
  }, 15000);

  it('closes immediately from X and marks the tour seen', async () => {
    await markWalkthroughPending();
    act(() => {
      renderer = create(
        <WalkthroughProvider pathname="/home">
          <MockTargets />
          <Probe />
          <WalkthroughOverlay />
        </WalkthroughProvider>,
      );
    });
    await flushPromises();
    await waitMs(280);
    clickLabel('Close tutorial');
    expect(probeText()).toBe('false|0|none|10|demo:false');
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await expect(shouldShowWalkthrough()).resolves.toBe(false);
  });
});
