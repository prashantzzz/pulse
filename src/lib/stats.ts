import { highLoad, loadStep, preference, readiness, recoveryLoad, type Coaching } from './coaching';
import { EXERCISE_MAP, resolveExercise } from '../data/exercises';
import { roundToPlateStep } from './plates';
import { formatUserWeightWithUnit, formatWeightWithUnit, lbsToKg, kgToLbs, toUserWeight, type WeightUnit } from './units';
import type { ExerciseSet, WorkoutExercise, UserProfile, MuscleGroup, MuscleSlug, PR, Workout, WorkoutPlan, WorkoutStats } from '../types';


// ---------------------------------------------------------------------------
// Basic set / workout metrics
// ---------------------------------------------------------------------------

export function workingSet(s: ExerciseSet): boolean {
  return s.completed && s.setType !== 'warmup';
}

/** External load only. Never combine metres or seconds with kilograms. */
export function setVolume(s: ExerciseSet): number {
  return workingSet(s) && s.setType !== 'cardio' ? Math.max(0, s.weightKg ?? 0) * Math.max(0, s.reps ?? 0) : 0;
}

/** Epley estimated 1RM */
export function e1rm(weightKg: number, reps: number): number {
  if (reps <= 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

export function workoutDurationMin(w: Workout): number {
  const ms = safeTs(w) - new Date(w.startTime).getTime();
  return Number.isFinite(ms) ? Math.max(1, Math.round(ms / 60000)) : 1;
}

const metricsByWorkout = new WeakMap<Workout, WorkoutStats>();

export function workoutStats(w: Workout, bodyWeightKg?: number | null): WorkoutStats {
  if (bodyWeightKg == null) {
    const cached = metricsByWorkout.get(w);
    if (cached) return { ...cached, muscles: [...cached.muscles] };
  }
  let volumeKg = 0;
  let sets = 0;
  let reps = 0;
  let distanceKm = 0;
  const muscles = new Set<MuscleGroup>();
  const performed = w.exercises.filter(we => we.sets.some(workingSet));
  let durationSec = 0;
  for (const we of performed) {
    const ex = EXERCISE_MAP[we.exerciseId];
    if (ex) {
      muscles.add(ex.muscleGroup);
      for (const m of ex.secondaryMuscles) muscles.add(m);
    }
    for (const s of we.sets) {
      if (!workingSet(s)) continue;
      sets += 1;
      if (ex?.movement !== 'Cardio') volumeKg += setVolume(s);
      reps += s.reps ?? 0;
      distanceKm += s.distanceKm ?? 0;
      durationSec += s.durationSec ?? 0;
    }
  }
  const durationMin = workoutDurationMin(w);

  // MET-based calorie estimate (standard exercise physiology: kcal = MET × bodyKg × hours)
  // Assumed body weight: 75 kg (no user profile available)
  // MET values: Cardio = 7.0, heavy compound strength = 5.0, general strength = 3.5
  const mass = bodyWeightKg && bodyWeightKg > 0 ? bodyWeightKg : 75;
  const cardioCount = performed.filter(we => EXERCISE_MAP[we.exerciseId]?.movement === 'Cardio').length;
  const isCardio = cardioCount > 0 && cardioCount === performed.length;
  const hasHeavyCompound = performed.some(we => EXERCISE_MAP[we.exerciseId]?.type === 'Compound' &&
    we.sets.some(s => workingSet(s) && (s.weightKg ?? 0) >= 60));
  let met = isCardio ? 7.0 : hasHeavyCompound ? 5.0 : 3.5;

  // Scale MET up slightly for high-intensity workouts (volume density: kg per minute)
  const volumePerMin = durationMin > 0 ? volumeKg / durationMin : 0;
  if (!isCardio && volumePerMin > 300) met = Math.min(6.5, met + 1.0);
  else if (!isCardio && volumePerMin > 150) met = Math.min(5.5, met + 0.5);

  const durationHours = durationMin / 60;
  const calories = sets ? Math.round(met * mass * durationHours) : 0;
  const stats = { volumeKg, sets, reps, durationMin, exercises: performed.length, calories, muscles: [...muscles], distanceKm, durationSec };
  if (bodyWeightKg == null) metricsByWorkout.set(w, stats);
  return { ...stats, muscles: [...stats.muscles] };
}

// ---------------------------------------------------------------------------
// Personal records
// ---------------------------------------------------------------------------

export interface ExerciseBest {
  exerciseId: string;
  maxWeight: { weightKg: number; reps: number; date: string };
  maxReps: { weightKg: number; reps: number; date: string };
  /** the actual set with the highest estimated 1RM (e1rm + its real weight/reps) */
  maxE1rm: { e1rm: number; weightKg: number; reps: number; date: string };
}

type Lift = ExerciseBest['maxE1rm'];
type HistoryIndex = {
  best: Map<string, ExerciseBest>;
  events: Map<Workout, PR[]>;
};

// The store replaces the history array on edits, import, deletion and account change.
// Cache only by snapshot identity, never by account or exercise ID alone.
const histories = new WeakMap<Workout[], HistoryIndex>();

function includeLift(best: ExerciseBest | undefined, exerciseId: string, lift: Lift): ExerciseBest {
  return {
    exerciseId,
    maxWeight: !best || lift.weightKg > best.maxWeight.weightKg ? lift : best.maxWeight,
    maxReps: !best || lift.reps > best.maxReps.reps ? lift : best.maxReps,
    maxE1rm: !best || lift.e1rm > best.maxE1rm.e1rm ||
      (lift.e1rm === 0 && !best.maxE1rm.e1rm && lift.reps > best.maxE1rm.reps) ? lift : best.maxE1rm,
  };
}

function historyIndex(workouts: Workout[]): HistoryIndex {
  const cached = histories.get(workouts);
  if (cached) return cached;
  const best = new Map<string, ExerciseBest>();
  const events = new Map<Workout, PR[]>();
  const byMode = new Map<string, ExerciseBest>();
  for (const w of [...workouts].sort((a,b) => safeTs(a) - safeTs(b))) {
    const session = new Map<string, ExerciseBest>();
    for (const { exerciseId, sets } of w.exercises) {
      const ex = EXERCISE_MAP[exerciseId];
      for (const set of sets) {
        if (!workingSet(set) || !set.reps || set.reps < 1) continue;
        const weightKg = ex?.movement === 'Cardio' || set.setType === 'cardio'
          ? 0 : set.weightKg ?? (ex?.equipment === 'Bodyweight' ? 0 : null);
        if (weightKg == null || weightKg < 0) continue;
        const lift = { weightKg, reps: set.reps, date: w.startTime, e1rm: e1rm(weightKg, set.reps) };
        const key = (weightKg ? 'load:' : 'reps:') + exerciseId;
        session.set(key, includeLift(session.get(key), exerciseId, lift));
        best.set(exerciseId, includeLift(best.get(exerciseId), exerciseId, lift));
      }
    }
    const prs: PR[] = [];
    for (const [key, current] of session) {
      const { exerciseId, maxE1rm, maxWeight, maxReps } = current;
      const prior = byMode.get(key);
      const rm = maxE1rm.e1rm > (prior?.maxE1rm.e1rm ?? 0);
      const heavier = maxWeight.weightKg > (prior?.maxWeight.weightKg ?? 0);
      const more = maxReps.reps > (prior?.maxReps.reps ?? 0);
      byMode.set(key, {
        exerciseId,
        maxE1rm: !prior || rm ? maxE1rm : prior.maxE1rm,
        maxWeight: !prior || heavier ? maxWeight : prior.maxWeight,
        maxReps: !prior || more ? maxReps : prior.maxReps,
      });
      if (!rm && !heavier && !more) continue;
      // One milestone per exercise and mode per session. Compare like units.
      const lift = rm ? maxE1rm : heavier ? maxWeight : maxReps;
      const prev = rm ? prior?.maxE1rm : heavier ? prior?.maxWeight : prior?.maxReps;
      const value = rm ? maxE1rm.e1rm : heavier ? maxWeight.weightKg : maxReps.reps;
      const old = rm ? prior?.maxE1rm.e1rm : heavier ? prior?.maxWeight.weightKg : prior?.maxReps.reps;
      prs.push({
        exerciseId, exerciseName: EXERCISE_MAP[exerciseId]?.name ?? exerciseId,
        weightKg: lift.weightKg, reps: lift.reps, prevWeightKg: prev?.weightKg ?? null,
        prevReps: prev?.reps ?? null, kind: rm ? '1RM' : heavier ? 'Weight' : 'Reps',
        deltaPct: old ? Math.round((value - old) / old * 1000) / 10 : 100,
        workoutId: w.id, date: w.endTime || w.startTime,
      });
    }
    events.set(w, prs);
  }
  const index = { best, events };
  histories.set(workouts, index);
  return index;
}

export function bestForExercise(workouts: Workout[], exerciseId: string): ExerciseBest | null {
  return historyIndex(workouts).best.get(exerciseId) ?? null;
}

export function recordEvents(workouts: Workout[]): PR[] {
  return Array.from(historyIndex(workouts).events.values()).flat();
}

export function detectPRs(workout: Workout, allWorkouts: Workout[]): PR[] {
  const existing = historyIndex(allWorkouts).events.get(workout);
  if (existing) return [...existing];
  const snapshot = [...allWorkouts.filter(w => w.id !== workout.id), workout];
  return historyIndex(snapshot).events.get(workout) ?? [];
}

// ---------------------------------------------------------------------------
// Streaks & consistency
// ---------------------------------------------------------------------------

/**
 * Zero-padded local day key, e.g. "2026-08-10". Padded month/day keeps string
 * ordering chronological ("2026-10-01" sorts after "2026-09-30"), which the
 * streak calculations rely on. Use this everywhere a day is used as a key.
 */
export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function workoutDayKeys(workouts: Workout[]): Set<string> {
  const keys = new Set<string>();
  for (const w of workouts) {
    if (safeTs(w)) keys.add(dayKey(new Date(safeTs(w))));
  }
  return keys;
}

/**
 * Streak ending today (or yesterday, so a workout today keeps it alive).
 * One rest day between sessions is allowed - training every other day keeps
 * the streak going. It only breaks after two or more consecutive missed days.
 */
export function currentStreak(workouts: Workout[]): number {
  const keys = workoutDayKeys(workouts);
  const today = new Date();
  let cursor = today;
  let streak = 0;
  let restDays = 0;
  while (true) {
    if (keys.has(dayKey(cursor))) {
      streak += 1;
      restDays = 0;
    } else {
      restDays += 1;
      if (restDays >= 2) break; // 2+ missed days in a row → streak broken
    }
    cursor = shiftDay(cursor, -1);
  }
  return streak;
}

export function longestStreak(workouts: Workout[]): number {
  const keys = workoutDayKeys(workouts);
  const days = [...keys].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const key of days) {
    if (prev) {
      const [py, pm, pd] = prev.split('-').map(Number);
      const [cy, cm, cd] = key.split('-').map(Number);
      const gap = (new Date(cy, cm - 1, cd).getTime() - new Date(py, pm - 1, pd).getTime()) / 86400000;
      // gap 1 = consecutive days, gap 2 = one rest day between sessions -
      // both keep the run alive (same rule as the current streak).
      // Use Math.round to tolerate DST 23h/25h shifts.
      run = Math.round(gap) <= 2 ? run + 1 : 1;
    } else {
      run = 1;
    }
    best = Math.max(best, run);
    prev = key;
  }
  return best;
}

export function shiftDay(date: Date, offset: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

function calendarDay(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

export function workoutDayAge(w: Workout, now = new Date()): number {
  const ts = safeTs(w);
  return ts ? calendarDay(now) - calendarDay(new Date(ts)) : Infinity;
}

export function workoutsInLastDays(workouts: Workout[], days: number): Workout[] {
  const now = new Date();
  const cutoff = shiftDay(now, 1 - days).getTime();
  const tomorrow = shiftDay(now, 1).getTime();
  return workouts.filter(w => {
    const ts = safeTs(w);
    return ts >= cutoff && ts < tomorrow;
  });
}

/** Rolling frequency target, capped per week so extra sessions cannot offset a missed week. */
export function frequencyAdherence(workouts: Workout[], target: number, weeks = 4): number {
  if (!(target > 0 && weeks > 0)) return 0;
  const counts = Array<number>(weeks).fill(0);
  const now = new Date();
  for (const w of workouts) {
    const i = Math.floor(workoutDayAge(w, now) / 7);
    if (i >= 0 && i < weeks) counts[i]++;
  }
  return Math.round(counts.reduce((sum,n) => sum + Math.min(target,n), 0) * 100 / (weeks * target));
}

export function consistencyPct(workouts: Workout[], days: number): number {
  if (days <= 0 || workouts.length === 0) return 0;
  const keys = workoutDayKeys(workouts);
  const now = new Date();
  let active = 0;
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = shiftDay(now, -i);
    const k = dayKey(d);
    if (keys.has(k)) {
      active += 1;
      continue;
    }
    // a rest day counts when it's the single day off between two sessions
    // (alternate-day training) - same tolerance as the streak rule
    if (keys.has(dayKey(shiftDay(d, -1))) && keys.has(dayKey(shiftDay(d, 1)))) {
      active += 1;
    }
  }
  return Math.round((active / days) * 100);
}

export function sessionsPerWeek(workouts: Workout[], weeks = 4): number {
  if (workouts.length === 0) return 0;
  const recent = workoutsInLastDays(workouts, weeks * 7);
  return Math.round((recent.length / weeks) * 10) / 10;
}

// ---------------------------------------------------------------------------
// Volume analytics
// ---------------------------------------------------------------------------

export function totalVolume(workouts: Workout[]): number {
  return workouts.reduce((sum, w) => sum + workoutStats(w).volumeKg, 0);
}

export const GROUP_TO_SLUGS: Record<MuscleGroup, MuscleSlug[]> = {
  Chest: ['chest'],
  Back: ['upper-back', 'trapezius', 'lower-back'],
  Shoulders: ['deltoids'],
  Biceps: ['biceps'],
  Triceps: ['triceps'],
  Quads: ['quadriceps', 'adductors'],
  Hamstrings: ['hamstring'],
  Glutes: ['gluteal'],
  Calves: ['calves'],
  Core: ['abs', 'obliques'],
  Forearms: ['forearm'],
  Cardio: [],
};

export type TrainingStatus = 'Well Trained' | 'Moderate' | 'Undertrained';

export function getTrainingEfficiency(weeklySets: number): {
  status: TrainingStatus;
  intensity: number;
  level: number;
} {
  if (weeklySets >= 6) {
    return { status: 'Well Trained', intensity: 1.0, level: 3 };
  }
  if (weeklySets >= 3) {
    return { status: 'Moderate', intensity: 0.5, level: 2 };
  }
  return { status: 'Undertrained', intensity: 0.25, level: 1 };
}

export function volumeByMuscle(workouts: Workout[], days?: number): { muscle: MuscleGroup; volume: number; sets: number }[] {
  const list = days ? workoutsInLastDays(workouts, days) : workouts;
  const map = new Map<MuscleGroup, { volume: number; sets: number }>();
  for (const w of list) {
    for (const we of w.exercises) {
      const ex = resolveExercise(we.exerciseId);
      if (!ex) continue;
      let exVol = 0;
      let sets = 0;
      for (const s of we.sets) {
        if (!workingSet(s)) continue;
        if (ex.movement !== 'Cardio') exVol += setVolume(s);
        sets += 1;
      }
      if (!sets) continue;
      const primary = map.get(ex.muscleGroup) ?? { volume: 0, sets: 0 };
      primary.volume += exVol;
      primary.sets += sets;
      map.set(ex.muscleGroup, primary);
      for (const sec of ex.secondaryMuscles) {
        const entry = map.get(sec) ?? { volume: 0, sets: 0 };
        entry.volume += exVol * 0.5;
        entry.sets += sets * 0.5;
        map.set(sec, entry);
      }
    }
  }
  return [...map.entries()]
    .map(([muscle, v]) => ({ muscle, volume: v.volume, sets: v.sets }))
    .sort((a, b) => b.volume - a.volume);
}

export function volumeBySlug(
  workouts: Workout[],
  days?: number,
): { slug: MuscleSlug; volume: number; sets: number }[] {
  const list = days ? workoutsInLastDays(workouts, days) : workouts;
  const map = new Map<MuscleSlug, { volume: number; sets: number }>();
  for (const w of list) {
    for (const we of w.exercises) {
      const ex = resolveExercise(we.exerciseId);
      if (!ex) continue;
      let exVol = 0;
      let sets = 0;
      for (const s of we.sets) {
        if (!workingSet(s)) continue;
        if (ex.movement !== 'Cardio') exVol += setVolume(s);
        sets += 1;
      }
      if (sets === 0) continue;

      const targets: MuscleSlug[] =
        ex.targetSlugs && ex.targetSlugs.length > 0
          ? ex.targetSlugs
          : (GROUP_TO_SLUGS[ex.muscleGroup] || []);

      const secondaries: MuscleSlug[] =
        ex.secondarySlugs && ex.secondarySlugs.length > 0
          ? ex.secondarySlugs
          : (ex.secondaryMuscles.flatMap((m) => GROUP_TO_SLUGS[m] || []));

      const targetShare = targets.length > 0 ? exVol / targets.length : exVol;
      for (const slug of targets) {
        const entry = map.get(slug) ?? { volume: 0, sets: 0 };
        entry.volume += targetShare;
        entry.sets += sets;
        map.set(slug, entry);
      }

      const secShare = secondaries.length > 0 ? (exVol * 0.5) / secondaries.length : exVol * 0.5;
      for (const slug of secondaries) {
        const entry = map.get(slug) ?? { volume: 0, sets: 0 };
        entry.volume += secShare;
        entry.sets += sets * 0.5;
        map.set(slug, entry);
      }
    }
  }
  return [...map.entries()]
    .map(([slug, v]) => ({ slug, volume: v.volume, sets: v.sets }))
    .sort((a, b) => b.volume - a.volume);
}

export interface DayVolume {
  date: string;
  label: string;
  volume: number;
  workouts: number;
}

export function cardioProgression(workouts: Workout[], exerciseId: string, days: number) {
  const daily = days === 7;
  const stride = daily ? 1 : 7;
  const now = new Date();
  const slots = Math.ceil(days / stride);
  const buckets = Array.from({ length: slots }, (_,i) => ({
    label: shiftDay(now, -(slots - i - 1) * stride).toLocaleDateString('en-US',
      daily ? { weekday: 'short' } : { month: 'short', day: 'numeric' }),
    km: 0, seconds: 0, reps: 0,
  }));
  for (const w of workouts) {
    const age = workoutDayAge(w, now);
    if (age < 0 || age >= days) continue;
    const bucket = buckets[slots - 1 - Math.floor(age / stride)];
    for (const we of w.exercises) {
      if (we.exerciseId !== exerciseId) continue;
      for (const s of we.sets) {
        if (!workingSet(s)) continue;
        bucket.km += s.distanceKm ?? 0;
        bucket.seconds += s.durationSec ?? 0;
        bucket.reps += s.reps ?? 0;
      }
    }
  }
  return buckets;
}

export function dailyVolume(workouts: Workout[], days = 7): DayVolume[] {
  const out: DayVolume[] = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    out.push({ date: d.toDateString(), label: d.toLocaleDateString('en-US', { weekday: 'short' }), volume: 0, workouts: 0 });
  }
  for (const w of workouts) {
    const start = new Date(safeTs(w));
    const day = start.toDateString();
    const slot = out.find((o) => o.date === day);
    if (slot) {
      slot.volume += workoutStats(w).volumeKg;
      slot.workouts += 1;
    }
  }
  return out;
}

export function weeklyVolumes(workouts: Workout[], weeks = 8): { label: string; volume: number; sets: number }[] {
  const out: { label: string; volume: number; sets: number }[] = [];
  const now = new Date();
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 7);
    const label =
      weeks <= 8
        ? end.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
        : end.toLocaleDateString('en-US', { month: 'short' });
    out.push({ label, volume: 0, sets: 0 });
  }
  for (const w of workouts) {
    const ageDays = workoutDayAge(w);
    const idx = Math.floor(ageDays / 7);
    if (idx >= 0 && idx < weeks) {
      const st = workoutStats(w);
      out[weeks - 1 - idx].volume += st.volumeKg;
      out[weeks - 1 - idx].sets += st.sets;
    }
  }
  return out;
}

/**
 * Strength progression for an exercise: best e1rm per week.
 *
 * Every time slot is kept in the returned series (zero value = no data) so
 * points plot at their true position on the x-axis - a rest week is "no data",
 * not a strength drop, and the chart breaks the line there instead of dipping
 * to zero or compressing the timeline.
 *
 * When a strength exercise has sets logged but never any weight (e.g. cable
 * machines logged by pin/plate position, like lat pulldown or seated cable
 * row), an e1rm can't be computed - so the series falls back to the best reps
 * per period and marks every point `unit: 'reps'` so the UI can label it
 * correctly instead of showing a blank chart.
 */
export function strengthProgression(
  workouts: Workout[],
  exerciseId: string,
  weeks = 12,
  unit: 'kg' | 'lbs' = 'kg',
): { label: string; value: number; unit?: 'kg' | 'lbs' | 'reps' }[] {
  // A 7-day range is a single week, which would collapse to one lonely dot -
  // bucket the last 7 days individually instead so the short range maps to a
  // real daily trend.
  const daily = weeks <= 1;
  const slots = daily ? 7 : weeks;
  const stride = daily ? 1 : 7;
  const now = new Date();
  const buckets: { label: string; value: number; unit?: 'kg' | 'lbs' | 'reps' }[] = [];
  for (let i = slots - 1; i >= 0; i -= 1) {
    const t = shiftDay(now, -i * stride);
    buckets.push({
      label: daily
        ? t.toLocaleDateString('en-US', { weekday: 'short' })
        : t.toLocaleDateString('en-US', { month: 'short' }),
      value: 0,
    });
  }
  let anyWeight = false;
  let anyReps = false;
  for (const w of workouts) {
    const idx = Math.floor(workoutDayAge(w, now) / stride);
    if (idx < 0 || idx >= slots) continue;
    for (const we of w.exercises) {
      if (we.exerciseId !== exerciseId) continue;
      for (const s of we.sets) {
        if (!workingSet(s)) continue;
        if ((s.weightKg ?? 0) > 0 && (s.reps ?? 0) > 0) anyWeight = true;
        if ((s.reps ?? 0) > 0) anyReps = true;
        if (anyWeight) break;
      }
      if (anyWeight) break;
    }
    if (anyWeight) break;
  }
  // No weighted sets at all → plot max reps per period instead of e1rm.
  const repsMode = !anyWeight && anyReps;
  for (const w of workouts) {
    const idx = Math.floor(workoutDayAge(w, now) / stride);
    if (idx < 0 || idx >= slots) continue;
    for (const we of w.exercises) {
      if (we.exerciseId !== exerciseId) continue;
      for (const s of we.sets) {
        if (!workingSet(s) || !s.reps) continue;
        if (!repsMode && (s.weightKg == null || s.reps == null)) continue;
        const rawRm = e1rm(s.weightKg ?? 0, s.reps);
        const val = repsMode ? s.reps : (unit === 'lbs' ? kgToLbs(rawRm) : rawRm);
        const bucket = buckets[slots - 1 - idx];
        bucket.value = Math.max(bucket.value, Math.round(val * 10) / 10);
        bucket.unit = repsMode ? 'reps' : unit;
      }
    }
  }
  return buckets;
}

/** Average working-set volume per session, per week */
export function volumePerSessionByWeek(workouts: Workout[], weeks = 8): { label: string; value: number }[] {
  const weeksData = weeklyVolumes(workouts, weeks);
  const byWeek = new Map<string, { volume: number; sessions: number }>();
  const labels = weeksData.map((w) => w.label);
  labels.forEach((_, i) => byWeek.set(`${i}`, { volume: 0, sessions: 0 }));
  for (const w of workouts) {
    const ageDays = workoutDayAge(w);
    const idx = Math.floor(ageDays / 7);
    if (idx < 0 || idx >= weeks) continue;
    // Map chronologically: oldest week at index 0, current week at index weeks - 1
    const slot = weeks - 1 - idx;
    const entry = byWeek.get(`${slot}`)!;
    entry.volume += workoutStats(w).volumeKg;
    entry.sessions += 1;
  }
  // Keep every week in the series (zero = rest week) so points plot at their
  // true position; the line chart treats zeros as gaps rather than dips.
  return labels.map((label, i) => {
    const e = byWeek.get(`${i}`)!;
    return { label, value: e.sessions ? Math.round(e.volume / e.sessions) : 0 };
  });
}

// ---------------------------------------------------------------------------
// "What changed?" - compare a workout with its previous equivalent
// ---------------------------------------------------------------------------

export interface WhatChanged {
  volumePct: number;
  repsDelta: number;
  avgWeightDelta: number;
  durationDeltaMin: number;
  setDelta: number;
}

export function previousEquivalent(history: Workout[], workout: Workout): Workout | undefined {
  const time = safeTs(workout);
  let previous: Workout | undefined;
  for (const w of history) {
    if (w.id === workout.id || safeTs(w) >= time) continue;
    const matches = w.planId && workout.planId ? w.planId === workout.planId : w.title === workout.title;
    if (matches && (!previous || safeTs(w) > safeTs(previous))) previous = w;
  }
  return previous;
}

export function whatChanged(current: Workout, prev: Workout): WhatChanged {
  const cs = workoutStats(current);
  const ps = workoutStats(prev);
  const avgWeight = (w: Workout) => {
    let total = 0;
    let n = 0;
    for (const we of w.exercises) for (const s of we.sets) if (workingSet(s) && (s.weightKg ?? 0) > 0 && s.weightKg != null) { total += s.weightKg; n += 1; }
    return n ? total / n : 0;
  };
  const pct = ps.volumeKg > 0 ? Math.round(((cs.volumeKg - ps.volumeKg) / ps.volumeKg) * 100) : 0;
  return {
    volumePct: pct,
    repsDelta: cs.reps - ps.reps,
    avgWeightDelta: Math.round((avgWeight(current) - avgWeight(prev)) * 10) / 10,
    durationDeltaMin: cs.durationMin - ps.durationMin,
    setDelta: cs.sets - ps.sets,
  };
}

// ---------------------------------------------------------------------------
// Workout categorization (history filters)
// ---------------------------------------------------------------------------

export type WorkoutCategory = 'Push' | 'Pull' | 'Legs' | 'Upper' | 'Full' | 'Other';

/**
 * Reliable category for the History filters, replacing naive title matching
 * ("Leg Day" never matched "Legs", nothing ever matched "Full").
 *
 * A title that clearly names the session type wins ("Push Day" → Push,
 * "Upper Body" → Upper, "Full Body" → Full) - the user's own label is the
 * strongest signal of intent. Otherwise the workout is classified from its
 * actual content using the knowledge base's movement + region fields, so
 * arbitrary titles like "Chest & Triceps" still land in the right chip and
 * CSV titles like "Legs" work even when the content is mixed.
 */
export function classifyWorkout(workout: Pick<Workout, 'title' | 'exercises'>): WorkoutCategory {
  const title = (workout.title ?? '').toLowerCase();
  if (/(full\s*bod(y|ies)|^full$)/.test(title)) return 'Full';
  if (title.includes('upper')) return 'Upper';
  if (title.includes('leg') || title.includes('lower')) return 'Legs';
  if (title.includes('push')) return 'Push';
  if (title.includes('pull')) return 'Pull';

  const movement = { Push: 0, Pull: 0, Legs: 0, Core: 0, Cardio: 0 };
  const region = { Upper: 0, Lower: 0, Core: 0, 'Full Body': 0 };
  let total = 0;
  for (const we of workout.exercises) {
    const ex = EXERCISE_MAP[we.exerciseId];
    if (!ex) continue;
    movement[ex.movement] += 1;
    region[ex.region] += 1;
    total += 1;
  }
  if (total === 0) return 'Other';

  // strict majority (> half) on a movement or region - ties fall through so a
  // 50/50 push/pull session isn't mislabeled; any full-body movement then wins
  const majority = (count: number) => count * 2 > total;
  if (majority(movement.Push)) return 'Push';
  if (majority(movement.Pull)) return 'Pull';
  if (majority(movement.Legs)) return 'Legs';
  if (majority(region.Upper)) return 'Upper';
  if (majority(region.Lower)) return 'Legs';
  if (region['Full Body'] > 0) return 'Full';
  return 'Other';
}

// ---------------------------------------------------------------------------
// Stalled-exercise detection (plateaus)
// ---------------------------------------------------------------------------

export interface Plateau {
  exerciseId: string;
  exerciseName: string;
  /** number of recent sessions compared */
  sessions: number;
  /** spread of the best set (e1rm) across those sessions, kg */
  spreadKg: number;
  /** best e1rm within the window */
  bestKg: number;
  /** all-time best e1rm */
  allTimeBestKg: number;
}

export interface PlateauOptions {
  /** minimum recent sessions required to call it a plateau */
  minSessions?: number;
  /** max spread (kg) between sessions' best sets to count as "unchanged" */
  toleranceKg?: number;
  /** ignore sessions older than this */
  maxAgeDays?: number;
  limit?: number;
}

/**
 * Exercises whose recent best set (estimated 1RM) has stayed within a small
 * tolerance across several sessions. Deliberately simple and explainable:
 * e.g. bench 60 kg, 60, 60, 60 across four sessions = plateau.
 *
 * Only strength sets with a logged weight are considered (a cable stack with
 * no kg value has no load to stall on). A regression is not a plateau - if the
 * all-time best is clearly above the recent window, the exercise is left alone.
 */
export function detectPlateaus(workouts: Workout[], opts: PlateauOptions = {}): Plateau[] {
  const { minSessions = 4, toleranceKg = 2.5, maxAgeDays = 56, limit = 3 } = opts;
  const cutoff = shiftDay(new Date(), 1 - maxAgeDays).getTime();
  const byExercise = new Map<string, { ts: number; best: number }[]>();
  for (const w of workouts) {
    const ts = safeTs(w);
    if (ts < cutoff || workoutDayAge(w) < 0) continue;
    const sessionBests = new Map<string, number>();
    for (const we of w.exercises) {
      if (EXERCISE_MAP[we.exerciseId]?.movement === 'Cardio') continue;
      let best = 0;
      for (const s of we.sets) {
        if (!workingSet(s) || s.weightKg == null) continue;
        if (!s.reps || s.reps > 12) continue;
        const val = e1rm(s.weightKg, s.reps);
        if (val > best) best = val;
      }
      if (best <= 0) continue;
      sessionBests.set(we.exerciseId, Math.max(sessionBests.get(we.exerciseId) ?? 0, best));
    }
    for (const [id, best] of sessionBests) {
      const list = byExercise.get(id) ?? [];
      list.push({ ts, best });
      byExercise.set(id, list);
    }
  }
  const out: Plateau[] = [];
  for (const [exerciseId, sessions] of byExercise) {
    if (sessions.length < minSessions) continue;
    sessions.sort((a, b) => b.ts - a.ts);
    const recent = sessions.slice(0, minSessions);
    const best = Math.max(...recent.map((s) => s.best));
    const spread = best - Math.min(...recent.map((s) => s.best));
    const threshold = Math.min(toleranceKg, best * 0.025);
    if (spread > threshold || recent[0].best > recent[recent.length - 1].best) continue;
    const allTimeBest = Math.max(...sessions.map((s) => s.best));
    if (allTimeBest > best + threshold) continue; // regression, not a plateau
    out.push({
      exerciseId,
      exerciseName: EXERCISE_MAP[exerciseId]?.name ?? exerciseId,
      sessions: recent.length,
      spreadKg: Math.round(spread * 10) / 10,
      bestKg: Math.round(best * 10) / 10,
      allTimeBestKg: Math.round(allTimeBest * 10) / 10,
    });
  }
  return out
    .sort((a, b) => b.sessions - a.sessions || a.spreadKg - b.spreadKg)
    .slice(0, limit);
}

/** Is this single exercise currently plateauing? (used on the exercise page) */
export function plateauForExercise(workouts: Workout[], exerciseId: string): Plateau | null {
  return detectPlateaus(workouts, { limit: 1 }).find((p) => p.exerciseId === exerciseId) ?? null;
}

// ---------------------------------------------------------------------------
// Warm-up suggestion (simple deterministic ramp)
// ---------------------------------------------------------------------------

export interface WarmupSet {
  kg: number;
  reps: number;
}

/**
 * A quick warm-up ramp for a strength working weight:
 *   25% × 10 · 50% × 8 · 75% × 5 · ~87% × 3 → then work sets.
 * Weights round down to the nearest plate step and bar-only steps are dropped.
 */
export function warmupSets(weight: number, unit: 'kg' | 'lbs' = 'kg'): WarmupSet[] {
  const minThreshold = unit === 'lbs' ? 90 : 40;
  const bar = unit === 'lbs' ? 45 : 20;
  const step = unit === 'lbs' ? 5 : 2.5;
  if (!(weight >= minThreshold)) return [];
  const steps: { pct: number; reps: number }[] = [
    { pct: 0.25, reps: 10 },
    { pct: 0.5, reps: 8 },
    { pct: 0.75, reps: 5 },
    { pct: 0.875, reps: 3 },
  ];
  return steps
    .map((s) => {
      const w = roundToPlateStep(weight * s.pct, step);
      return { kg: w, reps: s.reps };
    })
    .filter((s) => s.kg >= bar);
}

// ---------------------------------------------------------------------------
// Repeat workout
// ---------------------------------------------------------------------------

export interface WorkoutRepeatSpec {
  exerciseId: string;
  sets: number;
  targetReps: string;
}

/**
 * Turn a finished workout back into plan specs (exercise structure + set
 * targets) so it can be started again via the normal startWorkout flow.
 * Uses the number of completed sets (falling back to the planned count).
 */
export function workoutRepeatSpecs(workout: Workout): WorkoutRepeatSpec[] {
  return workout.exercises.map((we) => {
    const done = we.sets.filter((s) => s.completed).length;
    const sets = done > 0 ? done : we.plannedSets > 0 ? we.plannedSets : 3;
    return { exerciseId: we.exerciseId, sets, targetReps: we.targetReps || '8-12' };
  });
}

// ---------------------------------------------------------------------------
// "Your next move" - intelligent multi-tier recommendation engine
// ---------------------------------------------------------------------------

// Kinds identify visual treatments. Priority is calculated independently for each history.
export type NextMoveKind =
  | 'recovery'
  | 'starter'
  | 'primed'
  | 'overload'
  | 'untrained'
  | 'pr-close'
  | 'plateau'
  | 'volume-balance';

export type NextMoveAction =
  | { type: 'start-plan'; planId: string; planTitle: string }
  | { type: 'view-exercise'; exerciseId: string; exerciseName: string }
  | { type: 'view-progress'; tab?: string }
  | { type: 'browse-plans' };

export interface NextMove {
  kind: NextMoveKind;
  headline: string;
  detail: string;
  cta: string;
  action: NextMoveAction;
  /** 0-100 closeness to an all-time best (pr-close only) */
  pct?: number;
  /** Concrete overload targets (overload kind only) */
  overloadTarget?: { weightKg: number; reps: number; unit: 'kg' | 'lbs' };
}

const MUSCLE_LABEL: Partial<Record<MuscleGroup, string>> = {
  Quads: 'Legs',
  Hamstrings: 'Legs',
  Glutes: 'Legs',
  Calves: 'Legs',
  Chest: 'Chest',
  Back: 'Back',
  Shoulders: 'Shoulders',
  Biceps: 'Arms',
  Triceps: 'Arms',
  Core: 'Core',
};

/**
 * Safe timestamp from a workout: prefers endTime, falls back to startTime.
 * Avoids NaN for CSV-imported workouts where endTime can be an empty string.
 */
export function safeTs(w: Workout): number {
  return Date.parse(w.endTime) || Date.parse(w.startTime) || 0;
}

// Shared by Home and the set editor. Only comparable, completed work qualifies.
export function progressionTarget(
  we: WorkoutExercise,
  unit: WeightUnit,
  experience?: UserProfile['experience'],
  coach: Coaching = {},
) {
  if (resolveExercise(we.exerciseId)?.movement === 'Cardio') return null;
  const sets = we.sets.filter(workingSet);
  const planned = we.plannedSets - we.sets.slice(0, we.plannedSets).filter(s => s.setType === 'warmup').length;
  const range = we.targetReps?.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
  const min = Number(range?.[1]);
  const max = Number(range?.[2] ?? min);
  const kg = sets[0]?.weightKg;
  if (!kg || kg <= 0 || !min || max < min || planned < 1 || sets.length < planned ||
      sets.some(s => s.setType !== 'working' || !s.reps || s.reps < min || s.weightKg !== kg || (s.rpe ?? 0) >= 9)) {
    return null;
  }
  const increase = sets.every(s => s.reps! >= max);
  const step = loadStep(we.exerciseId, unit, coach);
  if (!step) return null;
  const display = toUserWeight(kg, unit);
  // Add the increment to the actual stored load, never to a rounded display number.
  const incrementKg = coach.incrementsKg?.[we.exerciseId] ?? (unit === 'kg' ? step : lbsToKg(step));
  const candidateKg = Math.round((kg + incrementKg) * 100) / 100;
  const target = toUserWeight(candidateKg, unit);
  const maxStep = experience === 'Beginner' ? 0.075 : 0.1;
  const raise = increase && target > display && step / display <= maxStep;
  const reps = raise ? min : Math.min(max, Math.min(...sets.map(s => s.reps!)) + 1);
  const next = raise ? candidateKg : kg;
  return { sets, kg, min, raise, increase, target, reps, next };
}

/** Rank actionable suggestions using performed work and the selected plan. */
export function nextMoves(
  workouts: Workout[],
  plans: WorkoutPlan[],
  todayPlanId?: string,
  unit: WeightUnit = 'kg',
  profile?: Pick<UserProfile, 'goal' | 'frequencyPerWeek' | 'experience'> | null,
  coach: Coaching = {},
): NextMove[] {
  const now = Date.now();
  const today = new Date(now);
  const recent = workouts.filter(w => safeTs(w) && workoutDayAge(w, today) >= 0 &&
    w.exercises.some(we => we.sets.some(workingSet))).sort((a,b) => safeTs(b) - safeTs(a));
  if (!recent.length) return [{
    kind: 'starter', headline: 'Build your first workout.',
    detail: 'Choose a routine to establish a baseline for your next session.',
    cta: 'Browse Plans', action: { type: 'browse-plans' },
  }];
  if (workoutDayAge(recent[0], today) === 0) {
    const stats = workoutStats(recent[0]);
    return [{
      kind: 'recovery', headline: 'Session logged. Take time to recover.',
      detail: `${stats.sets} working sets across ${stats.exercises} exercises. Review your results before planning another session.`,
      cta: 'View Progress', action: { type: 'view-progress' },
    }];
  }
  const loads = recoveryLoad(recent, now);
  const feeling = readiness(coach, now);
  const stressed = [...loads].filter(([,v]) => v.pressure >= 4).sort((a,b) => b[1].pressure - a[1].pressure);
  const keys = workoutDayKeys(recent);
  const consecutive = [1,2,3].every(n => keys.has(dayKey(shiftDay(today, -n))));
  const ranked: { score: number; move: NextMove }[] = [];
  const offer = (score: number, move: NextMove) =>
    ranked.push({ score: score + preference(coach, move.kind, now), move });
  if (feeling !== 'usual' || stressed.length) {
    const top = stressed[0];
    offer(120, {
      kind: 'recovery',
      headline: feeling !== 'usual' ? 'Give yourself a lighter day' : `${top[0]} · Higher recent workload`,
      detail: feeling !== 'usual'
        ? `You reported feeling ${feeling}. Load increases are paused for this check-in. Reassess when you feel ready.`
        : `${top[1].credits} set credits in 7 days. Recent effort and time since training suggest reviewing this area before adding load.`,
      cta: 'Review workload', action: { type: 'view-progress', tab: 'Body' },
    });
  }
  if (consecutive) offer(100, {
    kind: 'recovery', headline: 'Three-day training streak',
    detail: 'You trained on each of the last three days. Check your energy and soreness before deciding whether to rest.',
    cta: 'View Progress', action: { type: 'view-progress' },
  });
  const last = new Map<MuscleGroup, number>();
  for (const w of recent) {
    for (const we of w.exercises) {
      const ex = resolveExercise(we.exerciseId);
      if (!ex || !we.sets.some(workingSet)) continue;
      for (const group of [ex.muscleGroup, ...ex.secondaryMuscles]) {
        if (!last.has(group)) last.set(group, safeTs(w));
      }
    }
  }
  const frequency = profile?.frequencyPerWeek || 3;
  const gap = Math.max(4, Math.ceil(7 / frequency));
  const week = volumeByMuscle(recent, 7);
  const prior = volumeByMuscle(recent.filter(w => {
    const age = workoutDayAge(w, today);
    return age >= 7 && age < 28;
  }));
  for (const plan of plans) {
    const group = plan.muscles[0] as MuscleGroup | undefined;
    if (!group || plan.id === todayPlanId || consecutive || feeling !== 'usual' ||
        plan.muscles.some(m => (loads.get(m as MuscleGroup)?.pressure ?? 0) >= 4) ||
        plan.exercises.some(e => highLoad(loads, e.exerciseId))) continue;
    const label = MUSCLE_LABEL[group] ?? group;
    const ts = last.get(group);
    const hours = ts ? (now - ts) / 3600000 : Infinity;
    const action = { type: 'start-plan' as const, planId: plan.id, planTitle: plan.title };
    const cta = `Start ${plan.title}`;
    if (hours >= gap * 24) {
      offer(60 + Math.min(14, hours / 24), {
        kind: 'untrained', action, cta,
        headline: ts ? `${label} · Not trained recently` : `${label} · No sets logged yet`,
        detail: ts ? `${Math.floor(hours / 24)} days since your last logged work for this group. Consider ${plan.title} when ready.` :
          `Try ${plan.title} to establish your baseline.`,
      });
    } else if (hours >= 48 && hours < 96) {
      offer(42 + hours / 10, {
        kind: 'primed', action, cta, headline: `${label} · Check your readiness`,
        detail: `${Math.floor(hours)} hours since your last logged work for this group. Consider ${plan.title} if you feel recovered.`,
      });
    }
    const sets = week.find(v => v.muscle === group)?.sets ?? 0;
    const baseline = (prior.find(v => v.muscle === group)?.sets ?? 0) / 3;
    if (baseline >= 2 && sets < baseline * 0.65) offer(55, {
      kind: 'volume-balance', headline: `${label} · Below your usual volume`,
      detail: `${sets} credited sets in 7 days vs ${baseline.toFixed(1)} per week over the previous 3 weeks. Planned lighter weeks are fine.`,
      cta: 'Review Volume', action: { type: 'view-progress', tab: 'Volume' },
    });
  }

  const hero = plans.find(p => p.id === todayPlanId);
  const stalled = detectPlateaus(recent);
  const seen = new Set<string>();
  for (const w of recent) {
    const age = workoutDayAge(w, today);
    if (age > 14) break;
    for (const we of w.exercises) {
      const id = we.exerciseId;
      if (seen.has(id)) continue;
      seen.add(id);
      if (feeling !== 'usual' || highLoad(loads, id)) continue;
      const suggestion = progressionTarget(we, unit, profile?.experience, coach);
      if (!suggestion) continue;
      const { sets, kg, min, raise, increase, target, reps, next } = suggestion;
      const ex = resolveExercise(id);
      const name = ex?.name ?? id;
      const priority = hero?.exercises.some(e => e.exerciseId === id) ? 10 : 0;
      const goal = profile?.goal?.some(g => /strength/i.test(g)) && ex?.type === 'Compound' ? 4 : 0;
      offer(70 + priority + goal + (raise ? 5 : 0) - age, {
        kind: 'overload', headline: `${name} · ${raise ? 'Try a small increase' : increase ? 'Consolidate your sets' : 'Build reps first'}`,
        detail: `${formatUserWeightWithUnit(kg, unit)} × ${sets.map(s => s.reps).join(', ')} reps (goal ${we.targetReps}). ` +
          (raise ? `Next time try ${formatWeightWithUnit(target, unit)} × ${min} if available and comfortable.` :
            increase ? 'Keep the load until a smaller increment is available.' : `Keep the load. Aim for ${reps} reps on your lowest set.`),
        cta: 'View exercise', action: { type: 'view-exercise', exerciseId: id, exerciseName: name },
        overloadTarget: { weightKg: next, reps, unit },
      });
    }
  }
  for (const p of stalled) {
    offer(83, { kind: 'plateau', headline: `${p.exerciseName} · Similar recent results`,
      detail: `Estimated strength stayed within ${formatUserWeightWithUnit(p.spreadKg, unit)} across ${p.sessions} sessions. Compare effort, reps and rest before changing load.`,
      cta: 'Review exercise', action: { type: 'view-exercise', exerciseId: p.exerciseId, exerciseName: p.exerciseName } });
  }
  for (const r of prRadar(recent, 4)) {
    if (r.pct < 85 || feeling !== 'usual' || highLoad(loads, r.exerciseId)) continue;
    offer(61 + (r.pct - 85) / 2, { kind: 'pr-close', headline: `${r.exerciseName} · Near your best`,
      detail: `Your best estimated 1RM in 21 days is ${r.pct}% of your all-time estimate.`,
      pct: r.pct, cta: 'Compare sessions', action: { type: 'view-exercise', exerciseId: r.exerciseId, exerciseName: r.exerciseName } });
  }
  const result: NextMove[] = [];
  const shown = new Set<string>();
  for (const { move } of ranked.sort((a,b) => b.score - a.score)) {
    const id = move.action.type === 'view-exercise' ? move.action.exerciseId : undefined;
    if (result.some(m => m.kind === move.kind) || (id && shown.has(id))) continue;
    if (id) shown.add(id);
    result.push(move);
    if (result.length === 4) break;
  }
  return result.length ? result : [{
    kind: 'volume-balance', headline: 'Review your last session',
    detail: 'Check your working sets and effort before choosing your next target.',
    cta: 'View Progress', action: { type: 'view-progress' },
  }];
}

/** Returns the top recommendation (backwards-compatible single-item wrapper). */
export function nextMove(
  workouts: Workout[],
  plans: WorkoutPlan[],
  todayPlanId?: string,
  unit: WeightUnit = 'kg',
): NextMove | null {
  const moves = nextMoves(workouts, plans, todayPlanId, unit);
  return moves.length > 0 ? moves[0] : null;
}

// ---------------------------------------------------------------------------
// PR Radar
// ---------------------------------------------------------------------------

export interface RadarItem {
  exerciseId: string;
  exerciseName: string;
  /** 0-100: how close recent best is to all-time best */
  pct: number;
  currentBest: number;
  allTimeBest: number;
}

export function prRadar(workouts: Workout[], limit = 4): RadarItem[] {
  const recent = workoutsInLastDays(workouts, 21);
  const items: RadarItem[] = [];
  const seen = new Set<string>();
  for (const w of recent) {
    for (const we of w.exercises) {
      if (seen.has(we.exerciseId) || !we.sets.some(workingSet)) continue;
      seen.add(we.exerciseId);
      const best = bestForExercise(workouts, we.exerciseId);
      const recentBest = bestForExercise(recent, we.exerciseId);
      if (!best || !recentBest || best.maxE1rm.e1rm <= 0) continue;
      const pct = Math.round((recentBest.maxE1rm.e1rm / best.maxE1rm.e1rm) * 100);
      if (pct < 100) {
        items.push({
          exerciseId: we.exerciseId,
          exerciseName: EXERCISE_MAP[we.exerciseId]?.name ?? we.exerciseId,
          pct,
          currentBest: recentBest.maxE1rm.e1rm,
          allTimeBest: best.maxE1rm.e1rm,
        });
      }
    }
  }
  return items.sort((a, b) => b.pct - a.pct).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Auto-generated insights
// ---------------------------------------------------------------------------

export interface Insight {
  icon: string;
  title: string;
  body: string;
  tone: 'up' | 'down' | 'flat';
}

export function generateInsights(workouts: Workout[], unit: 'kg' | 'lbs' = 'kg'): Insight[] {
  const insights: Insight[] = [];
  const recent = workoutsInLastDays(workouts, 42); // 6 weeks
  const prev = workoutsInLastDays(workouts, 84).filter(w => workoutDayAge(w) >= 42);
  const currentGroups = volumeByMuscle(recent);
  const priorGroups = volumeByMuscle(prev);

  const pushing = currentGroups.filter((v) => ['Chest', 'Shoulders', 'Triceps'].includes(v.muscle)).reduce((s, v) => s + v.volume, 0);
  const pulling = currentGroups.filter((v) => ['Back', 'Biceps'].includes(v.muscle)).reduce((s, v) => s + v.volume, 0);
  const prevPushing = priorGroups.filter((v) => ['Chest', 'Shoulders', 'Triceps'].includes(v.muscle)).reduce((s, v) => s + v.volume, 0);
  const prevPulling = priorGroups.filter((v) => ['Back', 'Biceps'].includes(v.muscle)).reduce((s, v) => s + v.volume, 0);

  if (prevPulling > 0 && prevPushing > 0) {
    const pushGrowth = (pushing - prevPushing) / prevPushing;
    const pullGrowth = (pulling - prevPulling) / prevPulling;
    if (pullGrowth > pushGrowth + 0.05) {
      insights.push({
        icon: 'arrow-up-circle',
        title: 'Pull ahead',
        body: 'Your pulling volume has grown faster than your pushing volume over the last 6 weeks.',
        tone: 'up',
      });
    } else if (pushGrowth > pullGrowth + 0.05) {
      insights.push({
        icon: 'arrow-up-circle',
        title: 'Push ahead',
        body: 'Your pushing volume has outpaced pulling over the last 6 weeks - keep the back work coming.',
        tone: 'up',
      });
    }
  }

  const legVol = (list: Workout[]) =>
    volumeByMuscle(list)
      .filter((v) => v.muscle === 'Quads' || v.muscle === 'Hamstrings')
      .reduce((s, v) => s + v.volume, 0);
  const legsNow = legVol(recent);
  const legsPrev = legVol(prev);
  if (legsPrev > 0 && legsNow < legsPrev * 0.82) {
    insights.push({
      icon: 'alert-circle',
      title: 'Legs dropping',
      body: `Your leg volume has dropped ${Math.round((1 - legsNow / legsPrev) * 100)}% compared with the previous six weeks.`,
      tone: 'down',
    });
  }

  const avgDur = (list: Workout[]) => (list.length ? list.reduce((s, w) => s + workoutStats(w).durationMin, 0) / list.length : 0);
  const avgVol = (list: Workout[]) => (list.length ? list.reduce((s, w) => s + workoutStats(w).volumeKg, 0) / list.length : 0);
  const durNow = avgDur(recent);
  const durPrev = avgDur(prev);
  const volNow = avgVol(recent);
  const volPrev = avgVol(prev);
  if (durPrev > 0 && volPrev > 0 && Math.abs(durNow - durPrev) < 4 && volNow > volPrev * 1.05) {
    insights.push({
      icon: 'trending-up',
      title: 'Efficient gains',
      body: 'Your average workout duration has stayed stable while total volume increased - great density.',
      tone: 'up',
    });
  }

  const bestMuscle = currentGroups[0];
  if (bestMuscle) {
    const vol = unit === 'lbs' ? Math.round(kgToLbs(bestMuscle.volume)) : bestMuscle.volume;
    insights.push({
      icon: 'flame',
      title: 'Highest credited load',
      body: `${bestMuscle.muscle} leads your training with ${vol.toLocaleString()} ${unit} of credited load in six weeks.`,
      tone: 'up',
    });
  }

  const freq = sessionsPerWeek(workouts);
  insights.push({
    icon: 'calendar',
    title: 'Training frequency',
    body: `You average ${freq} sessions per week over the last four weeks.`,
    tone: freq >= 3 ? 'up' : 'flat',
  });

  if (insights.length < 3) {
    insights.push({
      icon: 'bulb',
      title: 'Consistency is king',
      body: `Your consistency score is ${consistencyPct(workouts, 28)}% over the last 28 days. Keep showing up.`,
      tone: 'flat',
    });
  }
  return insights.slice(0, 4);
}

// ---------------------------------------------------------------------------
// Leaderboard progress score (balanced - not bodyweight)
// ---------------------------------------------------------------------------

export interface LeaderboardInput {
  workoutsThisWeek: number;
  prsThisMonth: number;
  streak: number;
  volumeKg: number;
  consistency: number;
  goalCompletion: number;
}

/**
 * Balanced 0-100 score. Point budget (max 100):
 *   workouts this week  40 (showing up)
 *   PRs this month      16 (improvement)
 *   streak               12 (consistency)
 *   consistency %        16 (consistency)
 *   volume               8  (a real but capped contribution - raw load must
 *                            never dominate the score)
 *   goal adherence       8
 *
 * Deliberately rewards consistency and improvement over absolute strength or
 * body weight: volume is capped at 8 points, and it only counts when the rest
 * of the training behaviour is already there.
 */
export function progressScore(i: LeaderboardInput): number {
  const s =
    Math.min(i.workoutsThisWeek * 14, 40) +
    Math.min(i.prsThisMonth * 8, 16) +
    Math.min(i.streak * 4, 12) +
    Math.min(i.volumeKg / 4000, 8) +
    Math.min(i.consistency * 0.16, 16) +
    Math.min(i.goalCompletion * 8, 8);
  return Math.max(0, Math.min(100, Math.round(s)));
}

/**
 * Determines whether an exercise involves weights (barbell, dumbbell, cable, machine, etc.)
 * vs bodyweight / cardio where only reps or time/distance are tracked.
 */
export function exerciseInvolvesWeights(exerciseId: string): boolean {
  const ex = resolveExercise(exerciseId) ?? EXERCISE_MAP[exerciseId];
  if (!ex) return true;
  return ex.equipment !== 'Bodyweight' && ex.movement !== 'Cardio' && ex.equipment !== 'Cardio';
}

/**
 * The most recent completed set for an exercise (for 'last time' hints).
 * - Matches the set at the specified setIndex (or array position) if available.
 * - If setIndex exceeds the number of sets completed in that session, falls back
 *   to the last completed set from that same session so all sets of the exercise stay populated and even.
 * - Ensures weighted exercises always carry a positive weightKg, while bodyweight/cardio keep weightKg = null.
 */
export function previousSet(
  workouts: Workout[],
  exerciseId: string,
  setIndex: number,
  excludeWorkoutId?: string,
  experience: 'Beginner' | 'Intermediate' | 'Advanced' = 'Beginner',
): { weightKg: number | null; reps: number | null; date: string } | null {
  const resolved = resolveExercise(exerciseId);
  const canonicalId = resolved?.id ?? exerciseId;
  const isWeighted = exerciseInvolvesWeights(exerciseId);

  const sorted = [...workouts].sort((a, b) => safeTs(b) - safeTs(a));
  for (const w of sorted) {
    if (excludeWorkoutId && w.id === excludeWorkoutId) continue;
    const we = w.exercises.find((x) => {
      if (x.exerciseId === exerciseId || x.exerciseId === canonicalId) return true;
      const xResolved = resolveExercise(x.exerciseId);
      return xResolved?.id === canonicalId;
    });
    if (!we) continue;
    const completedSets = we.sets.filter(workingSet);
    if (completedSets.length === 0) continue;

    // 1. Match by setIndex or array position
    let matched = completedSets.find((st) => st.setIndex === setIndex) ?? completedSets[setIndex - 1];

    // 2. If no completed set at this index, fall back to the last completed set from this same session
    // so that all sets of the exercise stay populated and even!
    if (!matched || !matched.completed) {
      matched = completedSets[completedSets.length - 1];
    }

    if (matched) {
      let weightKg = matched.weightKg;

      if (isWeighted) {
        if (weightKg == null || weightKg <= 0) {
          const withWeight = completedSets.find((st) => st.weightKg != null && st.weightKg > 0);
          if (withWeight) {
            weightKg = withWeight.weightKg;
          } else {
            const defWeight = getDefaultSetValues(canonicalId, setIndex, experience).weightKg;
            weightKg = defWeight > 0 ? defWeight : 10;
          }
        }
      } else {
        weightKg = null;
      }

      const withReps = completedSets.find((st) => st.reps != null && st.reps > 0);
      const reps = matched.reps != null && matched.reps > 0 ? matched.reps : (withReps?.reps ?? getDefaultSetValues(canonicalId, setIndex, experience).reps);

      return { weightKg, reps, date: w.startTime };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

export function workoutAgeInDays(w: Workout): number {
  return Math.max(0, workoutDayAge(w));
}

export function formatCompact(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.round(n)}`;
}

// ---------------------------------------------------------------------------
// Smart Next-Workout Engine & Progression Recommendations
// ---------------------------------------------------------------------------

export type SmartTodayPlanState =
  | 'IN_PROGRESS'
  | 'NO_PLANS'
  | 'COMPLETED_TODAY'
  | 'READY_TO_START';

export interface SmartTodayPlanResult {
  state: SmartTodayPlanState;
  plan?: WorkoutPlan;
  completedWorkout?: Workout;
  nextUpPlan?: WorkoutPlan;
  prevEquivalent?: Workout | null;
  activeWorkout?: Workout | null;
  isLongLayoff?: boolean;
}

/**
 * Calculates a 0.0 - 1.0 similarity score between a completed workout and a plan template.
 * Tier 1: Exact title match (score: 1.0)
 * Tier 2: Exercise ID Jaccard overlap (score: 0.6 * jaccard + 0.4 * muscle_sim)
 * Tier 3: Muscle & Movement pattern vector similarity
 */
export function calculatePlanSimilarity(
  workout: Pick<Workout, 'title' | 'exercises'>,
  plan: WorkoutPlan,
): number {
  const wTitle = (workout.title ?? '').trim().toLowerCase();
  const pTitle = (plan.title ?? '').trim().toLowerCase();

  // Tier 1: Exact title match
  if (wTitle && pTitle && wTitle === pTitle) {
    return 1.0;
  }

  // Tier 2: Exercise ID Overlap (Jaccard similarity)
  const workoutExIds = new Set(workout.exercises.map((e) => e.exerciseId));
  const planExIds = new Set(plan.exercises.map((e) => e.exerciseId));

  let sharedCount = 0;
  for (const id of workoutExIds) {
    if (planExIds.has(id)) sharedCount += 1;
  }

  const unionSize = new Set([...workoutExIds, ...planExIds]).size;
  const jaccard = unionSize > 0 ? sharedCount / unionSize : 0;

  if (jaccard >= 0.5) {
    return 0.8 + jaccard * 0.2;
  }

  // Tier 3: Muscle Group & Movement Pattern Vector Similarity
  const workoutMuscles = new Set<string>();
  const workoutMovements = new Set<string>();
  for (const we of workout.exercises) {
    const ex = EXERCISE_MAP[we.exerciseId];
    if (ex) {
      workoutMuscles.add(ex.muscleGroup);
      workoutMovements.add(ex.movement);
    }
  }

  const planMuscles = new Set(plan.muscles);
  const planMovements = new Set<string>();
  for (const pe of plan.exercises) {
    const ex = EXERCISE_MAP[pe.exerciseId];
    if (ex) {
      planMovements.add(ex.movement);
    }
  }

  let sharedMuscles = 0;
  for (const m of workoutMuscles) {
    if (planMuscles.has(m)) sharedMuscles += 1;
  }
  const muscleSim =
    workoutMuscles.size > 0 && planMuscles.size > 0
      ? sharedMuscles / Math.max(workoutMuscles.size, planMuscles.size)
      : 0;

  let sharedMovements = 0;
  for (const mov of workoutMovements) {
    if (planMovements.has(mov)) sharedMovements += 1;
  }
  const movementSim =
    workoutMovements.size > 0 && planMovements.size > 0
      ? sharedMovements / Math.max(workoutMovements.size, planMovements.size)
      : 0;

  return jaccard * 0.4 + muscleSim * 0.4 + movementSim * 0.2;
}

/**
 * Finds the index of the plan in `plans` that best matches the given completed workout.
 * Returns -1 if no plan matches with at least 0.25 confidence.
 */
export function matchWorkoutToPlanIndex(
  workout: Pick<Workout, 'title' | 'exercises'>,
  plans: WorkoutPlan[],
): number {
  if (!plans || plans.length === 0) return -1;

  let bestIndex = -1;
  let bestScore = 0.25; // minimum threshold

  for (let i = 0; i < plans.length; i += 1) {
    const score = calculatePlanSimilarity(workout, plans[i]);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  return bestIndex;
}

/**
 * Intelligent next-workout recommendation engine.
 */
export function getSmartTodayPlan(
  workouts: Workout[],
  plans: WorkoutPlan[],
  activeWorkout?: Workout | null,
  manualSelectedPlanId?: string | null,
): SmartTodayPlanResult {
  // 1. If an active workout is in progress, prioritize resuming it
  if (activeWorkout) {
    return {
      state: 'IN_PROGRESS',
      activeWorkout,
    };
  }

  // 2. If user has no plans, prompt template chooser
  if (!plans || plans.length === 0) {
    return { state: 'NO_PLANS' };
  }

  // Sort workouts newest first
  const sortedWorkouts = [...workouts].sort(
    (a, b) => safeTs(b) - safeTs(a),
  );

  // 3. Check if user already completed a workout today (since local midnight)
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const workoutDoneToday = sortedWorkouts.find(
    (w) => workoutDayAge(w, todayStart) === 0,
  );

  const lastCompleted = sortedWorkouts[0];
  const daysSinceLast = lastCompleted
    ? workoutDayAge(lastCompleted)
    : 999;
  const isLongLayoff = daysSinceLast > 14 && !!lastCompleted;

  // Determine the next plan index
  let recommendedIndex = 0;

  if (manualSelectedPlanId) {
    const manualIdx = plans.findIndex((p) => p.id === manualSelectedPlanId);
    if (manualIdx !== -1) {
      recommendedIndex = manualIdx;
    }
  } else if (!isLongLayoff && lastCompleted) {
    const matchedIdx = matchWorkoutToPlanIndex(lastCompleted, plans);
    if (matchedIdx !== -1) {
      recommendedIndex = (matchedIdx + 1) % plans.length;
    }
  }

  const selectedPlan = plans[recommendedIndex] ?? plans[0];
  const prevEquivalent =
    sortedWorkouts.find((w) => w.title === selectedPlan.title) ?? null;

  if (workoutDoneToday && !manualSelectedPlanId) {
    return {
      state: 'COMPLETED_TODAY',
      completedWorkout: workoutDoneToday,
      nextUpPlan: selectedPlan,
      prevEquivalent,
    };
  }

  return {
    state: 'READY_TO_START',
    plan: selectedPlan,
    prevEquivalent,
    isLongLayoff,
  };
}

export interface RecommendedRest {
  seconds: number;
  label: string;
  intensityTier: 'CNS Heavy' | 'Compound' | 'Isolation' | 'Accessory';
}

/**
 * Calculates adaptive rest period based on neurological and muscular fatigue demand.
 * 1. Heavy Central Nervous System (CNS) Barbell Compounds: 120s
 * 2. Moderate Compound Movements (DBs, Cables, Pull-Ups, Dips, Lunges): 90s
 * 3. Standard Isolation Movements (Curls, Pushdowns, Raises, Extensions): 60s
 * 4. Core & Bodyweight Accessories (Planks, Crunches, Calves): 45s
 */
export function getRecommendedRestSeconds(exerciseId: string): RecommendedRest {
  const ex = EXERCISE_MAP[exerciseId];
  if (!ex) {
    return { seconds: 90, label: 'Standard Rest', intensityTier: 'Compound' };
  }

  // 1. Heavy CNS Barbell Compounds
  const heavyCnsSlugs = [
    'deadlift',
    'barbell-deadlift-sumo',
    'squat',
    'front-squat',
    'bench-press',
    'barbell-row',
    'overhead-press',
    'clean-and-jerk',
    'snatch',
    'leg-press',
    't-bar-row',
  ];
  if (heavyCnsSlugs.includes(ex.id) || (ex.type === 'Compound' && ex.equipment === 'Barbell')) {
    return { seconds: 120, label: 'Heavy CNS Recovery (120s)', intensityTier: 'CNS Heavy' };
  }

  // 2. Moderate Compounds
  if (
    ex.type === 'Compound' ||
    [
      'dumbbell-incline-press',
      'dumbbell-bench-press',
      'pull-up',
      'chin-up',
      'lat-pulldown',
      'seated-cable-row',
      'dumbbell-lunge',
      'dumbbell-bulgarian-split-squat',
      'dips',
      'machine-chest-press',
      'machine-row',
    ].includes(ex.id)
  ) {
    return { seconds: 90, label: 'Muscular Recovery (90s)', intensityTier: 'Compound' };
  }

  // 3. Core, Calves & Light Accessories
  if (
    ex.muscleGroup === 'Core' ||
    ex.muscleGroup === 'Calves' ||
    ex.movement === 'Cardio' ||
    (ex.equipment === 'Bodyweight' && ex.type === 'Isolation')
  ) {
    return { seconds: 45, label: 'Fast Turnover (45s)', intensityTier: 'Accessory' };
  }

  // 4. Standard Isolation
  return { seconds: 60, label: 'Hypertrophy Rest (60s)', intensityTier: 'Isolation' };
}

/**
 * Computes intelligent, lenient starting weight and rep defaults for an exercise
 * based on user experience level ('Beginner' | 'Intermediate' | 'Advanced'),
 * equipment, movement mechanics, and target rep specifications.
 */
export function getDefaultSetValues(
  exerciseId: string,
  setIndex: number = 1,
  experience: 'Beginner' | 'Intermediate' | 'Advanced' = 'Beginner',
  targetRepsSpec?: string,
  isWarmup: boolean = false
): { weightKg: number; reps: number } {
  const ex = resolveExercise(exerciseId) ?? EXERCISE_MAP[exerciseId];

  // 1. Determine Reps
  let reps = 10;
  if (targetRepsSpec) {
    const numMatch = targetRepsSpec.match(/^(\d+)$/);
    const rangeMatch = targetRepsSpec.match(/(\d+)\s*[-–]\s*(\d+)/);
    if (numMatch) {
      reps = parseInt(numMatch[1], 10);
    } else if (rangeMatch) {
      const low = parseInt(rangeMatch[1], 10);
      const high = parseInt(rangeMatch[2], 10);
      reps = experience === 'Advanced' ? high : experience === 'Intermediate' ? Math.round((low + high) / 2) : low;
    }
  } else if (ex?.repRange) {
    const rangeMatch = ex.repRange.match(/(\d+)\s*[-–]\s*(\d+)/);
    if (rangeMatch) {
      const low = parseInt(rangeMatch[1], 10);
      const high = parseInt(rangeMatch[2], 10);
      reps = experience === 'Advanced' ? high : experience === 'Intermediate' ? Math.round((low + high) / 2) : low;
    }
  }

  // 2. Determine Weight (Kg)
  let weightKg = 10;

  if (ex && (ex.equipment === 'Bodyweight' || ex.movement === 'Cardio' || ex.equipment === 'Cardio')) {
    weightKg = 0;
    if (['pull-up', 'chin-up', 'dips'].includes(exerciseId)) {
      reps = experience === 'Advanced' ? 10 : experience === 'Intermediate' ? 6 : 3;
    }
  } else if (!ex) {
    weightKg = 10;
  } else if (ex.equipment === 'Barbell') {
    // Lower body heavy compounds
    if (
      ['deadlift', 'barbell-deadlift', 'romanian-deadlift', 'sumo-deadlift', 'hip-thrust'].includes(exerciseId)
    ) {
      weightKg = experience === 'Advanced' ? 60 : experience === 'Intermediate' ? 45 : 30;
    } else if (['squat', 'barbell-squat', 'front-squat'].includes(exerciseId) || ex.muscleGroup === 'Quads' || ex.muscleGroup === 'Hamstrings' || ex.muscleGroup === 'Glutes') {
      weightKg = experience === 'Advanced' ? 60 : experience === 'Intermediate' ? 40 : 20;
    } else if (['overhead-press', 'military-press'].includes(exerciseId) || ex.muscleGroup === 'Shoulders') {
      weightKg = experience === 'Advanced' ? 35 : experience === 'Intermediate' ? 25 : 15;
    } else if (['bench-press', 'incline-bench-press', 'barbell-row', 'pendlay-row'].includes(exerciseId) || ex.type === 'Compound') {
      weightKg = experience === 'Advanced' ? 50 : experience === 'Intermediate' ? 35 : 20;
    } else {
      // Barbell isolation (curls, extensions, shrugs)
      weightKg = experience === 'Advanced' ? 25 : experience === 'Intermediate' ? 20 : 15;
    }
  } else if (ex.equipment === 'Dumbbell') {
    if (
      ex.type === 'Compound' ||
      [
        'dumbbell-bench-press',
        'incline-dumbbell-press',
        'dumbbell-shoulder-press',
        'dumbbell-row',
        'dumbbell-squat',
        'dumbbell-lunge',
        'dumbbell-bulgarian-split-squat',
      ].includes(exerciseId)
    ) {
      weightKg = experience === 'Advanced' ? 18 : experience === 'Intermediate' ? 12 : 8;
    } else if (['lateral-raise', 'dumbbell-lateral-raise', 'rear-delt-fly', 'dumbbell-fly'].includes(exerciseId) || ex.muscleGroup === 'Shoulders') {
      weightKg = experience === 'Advanced' ? 8 : experience === 'Intermediate' ? 5 : 3;
    } else {
      // Dumbbell arm isolation (curls, extensions)
      weightKg = experience === 'Advanced' ? 12 : experience === 'Intermediate' ? 8 : 5;
    }
  } else if (ex.equipment === 'Cable') {
    if (['lat-pulldown', 'seated-cable-row', 'cable-row'].includes(exerciseId) || ex.type === 'Compound') {
      weightKg = experience === 'Advanced' ? 45 : experience === 'Intermediate' ? 30 : 20;
    } else {
      // Cable isolation (pushdown, curl, cable lateral, face pull)
      weightKg = experience === 'Advanced' ? 20 : experience === 'Intermediate' ? 12.5 : 7.5;
    }
  } else if (ex.equipment === 'Machine') {
    if (['leg-press', 'hack-squat'].includes(exerciseId)) {
      weightKg = experience === 'Advanced' ? 80 : experience === 'Intermediate' ? 50 : 30;
    } else if (ex.type === 'Compound' || ['machine-chest-press', 'machine-shoulder-press', 'machine-row'].includes(exerciseId)) {
      weightKg = experience === 'Advanced' ? 45 : experience === 'Intermediate' ? 30 : 15;
    } else {
      // Machine isolation (leg extension, leg curl, calf raise, pec deck)
      weightKg = experience === 'Advanced' ? 35 : experience === 'Intermediate' ? 20 : 12.5;
    }
  } else if (ex.equipment === 'Plate' || ex.equipment === 'Band') {
    weightKg = experience === 'Advanced' ? 15 : experience === 'Intermediate' ? 10 : 5;
  }

  if (isWarmup && weightKg > 0) {
    weightKg = Math.max(ex?.equipment === 'Barbell' ? 20 : 2.5, Math.round((weightKg * 0.5) / 2.5) * 2.5);
  }

  // Snap the default load to the smallest common plate increment (2.5 kg) so
  // every suggested weight is loadable (e.g. 8 kg -> 7.5 kg, 12 kg -> 12.5 kg).
  if (weightKg > 0) {
    weightKg = Math.round(weightKg / 2.5) * 2.5;
  }

  return { weightKg, reps: Math.max(1, reps) };
}


