import { resolveLaunchRoute, shouldMountAppShell } from '../launch';

describe('resolveLaunchRoute (splash → first screen)', () => {
  it('resumes an in-progress workout, otherwise routes by auth/onboarding state', () => {
    // Unauthenticated always lands on login, even with a stale active workout.
    expect(
      resolveLaunchRoute({ isAuthenticated: false, onboarded: true, activeWorkoutId: 'aw-1' }),
    ).toBe('/auth/login');

    // Not onboarded goes to onboarding.
    expect(
      resolveLaunchRoute({ isAuthenticated: true, onboarded: false, activeWorkoutId: 'aw-1' }),
    ).toBe('/onboarding');

    // No active workout → Home.
    expect(
      resolveLaunchRoute({ isAuthenticated: true, onboarded: true, activeWorkoutId: null }),
    ).toBe('/(tabs)/home');
    expect(resolveLaunchRoute({ isAuthenticated: true, onboarded: true })).toBe('/(tabs)/home');

    // Active workout (running or paused) → resume the workout screen directly.
    expect(
      resolveLaunchRoute({ isAuthenticated: true, onboarded: true, activeWorkoutId: 'aw-123' }),
    ).toBe('/workout/aw-123');
  });
});


describe('shouldMountAppShell (auth verification gate)', () => {
  it('waits for fonts/hydration and for verification on normal routes', () => {
    expect(
      shouldMountAppShell({
        fontsLoaded: false,
        hydrated: true,
        isVerifyingUser: false,
        isAuthCallbackRoute: false,
      }),
    ).toBe(false);
    expect(
      shouldMountAppShell({
        fontsLoaded: true,
        hydrated: false,
        isVerifyingUser: false,
        isAuthCallbackRoute: false,
      }),
    ).toBe(false);
    expect(
      shouldMountAppShell({
        fontsLoaded: true,
        hydrated: true,
        isVerifyingUser: true,
        isAuthCallbackRoute: false,
      }),
    ).toBe(false);
  });

  it('keeps the auth callback route mounted while verification runs', () => {
    expect(
      shouldMountAppShell({
        fontsLoaded: true,
        hydrated: true,
        isVerifyingUser: true,
        isAuthCallbackRoute: true,
      }),
    ).toBe(true);
  });
});
