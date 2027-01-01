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
  useEntranceMode,
  type MotionPlayState,
} from './session';
export { MotionReveal, type RevealVariant } from './reveal';
export {
  MOTION as MOTION_TOKENS,
  resolveMotionMode,
  motionDuration,
  motionDelay,
  motionTravel,
  motionStagger,
  type MotionMode,
} from './config';
export { useCountUp, parseMetric, formatMetric, type ParsedNumber } from './count-up';
export { usePop, useSweep, useRisingValue } from './primitives';
export { staggerDrive } from './dataviz';
