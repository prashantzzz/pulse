import React, { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Dimensions, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';

import {
  useWalkthrough,
  useWalkthroughTargetRect,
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
  const { registerTarget, notifyTargetLayout } = useWalkthrough();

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
  const { active, stepIndex, step } = useWalkthrough();
  const { targetRect, refreshTarget } = useWalkthroughTargetRect();
  const offsetRef = useRef(0);
  const lastKeyRef = useRef('');
  const topMargin = opts?.topMargin ?? 92;
  const bottomMargin = opts?.bottomMargin ?? 160;

  useEffect(() => {
    if (!active || !step) {
      lastKeyRef.current = '';
      return;
    }
    if (!stepIds.includes(step.id) || !targetRect) return;
    const key = `${stepIndex}:${step.id}`;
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
    const nextY = Math.max(0, offsetRef.current + delta);
    scrollRef.current?.scrollTo?.({ y: nextY, animated: true });
    const timer = setTimeout(() => refreshTarget(), 420);
    return () => clearTimeout(timer);
  }, [active, step, stepIndex, stepIds, targetRect, refreshTarget, scrollRef, topMargin, bottomMargin]);

  return {
    onScroll: (event: { nativeEvent: { contentOffset: { y: number } } }) => {
      offsetRef.current = event.nativeEvent.contentOffset.y;
    },
    scrollEventThrottle: 16,
  };
}
