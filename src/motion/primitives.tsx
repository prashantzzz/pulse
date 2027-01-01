/* eslint-disable react-hooks/refs --
 * Motion primitives keep Animated values and "already animated?" flags in
 * refs; all writes happen inside effects, never during render.
 */
import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';

import { MOTION, motionDelay, motionDuration, resolveMotionMode } from './config';
import { EASE, useReducedMotion } from './motion';
import { useEntranceMode, useMotionPlay } from './session';
import { useAnimatedValue } from '../lib/useAnimatedValue';

/**
 * Spring/timed pop when `active` flips false -> true (chips, segments, set
 * toggles). Reactive to the current route's motion mode; faster when the
 * screen is being revisited and instant when reduced motion is requested.
 */
export function usePop(
  active: boolean,
  opts?: { from?: number; damping?: number; stiffness?: number; mass?: number },
): Animated.Value {
  const { from = 0.94, damping = 13, stiffness = 260, mass = 0.7 } = opts ?? {};
  const { animate, mode: contextMode } = useMotionPlay();
  const mode = resolveMotionMode(contextMode, animate);
  const motionOn = mode !== 'off';
  const reduced = useReducedMotion();
  const pop = useAnimatedValue(1);
  const was = useRef(active);

  useEffect(() => {
    if (motionOn && !reduced && active && !was.current) {
      pop.setValue(from);
      if (mode === 'fast') {
        Animated.timing(pop, {
          toValue: 1,
          duration: motionDuration(mode, MOTION.duration.pop),
          easing: EASE.pop,
          useNativeDriver: true,
        }).start();
      } else {
        Animated.spring(pop, { toValue: 1, damping, stiffness, mass, useNativeDriver: true }).start();
      }
    }
    was.current = active;
  }, [active, motionOn, mode, reduced, pop, from, damping, stiffness, mass]);

  return pop;
}

/**
 * Sweep an Animated.Value toward `toValue` in caller units (0-100 progress,
 * 0-1 ring fraction). Full first visit: sweeps from 0 after `replayDelayMs`.
 * Fast revisit: same sweep with compressed duration/delay. Later value changes
 * on the mounted visit retarget smoothly; reduced motion jumps to final.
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
  const mode = useEntranceMode();
  const active = mode !== 'off';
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
        duration: motionDuration(mode, replayMs),
        delay: motionDelay(mode, replayDelayMs),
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
  }, [active, mode, reduced, toValue, anim, replayMs, updateMs, replayDelayMs, updateDelayMs]);

  return anim;
}

/**
 * Grow-from-baseline driver for a single inline bar. Transform-only and
 * native-driven; compressed on revisits and instant for reduced motion.
 */
export function useRisingValue(
  index: number,
  opts?: { base?: number; step?: number; cap?: number; duration?: number },
): Animated.Value {
  const mode = useEntranceMode();
  const active = mode !== 'off';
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
      duration: motionDuration(mode, duration),
      delay: motionDelay(mode, base + Math.min(index, cap) * step),
      easing: EASE.entrance,
      useNativeDriver: true,
    }).start();
    return () => {
      anim.stopAnimation();
    };
  }, [active, mode, reduced, anim, index, base, step, cap, duration]);

  return anim;
}

export { MOTION };
