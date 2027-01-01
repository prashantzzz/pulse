/* eslint-disable react-hooks/refs, react-hooks/purity --
 * Reveal keeps its cascade slot and imperative Animated value in refs.
 * Slot assignment intentionally happens during render (parents before
 * children) so cascades order top-down; same convention as the promo motion
 * layer and draggable-plan-list.tsx.
 */
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { MOTION, motionDelay, motionDuration, motionTravel, resolveMotionMode, type MotionMode } from './config';
import { EASE, useReducedMotion } from './motion';
import { useMotionPlay } from './session';
import { useAnimatedValue } from '../lib/useAnimatedValue';

export type RevealVariant = 'hero' | 'card' | 'row' | 'pop' | 'fade' | 'panel' | 'none';

const DURATION: Record<RevealVariant, number> = {
  hero: MOTION.duration.hero,
  card: MOTION.duration.card,
  row: MOTION.duration.content,
  pop: MOTION.duration.pop,
  fade: MOTION.duration.content,
  panel: MOTION.duration.panel,
  none: 0,
};

/**
 * Choreographed entrance wrapper. Plays the full choreography on a screen's
 * first visit and a faster, lighter entrance on revisits in the same session.
 */
export function MotionReveal({
  children,
  style,
  variant = 'card',
  delay,
  observe = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  variant?: RevealVariant;
  /** explicit delay in ms - skips the automatic cascade */
  delay?: number;
  /** wait until the element scrolls into view (web only) */
  observe?: boolean;
}) {
  const { animate, mode: contextMode, nextDelay } = useMotionPlay();
  const [mode] = useState<MotionMode>(() => resolveMotionMode(contextMode, animate));
  const [active] = useState(() => mode !== 'off' && variant !== 'none');
  const reduced = useReducedMotion();
  const progress = useAnimatedValue(active && !reduced ? 0 : 1);
  const hostRef = useRef<unknown>(null);
  const timingRef = useRef<{ delay: number; at: number } | null>(null);

  if (active && timingRef.current === null) {
    timingRef.current = {
      delay: delay != null ? delay : nextDelay(MOTION.stagger.base),
      at: Date.now(),
    };
  }

  useEffect(() => {
    if (!active) return;
    if (reduced) {
      progress.stopAnimation();
      progress.setValue(1);
      return;
    }

    let alive = true;
    let played = false;
    let raf = 0;
    let io: IntersectionObserver | null = null;
    let fallback: ReturnType<typeof setTimeout> | null = null;

    const play = () => {
      if (!alive || played) return;
      played = true;
      if (fallback) {
        clearTimeout(fallback);
        fallback = null;
      }
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      io?.disconnect();
      io = null;
      const t = timingRef.current;
      const baseDelay = t?.delay ?? 0;
      const stale = Date.now() - (t?.at ?? Date.now()) > 900;
      const delayMs =
        mode === 'fast'
          ? motionDelay(mode, baseDelay)
          : stale
            ? Math.min(baseDelay, MOTION.staleDelayMs)
            : baseDelay;
      progress.stopAnimation();
      progress.setValue(0);
      Animated.timing(progress, {
        toValue: 1,
        duration: motionDuration(mode, DURATION[variant]),
        delay: delayMs,
        easing: variant === 'pop' ? EASE.pop : EASE.entrance,
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    };

    fallback = setTimeout(play, 3000);

    if (observe && Platform.OS === 'web' && typeof IntersectionObserver !== 'undefined') {
      const node = hostRef.current as HTMLElement | null;
      if (node && typeof node.getBoundingClientRect === 'function') {
        const rect = node.getBoundingClientRect();
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        if (rect.top < vh * 0.98 && rect.bottom > 0) {
          raf = requestAnimationFrame(play);
        } else {
          io = new IntersectionObserver(
            (entries) => {
              if (entries.some((e) => e.isIntersecting)) {
                io?.disconnect();
                io = null;
                play();
              }
            },
            { threshold: 0.04 },
          );
          io.observe(node);
        }
      }
    }
    if (!raf && !io) {
      raf = requestAnimationFrame(play);
    }

    return () => {
      alive = false;
      if (fallback) {
        clearTimeout(fallback);
        fallback = null;
      }
      if (raf) cancelAnimationFrame(raf);
      io?.disconnect();
      progress.stopAnimation();
    };
  }, [active, observe, reduced, variant, progress, mode]);

  // Web hero blur melts away as the card settles.
  useEffect(() => {
    if (!active || variant !== 'hero' || Platform.OS !== 'web' || reduced) return;
    const node = hostRef.current as HTMLElement | null;
    if (!node || typeof node.style === 'undefined') return;
    const blurPx = mode === 'fast' ? MOTION.heroBlurPx * MOTION.revisit.travelScale : MOTION.heroBlurPx;
    const listener = progress.addListener(({ value }) => {
      const blur = (1 - value) * blurPx;
      node.style.filter = blur > 0.2 ? `blur(${blur.toFixed(2)}px)` : '';
    });
    return () => {
      progress.removeListener(listener);
      node.style.filter = '';
    };
  }, [active, variant, reduced, progress, mode]);

  if (!active) {
    if (style != null) {
      if (React.isValidElement(children)) {
        const childStyle = (children.props as { style?: StyleProp<ViewStyle> }).style;
        return React.cloneElement(children as React.ReactElement<{ style?: StyleProp<ViewStyle> }>, {
          style: [style, childStyle],
        });
      }
      return <View style={style}>{children}</View>;
    }
    return <>{children}</>;
  }

  const t = MOTION.travel;
  const heroRise = motionTravel(mode, t.hero);
  const cardRise = motionTravel(mode, t.card);
  const contentRise = motionTravel(mode, t.content);
  const rowRise = motionTravel(mode, t.row);
  const animatedStyle: { opacity: Animated.Value; transform: unknown[] } = {
    opacity: progress,
    transform: [],
  };

  if (variant === 'hero') {
    animatedStyle.transform.push({ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [heroRise, 0] }) });
    animatedStyle.transform.push({ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) });
  } else if (variant === 'card') {
    animatedStyle.transform.push({ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [cardRise, 0] }) });
    animatedStyle.transform.push({ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) });
  } else if (variant === 'panel') {
    animatedStyle.transform.push({ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [contentRise, 0] }) });
    animatedStyle.transform.push({ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.99, 1] }) });
  } else if (variant === 'row') {
    animatedStyle.transform.push({ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [rowRise, 0] }) });
  } else if (variant === 'pop') {
    animatedStyle.transform.push({ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }) });
  }

  return (
    <Animated.View ref={hostRef as never} style={[style, animatedStyle as never]}>
      {children}
    </Animated.View>
  );
}
