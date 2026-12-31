import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';
import { cardioSummary, highLoad, learn, loadStep, parseCardio, preference, readiness, recoveryLoad, setIncrement } from '../coaching';
import { parseWorkoutsCsv, workoutsToCsv } from '../csv';
import { cardioProgression, nextMoves, progressionTarget, workoutStats } from '../stats';
import { usePulse } from '../../store/useStore';
import type { ExerciseSet, Workout, WorkoutPlan } from '../../types';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);

const hour = 3600000;
const now = new Date(2026, 5, 12, 12).getTime();
function fixture(hours = 48, count = 3, patch: Partial<ExerciseSet> = {}): Workout {
  const date = new Date(now - hours * hour).toISOString();
  return {
    id: String(hours), title: 'Bench', source: 'user', description: '', startTime: date, endTime: date,
    exercises: [{
      id: 'e1', exerciseId: 'bench-press', notes: null, order: 1, plannedSets: count, targetReps: '8-12',
      sets: Array.from({ length: count }, (_,i) => ({
        id: String(i), setType: 'working', setIndex: i + 1, completed: true, completedAt: date,
        weightKg: 80, reps: 12, durationSec: null, distanceKm: null, rpe: 7, notes: null, supersetId: null, ...patch,
      })),
    }],
  };
}

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(now);
  usePulse.setState({ coaching: {}, plans: [], workouts: [], activeWorkout: null, exerciseDefaults: {} });
});
afterEach(() => { jest.useRealTimers(); });

describe('local recommendation learning', () => {
  it('changes priorities, caps repeated votes, and decays after a month', () => {
    const history = [fixture()];
    const plans: WorkoutPlan[] = [{ id: 'legs', title: 'Legs', muscles: ['Quads'], exercises: [], emoji: '' }];
    const before = JSON.stringify(history);
    let coach = learn({}, 'untrained', -1);
    expect(nextMoves(history, plans)[0].kind).toBe('untrained');
    expect(nextMoves(history, plans, undefined, 'kg', null, coach)[0].kind).toBe('overload');
    for (let i = 0; i < 20; i++) coach = learn(coach, 'overload', 1);
    expect(preference(coach, 'overload', now)).toBe(24);
    expect(preference(coach, 'overload', now + 720 * hour)).toBe(12);
    expect(JSON.stringify(history)).toBe(before);
  });

  it('persists only local settings, restores them, and clears them on account switch', async () => {
    const store = usePulse.getState();
    store.updateCoaching(c => setIncrement(learn(c, 'overload', 1), 'bench-press', 'kg', 1.25));
    const saved = await mockAsyncStorage.getItem('nextrep-store-v1');
    expect(JSON.parse(saved!).state.coaching.feedback.overload.value).toBe(8);
    usePulse.setState({ coaching: {} });
    await mockAsyncStorage.setItem('nextrep-store-v1', saved!);
    await usePulse.persist.rehydrate();
    expect(usePulse.getState().coaching.incrementsKg?.['bench-press']).toBe(1.25);
    usePulse.getState().clearSessionCache();
    expect(usePulse.getState().coaching).toEqual({});
  });

  it('hydrates the previous store format without migrating or rewriting workout history', async () => {
    const workouts = [fixture()];
    await mockAsyncStorage.setItem('nextrep-store-v1', JSON.stringify({ state: { workouts }, version: 0 }));
    await usePulse.persist.rehydrate();
    expect(usePulse.getState().workouts).toEqual(workouts);
    expect(usePulse.getState().coaching).toEqual({});
  });
});

describe('equipment and recovery constraints', () => {
  it('uses equipment defaults and an exercise-only override across units', () => {
    const lift = fixture().exercises[0];
    expect(loadStep('bench-press', 'kg')).toBe(2.5);
    expect(loadStep('leg-press', 'kg')).toBe(5);
    const custom = setIncrement({}, lift.exerciseId, 'kg', 1.25);
    expect(loadStep(lift.exerciseId, 'lbs', custom)).toBeCloseTo(2.756, 2);
    expect(progressionTarget(lift, 'kg', 'Intermediate', custom)?.next).toBe(81.25);
    expect(progressionTarget(lift, 'lbs', 'Intermediate', custom)?.next).toBe(81.25);
    expect(loadStep('squat', 'kg', custom)).toBe(2.5);
    expect(loadStep('bench-press', 'kg', setIncrement(custom, 'bench-press', 'kg'))).toBe(2.5);
    expect(progressionTarget({ ...lift, exerciseId: 'cycling' }, 'kg')).toBeNull();
  });

  it('weights direct, indirect, repeated, hard and old work differently', () => {
    const hard = fixture(24, 6, { rpe: 10 });
    const loads = recoveryLoad([hard], now);
    expect(highLoad(loads, 'bench-press')).toBe(true);
    const load = loads.get('Chest')!.pressure;
    expect(loads.get('Triceps')!.pressure).toBeCloseTo(load / 2);
    expect(recoveryLoad([fixture(24,6)],now).get('Chest')!.pressure).toBeLessThan(load);
    expect(recoveryLoad([hard],now + 48 * hour).get('Chest')!.pressure).toBeLessThan(load);
    expect(recoveryLoad([hard,fixture(36)],now).get('Chest')!.pressure).toBeGreaterThan(load);
    expect(recoveryLoad([fixture(3,4,{ setType: 'warmup' }),fixture(1,4,{ completed: false }),fixture(180)],now).size).toBe(0);
  });

  it('uses a personal baseline only with several distinct weeks of prior training', () => {
    const recent = fixture(24, 7);
    const sparse = [recent, fixture(190), fixture(200)];
    const baseline = [recent, ...[8,15,22,29].map(n => fixture(n * 24, 3))];
    const standard = recoveryLoad(sparse, now).get('Chest')!;
    const elevated = recoveryLoad(baseline, now).get('Chest')!;
    expect(standard.usualWeekly).toBeUndefined();
    expect(elevated.usualWeekly).toBe(3);
    expect(elevated.pressure).toBeGreaterThan(standard.pressure);
    expect(elevated.credits).toBe(7);
  });

  it('prioritizes a high workload over learned preferences and avoids a load increase', () => {
    const history = [fixture(16, 12, { rpe: 8 })];
    const moves = nextMoves(history, [], undefined, 'kg', null, learn({}, 'overload', 1));
    expect(moves[0].kind).toBe('recovery');
    expect(moves.find(m => m.kind === 'overload')).toBeUndefined();
  });

  it('honors a short-lived readiness check-in', () => {
    const coach = { checkIn: { feeling: 'sore' as const, at: now } };
    expect(nextMoves([fixture()], [], undefined, 'kg', null, coach).map(m => m.kind)).toEqual(['recovery']);
    expect(readiness(coach, now + 24 * hour)).toBe('usual');
  });
});

describe('cardio logging', () => {
  it('parses seconds, decimal km and optional counts without mixing units', () => {
    const values = parseCardio('2,375','12','03','')!;
    expect(values).toEqual({ distanceKm: 2.375, durationSec: 723, reps: null });
    expect(cardioSummary(values)).toBe('2.375 km · 12:03');
    expect(parseCardio('-1','0','0','')).toBeNull();
    expect(parseCardio('','2','60','')).toBeNull();
    expect(parseCardio('','2','0','-5')).toBeNull();
    expect(parseCardio('','1441','','')).toBeNull();
  });

  it('blocks empty intervals at every completion entry point and preserves cardio through CSV', () => {
    const state = usePulse.getState();
    const w = state.startWorkout('Ride', [{ exerciseId: 'cycling', sets: 1, targetReps: '10' }]);
    const s = w.exercises[0].sets[0];
    expect(s).toMatchObject({ setType: 'cardio', weightKg: null, reps: null });
    state.completeSet('cycling', s.id);
    state.patchSet('cycling', s.id, { completed: true });
    expect(state.completeNextSetAndStartRest()).toBeNull();
    expect(state.finishWorkout()).toBeNull();
    state.patchSet('cycling', s.id, { distanceKm: 5, durationSec: 725 });
    state.completeSet('cycling', s.id);
    const finished = state.finishWorkout()!;
    expect(workoutStats(finished)).toMatchObject({ volumeKg: 0, durationSec: 725, distanceKm: 5 });
    const buckets = cardioProgression([finished, fixture()], 'cycling', 7);
    expect(buckets[6]).toMatchObject({ km: 5, seconds: 725, reps: 0 });
    expect(buckets[0]).toMatchObject({ km: 0, seconds: 0, reps: 0 });
    expect(parseWorkoutsCsv(workoutsToCsv([finished])).workouts[0].exercises[0].sets[0])
      .toMatchObject({ completed: true, distanceKm: 5, durationSec: 725, setType: 'cardio' });
    expect(usePulse.getState().exerciseDefaults).toEqual({});
  });
});
