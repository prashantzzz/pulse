/* eslint-disable react-hooks/refs, react-hooks/immutability --
 * Imperative animation state (visited routes / cascade slots) intentionally
 * lives outside React render state so it never triggers re-renders. This is
 * the same convention used by the app's existing drag/animation code.
 */
import React, { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { MOTION } from './config';
import { initReducedMotionListener } from './motion';

export interface MotionPlayState {
  /** Whether the *current* route visit should animate. */
  animate: boolean;
  /** Current route key. */
  route: string;
  /** Reserve the next auto-cascade delay slot (ms). */
  nextDelay: (stepMs: number) => number;
}

const defaultState: MotionPlayState = {
  animate: false,
  route: '',
  nextDelay: () => 0,
};

const MotionPlayContext = createContext<MotionPlayState>(defaultState);
const MotionGateContext = createContext(false);

export function useMotionPlay(): MotionPlayState {
  return useContext(MotionPlayContext);
}

/**
 * Freeze "is this the first visit to this screen" for the lifetime of a
 * component. Entrance hooks use this so an already-mounted screen never
 * restarts when navigation changes the context value underneath it.
 *
 * Uses a dedicated boolean context so route-to-route navigation (where the
 * gate stays true for both screens) does not re-render every metric label.
 */
export function useEntranceActive(): boolean {
  const animate = useContext(MotionGateContext);
  const [active] = useState(() => animate);
  return active;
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
 * every page's first-visit choreography, while revisits stay static.
 */
export function MotionSession({ pathname, children }: { pathname: string; children: ReactNode }) {
  const route = pathname || '/';
  const [visited] = useState(() => new Set<string>());
  const [visit, setVisit] = useState(() => ({ route, animate: !visited.has(route) }));

  if (visit.route !== route) {
    setVisit({ route, animate: !visited.has(route) });
  }
  const animate = visit.route === route ? visit.animate : !visited.has(route);

  const [pool] = useState<PoolState>(() => ({ route, seq: 0, timer: null }));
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

  useEffect(() => {
    visited.add(route);
  }, [route, visited]);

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
    [animate, route, pool],
  );

  return (
    <MotionPlayContext.Provider value={value}>
      <MotionGateContext.Provider value={animate}>{children}</MotionGateContext.Provider>
    </MotionPlayContext.Provider>
  );
}
