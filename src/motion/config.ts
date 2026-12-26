/**
 * Shared motion tokens for the main NextRep app.
 *
 * The motion layer is gated by `MotionSession`: every route animates on its
 * first visit after a cold app launch (fresh JS runtime) and renders the
 * shipped static UI on every later visit. Nothing is persisted to storage, so
 * killing / removing the app from recents and relaunching resets the session.
 */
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
} as const;
