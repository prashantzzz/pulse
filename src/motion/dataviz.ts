import { EASE, driveNumber } from './motion';

export { EASE } from './motion';

export interface StaggerDriveOptions {
  count: number;
  /** per-item duration (ms) */
  duration: number;
  /** ms between items */
  step?: number;
  /** delay before the first item */
  delay?: number;
  easing?: (t: number) => number;
  onItem: (index: number, eased: number) => void;
  onDone?: () => void;
}

/**
 * Drives N items with a left-to-right (index-ordered) stagger. Returns a
 * cancel function - always call it in the effect cleanup.
 */
export function staggerDrive(opts: StaggerDriveOptions): () => void {
  const { count } = opts;
  if (count <= 0) {
    opts.onDone?.();
    return () => {};
  }
  const step = opts.step ?? 45;
  const cancels: Array<() => void> = [];
  let pending = count;

  for (let i = 0; i < count; i += 1) {
    cancels.push(
      driveNumber({
        duration: opts.duration,
        delay: (opts.delay ?? 0) + i * step,
        easing: opts.easing ?? EASE.entrance,
        onUpdate: (t) => opts.onItem(i, t),
        onDone: () => {
          pending -= 1;
          if (pending === 0) opts.onDone?.();
        },
      }),
    );
  }

  return () => cancels.forEach((c) => c());
}
