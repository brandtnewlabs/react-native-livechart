/**
 * UI-thread chart engine: time window, Y-range smoothing, and tick cadence pursue
 * the same “live chart” feel as liveline’s `requestAnimationFrame` loop; mechanism
 * here is Reanimated frame callbacks and SharedValues, not DOM canvas.
 *
 * @see https://github.com/benjitaylor/liveline
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cancelAnimation,
  Easing,
  useAnimatedReaction,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnUI } from "react-native-worklets";
import { useDemandFrameLoop } from "../hooks/useDemandFrameLoop";
import { MS_PER_FRAME_60FPS, RETURN_TO_LIVE_MS } from "../constants";
import type {
  CandleGap,
  CandlePoint,
  ChartScale,
  LiveChartFrameStats,
  LiveChartPoint,
  RangeAnimationConfig,
  SeriesConfig,
} from "../types";
import {
  tickLiveChartEngineFrame,
  type EngineTickInput,
  type EngineTickMutable,
} from "./liveChartEngineTick";

import {
  makeHistoryRangeCache,
  type HistoryRangeCache,
  type HistoryRevision,
} from "./historyRangeCache";

import { useHistoryRevision } from "./useHistoryRevision";
import type { ResolvedViewportConfig } from "./resolveConfig";
import { useGestureRangeOwnership, writeGestureRange } from "./gestureRangeOwnership";

export interface EngineConfig {
  /** External scroll/zoom values adopted in place of private gesture state. */
  viewport?: ResolvedViewportConfig | null;
  /** Original inputs before a reveal/stash bridge that may suppress same-array notifications. */
  dataChangeSource?: SharedValue<LiveChartPoint[]>;
  candlesChangeSource?: SharedValue<CandlePoint[]>;
  data: SharedValue<LiveChartPoint[]>;
  value: SharedValue<number>;
  timeWindow: number;
  smoothing: number;
  rangeAnimation?: RangeAnimationConfig;
  /** Extra catch-up speed added to `smoothing` when the live value lags. */
  adaptiveSpeedBoost?: number;
  exaggerate?: boolean;
  referenceValue?: number;
  referenceValues?: number[];
  /**
   * Live, per-frame Y values to fold into the axis-range fit on top of the static
   * {@link referenceValues} — used so a *dragging* reference line expands the range
   * and the axis follows the finger smoothly (the committed values already sit in
   * `referenceValues`). Read on the UI thread each frame; omit for non-draggable charts.
   */
  liveReferenceValues?: SharedValue<number[]>;
  /**
   * Time-varying threshold series folded into the axis-range fit
   * (`threshold.includeInRange`): each tick contributes the series' min/max over
   * the visible window — like {@link referenceValues}, but windowed. A
   * `SharedValue` for the live `threshold.series` form, a plain array for the
   * `LiveChartPoint[]` form.
   */
  thresholdRangePoints?: SharedValue<LiveChartPoint[]> | LiveChartPoint[];
  /** With {@link thresholdRangePoints}: whether the series extends flat before
   *  its first point to the visible window start. Default `true`. */
  thresholdRangeExtendToStart?: boolean;
  /** With {@link thresholdRangePoints}: whether the series extends flat past its
   *  last point to "now" (`threshold.extendToNow`). Default `true`. */
  thresholdRangeExtendToNow?: boolean;
  nonNegative?: boolean;
  maxValue?: number;
  minRange?: number;
  /** Positive, finite live Y-range multiplier (1 = auto-fit); read each frame. */
  yRangeScale?: SharedValue<number>;
  nowOverride?: number;
  windowBuffer?: number;
  /** Right-edge buffer in seconds. Does not scale with the visible window. */
  windowBufferSeconds?: number;
  paused?: boolean;
  /**
   * Whether the `timeScroll` gesture is active. Flipping this to `false` while
   * scrolled back clears {@link ChartEngineScroll.viewEnd} and **glides** the
   * window back to the live edge (a brief eased animation, not an instant jump),
   * so disabling time-scroll — or a mode switch that turns it off — never strands
   * the chart at a past position. See #164.
   */
  scrollEnabled?: boolean;
  /**
   * Honor a `viewEnd` parked at or past the live edge — set when
   * `timeScroll.overscroll` is active so the pan/pinch gestures can drag into
   * blank future space. See {@link EngineTickInput.allowFutureViewEnd}.
   */
  allowFutureViewEnd?: boolean;
  /**
   * Duration (ms) of the return-to-live glide when {@link scrollEnabled} flips to
   * `false` while scrolled back. `0` snaps instantly (no animation). Defaults to
   * {@link RETURN_TO_LIVE_MS}. Resolved from `timeScroll.returnToLive`. See #164.
   */
  returnToLiveMs?: number;
  /**
   * Loop-free render: settle the display state once (smoothing forced to 1, no
   * per-frame frame callback) for many small charts in a list. See
   * {@link LiveChartProps.static}.
   */
  static?: boolean;
  /** Runtime gate for the frame loop. Gestures and configuration stay mounted. */
  isFrameLoopActive?: SharedValue<boolean>;
  /** Experimental automatic idle scheduling, single-series only. */
  autoSleep?: boolean;
  /** Effects that require continuous engine work. */
  keepAwake?: SharedValue<boolean>;
  /** Appearance/reveal changes that should wake a settled engine. */
  wakeSignal?: SharedValue<unknown>;
  /** Optional development-only frame publication counters. */
  debugFrameStats?: SharedValue<LiveChartFrameStats>;
  /**
   * Opaque key that snaps the framing to its target in one frame whenever it
   * changes (the next tick bypasses `smoothing` for the window, Y-range, and
   * value, then normal easing resumes). Lets a timeframe / dataset switch land
   * instantly while live ticks stay smooth. See {@link LiveChartProps.snapKey}.
   */
  snapKey?: string | number;
  mode?: "line" | "candle";
  candles?: SharedValue<CandlePoint[]>;
  liveCandle?: SharedValue<CandlePoint | null>;
  candleGaps?: CandleGap[];
  candleGapBridgeNoTrades?: boolean;
  candleGapBridgeUnavailable?: boolean;
  candleGapBridgeUnknown?: boolean;
}

/** Canvas, time window, and Y-range — shared by single- and multi-series engines. */
export interface ChartEngineLayout {
  displayMin: SharedValue<number>;
  displayMax: SharedValue<number>;
  /** Animating window (lerps toward {@link timeWindow}); use for positioning. */
  displayWindow: SharedValue<number>;
  /**
   * The *effective* target window — the value `displayWindow` eases toward: the
   * pinch-zoom override ({@link ChartEngineScroll.viewWindow}) when active, else
   * the `timeWindow` prop. Tick *selection* (which X-axis labels exist) must read
   * this, not `displayWindow`: the lerp is asymptotic and never reaches the
   * target, so it settles just above or just below it depending on the prior
   * window. Bucketing that off-by-epsilon value (e.g. via `niceTimeInterval`)
   * would otherwise make the tick cadence depend on where you came from. See
   * issue #126.
   */
  timeWindow: SharedValue<number>;
  canvasWidth: SharedValue<number>;
  canvasHeight: SharedValue<number>;
  timestamp: SharedValue<number>;
  /** Presented tip time, clamped to the viewport edge; absent uses timestamp. */
  tipTime?: SharedValue<number>;
}

/**
 * Live extrema (value + time of the lowest / highest data point in the visible
 * window) — the raw data high/low, not the smoothed display bounds. Each field
 * is `NaN` when the window holds no data. Provided by both engines so an
 * `"extrema"`-positioned `topLabel` / `bottomLabel` can be pinned at the point.
 */
export interface ChartEngineExtrema {
  extremaMinValue: SharedValue<number>;
  extremaMaxValue: SharedValue<number>;
  extremaMinTime: SharedValue<number>;
  extremaMaxTime: SharedValue<number>;
}

/**
 * Time-scroll state: lets a pan gesture freeze the window at an absolute time
 * and resume following the live edge. Returned by both engines (intersected onto
 * the state) but kept off {@link ChartEngineLayout} so overlay components — which
 * only read the layout — don't have to carry it.
 */
export interface ChartEngineScroll {
  /**
   * Absolute right-edge time (unix seconds) to freeze at, or `null` to follow
   * the live edge. Written by the pan-scroll gesture; read by the engine tick.
   */
  viewEnd: SharedValue<number | null>;
  /** Resolved live-follow state of the drawn frame. */
  following: SharedValue<boolean>;
  /**
   * The right-edge time the engine would use if following live — advances each
   * frame even while {@link ChartEngineLayout.timestamp} is frozen by a pan.
   */
  liveEdge: SharedValue<number>;
  /**
   * Absolute visible-window width (seconds) to freeze at, or `null` to follow
   * the configured `timeWindow`. Written by the pinch-zoom gesture; the
   * symmetric counterpart of {@link viewEnd} (width vs. right edge). Folded into
   * {@link ChartEngineLayout.timeWindow}, so downstream selection/positioning
   * picks up the zoom for free.
   */
  viewWindow: SharedValue<number | null>;
}

/** Single-series only: smoothed price at the visible window's right edge. */
export interface ChartEngineEdge {
  /**
   * Smoothed value at the window's right edge — the live value while following,
   * the price at `viewEnd` while scrolled back. For a `followViewEdge` badge.
   */
  edgeValue: SharedValue<number>;
}

/** Price-range state shared by the price-pan / axis-scale gestures and the reset button. */
export interface ChartEngineRange {
  /** Explicit price bounds: the app's `viewport.range` when supplied, else private state. */
  viewRange: SharedValue<Pick<ChartScale, "min" | "max"> | null>;
  /**
   * True while {@link viewRange} was written by a gesture, which keeps it
   * applied while following live. An app write or replacement viewport gives
   * ownership back to the app. Resets, axis double-taps and framing changes
   * clear only gesture-owned bounds.
   */
  viewRangeGestureOwned: SharedValue<boolean>;
  /** Fitted Y bounds the eased display range pursues, before a range override. */
  fitMin: SharedValue<number>;
  fitMax: SharedValue<number>;
}

/** "Return to live" glide state (see `EngineTickInput.returnT`). */
export interface ChartEngineReturnToLive {
  returnT: SharedValue<number>;
  returnFrom: SharedValue<number>;
}

export interface SingleEngineState
  extends ChartEngineLayout,
    ChartEngineExtrema {
  data: SharedValue<LiveChartPoint[]>;
  value: SharedValue<number>;
  displayValue: SharedValue<number>;
}

export interface MultiEngineState
  extends ChartEngineLayout,
    ChartEngineExtrema {
  data: SharedValue<LiveChartPoint[]>;
  value: SharedValue<number>;
  displayValue: SharedValue<number>;
  /** Entries captured by the last measured engine frame; history arrays remain shared. */
  series: SharedValue<SeriesConfig[]>;
  displaySeriesValues: SharedValue<number[]>;
  /** Live-tail presentation only; source history and explicit replay stay exact. */
  smoothRecordedTail?: SharedValue<boolean>;
  seriesOpacities: SharedValue<number[]>;
}

/** Marker projections share the presented vertices used by multi-series paths. */
export type MarkerEngineLayout = ChartEngineLayout &
  Partial<Pick<MultiEngineState, "displaySeriesValues" | "smoothRecordedTail">>;

export type EngineState = SingleEngineState | MultiEngineState;

/** Canvas, range, and animated live value (badge / value line). */
export type ChartEngineWithLiveValue = ChartEngineLayout & {
  displayValue: SharedValue<number>;
};

export interface EngineFrameRefs {
  pointHistory?: SharedValue<HistoryRevision<LiveChartPoint> | undefined>;
  candleHistory?: SharedValue<HistoryRevision<CandlePoint> | undefined>;
  data: SharedValue<LiveChartPoint[]>;
  value: SharedValue<number>;
  displayValue: SharedValue<number>;
  displayMin: SharedValue<number>;
  displayMax: SharedValue<number>;
  displayWindow: SharedValue<number>;
  canvasWidth: SharedValue<number>;
  canvasHeight: SharedValue<number>;
  timestamp: SharedValue<number>;
  timeWindow: SharedValue<number>;
  smoothing: SharedValue<number>;
  rangeAnimationSV?: SharedValue<RangeAnimationConfig | undefined>;
  adaptiveSpeedBoostSV?: SharedValue<number | undefined>;
  exaggerateSV: SharedValue<boolean>;
  referenceValue: SharedValue<number | undefined>;
  referenceValues?: SharedValue<number[] | undefined>;
  /** Series threshold folded into the range fit (`threshold.includeInRange`). */
  thresholdRangePoints?: SharedValue<LiveChartPoint[] | undefined>;
  thresholdRangeExtendToStart?: SharedValue<boolean>;
  thresholdRangeExtendToNow?: SharedValue<boolean>;
  nonNegativeSV?: SharedValue<boolean>;
  maxValueSV?: SharedValue<number | undefined>;
  minRangeSV?: SharedValue<number | undefined>;
  yRangeScaleSV?: SharedValue<number>;
  /** External price bounds read in the same frame as end/window. */
  viewRangeSV?: ResolvedViewportConfig["range"];
  /** Honor `viewRangeSV` while following live (a gesture-owned range). */
  viewRangeFollowsLiveSV?: SharedValue<boolean>;
  /** Fitted bounds written back each frame (see `EngineTickMutable.fitMin`). */
  fitMinSV?: SharedValue<number>;
  fitMaxSV?: SharedValue<number>;
  nowOverrideSV?: SharedValue<number | undefined>;
  windowBufferSV?: SharedValue<number>;
  /** Preserves the absolute future boundary independently of the zoom window. */
  windowBufferSecondsSV?: SharedValue<number>;
  pausedSV: SharedValue<boolean>;
  /** Pan-scroll right-edge override (null = follow live). Optional for callers/tests. */
  viewEndSV?: SharedValue<number | null>;
  /** Honor a `viewEnd` past the live edge (timeScroll.overscroll). Optional. */
  allowFutureViewEndSV?: SharedValue<boolean>;
  /** "Return to live" glide progress (0→1); the right edge eases to live. Optional. */
  returnTSV?: SharedValue<number>;
  /** Frozen right-edge time the return glide starts from. Optional. */
  returnFromSV?: SharedValue<number>;
  /** Pinch-zoom window-width override (null = follow timeWindow). Optional for callers/tests. */
  viewWindowSV?: SharedValue<number | null>;
  /** Whether a non-null window override eases (false copies a drawn width exactly). */
  viewWindowSmoothingSV?: SharedValue<boolean>;
  /** Receives the computed live edge each frame. Optional for callers/tests. */
  liveEdgeSV?: SharedValue<number>;
  followingSV?: SharedValue<boolean>;
  /** Receives the smoothed right-edge value each frame. Optional for callers/tests. */
  edgeValueSV?: SharedValue<number>;
  /**
   * One-shot "snap the framing this frame" flag (set by the `snapKey` reaction).
   * Consumed and cleared by {@link applyLiveChartEngineFrame} after the tick.
   * Optional for callers/tests.
   */
  snapSV?: SharedValue<boolean>;
  modeSV: SharedValue<"line" | "candle">;
  candles?: SharedValue<CandlePoint[]>;
  liveCandle?: SharedValue<CandlePoint | null>;
  candleGapsSV?: SharedValue<CandleGap[] | undefined>;
  candleGapBridgeNoTradesSV?: SharedValue<boolean>;
  candleGapBridgeUnavailableSV?: SharedValue<boolean>;
  candleGapBridgeUnknownSV?: SharedValue<boolean>;
  extremaMinValue: SharedValue<number>;
  extremaMaxValue: SharedValue<number>;
  extremaMinTime: SharedValue<number>;
  extremaMaxTime: SharedValue<number>;
}

/** Stable state/input containers reused by the UI-thread frame callback. */
export interface EngineFrameScratch {
  historyCache: HistoryRangeCache;
  state: EngineTickMutable;
  input: EngineTickInput;
}

/** Allocate one single-series frame scratch. Call once per engine instance. */
export function makeEngineFrameScratch(): EngineFrameScratch {
  return {
    historyCache: makeHistoryRangeCache(),
    state: {
      displayValue: 0,
      displayMin: 0,
      displayMax: 1,
      displayWindow: 0,
      timestamp: 0,
      liveEdge: 0,
      edgeValue: 0,
      extremaMinValue: NaN,
      extremaMaxValue: NaN,
      extremaMinTime: NaN,
      extremaMaxTime: NaN,
      fitMin: 0,
      fitMax: 1,
      adjustedViewRangeMin: NaN,
      adjustedViewRangeMax: NaN,
      lastCanvasWidth: undefined,
      lastCanvasHeight: undefined,
    },
    input: {
      dt: MS_PER_FRAME_60FPS,
      canvasWidth: 0,
      canvasHeight: 0,
      timeWindow: 0,
      smoothing: 0,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 0,
      points: [],
    },
  };
}

/**
 * Drop a gesture-written price range so the next frame lands on the fit (a
 * `snapKey` or `mode` change re-frames the chart). An app-written range,
 * which the app owns, is left alone.
 */
export function clearGestureOwnedRange(
  viewRange: SharedValue<Pick<ChartScale, "min" | "max"> | null>,
  viewRangeGestureOwned: SharedValue<boolean>,
): void {
  "worklet";
  if (!viewRangeGestureOwned.get()) return;
  viewRange.set(null);
  viewRangeGestureOwned.set(false);
}

/**
 * Shared between the `useFrameCallback` worklet and unit tests.
 * Mutates shared values from a snapshot tick (`tickLiveChartEngineFrame`).
 */
export function applyLiveChartEngineFrame(
  frameInfo: { timeSincePreviousFrame?: number | null },
  sv: EngineFrameRefs,
  scratch?: EngineFrameScratch,
): void {
  "worklet";
  const dt = frameInfo.timeSincePreviousFrame ?? MS_PER_FRAME_60FPS;
  // One-shot settle: a `snapKey` change set this flag; consume it for this tick
  // and clear it below so only this frame snaps (live ticks stay smoothed).
  const snap = sv.snapSV?.value ?? false;
  const state: EngineTickMutable = scratch?.state ?? {
    displayValue: 0,
    displayMin: 0,
    displayMax: 1,
    displayWindow: 0,
    timestamp: 0,
    liveEdge: 0,
    edgeValue: 0,
    extremaMinValue: NaN,
    extremaMaxValue: NaN,
    extremaMinTime: NaN,
    extremaMaxTime: NaN,
    fitMin: 0,
    fitMax: 1,
    adjustedViewRangeMin: NaN,
    adjustedViewRangeMax: NaN,
    lastCanvasWidth: undefined,
    lastCanvasHeight: undefined,
  };
  state.displayValue = sv.displayValue.value;
  state.displayMin = sv.displayMin.value;
  state.displayMax = sv.displayMax.value;
  state.displayWindow = sv.displayWindow.value;
  state.timestamp = sv.timestamp.value;
  state.liveEdge = sv.liveEdgeSV?.value ?? 0;
  state.edgeValue = sv.edgeValueSV?.value ?? 0;
  state.extremaMinValue = sv.extremaMinValue.value;
  state.extremaMaxValue = sv.extremaMaxValue.value;
  state.extremaMinTime = sv.extremaMinTime.value;
  state.extremaMaxTime = sv.extremaMaxTime.value;
  state.fitMin = sv.fitMinSV?.value ?? state.fitMin;
  state.fitMax = sv.fitMaxSV?.value ?? state.fitMax;

  const input: EngineTickInput = scratch?.input ?? {
    dt,
    canvasWidth: 0,
    canvasHeight: 0,
    timeWindow: 0,
    smoothing: 0,
    exaggerate: false,
    referenceValue: undefined,
    targetValue: 0,
    points: [],
  };
  input.dt = dt;
  input.canvasWidth = sv.canvasWidth.value;
  input.canvasHeight = sv.canvasHeight.value;
  input.timeWindow = sv.timeWindow.value;
  input.smoothing = sv.smoothing.value;
  input.rangeAnimation = sv.rangeAnimationSV?.value;
  input.adaptiveSpeedBoost = sv.adaptiveSpeedBoostSV?.value;
  input.exaggerate = sv.exaggerateSV.value;
  input.referenceValue = sv.referenceValue.value;
  input.referenceValues = sv.referenceValues?.value;
  input.thresholdRangePoints = sv.thresholdRangePoints?.value;
  input.thresholdRangeExtendToStart =
    sv.thresholdRangeExtendToStart?.value ?? true;
  input.thresholdRangeExtendToNow = sv.thresholdRangeExtendToNow?.value ?? true;
  input.nonNegative = sv.nonNegativeSV?.value ?? false;
  input.maxValue = sv.maxValueSV?.value;
  input.minRange = sv.minRangeSV?.value;
  input.yRangeScale = sv.yRangeScaleSV?.value ?? 1;
  input.viewRange = sv.viewRangeSV?.value;
  input.viewRangeFollowsLive = sv.viewRangeFollowsLiveSV?.value ?? false;
  input.nowOverride = sv.nowOverrideSV?.value;
  input.windowBuffer = sv.windowBufferSV?.value ?? 0;
  input.windowBufferSeconds = sv.windowBufferSecondsSV?.value ?? 0;
  input.targetValue = sv.value.value;
  const pointHistory = sv.pointHistory?.value;
  const candleHistory = sv.candleHistory?.value;
  input.points = pointHistory?.data ?? sv.data.value;
  input.nowSeconds = Date.now() / 1000;
  input.paused = sv.pausedSV.value;
  input.snap = snap;
  input.viewEnd = sv.viewEndSV?.value;
  input.allowFutureViewEnd = sv.allowFutureViewEndSV?.value ?? false;
  input.returnT = sv.returnTSV?.value;
  input.returnFrom = sv.returnFromSV?.value;
  input.viewWindow = sv.viewWindowSV?.value;
  input.viewWindowSmoothing = sv.viewWindowSmoothingSV?.value ?? true;
  input.mode = sv.modeSV.value;
  input.candles = candleHistory?.data ?? sv.candles?.value;
  input.historyRevision =
    input.mode === "candle" ? candleHistory : pointHistory;
  input.liveCandle = sv.liveCandle?.value;
  input.candleGaps = sv.candleGapsSV?.value;
  input.candleGapBridgeNoTrades = sv.candleGapBridgeNoTradesSV?.value ?? false;
  input.candleGapBridgeUnavailable =
    sv.candleGapBridgeUnavailableSV?.value ?? false;
  input.candleGapBridgeUnknown = sv.candleGapBridgeUnknownSV?.value ?? false;
  tickLiveChartEngineFrame(state, input, scratch?.historyCache);
  sv.displayValue.value = state.displayValue;
  sv.displayMin.value = state.displayMin;
  sv.displayMax.value = state.displayMax;
  sv.displayWindow.value = state.displayWindow;
  sv.timestamp.value = state.timestamp;
  if (sv.liveEdgeSV) sv.liveEdgeSV.value = state.liveEdge;
  if (sv.followingSV) sv.followingSV.value = state.following!;
  if (sv.edgeValueSV) sv.edgeValueSV.value = state.edgeValue;
  sv.extremaMinValue.value = state.extremaMinValue;
  sv.extremaMaxValue.value = state.extremaMaxValue;
  sv.extremaMinTime.value = state.extremaMinTime;
  sv.extremaMaxTime.value = state.extremaMaxTime;
  if (sv.fitMinSV && state.fitMin !== undefined) sv.fitMinSV.value = state.fitMin;
  if (sv.fitMaxSV && state.fitMax !== undefined) sv.fitMaxSV.value = state.fitMax;
  // A gesture-owned range the tick had to clamp is written back, so the next
  // gesture frame continues from the clamped bounds instead of drifting past them.
  const adjustedMin = state.adjustedViewRangeMin;
  const adjustedMax = state.adjustedViewRangeMax;
  if (
    sv.viewRangeSV &&
    sv.viewRangeFollowsLiveSV?.value === true &&
    adjustedMin !== undefined &&
    adjustedMax !== undefined &&
    Number.isFinite(adjustedMin) &&
    Number.isFinite(adjustedMax)
  ) {
    writeGestureRange(sv.viewRangeSV, sv.viewRangeFollowsLiveSV, {
      min: adjustedMin,
      max: adjustedMax,
    });
  }
  // Clear the one-shot snap so the next frame eases normally again — but only
  // once a real (measured) frame consumed it. The tick early-returns on a
  // zero-size canvas (before applying the snap), so keep the flag pending until
  // the canvas has laid out, or a snap arriving pre-layout would be dropped.
  if (
    snap &&
    sv.snapSV &&
    sv.canvasWidth.value !== 0 &&
    sv.canvasHeight.value !== 0
  ) {
    sv.snapSV.value = false;
  }
}

export function useLiveChartEngine(
  config: EngineConfig,
): SingleEngineState &
  ChartEngineScroll &
  ChartEngineEdge &
  ChartEngineRange &
  ChartEngineReturnToLive & { wake: () => void } {
  const {
    viewport,
    data,
    dataChangeSource = data,
    value,
    timeWindow: configuredTimeWindow,
    smoothing: configuredSmoothing,
    rangeAnimation,
    adaptiveSpeedBoost,
    exaggerate,
    referenceValue: configuredReferenceValue,
    referenceValues: configuredReferenceValues,
    liveReferenceValues,
    thresholdRangePoints: configuredThresholdRangePoints,
    thresholdRangeExtendToNow: configuredThresholdRangeExtendToNow,
    thresholdRangeExtendToStart: configuredThresholdRangeExtendToStart,
    nonNegative,
    maxValue,
    minRange,
    yRangeScale,
    nowOverride,
    windowBuffer,
    windowBufferSeconds,
    paused,
    scrollEnabled,
    allowFutureViewEnd,
    returnToLiveMs,
    static: isStatic,
    isFrameLoopActive,
    debugFrameStats,
    autoSleep = false,
    keepAwake,
    wakeSignal,
    snapKey,
    mode,
    candles,
    candlesChangeSource = candles,
    liveCandle,
    candleGaps,
    candleGapBridgeNoTrades,
    candleGapBridgeUnavailable,
    candleGapBridgeUnknown,
  } = config;
  // Pinch-zoom window-width override (null = follow the configured window).
  // Declared first so `timeWindow` below can fold it in. Defaults to null so
  // charts without `zoom` behave exactly as before.
  const internalViewWindow = useSharedValue<number | null>(null);
  const viewWindow = viewport?.window ?? internalViewWindow;
  const hasViewport = viewport != null;
  // Explicit price bounds. The price-pan / axis-scale gestures write these (the
  // app's `viewport.range` when supplied, else private state) and mark them
  // gesture-owned so the tick keeps applying them while following live.
  const internalViewRange = useSharedValue<Pick<ChartScale, "min" | "max"> | null>(null);
  const viewRange = viewport?.range ?? internalViewRange;
  const viewRangeGestureOwned = useGestureRangeOwnership(viewRange);
  const fitMin = useSharedValue(0);
  const fitMax = useSharedValue(1);
  const clearGestureRange = useCallback(
    () => scheduleOnUI(clearGestureOwnedRange, viewRange, viewRangeGestureOwned),
    [viewRange, viewRangeGestureOwned],
  );
  // A mode switch (line ↔ candle) re-frames the price range like a `snapKey`
  // change does below, so a panned window from the other mode doesn't linger.
  const lastMode = useRef(mode);
  useEffect(() => {
    if (mode === lastMode.current) return;
    lastMode.current = mode;
    clearGestureRange();
  }, [mode, clearGestureRange]);
  const windowSmoothing = viewport?.windowSmoothing ?? true;
  const viewWindowSmoothingSV = useDerivedValue(() => windowSmoothing);
  // A change to the `timeWindow` prop (a range / timeframe selector) is an explicit
  // request to set the window, so it clears any active pinch-zoom override —
  // otherwise the override below (`viewWindow ?? config.timeWindow`) would shadow
  // the new prop forever, and prop-driven window changes would silently no-op.
  // An app-owned viewport keeps its override until the app/handle clears it.
  useEffect(() => {
    if (hasViewport) return;
    viewWindow.set(null);
  }, [configuredTimeWindow, viewWindow, hasViewport]);

  // Low-frequency config → UI thread via useDerivedValue. `timeWindow` is the
  // *effective* target window: the zoom override when set, else the prop. Both
  // the tick's window lerp and the X-axis tick selection read it, so zoom flows
  // downstream for free (mirrors how viewEnd drives `timestamp`).
  const timeWindow = useDerivedValue(
    () => viewWindow.value ?? configuredTimeWindow,
  );
  // Static charts snap to their target in one tick (smoothing=1), so the single
  // settle reaction below produces the final state with no per-frame easing.
  const smoothing = useDerivedValue(() => (isStatic ? 1 : configuredSmoothing));
  const rangeAnimationSV = useDerivedValue(() => rangeAnimation);
  const adaptiveSpeedBoostSV = useDerivedValue(() => adaptiveSpeedBoost);
  const exaggerateSV = useDerivedValue(() => exaggerate ?? false);
  const referenceValue = useDerivedValue(() => configuredReferenceValue);
  // Captured directly (not via `config.`) so Reanimated tracks the SharedValue and
  // the merge re-runs each frame while a line is dragged; stable when idle.
  const liveReferenceValuesSV = liveReferenceValues;
  const referenceValues = useDerivedValue(() => {
    const base = configuredReferenceValues;
    const live = liveReferenceValuesSV?.value;
    if (!live || live.length === 0) return base;
    return base && base.length > 0 ? base.concat(live) : live;
  });
  // Threshold range fold (`threshold.includeInRange`, series forms). Captured
  // directly (not via `config.`) like `liveReferenceValues`, so the live
  // `threshold.series` SharedValue is tracked and the tick sees fresh points.
  const thresholdRangeSourceSV =
    configuredThresholdRangePoints !== undefined &&
    !Array.isArray(configuredThresholdRangePoints)
      ? configuredThresholdRangePoints
      : null;
  const thresholdRangePoints = useDerivedValue<LiveChartPoint[] | undefined>(
    () =>
      thresholdRangeSourceSV
        ? thresholdRangeSourceSV.value
        : (configuredThresholdRangePoints as LiveChartPoint[] | undefined),
  );
  const thresholdRangeExtendToNow = useDerivedValue(
    () => configuredThresholdRangeExtendToNow ?? true,
  );
  const thresholdRangeExtendToStart = useDerivedValue(
    () => configuredThresholdRangeExtendToStart ?? true,
  );
  const nonNegativeSV = useDerivedValue(() => nonNegative ?? false);
  const maxValueSV = useDerivedValue(() => maxValue);
  const minRangeSV = useDerivedValue(() => minRange);
  const nowOverrideSV = useDerivedValue(() => nowOverride);
  const windowBufferSV = useDerivedValue(() => windowBuffer ?? 0);
  const windowBufferSecondsSV = useDerivedValue(() => windowBufferSeconds ?? 0);
  const pausedSV = useDerivedValue(() => paused ?? false);
  // Whether time-scroll is active. Drives the return-to-live reaction below
  // (the tick no longer reads it — clearing `viewEnd` is what makes it follow).
  // Defaults to enabled so a caller that omits it behaves as before.
  const scrollEnabledSV = useDerivedValue(() => scrollEnabled ?? true);
  // External viewports can follow a pane whose forming bar ends past our live edge.
  const allowFutureViewEndSV = useDerivedValue(
    () => hasViewport || (allowFutureViewEnd ?? false),
  );
  // Return-to-live glide duration (ms); 0 = instant snap. Read by the reaction.
  const returnToLiveMsSV = useDerivedValue(
    () => returnToLiveMs ?? RETURN_TO_LIVE_MS,
  );
  const modeSV = useDerivedValue(() => mode ?? "line");
  const candleGapsSV = useDerivedValue(() => candleGaps);
  const candleGapBridgeNoTradesSV = useDerivedValue(
    () => candleGapBridgeNoTrades ?? false,
  );
  const candleGapBridgeUnavailableSV = useDerivedValue(
    () => candleGapBridgeUnavailable ?? false,
  );
  const candleGapBridgeUnknownSV = useDerivedValue(
    () => candleGapBridgeUnknown ?? false,
  );

  // Animation state (mutated on UI thread each frame)
  const displayValue = useSharedValue(0);
  const displayMin = useSharedValue(0);
  const displayMax = useSharedValue(1);
  const displayWindow = useSharedValue(configuredTimeWindow);
  const canvasWidth = useSharedValue(0);
  const canvasHeight = useSharedValue(0);
  // Seed once; overwritten by the frame callback on the first tick.
  const [initialTimestamp] = useState(() => Date.now() / 1000);
  const timestamp = useSharedValue(initialTimestamp);

  // Pan-scroll state. `viewEnd` null = follow live; a number freezes the right
  // edge at that absolute time. `liveEdge` mirrors the would-be-live timestamp
  // each frame so the gesture can clamp / detect catch-up. Both default to
  // "following" so charts without `timeScroll` behave exactly as before.
  const internalViewEnd = useSharedValue<number | null>(null);
  const viewEnd = viewport?.end ?? internalViewEnd;
  const liveEdge = useSharedValue(initialTimestamp);
  const following = useSharedValue(!paused);
  const edgeValue = useSharedValue(0);
  // "Return to live" glide (see #164). When time-scroll is disabled while scrolled
  // back, the reaction below clears `viewEnd`, snapshots the frozen edge into
  // `returnFrom`, and animates `returnT` 0→1; the tick eases the right edge onto
  // the live edge over that progress. `returnT` rests at 1 (no glide in flight).
  const returnT = useSharedValue(1);
  const returnFrom = useSharedValue(0);

  // Live data extrema (value + time of the visible high / low). NaN until the
  // first tick finds data — the extrema label stays hidden until then.
  const extremaMinValue = useSharedValue(NaN);
  const extremaMaxValue = useSharedValue(NaN);
  const extremaMinTime = useSharedValue(NaN);
  const extremaMaxTime = useSharedValue(NaN);

  // High-frequency data reads directly from the caller's shared values —
  // no useDerivedValue bridging, no closure serialization per tick.
  // One-shot "snap the framing" flag. The selection reaction below consumes it
  // after the UI-thread config is current, bypassing smoothing for that update
  // while ordinary live ticks keep their smoothing. See `snapKey`.
  const snapSV = useSharedValue(false);
  // Comparing keys avoids a spurious mount snap during StrictMode replay.
  const lastSnapKey = useSharedValue(snapKey);
  const snapConfiguration = useDerivedValue(() => ({
    key: snapKey,
    configuredWindow: configuredTimeWindow,
  }));

  // Static charts run zero per-frame loops. `isStaticSV` gates both the
  // frame-callback autostart and the one-shot settle reaction below.
  const isStaticSV = useDerivedValue(() => isStatic ?? false);

  // Single refs object shared by the frame callback and the settle reaction so
  // they can never drift out of sync. Keep its identity stable across unrelated
  // React renders: Reanimated uses captured closure values as implicit reaction
  // dependencies, and rebuilding this object would unregister/re-register the
  // static settle mapper behind its path consumers. See #329.
  // Observe original feeds as well as reveal bridges: same-array assignments
  // may suppress bridge notifications. Live candle changes stay uncached.
  const pointHistory = useHistoryRevision(data, dataChangeSource);
  const candleHistory = useHistoryRevision(candles, candlesChangeSource);
  const frameRefs = useMemo<EngineFrameRefs>(
    () => ({
      pointHistory,
      candleHistory,
      data,
      value,
      displayValue,
      displayMin,
      displayMax,
      displayWindow,
      timestamp,
      canvasWidth,
      canvasHeight,
      timeWindow,
      smoothing,
      rangeAnimationSV,
      adaptiveSpeedBoostSV,
      exaggerateSV,
      referenceValue,
      referenceValues,
      thresholdRangePoints,
      thresholdRangeExtendToStart,
      thresholdRangeExtendToNow,
      nonNegativeSV,
      maxValueSV,
      minRangeSV,
      yRangeScaleSV: yRangeScale,
      viewRangeSV: viewRange,
      viewRangeFollowsLiveSV: viewRangeGestureOwned,
      fitMinSV: fitMin,
      fitMaxSV: fitMax,
      nowOverrideSV,
      windowBufferSV,
      windowBufferSecondsSV,
      pausedSV,
      viewEndSV: viewEnd,
      allowFutureViewEndSV,
      returnTSV: returnT,
      returnFromSV: returnFrom,
      viewWindowSV: viewWindow,
      viewWindowSmoothingSV,
      liveEdgeSV: liveEdge,
      followingSV: following,
      edgeValueSV: edgeValue,
      snapSV,
      modeSV,
      candles,
      liveCandle,
      candleGapsSV,
      candleGapBridgeNoTradesSV,
      candleGapBridgeUnavailableSV,
      candleGapBridgeUnknownSV,
      extremaMinValue,
      extremaMaxValue,
      extremaMinTime,
      extremaMaxTime,
    }),
    [
      pointHistory,
      candleHistory,
      adaptiveSpeedBoostSV,
      allowFutureViewEndSV,
      candleGapBridgeNoTradesSV,
      candleGapBridgeUnavailableSV,
      candleGapBridgeUnknownSV,
      candleGapsSV,
      candles,
      canvasHeight,
      canvasWidth,
      data,
      displayMax,
      displayMin,
      displayValue,
      displayWindow,
      edgeValue,
      exaggerateSV,
      extremaMaxTime,
      extremaMaxValue,
      extremaMinTime,
      extremaMinValue,
      liveCandle,
      liveEdge,
      maxValueSV,
      minRangeSV,
      modeSV,
      nonNegativeSV,
      nowOverrideSV,
      pausedSV,
      referenceValue,
      referenceValues,
      returnFrom,
      returnT,
      smoothing,
      rangeAnimationSV,
      snapSV,
      thresholdRangeExtendToNow,
      thresholdRangeExtendToStart,
      thresholdRangePoints,
      timeWindow,
      timestamp,
      value,
      viewEnd,
      following,
      viewWindow,
      viewWindowSmoothingSV,
      viewRange,
      viewRangeGestureOwned,
      fitMin,
      fitMax,
      windowBufferSV,
      windowBufferSecondsSV,
      yRangeScale,
    ],
  );
  const frameScratchRef = useRef<EngineFrameScratch | null>(null);
  if (frameScratchRef.current === null) {
    // React permits this predictable lazy-ref initialization: https://react.dev/reference/react/useRef#avoiding-recreating-the-ref-contents
    // react-doctor-disable-next-line react-doctor/no-ref-current-in-render -- false positive for React's documented lazy-ref exception
    frameScratchRef.current = makeEngineFrameScratch();
  }

  // Settle before the path mappers observe new series/config; waiting for the
  // next frame callback lets those paths combine new data with the old scale.
  useAnimatedReaction(
    () => ({
      configuration: snapConfiguration.get(),
      effectiveWindow: timeWindow.get(),
      windowOverride: viewWindow.get(),
      // Config mappers can be re-registered after this reaction. Reading their
      // values here keeps the snap downstream of the complete framing update.
      framingInputs: [
        viewEnd.get(),
        viewRange.get(),
        modeSV.get(),
        nowOverrideSV.get(),
        windowBufferSV.get(),
        windowBufferSecondsSV.get(),
        smoothing.get(),
        rangeAnimationSV.get(),
        adaptiveSpeedBoostSV.get(),
        exaggerateSV.get(),
        maxValueSV.get(),
        minRangeSV.get(),
        nonNegativeSV.get(),
        yRangeScale?.get(),
        referenceValue.get(),
        referenceValues.get(),
        thresholdRangePoints.get(),
        thresholdRangeExtendToStart.get(),
        thresholdRangeExtendToNow.get(),
        pausedSV.get(),
        allowFutureViewEndSV.get(),
        viewWindowSmoothingSV.get(),
        candleGapsSV.get(),
        candleGapBridgeNoTradesSV.get(),
        candleGapBridgeUnavailableSV.get(),
        candleGapBridgeUnknownSV.get(),
      ],
    }),
    ({ configuration, effectiveWindow, windowOverride }) => {
      if (configuration.key === lastSnapKey.get()) {
        return;
      }
      const expectedWindow = windowOverride ?? configuration.configuredWindow;
      if (effectiveWindow !== expectedWindow) {
        return;
      }
      lastSnapKey.set(configuration.key);
      // The new framing lands on the fit, not on a window panned for the old data.
      clearGestureOwnedRange(viewRange, viewRangeGestureOwned);
      snapSV.set(true);
      applyLiveChartEngineFrame(
        { timeSincePreviousFrame: MS_PER_FRAME_60FPS },
        frameRefs,
        frameScratchRef.current!,
      );
    },
    // Keep this mapper ahead of path consumers across React config changes.
    [snapConfiguration, timeWindow, viewWindow, viewEnd, viewRange, viewRangeGestureOwned, modeSV,
      nowOverrideSV, windowBufferSV, windowBufferSecondsSV, smoothing, maxValueSV, minRangeSV,
      nonNegativeSV, yRangeScale, referenceValue, referenceValues,
      rangeAnimationSV, adaptiveSpeedBoostSV, exaggerateSV,
      thresholdRangePoints, thresholdRangeExtendToStart, thresholdRangeExtendToNow,
      pausedSV, allowFutureViewEndSV, viewWindowSmoothingSV, candleGapsSV,
      candleGapBridgeNoTradesSV, candleGapBridgeUnavailableSV, candleGapBridgeUnknownSV,
      lastSnapKey, snapSV, frameRefs, frameScratchRef],
  );

  const tickFrame = useCallback((dt: number): boolean => {
    "worklet";
    if (isFrameLoopActive?.get() === false) return false;
    if (!autoSleep && !debugFrameStats) {
      applyLiveChartEngineFrame({ timeSincePreviousFrame: dt }, frameRefs, frameScratchRef.current!);
      return true;
    }
    const beforeValue = displayValue.get();
    const beforeMin = displayMin.get();
    const beforeMax = displayMax.get();
    const beforeWindow = displayWindow.get();
    const beforeTimestamp = timestamp.get();
    const beforeLiveEdge = liveEdge.get();
    const beforeEdgeValue = edgeValue.get();
    applyLiveChartEngineFrame({ timeSincePreviousFrame: dt }, frameRefs, frameScratchRef.current!);
    const changed = beforeValue !== displayValue.get() || beforeMin !== displayMin.get() ||
      beforeMax !== displayMax.get() || beforeWindow !== displayWindow.get() ||
      beforeTimestamp !== timestamp.get() || beforeEdgeValue !== edgeValue.get();
    if (debugFrameStats) {
      const didPublish = changed || beforeLiveEdge !== liveEdge.get();
      const previous = debugFrameStats.get();
      debugFrameStats.set({ frames: previous.frames + 1, published: previous.published + (didPublish ? 1 : 0), skipped: previous.skipped + (didPublish ? 0 : 1) });
    }
    // The liveEdge clock alone is not a visible animation while parked/paused.
    // Do not sleep if a stranded viewEnd actually fell back to following live.
    const parked = viewEnd.get() !== null && timestamp.get() === viewEnd.get();
    const clockMoves = nowOverrideSV.get() === undefined && !pausedSV.get() && !parked;
    return changed || clockMoves || keepAwake?.get() === true || returnT.get() < 1;
  }, [autoSleep, isFrameLoopActive, displayValue, displayMin, displayMax, displayWindow, timestamp,
    liveEdge, edgeValue, frameRefs, frameScratchRef, debugFrameStats, viewEnd, nowOverrideSV, pausedSV, keepAwake, returnT]);

  const prepareWake = useCallback(() => {
    "worklet";
    // Read the arrays themselves, not a length/endpoints fingerprint: modify()
    // can change an interior value without changing any of those quantities.
    // History revisions also notify when a reveal bridge suppresses a same-array
    // source update. A sleeping engine must wake to consume that invalidation.
    return [pointHistory.get(), candleHistory.get(), data.get(), value.get(), candles?.get(), liveCandle?.get(), canvasWidth.get(),
      canvasHeight.get(), timeWindow.get(), smoothing.get(), rangeAnimationSV.get(), adaptiveSpeedBoostSV.get(),
      exaggerateSV.get(), referenceValue.get(), referenceValues.get(), thresholdRangePoints.get(),
      thresholdRangeExtendToStart.get(), thresholdRangeExtendToNow.get(), nonNegativeSV.get(),
      maxValueSV.get(), minRangeSV.get(), yRangeScale?.get(), nowOverrideSV.get(), windowBufferSV.get(), windowBufferSecondsSV.get(), pausedSV.get(),
      viewEnd.get(), viewWindow.get(), viewRange.get(), viewRangeGestureOwned.get(), viewWindowSmoothingSV.get(), allowFutureViewEndSV.get(), returnT.get(), returnFrom.get(),
      snapSV.get(), modeSV.get(), candleGapsSV.get(), candleGapBridgeNoTradesSV.get(),
      candleGapBridgeUnavailableSV.get(), candleGapBridgeUnknownSV.get(), isFrameLoopActive?.get(),
      keepAwake?.get(), wakeSignal?.get()];
  }, [pointHistory, candleHistory, data, value, candles, liveCandle, canvasWidth, canvasHeight, timeWindow, smoothing, rangeAnimationSV,
    adaptiveSpeedBoostSV, exaggerateSV, referenceValue, referenceValues, thresholdRangePoints,
    thresholdRangeExtendToStart, thresholdRangeExtendToNow, nonNegativeSV, maxValueSV, minRangeSV, yRangeScale,
    nowOverrideSV, windowBufferSV, windowBufferSecondsSV, pausedSV, viewEnd, viewWindow, viewRange, viewRangeGestureOwned, viewWindowSmoothingSV, allowFutureViewEndSV, returnT,
    returnFrom, snapSV, modeSV, candleGapsSV, candleGapBridgeNoTradesSV, candleGapBridgeUnavailableSV,
    candleGapBridgeUnknownSV, isFrameLoopActive, keepAwake, wakeSignal]);

  const wakeLoop = useDemandFrameLoop(autoSleep && !isStatic, prepareWake, tickFrame);
  const wake = useCallback(() => {
    "worklet";
    if (!autoSleep || isStatic) return;
    // Gestures need a fresh live boundary BEFORE clamping their first delta.
    if (isFrameLoopActive?.get() !== false) {
      liveEdge.set(
        (nowOverrideSV.get() ?? Date.now() / 1000) +
          windowBufferSV.get() * timeWindow.get() +
          Math.max(0, windowBufferSecondsSV.get()),
      );
    }
    wakeLoop();
  }, [autoSleep, isStatic, isFrameLoopActive, liveEdge, nowOverrideSV, windowBufferSV, windowBufferSecondsSV, timeWindow, wakeLoop]);

  const legacyActive = !isStatic && !autoSleep;
  const engineFrameCallback = useFrameCallback((frameInfo) => {
    "worklet";
    tickFrame(frameInfo.timeSincePreviousFrame ?? MS_PER_FRAME_60FPS);
  }, legacyActive);
  useEffect(() => {
    engineFrameCallback.setActive(legacyActive);
  }, [legacyActive, engineFrameCallback]);

  // When time-scroll is disabled while scrolled back, return the window to the
  // live edge. With a positive duration this glides: snapshot the frozen edge into
  // `returnFrom`, clear `viewEnd` (so the tick stops freezing and follows), and
  // animate `returnT` 0→1 — the tick interpolates `returnFrom`→live by that
  // progress, landing exactly on live. Duration 0 (`returnToLive: false`) just
  // clears `viewEnd` for an instant snap. Clearing `viewEnd` also means a later
  // re-enable resumes from live, not the stale frozen position. All on the UI
  // thread, no JS round-trip. See #164.
  useAnimatedReaction(
    () => scrollEnabledSV.value,
    /* istanbul ignore next -- Reanimated reaction driven by a prop→derived change; not exercised under the SharedValue mock (see the viewWindow-reset test note), verified in-app */
    (enabled, prev) => {
      if (hasViewport) return;
      if (prev === true && !enabled && viewEnd.value != null) {
        const ms = returnToLiveMsSV.value;
        if (ms > 0) {
          returnFrom.value = viewEnd.value;
          cancelAnimation(viewEnd);
          viewEnd.value = null;
          returnT.value = 0;
          returnT.value = withTiming(1, {
            duration: ms,
            easing: Easing.out(Easing.cubic),
          });
        } else {
          cancelAnimation(viewEnd);
          viewEnd.value = null; // returnT stays 1 → tick pins to live (instant)
        }
      }
    },
  );

  // One-shot settle for static charts: the fingerprint changes when the canvas
  // lays out (width 0→real) or the framing inputs change, and the handler runs a
  // single snap tick (smoothing=1). Inert when not static — `prepare` returns a
  // constant so it never fires.
  useAnimatedReaction(
    () => {
      if (!isStaticSV.get()) return null; // inert when not static
      return {
        revision:
          modeSV.get() === "candle" ? candleHistory.get() : pointHistory.get(),
        fingerprint: [
          value.get(),
          canvasWidth.get(),
          canvasHeight.get(),
          timeWindow.get(),
          viewEnd.get(),
          viewWindowSmoothingSV.get(),
          // `nowOverride` sets the right edge and `smoothing` changes when
          // `static` flips. Reading them here makes them inputs of this mapper,
          // so a same-render prop change can't settle on their previous values.
          nowOverrideSV.get(),
          smoothing.get(),
          // Range props can arrive after the data shared value. Re-settle when
          // those bounds change too, rather than retaining the previous scale
          // until another data/layout update (static charts have no frame loop).
          maxValueSV.get(),
          minRangeSV.get(),
          nonNegativeSV.get(),
          yRangeScale?.get(),
          referenceValue.get(),
          ...(referenceValues.get() ?? []),
        ].join(","),
      };
    },
    (curr, prev) => {
      if (
        !isStaticSV.get() ||
        curr === null ||
        (curr.revision === prev?.revision &&
          curr.fingerprint === prev?.fingerprint)
      )
        return;
      applyLiveChartEngineFrame(
        { timeSincePreviousFrame: MS_PER_FRAME_60FPS },
        frameRefs,
        frameScratchRef.current!,
      );
    },
    // Reanimated otherwise derives dependencies from closure values. Keeping
    // this mapper registered in its original hook-order position ensures range
    // settling runs before the path mappers on a static data swap. See #329.
    [frameRefs, frameScratchRef],
  );

  return {
    wake,
    data,
    value,
    displayValue,
    displayMin,
    displayMax,
    displayWindow,
    timeWindow,
    canvasWidth,
    canvasHeight,
    timestamp,
    viewEnd,
    viewWindow,
    viewRange,
    viewRangeGestureOwned,
    fitMin,
    fitMax,
    returnT,
    returnFrom,
    following,
    liveEdge,
    edgeValue,
    extremaMinValue,
    extremaMaxValue,
    extremaMinTime,
    extremaMaxTime,
  };
}
