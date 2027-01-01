import { useRef } from 'react';
import { Text as RNText, type StyleProp, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { useCountUp } from '../motion/count-up';
import { colors, type } from '../theme';

export type TextVariant = keyof typeof type;

export interface TextProps extends RNTextProps {
  variant?: TextVariant;
  color?: string;
  /** dim secondary color */
  dim?: boolean;
  muted?: boolean;
  accent?: boolean;
  center?: boolean;
  weight?: 'regular' | 'medium' | 'semibold' | 'bold';
  /** Count numeric content up once per mounted screen visit (full or fast revisit). */
  countUp?: boolean;
  /** Keep a live numeric value static (timers, steppers, etc.). */
  noCount?: boolean;
}

const weightMap = {
  regular: { fontWeight: '400' },
  medium: { fontWeight: '500' },
  semibold: { fontWeight: '600' },
  bold: { fontWeight: '700' },
} as const;

function textStyle(
  variant: TextVariant,
  color: string | undefined,
  dim: boolean | undefined,
  muted: boolean | undefined,
  accent: boolean | undefined,
  center: boolean | undefined,
  weight: TextProps['weight'],
  style: StyleProp<TextStyle>,
) {
  return [
    type[variant],
    // PULSE is a dark theme - light text is the default so no text ever
    // renders invisible on a dark surface. Override with dim/muted/accent
    // or an explicit `color` (e.g. dark text on lime buttons).
    { color: colors.text },
    dim && { color: colors.textDim },
    muted && { color: colors.textMuted },
    accent && { color: colors.accent },
    color && { color },
    center && { textAlign: 'center' as const },
    weight && weightMap[weight],
    style,
  ];
}

/** Plain static text - no motion hooks or subscriptions on the hot path. */
function StaticText({
  variant,
  color,
  dim,
  muted,
  accent,
  center,
  weight,
  style,
  children,
  countUp: _countUp,
  noCount: _noCount,
  ...rest
}: TextProps & { variant: TextVariant }) {
  return (
    <RNText style={textStyle(variant, color, dim, muted, accent, center, weight, style)} {...rest}>
      {children}
    </RNText>
  );
}

/** Numeric / count-up text - only these labels pay for animation hooks. */
function AnimatedMetricText({
  variant,
  color,
  dim,
  muted,
  accent,
  center,
  weight,
  style,
  children,
  countUp: _countUp,
  noCount: _noCount,
  ...rest
}: TextProps & { variant: TextVariant }) {
  const nodeRef = useRef<unknown>(null);
  const shownChildren = useCountUp(children, true, nodeRef);
  const a11yLabel =
    rest.accessibilityLabel ??
    (typeof children === 'string' || typeof children === 'number' ? String(children) : undefined);

  return (
    <RNText
      ref={nodeRef as never}
      accessibilityLabel={a11yLabel}
      style={textStyle(variant, color, dim, muted, accent, center, weight, style)}
      {...rest}>
      {shownChildren}
    </RNText>
  );
}

export function T(props: TextProps) {
  const variant = props.variant ?? 'body';
  const isNumericVariant = variant === 'num' || variant === 'numLg' || variant === 'numSm';
  const animateNumber = (isNumericVariant || Boolean(props.countUp)) && !props.noCount;
  if (animateNumber) return <AnimatedMetricText {...props} variant={variant} />;
  return <StaticText {...props} variant={variant} />;
}

/**
 * Drop-in metric label with the count-up treatment for typography variants
 * that are not `num*` (headings, badges, inline percentages, etc.).
 */
export function MotionMetric({
  value,
  variant = 'body',
  style,
  ...rest
}: { value: string; variant?: TextVariant; style?: StyleProp<TextStyle> } & RNTextProps) {
  return (
    <T
      variant={variant}
      countUp
      style={[type[variant], { color: colors.text, fontVariant: ['tabular-nums'] }, style]}
      accessibilityLabel={rest.accessibilityLabel ?? value}
      {...rest}>
      {value}
    </T>
  );
}
