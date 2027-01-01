import { Ionicons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import {
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { T } from '../components/Text';
import { colors, radius, spacing, useAccent } from '../theme';
import { useWalkthrough, type WalkthroughRect } from './context';

const FULL_INSET = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

interface Hole {
  x: number;
  y: number;
  w: number;
  h: number;
}

function clampHole(rect: WalkthroughRect, winW: number, winH: number, pad = 6): Hole {
  const x = Math.max(0, Math.floor(rect.x - pad));
  const y = Math.max(0, Math.floor(rect.y - pad));
  const right = Math.min(Math.ceil(winW), Math.ceil(rect.x + rect.width + pad));
  const bottom = Math.min(Math.ceil(winH), Math.ceil(rect.y + rect.height + pad));
  return {
    x,
    y,
    w: Math.max(0, right - x),
    h: Math.max(0, bottom - y),
  };
}

/**
 * Partition the screen into rectangles that cover everything except the given
 * holes. Works for one hole (target) or two holes (target + active tab icon).
 */
function buildDimBlocks(holes: Hole[], winW: number, winH: number) {
  const blocks: Hole[] = [];
  const visible = holes.filter((h) => h.w > 0 && h.h > 0);
  if (visible.length === 0) return [{ x: 0, y: 0, w: winW, h: winH }];
  const ys = Array.from(
    new Set([0, winH, ...visible.flatMap((h) => [h.y, h.y + h.h])]),
  )
    .filter((y) => y >= 0 && y <= winH)
    .sort((a, b) => a - b);

  for (let i = 0; i < ys.length - 1; i += 1) {
    const y = ys[i];
    const bottom = ys[i + 1];
    if (bottom - y <= 0.5) continue;
    const active = visible
      .filter((h) => h.y <= y + 0.5 && h.y + h.h >= bottom - 0.5)
      .sort((a, b) => a.x - b.x);
    let x = 0;
    for (const h of active) {
      if (h.x > x + 0.5) {
        blocks.push({ x, y, w: h.x - x, h: bottom - y });
      }
      x = Math.max(x, h.x + h.w);
    }
    if (x < winW - 0.5) {
      blocks.push({ x, y, w: winW - x, h: bottom - y });
    }
  }
  return blocks;
}

function DimBlock({
  style,
  onPress,
  dim = true,
}: {
  style: object;
  onPress?: () => void;
  /** When false the block is an invisible touch shield (keeps the spotlight lit). */
  dim?: boolean;
}) {
  return (
    <Pressable
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onPress={onPress ?? (() => {})}
      style={[dim && styles.dim, style]}
    />
  );
}

export function WalkthroughOverlay() {
  useAccent();
  const {
    active,
    stepIndex,
    step,
    totalSteps,
    targetRect,
    navRect,
    navBarRect,
    overlayVisible,
    next,
    back,
    close,
    refreshTarget,
  } = useWalkthrough();
  const { width: winW, height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  }, [active, back]);

  // Re-measure after viewport changes (e.g. rotation). Layout changes on the
  // target itself trigger measurements through WalkthroughTarget.onLayout.
  useEffect(() => {
    if (!active) return;
    refreshTarget();
  }, [active, winW, winH, refreshTarget]);

  // Render the whole overlay only once every spotlight rect is measured and
  // stable. This keeps the cutout pre-rendered instead of appearing/sliding
  // across the highlighted section during transitions or scrolls.
  if (!active || !step || !overlayVisible) return null;

  const isTabScreen = step.screen !== 'settings';
  const needsNavHole = isTabScreen;
  const navBarTop = navBarRect ? navBarRect.y : winH - (insets.bottom + 96);
  const bottomReserve = isTabScreen
    ? Math.max(insets.bottom + 16, winH - navBarTop + 14)
    : insets.bottom + 16;
  const cardWidth = Math.min(winW - 32, 360);
  const popupLeft = Math.max(16, (winW - cardWidth) / 2);

  const hole = targetRect ? clampHole(targetRect, winW, winH) : null;
  const hasHole = Boolean(hole && hole.w > 2 && hole.h > 2);
  const navHole = navRect ? clampHole(navRect, winW, winH, 5) : null;
  const hasNavHole = Boolean(navHole && navHole.w > 2 && navHole.h > 2);

  // On tab screens wait for both the section target and the active nav icon so
  // the spotlight never appears without the lit navigation icon.
  const spotlightVisible = hasHole && (!needsNavHole || hasNavHole);
  const holes: Hole[] = [];
  if (spotlightVisible && hole) holes.push(hole);
  if (spotlightVisible && needsNavHole && navHole) holes.push(navHole);
  const dimBlocks = spotlightVisible ? buildDimBlocks(holes, winW, winH) : [];

  const stepIsLast = stepIndex >= totalSteps - 1;

  return (
    <View pointerEvents="box-none" style={styles.root}>
      {!spotlightVisible ? (
        // Keep transitions/scroll animations visible while still blocking
        // accidental background taps.
        <DimBlock dim={false} style={FULL_INSET} />
      ) : (
        <>
          {dimBlocks.map((block, index) => (
            <DimBlock
              key={`dim-${index}`}
              style={{
                position: 'absolute',
                left: block.x,
                top: block.y,
                width: block.w,
                height: block.h,
              }}
            />
          ))}
          {hole && !step.interactive ? (
            // Invisible blocker: intercepts taps on the lit target without
            // dimming it. Interactive steps pass taps through to the target.
            <DimBlock
              dim={false}
              style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }}
            />
          ) : null}
          {needsNavHole && navHole ? (
            // The active nav icon is lit for orientation, but navigation stays
            // locked to the tour controls.
            <DimBlock
              dim={false}
              style={{ left: navHole.x, top: navHole.y, width: navHole.w, height: navHole.h }}
            />
          ) : null}
        </>
      )}

      <View
        style={[
          styles.card,
          {
            left: popupLeft,
            bottom: bottomReserve,
            width: cardWidth,
            borderColor: `${colors.accent}55`,
            backgroundColor: colors.surface,
          },
        ]}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1, gap: 3 }}>
            <T variant="micro" accent style={styles.stepMeta}>
              STEP {stepIndex + 1} OF {totalSteps}
            </T>
            <T variant="h3" style={{ fontSize: 18 }}>
              {step.title}
            </T>
          </View>
          <Pressable
            onPress={close}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close tutorial"
            style={styles.closeBtn}>
            <Ionicons name="close" size={18} color={colors.textDim} />
          </Pressable>
        </View>

        <T variant="small" dim style={styles.bodyText}>
          {step.body}
        </T>

        <View style={styles.footer}>
          <View style={styles.dots} accessibilityLabel={`Step ${stepIndex + 1} of ${totalSteps}`}>
            {Array.from({ length: totalSteps }).map((_, i) => (
              <View
                key={i}
                style={[
                  styles.dot,
                  i === stepIndex && styles.dotActive,
                  { backgroundColor: i === stepIndex ? colors.accent : colors.surface3 },
                ]}
              />
            ))}
          </View>
          <View style={styles.actions}>
            {stepIndex > 0 ? (
              <Pressable
                onPress={back}
                accessibilityRole="button"
                accessibilityLabel="Previous step"
                style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.7 }]}>
                <T variant="smallSemi" dim>
                  Back
                </T>
              </Pressable>
            ) : null}
            <Pressable
              onPress={next}
              accessibilityRole="button"
              accessibilityLabel={stepIsLast ? 'Finish tutorial' : 'Next step'}
              style={({ pressed }) => [
                styles.nextBtn,
                { backgroundColor: colors.accent },
                pressed && { opacity: 0.86 },
              ]}>
              <T variant="smallSemi" style={{ color: colors.bg }}>
                {stepIsLast ? 'Finish' : 'Next'}
              </T>
              {!stepIsLast ? (
                <Ionicons name="arrow-forward" size={14} color={colors.bg} />
              ) : null}
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...FULL_INSET,
    zIndex: 9999,
    elevation: 40,
  },
  dim: {
    position: 'absolute',
    backgroundColor: 'rgba(5, 7, 10, 0.8)',
  },
  card: {
    position: 'absolute',
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
    ...Platform.select({
      android: { elevation: 18 },
      ios: {
        shadowColor: '#000',
        shadowOpacity: 0.45,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 8 },
      },
      default: { boxShadow: '0 16px 40px rgba(0, 0, 0, 0.55)' } as object,
    }),
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  stepMeta: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface3,
    marginTop: -2,
    marginRight: -2,
  },
  bodyText: {
    lineHeight: 19,
    fontSize: 13.5,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 2,
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 1,
    flexWrap: 'nowrap',
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  dotActive: {
    width: 14,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
  },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
});
