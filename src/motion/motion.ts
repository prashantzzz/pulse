/**
 * Shared motion utilities: easing vocabulary, reduced-motion handling and a
 * cancel-safe JS-thread driver used by the data-viz reveal effects.
 */
import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, Easing, Platform } from 'react-native';

/** Easing vocabulary used across the whole motion system. */
export const EASE = {
  /** entrances - fast start, gentle settle (expo-out feel) */
  entrance: Easing.bezier(0.16, 1, 0.3, 1),
  /** generic state changes */
  standard: Easing.bezier(0.4, 0, 0.2, 1),
  /** overshoot for small interactive pops */
  pop: Easing.bezier(0.34, 1.56, 0.64, 1),
  /** exits */
  exit: Easing.bezier(0.76, 0, 0.24, 1),
  /** chart/ring sweeps - crisp, even motion */
  sweep: Easing.bezier(0.22, 0.61, 0.36, 1),
} as const;

/** Synchronous reduced-motion resolution where the platform allows it. */
export function prefersReducedMotionSync(): boolean {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  }
  return false;
}

// Shared reduced-motion subscription (one listener for the whole app, since
// many text/metric components read this flag).
let reducedMotion = prefersReducedMotionSync();
let reducedListenerAttached = false;
const reducedListeners = new Set<() => void>();

function setReducedMotion(value: boolean) {
  if (value === reducedMotion) return;
  reducedMotion = value;
  reducedListeners.forEach((listener) => listener());
}

export function initReducedMotionListener() {
  if (reducedListenerAttached) return;
  reducedListenerAttached = true;

  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    try {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      setReducedMotion(mq.matches);
      const onChange = () => setReducedMotion(mq.matches);
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onChange);
      } else {
        const legacy = mq as unknown as {
          addListener?: (cb: () => void) => void;
        };
        legacy.addListener?.(onChange);
      }
    } catch {
      /* ignore */
    }
    return;
  }

  AccessibilityInfo.isReduceMotionEnabled()
    .then((v) => setReducedMotion(Boolean(v)))
    .catch(() => {});
  const add = (
    AccessibilityInfo as unknown as {
      addEventListener?: (name: string, cb: (v: boolean) => void) => { remove?: () => void };
    }
  ).addEventListener;
  if (add) {
    try {
      add('reduceMotionChanged', (v) => setReducedMotion(Boolean(v)));
    } catch {
      /* ignore */
    }
  }
}

function subscribeReducedMotion(listener: () => void) {
  reducedListeners.add(listener);
  return () => {
    reducedListeners.delete(listener);
  };
}

/** Reactive reduced-motion flag following the OS accessibility preference. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => reducedMotion,
    () => reducedMotion,
  );
}

/**
 * Cancel-safe timed driver running on the JS thread.
 * Always returns a cancel function - call it in effect cleanups.
 */
export function driveNumber(opts: {
  duration: number;
  delay?: number;
  easing?: (t: number) => number;
  onUpdate: (eased: number) => void;
  onDone?: () => void;
}): () => void {
  const ease = opts.easing ?? EASE.entrance;
  const delay = opts.delay ?? 0;
  let raf = 0;
  let startAt = 0;
  let cancelled = false;

  const step = (now: number) => {
    if (cancelled) return;
    if (!startAt) startAt = now + delay;
    const raw = opts.duration <= 0 ? 1 : Math.max(0, Math.min(1, (now - startAt) / opts.duration));
    opts.onUpdate(ease(raw));
    if (raw < 1) {
      raf = requestAnimationFrame(step);
    } else {
      opts.onDone?.();
    }
  };

  raf = requestAnimationFrame(step);
  return () => {
    cancelled = true;
    cancelAnimationFrame(raf);
  };
}
