import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Animated, Text, View } from 'react-native';

import { MOTION, motionDelay, motionDuration, motionTravel } from '../../motion/config';
import { MotionReveal } from '../../motion/reveal';
import { MotionSession, useEntranceMode } from '../../motion/session';

type TimingConfig = {
  duration?: number;
  delay?: number;
  toValue?: number;
};

const FAKE_ANIMATION = {
  start: (cb?: (result: { finished: boolean }) => void) => cb?.({ finished: true }),
  stop: jest.fn(),
  reset: jest.fn(),
};

function installAnimationSpies() {
  const rafQueue: Array<FrameRequestCallback> = [];
  const timingCalls: TimingConfig[] = [];
  const timingSpy = jest.spyOn(Animated, 'timing').mockImplementation(((_value: unknown, config: TimingConfig) => {
    timingCalls.push(config);
    return FAKE_ANIMATION;
  }) as unknown as typeof Animated.timing);
  const rafSpy = jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
  const cancelSpy = jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {});

  return {
    timingCalls,
    flushRaf() {
      const pending = rafQueue.splice(0);
      for (const cb of pending) cb(0);
    },
    restore() {
      timingSpy.mockRestore();
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
    },
  };
}

describe('revisit motion and entrance replay regressions', () => {
  let renderer: ReactTestRenderer | null = null;
  let units: ReturnType<typeof installAnimationSpies>;

  beforeEach(() => {
    jest.useFakeTimers();
    units = installAnimationSpies();
  });

  afterEach(() => {
    if (renderer) {
      act(() => renderer!.unmount());
      renderer = null;
    }
    units.restore();
    jest.useRealTimers();
  });

  it('does not replay an entrance when the 3s fallback window passes (screen loads twice regression)', () => {
    act(() => {
      renderer = create(
        <MotionSession pathname="/library">
          <MotionReveal variant="hero" delay={120} observe={false}>
            <Text>Library</Text>
          </MotionReveal>
        </MotionSession>,
      );
    });

    act(() => units.flushRaf());
    expect(units.timingCalls).toHaveLength(1);
    expect(units.timingCalls[0]).toMatchObject({
      duration: MOTION.duration.hero,
      delay: 120,
      toValue: 1,
    });

    // The old 3-second fallback timer used to fire a second time here.
    act(() => {
      jest.advanceTimersByTime(10_000);
    });
    expect(units.timingCalls).toHaveLength(1);
  });

  it('still plays once through the fallback when rAF is delayed, and never replays later', () => {
    act(() => {
      renderer = create(
        <MotionSession pathname="/library">
          <MotionReveal variant="card" delay={80} observe={false}>
            <Text>Library</Text>
          </MotionReveal>
        </MotionSession>,
      );
    });

    // rAF never runs; the 3s fallback is the only path that starts the reveal.
    expect(units.timingCalls).toHaveLength(0);
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(units.timingCalls).toHaveLength(1);

    // A late rAF callback must be ignored, and no further timer may replay it.
    act(() => {
      units.flushRaf();
      jest.advanceTimersByTime(10_000);
    });
    expect(units.timingCalls).toHaveLength(1);
  });

  it('does not restart an already-mounted reveal when the route context changes', () => {
    const screen = (
      <MotionSession pathname="/a">
        <MotionReveal variant="hero" observe={false}>
          <Text>Screen A</Text>
        </MotionReveal>
      </MotionSession>
    );

    act(() => {
      renderer = create(screen);
    });
    act(() => units.flushRaf());
    expect(units.timingCalls).toHaveLength(1);

    act(() => {
      renderer!.update(
        <MotionSession pathname="/b">
          <MotionReveal variant="hero" observe={false}>
            <Text>Screen A</Text>
          </MotionReveal>
        </MotionSession>,
      );
    });
    act(() => units.flushRaf());
    expect(units.timingCalls).toHaveLength(1);
  });

  it('plays compressed fast timing on a revisited route', () => {
    function ScreenProbe() {
      const mode = useEntranceMode();
      return (
        <View>
          <Text>{mode}</Text>
          <MotionReveal variant="hero" delay={200} observe={false}>
            <Text>Content</Text>
          </MotionReveal>
        </View>
      );
    }

    const tree = (pathname: string, screenKey: string) => (
      <MotionSession pathname={pathname}>
        <ScreenProbe key={screenKey} />
      </MotionSession>
    );

    act(() => {
      renderer = create(tree('/library', 'a'));
    });
    act(() => units.flushRaf());
    expect(units.timingCalls).toHaveLength(1);
    expect(units.timingCalls[0]).toMatchObject({
      duration: MOTION.duration.hero,
      delay: 200,
      toValue: 1,
    });

    // Visit another route, then come back to /library for the first revisit.
    act(() => {
      renderer!.update(tree('/workouts', 'b'));
    });
    act(() => units.flushRaf());
    act(() => {
      renderer!.update(tree('/library', 'c'));
    });
    act(() => units.flushRaf());

    expect(units.timingCalls).toHaveLength(3);
    const revisitConfig = units.timingCalls[2];
    expect(revisitConfig.duration).toBe(motionDuration('fast', MOTION.duration.hero));
    expect(revisitConfig.delay).toBe(motionDelay('fast', 200));
    expect(revisitConfig.duration!).toBeLessThan(MOTION.duration.hero);
    expect(revisitConfig.delay!).toBeLessThanOrEqual(MOTION.revisit.maxDelayMs);
    expect(revisitConfig.delay!).toBeLessThan(200);
  });

  it('scales durations, delays and travel down for revisit tokens', () => {
    expect(motionDuration('full', MOTION.duration.hero)).toBe(MOTION.duration.hero);
    expect(motionDuration('fast', MOTION.duration.hero)).toBeLessThan(MOTION.duration.hero);
    expect(motionDuration('fast', MOTION.duration.pop)).toBeGreaterThanOrEqual(MOTION.revisit.minDurationMs);

    expect(motionDelay('full', 900)).toBe(900);
    expect(motionDelay('fast', 900)).toBe(MOTION.revisit.maxDelayMs);
    expect(motionDelay('fast', 120)).toBeLessThan(120);

    expect(motionTravel('full', MOTION.travel.hero)).toBe(MOTION.travel.hero);
    expect(motionTravel('fast', MOTION.travel.hero)).toBeLessThan(MOTION.travel.hero);
  });
});
