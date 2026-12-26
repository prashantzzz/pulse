import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);

const mockGetUser = jest.fn();
const mockUpsertProfile = jest.fn();

jest.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getUser: (...args: unknown[]) => mockGetUser(...args),
    },
    from: jest.fn(),
  },
}));

jest.mock('../profile-upsert', () => ({
  upsertProfile: (...args: unknown[]) => mockUpsertProfile(...args),
}));

import { usePulse } from '../../store/useStore';

async function flushPromises() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

describe('Settings cloud backup (weight unit)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
    mockUpsertProfile.mockResolvedValue({ id: 'u1' });
  });

  it('backs up the weight unit change with the full updated profile', async () => {
    usePulse.setState({
      weightUnit: 'kg',
      profile: {
        name: 'Alex',
        gender: 'female',
        goal: ['Build Muscle'],
        experience: 'Intermediate',
        frequencyPerWeek: 4,
        equipment: ['Dumbbell'],
        style: ['Upper / Lower'],
        trainingAgeMonths: 12,
        onboarded: true,
        weightUnit: 'kg',
      },
    });

    usePulse.getState().setWeightUnit('lbs');
    await flushPromises();

    expect(mockUpsertProfile).toHaveBeenCalledTimes(1);
    expect(mockUpsertProfile).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ name: 'Alex', weightUnit: 'lbs' }),
    );
    expect(usePulse.getState().profile?.weightUnit).toBe('lbs');
  });

  it('still backs up the preference when no local profile exists yet', async () => {
    usePulse.setState({ weightUnit: 'kg', profile: null });

    usePulse.getState().setWeightUnit('lbs');
    await flushPromises();

    expect(mockUpsertProfile).toHaveBeenCalledWith('u1', { weightUnit: 'lbs' });
  });
});
