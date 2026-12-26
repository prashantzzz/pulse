/* eslint-disable react-hooks/refs --
 * Motion primitives keep Animated values and "already animated?" flags in
 * refs; all writes happen inside effects, never during render.
 */
import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';

import { MOTION } from './config';
import { EASE, useReducedMotion } from './motion';
import { useEntranceActive, useMotionPlay } from './session';
import { useAnimatedValue } from '../lib/useAnimatedValue';

/**
 * Spring pop when `active` flips false -> true (chips, segments, set
 * toggles). Reactive to the current route's first-visit state; instant when
 * revisiting a screen or reduced motion is requested.
 */
export function usePop(
  active: boolean,
  opts?: { from?: number; damping?: number; stiffness?: number; mass?: number },
): Animated.Value {
  const { from = 0.94, damping = 13, stiffness = 260, mass = 0.7 } = opts ?? {};
  const { animate } = useMotionPlay();
  const reduced = useReducedMotion();
  const pop = useAnimatedValue(1);
  const was = useRef(active);

  useEffect(() => {
    if (animate && !reduced && active && !was.current) {
      pop.setValue(from);
      Animated.spring(pop, { toValue: 1, damping, stiffness, mass, useNativeDriver: true }).start();
    }
    was.current = active;
  }, [active, animate, reduced, pop, from, damping, stiffness, mass]);

  return pop;
}

/**
 * Sweep an Animated.Value toward `toValue` in caller units (0-100 progress,
 * 0-1 ring fraction). On first visit: sweeps from 0 after `replayDelayMs`,
 * and smoothly retargets on later value changes while still on that first
 * visit. On revisits / reduced motion: jumps straight to the final value.
 */
export function useSweep(
  toValue: number,
  opts: {
    replayMs: number;
    updateMs: number;
    replayDelayMs?: number;
    updateDelayMs?: number;
  },
): Animated.Value {
  const active = useEntranceActive();
  const reduced = useReducedMotion();
  const { replayMs, updateMs, replayDelayMs = 0, updateDelayMs = 0 } = opts;
  const anim = useAnimatedValue(active && !reduced ? 0 : toValue);
  const started = useRef(false);

  useEffect(() => {
    if (!active || reduced) {
      anim.stopAnimation();
      anim.setValue(toValue);
      started.current = true;
      return;
    }
    anim.stopAnimation();
    const first = !started.current;
    started.current = true;
    if (first) {
      anim.setValue(0);
      Animated.timing(anim, {
        toValue,
        duration: replayMs,
        delay: replayDelayMs,
        easing: EASE.entrance,
        useNativeDriver: false,
      }).start();
    } else {
      Animated.timing(anim, {
        toValue,
        duration: updateMs,
        delay: updateDelayMs,
        easing: EASE.entrance,
        useNativeDriver: false,
      }).start();
    }
    return () => {
      anim.stopAnimation();
    };
  }, [active, reduced, toValue, anim, replayMs, updateMs, replayDelayMs, updateDelayMs]);

  return anim;
}

/**
 * Grow-from-baseline driver for a single inline bar. Transform-only and
 * native-driven; instant on revisits / reduced motion.
 */
export function useRisingValue(
  index: number,
  opts?: { base?: number; step?: number; cap?: number; duration?: number },
): Animated.Value {
  const active = useEntranceActive();
  const reduced = useReducedMotion();
  const { base = 0, step = 55, cap = Number.POSITIVE_INFINITY, duration = 420 } = opts ?? {};
  const anim = useAnimatedValue(active && !reduced ? 0 : 1);

  useEffect(() => {
    if (!active || reduced) {
      anim.setValue(1);
      return;
    }
    anim.stopAnimation();
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration,
      delay: base + Math.min(index, cap) * step,
      easing: EASE.entrance,
      useNativeDriver: true,
    }).start();
    return () => {
      anim.stopAnimation();
    };
  }, [active, reduced, anim, index, base, step, cap, duration]);

  return anim;
}

export { MOTION };
