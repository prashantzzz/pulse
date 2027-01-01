export type WalkthroughScreen = 'home' | 'workouts' | 'progress' | 'profile' | 'settings';

export interface WalkthroughStep {
  id: string;
  screen: WalkthroughScreen;
  /** Expo Router route used when the tour moves to another screen. */
  route: string;
  targetId: string;
  title: string;
  body: string;
  /** Allows tapping the highlighted target through the overlay (demo muscle map). */
  interactive?: boolean;
}

export const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    id: 'home-today',
    screen: 'home',
    route: '/(tabs)/home',
    targetId: 'home-today',
    title: "Today's Workout",
    body: "This is your daily training hub. Start today's session, resume an active workout, or choose a plan if you're just getting started.",
  },
  {
    id: 'home-next-move',
    screen: 'home',
    route: '/(tabs)/home',
    targetId: 'home-next-move',
    title: 'Your Next Move',
    body: "Smart suggestions adapt to your recovery, recent training, and goals. We'll bring you here whenever you need a quick next step.",
  },
  {
    id: 'workouts-templates',
    screen: 'workouts',
    route: '/(tabs)/workouts',
    targetId: 'workouts-templates-tab',
    title: 'Start with Templates',
    body: "My Plans is empty for a new account, so head to Templates. We've opened it for you with routines matched to your profile.",
  },
  {
    id: 'workouts-recommended',
    screen: 'workouts',
    route: '/(tabs)/workouts',
    targetId: 'workouts-recommended',
    title: 'Your Recommended Plan',
    body: 'This routine is picked for your experience, schedule, goals, and equipment. Tap Use Template to make it your active plan.',
  },
  {
    id: 'workouts-all-templates',
    screen: 'workouts',
    route: '/(tabs)/workouts',
    targetId: 'workouts-all-templates',
    title: 'Browse All Templates',
    body: 'Explore the full library and filter by experience, days per week, focus, or equipment to find your best fit.',
  },
  {
    id: 'progress-muscle',
    screen: 'progress',
    route: '/(tabs)/progress',
    targetId: 'progress-body-map',
    title: 'Tap a Muscle',
    body: 'Your heatmap fills in as you train. Tap any muscle to see volume, recovery load, and matching exercises. Try tapping a highlighted muscle now — this preview clears when the tour ends.',
    interactive: true,
  },
  {
    id: 'profile-header',
    screen: 'profile',
    route: '/(tabs)/profile',
    targetId: 'profile-header',
    title: 'Make It Yours',
    body: 'Tap your profile photo to change it. Your training summary — longest streak, workouts, total volume, and PRs — updates automatically as you train.',
  },
  {
    id: 'profile-bmi',
    screen: 'profile',
    route: '/(tabs)/profile',
    targetId: 'profile-bmi',
    title: 'BMI & Body Baseline',
    body: 'Set your height and weight to calculate BMI and track body measurements over time.',
  },
  {
    id: 'profile-last30',
    screen: 'profile',
    route: '/(tabs)/profile',
    targetId: 'profile-last30',
    title: 'Last 30 Days',
    body: 'Keep an eye on your monthly working volume and goal ring. It fills in automatically as you complete workouts.',
  },
  {
    id: 'settings-theme-units',
    screen: 'settings',
    route: '/settings',
    targetId: 'settings-theme-units',
    title: 'Theme & Units',
    body: 'Pick an app color you love and switch between kilograms and pounds whenever you like.',
  },
  {
    id: 'settings-data',
    screen: 'settings',
    route: '/settings',
    targetId: 'settings-data',
    title: 'Bring Your Data',
    body: 'Export your workouts to CSV or import history from another NextRep account or apps like Hevy.',
  },
];

/**
 * Tutorial-only preview intensities for the Progress body heatmap. They are
 * never written to the store and are discarded as soon as the tour leaves the
 * Progress step or is closed.
 */
export const DEMO_HEATMAP_INTENSITY: Record<string, number> = {
  chest: 0.9,
  'upper-back': 0.85,
  'lower-back': 0.35,
  trapezius: 0.6,
  deltoids: 0.6,
  biceps: 0.3,
  triceps: 0.55,
  abs: 0.9,
  obliques: 0.55,
  forearm: 0.45,
  quadriceps: 0.9,
  adductors: 0.4,
  hamstring: 0.35,
  calves: 0.3,
  gluteal: 0.85,
};

export function resolveBodyHeatmapIntensity(
  realIntensity: Record<string, number>,
  showDemo: boolean,
): Record<string, number> {
  return showDemo ? DEMO_HEATMAP_INTENSITY : realIntensity;
}

export function isHomePathname(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/home' || clean === '/(tabs)/home';
}
