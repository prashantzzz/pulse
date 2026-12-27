import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
  MaterialCommunityIcons: () => null,
}));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    useSafeAreaInsets: () => ({ top: 40, bottom: 20, left: 0, right: 0 }),
    SafeAreaView: ({ children, style }: any) => React.createElement('SafeAreaView', { style }, children),
  };
});
jest.mock('../../lib/haptics', () => ({
  hapticsLight: jest.fn(),
  hapticsMedium: jest.fn(),
  hapticsHeavy: jest.fn(),
  hapticsSuccess: jest.fn(),
  hapticsWarning: jest.fn(),
  hapticsError: jest.fn(),
  hapticsSelection: jest.fn(),
}));
jest.mock('react-native-body-highlighter', () => {
  const React = require('react');
  const Body = (props: any) => React.createElement('Body', props);
  return { __esModule: true, default: Body };
});

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn(() => true);
const mockParams: { plan?: string; add?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: mockBack,
    replace: mockReplace,
    canGoBack: mockCanGoBack,
  }),
  useLocalSearchParams: () => mockParams,
}));

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ScrollView } from 'react-native';

import BuilderScreen from '../../app/builder';
import { swapOptions, EXERCISE_MAP } from '../../data/exercises';
import { usePulse } from '../../store/useStore';
import type { WorkoutPlan } from '../../types';

function makePlan(exercises: WorkoutPlan['exercises']): WorkoutPlan {
  return {
    id: 'plan-test',
    title: 'Test Plan',
    emoji: '💪',
    muscles: ['Chest'],
    exercises,
  };
}

function findPressable(renderer: ReactTestRenderer, label: string) {
  return renderer.root
    .findAll((node) => node.props?.accessibilityLabel === label && typeof node.props?.onPress === 'function')
    .at(0);
}

function draftTitleLabels(renderer: ReactTestRenderer): string[] {
  const labels = renderer.root
    .findAll(
      (node) =>
        typeof node.props?.accessibilityLabel === 'string' &&
        /, exercise \d+ of \d+$/.test(node.props.accessibilityLabel),
    )
    .map((node) => node.props.accessibilityLabel as string);
  return Array.from(new Set(labels));
}

describe('Workout builder exercise library fixes', () => {
  let renderer: ReactTestRenderer | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    mockParams.plan = undefined;
    mockParams.add = undefined;
    mockCanGoBack.mockReturnValue(true);
    usePulse.setState({
      plans: [makePlan([])],
      workouts: [],
      activeWorkout: null,
      weightUnit: 'kg',
      exerciseDefaults: {},
    });
  });

  afterEach(() => {
    if (renderer) {
      act(() => renderer!.unmount());
      renderer = null;
    }
    jest.restoreAllMocks();
  });

  function render() {
    act(() => {
      renderer = create(<BuilderScreen />);
    });
    return renderer!;
  }

  it('keeps the library anchored when Add changes the section height above it', () => {
    const view = render();
    const scrollToSpy = jest
      .spyOn(ScrollView.prototype as any, 'scrollTo')
      .mockImplementation(() => {});

    const verticalScroll = view.root
      .findAllByType(ScrollView)
      .find((node) => !node.props.horizontal && typeof node.props.onScroll === 'function');
    expect(verticalScroll).toBeDefined();
    act(() => {
      verticalScroll!.props.onScroll({ nativeEvent: { contentOffset: { y: 200 } } });
    });

    const details = () => view.root.findByProps({ testID: 'builder-details-card' });
    act(() => {
      details().props.onLayout({ nativeEvent: { layout: { height: 300 } } });
    });

    // Narrow the library down to one row.
    const search = view.root.findByProps({ placeholder: 'Search exercise by name or muscle...' });
    act(() => {
      search.props.onChangeText('bench press');
    });
    const add = findPressable(view, 'Add Bench Press to workout');
    expect(add).toBeDefined();
    act(() => {
      add!.props.onPress();
    });

    // The added-exercises list grew by 80px; scroll compensates by the same
    // delta so the tapped library row stays at the same visual position.
    act(() => {
      details().props.onLayout({ nativeEvent: { layout: { height: 380 } } });
    });
    expect(scrollToSpy).toHaveBeenCalledWith({ y: 280, animated: false });
    expect(findPressable(view, 'Open Bench Press')).toBeDefined();
  });

  it('deduplicates a saved plan and never offers an already-added swap target', () => {
    mockParams.plan = 'plan-test';
    usePulse.setState({
      plans: [
        makePlan([
          { exerciseId: 'bench-press', sets: 3, targetReps: '8-12' },
          { exerciseId: 'dumbbell-bench-press', sets: 3, targetReps: '8-12' },
          { exerciseId: 'bench-press', sets: 4, targetReps: '5' },
        ]),
      ],
    });
    const view = render();

    // Duplicate exercise ids are collapsed on load.
    expect(draftTitleLabels(view)).toHaveLength(2);

    const benchSwap = findPressable(view, 'Swap Bench Press');
    expect(benchSwap).toBeDefined();
    act(() => {
      benchSwap!.props.onPress();
    });

    const expected = swapOptions(EXERCISE_MAP['bench-press'], 20).find(
      (alt) => !['bench-press', 'dumbbell-bench-press'].includes(alt.id),
    );
    expect(expected).toBeDefined();
    expect(findPressable(view, `Swap to ${expected!.name}`)).toBeDefined();
    // Dumbbell Bench Press is already in this plan, so it is not offered.
    expect(findPressable(view, 'Swap to Dumbbell Bench Press')).toBeUndefined();
  });

  it('opens an exercise when its draft thumbnail is tapped', () => {
    mockParams.plan = 'plan-test';
    usePulse.setState({
      plans: [
        makePlan([{ exerciseId: 'bench-press', sets: 3, targetReps: '8-12' }]),
      ],
    });
    const view = render();

    const thumb = findPressable(view, 'Open Bench Press');
    expect(thumb).toBeDefined();
    act(() => {
      thumb!.props.onPress();
    });
    expect(mockPush).toHaveBeenCalledWith('/exercise/bench-press');
  });

  it('reorders added exercises through accessibility move actions', () => {
    mockParams.plan = 'plan-test';
    usePulse.setState({
      plans: [
        makePlan([
          { exerciseId: 'bench-press', sets: 3, targetReps: '8-12' },
          { exerciseId: 'squat', sets: 3, targetReps: '8-12' },
          { exerciseId: 'push-up', sets: 3, targetReps: '8-12' },
        ]),
      ],
    });
    const view = render();

    const handle = view.root
      .findAll(
        (node) =>
          node.props?.accessibilityLabel === 'Reorder Bench Press' &&
          typeof node.props?.onAccessibilityAction === 'function',
      )
      .at(0);
    expect(handle).toBeDefined();
    act(() => {
      handle!.props.onAccessibilityAction({ nativeEvent: { actionName: 'moveDown' } });
    });

    expect(draftTitleLabels(view)).toEqual([
      'Squat, exercise 1 of 3',
      'Bench Press, exercise 2 of 3',
      'Push-Up, exercise 3 of 3',
    ]);
  });

  it('renders muscle filter chips with a cropped heatmap highlighting the target muscle', () => {
    const view = render();
    const filterLabels = Array.from(
      new Set(
        view.root
          .findAll(
            (node) =>
              typeof node.props?.accessibilityLabel === 'string' &&
              node.props.accessibilityLabel.startsWith('Filter by '),
          )
          .map((node) => node.props.accessibilityLabel as string),
      ),
    );
    expect(filterLabels).toHaveLength(12); // All + 11 muscle groups

    const chestPress = findPressable(view, 'Filter by Chest');
    expect(chestPress).toBeDefined();
    const bodyNode = chestPress!
      .findAll((node) => node.type === 'Body')
      .at(0);
    expect(bodyNode).toBeDefined();
    const data = bodyNode!.props.data as { slug: string; styles?: { fill?: string } }[];
    expect(data.find((part) => part.slug === 'chest')?.styles?.fill).toBe('#F97316');
    expect(data.find((part) => part.slug === 'biceps')?.styles).toBeUndefined();
    // Tight square crop: the chest figure is zoomed in rather than a tiny full-body thumbnail.
    expect(bodyNode!.props.scale).toBeGreaterThan(0.8);

    act(() => {
      chestPress!.props.onPress();
    });
    const updatedChest = findPressable(view, 'Filter by Chest');
    expect(updatedChest?.props.accessibilityState?.selected).toBe(true);
    const allPress = findPressable(view, 'Filter by All');
    expect(allPress?.props.accessibilityState?.selected).toBe(false);
  });
});
