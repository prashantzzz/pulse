export { MOTION } from './config';
export {
  EASE,
  useReducedMotion,
  prefersReducedMotionSync,
  driveNumber,
  initReducedMotionListener,
} from './motion';
export {
  MotionSession,
  useMotionPlay,
  useEntranceActive,
  type MotionPlayState,
} from './session';
export { MotionReveal, type RevealVariant } from './reveal';
export { useCountUp, parseMetric, formatMetric, type ParsedNumber } from './count-up';
export { usePop, useSweep, useRisingValue } from './primitives';
export { staggerDrive } from './dataviz';
