import { recoveryLoad } from '../../lib/coaching';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useLayoutEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import type { Slug } from 'react-native-body-highlighter';

import { MuscleLegend, MuscleMap } from '../muscle-map';
import { MotionMetric, T } from '../Text';
import { useEntranceActive, useRisingValue } from '../../motion';
import { Card, Chip, Row, Section } from '../ui';
import { resolveExercise } from '../../data/exercises';
import { anatomyLabel } from '../../lib/anatomy';
import { safeTs, workingSet, workoutsInLastDays, workoutDayAge, getTrainingEfficiency, GROUP_TO_SLUGS, volumeByMuscle, volumeBySlug } from '../../lib/stats';
import { toUserVolume, formatUserWeightWithUnit } from '../../lib/units';
import { usePulse } from '../../store/useStore';
import { colors, radius, spacing } from '../../theme';
import type { BodyMeasurement, MuscleGroup, MuscleSlug, UserProfile, Workout } from '../../types';
import { useWalkthroughDemoHeatmap } from '../../walkthrough/context';
import { DEMO_HEATMAP_INTENSITY, resolveBodyHeatmapIntensity } from '../../walkthrough/steps';
import { WalkthroughTarget } from '../../walkthrough/target';
import { progressStyles } from './shared';


function formatRecency(d?: Date): string {
  if (!d) return 'Not logged yet';
  const diffMs = Date.now() - d.getTime();
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays <= 0) return 'Trained today';
  if (diffDays === 1) return 'Trained yesterday';
  if (diffDays < 7) return `Trained ${diffDays} days ago`;
  if (diffDays < 30) return `Trained ${Math.max(1, Math.floor(diffDays / 7))}w ago`;
  return `Trained ${Math.max(1, Math.floor(diffDays / 30))}mo ago`;
}

/**
 * Body tab: all-time cumulative muscle heatmap from the day user started training
 * until today, providing actionable hypertrophy stimulus and volume metrics.
 */
export function BodyView({
  workouts,
  measurements,
  profile,
}: {
  workouts: Workout[];
  measurements: BodyMeasurement[];
  profile: UserProfile | null;
}) {
  const router = useRouter();
  const weightUnit = usePulse((s) => s.weightUnit);
  const [selMuscle, setSelMuscle] = useState<MuscleGroup | null>(null);
  const [selSlug, setSelSlug] = useState<Slug | null>(null);
  const showDemoHeatmap = useWalkthroughDemoHeatmap();
  const wasDemoRef = useRef(showDemoHeatmap);

  // Tutorial preview only: remove the fake heatmap and any demo selection as
  // soon as the tour leaves Progress or closes. Nothing is persisted.
  useLayoutEffect(() => {
    if (wasDemoRef.current && !showDemoHeatmap) {
      setSelMuscle(null);
      setSelSlug(null);
    }
    wasDemoRef.current = showDemoHeatmap;
  }, [showDemoHeatmap]);

  const [period, setPeriod] = useState(28);
  const range = period ? workoutsInLastDays(workouts, period) : workouts;
  const days = period || range.reduce((n,w) => Math.max(n, workoutDayAge(w) + 1), 1);
  const weeksSinceStart = Math.max(1, days / 7);
  const volByMuscle = volumeByMuscle(range);
  const volBySlug = volumeBySlug(range);

  // Calculate last trained date for each slug and muscle group
  const lastTrainedSlugMap = new Map<string, Date>();
  const lastTrainedMuscleMap = new Map<string, Date>();

  const sortedWorkoutsDesc = [...workouts].sort(
    (a, b) => safeTs(b) - safeTs(a),
  );

  for (const w of sortedWorkoutsDesc) {
    const wDate = new Date(safeTs(w));
    for (const we of w.exercises) {
      if (!we.sets.some(workingSet)) continue;
      const ex = resolveExercise(we.exerciseId);
      if (!ex) continue;

      if (!lastTrainedMuscleMap.has(ex.muscleGroup)) {
        lastTrainedMuscleMap.set(ex.muscleGroup, wDate);
      }
      for (const sec of ex.secondaryMuscles) {
        if (!lastTrainedMuscleMap.has(sec)) {
          lastTrainedMuscleMap.set(sec, wDate);
        }
      }

      const targets: MuscleSlug[] =
        ex.targetSlugs && ex.targetSlugs.length > 0
          ? ex.targetSlugs
          : (GROUP_TO_SLUGS[ex.muscleGroup] || []);
      const secondary = ex.secondarySlugs?.length ? ex.secondarySlugs :
        ex.secondaryMuscles.flatMap(m => GROUP_TO_SLUGS[m] ?? []);
      for (const slug of [...targets, ...secondary]) {
        if (!lastTrainedSlugMap.has(slug)) {
          lastTrainedSlugMap.set(slug, wDate);
        }
      }
    }
  }

  // Intensity heatmap calculation based on average weekly volume rate across the journey
  const intensity: Record<string, number> = {};
  // Prevent a broader muscle group from lighting untouched subregions.
  for (const slugs of Object.values(GROUP_TO_SLUGS)) {
    for (const slug of slugs) intensity[slug] = 0;
  }
  for (const v of volByMuscle) {
    const weeklySets = v.sets / weeksSinceStart;
    intensity[v.muscle] = weeklySets < 3 ? 0.25 : weeklySets < 6 ? 0.5 : 1;
  }
  for (const s of volBySlug) {
    const weeklySets = s.sets / weeksSinceStart;
    intensity[s.slug] = weeklySets < 3 ? 0.25 : weeklySets < 6 ? 0.5 : 1;
  }
  // Slug-level specific metrics with group-level fallback
  const slugDetail = selSlug ? volBySlug.find((v) => v.slug === (selSlug as MuscleSlug)) : null;
  const muscleDetail = selMuscle ? volByMuscle.find((v) => v.muscle === selMuscle) : null;

  const activeSets = selSlug ? (slugDetail?.sets ?? 0) : (muscleDetail?.sets ?? 0);
  const activeVolume = selSlug ? (slugDetail?.volume ?? 0) : (muscleDetail?.volume ?? 0);
  const avgWeeklySets = activeSets / weeksSinceStart;

  // Tutorial preview keeps the tapped-muscle detail panel plausible without
  // touching real stats; all of it disappears when the demo heatmap turns off.
  const demoTargetSlug = selSlug
    ? String(selSlug)
    : selMuscle
      ? GROUP_TO_SLUGS[selMuscle]?.[0]
      : null;
  const demoValue = demoTargetSlug ? (DEMO_HEATMAP_INTENSITY[demoTargetSlug] ?? 0.5) : 0.5;
  const previewSets = Math.max(1, Math.round(demoValue * 12));
  const previewVolume = Math.round(previewSets * 165);
  const previewWeekly = Math.max(0.8, Math.round(demoValue * 8 * 10) / 10);
  const shownSets = showDemoHeatmap ? previewSets : activeSets;
  const shownVolume = showDemoHeatmap ? previewVolume : activeVolume;
  const shownWeekly = showDemoHeatmap ? previewWeekly : avgWeeklySets;

  const efficiency = getTrainingEfficiency(shownWeekly);
  const efficiencyColor = efficiency.level === 3 ? colors.zoneWell : efficiency.level === 2 ? colors.zoneMod : colors.zoneLow;
  const efficiencyBg = efficiency.level === 3 ? 'rgba(34, 197, 94, 0.15)' : efficiency.level === 2 ? 'rgba(245, 158, 11, 0.15)' : 'rgba(239, 68, 68, 0.15)';

  const lastTrainedDate = selSlug
    ? lastTrainedSlugMap.get(String(selSlug))
    : selMuscle
    ? lastTrainedMuscleMap.get(selMuscle)
    : undefined;
  const load = selMuscle ? recoveryLoad(workouts, new Date().getTime()).get(selMuscle) : undefined;
  const recencyText = formatRecency(lastTrainedDate);

  const displayTitle = selSlug ? anatomyLabel(String(selSlug)) : selMuscle;
  const last = measurements[measurements.length - 1];

  // Button label for "exercises for this muscle"
  const exerciseBtnLabel = selSlug
    ? `Exercises for ${anatomyLabel(String(selSlug))}`
    : selMuscle
    ? `Exercises for ${selMuscle}`
    : null;

  const journeyBadgeText =
    workouts.length > 0 ? `${workouts.length} logged` : 'No workouts yet';

  return (
    <>
      <WalkthroughTarget id="progress-body-map">
      <Card style={{ padding: spacing.lg }}>
        <Row align="space-between">
          <View>
            <T variant="h3">Muscle Heatmap</T>
            <T variant="small" dim style={{ fontSize: 12, marginTop: 2 }}>
              Weekly set credits
            </T>
          </View>
          <View style={[progressStyles.periodBadge, { backgroundColor: colors.accentSoft }]}>
            <MotionMetric value={journeyBadgeText} variant="smallMedium" style={{ color: colors.accent, fontSize: 12 }} />
          </View>
        </Row>
        <View style={{ marginTop: spacing.md }}>
          <Row gap={8}>
            {[7, 28, 0].map(n => (
              <Chip key={n} label={n ? `${n} days` : 'All time'} selected={period === n} onPress={() => setPeriod(n)} />
            ))}
          </Row>
          <T variant="small" dim style={{ marginTop: spacing.sm }}>
            Primary sets count once, supporting sets count half. Tap a muscle for details.
          </T>
          <MuscleMap
            intensity={resolveBodyHeatmapIntensity(intensity, showDemoHeatmap)}
            selected={selMuscle}
            selectedSlug={selSlug}
            onSelect={setSelMuscle}
            onSelectSlug={(slug, group) => {
              setSelSlug(slug);
              setSelMuscle(group);
            }}
            height={280}
            gender={profile?.gender ?? 'male'}
          />
          {showDemoHeatmap ? (
            <View style={[styles.demoDetail, { height: 88, justifyContent: 'center' }]} pointerEvents="none">
              {selMuscle ? (
                <>
                  <Row align="space-between">
                    <T variant="smallSemi" accent numberOfLines={1} style={{ flex: 1 }}>
                      {displayTitle}
                    </T>
                    <View style={[progressStyles.deltaBadge, { backgroundColor: efficiencyBg, borderRadius: radius.pill }]}>
                      <T variant="micro" style={{ color: efficiencyColor, fontWeight: '700' }}>
                        {shownSets === 0
                          ? 'No sets'
                          : efficiency.level === 3
                            ? 'Higher volume'
                            : efficiency.level === 2
                              ? 'Moderate volume'
                              : 'Lower volume'}
                      </T>
                    </View>
                  </Row>
                  <T variant="micro" dim style={{ marginTop: 4 }}>
                    {shownSets} set credits · {Math.round(toUserVolume(shownVolume, weightUnit)).toLocaleString()}{' '}
                    {weightUnit} load · {shownWeekly.toFixed(1)} avg sets/wk
                  </T>
                  <T variant="micro" accent style={{ marginTop: 4 }}>
                    Tutorial preview - tap another muscle or Next to continue
                  </T>
                </>
              ) : (
                <T variant="micro" dim center>
                  Tap a highlighted muscle to preview its stats
                </T>
              )}
            </View>
          ) : null}
        </View>
        <View style={{ marginTop: spacing.md, alignItems: 'center' }}>
          <MuscleLegend />
        </View>
      </Card>
      </WalkthroughTarget>

      {selMuscle && !showDemoHeatmap ? (
        <Card gradient="charcoal" style={{ padding: spacing.lg }}>
          <Row align="space-between">
            <T variant="h3">{displayTitle}</T>
            <View style={[progressStyles.deltaBadge, { backgroundColor: efficiencyBg, borderRadius: radius.pill }]}>
              <T variant="micro" style={{ color: efficiencyColor, fontWeight: '700' }}>
                {shownSets === 0 ? 'No sets' : efficiency.level === 3 ? 'Higher volume' : efficiency.level === 2 ? 'Moderate volume' : 'Lower volume'}
              </T>
            </View>
          </Row>

          <Row align="space-between" style={{ marginTop: spacing.md }}>
            <View style={{ alignItems: 'center', gap: 2 }}>
              <T variant="numSm">{shownSets}</T>
              <T variant="micro" muted>
                Set credits
              </T>
            </View>
            <View style={{ alignItems: 'center', gap: 2 }}>
              <T variant="numSm" accent>
                {Math.round(toUserVolume(shownVolume, weightUnit)).toLocaleString()}
              </T>
              <T variant="micro" muted>
                Load ({weightUnit})
              </T>
            </View>
            <View style={{ alignItems: 'center', gap: 2 }}>
              <T variant="numSm" style={{ color: efficiencyColor }}>
                {shownWeekly.toFixed(1)}
              </T>
              <T variant="micro" muted>
                Avg sets/wk
              </T>
            </View>
          </Row>

          <View style={{ gap: 4, marginTop: spacing.md }}>
            <T variant="smallMedium">
              {showDemoHeatmap
                ? `${selMuscle} · Preview recovery load`
                : `${selMuscle} · ${load ? load.pressure >= 4 ? 'High recent load' : load.pressure >= 1 ? 'Moderate recent load' : 'Light recent load' : 'No work in 7 days'}`}
            </T>
            {!showDemoHeatmap && load && (
              <T variant="small" dim>
                {load.credits} credits over 7 days.{load.usualWeekly ? ` Prior 4 weeks averaged ${load.usualWeekly.toFixed(1)} per week.` : ''} Estimate uses time, workload and {load.effortKnown ? 'logged effort where available' : 'assumed moderate effort'}. Check how you feel before training.
              </T>
            )}
          </View>

          {/* Last trained info */}
          <View style={styles.recencyRow}>
            <Ionicons name="time-outline" size={13} color={colors.textDim} />
            <T variant="micro" dim style={{ fontSize: 11 }}>
              {showDemoHeatmap ? 'Tutorial preview - clears when the tour ends' : recencyText}
            </T>
          </View>

          {/* "Exercises for <Muscle>" button */}
          {exerciseBtnLabel ? (
            <Pressable
              onPress={() => {
                const targetSlug = selSlug ? String(selSlug) : (selMuscle ? GROUP_TO_SLUGS[selMuscle]?.[0] : null);
                if (targetSlug) router.push(`/muscle/${targetSlug}` as never);
              }}
              style={styles.exercisesBtn}>
              <Ionicons name="barbell-outline" size={16} color={colors.accent} />
              <T variant="smallSemi" style={{ color: colors.accent, flex: 1 }} numberOfLines={1}>
                {exerciseBtnLabel}
              </T>
              <Ionicons name="chevron-forward" size={14} color={colors.accent} />
            </Pressable>
          ) : null}
        </Card>
      ) : null}

      <Section title="Body Measurements" action="Add" onAction={() => router.push('/measure' as never)}>
        <Card style={{ padding: spacing.lg }}>
          <Row align="space-between">
            <View>
              <T variant="label" dim>
                Weight
              </T>
              <T variant="numLg" accent style={{ marginTop: 4 }}>
                {last?.weightKg != null
                  ? formatUserWeightWithUnit(last.weightKg, weightUnit)
                  : profile?.weightKg != null
                  ? formatUserWeightWithUnit(profile.weightKg, weightUnit)
                  : '-'}
              </T>
              <MotionMetric
                value={
                  measurements.length > 1 && last
                    ? `${(last.weightKg - measurements[0].weightKg) >= 0 ? '+' : ''}${formatUserWeightWithUnit(last.weightKg - measurements[0].weightKg, weightUnit)} since start`
                    : 'Log your first measurement'
                }
                variant="small"
                style={{ color: colors.textDim, fontSize: 12, marginTop: 2 }}
              />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
              <WeightBars values={measurements.slice(-10).map((m) => m.weightKg)} highlightLast />
            </View>
          </Row>
        </Card>
      </Section>
    </>
  );
}

/**
 * Weight-history mini bars: each bar rises from the baseline left-to-right on
 * the first visit; static on revisits / reduced motion.
 */
function WeightBars({ values, highlightLast }: { values: number[]; highlightLast?: boolean }) {
  const active = useEntranceActive();
  const minW = values.length ? Math.min(...values) : 0;
  const heights = values.map((w) => Math.min(50, 16 + (w - minW) * 4));

  if (!active) {
    return (
      <>
        {heights.map((h, i) => (
          <View
            key={i}
            style={{
              width: 14,
              height: h,
              borderRadius: 4,
              backgroundColor: highlightLast && i === heights.length - 1 ? colors.accent : colors.surface4,
            }}
          />
        ))}
      </>
    );
  }

  return (
    <>
      {heights.map((h, i) => (
        <RisingWeightBar
          key={i}
          index={i}
          height={Math.max(4, h)}
          color={highlightLast && i === heights.length - 1 ? colors.accent : colors.surface4}
        />
      ))}
    </>
  );
}

function RisingWeightBar({ index, height, color }: { index: number; height: number; color: string }) {
  const anim = useRisingValue(index, { base: 120, step: 70, cap: 9, duration: 340 });
  return (
    <View style={{ width: 14, height: 50, justifyContent: 'flex-end' }}>
      <Animated.View
        style={{
          width: 14,
          height,
          borderRadius: 4,
          backgroundColor: color,
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [height / 2, 0] }) },
            { scaleY: anim },
          ],
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  demoDetail: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: `${colors.accent}33`,
  },
  recencyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
  },
  exercisesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.md,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: `${colors.accent}30`,
  },
});
