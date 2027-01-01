/**
 * Shared motion tokens for the main NextRep app.
 *
 * The motion layer is gated by `MotionSession`: every route plays the full
 * entrance choreography on its first visit after a cold app launch (fresh JS
 * runtime), then uses a compressed, lightweight fast entrance on every later
 * visit in the same session. Nothing is persisted to storage, so killing /
 * removing the app from recents and relaunching resets the session.
 */
export type MotionMode = 'off' | 'full' | 'fast';

export const MOTION = {
  /** Cascade quiet window: slot counter resets after this much render silence. */
  seqQuietMs: 160,
  /** Hard cap for a single element's cascade delay. */
  maxDelayMs: 1200,
  /** Elements revealed long after mount collapse into this short wave. */
  staleDelayMs: 130,

  /** Stagger between adjacent elements (ms). */
  stagger: {
    base: 45,
    fast: 35,
    slow: 70,
  },

  /** Duration vocabulary (ms). */
  duration: {
    /** small icon/button feedback */
    micro: 160,
    /** filter/tab selection */
    selection: 220,
    /** standard content entrance */
    content: 300,
    /** card entrance */
    card: 380,
    /** hero card entrance */
    hero: 520,
    /** larger section/panel transition */
    panel: 420,
    /** numeric count-up */
    counter: 850,
    /** delay before a metric counts up */
    counterDelayMs: 130,
    /** base chart reveal duration */
    chart: 950,
    /** pop (chips, badges, check marks) */
    pop: 260,
  },

  /** Translation distances (logical points) - deliberately small. */
  travel: {
    content: 10,
    card: 14,
    hero: 16,
    row: 10,
  },

  /** Web hero blur amount (px) that melts away during the entrance. */
  heroBlurPx: 8,

  /**
   * Revisit compression. Revisits still animate, just quickly and with less
   * travel so opening a familiar screen never feels slow.
   */
  revisit: {
    durationScale: 0.38,
    minDurationMs: 110,
    delayScale: 0.25,
    maxDelayMs: 80,
    travelScale: 0.5,
  },
} as const;

/** Normalize a context value to a mode, keeping mocked `{ animate: false }` working. */
export function resolveMotionMode(mode: MotionMode | undefined, animate: boolean | undefined): MotionMode {
  if (mode === 'off' || mode === 'full' || mode === 'fast') return mode;
  return animate ? 'full' : 'off';
}

/** Scale a duration for revisit mode (full visits keep their authored timing). */
export function motionDuration(mode: MotionMode, baseMs: number): number {
  if (baseMs <= 0) return 0;
  if (mode !== 'fast') return baseMs;
  return Math.min(
    baseMs,
    Math.max(MOTION.revisit.minDurationMs, Math.round(baseMs * MOTION.revisit.durationScale)),
  );
}

/** Compress a delay for revisit mode and cap it so nothing waits around. */
export function motionDelay(mode: MotionMode, baseMs: number): number {
  if (baseMs <= 0) return 0;
  if (mode !== 'fast') return baseMs;
  return Math.min(MOTION.revisit.maxDelayMs, Math.round(baseMs * MOTION.revisit.delayScale));
}

/** Reduce entrance travel distance for revisit mode. */
export function motionTravel(mode: MotionMode, basePx: number): number {
  if (basePx <= 0) return 0;
  if (mode !== 'fast') return basePx;
  return Math.max(1, Math.round(basePx * MOTION.revisit.travelScale));
}

/** Compress a per-item stagger step for revisit mode. */
export function motionStagger(mode: MotionMode, stepMs: number): number {
  if (stepMs <= 0) return 0;
  if (mode !== 'fast') return stepMs;
  return Math.max(4, Math.round(stepMs * MOTION.revisit.delayScale));
}
