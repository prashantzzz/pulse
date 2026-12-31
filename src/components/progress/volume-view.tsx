import { View } from 'react-native';

import { BarChart, DonutChart, LineChart } from '../charts';
import { T } from '../Text';
import { Card, Row } from '../ui';
import { MotionReveal } from '../../motion';
import {
  dailyVolume,
  workoutStats,
  totalVolume,
  volumeByMuscle,
  volumePerSessionByWeek,
  weeklyVolumes,
  workoutsInLastDays,
} from '../../lib/stats';
import { toUserVolume } from '../../lib/units';
import { usePulse } from '../../store/useStore';
import { colors, spacing } from '../../theme';
import type { Workout } from '../../types';
import { chartColor, PeriodReader, SummaryCard, TF_DAYS, TF_LABELS, TimeframeChips, type ProgressTimeframe } from './shared';


/**
 * Volume tab: total volume, the trend, muscle split and per-session density —
 * every chart follows the same date-range control as the Strength tab.
 */
export function VolumeView({
  workouts,
  chartW,
  tf,
  onTimeframeChange,
}: {
  workouts: Workout[];
  chartW: number;
  tf: ProgressTimeframe;
  onTimeframeChange: (t: ProgressTimeframe) => void;
}) {
  const weightUnit = usePulse((s) => s.weightUnit);
  const days = TF_DAYS[tf];
  const weeks = Math.max(1, Math.ceil(days / 7));
  const range = workoutsInLastDays(workouts, days);
  const volByMuscle = volumeByMuscle(range);
  const split = volByMuscle.slice(0, volByMuscle.length > 6 ? 5 : 6);
  const other = volByMuscle.slice(split.length).reduce((n,v) => n + v.volume, 0);
  const groups = [...split, ...(other > 0 ? [{ muscle: 'Other', volume: other }] : [])];
  const topVol = groups.reduce((s, v) => s + v.volume, 0);
  const userTopVol = toUserVolume(topVol, weightUnit);
  const total = totalVolume(range);
  const userTotal = toUserVolume(total, weightUnit);
  const previous = totalVolume(workoutsInLastDays(workouts, days * 2)) - total;
  const change = previous > 0 ? Math.round(100 * (total - previous) / previous) : null;
  const metrics = range.reduce((sum,w) => {
    const stats = workoutStats(w);
    sum.distance += stats.distanceKm;
    sum.time += stats.durationSec;
    sum.sets += stats.sets;
    sum.reps += stats.reps;
    return sum;
  }, { distance: 0, time: 0, sets: 0, reps: 0 });
  // The trend is daily over a week (readable at that density) and weekly for
  // every longer range, so a 1Y window stays a sensible bar count.
  const trend =
    tf === '7D'
      ? dailyVolume(range, 7).map((d) => ({ label: d.label, value: toUserVolume(d.volume, weightUnit) }))
      : weeklyVolumes(range, weeks).map((w) => ({ label: w.label, value: toUserVolume(w.volume, weightUnit) }));
  const perSession = tf === '7D'
    ? dailyVolume(range, 7).map(d => ({ label: d.label, value: d.workouts ? d.volume / d.workouts : 0 }))
    : volumePerSessionByWeek(range, weeks);

  const formatSummaryVol = (val: number) =>
    val <= 0 ? '0' : val < 1000 ? `${Math.round(val)} ${weightUnit}` : `${(val / 1000).toFixed(1)}k`;

  return (
    <>
      <Row gap={spacing.sm}>
        <SummaryCard label={`Total · ${TF_LABELS[tf]}`} value={formatSummaryVol(userTotal)} accent={userTotal > 0} icon="layers" flex1 />
        <SummaryCard label="vs prior period" value={change == null ? '—' : `${change > 0 ? '+' : ''}${change}%`} accent={change != null && change > 0} icon="trending-up" flex1 />
      </Row>

      <TimeframeChips tf={tf} onChange={onTimeframeChange} />

      <Card style={{ padding: spacing.lg }}>
        <Row align="space-between">
          <T variant="h3">Volume Trend</T>
          <T variant="small" dim style={{ fontSize: 12 }}>
            {TF_LABELS[tf]}
          </T>
        </Row>
        <View style={{ marginTop: spacing.md }}>
          <BarChart
            data={trend}
            width={chartW}
            height={140}
            highlight={trend.length - 1}
          />
          <PeriodReader key={tf} values={trend.map(p => p.value)} days={days} unit={weightUnit} />
          <T variant="small" dim style={{ marginTop: spacing.sm }}>
            {metrics.sets} working sets · {metrics.reps.toLocaleString()} reps
            {metrics.distance ? ` · ${metrics.distance.toFixed(2)} km` : ''}
            {metrics.time ? ` · ${metrics.time}s timed` : ''}
          </T>
        </View>
      </Card>

      <Card style={{ padding: spacing.lg }}>
        <T variant="h3">Muscle load share</T>
        <T variant="small" dim style={{ fontSize: 12, marginTop: 2 }}>
          {TF_LABELS[tf]} · Primary muscles get full credit, secondary muscles half.
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.md }}>
          <DonutChart
            segments={groups.map((v, i) => ({ label: v.muscle, value: toUserVolume(v.volume, weightUnit), color: chartColor(i) }))}
            size={150}
            centerValue={userTopVol < 1000 ? String(userTopVol) : `${(userTopVol / 1000).toFixed(1)}k`}
            centerLabel={`Credited ${weightUnit}`}
          />
          <View style={{ flex: 1, gap: 8 }}>
            {groups.map((v, i) => (
              <MotionReveal key={v.muscle} variant="fade" delay={650 + i * 80} observe={false}>
                <Row align="space-between">
                  <Row gap={8}>
                    <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: chartColor(i) }} />
                    <T variant="smallMedium" style={{ fontSize: 13 }}>
                      {v.muscle}
                    </T>
                  </Row>
                  <T variant="smallMedium" dim style={{ fontSize: 13 }}>
                    {Math.round((v.volume / Math.max(1, topVol)) * 100)}%
                  </T>
                </Row>
              </MotionReveal>
            ))}
          </View>
        </View>
      </Card>

      <Card style={{ padding: spacing.lg }}>
        <T variant="h3">Volume per Session</T>
        <T variant="small" dim style={{ fontSize: 12, marginTop: 2 }}>
          {tf === '7D' ? 'Daily average' : 'Weekly average'} · {TF_LABELS[tf]}
        </T>
        <View style={{ marginTop: spacing.md }}>
          <LineChart data={perSession.map((p) => toUserVolume(p.value, weightUnit))} labels={perSession.map((p) => p.label)} width={chartW} height={130} color={colors.emerald} fillColor={colors.emerald} />
        </View>
      </Card>
    </>
  );
}
