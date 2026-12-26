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
  /** Count numeric content up once on the screen's first visit. */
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

export function T({
  variant = 'body',
  color,
  dim,
  muted,
  accent,
  center,
  weight,
  countUp,
  noCount,
  style,
  children,
  ...rest
}: TextProps) {
  const nodeRef = useRef<unknown>(null);
  const isNumericVariant = variant === 'num' || variant === 'numLg' || variant === 'numSm';
  const animateNumber = (isNumericVariant || Boolean(countUp)) && !noCount;
  const shownChildren = useCountUp(children, animateNumber, nodeRef);
  const a11yLabel =
    rest.accessibilityLabel ??
    (animateNumber && (typeof children === 'string' || typeof children === 'number')
      ? String(children)
      : undefined);

  return (
    <RNText
      ref={nodeRef as never}
      accessibilityLabel={a11yLabel}
      style={[
        type[variant],
        // PULSE is a dark theme - light text is the default so no text ever
        // renders invisible on a dark surface. Override with dim/muted/accent
        // or an explicit `color` (e.g. dark text on lime buttons).
        { color: colors.text },
        dim && { color: colors.textDim },
        muted && { color: colors.textMuted },
        accent && { color: colors.accent },
        color && { color },
        center && { textAlign: 'center' },
        weight && weightMap[weight],
        style,
      ]}
      {...rest}>
      {shownChildren}
    </RNText>
  );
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
