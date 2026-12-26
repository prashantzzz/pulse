import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';
import {
  buildAppCallbackUrlFromWebUrl,
  buildAuthRedirectUrl,
  extractParamsFromUrl,
  formatAuthError,
  getAuthRedirectUrl,
  isMobileBrowserUserAgent,
  isValidEmail,
  resendConfirmationEmail,
  signUpWithEmail,
  upsertProfile,
  withAuthTimeout,
} from '../auth';
import { supabase } from '../supabase';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);
jest.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      signUp: jest.fn(),
      resend: jest.fn(),
    },
  },
}));
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn().mockResolvedValue(true),
    signIn: jest.fn(),
    signOut: jest.fn(),
    isSignedIn: jest.fn().mockResolvedValue(false),
  },
  statusCodes: {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
    IN_PROGRESS: 'IN_PROGRESS',
    PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  },
  isErrorWithCode: jest.fn(),
  isSuccessResponse: jest.fn(),
}));

describe('Auth Helpers', () => {
  describe('formatAuthError', () => {
    it('maps known Supabase/Google error messages to friendly copy', () => {
      const cases: [string, string][] = [
        ['Invalid login credentials', 'Invalid email or password.'],
        ['invalid_grant: error verifying credentials', 'Invalid email or password.'],
        ['User already registered', 'An account with this email already exists.'],
        ['Password should be at least 6 characters', 'Password must be at least 6 characters.'],
        [
          'Email not confirmed',
          'Please confirm your email first. Tap the link we sent to your inbox, then sign in.',
        ],
        ['TypeError: Failed to fetch', 'Network connection issue. Please check your internet connection.'],
        ['too many requests, rate limit exceeded', 'Too many attempts. Please wait a moment and try again.'],
        ['User cancelled authentication', 'Sign in was cancelled.'],
        ['Connection timed out', 'Connection timed out. Please check your internet connection and try again.'],
        ['user_banned by administrator', 'This account has been suspended or disabled.'],
        [
          'Google sign-in failed (Code: 10)',
          'Google Sign-In configuration mismatch (Code 10). Please verify Google Cloud SHA-1 fingerprint and Web Client ID.',
        ],
        ['Play services not available or outdated', 'Google Play Services is unavailable or needs to be updated.'],
      ];

      for (const [message, expected] of cases) {
        expect(formatAuthError({ message })).toBe(expected);
      }

      // Custom messages pass through; nullish falls back.
      expect(formatAuthError({ message: 'Something custom happened' })).toBe('Something custom happened');
      expect(formatAuthError(null)).toBe('An unexpected error occurred.');
    });
  });

  describe('isValidEmail', () => {
    it('validates correct email formats', () => {
      expect(isValidEmail('athlete@nextrep.com')).toBe(true);
      expect(isValidEmail('user.name+tag@gmail.com')).toBe(true);
      expect(isValidEmail('  athlete@domain.org  ')).toBe(true);
    });

    it('rejects invalid email formats', () => {
      expect(isValidEmail('')).toBe(false);
      expect(isValidEmail('invalid')).toBe(false);
      expect(isValidEmail('user@')).toBe(false);
      expect(isValidEmail('@domain.com')).toBe(false);
      expect(isValidEmail('user@domain')).toBe(false);
    });
  });

  describe('withAuthTimeout', () => {
    it('resolves quickly if promise fulfills within timeout', async () => {
      const fastPromise = Promise.resolve('ok');
      await expect(withAuthTimeout(fastPromise, 500)).resolves.toBe('ok');
    });

    it('rejects with friendly timeout message if promise takes too long', async () => {
      const slowPromise = new Promise((resolve) => setTimeout(resolve, 200));
      await expect(withAuthTimeout(slowPromise, 50, 'Request timed out')).rejects.toThrow('Request timed out');
    });
  });

  describe('extractParamsFromUrl', () => {
    it('extracts query parameters', () => {
      const url = 'nextrep://auth/callback?code=abc-123&state=xyz';
      const params = extractParamsFromUrl(url);
      expect(params.code).toBe('abc-123');
      expect(params.state).toBe('xyz');
    });

    it('extracts hash fragment tokens', () => {
      const url = 'nextrep://auth/callback#access_token=token-abc&refresh_token=refresh-xyz&token_type=bearer';
      const params = extractParamsFromUrl(url);
      expect(params.access_token).toBe('token-abc');
      expect(params.refresh_token).toBe('refresh-xyz');
      expect(params.token_type).toBe('bearer');
    });

    it('handles query and hash together', () => {
      const url = 'nextrep://auth/callback?type=recovery#access_token=token-123&refresh_token=token-456';
      const params = extractParamsFromUrl(url);
      expect(params.type).toBe('recovery');
      expect(params.access_token).toBe('token-123');
      expect(params.refresh_token).toBe('token-456');
    });

    it('returns empty object for empty or invalid url', () => {
      expect(extractParamsFromUrl('')).toEqual({});
    });
  });

  describe('buildAuthRedirectUrl', () => {
    it('builds an app deep link on native platforms', () => {
      expect(buildAuthRedirectUrl({ platform: 'ios', path: 'auth/callback' })).toBe(
        'nextrep://auth/callback',
      );
      expect(buildAuthRedirectUrl({ platform: 'android', path: 'auth/callback' })).toBe(
        'nextrep://auth/callback',
      );
    });

    it('builds an https URL on web when an origin is available', () => {
      expect(
        buildAuthRedirectUrl({
          platform: 'web',
          webOrigin: 'https://app.nextrep.com/',
          path: '/auth/callback',
        }),
      ).toBe('https://app.nextrep.com/auth/callback');
    });

    it('falls back to the app scheme when web has no origin', () => {
      expect(buildAuthRedirectUrl({ platform: 'web', path: 'auth/callback' })).toBe(
        'nextrep://auth/callback',
      );
    });

    it('supports the reset-password path', () => {
      expect(getAuthRedirectUrl('auth/reset-password')).toBe('nextrep://auth/reset-password');
    });
  });

  describe('signUpWithEmail', () => {
    const supabaseAuth = () =>
      supabase.auth as unknown as { signUp: jest.Mock; resend: jest.Mock };

    beforeEach(() => {
      supabaseAuth().signUp.mockReset();
      supabaseAuth().resend.mockReset();
    });

    it('asks Supabase to redirect the confirmation email back into the app', async () => {
      supabaseAuth().signUp.mockResolvedValue({ data: { user: { id: 'u1' }, session: null }, error: null });

      await signUpWithEmail(' Athlete@Example.com ', 'secret123');

      expect(supabaseAuth().signUp).toHaveBeenCalledWith({
        email: 'athlete@example.com',
        password: 'secret123',
        options: {
          emailRedirectTo: 'nextrep://auth/callback',
          data: { display_name: 'athlete' },
        },
      });
    });

    it('resends the signup confirmation with the same in-app redirect', async () => {
      supabaseAuth().resend.mockResolvedValue({ data: {}, error: null });

      await resendConfirmationEmail('athlete@example.com');

      expect(supabaseAuth().resend).toHaveBeenCalledWith({
        type: 'signup',
        email: 'athlete@example.com',
        options: { emailRedirectTo: 'nextrep://auth/callback' },
      });
    });

    it('rejects an invalid email before calling Supabase', async () => {
      await expect(resendConfirmationEmail('not-an-email')).rejects.toThrow(
        'Please enter a valid email address.',
      );
      expect(supabaseAuth().resend).not.toHaveBeenCalled();
    });
  });
});


describe('Web-to-app auth callback handoff', () => {
  it('builds an app deep link preserving query params and hash tokens', () => {
    expect(
      buildAppCallbackUrlFromWebUrl(
        'https://nextrep-app.vercel.app/auth/callback?code=abc-123#access_token=tok&refresh_token=ref',
      ),
    ).toBe('nextrep://auth/callback?code=abc-123#access_token=tok&refresh_token=ref');
  });

  it('ignores non-auth and non-http URLs', () => {
    expect(buildAppCallbackUrlFromWebUrl('https://nextrep-app.vercel.app/')).toBeNull();
    expect(buildAppCallbackUrlFromWebUrl('https://nextrep-app.vercel.app/auth/callback')).toBeNull();
    expect(buildAppCallbackUrlFromWebUrl('nextrep://auth/callback?code=abc')).toBeNull();
    expect(buildAppCallbackUrlFromWebUrl('not a url')).toBeNull();
  });

  it('detects mobile browser user agents', () => {
    expect(isMobileBrowserUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36')).toBe(true);
    expect(isMobileBrowserUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(true);
    expect(isMobileBrowserUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false);
  });
});

describe('upsertProfile payload safety', () => {
  it('only sends supplied profile fields so settings updates never wipe the cloud profile', async () => {
    const upsert = jest.fn().mockReturnValue({
      select: () => ({
        maybeSingle: () => Promise.resolve({ data: { id: 'u1', weight_unit: 'lbs' }, error: null }),
      }),
    });
    (supabase as any).from = jest.fn(() => ({ upsert }));

    await upsertProfile('u1', { weightUnit: 'lbs' });

    expect(upsert).toHaveBeenCalledWith({ id: 'u1', weight_unit: 'lbs' });
  });

  it('maps a full onboarding profile including weight_unit', async () => {
    const upsert = jest.fn().mockReturnValue({
      select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: 'u1' }, error: null }) }),
    });
    (supabase as any).from = jest.fn(() => ({ upsert }));

    await upsertProfile('u1', {
      name: 'Alex',
      gender: 'female',
      goal: ['Get Stronger'],
      experience: 'Intermediate',
      frequencyPerWeek: 4,
      equipment: ['Dumbbell'],
      style: ['Upper / Lower'],
      trainingAgeMonths: 12,
      onboarded: true,
      heightCm: 170,
      weightKg: 70,
      weightUnit: 'lbs',
    });

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'u1',
        display_name: 'Alex',
        gender: 'female',
        weight_kg: 70,
        weight_unit: 'lbs',
        onboarded: true,
      }),
    );
  });
});
