/**
 */
export { PROMO, PROMO_ENABLED } from './config';
export type { PromoMotionMode } from './config';

export { PromoRoot } from './director';

export {
  PromoReveal,
  PromoScreen,
  PromoPlayProvider,
  PromoCompactProvider,
  resetPromoSequence,
  usePromoPlay,
  usePromoCompact,
} from './reveal';
export type { RevealVariant, PromoPlayState } from './reveal';

export { usePromoMotion, usePromoPop, useSweep, useRisingAnims } from './primitives';
export { useSwipeTrail } from './swipe-trail';

export { PromoMetric, usePromoCountUp, parseMetric, formatMetric } from './metric';
export type { ParsedNumber } from './metric';

export { EASE, useReducedMotion, prefersReducedMotionSync, driveNumber } from './motion';
export { staggerDrive, setCssTransition, clearCssTransition } from './dataviz';

export { applyPromoData, forcePromoAuth, resetPromoData } from './install';
