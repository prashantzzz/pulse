import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { T } from '../components/Text';
import { BottomSheet, EmptyState } from '../components/misc';
import { ExerciseThumb } from '../components/muscle-icon';
import { MuscleFilterChip } from '../components/muscle-filter-chip';
import {
  Chip,
  horizontalSwipeLockProps,
  Icon,
  Row,
  Screen,
  ScreenHeader,
  Tag,
} from '../components/ui';
import { MotionReveal } from '../motion';
import { EQUIPMENT_OPTIONS, MUSCLE_GROUPS, searchExercises } from '../data/exercises';
import type { Exercise, MuscleGroup } from '../types';
import { usePulse } from '../store/useStore';
import { colors, radius, spacing, useAccent } from '../theme';

export default function LibraryScreen() {
  useAccent();
  const router = useRouter();
  const favorites = usePulse((s) => s.favorites);
  const toggleFavorite = usePulse((s) => s.toggleFavorite);
  const [query, setQuery] = useState('');
  const [selectedMuscle, setSelectedMuscle] = useState<MuscleGroup | 'All'>('All');
  const [filterOpen, setFilterOpen] = useState(false);
  const [equipment, setEquipment] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState<string[]>([]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/workouts' as never);
    }
  };

  useEffect(() => {
    const onBackPress = () => {
      if (filterOpen) {
        setFilterOpen(false);
        return true;
      }
      handleBack();
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [filterOpen, router]);

  const results = searchExercises({
    query,
    muscles: selectedMuscle === 'All' ? undefined : [selectedMuscle],
    equipment,
    difficulty,
  });
  const activeFilters =
    (selectedMuscle !== 'All' ? 1 : 0) + equipment.length + difficulty.length;

  const clearAll = () => {
    setSelectedMuscle('All');
    setEquipment([]);
    setDifficulty([]);
  };

  const filterableEquipment = EQUIPMENT_OPTIONS.filter((eq) => eq.toLowerCase() !== 'cable');

  // Keep the heavy body-heatmap SVGs stable while typing/filtering: only the
  // selected muscle changes should re-render the chip row.
  const selectAllMuscles = useCallback(() => setSelectedMuscle('All'), []);
  const musclePressHandlers = useMemo(
    () =>
      Object.fromEntries(
        MUSCLE_GROUPS.map((muscle) => [muscle, () => setSelectedMuscle(muscle)]),
      ) as Record<MuscleGroup, () => void>,
    [],
  );
  const muscleChips = useMemo(
    () => (
      <>
        <MuscleFilterChip
          label="All"
          selected={selectedMuscle === 'All'}
          onPress={selectAllMuscles}
        />
        {MUSCLE_GROUPS.map((m) => (
          <MuscleFilterChip
            key={m}
            label={m}
            muscle={m}
            selected={selectedMuscle === m}
            onPress={musclePressHandlers[m]}
          />
        ))}
      </>
    ),
    [selectedMuscle, selectAllMuscles, musclePressHandlers],
  );

  return (
    <Screen>
      <ScreenHeader
        title="Exercise Library"
        // Never reveal the library's total size at rest; the count is only a
        // search/filter result summary.
        subtitle={query.trim() || activeFilters > 0 ? `${results.length} exercises` : undefined}
        back
        onBack={handleBack}
        right="options-outline"
        rightLabel="Filter exercises"
        onRight={() => setFilterOpen(true)}
      />

      {/* Search bar */}
      <MotionReveal variant="fade" delay={40} observe={false}>
      <View style={styles.searchWrap}>
        <Icon name="search" size={18} color={colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search exercises..."
          placeholderTextColor={colors.textMuted}
          style={styles.searchInput}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      </MotionReveal>

      {/* Muscle filter chips with cropped square body heatmaps (matches builder) */}
      <MotionReveal variant="fade" delay={60} observe={false}>
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        {...(horizontalSwipeLockProps as any)}
        style={{ flexGrow: 0 }}
        contentContainerStyle={styles.pillRow}>
        {muscleChips}
      </ScrollView>
      </MotionReveal>

      {/* Exercise list */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 40, gap: spacing.sm }}>
        {results.length === 0 ? (
          <EmptyState
            icon="search-outline"
            title="No exercises found"
            body="Try removing a filter or searching for something else."
            cta="Clear filters"
            onCta={clearAll}
          />
        ) : (
          results.map((e, i) => (
            <MotionReveal key={e.id} variant="row" delay={70 + Math.min(i, 9) * 42} observe={false}>
            <ExerciseRow
              exercise={e}
              fav={favorites.includes(e.id)}
              onFav={() => toggleFavorite(e.id)}
              onPress={() => router.push(`/exercise/${e.id}` as never)}
            />
            </MotionReveal>
          ))
        )}
      </ScrollView>

      {/* Filter bottom sheet (equipment + difficulty) */}
      <BottomSheet visible={filterOpen} onClose={() => setFilterOpen(false)} title="Filter">
        <ScrollView showsVerticalScrollIndicator={false}>
          <T variant="label" dim style={{ marginBottom: 10 }}>
            Equipment
          </T>
          <View style={styles.filterChips}>
            {filterableEquipment.map((eq) => (
              <Chip
                key={eq}
                label={eq}
                selected={equipment.includes(eq)}
                onPress={() =>
                  setEquipment((prev) => (prev.includes(eq) ? prev.filter((x) => x !== eq) : [...prev, eq]))
                }
              />
            ))}
          </View>
          <T variant="label" dim style={{ marginTop: spacing.lg, marginBottom: 10 }}>
            Difficulty
          </T>
          <View style={styles.filterChips}>
            {['Beginner', 'Intermediate', 'Advanced'].map((d) => (
              <Chip
                key={d}
                label={d}
                selected={difficulty.includes(d)}
                onPress={() =>
                  setDifficulty((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]))
                }
              />
            ))}
          </View>
          <Row style={{ marginTop: spacing.xl, gap: spacing.sm }}>
            <Pressable onPress={clearAll} style={styles.clearBtn}>
              <T variant="bodySemi" dim>
                Clear All
              </T>
            </Pressable>
            <Pressable
              onPress={() => setFilterOpen(false)}
              style={[styles.applyBtn, { backgroundColor: colors.accent }]}>
              <T variant="bodySemi" style={{ color: colors.bg }}>
                Apply Filters ({activeFilters})
              </T>
            </Pressable>
          </Row>
        </ScrollView>
      </BottomSheet>
    </Screen>
  );
}

function ExerciseRow({
  exercise,
  fav,
  onFav,
  onPress,
}: {
  exercise: Exercise;
  fav: boolean;
  onFav: () => void;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}>
      <ExerciseThumb exerciseId={exercise.id} muscle={exercise.muscleGroup} size={54} />
      <View style={{ flex: 1, gap: 3 }}>
        <T variant="bodySemi" numberOfLines={1}>
          {exercise.name}
        </T>
        <Row gap={8}>
          <Tag label={exercise.equipment} color={colors.textDim} bg={colors.surface3} />
          <T variant="micro" muted>
            {exercise.muscleGroup} · {exercise.difficulty}
          </T>
        </Row>
      </View>
      <Pressable onPress={onFav} hitSlop={8}>
        <Ionicons
          name={fav ? 'bookmark' : 'bookmark-outline'}
          size={20}
          color={fav ? colors.accent : colors.textMuted}
        />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 13,
    color: colors.text,
    fontSize: 15,
    fontFamily: 'Inter_400Regular',
  },
  pillRow: {
    paddingHorizontal: spacing.lg,
    gap: 6,
    paddingTop: 2,
    paddingBottom: spacing.md,
    alignItems: 'flex-start',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
  },
  filterChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  clearBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 15,
    borderRadius: 999,
    backgroundColor: colors.surface3,
  },
  applyBtn: {
    flex: 2,
    alignItems: 'center',
    paddingVertical: 15,
    borderRadius: 999,
  },
});
