import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';
import React from 'react';
import { BackHandler } from 'react-native';
import renderer, { act } from 'react-test-renderer';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-linear-gradient', () => ({
  LinearGradient: 'LinearGradient',
}));
jest.mock('../../lib/haptics', () => ({
  hapticsLight: jest.fn(),
  hapticsMedium: jest.fn(),
  hapticsHeavy: jest.fn(),
  hapticsSuccess: jest.fn(),
  hapticsWarning: jest.fn(),
  hapticsError: jest.fn(),
  hapticsSelection: jest.fn(),
}));
jest.mock('../../lib/notifications', () => ({
  syncActiveWorkoutNotification: jest.fn(),
  presentActiveWorkoutNotification: jest.fn(),
  dismissActiveWorkoutNotification: jest.fn(),
}));
jest.mock('../../lib/sound', () => ({
  playRestOverSound: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    useSafeAreaInsets: () => ({ top: 40, bottom: 20, left: 0, right: 0 }),
    SafeAreaView: ({ children, style }: any) => React.createElement('SafeAreaView', { style }, children),
  };
});

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    replace: mockReplace,
    push: mockPush,
    canGoBack: () => true,
  }),
  useNavigation: () => ({
    addListener: jest.fn().mockReturnValue(jest.fn()),
    removeListener: jest.fn(),
  }),
  useLocalSearchParams: () => ({ id: 'w-guard-1' }),
}));

import ActiveWorkoutScreen from '../../app/workout/[id]/index';
import { SetRow } from '../../components/set-row';
import { Button } from '../../components/ui';
import { usePulse } from '../../store/useStore';

function makeActiveWorkout(opts: { completed?: boolean; paused?: boolean } = {}) {
  return {
    id: 'w-guard-1',
    title: 'Push Day',
    description: '',
    startTime: new Date().toISOString(),
    endTime: new Date().toISOString(),
    source: 'user' as const,
    planId: null,
    paused: opts.paused ?? false,
    pausedAt: opts.paused ? new Date().toISOString() : null,
    exercises: [
      {
        id: 'we-1',
        exerciseId: 'bench-press',
        order: 1,
        notes: null,
        plannedSets: 2,
        targetReps: '8',
        sets: [
          {
            id: 's-1',
            setIndex: 1,
            setType: 'working' as const,
            weightKg: 60,
            reps: 8,
            distanceKm: null,
            durationSec: null,
            rpe: null,
            notes: null,
            supersetId: null,
            completed: opts.completed ?? false,
            completedAt: opts.completed ? new Date().toISOString() : null,
          },
          {
            id: 's-2',
            setIndex: 2,
            setType: 'working' as const,
            weightKg: 60,
            reps: 8,
            distanceKm: null,
            durationSec: null,
            rpe: null,
            notes: null,
            supersetId: null,
            completed: false,
            completedAt: null,
          },
        ],
      },
    ],
  } as any;
}

describe('Workout completion guards', () => {
  let mountedRoot: renderer.ReactTestRenderer | null = null;
  const mount = (element: React.ReactElement) => {
    mountedRoot = renderer.create(element);
    return mountedRoot;
  };
  const unmountMounted = () => {
    if (mountedRoot) {
      act(() => mountedRoot!.unmount());
      mountedRoot = null;
    }
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation(
      () => ({ remove: jest.fn() } as any),
    );
    usePulse.setState({
      workouts: [],
      activeWorkout: makeActiveWorkout(),
      workoutMenuRequest: null,
      weightUnit: 'kg',
    });
  });

  afterEach(() => {
    unmountMounted();
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('store refuses to finish a workout with zero completed sets', () => {
    const finished = usePulse.getState().finishWorkout();
    expect(finished).toBeNull();
    expect(usePulse.getState().activeWorkout).not.toBeNull();
    expect(usePulse.getState().workouts).toHaveLength(0);
  });

  it('finish button is blocked until at least one set is ticked', () => {
    let root!: renderer.ReactTestRenderer;
    act(() => {
      root = mount(React.createElement(ActiveWorkoutScreen));
    });

    const finish = root.root.findAllByType(Button).find((b) => b.props.label === 'Finish Workout');
    expect(finish).toBeDefined();
    act(() => {
      finish!.props.onPress();
    });

    expect(usePulse.getState().activeWorkout).not.toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();

    // Once a set is completed, finishing is allowed.
    act(() => {
      usePulse.getState().completeSet('bench-press', 's-1');
    });
    const finishAfter = root.root.findAllByType(Button).find((b) => b.props.label === 'Finish Workout');
    act(() => {
      finishAfter!.props.onPress();
    });
    expect(usePulse.getState().activeWorkout).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/workout/w-guard-1/summary');

    unmountMounted();
  });

  it('disables set tick toggles and blocks completions while the workout is paused', () => {
    usePulse.setState({ activeWorkout: makeActiveWorkout({ paused: true }) });
    let root!: renderer.ReactTestRenderer;
    act(() => {
      root = mount(React.createElement(ActiveWorkoutScreen));
    });

    const setRow = root.root.findAllByType(SetRow)[0];
    expect(setRow.props.disabled).toBe(true);

    const tick = setRow.findByProps({ accessibilityLabel: 'Complete set' });
    expect(tick).toBeDefined();
    expect(tick!.props.disabled).toBe(true);
    expect(tick!.props.onPress).toBeUndefined();

    // Even if invoked programmatically, completion is rejected while paused.
    act(() => {
      setRow.props.onToggle();
    });
    expect(usePulse.getState().activeWorkout?.exercises[0].sets[0].completed).toBe(false);

    // Resuming re-enables the toggles.
    act(() => {
      usePulse.getState().resumeActiveWorkout();
    });
    const resumedRow = root.root.findAllByType(SetRow)[0];
    expect(resumedRow.props.disabled).toBe(false);

    unmountMounted();
  });

  it('does not update the live notification when pausing in-app, but refreshes on resume', () => {
    const { syncActiveWorkoutNotification } = jest.requireMock('../../lib/notifications') as {
      syncActiveWorkoutNotification: jest.Mock;
    };
    act(() => {
      mount(React.createElement(ActiveWorkoutScreen));
    });
    syncActiveWorkoutNotification.mockClear();

    act(() => {
      usePulse.getState().pauseActiveWorkout();
    });
    expect(syncActiveWorkoutNotification).not.toHaveBeenCalled();

    act(() => {
      usePulse.getState().resumeActiveWorkout();
    });
    expect(syncActiveWorkoutNotification).toHaveBeenCalledTimes(1);
    expect(syncActiveWorkoutNotification.mock.calls[0][0].paused).toBe(false);

    unmountMounted();
  });
});
