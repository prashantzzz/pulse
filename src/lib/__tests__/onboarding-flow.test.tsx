import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import OnboardingScreen from '../../app/onboarding';
import { Button, Chip } from '../../components/ui';
import { T } from '../../components/Text';
import { recommendTemplate } from '../recommendations';

const mockComplete = jest.fn();
const mockMeasurement = jest.fn();
const mockReplace = jest.fn();
const mockRouter = { replace: mockReplace };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('../../motion', () => ({ useReducedMotion: () => true }));
jest.mock('../../components/accent-preview', () => ({ AccentPreview: () => null }));
jest.mock('../../components/auth-loading', () => ({ AuthLoadingScreen: () => null }));
jest.mock('../../components/ui', () => ({ Button: 'Button', Chip: 'Chip', Icon: 'Icon', Row: 'Row' }));
jest.mock('../../components/Text', () => ({ T: 'Text' }));
jest.mock('../../store/useAuth', () => ({ useAuth: (select: (data: unknown) => unknown) =>
  select({ user: { id: 'test' }, isVerifyingUser: false }) }));
jest.mock('../../store/useStore', () => ({ usePulse: (select: (data: unknown) => unknown) =>
  select({ completeOnboarding: mockComplete, addMeasurement: mockMeasurement }) }));
jest.mock('../auth', () => ({ upsertProfile: async () => null }));
jest.mock('../social', () => ({ getPendingInvite: async () => null }));

it('previews the same three-step recommendation that Workouts receives and finishes only once', async () => {
  let tree!: ReactTestRenderer;
  act(() => { tree = create(<OnboardingScreen />); });
  const button = () => tree.root.findByType(Button).props;
  const choose = (accessibilityLabel: string) => act(() => {
    tree.root.findByProps({ accessibilityLabel }).props.onPress();
  });
  const chip = (label: string) => act(() => {
    tree.root.findAllByType(Chip).find(c => c.props.label === label)!.props.onPress();
  });
  expect(button().disabled).toBe(true);
  choose('Build Muscle');
  act(() => { button().onPress(); });
  choose('Beginner');
  expect(button().disabled).toBe(true);
  chip('3 / week');
  act(() => { button().onPress(); });
  chip('Full gym');
  chip('Dumbbell');
  expect(tree.root.findAllByType(T).some(n => n.props.children === 'Dumbbells & Bench')).toBe(true);
  await act(async () => { button().onPress(); button().onPress(); });
  expect(mockComplete).toHaveBeenCalledTimes(1);
  const profile = mockComplete.mock.calls[0][0];
  expect(profile.equipment).toEqual(['Dumbbell']);
  expect(recommendTemplate(profile).baseTemplate.id).toBe('dumbbell-3day');
  expect(profile.weightKg).toBeUndefined();
  expect(profile.heightCm).toBeUndefined();
  expect(mockMeasurement).not.toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledTimes(1);
  await expect(mockAsyncStorage.getItem('nextrep-walkthrough-pending-v1')).resolves.toBe('1');
  act(() => tree.unmount());
});

it('prioritizes available equipment and never exceeds experience or available days', () => {
  const input = { experience: 'Intermediate', frequencyPerWeek: 4, equipment: ['Full gym'] };
  const pick = (style: string, equipment = input.equipment) =>
    recommendTemplate({ ...input, style: [style], equipment });
  expect(pick('Glutes').baseTemplate.id).toBe('glutes-4day');
  expect(pick('Strength').baseTemplate.id).toBe('strength-3day');
  expect(pick('Cardio + Lifting').baseTemplate.id).toBe('hybrid-3day');
  expect(pick('Short sessions').baseTemplate.id).toBe('beginner-2day');
  expect(pick('Short sessions', ['Machine']).baseTemplate.id).toBe('machine-3day');
  expect(pick('Short sessions', ['Machine']).matchNote).toContain('30 minutes');
  const limited = recommendTemplate({ experience: 'Beginner', frequencyPerWeek: 2, equipment: ['Band'] });
  expect(limited.matchNote).toContain('No exact equipment match');
  expect(limited.baseTemplate.daysPerWeek).toBe(2);
  expect(limited.baseTemplate.experience).toBe('Beginner');
});
