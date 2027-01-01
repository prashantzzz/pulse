import AsyncStorage from '@react-native-async-storage/async-storage';

/** Local, device-only walkthrough state. Never synced to the cloud. */
const PENDING_KEY = 'nextrep-walkthrough-pending-v1';
const SEEN_KEY = 'nextrep-walkthrough-seen-v1';

/**
 * Called once when a brand-new user finishes onboarding. Keeping a pending
 * marker means the tour still starts if the app is backgrounded/killed before
 * the Home screen finishes mounting.
 */
export async function markWalkthroughPending(): Promise<void> {
  try {
    await AsyncStorage.setItem(PENDING_KEY, '1');
    await AsyncStorage.removeItem(SEEN_KEY);
  } catch {
    // Best-effort: never block onboarding completion on storage availability.
  }
}

/** True only for a new user who finished onboarding and has not closed/finished the tour. */
export async function shouldShowWalkthrough(): Promise<boolean> {
  try {
    const [pending, seen] = await Promise.all([
      AsyncStorage.getItem(PENDING_KEY),
      AsyncStorage.getItem(SEEN_KEY),
    ]);
    return pending === '1' && seen !== '1';
  } catch {
    return false;
  }
}

/** Closing (X) or finishing the tour dismisses it permanently on this device. */
export async function markWalkthroughSeen(): Promise<void> {
  try {
    await AsyncStorage.setItem(SEEN_KEY, '1');
    await AsyncStorage.removeItem(PENDING_KEY);
  } catch {
    // Best-effort.
  }
}
