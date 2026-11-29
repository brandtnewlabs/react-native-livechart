import { useMemo } from "react";
import { Gesture } from "react-native-gesture-handler";
import {
  cancelAnimation,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

import type { ChartPadding } from "../draw/line";
import { FOLLOW_SNAP, panLowerBound, panUpperBound } from "./usePanScroll";

/** Engine SharedValues the pinch-zoom gesture reads/writes. */
export interface PinchZoomEngineRefs {
  /** Wake a demand-driven engine before reading the gesture bounds. */
  wake?: () => void;
  /** Visible-window width override in seconds, or `null` to follow `timeWindow`. */
  viewWindow: SharedValue<number | null>;
  /** Absolute right-edge time, or `null` to follow the live edge (shared with pan). */
  viewEnd: SharedValue<number | null>;
  /** Right-edge time the engine would use if following live (advances each frame). */
  liveEdge: SharedValue<number>;
  /**
   * Animating visible window width in seconds. Written directly during a pinch so
   * the displayed window tracks the fingers 1:1 (the frame-loop lerp toward
   * `timeWindow` would otherwise lag a fast pinch and the focal anchor would drift).
   */
  displayWindow: SharedValue<number>;
  /** Frame-published navigation width on multi-series charts, before the future horizon. */
  navigationWindow?: SharedValue<number>;
  /** Canvas width in px. */
  canvasWidth: SharedValue<number>;
}

/** The pinch state cleared by the public chart handle's `resetZoom()` method. */
export type PinchZoomResetRefs = Pick<
  PinchZoomEngineRefs,
  "viewWindow" | "viewEnd"
>;

/**
 * Clear the focal-anchored pinch overrides so the engine follows its configured
 * `timeWindow` and live edge again. Safe to call when the chart is already reset.
 */
export function resetPinchZoom({
  viewWindow,
  viewEnd,
}: PinchZoomResetRefs): void {
  "worklet";
  cancelAnimation(viewWindow);
  cancelAnimation(viewEnd);
  viewWindow.set(null);
  viewEnd.set(null);
}

export interface UsePinchZoomOptions {
  engine: PinchZoomEngineRefs;
  padding: ChartPadding;
  /**
   * Earliest selectable time (unix seconds) — typically the first data point /
   * candle. Caps how far the (now wider) window can pan back when zooming out.
   */
  minTime: SharedValue<number>;
  /** The configured `timeWindow` prop (seconds) — the anchor for the zoom bounds. */
  timeWindow: number;
  /** Current unzoomed history span, including breathing room; independent of retained samples. */
  fullHistoryWindow?: SharedValue<number | null>;
  /** Master switch. When false the gesture is disabled. */
  enabled: boolean;
  /** Tightest window (max zoom-in), seconds. Default `timeWindow / 8`. */
  minTimeWindow?: number;
  /** Widest window (max zoom-out), seconds. Default: the full data span, ≥ `timeWindow`. */
  maxTimeWindow?: number;
  /** Worklet fired when a pinch activates — e.g. to clear a lingering crosshair. */
  onZoomStart?: () => void;
  /**
   * Fraction of the visible window (0–1) the zoomed window may travel past the
   * data bounds — blank future space beyond the live edge, blank history before
   * the oldest point. `0` (default) keeps the classic hard stops. Shared with
   * {@link usePanScroll} (resolved from `timeScroll.overscroll`).
   */
  overscroll?: number;
}

/** Clamp a window width to `[minWin, maxWin]`. */
export function clampWindow(
  win: number,
  minWin: number,
  maxWin: number,
): number {
  "worklet";
  if (win < minWin) return minWin;
  if (win > maxWin) return maxWin;
  return win;
}

/**
 * Resolve the zoom bounds for a gesture. `maxWin` defaults to the data span but
 * includes the configured window and authoritative full-history span (so you can
 * restore the starting view). Explicit maxima take precedence; `minWin` defaults
 * to an 8× zoom-in of the configured window.
 * Guards against an inverted range (min ≤ max).
 */
export function zoomWindowBounds(
  configWindow: number,
  span: number,
  minCfg: number | undefined,
  maxCfg: number | undefined,
  fullHistoryWindow?: number | null,
): [number, number] {
  "worklet";
  const maxWin = maxCfg ?? Math.max(span, configWindow, fullHistoryWindow ?? 0);
  let minWin = minCfg ?? configWindow / 8;
  if (minWin > maxWin) minWin = maxWin;
  return [minWin, maxWin];
}

/**
 * Absolute time under a pixel x, given the visible window. Inverse of the chart's
 * time→x projection: `x = chartLeft + (t - winStart)/window * chartW`.
 */
export function focalTime(
  focalX: number,
  chartLeft: number,
  chartW: number,
  winStart: number,
  windowSecs: number,
): number {
  "worklet";
  return winStart + ((focalX - chartLeft) / chartW) * windowSecs;
}

/**
 * The new right-edge time that keeps `focalT` pinned under `focalX` after the
 * window width changes to `newWindow` — i.e. zoom around the focal point. Derived
 * from the projection above by solving for the right edge (`winStart + window`):
 * the right edge sits `(fraction of the window to the right of the focal)` past
 * `focalT`.
 */
export function zoomViewEnd(
  focalT: number,
  focalX: number,
  chartLeft: number,
  chartW: number,
  newWindow: number,
): number {
  "worklet";
  const rightFraction = (chartLeft + chartW - focalX) / chartW;
  return focalT + rightFraction * newWindow;
}

/**
 * Pinch-to-zoom the visible time window, anchored at the focal point between the
 * two fingers (the time under your fingers stays put). Writes `engine.viewWindow`
 * (the window width) and `engine.viewEnd` (the right edge, so the focal anchor
 * holds) — the symmetric counterpart of {@link usePanScroll}, which only moves the
 * right edge. Pinch is two-finger, so it composes with the one-finger pan/scrub
 * via `Gesture.Simultaneous`.
 *
 * Reaching the live edge resumes following (`viewEnd → null`); the zoom level
 * (`viewWindow`) is independent of scroll position and persists.
 */
export function usePinchZoom({
  engine,
  padding,
  minTime,
  timeWindow,
  fullHistoryWindow,
  enabled,
  minTimeWindow,
  maxTimeWindow,
  onZoomStart,
  overscroll = 0,
}: UsePinchZoomOptions): ReturnType<typeof Gesture.Pinch> {
  const { viewWindow, viewEnd, liveEdge, displayWindow, navigationWindow, canvasWidth } = engine;
  const padLeft = padding.left;
  const padRight = padding.right;

  // Snapshot at gesture start so the cumulative `scale`/`focalX` map from a fixed
  // origin (no compounding drift while pinching).
  const startWindow = useSharedValue(timeWindow);
  const startViewEnd = useSharedValue(0);

  const wakeEngine = engine.wake;

  return useMemo(() => {
    const onStart =
      /* istanbul ignore next -- gesture worklet runs on the UI thread, not in Jest */
      () => {
        "worklet";
        wakeEngine?.();
        cancelAnimation(viewEnd);
        cancelAnimation(viewWindow);
        const edge = liveEdge.get();
        startWindow.set(navigationWindow ? viewWindow.get() ?? navigationWindow.get() : displayWindow.get());
        startViewEnd.set(viewEnd.get() ?? edge);
        onZoomStart?.();
      };

    const onChange =
      /* istanbul ignore next -- gesture worklet runs on the UI thread, not in Jest */
      (e: { scale: number; focalX: number; numberOfPointers: number }) => {
        "worklet";
        // When a finger lifts at the end of the pinch, the recognizer's focal
        // point jumps from the two-finger midpoint to the remaining finger. A
        // change event computed from that jumped focal throws the window
        // sideways (and can even snap it back to following live). Ignore
        // change events once fewer than two pointers remain.
        if (e.numberOfPointers < 2) return;
        const chartW = canvasWidth.get() - padLeft - padRight;
        if (chartW <= 0 || e.scale <= 0) return;
        const edge = liveEdge.get();
        const sWin = startWindow.get();
        const sEnd = startViewEnd.get();
        const span = edge - minTime.get();
        const [minWin, maxWin] = zoomWindowBounds(
          timeWindow,
          span,
          minTimeWindow,
          maxTimeWindow,
          fullHistoryWindow?.get(),
        );
        // Pinch out (scale > 1) ⇒ narrower window ⇒ zoom in.
        const newWin = clampWindow(sWin / e.scale, minWin, maxWin);
        // Time under the fingers, mapped through the START window so the anchor
        // doesn't compound; the right edge then keeps it under the (live) focal.
        const focalT = focalTime(e.focalX, padLeft, chartW, sEnd - sWin, sWin);
        let newEnd = zoomViewEnd(focalT, e.focalX, padLeft, chartW, newWin);
        const lo = panLowerBound(minTime.get(), newWin, edge, overscroll);
        if (newEnd < lo) newEnd = lo;
        const hi = overscroll > 0 ? panUpperBound(newWin, edge, overscroll) : edge;
        if (newEnd > hi) newEnd = hi;
        viewWindow.set(newWin);
        // The multi-series frame publishes both viewport edges and widths together.
        // The single-series engine uses this write to bypass its window easing.
        if (!navigationWindow) displayWindow.set(newWin);
        // Unlike the pan (see nextViewEnd), snapping to `null` mid-gesture is safe
        // here: the pinch maps cumulative scale/focal from a gesture-START snapshot
        // (`startViewEnd`), not per-frame deltas, so a snap can't re-anchor it.
        // With overscroll, snap within the FOLLOW_SNAP zone; without, at the edge.
        viewEnd.set(
          overscroll > 0
            ? Math.abs(newEnd - edge) <= newWin * FOLLOW_SNAP
              ? null
              : newEnd
            : newEnd >= edge
              ? null
              : newEnd,
        );
      };

    return Gesture.Pinch().enabled(enabled).onStart(onStart).onChange(onChange);
  }, [
    canvasWidth,
    displayWindow,
    navigationWindow,
    enabled,
    fullHistoryWindow,
    liveEdge,
    maxTimeWindow,
    minTime,
    minTimeWindow,
    onZoomStart,
    overscroll,
    padLeft,
    padRight,
    startViewEnd,
    startWindow,
    timeWindow,
    viewEnd,
    viewWindow,
    wakeEngine,
  ]);
}
