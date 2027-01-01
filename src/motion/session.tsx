/* eslint-disable react-hooks/refs, react-hooks/immutability --
 * Imperative animation state (visited routes / cascade slots) intentionally
 * lives outside React render state so it never triggers re-renders. This is
 * the same convention used by the app's existing drag/animation code.
 */
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { MOTION, type MotionMode } from './config';
import { initReducedMotionListener } from './motion';

export interface MotionPlayState {
  /** Whether the *current* route visit should animate (full or fast). */
  animate: boolean;
  /** Current route visit mode: full first visit, fast revisit, off static. */
  mode: MotionMode;
  /** Current route key. */
  route: string;
  /** Reserve the next auto-cascade delay slot (ms). */
  nextDelay: (stepMs: number) => number;
}

const defaultState: MotionPlayState = {
  animate: false,
  mode: 'off',
  route: '',
  nextDelay: () => 0,
};

const MotionPlayContext = createContext<MotionPlayState>(defaultState);

interface MotionRuntimeSnapshot {
  mode: MotionMode;
  route: string;
}

/**
 * Stable runtime snapshot context. The object identity never changes so
 * following it does not subscribe components to route changes; entrance hooks
 * only read the current mode once at mount (same hermetic contract as before).
 */
const MotionRuntimeContext = createContext<{ current: MotionRuntimeSnapshot }>({
  current: { mode: 'off', route: '' },
});

export function useMotionPlay(): MotionPlayState {
  return useContext(MotionPlayContext);
}

/**
 * Freeze the entrance mode ("full" / "fast" / "off") for the lifetime of a
 * component. Uses the stable runtime snapshot so route-to-route navigation
 * does not re-render every metric label or restart already-mounted screens.
 */
export function useEntranceMode(): MotionMode {
  const runtime = useContext(MotionRuntimeContext);
  const [mode] = useState<MotionMode>(() => runtime.current.mode);
  return mode;
}

/** True when the mounted screen should animate at all (first visit or fast revisit). */
export function useEntranceActive(): boolean {
  return useEntranceMode() !== 'off';
}

interface PoolState {
  route: string;
  seq: number;
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * Session-scoped motion gate.
 *
 * Tracks which routes have been visited during this JS runtime only (no
 * storage), so a cold launch / relaunch after removal from recents replays
 * every page's full first-visit choreography, revisits use a faster lightweight
 * entrance, and mounted screens are never remounted or re-gated mid-flight.
 */
export function MotionSession({ pathname, children }: { pathname: string; children: ReactNode }) {
  const route = pathname || '/';

  // Track visited routes imperatively. Do NOT update React state during render:
  // doing so re-rendered the whole navigator tree on every route change (double
  // screen loads) and could collide with native stack transitions.
  const visitedRef = useRef<Set<string> | null>(null);
  if (visitedRef.current === null) visitedRef.current = new Set<string>();

  const routeRef = useRef<string | null>(null);
  const modeRef = useRef<MotionMode>('full');
  if (routeRef.current !== route) {
    routeRef.current = route;
    modeRef.current = visitedRef.current.has(route) ? 'fast' : 'full';
  }
  const mode = modeRef.current;
  const animate = mode !== 'off';

  const runtimeRef = useRef<{ current: MotionRuntimeSnapshot } | null>(null);
  if (runtimeRef.current === null) {
    runtimeRef.current = { current: { mode, route } };
  } else {
    runtimeRef.current.current = { mode, route };
  }

  const poolRef = useRef<PoolState | null>(null);
  if (poolRef.current === null) {
    poolRef.current = { route, seq: 0, timer: null };
  }
  const pool = poolRef.current;
  if (pool.route !== route) {
    pool.route = route;
    pool.seq = 0;
    if (pool.timer) {
      clearTimeout(pool.timer);
      pool.timer = null;
    }
  }

  useEffect(() => {
    initReducedMotionListener();
  }, []);

  // Mark the route visited after its first commit so every mount-time motion
  // hook on that screen sees the same mode together.
  useEffect(() => {
    visitedRef.current?.add(route);
  }, [route]);

  useEffect(
    () => () => {
      if (pool.timer) {
        clearTimeout(pool.timer);
        pool.timer = null;
      }
    },
    [pool],
  );

  const value = useMemo<MotionPlayState>(
    () => ({
      animate,
      mode,
      route,
      nextDelay: (stepMs: number) => {
        const slot = pool.seq;
        pool.seq += 1;
        if (pool.timer) clearTimeout(pool.timer);
        pool.timer = setTimeout(() => {
          pool.seq = 0;
          pool.timer = null;
        }, MOTION.seqQuietMs);
        return Math.min(slot * stepMs, MOTION.maxDelayMs);
      },
    }),
    [animate, mode, route, pool],
  );

  return (
    <MotionPlayContext.Provider value={value}>
      <MotionRuntimeContext.Provider value={runtimeRef.current}>
        {children}
      </MotionRuntimeContext.Provider>
    </MotionPlayContext.Provider>
  );
}
