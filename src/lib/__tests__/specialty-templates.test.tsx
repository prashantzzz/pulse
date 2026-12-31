import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import WorkoutsScreen from '../../app/(tabs)/workouts';
import { Button, Chip } from '../../components/ui';
import { T } from '../../components/Text';
import { filterTemplates, templateToPlans, TEMPLATE_GEAR, TEMPLATE_FOCUS } from '../../data/templates';
import { newPlanExercise } from '../plan-exercise';
import { selectBaseTemplate } from '../recommendations';
import { requestWorkoutsTab } from '../nav-intent';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'View', useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({}),
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../../components/draggable-plan-list', () => ({ DraggablePlanList: () => null }));
jest.mock('../../components/muscle-icon', () => ({ ExerciseThumb: () => null, planIcon: () => 'gym' }));
jest.mock('../../motion', () => ({
  MotionReveal: ({ children }: any) => children,
  useMotionPlay: () => ({ animate: false }),
  usePop: () => 1,
  useEntranceActive: () => false,
}));
const mockSetPlans = jest.fn();
jest.mock('../../store/useStore', () => ({
  usePulse: (select: (state: unknown) => unknown) => select({ plans: [], profile: null, setPlans: mockSetPlans }),
}));

it('preserves the base splits alongside specialist options', () => {
  for (const level of ['Beginner', 'Intermediate', 'Advanced']) {
    for (const n of [2, 3, 4, 5]) {
      expect(selectBaseTemplate(level, n).id).toBe(level.toLowerCase() + '-' + n + 'day');
    }
  }
  expect(selectBaseTemplate('Advanced', 6).id).toBe('advanced-6day');
  expect(selectBaseTemplate('Beginner', 6).id).toBe('beginner-5day');
});

it('intersects all filters and keeps every option reachable', () => {
  for (const gear of TEMPLATE_GEAR) expect(filterTemplates({ gear }).length).toBeGreaterThan(0);
  for (const focus of TEMPLATE_FOCUS) expect(filterTemplates({ focus }).length).toBeGreaterThan(0);
  expect(filterTemplates({ gear: 'Machines', experience: 'Beginner', days: 3, focus: 'Balanced' })
    .map(t => t.id)).toEqual(['machine-3day']);
  expect(filterTemplates({ gear: 'Dumbbells', days: 6 })).toEqual([]);
  expect(filterTemplates({ gear: 'Bodyweight' }).map(t => t.id)).toContain('bodyweight-3day');
  expect(filterTemplates({ gear: 'Barbell', days: 2 }).map(t => t.id)).toEqual(['advanced-2day']);
});

it('copies plans without mutating prescriptions or using strength defaults for time', () => {
  const [hybrid] = filterTemplates({ focus: 'Conditioning' });
  const lift = hybrid.days[0].exercises[0].exerciseId;
  const remembered = Object.freeze({ reps: 8, weightKg: 25 });
  const defaults = Object.freeze({ cycling: remembered, [lift]: remembered });
  const plans = templateToPlans(hybrid, defaults);
  expect(newPlanExercise('cycling', remembered)).toEqual(plans[1].exercises[0]);
  expect(newPlanExercise(lift, remembered)).toMatchObject({ sets: 3, targetReps: '8', targetWeightKg: 25 });
  expect(plans[0].exercises[0]).toMatchObject({ targetReps: '8', targetWeightKg: 25 });
  expect(plans[1].exercises[0]).toMatchObject({ targetReps: '20-30 min', targetWeightKg: null });
  plans[1].exercises[0].targetReps = '10';
  expect(hybrid.days[1].exercises[0].targetReps).toBe('20-30');
  expect(templateToPlans(hybrid)[0].id).not.toBe(plans[0].id);
});

it('opens Templates from navigation, pages, filters and previews without replacing plans', () => {
  requestWorkoutsTab('Templates');
  let tree!: ReactTestRenderer;
  act(() => { tree = create(<WorkoutsScreen />); });
  const chip = (label: string) => act(() => {
    tree.root.findAllByType(Chip).find(n => n.props.label === label)!.props.onPress();
  });
  const previews = () => tree.root.findAll(n => n.props.accessibilityLabel?.includes('workouts for ') && typeof n.props.onPress === 'function', { deep: false });
  expect(previews().length).toBe(4);
  act(() => { tree.root.findAllByType(Button).find(n => n.props.label.startsWith('Show more'))!.props.onPress(); });
  expect(previews().length).toBe(8);
  chip('Dumbbells');
  chip('6');
  expect(previews().length).toBe(0);
  expect(tree.root.findAllByType(T).some(n => String(n.props.children).includes('No matching templates'))).toBe(true);
  chip('6');
  expect(previews().length).toBe(1);
  act(() => { previews()[0].props.onPress(); });
  expect(previews()[0].props.accessibilityState.expanded).toBe(true);
  expect(mockSetPlans).not.toHaveBeenCalled();
  act(() => tree.unmount());
});
