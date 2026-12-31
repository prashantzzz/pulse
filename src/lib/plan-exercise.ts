import { EXERCISE_MAP } from '../data/exercises';

export function newPlanExercise(exerciseId: string, def?: { reps: number; weightKg: number }) {
  if (EXERCISE_MAP[exerciseId]?.movement === 'Cardio') {
    return { exerciseId, sets: 1, targetReps: '20-30 min', targetWeightKg: null };
  }
  return {
    exerciseId,
    sets: 3,
    targetReps: def?.reps != null ? String(def.reps) : '8-12',
    targetWeightKg: def?.weightKg ?? null,
  };
}
