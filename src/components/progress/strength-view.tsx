import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';

import { BarChart, LineChart } from '../charts';
import { MotionMetric, T } from '../Text';
import { MotionReveal } from '../../motion';
import { Card, Chip, Icon, Row, Section } from '../ui';
import { EXERCISE_MAP } from '../../data/exercises';
import { cardioProgression, workingSet, consistencyPct, e1rm, strengthProgression, workoutsInLastDays } from '../../lib/stats';
import { toUserVolume, formatUserWeightWithUnit } from '../../lib/units';
import { usePulse } from '../../store/useStore';
import { colors, spacing } from '../../theme';
import type { Workout } from '../../types';
import { PeriodReader, TF_DAYS, progressStyles, SummaryCard, TimeframeChips, type ProgressTimeframe } from './shared';

export type { ProgressTimeframe } from './shared';

/**
 * Strength tab: estimated 1RM trend for a chosen exercise, quick summary stats
 * and the top sets ever logged for the selected lift.
 */
export function StrengthView({
  workouts,
  exerciseId,
  weeks,
  tf,
  chartW,
  onExerciseChange,
  onTimeframeChange,
  onOpenPicker,
}: {
  workouts: Workout[];
  exerciseId: string;
  weeks: number;
  tf: ProgressTimeframe;
  chartW: number;
  onExerciseChange: (id: string) => void;
  onTimeframeChange: (tf: ProgressTimeframe) => void;
  onOpenPicker: () => void;
}) {
  const weightUnit = usePulse((s) => s.weightUnit);
  const ex = EXERCISE_MAP[exerciseId];
  const range = workoutsInLastDays(workouts, TF_DAYS[tf]);
  const [metric, setMetric] = useState<'km' | 'seconds' | 'reps'>();
  if (ex?.movement === 'Cardio') {
    const buckets = cardioProgression(range, exerciseId, TF_DAYS[tf]);
    const options = (['km','seconds','reps'] as const).filter(key => buckets.some(b => b[key] > 0));
    const selected = metric && options.includes(metric) ? metric : options[0];
    const values = selected ? buckets.map(b => Number(b[selected].toFixed(3))) : [];
    const total = values.reduce((sum,v) => sum + v, 0);
    return (
      <>
        <Pressable accessibilityRole="button" onPress={onOpenPicker} style={progressStyles.exercisePicker}>
          <T variant="h3" style={{ flex: 1 }}>{ex.name}</T>
          <Ionicons name="chevron-down" size={18} color={colors.textDim} />
        </Pressable>
        <TimeframeChips tf={tf} onChange={onTimeframeChange} />
        <Card style={{ padding: spacing.lg, gap: spacing.md }}>
          <T variant="h3">Cardio totals</T>
          {selected ? (
            <>
              <Row gap={8}>
                {options.map(key => <Chip key={key} selected={selected === key}
                  label={key === 'km' ? 'Distance' : key === 'seconds' ? 'Time' : 'Reps'} onPress={() => setMetric(key)} />)}
              </Row>
              <T variant="numLg" accent>{selected === 'seconds' ? `${Math.floor(total / 60)}m ${total % 60}s` : `${total.toLocaleString()} ${selected}`}</T>
              <BarChart data={buckets.map((b,i) => ({ label: b.label, value: values[i] }))} width={chartW} height={140} />
              <PeriodReader key={exerciseId + tf + selected} values={values} days={TF_DAYS[tf]} unit={selected} />
            </>
          ) : <T variant="small" dim>No completed cardio intervals in this period.</T>}
        </Card>
      </>
    );
  }
  const prog = strengthProgression(range, exerciseId, weeks, weightUnit);
  const repsMode = prog.some(p => p.unit === 'reps');
  const peak = Math.max(0, ...prog.map(p => p.value));
  const validVals = prog.filter((p) => p.value > 0);
  // Compare non-overlapping windows to reduce sensitivity to one unusually strong day.
  const windowSize = Math.min(3, Math.max(1, Math.floor(validVals.length / 2)));
  const mean = (points: typeof validVals) => points.reduce((sum, p) => sum + p.value, 0) / windowSize;
  const lastVal = mean(validVals.slice(-windowSize));
  const firstVal = mean(validVals.slice(0, windowSize));
  const hasStrengthDelta = validVals.length >= 2 && firstVal > 0;
  const deltaPct = hasStrengthDelta ? Math.round(((lastVal - firstVal) / firstVal) * 100) : null;

  // Calculate actual volume lifted for this exercise in the selected timeframe
  const recentExWorkouts = range.filter(w => w.exercises.some(we => we.exerciseId === exerciseId));
  let highReps = false;
  let exVolKg = 0;
  for (const w of recentExWorkouts) {
    for (const we of w.exercises) {
      if (we.exerciseId !== exerciseId) continue;
      for (const s of we.sets) {
        if (workingSet(s) && s.weightKg != null && s.reps != null) {
          if (s.reps > 12) highReps = true;
          exVolKg += s.weightKg * s.reps;
        }
      }
    }
  }
  const exVolUser = toUserVolume(exVolKg, weightUnit);
  const exVolFormatted = exVolKg > 0
    ? (exVolUser >= 1000 ? `${(exVolUser / 1000).toFixed(1)}k` : `${Math.round(exVolUser)} ${weightUnit}`)
    : '-';

  const consistencyScore = workouts.length > 0 ? consistencyPct(workouts, 28) : null;

  // Top Sets is a personal best-board across every exercise: the single
  // strongest set (by estimated 1RM) per lift, ranked - so no exercise shows
  // the same set repeated four times, and the list stays diverse.
  const bestByExercise = new Map<string, { weightKg: number; reps: number; date: string }>();
  for (const w of range) {
    for (const we of w.exercises) {
      for (const s of we.sets) {
        if (EXERCISE_MAP[we.exerciseId]?.movement === 'Cardio' || !workingSet(s) || s.weightKg == null || s.weightKg <= 0 || s.reps == null) continue;
        const cur = bestByExercise.get(we.exerciseId);
        const rm = e1rm(s.weightKg, s.reps);
        if (!cur || rm > e1rm(cur.weightKg, cur.reps)) {
          bestByExercise.set(we.exerciseId, { weightKg: s.weightKg, reps: s.reps, date: w.startTime });
        }
      }
    }
  }
  const topSets = [...bestByExercise.entries()]
    .map(([exerciseId, s]) => ({ exerciseId, ...s }))
    .sort((a, b) => e1rm(b.weightKg, b.reps) - e1rm(a.weightKg, a.reps))
    .slice(0, 4);

  return (
    <>
      <Row gap={spacing.sm}>
        <SummaryCard
          label="Trend"
          value={
            deltaPct != null
              ? `${deltaPct >= 0 ? '+' : ''}${deltaPct}%`
              : validVals.length === 1
              ? `${validVals[0].value} ${repsMode ? 'reps' : weightUnit}`
              : '-'
          }
          accent={deltaPct != null ? deltaPct >= 0 : validVals.length === 1}
          icon="trending-up"
          flex1
        />
        <SummaryCard label="Volume" value={exVolFormatted} accent={exVolKg > 0} icon="layers" flex1 />
        <SummaryCard label="28d activity" value={consistencyScore != null ? `${consistencyScore}%` : '-'} icon="checkmark-done" flex1 />
      </Row>

      <MotionReveal variant="fade" delay={60} observe={false}>
        <Pressable onPress={onOpenPicker} style={progressStyles.exercisePicker}>
          <View style={[progressStyles.pickerIcon, { backgroundColor: colors.accentSoft }]}>
            <Icon name="barbell-outline" size={18} color={colors.accent} />
          </View>
          <T variant="h3" style={{ flex: 1 }}>
            {ex?.name ?? 'Select exercise'}
          </T>
          <Ionicons name="chevron-down" size={18} color={colors.textDim} />
        </Pressable>
      </MotionReveal>

      <TimeframeChips tf={tf} onChange={onTimeframeChange} />

      <Card style={{ padding: spacing.lg }}>
        <Row align="space-between">
          <View>
            <T variant="label" dim>
              {repsMode ? 'Best reps' : 'Estimated 1RM'}
            </T>
            <T variant="numLg" accent style={{ marginTop: 4 }}>
              {peak ? `${peak} ${repsMode ? 'reps' : weightUnit}` : '-'}
            </T>
          </View>
          {deltaPct != null && deltaPct !== 0 ? (
            <View style={[progressStyles.deltaBadge, { backgroundColor: deltaPct > 0 ? colors.accentSoft : colors.dangerSoft }]}>
              <MotionMetric
                value={`${deltaPct > 0 ? '+' : ''}${deltaPct}%`}
                variant="micro"
                style={{ color: deltaPct > 0 ? colors.accent : colors.red }}
              />
            </View>
          ) : null}
        </Row>
        <View style={{ marginTop: spacing.md }}>
          <T variant="small" dim>
            {validVals.length ? `Best per ${weeks === 1 ? 'day' : 'week'} · ${validVals.length} active periods. Gaps connect logged results.` : 'No working sets with reps in this period.'}
          </T>
          {hasStrengthDelta && <T variant="small" dim>Trend compares the first and last {windowSize} active {windowSize === 1 ? 'period' : 'periods'}.</T>}
          {!repsMode && highReps && <T variant="small" dim>Includes sets over 12 reps. Treat the estimate as approximate.</T>}
          <LineChart data={prog.map((p) => p.value)} labels={prog.map((p) => p.label)} width={chartW} height={140} />
          <PeriodReader key={exerciseId + tf} values={prog.map(p => p.value)} days={TF_DAYS[tf]} unit={repsMode ? 'reps' : weightUnit} />
        </View>
        {repsMode ? (
          <T variant="micro" muted style={{ marginTop: spacing.sm, fontSize: 11 }}>
            Showing the best rep count in each period without added weight.
          </T>
        ) : null}
      </Card>

      <Section title="Top Sets">
        <Card style={{ padding: spacing.md, gap: spacing.sm }}>
          {topSets.length === 0 ? (
            <T variant="small" dim style={{ padding: spacing.xs }}>
              Log some lifts and your best sets across all exercises will appear here.
            </T>
          ) : (
            topSets.map((s, i) => {
              const ex = EXERCISE_MAP[s.exerciseId];
              return (
                <MotionReveal key={s.exerciseId} variant="row" delay={Math.min(i, 8) * 45} observe={false}>
                <Row align="space-between">
                  <Row gap={10} style={{ flex: 1 }}>
                    <View style={[progressStyles.rankBadge, { backgroundColor: colors.accentSoft }]}>
                      <T variant="micro" accent>
                        #{i + 1}
                      </T>
                    </View>
                    <View style={{ flex: 1 }}>
                      <T variant="bodySemi" numberOfLines={1}>
                        {ex?.name ?? s.exerciseId}
                      </T>
                      <T variant="small" dim style={{ fontSize: 12 }}>
                        {formatUserWeightWithUnit(s.weightKg, weightUnit)} × {s.reps}
                      </T>
                    </View>
                  </Row>
                  <T variant="small" muted style={{ fontSize: 12 }}>
                    {new Date(s.date).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}
                  </T>
                </Row>
                </MotionReveal>
              );
            })
          )}
        </Card>
      </Section>
    </>
  );
}
