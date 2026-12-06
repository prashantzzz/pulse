/* eslint-disable react-hooks/refs --
 * Promo motion primitives: shared animation state lives in refs (imperative
 * animation state that must not trigger re-renders) and cascade slots are
 * assigned during render, same convention as draggable-plan-list.tsx.
 */
import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';

import { PROMO } from './config';
import { EASE, useReducedMotion } from './motion';
import { usePromoPlay } from './reveal';

/**
 * The three values every promo-animated element needs: the route-aware replay
 * key, slow-motion flag and reduced-motion flag (plus route/token for custom
 * keys). One hook instead of the same trio copy-pasted per component.
 */
export function usePromoMotion(): {
  playKey: string;
  route: string;
  token: number;
  slowMo: boolean;
  reduced: boolean;
} {
  const { token, slowMo, route } = usePromoPlay();
  const reduced = useReducedMotion();
  return { playKey: `${route}#${token}`, route, token, slowMo, reduced };
}

/**
 * Spring pop when `active` flips false → true (chips, segments, tab pills,
 * set toggles). Transform-only, native-driven; instant when promo is off or
 * reduced motion is requested.
 */
export function usePromoPop(
  active: boolean,
  opts?: { from?: number; damping?: number; stiffness?: number; mass?: number },
): Animated.Value {
  const { from = 0.94, damping = 13, stiffness = 260, mass = 0.7 } = opts ?? {};
  const reduced = useReducedMotion();
  const pop = useRef(new Animated.Value(1)).current;
  const was = useRef(active);

  useEffect(() => {
    if (PROMO.enabled && !reduced && active && !was.current) {
      pop.setValue(from);
      Animated.spring(pop, { toValue: 1, damping, stiffness, mass, useNativeDriver: true }).start();
    }
    was.current = active;
  }, [active, pop, reduced, from, damping, stiffness, mass]);

  return pop;
}

/**
 * Sweep an Animated.Value toward `toValue` in caller units (0-100 progress,
 * 0-1 ring fraction — the caller interpolates as before).
 *
 * - On replay (new play key): counts from 0 after `replayDelayMs`.
 * - On data change with the same key: `restart` counts from 0 again (rings);
 *   otherwise it smoothly retargets from the current value (bars).
 * - Reduced motion / promo off: jumps straight to the final value.
 */
export function useSweep(
  toValue: number,
  opts: {
    replayMs: number;
    updateMs: number;
    replayDelayMs?: number;
    updateDelayMs?: number;
    restart?: boolean;
    initialZero?: boolean;
  },
): Animated.Value {
  const { playKey, reduced } = usePromoMotion();
  const {
    replayMs,
    updateMs,
    replayDelayMs = 0,
    updateDelayMs = 0,
    restart = false,
    initialZero = true,
  } = opts;

  const anim = useRef(new Animated.Value(PROMO.enabled && initialZero ? 0 : toValue)).current;
  const prevPlayKey = useRef('');
  const lastTarget = useRef(toValue);

  useEffect(() => {
    if (!PROMO.enabled || reduced) {
      anim.setValue(toValue);
      prevPlayKey.current = playKey;
      lastTarget.current = toValue;
      return;
    }
    const replay = prevPlayKey.current !== playKey;
    prevPlayKey.current = playKey;
    anim.stopAnimation();
    if (replay || restart) {
      anim.setValue(replay ? 0 : lastTarget.current);
    }
    lastTarget.current = toValue;
    Animated.timing(anim, {
      toValue,
      duration: replay ? replayMs : updateMs,
      delay: replay ? replayDelayMs : updateDelayMs,
      easing: EASE.entrance,
      useNativeDriver: false,
    }).start();
    return () => {
      anim.stopAnimation();
    };
  }, [playKey, toValue, reduced, anim, replayMs, updateMs, replayDelayMs, updateDelayMs, restart]);

  return anim;
}

/**
 * Staggered grow-from-baseline drivers for small inline bar rows (MiniBars,
 * weight-history bars). Native-driven transforms only — no re-renders.
 */
export function useRisingAnims(
  count: number,
  opts?: { base?: number; step?: number; cap?: number; duration?: number },
): Animated.Value[] {
  const { playKey, reduced } = usePromoMotion();
  const { base = 0, step = 55, cap = Number.POSITIVE_INFINITY, duration = 420 } = opts ?? {};

  const anims = useRef(
    Array.from({ length: count }, () => new Animated.Value(PROMO.enabled ? 0 : 1)),
  ).current;

  useEffect(() => {
    if (!PROMO.enabled || reduced) {
      anims.forEach((a) => a.setValue(1));
      return;
    }
    anims.forEach((a, i) => {
      a.stopAnimation();
      a.setValue(0);
      Animated.timing(a, {
        toValue: 1,
        duration,
        delay: base + Math.min(i, cap) * step,
        easing: EASE.entrance,
        useNativeDriver: true,
      }).start();
    });
  }, [playKey, reduced, anims, base, step, cap, duration]);

  return anims;
}
