import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { T } from '../components/Text';
import { useAnimatedValue } from '../lib/useAnimatedValue';
import { colors, radius, spacing, useAccent } from '../theme';
import { useWalkthrough, type WalkthroughRect } from './context';

const FULL_INSET = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

function clampHole(rect: WalkthroughRect, winW: number, winH: number, pad = 6) {
  const x = Math.max(0, rect.x - pad);
  const y = Math.max(0, rect.y - pad);
  const right = Math.min(winW, rect.x + rect.width + pad);
  const bottom = Math.min(winH, rect.y + rect.height + pad);
  return {
    x,
    y,
    w: Math.max(0, right - x),
    h: Math.max(0, bottom - y),
  };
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
  const { active, stepIndex, step, totalSteps, targetRect, next, back, close, refreshTarget } =
    useWalkthrough();
  const { width: winW, height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const stepId = step?.id ?? '';
  const [cardLayout, setCardLayout] = useState<{ stepId: string; height: number }>({
    stepId: '',
    height: 0,
  });
  const cardHeight = cardLayout.stepId === stepId ? cardLayout.height : 0;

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

  const isTabScreen = !step || step.screen !== 'settings';
  const topReserve = insets.top + 10;
  const bottomReserve = insets.bottom + (isTabScreen ? 96 : 16);
  const cardWidth = Math.min(winW - 32, 360);
  const estimatedCardHeight = cardHeight || 232;

  const hole = targetRect ? clampHole(targetRect, winW, winH) : null;
  const hasHole = Boolean(hole && hole.w > 2 && hole.h > 2);
  const gap = 14;

  let popupTop = Math.max(topReserve, (winH - estimatedCardHeight) / 2);
  if (hole && hasHole) {
    const belowTop = hole.y + hole.h + gap;
    const spaceBelow = winH - bottomReserve - belowTop;
    const spaceAbove = hole.y - topReserve - gap;
    if (spaceBelow >= estimatedCardHeight) {
      popupTop = belowTop;
    } else if (spaceAbove >= estimatedCardHeight) {
      popupTop = hole.y - gap - estimatedCardHeight;
    } else if (spaceBelow >= spaceAbove) {
      popupTop = belowTop;
    } else {
      popupTop = hole.y - gap - estimatedCardHeight;
    }
  }
  const maxPopupTop = Math.max(topReserve, winH - bottomReserve - estimatedCardHeight);
  popupTop = Math.min(Math.max(popupTop, topReserve), maxPopupTop);
  const popupLeft = Math.max(16, (winW - cardWidth) / 2);
  const popupTopAnim = useAnimatedValue(popupTop);

  // Glide the popup to its new anchor when the spotlight settles or the screen
  // changes, instead of teleporting.
  useEffect(() => {
    if (!active || !step) return;
    popupTopAnim.stopAnimation();
    Animated.timing(popupTopAnim, {
      toValue: popupTop,
      duration: 230,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
    return () => popupTopAnim.stopAnimation();
  }, [active, step, popupTop, popupTopAnim]);

  if (!active || !step) return null;

  const stepIsLast = stepIndex >= totalSteps - 1;

  return (
    <View pointerEvents="box-none" style={styles.root}>
      {!hasHole ? (
        // No dim while the target is being measured or scrolled into view: the
        // screen transition/scroll stays clearly visible, while an invisible
        // shield still blocks accidental background taps.
        <DimBlock dim={false} style={FULL_INSET} />
      ) : (
        hole && (
          <>
            {hole.y > 0 ? <DimBlock style={{ left: 0, top: 0, right: 0, height: hole.y }} /> : null}
            {hole.y + hole.h < winH ? (
              <DimBlock style={{ left: 0, top: hole.y + hole.h, right: 0, bottom: 0 }} />
            ) : null}
            {hole.x > 0 ? (
              <DimBlock style={{ left: 0, top: hole.y, width: hole.x, height: hole.h }} />
            ) : null}
            {hole.x + hole.w < winW ? (
              <DimBlock style={{ left: hole.x + hole.w, top: hole.y, right: 0, height: hole.h }} />
            ) : null}
            {!step.interactive ? (
              // Invisible blocker: keeps background taps off the lit target
              // without putting any dim layer over it.
              <DimBlock
                dim={false}
                style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }}
              />
            ) : null}
          </>
        )
      )}

      <Animated.View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0 && (cardLayout.stepId !== stepId || Math.abs(h - cardLayout.height) > 1)) {
            setCardLayout({ stepId, height: h });
          }
        }}
        style={[
          styles.card,
          {
            left: popupLeft,
            top: popupTopAnim,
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
      </Animated.View>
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
