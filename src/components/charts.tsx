import { useEffect, useRef } from 'react';
import { Animated, Platform, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient as SvgLinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

import { MOTION, motionDelay, motionDuration, motionStagger } from '../motion/config';
import { EASE, driveNumber, useReducedMotion } from '../motion/motion';
import { staggerDrive } from '../motion/dataviz';
import { useCountUp } from '../motion/count-up';
import { useEntranceActive, useEntranceMode } from '../motion/session';
import { useAnimatedValue } from '../lib/useAnimatedValue';
import { colors } from '../theme';

const AnimatedRect = Animated.createAnimatedComponent(Rect);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

function niceMax(v: number): number {
  if (v <= 0) return 10;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const nice = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return nice * pow;
}

/** Conservative path length estimate for SVG stroke-dash draw-on reveals. */
function estimatePathLength(pts: { x: number; y: number }[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return Math.max(8, len * 1.12);
}

// ---------------------------------------------------------------------------
// Web-only DOM chart reveals (proven on react-native-web)
// ---------------------------------------------------------------------------

type SvgHost = { querySelector: (selector: string) => Element | null };

function svgHost(ref: { current: unknown }): SvgHost | null {
  if (Platform.OS !== 'web') return null;
  const node = ref.current as SvgHost | null;
  if (!node || typeof node.querySelector !== 'function') return null;
  return node;
}

/** Bars rise from the baseline one after another, left-to-right. */
function useBarReveal(active: boolean, dataKey: string, reduced: boolean) {
  const host = useRef<unknown>(null);
  const prevKey = useRef('');
  const prevHeights = useRef<number[]>([]);
  const mode = useEntranceMode();

  useEffect(() => {
    if (!active || reduced) return;
    const node = svgHost(host);
    if (!node) return;
    const svg = node.querySelector('svg');
    if (!svg) return;
    const rects = Array.from(svg.querySelectorAll('rect')) as SVGRectElement[];
    if (!rects.length) return;

    const finals = rects.map((r) => ({
      y: Number(r.getAttribute('y') ?? 0),
      h: Number(r.getAttribute('height') ?? 0),
    }));
    const isUpdate = prevKey.current !== '' && prevKey.current !== dataKey;
    const froms =
      isUpdate && prevHeights.current.length === finals.length ? prevHeights.current : finals.map(() => 0);
    prevKey.current = dataKey;
    prevHeights.current = finals.map((f) => f.h);

    const n = rects.length;
    const baseStep = isUpdate ? 16 : Math.min(110, Math.max(22, 760 / Math.max(1, n)));
    const step = motionStagger(mode, baseStep);
    const baseDuration = isUpdate ? 380 : Math.min(520, baseStep * 3.2);
    const duration = motionDuration(mode, baseDuration);
    return staggerDrive({
      count: n,
      duration,
      step,
      delay: motionDelay(mode, isUpdate ? 120 : 350),
      easing: EASE.entrance,
      onItem: (i, t) => {
        const f = finals[i];
        if (!f) return;
        const from = froms[i] ?? 0;
        const h = from + (f.h - from) * t;
        rects[i].setAttribute('height', String(Math.max(0, h)));
        rects[i].setAttribute('y', String(f.y + (f.h - h)));
      },
    });
  }, [active, dataKey, reduced, mode]);

  return host;
}

/** Line draws left-to-right; area fades in after it; dots pop in sync. */
function useLineReveal(active: boolean, dataKey: string, reduced: boolean) {
  const host = useRef<unknown>(null);
  const prevKey = useRef('');
  const mode = useEntranceMode();

  useEffect(() => {
    if (!active || reduced) return;
    const node = svgHost(host);
    if (!node) return;
    const svg = node.querySelector('svg');
    if (!svg) return;
    const paths = Array.from(svg.querySelectorAll('path')) as SVGPathElement[];
    if (!paths.length) return;
    const area = paths.find((p) => (p.getAttribute('fill') ?? '').startsWith('url(')) ?? null;
    const line = paths.filter((p) => p.getAttribute('fill') === 'none').pop() ?? null;
    if (!line) return;
    const dots = Array.from(svg.querySelectorAll('circle')) as SVGCircleElement[];

    let length = 0;
    try {
      length = (line as unknown as { getTotalLength?: () => number }).getTotalLength?.() ?? 0;
    } catch {
      length = 0;
    }

    const isUpdate = prevKey.current !== '' && prevKey.current !== dataKey;
    prevKey.current = dataKey;

    if (length > 0) {
      line.style.strokeDasharray = `${length}`;
      line.style.strokeDashoffset = `${length}`;
    }
    if (area) area.style.opacity = '0';
    dots.forEach((d) => {
      d.style.opacity = '0';
      d.style.transformBox = 'fill-box';
      d.style.transformOrigin = 'center';
      d.style.transform = 'scale(0.2)';
    });

    const xs = dots.map((d) => Number(d.getAttribute('cx') ?? 0));
    const minX = xs.length ? Math.min(...xs) : 0;
    const spanX = xs.length ? Math.max(1, Math.max(...xs) - minX) : 1;

    const settleDots = () => {
      dots.forEach((d) => {
        d.style.opacity = '';
        d.style.transform = '';
        d.style.transformBox = '';
        d.style.transformOrigin = '';
      });
    };

    const restore = () => {
      if (length > 0) {
        line.style.strokeDasharray = '';
        line.style.strokeDashoffset = '';
      }
      if (area) area.style.opacity = '';
      settleDots();
    };

    const cancel = driveNumber({
      duration: motionDuration(mode, isUpdate ? 520 : MOTION.duration.chart + 100),
      delay: motionDelay(mode, isUpdate ? 120 : 380),
      easing: EASE.sweep,
      onUpdate: (t) => {
        if (length > 0) line.style.strokeDashoffset = `${length * (1 - t)}`;
        if (area) area.style.opacity = String(Math.max(0, Math.min(1, (t - 0.45) / 0.5)));
        dots.forEach((d, i) => {
          const frac = (xs[i] - minX) / spanX;
          const local = Math.max(0, Math.min(1, (t - frac * 0.85) / 0.15));
          d.style.opacity = String(local);
          d.style.transform = `scale(${(0.2 + 0.8 * local).toFixed(3)})`;
        });
      },
      onDone: restore,
    });

    return () => {
      cancel();
      restore();
    };
  }, [active, dataKey, reduced, mode]);

  return host;
}

/** Donut segments fill from zero one color after another. */
function useDonutReveal(active: boolean, dataKey: string, reduced: boolean) {
  const host = useRef<unknown>(null);
  const prevKey = useRef('');
  const mode = useEntranceMode();

  useEffect(() => {
    if (!active || reduced) return;
    const node = svgHost(host);
    if (!node) return;
    const svg = node.querySelector('svg');
    if (!svg) return;
    const circles = Array.from(svg.querySelectorAll('circle')) as SVGCircleElement[];
    if (!circles.length) return;

    const finals = circles.map((c) => {
      const offset = Number(c.getAttribute('stroke-dashoffset') ?? 0);
      const dash = String(c.getAttribute('stroke-dasharray') ?? '0 0');
      const len = Number(dash.split(' ')[0] ?? '0') || 0;
      return { offset, len };
    });

    const isUpdate = prevKey.current !== '' && prevKey.current !== dataKey;
    prevKey.current = dataKey;
    const restore = () => finals.forEach((f, i) => circles[i].setAttribute('stroke-dashoffset', String(f.offset)));

    const cancel = staggerDrive({
      count: circles.length,
      duration: motionDuration(mode, isUpdate ? 360 : 420),
      step: motionStagger(mode, isUpdate ? 80 : 150),
      delay: motionDelay(mode, isUpdate ? 120 : 400),
      easing: EASE.entrance,
      onItem: (i, t) => {
        const f = finals[i];
        if (!f) return;
        circles[i].setAttribute('stroke-dashoffset', String(f.offset + f.len * (1 - t)));
      },
      onDone: restore,
    });

    return () => {
      cancel();
      restore();
    };
  }, [active, dataKey, reduced, mode]);

  return host;
}

/** Single-path sparkline draws left-to-right. */
function useSparkReveal(active: boolean, dataKey: string, reduced: boolean) {
  const host = useRef<unknown>(null);
  const mode = useEntranceMode();

  useEffect(() => {
    if (!active || reduced) return;
    const node = svgHost(host);
    if (!node) return;
    const svg = node.querySelector('svg');
    if (!svg) return;
    const path = svg.querySelector('path') as SVGPathElement | null;
    if (!path) return;

    let length = 0;
    try {
      length = (path as unknown as { getTotalLength?: () => number }).getTotalLength?.() ?? 0;
    } catch {
      length = 0;
    }
    if (length <= 0) return;

    path.style.strokeDasharray = `${length}`;
    path.style.strokeDashoffset = `${length}`;

    const restore = () => {
      path.style.strokeDasharray = '';
      path.style.strokeDashoffset = '';
    };

    const cancel = driveNumber({
      duration: motionDuration(mode, 560),
      delay: motionDelay(mode, 250),
      easing: EASE.sweep,
      onUpdate: (t) => {
        path.style.strokeDashoffset = `${length * (1 - t)}`;
      },
      onDone: restore,
    });

    return () => {
      cancel();
      restore();
    };
  }, [active, dataKey, reduced, mode]);

  return host;
}

// ---------------------------------------------------------------------------
// Native SVG reveal primitives
// ---------------------------------------------------------------------------

function useNativeSweep(
  enabled: boolean,
  dataKey: string,
  duration: number,
  delay: number,
  easing: (t: number) => number,
) {
  const native = Platform.OS !== 'web';
  const mode = useEntranceMode();
  const anim = useAnimatedValue(enabled && native ? 0 : 1);
  const resolvedDuration = motionDuration(mode, duration);
  const resolvedDelay = motionDelay(mode, delay);

  useEffect(() => {
    if (!enabled || !native) {
      anim.setValue(1);
      return;
    }
    anim.stopAnimation();
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: resolvedDuration,
      delay: resolvedDelay,
      easing,
      useNativeDriver: false,
    }).start();
    return () => anim.stopAnimation();
  }, [enabled, native, dataKey, anim, resolvedDuration, resolvedDelay, easing]);

  return anim;
}

function NativeBar({
  x,
  y,
  width,
  height: h,
  rx,
  fill,
  baseline,
  delay,
  duration,
  dataKey,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
  fill: string;
  baseline: number;
  delay: number;
  duration: number;
  dataKey: string;
}) {
  const anim = useAnimatedValue(0);
  const mode = useEntranceMode();
  const resolvedDuration = motionDuration(mode, duration);
  const resolvedDelay = motionDelay(mode, delay);

  useEffect(() => {
    anim.stopAnimation();
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: resolvedDuration,
      delay: resolvedDelay,
      easing: EASE.entrance,
      useNativeDriver: false,
    }).start();
    return () => anim.stopAnimation();
  }, [anim, resolvedDelay, resolvedDuration, dataKey]);

  return (
    <AnimatedRect
      x={x}
      rx={rx}
      fill={fill}
      y={anim.interpolate({ inputRange: [0, 1], outputRange: [baseline, y] })}
      height={anim.interpolate({ inputRange: [0, 1], outputRange: [0, h] })}
      width={width}
    />
  );
}

function NativeDonutSegment({
  cx,
  cy,
  r,
  thickness,
  color,
  offset,
  len,
  c,
  delay,
  duration,
  dataKey,
}: {
  cx: number;
  cy: number;
  r: number;
  thickness: number;
  color: string;
  offset: number;
  len: number;
  c: number;
  delay: number;
  duration: number;
  dataKey: string;
}) {
  const anim = useAnimatedValue(0);
  const mode = useEntranceMode();
  const resolvedDuration = motionDuration(mode, duration);
  const resolvedDelay = motionDelay(mode, delay);

  useEffect(() => {
    anim.stopAnimation();
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: resolvedDuration,
      delay: resolvedDelay,
      easing: EASE.entrance,
      useNativeDriver: false,
    }).start();
    return () => anim.stopAnimation();
  }, [anim, resolvedDelay, resolvedDuration, dataKey]);

  return (
    <AnimatedCircle
      cx={cx}
      cy={cy}
      r={r}
      stroke={color}
      strokeWidth={thickness}
      fill="none"
      strokeDasharray={`${Math.max(0, len)} ${c}`}
      strokeDashoffset={anim.interpolate({ inputRange: [0, 1], outputRange: [offset + len, offset] })}
      strokeLinecap="round"
    />
  );
}

// ---------------------------------------------------------------------------
// Line chart with gradient fill
// ---------------------------------------------------------------------------

export function LineChart({
  data,
  labels,
  width,
  height = 150,
  color = colors.accent,
  fillColor = colors.accent,
  showDots = true,
  showGrid = true,
  baseline = 0,
}: {
  data: number[];
  labels?: string[];
  width: number;
  height?: number;
  color?: string;
  fillColor?: string;
  showDots?: boolean;
  showGrid?: boolean;
  baseline?: number;
}) {
  const padX = 8;
  const padTop = 12;
  const padBottom = labels ? 22 : 8;
  const max = Math.max(niceMax(Math.max(...data, baseline)), 1);
  const min = Math.min(0, baseline);
  const range = max - min || 1;

  // Every data index maps to a fixed slot across the full time range, so a
  // point is drawn at its real position on the x-axis. Zero values mean "no
  // data that period" - they're skipped entirely: the line is ONE continuous
  // path through the logged points (bridging rest periods), so it never breaks
  // into disconnected fragments and never dips to zero.
  const pts = data.map((v, i) => ({
    x: padX + (i / Math.max(1, data.length - 1)) * (width - padX * 2),
    y: padTop + (1 - (v - min) / range) * (height - padTop - padBottom),
  }));

  const dataPts = pts.filter((_, i) => data[i] > 0);
  const line = smoothPath(dataPts);
  const area =
    dataPts.length > 1
      ? `${line} L ${dataPts[dataPts.length - 1].x} ${height - padBottom} L ${dataPts[0].x} ${height - padBottom} Z`
      : null;

  const dataKey = data.join(',');
  const active = useEntranceActive();
  const reduced = useReducedMotion();
  const revealHost = useLineReveal(active, dataKey, reduced);
  const progress = useNativeSweep(active && !reduced, dataKey, MOTION.duration.chart + 100, 380, EASE.sweep);
  const animatedNative = active && !reduced && Platform.OS !== 'web';
  const lineLen = estimatePathLength(dataPts);
  const xs = dataPts.map((p) => p.x);
  const minX = xs.length ? Math.min(...xs) : 0;
  const spanX = Math.max(1, (xs.length ? Math.max(...xs) : 0) - minX);

  // Nothing logged in this time range - show a clear message instead of an
  // empty grid so the chart never looks like it failed to render.
  if (dataPts.length === 0) {
    return (
      <Svg width={width} height={height}>
        <SvgText
          x={width / 2}
          y={height / 2}
          fontSize={12}
          fill={colors.textMuted}
          textAnchor="middle"
          fontFamily="Inter_500Medium">
          No workouts logged in this period
        </SvgText>
      </Svg>
    );
  }

  const gridLines = [0.25, 0.5, 0.75].map((f) => padTop + f * (height - padTop - padBottom));

  const chart = (
    <Svg width={width} height={height}>
      <Defs>
        <SvgLinearGradient id="linefill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={fillColor} stopOpacity="0.35" />
          <Stop offset="1" stopColor={fillColor} stopOpacity="0" />
        </SvgLinearGradient>
      </Defs>
      {showGrid
        ? gridLines.map((y, i) => (
            <Path
              key={i}
              d={`M ${padX} ${y} L ${width - padX} ${y}`}
              stroke={colors.border}
              strokeWidth={1}
              strokeDasharray={i === 1 ? '3 5' : undefined}
            />
          ))
        : null}
      {area ? (
        animatedNative ? (
          <AnimatedPath
            d={area}
            fill="url(#linefill)"
            opacity={progress.interpolate({
              inputRange: [0.45, 0.95],
              outputRange: [0, 1],
              extrapolate: 'clamp',
            })}
          />
        ) : (
          <Path d={area} fill="url(#linefill)" />
        )
      ) : null}
      {line ? (
        animatedNative ? (
          <AnimatedPath
            d={line}
            stroke={color}
            strokeWidth={2.5}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${lineLen} ${lineLen}`}
            strokeDashoffset={progress.interpolate({ inputRange: [0, 1], outputRange: [lineLen, 0] })}
          />
        ) : (
          <Path d={line} stroke={color} strokeWidth={2.5} fill="none" strokeLinecap="round" />
        )
      ) : null}
      {showDots
        ? pts.map((p, i) => {
            if (!(data[i] > 0)) return null;
            if (animatedNative) {
              const frac = (p.x - minX) / spanX;
              const a = Math.min(0.98, frac * 0.85);
              const b = Math.min(1, a + 0.15);
              return (
                <AnimatedCircle
                  key={i}
                  cx={p.x}
                  cy={p.y}
                  r={3.2}
                  fill={colors.bg}
                  stroke={color}
                  strokeWidth={2}
                  opacity={progress.interpolate({ inputRange: [a, b], outputRange: [0, 1], extrapolate: 'clamp' })}
                />
              );
            }
            return <Circle key={i} cx={p.x} cy={p.y} r={3.2} fill={colors.bg} stroke={color} strokeWidth={2} />;
          })
        : null}
      {labels
        ? labels.map((l, i) =>
            i % Math.ceil(labels.length / 6) === 0 || i === labels.length - 1 ? (
              <SvgText
                key={i}
                x={pts[i]?.x ?? padX}
                y={height - 6}
                fontSize={10}
                fill={colors.textMuted}
                textAnchor="middle"
                fontFamily="Inter_500Medium">
                {l}
              </SvgText>
            ) : null,
          )
        : null}
    </Svg>
  );

  if (active && Platform.OS === 'web') {
    return <View ref={revealHost as never}>{chart}</View>;
  }
  return chart;
}

// ---------------------------------------------------------------------------
// Rounded bar chart
// ---------------------------------------------------------------------------

export function BarChart({
  data,
  width,
  height = 130,
  color = colors.accent,
  highlight,
  showValues,
}: {
  data: { label: string; value: number }[];
  width: number;
  height?: number;
  color?: string;
  /** index to highlight */
  highlight?: number;
  showValues?: boolean;
}) {
  const padBottom = 20;
  const padTop = showValues ? 16 : 8;
  const max = Math.max(...data.map((d) => d.value), 1);
  const n = data.length || 1;
  const availW = Math.max(10, width - 16);
  const minGap = n > 25 ? 1.5 : n > 12 ? 3 : 6;
  const rawBarW = (availW - (n - 1) * minGap) / n;
  const barW = Math.max(2.5, Math.min(26, rawBarW));
  const gap = n > 1 ? (availW - barW * n) / (n - 1) : 0;

  // Smart label thinning: show max 6-8 labels evenly across the axis
  const labelInterval = n <= 8 ? 1 : n <= 16 ? 2 : n <= 30 ? 4 : Math.ceil(n / 6);

  const dataKey = data.map((d) => d.value).join(',');
  const active = useEntranceActive();
  const reduced = useReducedMotion();
  const revealHost = useBarReveal(active, dataKey, reduced);
  const animatedNative = active && !reduced && Platform.OS !== 'web';
  const step = Math.min(110, Math.max(22, 760 / Math.max(1, data.length)));
  const duration = Math.min(520, Math.max(240, step * 3.2));
  const baseline = height - padBottom;

  const chart = (
    <Svg width={width} height={height}>
      <Defs>
        <SvgLinearGradient id="barfill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors.accent} />
          <Stop offset="1" stopColor={colors.accentDim} />
        </SvgLinearGradient>
        <SvgLinearGradient id="barfill-dim" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#3A4150" />
          <Stop offset="1" stopColor="#232830" />
        </SvgLinearGradient>
      </Defs>
      {data.map((d, i) => {
        const h = d.value > 0 ? Math.max(4, (d.value / max) * (height - padTop - padBottom)) : 3;
        const x = 8 + i * (barW + gap);
        const y = height - padBottom - h;
        const activeBar = highlight == null || highlight === i;
        const useGrad = highlight == null || highlight === i;
        const showLabel = i % labelInterval === 0 || i === n - 1;
        const fill = useGrad && activeBar ? 'url(#barfill)' : 'url(#barfill-dim)';

        return (
          <G key={i}>
            {animatedNative ? (
              <NativeBar
                x={x}
                y={y}
                width={barW}
                height={h}
                rx={barW > 4 ? barW / 2.4 : 1}
                fill={fill}
                baseline={baseline}
                delay={320 + i * step}
                duration={duration}
                dataKey={dataKey}
              />
            ) : (
              <Rect
                x={x}
                y={y}
                width={barW}
                height={h}
                rx={barW > 4 ? barW / 2.4 : 1}
                fill={fill}
              />
            )}
            {showValues && (n <= 12 || showLabel) ? (
              <SvgText
                x={x + barW / 2}
                y={y - 6}
                fontSize={9}
                fill={activeBar ? colors.accent : colors.textMuted}
                textAnchor="middle"
                fontFamily="SpaceGrotesk_600SemiBold">
                {d.value >= 1000 ? `${Math.round(d.value / 1000)}k` : d.value}
              </SvgText>
            ) : null}
            {showLabel ? (
              <SvgText
                x={x + barW / 2}
                y={height - 6}
                fontSize={9.5}
                fill={i === highlight ? colors.text : colors.textMuted}
                textAnchor="middle"
                fontFamily="Inter_500Medium">
                {d.label}
              </SvgText>
            ) : null}
          </G>
        );
      })}
    </Svg>
  );

  if (active && Platform.OS === 'web') {
    return <View ref={revealHost as never}>{chart}</View>;
  }
  return chart;
}

// ---------------------------------------------------------------------------
// Donut chart
// ---------------------------------------------------------------------------

export function DonutChart({
  segments,
  size = 160,
  thickness = 22,
  centerValue,
  centerLabel,
  gap = 0.03,
}: {
  segments: { label: string; value: number; color: string }[];
  size?: number;
  thickness?: number;
  centerValue?: string;
  centerLabel?: string;
  gap?: number;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  // Precompute each segment's stroke offset so no variable is mutated during
  // render (offset = circumference - accumulated arc length - segment length).
  const { offsets } = segments.reduce(
    (state, seg) => {
      const frac = seg.value / total;
      const len = Math.max(0, c * frac - (gap > 0 ? c * gap : 0));
      state.offsets.push(c - state.acc - len);
      state.acc += c * frac;
      return state;
    },
    { acc: 0, offsets: [] as number[] },
  );

  const dataKey = segments.map((s) => s.value).join(',');
  const active = useEntranceActive();
  const reduced = useReducedMotion();
  const revealHost = useDonutReveal(active, dataKey, reduced);
  const shownCenter = useCountUp(centerValue ?? '', true);
  const animatedNative = active && !reduced && Platform.OS !== 'web';

  const chart = (
    <Svg width={size} height={size}>
      {/* rotate around the center baked into the transform - react-native-svg's
          origin prop emits a `transform-origin` DOM prop that React 19 rejects on web */}
      <G transform={`rotate(-90 ${size / 2} ${size / 2})`}>
        {segments.map((seg, i) => {
          const frac = seg.value / total;
          const len = Math.max(0, c * frac - (gap > 0 ? c * gap : 0));
          const offset = offsets[i];
          if (animatedNative) {
            return (
              <NativeDonutSegment
                key={i}
                cx={size / 2}
                cy={size / 2}
                r={r}
                thickness={thickness}
                color={seg.color}
                offset={offset}
                len={len}
                c={c}
                delay={350 + i * 130}
                duration={420}
                dataKey={dataKey}
              />
            );
          }
          return (
            <Circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={seg.color}
              strokeWidth={thickness}
              fill="none"
              strokeDasharray={`${Math.max(0, len)} ${c}`}
              strokeDashoffset={offset}
              strokeLinecap="round"
            />
          );
        })}
      </G>
      {centerValue ? (
        <>
          <SvgText
            x={size / 2}
            y={size / 2 - 4}
            fontSize={24}
            fill={colors.text}
            textAnchor="middle"
            fontFamily="SpaceGrotesk_700Bold">
            {shownCenter}
          </SvgText>
          {centerLabel ? (
            <SvgText
              x={size / 2}
              y={size / 2 + 16}
              fontSize={10}
              fill={colors.textMuted}
              textAnchor="middle"
              fontFamily="Inter_500Medium">
              {centerLabel}
            </SvgText>
          ) : null}
        </>
      ) : null}
    </Svg>
  );

  if (active && Platform.OS === 'web') {
    return <View ref={revealHost as never}>{chart}</View>;
  }
  return chart;
}

// ---------------------------------------------------------------------------
// Sparkline (tiny trend)
// ---------------------------------------------------------------------------

export function Sparkline({
  data,
  width,
  height = 32,
  color = colors.accent,
}: {
  data: number[];
  width: number;
  height?: number;
  color?: string;
}) {
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const pts = data.map((v, i) => ({
    x: (i / Math.max(1, data.length - 1)) * width,
    y: height - 4 - ((v - min) / range) * (height - 8),
  }));

  const dataKey = data.join(',');
  const active = useEntranceActive();
  const reduced = useReducedMotion();
  const revealHost = useSparkReveal(active, dataKey, reduced);
  const progress = useNativeSweep(active && !reduced, dataKey, 560, 250, EASE.sweep);
  const animatedNative = active && !reduced && Platform.OS !== 'web';
  const pathLen = estimatePathLength(pts);

  const chart = (
    <Svg width={width} height={height}>
      {animatedNative ? (
        <AnimatedPath
          d={smoothPath(pts)}
          stroke={color}
          strokeWidth={2}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${pathLen} ${pathLen}`}
          strokeDashoffset={progress.interpolate({ inputRange: [0, 1], outputRange: [pathLen, 0] })}
        />
      ) : (
        <Path d={smoothPath(pts)} stroke={color} strokeWidth={2} fill="none" strokeLinecap="round" />
      )}
    </Svg>
  );

  if (active && Platform.OS === 'web') {
    return <View ref={revealHost as never}>{chart}</View>;
  }
  return chart;
}

export { colors as chartColors };
