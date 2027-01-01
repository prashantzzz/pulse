import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
  MaterialCommunityIcons: () => null,
}));
jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    useSafeAreaInsets: () => ({ top: 40, bottom: 20, left: 0, right: 0 }),
    SafeAreaView: ({ children, style }: any) => React.createElement('SafeAreaView', { style }, children),
  };
});
jest.mock('expo-router', () => ({
  useRouter: () => ({ canGoBack: () => true, back: jest.fn(), replace: jest.fn(), push: jest.fn() }),
}));
jest.mock('../../components/muscle-icon', () => ({
  ExerciseThumb: () => null,
  planIcon: () => 'dumbbell',
}));
jest.mock('react-native-body-highlighter', () => {
  const React = require('react');
  const Body = (props: any) => React.createElement('Body', props);
  return { __esModule: true, default: Body };
});

import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import LibraryScreen from '../../app/library';
import { ScreenHeader } from '../../components/ui';
import { MUSCLE_GROUPS, searchExercises } from '../../data/exercises';

function findChip(renderer: ReactTestRenderer, label: string) {
  return renderer.root
    .findAll(
      (node) =>
        node.props?.accessibilityLabel === `Filter by ${label}` &&
        typeof node.props?.onPress === 'function',
    )
    .at(0);
}

describe('Exercise Library muscle filter heatmap chips', () => {
  let renderer: ReactTestRenderer | null = null;

  afterEach(() => {
    if (renderer) {
      act(() => renderer!.unmount());
      renderer = null;
    }
  });

  function render() {
    act(() => {
      renderer = create(<LibraryScreen />);
    });
    return renderer!;
  }

  it('renders the same All + muscle-group heatmap chips as the plan builder', () => {
    const view = render();
    const chipLabels = new Set(
      view.root
        .findAll(
          (node) =>
            typeof node.props?.accessibilityLabel === 'string' &&
            node.props.accessibilityLabel.startsWith('Filter by ') &&
            typeof node.props?.onPress === 'function',
        )
        .map((node) => node.props.accessibilityLabel as string),
    );
    expect(chipLabels.size).toBe(MUSCLE_GROUPS.length + 1);

    const allChip = findChip(view, 'All');
    expect(allChip).toBeDefined();
    for (const group of MUSCLE_GROUPS) {
      const chip = findChip(view, group);
      expect(chip).toBeDefined();
      expect(chip!.props.accessibilityState).toEqual({ selected: false });
    }
    expect(allChip!.props.accessibilityState).toEqual({ selected: true });
  });

  it('filters results by the selected muscle group and resets from All', () => {
    const view = render();

    act(() => {
      findChip(view, 'Chest')!.props.onPress();
    });

    const chestCount = searchExercises({ muscles: ['Chest'] }).length;
    expect(view.root.findByType(ScreenHeader).props.subtitle).toBe(`${chestCount} exercises`);
    expect(findChip(view, 'Chest')!.props.accessibilityState).toEqual({ selected: true });
    expect(findChip(view, 'All')!.props.accessibilityState).toEqual({ selected: false });

    act(() => {
      findChip(view, 'All')!.props.onPress();
    });
    expect(view.root.findByType(ScreenHeader).props.subtitle).toBeUndefined();
    expect(findChip(view, 'All')!.props.accessibilityState).toEqual({ selected: true });
  });
});
