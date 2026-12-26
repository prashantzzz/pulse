import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Body, { type ExtendedBodyPart, type Slug } from 'react-native-body-highlighter';

import { colors, radius } from '../theme';
import { T } from './Text';
import type { MuscleGroup } from '../types';

const HEATMAP_SIZE = 70;
/** Full body viewBox dimensions from react-native-body-highlighter. */
const BODY_VIEW_W = 724;
const BODY_VIEW_H = 1448;

const BODY_FILL = '#1B2027';
const HIGHLIGHT_FILL = '#F97316';
const HIGHLIGHT_STROKE = 'rgba(255,255,255,0.45)';

type Side = 'front' | 'back';

const SIDE_SLUGS: Record<Side, Slug[]> = {
  front: [
    'abs', 'adductors', 'ankles', 'biceps', 'calves', 'chest', 'deltoids', 'feet',
    'forearm', 'hair', 'hands', 'head', 'knees', 'neck', 'obliques', 'quadriceps',
    'tibialis', 'trapezius', 'triceps',
  ],
  back: [
    'adductors', 'ankles', 'calves', 'deltoids', 'feet', 'forearm', 'gluteal', 'hair',
    'hamstring', 'hands', 'head', 'knees', 'lower-back', 'neck', 'trapezius', 'triceps',
    'upper-back',
  ],
};

interface GroupView {
  side: Side;
  slugs: Slug[];
  /** ViewBox centre + visible viewBox span (square crop around the target). */
  focusX: number;
  focusY: number;
  span: number;
}

// Both SVG wrappers render a 724-wide viewBox; the back wrapper offsets its
// viewBox origin by 724, so crop coordinates below are relative to each side.
const SIDE_CENTER_X = BODY_VIEW_W / 2;

const GROUP_VIEW: Record<MuscleGroup, GroupView> = {
  Chest: { side: 'front', slugs: ['chest'], focusX: 364, focusY: 376, span: 280 },
  Back: { side: 'back', slugs: ['trapezius', 'upper-back', 'lower-back'], focusX: SIDE_CENTER_X, focusY: 470, span: 430 },
  Shoulders: { side: 'front', slugs: ['deltoids'], focusX: 364, focusY: 350, span: 420 },
  Biceps: { side: 'front', slugs: ['biceps'], focusX: 526, focusY: 455, span: 140 },
  Triceps: { side: 'back', slugs: ['triceps'], focusX: 1235 - BODY_VIEW_W, focusY: 450, span: 160 },
  Quads: { side: 'front', slugs: ['quadriceps', 'adductors'], focusX: SIDE_CENTER_X, focusY: 810, span: 320 },
  Hamstrings: { side: 'back', slugs: ['hamstring'], focusX: SIDE_CENTER_X, focusY: 860, span: 300 },
  Glutes: { side: 'back', slugs: ['gluteal'], focusX: 359, focusY: 699, span: 280 },
  Calves: { side: 'back', slugs: ['calves'], focusX: SIDE_CENTER_X, focusY: 1125, span: 340 },
  Core: { side: 'front', slugs: ['abs', 'obliques'], focusX: SIDE_CENTER_X, focusY: 565, span: 310 },
  Forearms: { side: 'front', slugs: ['forearm'], focusX: 580, focusY: 590, span: 220 },
  Cardio: { side: 'front', slugs: ['quadriceps', 'calves'], focusX: SIDE_CENTER_X, focusY: 790, span: 880 },
};

const ALL_FRONT_TARGETS: Slug[] = ['chest', 'deltoids', 'biceps', 'abs', 'obliques', 'quadriceps', 'calves'];
const ALL_BACK_TARGETS: Slug[] = ['trapezius', 'upper-back', 'lower-back', 'triceps', 'gluteal', 'hamstring', 'calves'];

const HIGHLIGHT_STYLES = {
  fill: HIGHLIGHT_FILL,
  stroke: HIGHLIGHT_STROKE,
  strokeWidth: 1.2,
} as const;

function buildHeatmapData(side: Side, targetSlugs: readonly Slug[]): ExtendedBodyPart[] {
  const targets = new Set(targetSlugs);
  const data: ExtendedBodyPart[] = [];
  // Base entry for every part so the body renders in the dark default tone.
  for (const slug of SIDE_SLUGS[side]) {
    if (targets.has(slug)) {
      data.push({ slug, styles: HIGHLIGHT_STYLES });
    } else {
      data.push({ slug });
    }
  }
  return data;
}

function BodyFigure({
  side,
  targetSlugs,
  scale,
  top,
  left,
}: {
  side: Side;
  targetSlugs: readonly Slug[];
  scale: number;
  top: number;
  left: number;
}) {
  return (
    <View style={{ position: 'absolute', top, left }}>
      <Body
        data={buildHeatmapData(side, targetSlugs)}
        side={side}
        scale={scale}
        gender="male"
        border={colors.borderBright}
        defaultFill={BODY_FILL}
        defaultStroke="rgba(255,255,255,0.10)"
        defaultStrokeWidth={1}
      />
    </View>
  );
}

/**
 * Muscle filter chip with a cropped square heatmap above the label. The target
 * muscle is highlighted in the muscle-map orange while the rest of the body
 * stays dark, matching the exercise target view.
 */
export const MuscleFilterChip = memo(function MuscleFilterChip({
  label,
  muscle,
  selected,
  onPress,
}: {
  label: string;
  /** omitted for the "All" chip */
  muscle?: MuscleGroup;
  selected: boolean;
  onPress: () => void;
}) {
  const view = muscle ? GROUP_VIEW[muscle] : null;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`Filter by ${label}`}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.chipSelected,
        pressed && { opacity: 0.82 },
      ]}>
      <View style={styles.heatmap} pointerEvents="none">
        {view ? (() => {
          const pxPerUnit = HEATMAP_SIZE / view.span;
          const bodyScale = (pxPerUnit * BODY_VIEW_H) / 400;
          return (
            <BodyFigure
              side={view.side}
              targetSlugs={view.slugs}
              scale={bodyScale}
              top={HEATMAP_SIZE / 2 - view.focusY * pxPerUnit}
              left={HEATMAP_SIZE / 2 - view.focusX * pxPerUnit}
            />
          );
        })() : (() => {
          const allScale = HEATMAP_SIZE / 400;
          const allBodyWidth = 200 * allScale;
          return (
            <View style={styles.allRow}>
              <BodyFigure
                side="front"
                targetSlugs={ALL_FRONT_TARGETS}
                scale={allScale}
                top={(HEATMAP_SIZE - 400 * allScale) / 2}
                left={0}
              />
              <BodyFigure
                side="back"
                targetSlugs={ALL_BACK_TARGETS}
                scale={allScale}
                top={(HEATMAP_SIZE - 400 * allScale) / 2}
                left={allBodyWidth}
              />
            </View>
          );
        })()}
      </View>
      <T
        variant="smallSemi"
        numberOfLines={1}
        style={[styles.label, selected && { color: colors.accent }]}>
        {label}
      </T>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  chip: {
    width: 90,
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingTop: 7,
    paddingBottom: 8,
    gap: 5,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipSelected: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accent,
  },
  heatmap: {
    width: HEATMAP_SIZE,
    height: HEATMAP_SIZE,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: '#11161c',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  allRow: {
    width: HEATMAP_SIZE,
    height: HEATMAP_SIZE,
  },
  label: {
    fontSize: 11.5,
    color: colors.textDim,
    textAlign: 'center',
  },
});
