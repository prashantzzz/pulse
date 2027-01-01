import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useRouter } from 'expo-router';

import { WALKTHROUGH_STEPS, isHomePathname, type WalkthroughStep } from './steps';
import { markWalkthroughSeen, shouldShowWalkthrough } from './storage';

/** Bottom tab icon to keep lit for each screen with a tab bar. */
const NAV_TARGET_BY_SCREEN: Partial<Record<WalkthroughStep['screen'], string>> = {
  home: 'nav-home',
  workouts: 'nav-workouts',
  progress: 'nav-progress',
  profile: 'nav-profile',
};
const NAV_BAR_TARGET_ID = 'nav-bar';

export interface WalkthroughRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TargetMeasure = (cb: (rect: WalkthroughRect | null) => void) => void;

interface WalkthroughSnapshot {
  active: boolean;
  stepIndex: number;
  step: WalkthroughStep | null;
  totalSteps: number;
  targetRect: WalkthroughRect | null;
  /** Active bottom-tab icon rectangle (kept lit while the rest of the nav dims). */
  navRect: WalkthroughRect | null;
  /** Measured bottom tab bar rectangle so the popup docks accurately on all sizes. */
  navBarRect: WalkthroughRect | null;
  /** True only once the spotlight is fully measured and stable, so nothing slides in view. */
  overlayVisible: boolean;
  /** True while an animated walkthrough scroll is running. */
  scrolling: boolean;
}

interface WalkthroughActions {
  next: () => void;
  back: () => void;
  close: () => void;
  refreshTarget: () => void;
  setScrolling: (scrolling: boolean) => void;
  registerTarget: (id: string, measure: TargetMeasure) => () => void;
  notifyTargetLayout: (id: string) => void;
}

export interface WalkthroughContextValue extends WalkthroughSnapshot, WalkthroughActions {}

interface WalkthroughStore {
  getSnapshot: () => WalkthroughSnapshot;
  subscribe: (listener: () => void) => () => void;
  setSnapshot: (
    patch: Partial<
      Pick<
        WalkthroughSnapshot,
        'active' | 'stepIndex' | 'targetRect' | 'navRect' | 'navBarRect' | 'overlayVisible' | 'scrolling'
      >
    >,
  ) => void;
}

function createWalkthroughStore(): WalkthroughStore {
  let snapshot: WalkthroughSnapshot = {
    active: false,
    stepIndex: 0,
    step: null,
    totalSteps: WALKTHROUGH_STEPS.length,
    targetRect: null,
    navRect: null,
    navBarRect: null,
    overlayVisible: false,
    scrolling: false,
  };
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSnapshot: (patch) => {
      const nextActive = patch.active ?? snapshot.active;
      const nextIndex = patch.stepIndex ?? snapshot.stepIndex;
      const nextRect = patch.targetRect !== undefined ? patch.targetRect : snapshot.targetRect;
      const nextNavRect = patch.navRect !== undefined ? patch.navRect : snapshot.navRect;
      const nextNavBarRect = patch.navBarRect !== undefined ? patch.navBarRect : snapshot.navBarRect;
      const nextOverlayVisible = patch.overlayVisible ?? snapshot.overlayVisible;
      const nextScrolling = patch.scrolling ?? snapshot.scrolling;
      if (
        nextActive === snapshot.active &&
        nextIndex === snapshot.stepIndex &&
        nextRect === snapshot.targetRect &&
        nextNavRect === snapshot.navRect &&
        nextNavBarRect === snapshot.navBarRect &&
        nextOverlayVisible === snapshot.overlayVisible &&
        nextScrolling === snapshot.scrolling
      ) {
        return;
      }
      snapshot = {
        active: nextActive,
        stepIndex: nextIndex,
        step: nextActive ? WALKTHROUGH_STEPS[nextIndex] ?? null : null,
        totalSteps: WALKTHROUGH_STEPS.length,
        targetRect: nextRect,
        navRect: nextNavRect,
        navBarRect: nextNavBarRect,
        overlayVisible: nextOverlayVisible,
        scrolling: nextScrolling,
      };
      listeners.forEach((listener) => listener());
    },
  };
}

const noop = () => {};
const fallbackSnapshot: WalkthroughSnapshot = {
  active: false,
  stepIndex: 0,
  step: null,
  totalSteps: WALKTHROUGH_STEPS.length,
  targetRect: null,
  navRect: null,
  navBarRect: null,
  overlayVisible: false,
  scrolling: false,
};
const fallbackStore: WalkthroughStore = {
  getSnapshot: () => fallbackSnapshot,
  subscribe: () => noop,
  setSnapshot: noop,
};
const fallbackActions: WalkthroughActions = {
  next: noop,
  back: noop,
  close: noop,
  refreshTarget: noop,
  setScrolling: noop,
  registerTarget: () => noop,
  notifyTargetLayout: noop,
};

const WalkthroughStoreContext = createContext<WalkthroughStore>(fallbackStore);
const WalkthroughActionsContext = createContext<WalkthroughActions>(fallbackActions);

/** Full reactive snapshot + stable actions (used by the overlay and tests). */
export function useWalkthrough(): WalkthroughContextValue {
  const store = useContext(WalkthroughStoreContext);
  const actions = useContext(WalkthroughActionsContext);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return useMemo(() => ({ ...snapshot, ...actions }), [snapshot, actions]);
}

/** Stable actions only - target wrappers do not re-render on step changes. */
export function useWalkthroughActions(): WalkthroughActions {
  return useContext(WalkthroughActionsContext);
}

/** True only while the Progress demo-heatmap step is the active tour step. */
export function useWalkthroughDemoHeatmap(): boolean {
  const store = useContext(WalkthroughStoreContext);
  const getSnapshot = useCallback(() => {
    const s = store.getSnapshot();
    return s.active && s.step?.id === 'progress-muscle';
  }, [store]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

/** Active tour step, but only for the requested screen (avoids cross-screen re-renders). */
export function useWalkthroughStepForScreen(screen?: WalkthroughStep['screen']): WalkthroughStep | null {
  const store = useContext(WalkthroughStoreContext);
  const getSnapshot = useCallback(() => {
    const s = store.getSnapshot();
    if (!s.active || !s.step) return null;
    if (screen && s.step.screen !== screen) return null;
    return s.step;
  }, [store, screen]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

/** True while any tour step is active (used by screens for finish cleanup). */
export function useWalkthroughActive(): boolean {
  const store = useContext(WalkthroughStoreContext);
  const getSnapshot = useCallback(() => store.getSnapshot().active, [store]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

/** Active tour step only when its id is in this screen's list (stable array expected). */
export function useWalkthroughStepForIds(stepIds: readonly string[]): WalkthroughStep | null {
  const store = useContext(WalkthroughStoreContext);
  const getSnapshot = useCallback(() => {
    const s = store.getSnapshot();
    if (!s.active || !s.step) return null;
    return stepIds.includes(s.step.id) ? s.step : null;
  }, [store, stepIds]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

/** Target rectangle, subscribed only while `stepId` matches the active step. */
export function useWalkthroughRectForStep(stepId: string | null): WalkthroughRect | null {
  const store = useContext(WalkthroughStoreContext);
  const getSnapshot = useCallback(() => {
    if (!stepId) return null;
    const s = store.getSnapshot();
    return s.active && s.step?.id === stepId ? s.targetRect : null;
  }, [store, stepId]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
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
  const [store] = useState<WalkthroughStore>(createWalkthroughStore);

  const activeRef = useRef(false);
  const stepIndexRef = useRef(0);
  const suppressedRef = useRef(false);
  const checkingRef = useRef(false);
  const checkSeqRef = useRef(0);
  const targetsRef = useRef<Map<string, TargetMeasure>>(new Map());
  const retryTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const measureHoldUntilRef = useRef(0);

  const clearRetries = useCallback(() => {
    for (const timer of retryTimersRef.current) clearTimeout(timer);
    retryTimersRef.current = [];
  }, []);

  const clearRevealTimer = useCallback(() => {
    if (revealTimerRef.current) {
      clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
  }, []);

  // Reveal the overlay only once every spotlight rect is measured and stable,
  // so the cutout never slides/appears partially in front of the user.
  const scheduleReveal = useCallback(
    (delay = 220) => {
      clearRevealTimer();
      revealTimerRef.current = setTimeout(() => {
        revealTimerRef.current = null;
        if (!activeRef.current) return;
        const snap = store.getSnapshot();
        if (snap.scrolling) return;
        const step = WALKTHROUGH_STEPS[stepIndexRef.current];
        if (!step) return;
        const hasTarget = Boolean(
          snap.targetRect && snap.targetRect.width > 4 && snap.targetRect.height > 4,
        );
        const navId = NAV_TARGET_BY_SCREEN[step.screen];
        const hasNav = !navId || Boolean(snap.navRect && snap.navRect.width > 2 && snap.navRect.height > 2);
        const hasNavBar = !navId || Boolean(snap.navBarRect && snap.navBarRect.height > 10);
        if (hasTarget && hasNav && hasNavBar && !snap.overlayVisible) {
          store.setSnapshot({ overlayVisible: true });
        }
      }, delay);
    },
    [clearRevealTimer, store],
  );

  const setScrolling = useCallback(
    (scrolling: boolean) => {
      if (store.getSnapshot().scrolling === scrolling) return;
      if (scrolling) {
        clearRevealTimer();
        store.setSnapshot({ scrolling: true, overlayVisible: false });
      } else {
        store.setSnapshot({ scrolling: false });
        scheduleReveal(110);
      }
    },
    [clearRevealTimer, scheduleReveal, store],
  );

  const measureTarget = useCallback(
    (id?: string) => {
      if (!activeRef.current) return;
      if (Date.now() < measureHoldUntilRef.current) return;
      const step = WALKTHROUGH_STEPS[stepIndexRef.current];
      const targetId = id ?? step?.targetId;
      if (!targetId) return;

      const measure = targetsRef.current.get(targetId);
      if (measure) {
        measure((rect) => {
          if (!activeRef.current) return;
          if (WALKTHROUGH_STEPS[stepIndexRef.current]?.targetId !== targetId) return;
          if (!rect || rect.width <= 4 || rect.height <= 4) return;
          const prev = store.getSnapshot().targetRect;
          if (
            prev &&
            Math.abs(prev.x - rect.x) < 0.5 &&
            Math.abs(prev.y - rect.y) < 0.5 &&
            Math.abs(prev.width - rect.width) < 0.5 &&
            Math.abs(prev.height - rect.height) < 0.5
          ) {
            return;
          }
          store.setSnapshot({ targetRect: rect, overlayVisible: false });
          scheduleReveal(220);
        });
      }

      // Keep the active tab's navigation icon + bar measured alongside the target.
      if (step) {
        const navId = NAV_TARGET_BY_SCREEN[step.screen];
        if (!navId) {
          const snap = store.getSnapshot();
          if (snap.navRect !== null || snap.navBarRect !== null) {
            store.setSnapshot({ navRect: null, navBarRect: null, overlayVisible: false });
          }
          return;
        }

        const navMeasure = targetsRef.current.get(navId);
        if (navMeasure) {
          navMeasure((rect) => {
            if (!activeRef.current) return;
            const current = WALKTHROUGH_STEPS[stepIndexRef.current];
            if (!current || current.screen !== step.screen) return;
            const nextRect = rect && rect.width > 2 && rect.height > 2 ? rect : null;
            const prev = store.getSnapshot().navRect;
            if (prev === nextRect) return;
            if (
              prev &&
              nextRect &&
              Math.abs(prev.x - nextRect.x) < 0.5 &&
              Math.abs(prev.y - nextRect.y) < 0.5 &&
              Math.abs(prev.width - nextRect.width) < 0.5 &&
              Math.abs(prev.height - nextRect.height) < 0.5
            ) {
              return;
            }
            store.setSnapshot({ navRect: nextRect, overlayVisible: false });
            scheduleReveal(220);
          });
        }

        const navBarMeasure = targetsRef.current.get(NAV_BAR_TARGET_ID);
        if (navBarMeasure) {
          navBarMeasure((rect) => {
            if (!activeRef.current) return;
            const current = WALKTHROUGH_STEPS[stepIndexRef.current];
            if (!current || current.screen !== step.screen) return;
            const nextRect = rect && rect.width > 10 && rect.height > 10 ? rect : null;
            const prev = store.getSnapshot().navBarRect;
            if (prev === nextRect) return;
            if (
              prev &&
              nextRect &&
              Math.abs(prev.x - nextRect.x) < 0.5 &&
              Math.abs(prev.y - nextRect.y) < 0.5 &&
              Math.abs(prev.width - nextRect.width) < 0.5 &&
              Math.abs(prev.height - nextRect.height) < 0.5
            ) {
              return;
            }
            store.setSnapshot({ navBarRect: nextRect, overlayVisible: false });
            scheduleReveal(220);
          });
        }
      }
    },
    [scheduleReveal, store],
  );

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

  const scheduleMeasure = useCallback(
    (targetId: string, startDelay = 0) => {
      clearRetries();
      measureHoldUntilRef.current = startDelay > 0 ? Date.now() + startDelay : 0;
      const delays = [0, 80, 190, 330, 500, 680, 880, 1100, 1400];
      retryTimersRef.current = delays.map((ms) =>
        setTimeout(() => measureTarget(targetId), startDelay + ms),
      );
    },
    [clearRetries, measureTarget],
  );

  const finishTour = useCallback((returnHome = false) => {
    activeRef.current = false;
    stepIndexRef.current = 0;
    suppressedRef.current = true;
    measureHoldUntilRef.current = 0;
    clearRetries();
    clearRevealTimer();
    store.setSnapshot({
      active: false,
      stepIndex: 0,
      targetRect: null,
      navRect: null,
      navBarRect: null,
      overlayVisible: false,
      scrolling: false,
    });
    markWalkthroughSeen().catch(() => {});
    if (returnHome) {
      const nav = router as typeof router & { dismissTo?: (href: never) => void };
      if (typeof nav.dismissTo === 'function') {
        // Pop Settings back to the tab shell and land on Home without leaving
        // a duplicate tab screen in the root stack.
        nav.dismissTo('/(tabs)/home' as never);
      } else {
        router.replace('/(tabs)/home' as never);
      }
    }
  }, [clearRetries, clearRevealTimer, router, store]);

  const close = useCallback(() => {
    if (!activeRef.current) return;
    finishTour(false);
  }, [finishTour]);

  const goToStep = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(WALKTHROUGH_STEPS.length - 1, index));
      const previous = WALKTHROUGH_STEPS[stepIndexRef.current];
      const next = WALKTHROUGH_STEPS[clamped];
      const screenChanged = Boolean(previous && previous.screen !== next.screen);
      stepIndexRef.current = clamped;
      clearRevealTimer();
      store.setSnapshot({
        stepIndex: clamped,
        targetRect: null,
        overlayVisible: false,
        scrolling: false,
        ...(screenChanged ? { navRect: null, navBarRect: null } : {}),
      });
      clearRetries();
      // Let the screen transition animation play before measuring/highlighting.
      const transitionDelay = screenChanged
        ? next.screen === 'settings' || previous?.screen === 'settings'
          ? 320
          : 220
        : 0;
      scheduleMeasure(next.targetId, transitionDelay);
      if (!screenChanged) return;

      if (next.screen === 'settings') {
        router.push('/settings' as never);
      } else if (previous?.screen === 'settings') {
        if (router.canGoBack()) router.back();
        else router.navigate(next.route as never);
      } else {
        router.navigate(next.route as never);
      }
    },
    [clearRetries, clearRevealTimer, router, scheduleMeasure, store],
  );

  const next = useCallback(() => {
    if (!activeRef.current) return;
    if (stepIndexRef.current >= WALKTHROUGH_STEPS.length - 1) {
      finishTour(true);
      return;
    }
    goToStep(stepIndexRef.current + 1);
  }, [finishTour, goToStep]);

  const back = useCallback(() => {
    if (!activeRef.current) return;
    if (stepIndexRef.current <= 0) {
      finishTour(false);
      return;
    }
    goToStep(stepIndexRef.current - 1);
  }, [finishTour, goToStep]);

  // Start the tour once for new users after they land on Home post-onboarding.
  useEffect(() => {
    const clean = pathname.replace(/\/+$/, '') || '/';
    if (clean === '/onboarding' || clean.startsWith('/auth')) {
      suppressedRef.current = false;
      return;
    }
    if (suppressedRef.current || activeRef.current || checkingRef.current) return;
    if (!isHomePathname(pathname)) return;
    const seq = checkSeqRef.current + 1;
    checkSeqRef.current = seq;
    checkingRef.current = true;
    shouldShowWalkthrough()
      .then((show) => {
        if (checkSeqRef.current !== seq) return;
        checkingRef.current = false;
        if (!show || suppressedRef.current || activeRef.current) return;
        activeRef.current = true;
        stepIndexRef.current = 0;
        store.setSnapshot({
          active: true,
          stepIndex: 0,
          targetRect: null,
          navRect: null,
          navBarRect: null,
          overlayVisible: false,
          scrolling: false,
        });
        scheduleMeasure(WALKTHROUGH_STEPS[0].targetId);
      })
      .catch(() => {
        if (checkSeqRef.current === seq) checkingRef.current = false;
      });
    return () => {
      if (checkSeqRef.current === seq) {
        checkSeqRef.current += 1;
        checkingRef.current = false;
      }
    };
  }, [pathname, scheduleMeasure, store]);

  useEffect(
    () => () => {
      clearRetries();
      clearRevealTimer();
      activeRef.current = false;
    },
    [clearRetries, clearRevealTimer],
  );

  const actions = useMemo<WalkthroughActions>(
    () => ({
      next,
      back,
      close,
      refreshTarget,
      setScrolling,
      registerTarget,
      notifyTargetLayout,
    }),
    [next, back, close, refreshTarget, setScrolling, registerTarget, notifyTargetLayout],
  );

  return (
    <WalkthroughStoreContext.Provider value={store}>
      <WalkthroughActionsContext.Provider value={actions}>{children}</WalkthroughActionsContext.Provider>
    </WalkthroughStoreContext.Provider>
  );
}
