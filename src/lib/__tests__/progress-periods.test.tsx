import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { VolumeView } from '../../components/progress/volume-view';
import { StrengthView } from '../../components/progress/strength-view';
import { ConsistencyView } from '../../components/progress/consistency-view';
import { PeriodReader } from '../../components/progress/shared';
import { T } from '../../components/Text';
import type { Workout } from '../../types';

function collectText(renderer: ReactTestRenderer): string {
  return renderer.root
    .findAllByType(T)
    .map((n) => (Array.isArray(n.props.children) ? n.props.children.flat() : n.props.children))
    .flat()
    .filter((c) => typeof c === 'string' || typeof c === 'number')
    .join(' ')
    .replace(/\s+/g, ' ');
}


jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
  MaterialCommunityIcons: () => null,
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('../../components/muscle-map', () => ({
  MuscleMap: () => null,
  MuscleLegend: () => null,
}));
jest.mock('../../components/muscle-icon', () => ({
  ExerciseThumb: () => null,
  planIcon: () => 'dumbbell',
}));



describe('Progress period inspection', () => {
  let renderer: ReactTestRenderer;
  afterEach(() => { act(() => renderer?.unmount()); });

  it('shows rest gaps and exact values in both directions', () => {
    act(() => { renderer = create(<PeriodReader values={[300,0,125]} days={21} unit="kg" />); });
    expect(collectText(renderer)).toContain('125 kg');
    const step = (accessibilityLabel: string) => {
      act(() => renderer.root.findByProps({accessibilityLabel}).props.onPress());
    };
    step('Previous period');
    expect(collectText(renderer)).toContain('No recorded value');
    step('Previous period');
    expect(collectText(renderer)).toContain('300 kg');
    step('Next period');
    expect(collectText(renderer)).toContain('No recorded value');
  });

  it('switches a cardio exercise between distance and time without a lifting estimate', () => {
    const date = new Date().toISOString();
    const workouts = [{ id: 'bike', startTime: date, endTime: date, exercises: [{
      exerciseId: 'cycling', sets: [
        { completed: true, setType: 'cardio', distanceKm: 5, durationSec: 723 },
        { completed: false, setType: 'cardio', distanceKm: 9, durationSec: 800 },
      ],
    }] }] as Workout[];
    act(() => {
      renderer = create(<StrengthView workouts={workouts} tf="7D" chartW={300} weeks={1}
        exerciseId="cycling" onExerciseChange={jest.fn()} onOpenPicker={jest.fn()} onTimeframeChange={jest.fn()} />);
    });
    expect(collectText(renderer)).toContain('5 km');
    expect(collectText(renderer)).not.toContain('Estimated 1RM');
    act(() => { renderer.root.findByProps({label: 'Time'}).props.onPress(); });
    expect(collectText(renderer)).toContain('12m 3s');
  });

  it('renders all three date-controlled views with the same selection', () => {
    const props = { tf: '7D' as const, chartW: 300, workouts: [] as Workout[], onTimeframeChange: jest.fn() };
    act(() => { renderer = create(<VolumeView {...props} />); });
    expect(collectText(renderer)).toContain('Last 7 days');
    act(() => renderer.update(<StrengthView {...props} weeks={1} exerciseId="bench-press" onExerciseChange={jest.fn()} onOpenPicker={jest.fn()} />));
    expect(collectText(renderer)).toContain('No working sets');
    act(() => renderer.update(<ConsistencyView {...props} />));
    expect(collectText(renderer)).toContain('Last 7 days');
  });
});
