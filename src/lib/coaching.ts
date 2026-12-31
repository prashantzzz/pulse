import { resolveExercise } from '../data/exercises';
import type { Equipment, ExerciseSet, MuscleGroup, Workout } from '../types';
import type { NextMoveKind } from './stats';
import { kgToLbs, lbsToKg, type WeightUnit } from './units';

export type Readiness = 'usual' | 'tired' | 'sore';
type Vote = { value: number; at: number };
export type Coaching = {
  feedback?: Partial<Record<NextMoveKind, Vote>>;
  incrementsKg?: Record<string, number>;
  checkIn?: { feeling: Readiness; at: number };
};

const HOUR = 3600000;

export function preference(coach: Coaching, kind: NextMoveKind, now: number) {
  const vote = coach.feedback?.[kind];
  if (!vote || kind === 'recovery' || kind === 'starter') return 0;
  return vote.value * 2 ** (-Math.max(0, now - vote.at) / (30 * 24 * HOUR));
}

export function learn(coach: Coaching, kind: NextMoveKind, direction: 1 | -1, at = Date.now()): Coaching {
  const value = Math.max(-24, Math.min(24, preference(coach, kind, at) + direction * 8));
  return { ...coach, feedback: { ...coach.feedback, [kind]: { value, at } } };
}

// Increments are per logged load (total bar weight or one dumbbell).
const increments: Partial<Record<Equipment, [number, number]>> = {
  Barbell: [2.5, 5], Dumbbell: [1, 2.5], Cable: [2.5, 5],
  Machine: [5, 10], Kettlebell: [4, 5], Plate: [1.25, 2.5],
  Bodyweight: [1.25, 2.5],
};

export function loadStep(id: string, unit: WeightUnit, coach: Coaching = {}) {
  const custom = coach.incrementsKg?.[id];
  if (custom && custom > 0) return unit === 'lbs' ? kgToLbs(custom) : custom;
  const equipment = resolveExercise(id)?.equipment;
  return equipment ? increments[equipment]?.[unit === 'lbs' ? 1 : 0] : undefined;
}

export function setIncrement(coach: Coaching, id: string, unit: WeightUnit, value?: number): Coaching {
  const incrementsKg = { ...coach.incrementsKg };
  if (value == null) delete incrementsKg[id];
  else if (Number.isFinite(value) && value > 0 && value <= 100) {
    incrementsKg[id] = unit === 'lbs' ? lbsToKg(value) : value;
  }
  return { ...coach, incrementsKg };
}

export function readiness(coach: Coaching, now: number): Readiness {
  const entry = coach.checkIn;
  return entry && entry.at <= now && now - entry.at < 24 * HOUR ? entry.feeling : 'usual';
}

export type LoadEstimate = { pressure: number; credits: number; effortKnown: boolean; usualWeekly?: number };

// A ranking heuristic, not a physiological measurement. Recent hard sets contribute
// more, secondary muscles receive half credit, and old work decays continuously.
export function recoveryLoad(workouts: Workout[], now: number) {
  const result = new Map<MuscleGroup, LoadEstimate>();
  const baseline = new Map<MuscleGroup, { credits: number; weeks: Set<number> }>();
  for (const w of workouts) {
    const hours = (now - (Date.parse(w.endTime) || Date.parse(w.startTime))) / HOUR;
    if (!Number.isFinite(hours) || hours < 0 || hours > 840) continue;
    for (const we of w.exercises) {
      const ex = resolveExercise(we.exerciseId);
      if (!ex) continue;
      for (const s of we.sets) {
        if (!s.completed || s.setType === 'warmup' || s.setType === 'cooldown') continue;
        const effort = s.rpe ?? (s.setType === 'failure' ? 10 : 7);
        const hard = effort >= 9;
        const dose = ex.movement === 'Cardio' && s.durationSec
          ? Math.min(8, Math.max(0.25, s.durationSec / 600)) : 1;
        const load = dose * (hard ? 1.5 : effort <= 6 ? 0.65 : 1) * 2 ** (-hours / (hard ? 36 : 24));
        for (const group of new Set([ex.muscleGroup, ...ex.secondaryMuscles])) {
          const credit = group === ex.muscleGroup ? 1 : 0.5;
          if (hours > 168) {
            const previous = baseline.get(group) ?? { credits: 0, weeks: new Set<number>() };
            previous.credits += credit;
            previous.weeks.add(Math.ceil(hours / 168));
            baseline.set(group, previous);
            continue;
          }
          const entry = result.get(group) ?? { pressure: 0, credits: 0, effortKnown: false };
          entry.pressure += load * credit;
          entry.credits += credit;
          entry.effortKnown ||= s.rpe != null;
          result.set(group, entry);
        }
      }
    }
  }
  // Compare seven days with the preceding four weeks only after three
  // distinct training weeks. Limit the effect of interrupted or unusually busy weeks.
  for (const [group, entry] of result) {
    const previous = baseline.get(group);
    if (!previous || previous.weeks.size < 3) continue;
    entry.usualWeekly = previous.credits / 4;
    const ratio = entry.credits / entry.usualWeekly;
    entry.pressure *= Math.max(0.85, Math.min(1.35, Math.sqrt(ratio)));
  }
  return result;
}

export function highLoad(loads: Map<MuscleGroup, LoadEstimate>, exerciseId: string) {
  const ex = resolveExercise(exerciseId);
  return !!ex && [ex.muscleGroup, ...ex.secondaryMuscles].some(m => (loads.get(m)?.pressure ?? 0) >= 4);
}

export function cardioExercise(id: string) {
  return resolveExercise(id)?.movement === 'Cardio';
}

type CardioValues = Pick<ExerciseSet, 'distanceKm' | 'durationSec' | 'reps'>;
export function hasCardioData(s: CardioValues) {
  return (s.distanceKm ?? 0) > 0 || (s.durationSec ?? 0) > 0 || (s.reps ?? 0) > 0;
}
export function cardioSummary(s: CardioValues) {
  const seconds = Math.round(s.durationSec ?? 0);
  return [
    s.distanceKm ? `${s.distanceKm} km` : '',
    seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2,'0')}` : '',
    s.reps ? `${s.reps} reps` : '',
  ].filter(Boolean).join(' · ') || 'Log cardio';
}

export function parseCardio(km: string, minutes: string, seconds: string, reps: string) {
  const distance = km.trim().replace(',', '.');
  if ((distance && !/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(distance)) ||
    ![minutes, seconds, reps].every(x => /^\d*$/.test(x))) return null;
  const duration = Number(minutes) * 60 + Number(seconds);
  if (Number(seconds) >= 60 || duration > 86400 || Number(distance) > 100000 || Number(reps) > 9999) return null;
  return { distanceKm: Number(distance) || null, durationSec: duration || null, reps: Number(reps) || null };
}
