import { learn, readiness, type Readiness } from '../../lib/coaching';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { useAnimatedValue } from '../../lib/useAnimatedValue';

import { MotionMetric, T } from '../../components/Text';
import { MotionReveal } from '../../motion';
import { Avatar } from '../../components/misc';
import { Card, horizontalSwipeLockProps, Icon, ProgressBar, Row, Screen, Section, Tag } from '../../components/ui';
import { TodayWorkoutCard } from '../../components/workout-card';
import { EXERCISE_MAP, MUSCLE_GROUPS } from '../../data/exercises';
import { formatGreetingName, greetingFor } from '../../lib/greeting';
import { requestProgressTab, toProgressView } from '../../lib/nav-intent';
import {
  currentStreak,
  detectPRs,
  formatCompact,
  getSmartTodayPlan,
  safeTs, previousEquivalent,
  nextMoves,
  workoutsInLastDays,
  workoutStats,
  type NextMove,
} from '../../lib/stats';
import { toUserVolume, formatUserWeightWithUnit } from '../../lib/units';
import { usePulse } from '../../store/useStore';
import { colors, gradients, layout, radius, spacing, useAccent } from '../../theme';
import { WalkthroughTarget, useWalkthroughScroll } from '../../walkthrough/target';
import { useWalkthroughActive } from '../../walkthrough/context';

const HOME_WALKTHROUGH_STEPS = ['home-today', 'home-next-move'] as const;

export default function HomeScreen() {
  // subscribe so this screen re-renders (and recreates its children) live on accent change
  useAccent();
  const accentKey = usePulse((s) => s.accentKey);
  const router = useRouter();
  const profile = usePulse((s) => s.profile);
  const workouts = usePulse((s) => s.workouts);
  const plans = usePulse((s) => s.plans);
  const activeWorkout = usePulse((s) => s.activeWorkout);
  const startWorkout = usePulse((s) => s.startWorkout);
  const weightUnit = usePulse((s) => s.weightUnit);

  const [manualSelectedPlanId, setManualSelectedPlanId] = useState<string | null>(null);
  const smartPlanResult = getSmartTodayPlan(workouts, plans, activeWorkout, manualSelectedPlanId);

  const greeting = greetingFor();
  const week = workoutsInLastDays(workouts, 7);
  const weekStats = week.reduce((acc, w) => {
    const st = workoutStats(w);
    acc.volume += st.volumeKg;
    acc.sets += st.sets;
    return acc;
  }, { volume: 0, sets: 0 });
  const twoWeeks = workoutsInLastDays(workouts, 14);
  const prevWeekWorkouts = twoWeeks.filter((w) => !week.some((cw) => cw.id === w.id));
  const prevWeekVolume = prevWeekWorkouts.reduce((sum, w) => sum + workoutStats(w).volumeKg, 0);
  const weekVolDelta = prevWeekVolume > 0
    ? Math.round(((weekStats.volume - prevWeekVolume) / prevWeekVolume) * 100)
    : null;
  const streak = currentStreak(workouts);
  const last = workouts.reduce<typeof workouts[number] | null>((best, w) => (!best || safeTs(w) > safeTs(best) ? w : best), null) ?? workouts[workouts.length - 1];
  const lastPrevSession = last ? previousEquivalent(workouts, last) : undefined;
  const recentPrs = last ? [...detectPRs(last, workouts)].sort((a, b) => b.deltaPct - a.deltaPct) : [];
  const coaching = usePulse(s => s.coaching);
  const updateCoaching = usePulse(s => s.updateCoaching);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const feeling = readiness(coaching, now);
  const suggestions = activeWorkout ? [] : nextMoves(workouts, plans, smartPlanResult.plan?.id, weightUnit, profile, coaching);

  const [hidden, setHidden] = useState<NextMove['kind'][]>([]);
  const moves = suggestions.filter(m => !hidden.includes(m.kind));

  // celebrate the PR with a mount pulse
  const pulse = useAnimatedValue(0);
  useEffect(() => {
    Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start();
  }, [pulse]);

  const pr = recentPrs[0];
  const first = last ? EXERCISE_MAP[last.exercises[0]?.exerciseId] : null;
  const lastStats = last ? workoutStats(last) : null;

  const firstName = formatGreetingName(profile?.name);
  const screenScrollRef = useRef<ScrollView>(null);
  const walkthroughActive = useWalkthroughActive();
  const wasWalkthroughActiveRef = useRef(walkthroughActive);
  const walkthroughScrollProps = useWalkthroughScroll(screenScrollRef, HOME_WALKTHROUGH_STEPS, {
    bottomMargin: 350,
  });

  // When the tour ends (Finish returns Home), bring the Home screen back to the top.
  useEffect(() => {
    const wasActive = wasWalkthroughActiveRef.current;
    wasWalkthroughActiveRef.current = walkthroughActive;
    if (wasActive && !walkthroughActive) {
      screenScrollRef.current?.scrollTo({ y: 0, animated: true });
    }
  }, [walkthroughActive]);

  return (
    <Screen
      scroll
      scrollRef={screenScrollRef}
      scrollProps={walkthroughScrollProps}
      onSwipeLeft={() => router.navigate('/(tabs)/workouts' as never)}
      contentStyle={{ paddingBottom: layout.tabContentBottomPad, paddingTop: layout.screenTopPad }}>
      {/* header */}
      <MotionReveal observe={false}>
        <Row align="space-between" style={{ marginBottom: spacing.lg }}>
          <View>
            <T variant="h2">
              {greeting.heading}, {firstName}
            </T>
            <T variant="small" dim style={{ marginTop: 2 }}>
              {greeting.sub}
            </T>
          </View>
          <Row gap={10}>
            <MotionReveal variant="pop" delay={70} observe={false}>
              <View style={[styles.streakChip, { backgroundColor: colors.accentSoft, borderColor: `${colors.accent}33` }]}>
                <Ionicons name="flame" size={16} color={colors.accent} />
                <MotionMetric value={`${streak}`} variant="bodySemi" style={{ fontSize: 15, color: colors.accent }} />
              </View>
            </MotionReveal>
            <Pressable onPress={() => router.navigate('/(tabs)/profile' as never)}>
              <Avatar name={profile?.name ?? 'Athlete'} uri={profile?.avatarUrl} size={40} hue={90} showRing={streak > 0} />
            </Pressable>
          </Row>
        </Row>
      </MotionReveal>

      {/* today's workout hero */}
      <MotionReveal variant="hero" delay={130} observe={false}>
      <WalkthroughTarget id="home-today">
      {smartPlanResult.state === 'NO_PLANS' ? (
        <View style={{ marginTop: spacing.lg }}>
          <Card key={`starter-${accentKey}`} gradient="charcoal" style={{ padding: spacing.lg, borderRadius: radius.xxl, borderWidth: 1, borderColor: `${colors.accent}33` }}>
            <Row align="space-between" style={{ marginBottom: spacing.xs }}>
              <Tag label="Get Started" color={colors.accent} bg={colors.accentSoft} />
              <T variant="micro" muted>
                3–5 Days / Week
              </T>
            </Row>
            <T variant="h2" style={{ marginTop: 6 }}>
              Choose a Workout Plan
            </T>
            <T variant="small" dim style={{ marginTop: 4, lineHeight: 18 }}>
              Select an evidence-based routine from our template library, built on 2026 ACSM guidelines.
            </T>
            <Pressable
              onPress={() => router.navigate('/(tabs)/workouts' as never)}
              style={({ pressed }) => [styles.starterCta, pressed && { opacity: 0.9 }]}>
              <LinearGradient key={`starter-cta-${accentKey}`} colors={[gradients.accent[0], gradients.accent[1]]} style={[StyleSheet.absoluteFill, { borderRadius: 999 }]} />
              <T variant="bodySemi" style={{ color: colors.bg, fontSize: 14.5 }}>
                Browse Workout Templates
              </T>
              <Ionicons name="arrow-forward" size={16} color={colors.bg} />
            </Pressable>
          </Card>
        </View>
      ) : (
        <View style={{ marginTop: spacing.lg }}>
          <TodayWorkoutCard
            key={`hero-${accentKey}`}
            plan={smartPlanResult.plan ?? smartPlanResult.nextUpPlan}
            prevWorkout={smartPlanResult.prevEquivalent}
            plans={plans}
            onSelectPlan={(p) => setManualSelectedPlanId(p.id)}
            completedWorkout={smartPlanResult.state === 'COMPLETED_TODAY' ? smartPlanResult.completedWorkout : null}
            activeWorkout={smartPlanResult.state === 'IN_PROGRESS' ? smartPlanResult.activeWorkout : null}
            isLongLayoff={smartPlanResult.isLongLayoff}
            onResume={() => {
              if (activeWorkout) {
                router.push(`/workout/${activeWorkout.id}`);
              }
            }}
            onStart={(targetPlan) => {
              const p = targetPlan ?? smartPlanResult.plan ?? smartPlanResult.nextUpPlan ?? plans[0];
              if (p) {
                const w = startWorkout(p.title, p.exercises, p.id);
                router.push(`/workout/${w.id}`);
              }
            }}
          />
        </View>
      )}
      </WalkthroughTarget>
      </MotionReveal>

      {/* quick summary */}
      <Section title="Quick Summary">
        <Card gradient="charcoal" style={{ padding: spacing.lg }}>
          <Row align="space-between" style={{ marginBottom: spacing.md }}>
            <T variant="label" dim>
              Last 7 days
            </T>
            {weekVolDelta != null ? (
              <Row gap={16}>
                <Row gap={4}>
                  <Ionicons
                    name={weekVolDelta >= 0 ? 'trending-up' : 'trending-down'}
                    size={14}
                    color={weekVolDelta >= 0 ? colors.accent : colors.red}
                  />
                  <T
                    variant="smallMedium"
                    style={{
                      color: weekVolDelta >= 0 ? colors.accent : colors.red,
                      fontSize: 12,
                    }}>
                    {weekVolDelta >= 0 ? '+' : ''}{weekVolDelta}%
                  </T>
                </Row>
              </Row>
            ) : null}
          </Row>
          <Row align="space-between">
            <View style={{ alignItems: 'center', gap: 4 }}>
              <T variant="num">{week.length}</T>
              <T variant="micro" muted>
                Workouts
              </T>
            </View>
            <View style={styles.dividerV} />
            <View style={{ alignItems: 'center', gap: 4 }}>
              <T variant="num" accent>
                {formatCompact(toUserVolume(weekStats.volume, weightUnit))}
              </T>
              <T variant="micro" muted>
                Volume ({weightUnit})
              </T>
            </View>
            <View style={styles.dividerV} />
            <View style={{ alignItems: 'center', gap: 4 }}>
              <T variant="num">{weekStats.sets}</T>
              <T variant="micro" muted>
                Sets
              </T>
            </View>
          </Row>
        </Card>
      </Section>

      {/* PR celebration */}
      {pr ? (
        <Section
          title="Personal Record"
          action="See all"
          onAction={() => {
            // Open the Progress tab with the Records segment active.
            requestProgressTab('Records');
            router.navigate('/(tabs)/progress' as never);
          }}>
          <Animated.View style={{ transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.02] }) }] }}>
            <Card gradient="charcoal" style={{ overflow: 'hidden' }}>
              <LinearGradient colors={[`${colors.accent}24`, `${colors.accent}00`]} style={StyleSheet.absoluteFill} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <View style={styles.trophy}>
                  <Ionicons name="trophy" size={24} color={colors.bg} />
                </View>
                <View style={{ flex: 1 }}>
                  <T variant="label" accent style={{ fontSize: 10 }}>
                    New Personal Record
                  </T>
                  <T variant="h3" style={{ marginTop: 2 }}>
                    {pr.exerciseName}
                  </T>
                  <MotionMetric
                    value={pr.weightKg > 0 ? `${formatUserWeightWithUnit(pr.weightKg, weightUnit)} \u00d7 ${pr.reps}` : `${pr.reps} reps`}
                    variant="h2"
                    style={{ color: colors.accent, marginTop: 2 }}
                  />
                  <T variant="small" dim style={{ marginTop: 2, fontSize: 12 }}>
                    {pr.prevWeightKg != null && pr.prevWeightKg > 0
                      ? `Previous best ${formatUserWeightWithUnit(pr.prevWeightKg, weightUnit)} × ${pr.prevReps ?? '-'} · ${pr.deltaPct > 0 ? '+' : ''}${pr.deltaPct}%`
                      : pr.prevReps != null
                      ? `Previous best ${pr.prevReps} reps · ${pr.deltaPct > 0 ? '+' : ''}${pr.deltaPct}%`
                      : `Your first ${pr.exerciseName} record - the story begins here.`}
                  </T>
                </View>
              </View>
            </Card>
          </Animated.View>
        </Section>
      ) : null}

      {/* continue training */}
      {last && lastStats ? (
        <Section title="Continue Training" action="History" onAction={() => router.push('/history' as never)}>
          <Card onPress={() => router.push(`/replay/${last.id}` as never)} style={{ padding: spacing.lg }}>
            <Row align="space-between">
              <Row gap={12}>
                <View style={[styles.miniThumb, first && { backgroundColor: colors.surface3 }]}>
                  <Icon name="barbell-outline" size={20} color={colors.accent} />
                </View>
                <View>
                  <T variant="bodySemi">{last.title}</T>
                  <T variant="small" muted style={{ fontSize: 12 }}>
                    {new Date(last.startTime).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} ·{' '}
                    {lastStats.durationMin} min
                  </T>
                </View>
              </Row>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Row>
            <Row align="space-between" style={{ marginTop: spacing.md }}>
              <Metric label="Exercises" value={`${lastStats.exercises}`} />
              <Metric label="Volume" value={`${formatCompact(toUserVolume(lastStats.volumeKg, weightUnit))} ${weightUnit}`} accent />
              <Metric label="Sets" value={`${lastStats.sets}`} />
              {lastPrevSession ? (
                <Metric
                  label="vs last"
                  value={`${(() => {
                    const prev = workoutStats(lastPrevSession);
                    const pct = prev.volumeKg > 0 ? Math.round(((lastStats.volumeKg - prev.volumeKg) / prev.volumeKg) * 100) : 0;
                    return pct >= 0 ? `+${pct}%` : `${pct}%`;
                  })()}`}
                  accent
                />
              ) : null}
            </Row>
          </Card>
        </Section>
      ) : null}

      {/* your next move - contextual recommendations carousel */}
      {suggestions.length > 0 ? (
        <WalkthroughTarget id="home-next-move">
        <Section title="Your Next Move">
          <MotionReveal delay={90}>
          {workouts.length > 0 && (
            <View style={{ gap: spacing.sm, marginBottom: spacing.md }}>
              <T variant="smallMedium">How do you feel today?</T>
              <Row gap={8}>
                {(['usual', 'tired', 'sore'] as Readiness[]).map(value => (
                  <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: feeling === value }}
                    style={{ flex: 1, alignItems: 'center', paddingVertical: 11, borderRadius: radius.md,
                      backgroundColor: feeling === value ? colors.accentSoft : colors.surface2 }}
                    onPress={() => {
                      const at = Date.now();
                      setNow(at);
                      updateCoaching(c => ({ ...c, checkIn: { feeling: value, at } }));
                      setHidden([]);
                    }}>
                    <T variant="smallMedium" accent={feeling === value}>{value === 'usual' ? 'As usual' : value === 'tired' ? 'Tired' : 'Sore'}</T>
                  </Pressable>
                ))}
              </Row>
              <T variant="micro" dim>Check-ins last 24 hours. Tired or sore pauses load increases.</T>
            </View>
          )}
          {moves.length > 0 && <NextMovesCarousel
            key={moves.map(m => m.kind).join('-')}
            moves={moves}
            onHide={kind => setHidden(current => [...current, kind])}
            onStartPlan={(planId) => {
              const p = plans.find((x) => x.id === planId);
              if (!p) return;
              const w = startWorkout(p.title, p.exercises, p.id);
              router.push(`/workout/${w.id}`);
            }}
            onViewExercise={(id) => router.push(`/exercise/${id}` as never)}
            onViewProgress={(tab) => {
              const view = toProgressView(tab);
              if (view) requestProgressTab(view);
              router.navigate('/(tabs)/progress' as never);
            }}
            onBrowsePlans={() => router.navigate('/(tabs)/workouts' as never)}
          />}
          {Object.keys(coaching.feedback ?? {}).length > 0 && (
            <Pressable accessibilityRole="button" onPress={() => {
              updateCoaching(c => ({ ...c, feedback: {} }));
              setHidden([]);
            }} style={{ paddingVertical: spacing.sm }}>
              <T variant="small" dim>Reset learned preferences on this device</T>
            </Pressable>
          )}
          {hidden.length > 0 && (
            <Pressable accessibilityRole="button" onPress={() => setHidden([])} style={{ paddingVertical: spacing.sm }}>
              <T variant="smallMedium" accent>Restore hidden suggestions</T>
            </Pressable>
          )}
          </MotionReveal>
        </Section>
        </WalkthroughTarget>
      ) : null}


      {/* muscle focus strip */}
      <Section title="Muscle Focus" style={{ marginBottom: 20 }}>
        <Row gap={8} wrap>
          {MUSCLE_GROUPS.slice(0, 8).map((m, i) => (
            <MotionReveal key={m} variant="pop" delay={80 + i * 22} observe={false}>
              <MuscleChip label={m} />
            </MotionReveal>
          ))}
        </Row>
      </Section>
    </Screen>
  );
}

function NextMovesCarousel({
  moves,
  onStartPlan,
  onViewExercise,
  onViewProgress,
  onBrowsePlans,
  onHide,
}: {
  moves: NextMove[];
  onStartPlan: (planId: string) => void;
  onViewExercise: (exerciseId: string) => void;
  onViewProgress: (tab?: string) => void;
  onBrowsePlans: () => void;
  onHide: (kind: NextMove['kind']) => void;
}) {
  const [w, setW] = useState(0);
  const [page, setPage] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const measuredHeightsRef = useRef<Record<number, number>>({});
  const initialMovesKeyRef = useRef<string | null>(null);
  const [cardMinHeight, setCardMinHeight] = useState<number | undefined>(undefined);
  const movesKey = moves
    .map((m) => `${m.kind}:${m.headline}:${m.detail}:${m.pct ?? ''}`)
    .join('|');

  useEffect(() => {
    if (initialMovesKeyRef.current === null) {
      initialMovesKeyRef.current = movesKey;
      return;
    }
    if (initialMovesKeyRef.current === movesKey) return;
    initialMovesKeyRef.current = movesKey;
    measuredHeightsRef.current = {};
    setCardMinHeight(undefined);
  }, [movesKey]);

  const handleCardLayout = useCallback(
    (index: number, height: number) => {
      const rounded = Math.ceil(height);
      if (rounded <= 0) return;
      measuredHeightsRef.current[index] = rounded;
      if (Object.keys(measuredHeightsRef.current).length < moves.length) return;
      let max = 0;
      for (let i = 0; i < moves.length; i += 1) {
        max = Math.max(max, measuredHeightsRef.current[i] ?? 0);
      }
      if (max > 0) setCardMinHeight((prev) => (prev === max ? prev : max));
    },
    [moves.length],
  );

  if (moves.length === 1) {
    return <NextMoveCard move={moves[0]} onStartPlan={onStartPlan} onViewExercise={onViewExercise} onViewProgress={onViewProgress} onBrowsePlans={onBrowsePlans} onHide={onHide} />;
  }

  return (
    <View
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      {...({ 'data-horizontal-scroll': 'true' } as any)}>
      {w > 0 ? (
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          snapToInterval={w}
          snapToAlignment="start"
          decelerationRate="fast"
          showsHorizontalScrollIndicator={false}
          {...(horizontalSwipeLockProps as any)}
          scrollEventThrottle={16}
          onScroll={(e) => {
            if (w > 0) {
              const idx = Math.round(e.nativeEvent.contentOffset.x / w);
              const clamped = Math.max(0, Math.min(moves.length - 1, idx));
              if (clamped !== page) {
                setPage(clamped);
              }
            }
          }}
          onMomentumScrollEnd={(e) => {
            if (w > 0) {
              const idx = Math.round(e.nativeEvent.contentOffset.x / w);
              setPage(Math.max(0, Math.min(moves.length - 1, idx)));
            }
          }}>
          {moves.map((move, i) => (
            <View key={i} style={{ width: w, flexShrink: 0 }}>
              <NextMoveCard
                move={move}
                minHeight={cardMinHeight}
                onCardLayout={(height) => handleCardLayout(i, height)}
                onStartPlan={onStartPlan}
                onViewExercise={onViewExercise}
                onViewProgress={onViewProgress}
                onBrowsePlans={onBrowsePlans} onHide={onHide}
              />
            </View>
          ))}
        </ScrollView>
      ) : (
        <NextMoveCard move={moves[0]} onStartPlan={onStartPlan} onViewExercise={onViewExercise} onViewProgress={onViewProgress} onBrowsePlans={onBrowsePlans} onHide={onHide} />
      )}
      {moves.length > 1 ? (
        <Row gap={6} align="center" style={{ justifyContent: 'center', marginTop: 10 }}>
          {moves.map((_, i) => (
            <Pressable
              key={i}
              onPress={() => {
                setPage(i);
                scrollRef.current?.scrollTo({ x: i * w, animated: true });
              }}
              style={({ pressed }) => [
                styles.carouselDot,
                i === page && { width: 18, backgroundColor: colors.accent },
                pressed && { opacity: 0.7 },
              ]}
            />
          ))}
        </Row>
      ) : null}
    </View>
  );
}

function MuscleChip({ label }: { label: string }) {
  return (
    <Pressable style={({ pressed }) => [styles.muscleChip, pressed && { opacity: 0.8 }]}>
      <T variant="smallMedium" dim style={{ fontSize: 12 }}>
        {label}
      </T>
    </Pressable>
  );
}

function NextMoveCard({
  move,
  minHeight,
  onCardLayout,
  onStartPlan,
  onViewExercise,
  onViewProgress,
  onBrowsePlans,
  onHide,
}: {
  move: NextMove;
  minHeight?: number;
  onCardLayout?: (height: number) => void;
  onStartPlan: (planId: string) => void;
  onViewExercise: (exerciseId: string) => void;
  onViewProgress: (tab?: string) => void;
  onBrowsePlans: () => void;
  onHide: (kind: NextMove['kind']) => void;
}) {
  const kindMeta: Record<NextMove['kind'], { icon: string; tint: string; color: string }> = {
    recovery:        { icon: 'bed-outline',           tint: '#0d3540',           color: '#2dd4bf' },
    starter:         { icon: 'rocket-outline',         tint: colors.accentSoft,   color: colors.accent },
    primed:          { icon: 'flash-outline',          tint: '#0d3a1e',           color: '#4ade80' },
    overload:        { icon: 'trending-up-outline',   tint: '#0e2f42',           color: '#38bdf8' },
    untrained:       { icon: 'barbell-outline',        tint: colors.accentSoft,   color: colors.accent },
    'pr-close':      { icon: 'flash-outline',          tint: colors.goldSoft,     color: colors.gold },
    plateau:         { icon: 'pause-circle-outline',   tint: colors.dangerSoft,   color: colors.orange },
    'volume-balance':{ icon: 'layers-outline',         tint: '#1e1040',           color: '#c084fc' },
  };
  const updateCoaching = usePulse(s => s.updateCoaching);
  const feedback = usePulse(s => s.coaching.feedback?.[move.kind]);
  const meta = kindMeta[move.kind] ?? kindMeta['untrained'];

  function handleAction() {
    const a = move.action;
    if (a.type === 'start-plan') return onStartPlan(a.planId);
    if (a.type === 'view-exercise') return onViewExercise(a.exerciseId);
    if (a.type === 'view-progress') return onViewProgress((a as any).tab);
    if (a.type === 'browse-plans') return onBrowsePlans();
  }

  return (
    <Card
      onLayout={(e) => onCardLayout?.(e.nativeEvent.layout.height)}
      style={{ padding: spacing.lg, ...(minHeight ? { minHeight } : null) }}>
      <Row gap={12} align="flex-start">
        <View style={[styles.nextIcon, { backgroundColor: meta.tint }]}>
          <Ionicons name={meta.icon as any} size={20} color={meta.color} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <T variant="bodySemi" style={{ fontSize: 15 }} numberOfLines={2}>
            {move.headline}
          </T>
          <T variant="small" dim style={{ fontSize: 12.5 }}>
            {move.detail}
          </T>
          {move.pct != null ? (
            <View style={{ marginTop: 6 }}>
              <Row align="space-between" style={{ marginBottom: 4 }}>
                <T variant="micro" muted>
                  vs all-time best
                </T>
                <MotionMetric value={`${move.pct}%`} variant="micro" style={{ color: colors.accent }} />
              </Row>
              <ProgressBar value={move.pct} color={move.pct > 92 ? colors.accent : colors.orange} height={7} />
            </View>
          ) : null}
          <Pressable
            onPress={handleAction}
            style={({ pressed }) => [styles.nextCta, { backgroundColor: colors.accent }, pressed && { opacity: 0.85 }]}>
            <T variant="smallSemi" style={{ color: colors.bg, fontSize: 12.5, flexShrink: 1 }} numberOfLines={1}>
              {move.cta}
            </T>
            <Ionicons name="arrow-forward" size={14} color={colors.bg} />
          </Pressable>
          {move.kind !== 'recovery' && move.kind !== 'starter' && (
            <Row gap={12}>
              {([1, -1] as const).map(vote => (
                <Pressable key={vote} accessibilityRole="button" onPress={() => {
                  updateCoaching(c => learn(c, move.kind, vote));
                  if (vote < 0) onHide(move.kind);
                }} style={{ paddingVertical: spacing.sm }}>
                  <T variant="smallMedium" accent={!!feedback && feedback.value * vote > 0}>
                    {vote === 1 ? 'More like this' : 'Less like this'}
                  </T>
                </Pressable>
              ))}
            </Row>
          )}
          <Pressable accessibilityRole="button" onPress={() => onHide(move.kind)} style={{ paddingVertical: spacing.sm }}>
            <T variant="small" dim>Hide for now</T>
          </Pressable>
        </View>
      </Row>
    </Card>
  );
}


function Metric({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={{ gap: 2 }}>
      <T variant="numSm" style={{ color: accent ? colors.accent : colors.text }}>
        {value}
      </T>
      <T variant="micro" muted>
        {label}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  iconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' },
  notifDot: { position: 'absolute', top: 9, right: 9, width: 7, height: 7, borderRadius: 4 },
  streakChip: {
    height: 40,
    minWidth: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: 20,
    borderWidth: 1,
  },
  dividerV: { width: 1, height: 40, backgroundColor: colors.border },
  trophy: {
    width: 52,
    height: 52,
    borderRadius: 18,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-6deg' }],
  },
  miniThumb: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  muscleChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  nextIcon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextCta: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
  },
  carouselDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surface3,
  },
  starterCta: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 999,
  },
});
