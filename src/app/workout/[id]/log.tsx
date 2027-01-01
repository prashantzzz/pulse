import { cardioSummary, hasCardioData, highLoad, learn, loadStep, parseCardio, readiness, recoveryLoad, setIncrement } from '../../../lib/coaching';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { T } from '../../../components/Text';
import { BottomSheet, Stepper, toast } from '../../../components/misc';
import { Button, Card, Icon, Row, Screen, ScreenHeader } from '../../../components/ui';
import { EXERCISE_MAP } from '../../../data/exercises';
import { platesForTarget } from '../../../lib/plates';
import { progressionTarget, safeTs, workoutDayAge, previousSet, warmupSets, exerciseInvolvesWeights } from '../../../lib/stats';
import { toUserWeight, fromUserWeight, formatWeightWithUnit, getBarWeight, getWeightStep, WeightUnit } from '../../../lib/units';
import { usePulse } from '../../../store/useStore';
import { colors, layout, radius, spacing, useAccent } from '../../../theme';
import { hapticsLight } from '../../../lib/haptics';

const RPE_OPTIONS = [6, 7, 8, 9, 10];
const NOTES_MAX_LENGTH = 100;

export default function LogSetScreen() {
  useAccent();
  const { id, exercise, set } = useLocalSearchParams<{ id: string; exercise: string; set: string }>();
  const router = useRouter();
  const activeWorkout = usePulse((s) => s.activeWorkout);
  const experience = usePulse(s => s.profile?.experience);
  const workouts = usePulse((s) => s.workouts);
  const patchSet = usePulse((s) => s.patchSet);
  const exerciseDefaults = usePulse((s) => s.exerciseDefaults);
  const weightUnit = usePulse((s) => s.weightUnit);

  const coaching = usePulse(s => s.coaching);
  const updateCoaching = usePulse(s => s.updateCoaching);
  const workout = activeWorkout;
  const we = workout?.exercises.find((x) => x.exerciseId === exercise);
  const current = we?.sets.find((s) => s.id === set);
  const ex = exercise ? EXERCISE_MAP[exercise] : undefined;
  const cardio = ex?.movement === 'Cardio';
  const [distance, setDistance] = useState(String(current?.distanceKm ?? ''));
  const [minutes, setMinutes] = useState(current?.durationSec ? String(Math.floor(current.durationSec / 60)) : '');
  const [seconds, setSeconds] = useState(current?.durationSec ? String(current.durationSec % 60) : '');
  const [count, setCount] = useState(String(current?.reps ?? ''));
  const cardioValues = parseCardio(distance, minutes, seconds, count);
  const isBodyweight = !exerciseInvolvesWeights(exercise ?? '');
  const remembered = exercise ? exerciseDefaults?.[exercise] : undefined;

  const rawKg = current?.weightKg ?? (isBodyweight ? 0 : (remembered?.weightKg ?? previousSet(workouts, exercise ?? '', current?.setIndex ?? 1)?.weightKg ?? null));
  const [weight, setWeight] = useState<number>(() => rawKg != null ? toUserWeight(rawKg, weightUnit) : getBarWeight(weightUnit));
  const [reps, setReps] = useState<number>(
    current?.reps ?? remembered?.reps ?? previousSet(workouts, exercise ?? '', current?.setIndex ?? 1)?.reps ?? 10,
  );
  const [setOnly, setSetOnly] = useState(false);
  const [applied, setApplied] = useState<{ kg: number; reps: number } | null>(null);
  const [setType, setSetType] = useState(current?.setType ?? 'working');
  const [rpe, setRpe] = useState<number | null>(current?.rpe ?? null);
  const [notes, setNotes] = useState(() => (current?.notes ?? '').slice(0, NOTES_MAX_LENGTH));
  const [platesOpen, setPlatesOpen] = useState(false);
  const [barWeight, setBarWeight] = useState(() => getBarWeight(weightUnit));
  const [platesTarget, setPlatesTarget] = useState(weight);

  // ── Notes field ↔ keyboard handling ────────────────────────────────────────
  // The notes card is the last block on the screen. When the keyboard opens
  // (Android window resize / iOS keyboard inset) or the multiline field grows,
  // scroll it into view so typed letters are never hidden under the keyboard.
  const scrollRef = useRef<ScrollView>(null);
  const notesFocusedRef = useRef(false);
  const scrollTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const scrollNotesIntoView = useCallback((animated = true, delayMs = 0) => {
    const run = () => {
      requestAnimationFrame(() => {
        scrollRef.current?.scrollToEnd({ animated });
      });
    };
    if (delayMs > 0) {
      const timer = setTimeout(() => {
        scrollTimersRef.current = scrollTimersRef.current.filter((t) => t !== timer);
        run();
      }, delayMs);
      scrollTimersRef.current.push(timer);
      return;
    }
    run();
  }, []);

  useEffect(() => {
    const subs: { remove: () => void }[] = [];
    const handleKeyboardShow = () => {
      if (!notesFocusedRef.current) return;
      // Give the window resize (Android) / keyboard inset (iOS) time to
      // settle, then re-check once more after slower keyboard animations.
      scrollNotesIntoView(true);
      scrollNotesIntoView(true, 180);
      scrollNotesIntoView(true, 360);
    };
    subs.push(Keyboard.addListener('keyboardDidShow', handleKeyboardShow));
    if (Platform.OS === 'ios') {
      subs.push(Keyboard.addListener('keyboardWillShow', handleKeyboardShow));
    }
    return () => {
      subs.forEach((sub) => sub.remove());
      scrollTimersRef.current.forEach(clearTimeout);
      scrollTimersRef.current = [];
    };
  }, [scrollNotesIntoView]);

  const saveCardio = () => {
    if (!current || !ex || !cardioValues || !hasCardioData(cardioValues)) return false;
    patchSet(ex.id, current.id, {
      ...cardioValues, rpe, notes: notes.trim().slice(0, NOTES_MAX_LENGTH) || null,
      setType: current.setType === 'working' ? 'cardio' : current.setType,
    }, true);
    return true;
  };

  const accepted = applied && setType === 'working' && applied.reps === reps &&
    toUserWeight(applied.kg, weightUnit) === weight;
  const savedLoad = accepted ? applied.kg
    : current?.weightKg != null && toUserWeight(current.weightKg, weightUnit) === weight
    ? current.weightKg : fromUserWeight(weight, weightUnit);
  const handleBack = () => {
    const savedWeightKg = savedLoad;
    const normalizedNotes = notes.trim().slice(0, NOTES_MAX_LENGTH) || null;
    const hasChanges =
      current &&
      ex &&
      (setType !== current.setType || savedWeightKg !== current.weightKg ||
        reps !== current.reps ||
        (rpe ?? null) !== (current.rpe ?? null) ||
        normalizedNotes !== (current.notes ?? null));
    if (cardio) {
      if (!saveCardio() && (distance || minutes || seconds || count)) {
        toast('Check the cardio values or clear the fields to go back');
        return;
      }
    } else if (current && ex && hasChanges) {
      if (accepted) updateCoaching(c => learn(c, 'overload', 1));
      patchSet(ex.id, current.id, { weightKg: savedWeightKg, reps, rpe, notes: normalizedNotes, setType }, setOnly);
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(`/workout/${id}` as never);
    }
  };

  useEffect(() => {
    const onBackPress = () => {
      if (platesOpen) {
        setPlatesOpen(false);
        return true;
      }
      handleBack();
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  });

  if (!workout || !we || !current || !ex) {
    return (
      <Screen>
        <ScreenHeader title="Log Set" back onBack={handleBack} />
        <View style={{ padding: spacing.lg }}>
          <T variant="body" dim>
            This set is no longer available.
          </T>
        </View>
      </Screen>
    );
  }

  const totalInExercise = we.sets.length;
  const prev = previousSet(workouts, ex.id, current.setIndex);
  const prevUserWeight = prev?.weightKg != null && prev.weightKg > 0 ? toUserWeight(prev.weightKg, weightUnit) : null;
  const equipmentStep = loadStep(ex.id, weightUnit, coaching);
  const weightStep = equipmentStep ?? getWeightStep(weightUnit);
  const precision = Number.isInteger(weightStep * 10) && Number.isInteger(weight * 10) ? 1 : 2;
  const lastSession = workouts.reduce<typeof workouts[number] | null>((latest, w) => {
    if (latest && safeTs(latest) >= safeTs(w)) return latest;
    return w.exercises.some(e => e.exerciseId === ex.id) ? w : latest;
  }, null);
  const previous = lastSession?.exercises.find(e => e.exerciseId === ex.id);
  const lastCardio = previous?.sets.find(s => s.completed && s.setIndex === current.setIndex)
    ?? previous?.sets.find(s => s.completed);
  const now = new Date().getTime();
  const suggestion = !cardio && lastSession && previous && previous.targetReps === we.targetReps &&
    !current.completed && setType === 'working' &&
    workoutDayAge(lastSession) > 0 && workoutDayAge(lastSession) <= 14
    && readiness(coaching, now) === 'usual' && !highLoad(recoveryLoad(workouts, now), ex.id)
    ? progressionTarget(previous, weightUnit, experience, coaching) : null;

  // Return to the running workout screen. Popping preserves the existing
  // workout route (and its unsaved-workout guard); the replace fallback only
  // matters when the log was opened without a back stack (deep link).
  const exitToWorkout = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(`/workout/${workout.id}` as never);
    }
  };

  // Save kg/reps/rpe/notes without marking the set as completed - useful for
  // pre-setting weight before starting the set or adjusting values mid-session.
  const saveOnly = () => {
    if (cardio) {
      if (!saveCardio()) {
        toast('Enter a distance, time or rep count. Seconds must be below 60.');
        return;
      }
      hapticsLight();
      exitToWorkout();
      return;
    }
    const savedWeightKg = savedLoad;
    const normalizedNotes = notes.trim().slice(0, NOTES_MAX_LENGTH) || null;
    if (accepted) updateCoaching(c => learn(c, 'overload', 1));
    patchSet(ex.id, current.id, { weightKg: savedWeightKg, reps, rpe, notes: normalizedNotes, setType }, setOnly);
    hapticsLight();
    toast('Values saved to workout');
    exitToWorkout();
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen
        scroll
        scrollRef={scrollRef}
        scrollProps={{
          keyboardShouldPersistTaps: 'handled',
          keyboardDismissMode: 'on-drag',
          // iOS-only: pads the scroll content when the keyboard appears.
          ...(Platform.OS === 'ios' ? { automaticallyAdjustKeyboardInsets: true } : {}),
        }}
        contentStyle={{ paddingBottom: 160, paddingTop: layout.screenTopPad }}>
        <ScreenHeader title={`Set ${current.setIndex} of ${totalInExercise}`} back onBack={handleBack} />

        <View>
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/exercise/[id]',
                params: { id: ex.id, fromRunning: '1' },
              } as never)
            }
            hitSlop={4}
            style={({ pressed }) => [pressed && { opacity: 0.8 }]}>
            <Card gradient="charcoal" style={{ padding: spacing.md }}>
              <Row align="space-between" style={{ width: '100%' }}>
                <Row gap={12} style={{ flex: 1 }}>
                  <Icon name="barbell-outline" size={20} color={colors.accent} />
                  <View style={{ flex: 1 }}>
                    <T variant="h3">{ex.name}</T>
                    <T variant="small" dim style={{ fontSize: 12 }}>
                      {cardio ? (we.targetReps?.endsWith(' min') ? `Cardio · Target ${we.targetReps}` : 'Cardio · Distance, time or reps') : `${ex.equipment} · ${we.targetReps} target reps`}
                    </T>
                  </View>
                </Row>
                <Ionicons name="information-circle-outline" size={20} color={colors.accent} />
              </Row>
            </Card>
          </Pressable>

          {/* last time - compact, same canonical exercise */}
          {!cardio && prev ? (
            <Card style={{ marginTop: spacing.md, padding: spacing.md }}>
              <Row gap={10} align="flex-start">
                <View style={styles.bulb}>
                  <Ionicons name="time-outline" size={18} color={colors.gold} />
                </View>
                <View style={{ flex: 1 }}>
                  <T variant="micro" muted style={{ fontSize: 9.5 }}>
                    LAST TIME
                  </T>
                  <T variant="bodySemi" style={{ marginTop: 2 }}>
                    {!isBodyweight && prevUserWeight != null && prevUserWeight > 0 ? `${formatWeightWithUnit(prevUserWeight, weightUnit)} × ${prev.reps}` : `${prev.reps} reps`}
                  </T>
                  {suggestion && (suggestion.raise || suggestion.reps > (prev.reps ?? 0)) ? (
                    <Pressable accessibilityRole="button" onPress={() => {
                      setSetOnly(true);
                      setWeight(toUserWeight(suggestion.next, weightUnit));
                      setApplied({ kg: suggestion.next, reps: suggestion.reps });
                      setReps(suggestion.reps);
                    }}>
                      <T variant="smallMedium" accent style={{ marginTop: 4 }}>
                        Use {formatWeightWithUnit(toUserWeight(suggestion.next, weightUnit), weightUnit)} × {suggestion.reps} for this set
                      </T>
                    </Pressable>
                  ) : null}
                </View>
              </Row>
            </Card>
          ) : null}

          {cardio ? (
            <Card style={{ marginTop: spacing.md, padding: spacing.lg, gap: spacing.md }}>
              <T variant="h3">Cardio interval</T>
              {lastCardio && <T variant="small" dim>Last time · {cardioSummary(lastCardio)}</T>}
              {([
                ['Distance (km)', distance, setDistance],
                ['Minutes', minutes, setMinutes],
                ['Seconds (0–59)', seconds, setSeconds],
                ['Reps (optional)', count, setCount],
              ] as const).map(([label, value, change]) => (
                <Row key={label} align="space-between">
                  <T variant="bodySemi">{label}</T>
                  <TextInput accessibilityLabel={label} value={value} onChangeText={change}
                    placeholder="0" placeholderTextColor={colors.textMuted} maxLength={10}
                    keyboardType={label === 'Distance (km)' ? 'decimal-pad' : 'number-pad'}
                    style={{ color: colors.text, backgroundColor: colors.surface2, fontSize: 18,
                      borderRadius: radius.md, padding: 12, width: 112, textAlign: 'right' }} />
                </Row>
              ))}
              <T variant="small" dim>
                {!cardioValues ? 'Check the values. Use 0–59 for seconds and up to 3 decimal places for km.'
                  : cardioValues.distanceKm && cardioValues.durationSec
                  ? `Average speed · ${(cardioValues.distanceKm * 3600 / cardioValues.durationSec).toFixed(1)} km/h`
                  : 'Enter at least one value. Save, then mark the interval complete.'}
              </T>
            </Card>
          ) : (
          <Card style={{ marginTop: spacing.md, padding: spacing.lg }}>
            <Row align="space-between" style={{ marginBottom: spacing.md }}>
              <T variant="label" dim center style={{ flex: 1 }}>
                Weight ({weightUnit})
              </T>
              <Pressable onPress={() => { setPlatesTarget(weight); setPlatesOpen(true); }} hitSlop={8} style={styles.platesBtn}>
                <Ionicons name="calculator-outline" size={14} color={colors.accent} />
                <T variant="smallSemi" accent style={{ fontSize: 12 }}>
                  Plates
                </T>
              </Pressable>
            </Row>
            <Stepper value={weight} onChange={setWeight} step={weightStep} decimals={precision} min={0} />
            {equipmentStep != null && (
              <View style={{ marginTop: spacing.md, gap: 8 }}>
                <T variant="micro" dim>{ex.equipment} · Increment for this exercise ({weightUnit})</T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {[0, ...(weightUnit === 'kg' ? [0.5, 1, 1.25, 2, 2.5, 4, 5, 10] : [1, 2.5, 5, 10, 15, 20])].map(n => {
                    const custom = coaching.incrementsKg?.[ex.id];
                    const selected = n ? !!custom && Math.abs(weightStep - n) < 0.001 : !custom;
                    return <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected }}
                      onPress={() => updateCoaching(c => setIncrement(c, ex.id, weightUnit, n || undefined))}
                      style={{ padding: 10, backgroundColor: selected ? colors.accentSoft : colors.surface2, borderRadius: radius.md }}>
                      <T variant="smallMedium" accent={selected}>{n || 'Auto'}</T>
                    </Pressable>;
                  })}
                </View>
                <T variant="micro" dim>Step · {Number(weightStep.toFixed(2))} {weightUnit} per logged weight</T>
              </View>
            )}

            {(setType === 'working' || setType === 'warmup') && ex.movement !== 'Cardio' && (
              <Pressable accessibilityRole="switch" accessibilityState={{ checked: setType === 'warmup' }}
                onPress={() => {
                  setSetOnly(true);
                  setSetType(setType === 'warmup' ? 'working' : 'warmup');
                }} style={{ marginTop: spacing.md, paddingVertical: spacing.sm }}>
                <T variant="smallMedium" accent>
                  {setType === 'warmup' ? 'Warm-up · Excluded from working volume and PRs' : 'Mark as warm-up'}
                </T>
              </Pressable>
            )}

            {/* warm-up suggestion - only on the first working set of a strength lift */}
            {setType === 'working' && we.sets.find((s) => s.setType !== 'warmup')?.id === current.id && ex.movement !== 'Cardio' ? (() => {
              const wu = warmupSets(weight, weightUnit);
              if (wu.length === 0) return null;
              return (
                <View style={styles.warmupWrap}>
                  <Ionicons name="flame-outline" size={13} color={colors.textMuted} />
                  <T variant="micro" muted style={{ fontSize: 10.5, flex: 1 }}>
                    Warm-up: {wu.map((s) => `${s.kg} × ${s.reps}`).join(' · ')} → work sets
                  </T>
                </View>
              );
            })() : null}

            <View style={styles.divider} />
            <T variant="label" dim center style={{ marginBottom: spacing.md }}>
              Reps
            </T>
            <Stepper value={reps} onChange={setReps} step={1} min={0} max={100} />
          </Card>
          )}

          <Card style={{ marginTop: spacing.md, padding: spacing.md }}>
            <Row align="space-between" style={{ marginBottom: spacing.sm }}>
              <T variant="bodySemi">RPE</T>
              <T variant="micro" muted>
                Optional · rate the effort
              </T>
            </Row>
            <Row gap={8}>
              {RPE_OPTIONS.map((r) => (
                <Pressable key={r} onPress={() => setRpe(rpe === r ? null : r)} style={[styles.rpeBtn, rpe === r && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
                  <T variant="smallSemi" style={{ color: rpe === r ? colors.bg : colors.textDim }}>
                    {r}
                  </T>
                </Pressable>
              ))}
            </Row>
            {rpe != null ? (
              <T variant="micro" muted style={{ marginTop: 8 }}>
                {rpe <= 6 ? 'Easy - could add weight' : rpe <= 8 ? 'Solid working effort' : 'Grinder - near failure'}
              </T>
            ) : null}
          </Card>

          <Card style={{ marginTop: spacing.md, padding: spacing.md }}>
            <T variant="bodySemi" style={{ marginBottom: spacing.xs }}>
              Notes
            </T>
            <TextInput
              value={notes}
              onChangeText={(text) => setNotes(text.slice(0, NOTES_MAX_LENGTH))}
              placeholder="How did it feel?"
              placeholderTextColor={colors.textMuted}
              style={styles.notesInput}
              multiline
              maxLength={NOTES_MAX_LENGTH}
              scrollEnabled={false}
              onFocus={() => {
                notesFocusedRef.current = true;
                scrollNotesIntoView(true);
                scrollNotesIntoView(true, 120);
              }}
              onBlur={() => {
                notesFocusedRef.current = false;
              }}
              onContentSizeChange={() => {
                // Keep the growing multiline field visible while typing.
                if (notesFocusedRef.current) {
                  scrollNotesIntoView(false);
                  scrollNotesIntoView(false, 60);
                }
              }}
            />
          </Card>
        </View>
      </Screen>

      {/* plate calculator - compact utility inside the logging flow */}
      <BottomSheet visible={platesOpen} onClose={() => setPlatesOpen(false)} title="Plate Calculator">
        <View style={{ gap: spacing.lg }}>
          <View>
            <T variant="label" dim style={{ marginBottom: 10 }}>
              Target weight ({weightUnit})
            </T>
            <Stepper value={platesTarget} onChange={setPlatesTarget} step={weightStep} decimals={weightUnit === 'lbs' ? 0 : 1} min={0} size="lg" />
          </View>
          <View style={styles.plateCalcDivider} />
          <View>
            <T variant="label" dim style={{ marginBottom: 10 }}>
              Bar weight ({weightUnit})
            </T>
            <Stepper value={barWeight} onChange={setBarWeight} step={weightStep} decimals={weightUnit === 'lbs' ? 0 : 1} min={0} size="lg" />
          </View>
          <PlateResultView targetWeight={platesTarget} barWeight={barWeight} unit={weightUnit} />
        </View>
      </BottomSheet>

      <View style={styles.bottomBar}>
        <Button
          label="Save"
          variant="dark"
          icon="save-outline"
          full
          size="md"
          onPress={saveOnly}
          style={styles.saveBtn}
        />
      </View>
    </View>
  );
}

function PlateResultView({ targetWeight, barWeight, unit }: { targetWeight: number; barWeight: number; unit: WeightUnit }) {
  const r = platesForTarget(targetWeight, barWeight, unit);
  return (
    <View style={styles.plateResult}>
      <Row align="space-between" style={{ marginBottom: spacing.sm }}>
        <T variant="label" dim>
          Per side
        </T>
        <T variant="micro" muted>
          Bar {barWeight} {unit} · Total {targetWeight} {unit}
        </T>
      </Row>
      {r.barOnly ? (
        <T variant="small" dim>
          Bar only - no plates needed.
        </T>
      ) : r.plates.length === 0 ? null : (
        <Row gap={6} wrap>
          {r.plates.map((p, i) => (
            <View key={i} style={styles.plateChip}>
              <T variant="smallSemi" style={{ fontSize: 12.5 }}>
                {p} {unit}
              </T>
            </View>
          ))}
          {r.remainderKg > 0 ? (
            <T variant="micro" muted style={{ alignSelf: 'center' }}>
              + {r.remainderKg} {unit} per side (fractional plates)
            </T>
          ) : null}
        </Row>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
    bulb: {
      width: 36,
      height: 36,
      borderRadius: 12,
      backgroundColor: colors.goldSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    platesBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: colors.accentSoft,
    },
    warmupWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: spacing.md,
      backgroundColor: colors.surface2,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.sm,
      paddingVertical: 8,
    },
    divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.lg },
  rpeBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },

  plateResult: {
    backgroundColor: colors.surface2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  plateCalcDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: -spacing.xs,
  },
  plateChip: {
    backgroundColor: colors.surface3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderBright,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  notesInput: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    color: colors.text,
    fontSize: 14,
    minHeight: 60,
    fontFamily: 'Inter_400Regular',
    textAlignVertical: 'top',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: 24,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 8,
  },
  saveBtn: {
    height: 44,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.borderBright,
    borderRadius: radius.md,
  },
});
