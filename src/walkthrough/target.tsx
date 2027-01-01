import React, { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Dimensions, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';

import {
  useWalkthroughActions,
  useWalkthroughRectForStep,
  useWalkthroughStepForIds,
  type WalkthroughRect,
} from './context';

/**
 * Wraps a UI element the walkthrough can spotlight. Reports its window
 * rectangle when the tour asks for it and when its layout changes.
 */
export function WalkthroughTarget({
  id,
  children,
  style,
}: {
  id: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const ref = useRef<View>(null);
  const { registerTarget, notifyTargetLayout } = useWalkthroughActions();

  useEffect(() => {
    const measure = (cb: (rect: WalkthroughRect | null) => void) => {
      const node = ref.current as unknown as
        | {
            measureInWindow?: (
              cb: (x: number, y: number, width: number, height: number) => void,
            ) => void;
            getBoundingClientRect?: () => { left: number; top: number; width: number; height: number };
          }
        | null;
      if (!node) {
        cb(null);
        return;
      }
      if (typeof node.measureInWindow === 'function') {
        node.measureInWindow((x, y, width, height) => {
          if (!Number.isFinite(x) || !Number.isFinite(y)) {
            cb(null);
            return;
          }
          cb({ x, y, width, height });
        });
        return;
      }
      if (typeof node.getBoundingClientRect === 'function') {
        const r = node.getBoundingClientRect();
        if (Number.isFinite(r.left) && Number.isFinite(r.top)) {
          cb({ x: r.left, y: r.top, width: r.width, height: r.height });
          return;
        }
      }
      cb(null);
    };
    return registerTarget(id, measure);
  }, [id, registerTarget]);

  return (
    <View
      ref={ref}
      collapsable={false}
      onLayout={() => notifyTargetLayout(id)}
      style={style}>
      {children}
    </View>
  );
}

/**
 * Scrolls the current tour target into view once per step. Screens pass their
 * ScrollView ref and merge the returned scroll props into their Screen.
 * Pass a stable (module-level) `stepIds` array.
 */
export function useWalkthroughScroll(
  scrollRef: RefObject<ScrollView | null>,
  stepIds: readonly string[],
  opts?: { topMargin?: number; bottomMargin?: number },
) {
  const step = useWalkthroughStepForIds(stepIds);
  const targetRect = useWalkthroughRectForStep(step?.id ?? null);
  const { refreshTarget, setScrolling } = useWalkthroughActions();
  const offsetRef = useRef(0);
  const lastKeyRef = useRef('');
  const animationRef = useRef<{ cancel: () => void } | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const topMargin = opts?.topMargin ?? 92;
  const bottomMargin = opts?.bottomMargin ?? 160;

  const cancelAnimation = useCallback(() => {
    animationRef.current?.cancel();
    animationRef.current = null;
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!step || !targetRect) {
      if (!step) lastKeyRef.current = '';
      return;
    }
    const key = step.id;
    if (lastKeyRef.current === key) return;

    const windowHeight = Dimensions.get('window').height;
    const visibleTop = topMargin;
    const visibleBottom = windowHeight - bottomMargin;
    let delta = 0;
    if (targetRect.height > visibleBottom - visibleTop) {
      delta = targetRect.y - visibleTop;
    } else if (targetRect.y < visibleTop) {
      delta = targetRect.y - visibleTop;
    } else if (targetRect.y + targetRect.height > visibleBottom) {
      delta = targetRect.y + targetRect.height - visibleBottom;
    }
    if (Math.abs(delta) < 6) {
      lastKeyRef.current = key;
      return;
    }
    lastKeyRef.current = key;

    const startY = offsetRef.current;
    const endY = Math.max(0, startY + delta);
    const distance = Math.abs(endY - startY);
    if (distance < 1) return;

    cancelAnimation();
    setScrolling(true);
    // Smooth eased scroll animation (works consistently on native and web).
    const duration = Math.round(Math.min(560, Math.max(300, 300 + Math.min(240, distance * 0.45))));
    const startedAt = { value: -1 };
    let raf = 0;
    let cancelled = false;
    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
    const tick = (now: number) => {
      if (cancelled) return;
      if (startedAt.value < 0) startedAt.value = now;
      const progress = Math.min(1, (now - startedAt.value) / duration);
      const y = startY + (endY - startY) * easeOutCubic(progress);
      offsetRef.current = y;
      scrollRef.current?.scrollTo?.({ y, animated: false });
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        animationRef.current = null;
        refreshTimerRef.current = setTimeout(() => {
          refreshTimerRef.current = null;
          refreshTarget();
          refreshTimerRef.current = setTimeout(() => {
            refreshTimerRef.current = null;
            setScrolling(false);
          }, 140);
        }, 60);
      }
    };

    raf = requestAnimationFrame(tick);
    animationRef.current = {
      cancel: () => {
        cancelled = true;
        if (raf) cancelAnimationFrame(raf);
      },
    };
  }, [step, targetRect, refreshTarget, scrollRef, topMargin, bottomMargin, cancelAnimation, setScrolling]);

  // Cancel in-flight scrolling when the step changes or the screen unmounts.
  useEffect(
    () => () => {
      cancelAnimation();
      setScrolling(false);
    },
    [step?.id, cancelAnimation, setScrolling],
  );

  return {
    onScroll: (event: { nativeEvent: { contentOffset: { y: number } } }) => {
      offsetRef.current = event.nativeEvent.contentOffset.y;
    },
    scrollEventThrottle: 16,
  };
}
