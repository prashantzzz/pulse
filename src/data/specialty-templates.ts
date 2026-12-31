import { EXERCISE_MAP } from './exercises';
import type { ProgramTemplate, TemplateDay } from './templates';

type Prescription = [exerciseId: string, sets: number, target: string];

function day(id: string, title: string, ...moves: Prescription[]): TemplateDay {
  const exercises = moves.map(([exerciseId, sets, targetReps]) => ({ exerciseId, sets, targetReps }));
  const muscles = [...new Set(exercises.map(e => EXERCISE_MAP[e.exerciseId].muscleGroup))];
  return { id, title, emoji: '🏋️', muscles, exercises };
}

export const SPECIALTY_TEMPLATES: ProgramTemplate[] = [
  {
    id: 'beginner-2day', title: 'Two-Day Express', experience: 'Beginner', daysPerWeek: 2,
    focus: 'Short sessions', durationLabel: '~25–30 min',
    description: 'For busy weeks or a return to lifting. Leave a day between sessions. Start with two comfortable sets of each movement.',
    days: [
      day('express-a', 'Express A', ['leg-press', 2, '8-12'], ['machine-press', 2, '8-12'],
        ['machine-row', 2, '8-12'], ['leg-curl', 2, '10-15']),
      day('express-b', 'Express B', ['goblet-squat', 2, '8-12'], ['dumbbell-bench-press', 2, '8-12'],
        ['lat-pulldown', 2, '8-12'], ['dumbbell-romanian-deadlift', 2, '8-12']),
    ],
  },
  {
    id: 'intermediate-2day', title: 'Two-Day Full Body', experience: 'Intermediate', daysPerWeek: 2,
    focus: 'Balanced', durationLabel: '~45–60 min',
    description: 'Two nonconsecutive lifting days for a busy schedule or a week that also includes sport. Alternate squat and hinge priorities.',
    days: [
      day('twice-a', 'Squat & Bench', ['squat', 3, '5-8'], ['bench-press', 3, '6-8'], ['machine-row', 3, '8-12'],
        ['leg-curl', 2, '10-15'], ['lateral-raise', 2, '12-15']),
      day('twice-b', 'Hinge & Pull', ['romanian-deadlift', 3, '6-10'], ['lat-pulldown', 3, '8-12'],
        ['incline-dumbbell-bench-press', 3, '8-12'], ['leg-press', 3, '10-12'], ['calf-raise', 2, '12-20']),
    ],
  },
  {
    id: 'advanced-2day', title: 'Barbell Essentials', experience: 'Advanced', daysPerWeek: 2,
    focus: 'Strength', durationLabel: '~55–70 min',
    description: 'Two full-body sessions using a rack, bar, plates and bench. Leave two or three days between sessions. Keep one or two reps in reserve on the heavy lifts.',
    days: [
      day('bar-a', 'Heavy Squat & Bench', ['squat', 4, '3-5'], ['bench-press', 4, '4-6'],
        ['barbell-row', 3, '6-10'], ['romanian-deadlift', 2, '6-8']),
      day('bar-b', 'Heavy Pull & Press', ['deadlift', 3, '3-5'], ['barbell-overhead-press', 3, '4-6'],
        ['front-squat', 3, '6-8'], ['close-grip-bench-press', 3, '6-8'], ['barbell-row', 3, '8-10']),
    ],
  },
  {
    id: 'machine-3day', title: 'Machines Only', experience: 'Beginner', daysPerWeek: 3,
    focus: 'Balanced', durationLabel: '~35–45 min',
    description: 'A full-body rotation without free weights. Leave a rest day between visits and note your seat and pad settings for repeatable sessions.',
    days: [
      day('machine-a', 'Machines A', ['leg-press', 3, '8-12'], ['machine-press', 3, '8-12'], ['machine-row', 3, '8-12'], ['leg-curl', 2, '10-15']),
      day('machine-b', 'Machines B', ['machine-row', 2, '10-15'], ['machine-shoulder-press', 2, '8-12'],
        ['leg-extension', 2, '10-15'], ['lying-leg-curl', 2, '10-15'], ['calf-raise', 2, '12-20']),
      day('machine-c', 'Machines C', ['leg-press', 3, '10-15'], ['machine-row', 3, '10-12'],
        ['machine-press', 3, '10-12'], ['leg-curl', 2, '10-15'], ['seated-calf-raise', 2, '12-20']),
    ],
  },
  {
    id: 'dumbbell-3day', title: 'Dumbbells & Bench', experience: 'Beginner', daysPerWeek: 3,
    focus: 'Muscle', durationLabel: '~35–45 min',
    description: 'Use dumbbells and an adjustable bench at home or in a small gym. Do the listed reps on each side for single-arm rows and lunges.',
    days: [
      day('db-a', 'Dumbbells A', ['goblet-squat', 3, '8-12'], ['dumbbell-bench-press', 3, '8-12'],
        ['dumbbell-row', 3, '8-12'], ['dumbbell-romanian-deadlift', 2, '8-12']),
      day('db-b', 'Dumbbells B', ['lunge', 2, '8-10'], ['shoulder-press', 2, '8-12'], ['dumbbell-row', 2, '10-15'],
        ['hammer-curl', 2, '10-15'], ['dumbbell-standing-calf-raise', 2, '12-20']),
      day('db-c', 'Dumbbells C', ['dumbbell-romanian-deadlift', 3, '8-12'], ['incline-dumbbell-bench-press', 3, '8-12'],
        ['goblet-squat', 2, '10-15'], ['dumbbell-row', 3, '8-12'], ['lateral-raise', 2, '12-15']),
    ],
  },
  {
    id: 'bodyweight-3day', title: 'Calisthenics Basics', experience: 'Intermediate', daysPerWeek: 3,
    focus: 'Body control', durationLabel: '~30–40 min',
    description: 'Requires a pull-up bar. Alternate pushing and pulling with single-leg work. Add controlled reps before moving to a harder variation.',
    days: [
      day('bw-a', 'Calisthenics A', ['pull-up', 3, '4-8'], ['push-up', 3, '8-15'], ['split-squat', 3, '10-15'], ['glute-bridge', 3, '12-20']),
      day('bw-b', 'Calisthenics B', ['pike-push-up', 3, '5-10'], ['chin-up', 3, '4-8'],
        ['single-leg-calf-raise', 3, '12-20'], ['dead-bug', 2, '8-12']),
      day('bw-c', 'Calisthenics C', ['split-squat', 3, '10-15'], ['pull-up', 3, '4-8'], ['push-up', 3, '10-20'],
        ['glute-bridge', 3, '12-20'], ['hanging-leg-raise', 2, '6-12']),
    ],
  },
  {
    id: 'strength-3day', title: 'Squat, Bench & Deadlift', experience: 'Intermediate', daysPerWeek: 3,
    focus: 'Strength', durationLabel: '~50–65 min',
    description: 'Practise the main lifts on nonconsecutive days. Rest longer on heavy sets and use a lighter load on the higher-rep squat and bench days.',
    days: [
      day('sbd-a', 'Squat Priority', ['squat', 4, '3-5'], ['bench-press', 3, '6-8'], ['machine-row', 3, '8-12'], ['leg-curl', 2, '10-15']),
      day('sbd-b', 'Bench Priority', ['bench-press', 4, '3-5'], ['romanian-deadlift', 3, '6-8'],
        ['lat-pulldown', 3, '8-12'], ['lateral-raise', 2, '12-15']),
      day('sbd-c', 'Deadlift Priority', ['deadlift', 3, '3-5'], ['squat', 3, '6-8'],
        ['barbell-overhead-press', 3, '5-8'], ['seated-cable-row', 3, '8-12']),
    ],
  },
  {
    id: 'glutes-4day', title: 'Glute Focus + Upper Body', experience: 'Intermediate', daysPerWeek: 4,
    focus: 'Glutes', durationLabel: '~45–55 min',
    description: 'Alternate lower and upper sessions with a break after day two. Combine hip thrusts, squats, hinges and single-leg work while keeping upper-body training.',
    days: [
      day('glutes-a', 'Glutes & Quads', ['hip-thrust', 3, '8-12'], ['squat', 3, '6-10'], ['leg-curl', 3, '10-15'], ['calf-raise', 2, '12-20']),
      day('glutes-b', 'Upper Press & Row', ['bench-press', 3, '6-10'], ['seated-cable-row', 3, '8-12'],
        ['lat-pulldown', 2, '8-12'], ['lateral-raise', 2, '12-15'], ['triceps-pushdown', 2, '10-15']),
      day('glutes-c', 'Glutes & Hamstrings', ['romanian-deadlift', 3, '8-10'], ['bulgarian-split-squat', 3, '8-12'],
        ['cable-kickback', 2, '12-15'], ['leg-extension', 2, '10-15'], ['leg-curl', 2, '10-15']),
      day('glutes-d', 'Upper Pull & Press', ['lat-pulldown', 3, '8-12'], ['incline-dumbbell-bench-press', 3, '8-12'],
        ['machine-row', 3, '8-12'], ['shoulder-press', 2, '8-12'], ['bicep-curl', 2, '10-15']),
    ],
  },
  {
    id: 'hybrid-3day', title: 'Lift & Ride', experience: 'Beginner', daysPerWeek: 3,
    focus: 'Conditioning', durationLabel: '~20–50 min',
    description: 'Two full-body workouts with a separate bike day between them. Ride at a conversational pace for 20–30 minutes. Log the time you actually ride.',
    days: [
      day('ride-a', 'Lift A', ['leg-press', 3, '8-12'], ['machine-press', 3, '8-12'], ['machine-row', 3, '8-12'], ['leg-curl', 2, '10-15']),
      day('ride-b', 'Bike · 20–30 min', ['cycling', 1, '20-30']),
      day('ride-c', 'Lift B', ['goblet-squat', 3, '8-12'], ['dumbbell-romanian-deadlift', 2, '8-12'],
        ['dumbbell-bench-press', 3, '8-12'], ['lat-pulldown', 3, '8-12'], ['shoulder-press', 2, '8-12']),
    ],
  },
  {
    id: 'advanced-6day', title: 'Push / Pull / Legs × 2', experience: 'Advanced', daysPerWeek: 6,
    focus: 'Muscle', durationLabel: '~40–55 min',
    description: 'Two three-day rotations for experienced lifters. Take a rest day after the first rotation. Use supported rows to keep the lower back fresher for leg days.',
    days: [
      day('ppl-pa', 'Push A', ['bench-press', 4, '5-8'], ['shoulder-press', 3, '8-12'], ['lateral-raise', 3, '12-20'], ['triceps-pushdown', 2, '10-15']),
      day('ppl-ra', 'Pull A', ['pull-up', 3, '5-10'], ['machine-row', 4, '8-12'], ['face-pull', 2, '12-20'], ['bicep-curl', 3, '8-12']),
      day('ppl-la', 'Legs A', ['squat', 4, '5-8'], ['leg-curl', 3, '10-15'], ['leg-press', 2, '10-15'], ['calf-raise', 3, '12-20']),
      day('ppl-pb', 'Push B', ['incline-dumbbell-bench-press', 4, '8-12'], ['machine-press', 3, '10-12'],
        ['lateral-raise', 3, '12-20'], ['overhead-extension', 2, '10-15']),
      day('ppl-rb', 'Pull B', ['lat-pulldown', 3, '8-12'], ['seated-cable-row', 3, '8-12'], ['rear-delt-fly', 3, '12-15'], ['hammer-curl', 3, '10-15']),
      day('ppl-lb', 'Legs B', ['romanian-deadlift', 3, '6-10'], ['hack-squat', 3, '8-12'], ['lying-leg-curl', 3, '10-15'], ['seated-calf-raise', 3, '12-20']),
    ],
  },
];
