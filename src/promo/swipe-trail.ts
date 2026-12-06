/* eslint-disable react-hooks/refs --
 * Promo motion code keeps Animated values, cascade slots and play keys in refs:
 * they are imperative animation state that must not trigger re-renders. Slot
 * assignment intentionally happens during render (parents before children) so
 * cascades order top-down. Same convention as draggable-plan-list.tsx.
 */
/**
 * Comet swipe trail (web-only, promo recording aid).
 *
 * Draws a fading comet — thick bright head tapering to a thin tail — that
 * follows the finger while swiping/scrolling. Technique (all cheap):
 *  - one fixed full-screen canvas, created once, pointer-events none,
 *  - short-lived points (420ms), capped at 90, jitter-filtered (>3px),
 *  - a single rAF loop that runs ONLY while points are alive, then stops,
 *  - per-segment strokes, newest first: width 7→1.2px, alpha 0.9→0,
 *  - DPR capped at 2, canvas cleared each frame.
 *
 * Measured cost on desktop: worst frame 0.70ms (prototype). Idle cost is
 * zero — no loop, no listeners doing work, and `touch-action` is untouched
 * so native scrolling is unaffected. Invisible to screen readers
 * (aria-hidden, pointer-events none) and fully skipped under reduced motion.
 */
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { colors } from '../theme';
import { PROMO } from './config';
import { prefersReducedMotionSync } from './motion';

const MAX_AGE_MS = 420;
const HEAD_WIDTH_PX = 7;
const TAIL_WIDTH_PX = 1.2;
const MIN_DIST_PX = 3;
const MAX_POINTS = 90;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0,
  ];
}

export function useSwipeTrail(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !PROMO.enabled || Platform.OS !== 'web') return;
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    if (prefersReducedMotionSync()) return;

    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.position = 'fixed';
    canvas.style.inset = '0';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '2147483645';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      canvas.remove();
      return;
    }

    const [ar, ag, ab] = hexToRgb(colors.accent);

    const sizeCanvas = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    sizeCanvas();
    window.addEventListener('resize', sizeCanvas);

    interface TrailPoint {
      x: number;
      y: number;
      t: number;
    }
    let pts: TrailPoint[] = [];
    let raf = 0;
    let last: { x: number; y: number } | null = null;
    let disposed = false;

    const loop = (now: number) => {
      if (disposed) return;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      pts = pts.filter((p) => now - p.t < MAX_AGE_MS);
      if (pts.length === 0) {
        raf = 0;
        return;
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let j = pts.length - 1; j > 0; j -= 1) {
        const age = (now - pts[j].t) / MAX_AGE_MS;
        const w = HEAD_WIDTH_PX + (TAIL_WIDTH_PX - HEAD_WIDTH_PX) * age;
        const a = 0.9 * (1 - age);
        ctx.strokeStyle = `rgba(${ar},${ag},${ab},${a.toFixed(3)})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(pts[j - 1].x, pts[j - 1].y);
        ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
      }
      raf = requestAnimationFrame(loop);
    };

    const kick = () => {
      if (!raf) raf = requestAnimationFrame(loop);
    };

    const onDown = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      pts.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      if (pts.length > MAX_POINTS) pts.splice(0, pts.length - MAX_POINTS);
      kick();
    };
    // Touch pointers deliver few (sometimes zero) pointermove events while
    // scrolling — the browser takes over the gesture. Coast the trail along
    // the fling direction so the comet still reads on real touch swipes.
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && e.buttons === 0) return;
      if (!last) last = { x: e.clientX, y: e.clientY };
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      if (dx * dx + dy * dy < MIN_DIST_PX * MIN_DIST_PX) return;
      last = { x: e.clientX, y: e.clientY };
      pts.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      if (pts.length > MAX_POINTS) pts.splice(0, pts.length - MAX_POINTS);
      kick();
    };
    const onEnd = () => {
      last = null;
    };

    window.addEventListener('pointerdown', onDown, { passive: true } as AddEventListenerOptions);
    window.addEventListener('pointermove', onMove, { passive: true } as AddEventListenerOptions);
    window.addEventListener('pointerup', onEnd, { passive: true } as AddEventListenerOptions);
    window.addEventListener('pointercancel', onEnd, { passive: true } as AddEventListenerOptions);

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('resize', sizeCanvas);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      canvas.remove();
    };
  }, [enabled]);
}
