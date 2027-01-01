/* eslint-disable react-hooks/refs --
 * Count-up keeps its animation bookkeeping in refs (imperative state that
 * must not trigger re-renders). Imperative Animated callbacks update the
 * display string without restarting the scheduler.
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Animated, Platform } from 'react-native';

import { MOTION, motionDelay, motionDuration } from './config';
import { EASE, useReducedMotion } from './motion';
import { useEntranceMode } from './session';
import { useAnimatedValue } from '../lib/useAnimatedValue';

const NUMBER_RE = /-?\d{1,3}(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?/;

export interface ParsedNumber {
  prefix: string;
  value: number;
  decimals: number;
  grouped: boolean;
  suffix: string;
}

export function parseMetric(text: string): ParsedNumber | null {
  const m = NUMBER_RE.exec(text);
  if (!m) return null;
  const raw = m[0];
  const value = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  const decimals = raw.includes('.') ? raw.split('.')[1].length : 0;
  return {
    prefix: text.slice(0, m.index),
    value,
    decimals,
    grouped: raw.includes(','),
    suffix: text.slice(m.index + raw.length),
  };
}

export function formatMetric(v: number, p: ParsedNumber): string {
  const fixed = v.toFixed(p.decimals);
  const [int, dec] = fixed.split('.');
  const grouped = p.grouped ? Number(int).toLocaleString('en-US') : int;
  return `${p.prefix}${grouped}${dec ? `.${dec}` : ''}${p.suffix}`;
}

/**
 * Counts a numeric label up once on the mounted screen visit (full timing on
 * the first visit, fast timing on revisits), then renders the original
 * formatted value untouched on every later render / value change.
 */
export function useCountUp(value: ReactNode, enabled: boolean, nodeRef?: RefObject<unknown>): ReactNode {
  const mode = useEntranceMode();
  const activeAtMount = mode !== 'off';
  const reduced = useReducedMotion();

  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : null;
  // Clock/timer strings ("12:34") must keep true real-time behavior.
  const parsed =
    activeAtMount && enabled && text != null && !text.includes(':') ? parseMetric(text) : null;
  const valueKey = parsed
    ? `${parsed.prefix}|${parsed.value}|${parsed.decimals}|${parsed.grouped}|${parsed.suffix}`
    : '';

  const anim = useAnimatedValue(0);
  const [display, setDisplay] = useState<string | null>(null);
  const st = useRef({ settled: false, runKey: '', last: 0 });
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  useEffect(() => {
    if (!parsed || reduced) return;
    const s = st.current;
    if (s.settled) return;

    const runKey = valueKey;
    if (s.runKey === runKey) return;
    s.runKey = runKey;

    const from = s.last;
    let dead = false;
    let started = false;
    let raf = 0;
    let io: IntersectionObserver | null = null;
    let listener: string | null = null;

    let fallback: ReturnType<typeof setTimeout> | null = null;

    const start = () => {
      if (dead || started) return;
      started = true;
      if (fallback) {
        clearTimeout(fallback);
        fallback = null;
      }
      if (from === parsed.value) {
        s.settled = true;
        s.last = parsed.value;
        setDisplay(null);
        return;
      }

      anim.stopAnimation();
      anim.setValue(from);
      setDisplay(formatMetric(from, parsed));
      listener = anim.addListener(({ value: v }) => {
        s.last = v;
        const next = formatMetric(v, parsed);
        setDisplay((prev) => (prev === next ? prev : next));
      });
      const handle = listener;
      Animated.timing(anim, {
        toValue: parsed.value,
        duration: motionDuration(mode, MOTION.duration.counter),
        delay: motionDelay(mode, MOTION.duration.counterDelayMs),
        easing: EASE.entrance,
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (handle) {
          anim.removeListener(handle);
          if (listener === handle) listener = null;
        }
        if (finished && !dead) {
          s.settled = true;
          s.last = parsed.value;
          setDisplay(null);
        }
      });
    };

    fallback = setTimeout(start, 3000);

    if (nodeRef && Platform.OS === 'web' && typeof IntersectionObserver !== 'undefined') {
      const node = nodeRef.current as HTMLElement | null;
      if (node && typeof node.getBoundingClientRect === 'function') {
        const rect = node.getBoundingClientRect();
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        if (rect.top < vh * 0.98 && rect.bottom > 0) {
          raf = requestAnimationFrame(start);
        } else {
          io = new IntersectionObserver(
            (entries) => {
              if (entries.some((e) => e.isIntersecting)) {
                io?.disconnect();
                io = null;
                start();
              }
            },
            { threshold: 0.02 },
          );
          io.observe(node);
        }
      } else {
        raf = requestAnimationFrame(start);
      }
    } else {
      raf = requestAnimationFrame(start);
    }

    return () => {
      dead = true;
      if (s.runKey === runKey) s.runKey = '';
      if (fallback) {
        clearTimeout(fallback);
        fallback = null;
      }
      if (raf) cancelAnimationFrame(raf);
      io?.disconnect();
      if (listener) {
        anim.removeListener(listener);
        listener = null;
      }
      anim.stopAnimation();
    };
    // parsed is fully described by valueKey; avoid restarting on object identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueKey, mode, reduced, nodeRef, anim]);

  if (!parsed) return value;
  if (reduced || st.current.settled) return value;
  return display ?? formatMetric(0, parsed);
}
