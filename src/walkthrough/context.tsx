import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'expo-router';

import { WALKTHROUGH_STEPS, isHomePathname, type WalkthroughStep } from './steps';
import { markWalkthroughSeen, shouldShowWalkthrough } from './storage';

export interface WalkthroughRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TargetMeasure = (cb: (rect: WalkthroughRect | null) => void) => void;

interface WalkthroughContextValue {
  active: boolean;
  stepIndex: number;
  step: WalkthroughStep | null;
  totalSteps: number;
  next: () => void;
  back: () => void;
  close: () => void;
  registerTarget: (id: string, measure: TargetMeasure) => () => void;
  notifyTargetLayout: (id: string) => void;
}

interface WalkthroughRectContextValue {
  targetRect: WalkthroughRect | null;
  refreshTarget: () => void;
}

const noop = () => {};
const WalkthroughContext = createContext<WalkthroughContextValue>({
  active: false,
  stepIndex: 0,
  step: null,
  totalSteps: WALKTHROUGH_STEPS.length,
  next: noop,
  back: noop,
  close: noop,
  registerTarget: () => noop,
  notifyTargetLayout: noop,
});
const WalkthroughRectContext = createContext<WalkthroughRectContextValue>({
  targetRect: null,
  refreshTarget: noop,
});

export function useWalkthrough(): WalkthroughContextValue {
  return useContext(WalkthroughContext);
}

export function useWalkthroughTargetRect(): WalkthroughRectContextValue {
  return useContext(WalkthroughRectContext);
}

/** True only while the Progress demo-heatmap step is the active tour step. */
export function useWalkthroughDemoHeatmap(): boolean {
  const { active, step } = useWalkthrough();
  return active && step?.id === 'progress-muscle';
}

/** True while any tour step is active (optionally limited to one screen). */
export function useWalkthroughStepForScreen(screen?: WalkthroughStep['screen']): WalkthroughStep | null {
  const { active, step } = useWalkthrough();
  if (!active || !step) return null;
  if (screen && step.screen !== screen) return null;
  return step;
}

/**
 * Global session for the new-user walkthrough. Mounted once in the root layout
 * so it survives screen changes; only activates for users who just completed
 * onboarding (local pending marker) and haven't dismissed it yet.
 */
export function WalkthroughProvider({
  pathname,
  children,
}: {
  pathname: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [active, setActive] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<WalkthroughRect | null>(null);

  const activeRef = useRef(false);
  const stepIndexRef = useRef(0);
  const suppressedRef = useRef(false);
  const checkingRef = useRef(false);
  const targetsRef = useRef<Map<string, TargetMeasure>>(new Map());
  const retryTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearRetries = useCallback(() => {
    for (const timer of retryTimersRef.current) clearTimeout(timer);
    retryTimersRef.current = [];
  }, []);

  const measureTarget = useCallback((id?: string) => {
    if (!activeRef.current) return;
    const targetId = id ?? WALKTHROUGH_STEPS[stepIndexRef.current]?.targetId;
    if (!targetId) return;
    const measure = targetsRef.current.get(targetId);
    if (!measure) return;
    measure((rect) => {
      if (!activeRef.current) return;
      if (WALKTHROUGH_STEPS[stepIndexRef.current]?.targetId !== targetId) return;
      if (!rect || rect.width <= 4 || rect.height <= 4) return;
      setTargetRect((prev) =>
        prev &&
        Math.abs(prev.x - rect.x) < 0.5 &&
        Math.abs(prev.y - rect.y) < 0.5 &&
        Math.abs(prev.width - rect.width) < 0.5 &&
        Math.abs(prev.height - rect.height) < 0.5
          ? prev
          : rect,
      );
    });
  }, []);

  const refreshTarget = useCallback(() => {
    measureTarget();
  }, [measureTarget]);

  const registerTarget = useCallback((id: string, measure: TargetMeasure) => {
    targetsRef.current.set(id, measure);
    return () => {
      if (targetsRef.current.get(id) === measure) targetsRef.current.delete(id);
    };
  }, []);

  const notifyTargetLayout = useCallback(
    (id: string) => {
      if (!activeRef.current) return;
      if (WALKTHROUGH_STEPS[stepIndexRef.current]?.targetId === id) {
        measureTarget(id);
      }
    },
    [measureTarget],
  );

  const finishTour = useCallback(() => {
    activeRef.current = false;
    stepIndexRef.current = 0;
    suppressedRef.current = true;
    setActive(false);
    setStepIndex(0);
    setTargetRect(null);
    clearRetries();
    markWalkthroughSeen().catch(() => {});
  }, [clearRetries]);

  const close = useCallback(() => {
    if (!activeRef.current) return;
    finishTour();
  }, [finishTour]);

  const goToStep = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(WALKTHROUGH_STEPS.length - 1, index));
      const previous = WALKTHROUGH_STEPS[stepIndexRef.current];
      const next = WALKTHROUGH_STEPS[clamped];
      stepIndexRef.current = clamped;
      setStepIndex(clamped);
      setTargetRect(null);
      clearRetries();
      if (!previous || previous.screen === next.screen) return;

      if (next.screen === 'settings') {
        router.push('/settings' as never);
      } else if (previous.screen === 'settings') {
        if (router.canGoBack()) router.back();
        else router.navigate(next.route as never);
      } else {
        router.navigate(next.route as never);
      }
    },
    [clearRetries, router],
  );

  const next = useCallback(() => {
    if (!activeRef.current) return;
    if (stepIndexRef.current >= WALKTHROUGH_STEPS.length - 1) {
      finishTour();
      return;
    }
    goToStep(stepIndexRef.current + 1);
  }, [finishTour, goToStep]);

  const back = useCallback(() => {
    if (!activeRef.current) return;
    if (stepIndexRef.current <= 0) {
      finishTour();
      return;
    }
    goToStep(stepIndexRef.current - 1);
  }, [finishTour, goToStep]);

  // Start the tour once for new users after they land on Home post-onboarding.
  useEffect(() => {
    // A brand-new onboarding cycle (e.g. new account in the same app session)
    // should be eligible again.
    const clean = pathname.replace(/\/+$/, '') || '/';
    if (clean === '/onboarding' || clean.startsWith('/auth')) {
      suppressedRef.current = false;
      return;
    }
    if (suppressedRef.current || activeRef.current || checkingRef.current) return;
    if (!isHomePathname(pathname)) return;
    checkingRef.current = true;
    let cancelled = false;
    shouldShowWalkthrough()
      .then((show) => {
        checkingRef.current = false;
        if (cancelled) return;
        if (!show || suppressedRef.current || activeRef.current) return;
        activeRef.current = true;
        stepIndexRef.current = 0;
        setStepIndex(0);
        setTargetRect(null);
        setActive(true);
      })
      .catch(() => {
        checkingRef.current = false;
      });
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  // Measure/remeasure the active target after a step change (and after screen
  // transitions/entrance animations settle).
  useEffect(() => {
    if (!active) return;
    const step = WALKTHROUGH_STEPS[stepIndex];
    if (!step) return;
    clearRetries();
    const delays = [0, 70, 200, 450, 800, 1200];
    retryTimersRef.current = delays.map((ms) =>
      setTimeout(() => measureTarget(step.targetId), ms),
    );
    return () => clearRetries();
  }, [active, stepIndex, measureTarget, clearRetries]);

  useEffect(() => () => {
    clearRetries();
    activeRef.current = false;
  }, [clearRetries]);

  const step = active ? WALKTHROUGH_STEPS[stepIndex] ?? null : null;

  const value = useMemo<WalkthroughContextValue>(
    () => ({
      active,
      stepIndex,
      step,
      totalSteps: WALKTHROUGH_STEPS.length,
      next,
      back,
      close,
      registerTarget,
      notifyTargetLayout,
    }),
    [active, stepIndex, step, next, back, close, registerTarget, notifyTargetLayout],
  );

  const rectValue = useMemo<WalkthroughRectContextValue>(
    () => ({ targetRect, refreshTarget }),
    [targetRect, refreshTarget],
  );

  return (
    <WalkthroughContext.Provider value={value}>
      <WalkthroughRectContext.Provider value={rectValue}>{children}</WalkthroughRectContext.Provider>
    </WalkthroughContext.Provider>
  );
}
