import { useLayoutEffect, useRef, useState } from "react";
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
import { MS_PER_FRAME_60FPS, RETURN_TO_LIVE_MS } from "../constants";
import type { LiveChartSeriesProps, LiveChartPoint, SeriesRangeAnimationConfig, SeriesConfig } from "../types";
import {
  tickLiveChartSeriesEngineFrame,
  type MultiEngineTickInput,
  type MultiEngineTickMutable,
} from "./liveChartSeriesEngineTick";
import type { ChartEngineScroll, MultiEngineState } from "./useLiveChartEngine";

export interface MultiSeriesEngineConfig {
  series: SharedValue<SeriesConfig[]>;
  timeWindow: number;
  historyStartTime?: number;
  smoothing: number;
  rangeAnimation?: SeriesRangeAnimationConfig;
  /** Extra catch-up speed added to `smoothing` when a series tip lags. */
  adaptiveSpeedBoost?: number;
  exaggerate?: boolean;
  referenceValue?: number;
  referenceValues?: number[];
  nonNegative?: boolean;
  maxValue?: number;
  minRange?: number;
  /** Positive, finite live Y-range multiplier (1 = auto-fit); read each frame. */
  yRangeScale?: SharedValue<number>;
  nowOverride?: number;
  presentationTime?: SharedValue<number | undefined>;
  timeHorizon?: LiveChartSeriesProps["timeHorizon"];
  windowBuffer?: number;
  /** Right-edge buffer in seconds. Does not scale with the visible window. */
  windowBufferSeconds?: number;
  paused?: boolean;
  /**
   * Whether the `timeScroll` gesture is active. Flipping to `false` while scrolled
   * back clears {@link ChartEngineScroll.viewEnd} and **glides** the window back to
   * the live edge (eased, not an instant jump), so disabling time-scroll never
   * strands the chart at a past position. See #164.
   */
  scrollEnabled?: boolean;
  /**
   * Honor a `viewEnd` parked at or past the live edge — set when
   * `timeScroll.overscroll` is active so the pan/pinch gestures can drag into
   * blank future space. See {@link MultiEngineTickInput.allowFutureViewEnd}.
   */
  allowFutureViewEnd?: boolean;
  /**
   * Duration (ms) of the return-to-live glide when {@link scrollEnabled} flips to
   * `false` while scrolled back. `0` snaps instantly. Defaults to
   * {@link RETURN_TO_LIVE_MS}. Resolved from `timeScroll.returnToLive`. See #164.
   */
  returnToLiveMs?: number;
  /**
   * Opaque key that snaps the framing to its target in one frame whenever it
   * changes (the next tick bypasses `smoothing` for the window, Y-range, and
   * series tips, then normal easing resumes). Lets a timeframe / dataset switch
   * land instantly while live ticks stay smooth. See {@link LiveChartSeriesProps.snapKey}.
   */
  snapKey?: string | number;
}

/** Constant React props copied with the frame worklet; no mapper/SharedValue is needed. */
type FrameParameter<T> = Pick<SharedValue<T>, "value">;

export interface MultiEngineFrameRefs {
  series: SharedValue<SeriesConfig[]>;
  /** Drawing input published with this frame's range/tips. Optional for standalone callers. */
  renderedSeries?: SharedValue<SeriesConfig[]>;
  displaySeriesValues: SharedValue<number[]>;
  smoothRecordedTail?: SharedValue<boolean>;
  seriesOpacities: SharedValue<number[]>;
  displayMin: SharedValue<number>;
  displayMax: SharedValue<number>;
  /** Persist untransformed fitted bounds even without a scratch container. */
  fittedMinSV?: SharedValue<number | undefined>;
  fittedMaxSV?: SharedValue<number | undefined>;
  displayWindow: SharedValue<number>;
  timestamp: SharedValue<number>;
  canvasWidth: SharedValue<number>;
  canvasHeight: SharedValue<number>;
  timeWindow: FrameParameter<number>;
  smoothing: FrameParameter<number>;
  rangeAnimationSV?: FrameParameter<SeriesRangeAnimationConfig | undefined>;
  adaptiveSpeedBoostSV?: FrameParameter<number | undefined>;
  exaggerateSV: FrameParameter<boolean>;
  referenceValue: FrameParameter<number | undefined>;
  referenceValues?: FrameParameter<number[] | undefined>;
  nonNegativeSV?: FrameParameter<boolean>;
  maxValueSV?: FrameParameter<number | undefined>;
  minRangeSV?: FrameParameter<number | undefined>;
  yRangeScaleSV?: SharedValue<number>;
  nowOverrideSV?: FrameParameter<number | undefined>;
  presentationTimeSV?: SharedValue<number | undefined>;
  timeHorizon?: LiveChartSeriesProps["timeHorizon"];
  horizonExtensionSV?: SharedValue<number>;
  /** Drawn viewport, including the horizon. Frame easing and gestures use the ordinary pair. */
  presentedViewport?: Pick<MultiEngineState, "timestamp" | "displayWindow">;
  historyStartTimeSV?: FrameParameter<number | undefined>;
  currentTimeSV?: SharedValue<number>;
  fullHistoryWindowSV?: SharedValue<number | null>;
  windowBufferSV?: FrameParameter<number>;
  /** Preserves the absolute future boundary independently of the zoom window. */
  windowBufferSecondsSV?: FrameParameter<number>;
  pausedSV: FrameParameter<boolean>;
  /** Pan-scroll right-edge override (null = follow live). Optional for callers/tests. */
  viewEndSV?: SharedValue<number | null>;
  /** Honor a `viewEnd` past the live edge (timeScroll.overscroll). Optional. */
  allowFutureViewEndSV?: FrameParameter<boolean>;
  /** "Return to live" glide progress (0→1); the right edge eases to live. Optional. */
  returnTSV?: SharedValue<number>;
  /** Frozen right-edge time the return glide starts from. Optional. */
  returnFromSV?: SharedValue<number>;
  /** Pinch-zoom window-width override (null = follow timeWindow). Optional for callers/tests. */
  viewWindowSV?: SharedValue<number | null>;
  /** Receives the computed live edge each frame. Optional for callers/tests. */
  liveEdgeSV?: SharedValue<number>;
  followingSV?: SharedValue<boolean>;
  /**
   * One-shot "snap the framing this frame" flag (set by the `snapKey` effect).
   * Consumed and cleared by {@link applyLiveChartSeriesEngineFrame} after the
   * tick. Optional for callers/tests.
   */
  snapSV?: SharedValue<boolean>;
  /** Wait for measured, visible data before fitting the initial range. */
  initialFitPendingSV?: SharedValue<boolean>;
  extremaMinValue: SharedValue<number>;
  extremaMaxValue: SharedValue<number>;
  extremaMinTime: SharedValue<number>;
  extremaMaxTime: SharedValue<number>;
}

/**
 * Reusable per-frame scratch for {@link applyLiveChartSeriesEngineFrame}. The
 * output arrays ping-pong so the assigned reference still changes each frame
 * (Reanimated propagates on reference change), while the state/input containers
 * are mutated in place. Create one per engine.
 */
export interface MultiSeriesEngineScratch {
  dvA: number[];
  dvB: number[];
  opA: number[];
  opB: number[];
  tick: boolean;
  state: MultiEngineTickMutable;
  input: MultiEngineTickInput;
}

/** Allocate one multi-series frame scratch. Call once per engine instance. */
export function makeMultiSeriesEngineScratch(): MultiSeriesEngineScratch {
  const dvA: number[] = [];
  const dvB: number[] = [];
  const opA: number[] = [];
  const opB: number[] = [];
  return {
    dvA,
    dvB,
    opA,
    opB,
    tick: false,
    state: {
      displayMin: 0,
      displayMax: 1,
      displayWindow: 0,
      timestamp: 0,
      liveEdge: 0,
      displayValues: dvA,
      opacities: opA,
      extremaMinValue: NaN,
      extremaMaxValue: NaN,
      extremaMinTime: NaN,
      extremaMaxTime: NaN,
    },
    input: {
      dt: MS_PER_FRAME_60FPS,
      canvasWidth: 0,
      canvasHeight: 0,
      timeWindow: 0,
      smoothing: 0,
      exaggerate: false,
      referenceValue: undefined,
      series: [],
    },
  };
}

/**
 * One frame of the multi-series chart engine.
 * Mirrors `applyLiveChartEngineFrame` but iterates over each series
 * to lerp per-series display values and opacities. Extracted as a
 * pure function so it can be called from both `useFrameCallback` and tests.
 *
 * Pass `scratch` to reuse the output arrays plus state/input containers across
 * frames; omit it (tests) to retain the standalone allocation fallback.
 */
export function applyLiveChartSeriesEngineFrame(
  frameInfo: { timeSincePreviousFrame?: number | null },
  sv: MultiEngineFrameRefs,
  scratch?: MultiSeriesEngineScratch,
): void {
  "worklet";
  const dt = frameInfo.timeSincePreviousFrame ?? MS_PER_FRAME_60FPS;
  // One-shot settle: a `snapKey` change set this flag; consume it for this tick
  // and clear it below so only this frame snaps (live ticks stay smoothed).
  const snap = sv.snapSV?.value ?? false;
  const seriesSnap = sv.series.value;
  let initialFit = false;
  if (sv.initialFitPendingSV?.value && sv.canvasWidth.value > 0 && sv.canvasHeight.value > 0) {
    for (let i = 0; i < seriesSnap.length; i++) {
      const s = seriesSnap[i];
      if (s.visible !== false && s.data.length > 0 && Number.isFinite(s.value)) {
        initialFit = true;
        break;
      }
    }
  }
  const curDv = sv.displaySeriesValues.value;
  const curOp = sv.seriesOpacities.value;
  let displayValues: number[];
  let opacities: number[];
  if (scratch) {
    scratch.tick = !scratch.tick;
    displayValues = scratch.tick ? scratch.dvA : scratch.dvB;
    opacities = scratch.tick ? scratch.opA : scratch.opB;
    displayValues.length = curDv.length;
    for (let i = 0; i < curDv.length; i++) displayValues[i] = curDv[i];
    opacities.length = curOp.length;
    for (let i = 0; i < curOp.length; i++) opacities[i] = curOp[i];
  } else {
    displayValues = curDv.slice();
    opacities = curOp.slice();
  }
  const state: MultiEngineTickMutable = scratch?.state ?? {
    displayMin: 0,
    displayMax: 1,
    displayWindow: 0,
    timestamp: 0,
    liveEdge: 0,
    displayValues,
    opacities,
    extremaMinValue: NaN,
    extremaMaxValue: NaN,
    extremaMinTime: NaN,
    extremaMaxTime: NaN,
  };
  state.displayMin = sv.displayMin.value;
  state.displayMax = sv.displayMax.value;
  state.fittedMin = sv.fittedMinSV?.value ?? state.fittedMin;
  state.fittedMax = sv.fittedMaxSV?.value ?? state.fittedMax;
  // A pinch supplies the exact width for its focal edge. Apply both on this
  // frame so drawing and paging always read a complete viewport.
  const requestedWindow = sv.viewWindowSV?.value;
  state.displayWindow = requestedWindow ?? sv.displayWindow.value;
  state.timestamp = sv.timestamp.value;
  state.liveEdge = sv.liveEdgeSV?.value ?? 0;
  state.displayValues = displayValues;
  state.opacities = opacities;
  state.extremaMinValue = sv.extremaMinValue.value;
  state.extremaMaxValue = sv.extremaMaxValue.value;
  state.extremaMinTime = sv.extremaMinTime.value;
  state.extremaMaxTime = sv.extremaMaxTime.value;

  const input: MultiEngineTickInput = scratch?.input ?? {
    dt,
    canvasWidth: 0,
    canvasHeight: 0,
    timeWindow: 0,
    smoothing: 0,
    exaggerate: false,
    referenceValue: undefined,
    series: seriesSnap,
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
  input.nonNegative = sv.nonNegativeSV?.value ?? false;
  input.maxValue = sv.maxValueSV?.value;
  input.minRange = sv.minRangeSV?.value;
  input.yRangeScale = sv.yRangeScaleSV?.value ?? 1;
  input.nowOverride = sv.nowOverrideSV?.value;
  input.presentationTime = sv.presentationTimeSV?.value;
  input.timeHorizonAt = sv.timeHorizon?.at;
  input.timeHorizonProgress = sv.timeHorizon?.progress.value;
  input.historyStartTime = sv.historyStartTimeSV?.value;
  input.windowBuffer = sv.windowBufferSV?.value ?? 0;
  input.windowBufferSeconds = sv.windowBufferSecondsSV?.value ?? 0;
  input.series = seriesSnap;
  input.nowSeconds = Date.now() / 1000;
  input.paused = sv.pausedSV.value;
  input.snap = snap || initialFit;
  input.viewEnd = sv.viewEndSV?.value;
  input.allowFutureViewEnd = sv.allowFutureViewEndSV?.value ?? false;
  input.returnT = sv.returnTSV?.value;
  input.returnFrom = sv.returnFromSV?.value;
  input.viewWindow = requestedWindow;
  tickLiveChartSeriesEngineFrame(state, input);
  sv.displayMin.value = state.displayMin;
  sv.displayMax.value = state.displayMax;
  if (sv.fittedMinSV) sv.fittedMinSV.value = state.fittedMin;
  if (sv.fittedMaxSV) sv.fittedMaxSV.value = state.fittedMax;
  sv.displayWindow.value = state.displayWindow;
  sv.timestamp.value = state.timestamp;
  const extension = state.horizonExtension!;
  if (sv.horizonExtensionSV) sv.horizonExtensionSV.value = extension;
  if (sv.presentedViewport) {
    sv.presentedViewport.timestamp.value = state.timestamp + extension;
    sv.presentedViewport.displayWindow.value = state.displayWindow + extension;
  }
  if (sv.liveEdgeSV) sv.liveEdgeSV.value = state.liveEdge;
  if (sv.followingSV) sv.followingSV.value = state.following!;
  if (sv.currentTimeSV) sv.currentTimeSV.value = state.currentTime!;
  if (sv.fullHistoryWindowSV) sv.fullHistoryWindowSV.value = state.fullHistoryWindow ?? null;
  sv.displaySeriesValues.value = state.displayValues;
  if (sv.smoothRecordedTail) sv.smoothRecordedTail.value = state.smoothRecordedTail ?? false;
  sv.seriesOpacities.value = state.opacities;
  sv.extremaMinValue.value = state.extremaMinValue;
  sv.extremaMaxValue.value = state.extremaMaxValue;
  sv.extremaMinTime.value = state.extremaMinTime;
  sv.extremaMaxTime.value = state.extremaMaxTime;
  // Drawing must not react to replacement histories before the engine has
  // calculated their range and tips. Publish from the same measured frame and
  // the same input read above. Copy entries because producers can mutate live
  // values in place; retain history arrays to avoid copying every point per frame.
  if (sv.renderedSeries && input.canvasWidth !== 0 && input.canvasHeight !== 0) {
    const rendered: SeriesConfig[] = [];
    for (let i = 0; i < seriesSnap.length; i++) {
      rendered.push({ ...seriesSnap[i] });
    }
    sv.renderedSeries.value = rendered;
  }
  if (initialFit && sv.initialFitPendingSV) sv.initialFitPendingSV.value = false;
  // Clear the one-shot snap so the next frame eases normally again — but only
  // once a real (measured) frame consumed it (the tick early-returns on a
  // zero-size canvas before applying the snap). See applyLiveChartEngineFrame.
  if (snap && sv.snapSV && sv.canvasWidth.value !== 0 && sv.canvasHeight.value !== 0) {
    sv.snapSV.value = false;
  }
}

/**
 * UI-thread engine for multi-series charts. Dummies `data` / `value` / `displayValue`
 * mirror single-series fields for hooks that still read them.
 */
export function useLiveChartSeriesEngine(
  config: MultiSeriesEngineConfig,
): MultiEngineState & ChartEngineScroll & {
  currentTime: SharedValue<number>;
  navigationWindow: SharedValue<number>;
  navigationEnd: SharedValue<number>;
  fullHistoryWindow: SharedValue<number | null>;
} {
  // Pinch-zoom window-width override (null = follow the configured window).
  // Declared first so `timeWindow` folds it in — see useLiveChartEngine.
  const viewWindow = useSharedValue<number | null>(null);
  const fullHistoryWindow = useSharedValue<number | null>(null);
  const navigationWindow = useSharedValue(config.timeWindow);
  const horizonExtension = useSharedValue(0);
  const displayWindow = useSharedValue(config.timeWindow);
  const baseTimeWindow = config.timeWindow;
  const timeWindow = useDerivedValue(() => {
    // During a reveal, select ticks across the whole painted span. Ordinary
    // zoom and preset transitions select ticks from their destination (#126).
    if (horizonExtension.value > 0) return displayWindow.value;
    return viewWindow.value ?? fullHistoryWindow.value ?? baseTimeWindow;
  });
  // These are React props, not UI-thread signals. The registered frame and
  // return-to-live worklets capture a fresh snapshot when props change. Keeping
  // them as plain values avoids one native mutable and mapper per parameter.
  const configuredTimeWindow = { value: config.timeWindow };
  const historyStartTimeSV = { value: config.historyStartTime };
  const smoothing = { value: config.smoothing };
  const rangeAnimationSV = { value: config.rangeAnimation };
  const adaptiveSpeedBoostSV = { value: config.adaptiveSpeedBoost };
  const exaggerateSV = { value: config.exaggerate ?? false };
  const referenceValue = { value: config.referenceValue };
  const referenceValues = { value: config.referenceValues };
  const nonNegativeSV = { value: config.nonNegative ?? false };
  const maxValueSV = { value: config.maxValue };
  const minRangeSV = { value: config.minRange };
  const nowOverrideSV = { value: config.nowOverride };
  const windowBufferSV = { value: config.windowBuffer ?? 0 };
  const windowBufferSecondsSV = { value: config.windowBufferSeconds ?? 0 };
  const pausedSV = { value: config.paused ?? false };
  // Whether time-scroll is active — drives the return-to-live reaction below.
  // Defaults to enabled (legacy behavior).
  const scrollEnabledSV = { value: config.scrollEnabled ?? true };
  // Honor a viewEnd parked past the live edge (timeScroll.overscroll).
  const allowFutureViewEndSV = { value: config.allowFutureViewEnd ?? false };
  // Return-to-live glide duration (ms); 0 = instant snap. Read by the reaction.
  const returnToLiveMsSV = { value: config.returnToLiveMs ?? RETURN_TO_LIVE_MS };

  const displayMin = useSharedValue(0);
  const displayMax = useSharedValue(1);
  const fittedMinSV = useSharedValue<number | undefined>(undefined);
  const fittedMaxSV = useSharedValue<number | undefined>(undefined);
  const canvasWidth = useSharedValue(0);
  const canvasHeight = useSharedValue(0);
  // Seed once; overwritten by the frame callback on the first tick.
  const [initialTimestamp] = useState(() => Date.now() / 1000);
  const navigationEnd = useSharedValue(initialTimestamp);
  const timestamp = useSharedValue(initialTimestamp);
  const currentTime = useSharedValue(initialTimestamp);
  const tipTime = useDerivedValue(() => Math.min(timestamp.value, currentTime.value));

  // Pan-scroll state (see useLiveChartEngine). Defaults to following live.
  const viewEnd = useSharedValue<number | null>(null);
  const liveEdge = useSharedValue(initialTimestamp);
  const following = useSharedValue(!config.paused);
  // "Return to live" glide (see #164) — `returnT` rests at 1; the reaction below
  // animates it 0→1 from `returnFrom` when time-scroll is disabled while scrolled.
  const returnT = useSharedValue(1);
  const returnFrom = useSharedValue(0);

  const displaySeriesValues = useSharedValue<number[]>([]);
  const smoothRecordedTail = useSharedValue(false);
  const seriesOpacities = useSharedValue<number[]>([]);
  const renderedSeries = useSharedValue<SeriesConfig[]>([]);

  // Live data extrema (value + time of the visible high / low across series).
  const extremaMinValue = useSharedValue(NaN);
  const extremaMaxValue = useSharedValue(NaN);
  const extremaMinTime = useSharedValue(NaN);
  const extremaMaxTime = useSharedValue(NaN);

  const data = useSharedValue<LiveChartPoint[]>([]);
  const value = useSharedValue(0);
  const displayValue = useSharedValue(0);

  // One-shot "snap the framing" flag — flipped by the effect when `snapKey`
  // changes, consumed + cleared by the next frame (mirrors useLiveChartEngine).
  const snapSV = useSharedValue(false);
  // A placeholder 0–1 range must not delay the first visible chart when
  // expansion animation is enabled. Consume this only after data and size arrive.
  const initialFitPendingSV = useSharedValue(true);
  const lastSnapKey = useRef(config.snapKey);
  // Layout effect so the snap flag lands before the commit paints — a passive
  // effect leaves one frame of new data in the old framing (mirrors useLiveChartEngine).
  useLayoutEffect(() => {
    if (config.snapKey === lastSnapKey.current) return;
    lastSnapKey.current = config.snapKey;
    snapSV.set(true);
  }, [config.snapKey, snapSV]);

  const { series } = config;

  // Reused per-frame output buffers (ping-ponged) — see applyLiveChartSeriesEngineFrame.
  const scratchRef = useRef<MultiSeriesEngineScratch | null>(null);
  if (scratchRef.current === null) {
    // React permits this predictable lazy-ref initialization: https://react.dev/reference/react/useRef#avoiding-recreating-the-ref-contents
    // react-doctor-disable-next-line react-doctor/no-ref-current-in-render -- false positive for React's documented lazy-ref exception
    scratchRef.current = makeMultiSeriesEngineScratch();
  }

  const frameRefs: MultiEngineFrameRefs = {
    series,
    renderedSeries,
    displaySeriesValues,
    smoothRecordedTail,
    seriesOpacities,
    displayMin,
    displayMax,
    fittedMinSV,
    fittedMaxSV,
    displayWindow: navigationWindow,
    timestamp: navigationEnd,
    presentedViewport: { timestamp, displayWindow },
    canvasWidth,
    canvasHeight,
    timeWindow: configuredTimeWindow,
    historyStartTimeSV,
    fullHistoryWindowSV: fullHistoryWindow,
    smoothing,
    rangeAnimationSV,
    adaptiveSpeedBoostSV,
    exaggerateSV,
    referenceValue,
    referenceValues,
    nonNegativeSV,
    maxValueSV,
    minRangeSV,
    yRangeScaleSV: config.yRangeScale,
    nowOverrideSV,
    presentationTimeSV: config.presentationTime,
    timeHorizon: config.timeHorizon,
    horizonExtensionSV: horizonExtension,
    currentTimeSV: currentTime,
    windowBufferSV,
    windowBufferSecondsSV,
    pausedSV,
    viewEndSV: viewEnd,
    allowFutureViewEndSV,
    returnTSV: returnT,
    returnFromSV: returnFrom,
    viewWindowSV: viewWindow,
    liveEdgeSV: liveEdge,
    followingSV: following,
    snapSV,
    initialFitPendingSV,
    extremaMinValue,
    extremaMaxValue,
    extremaMinTime,
    extremaMaxTime,
  };

  useFrameCallback((frameInfo) => {
    "worklet";
    const scratch = scratchRef.current!;
    applyLiveChartSeriesEngineFrame(
      frameInfo,
      frameRefs,
      scratch,
    );
  });

  // Return the window to live when time-scroll is disabled while scrolled back
  // (mirrors useLiveChartEngine): with a positive duration, glide — snapshot the
  // frozen edge, clear `viewEnd`, and animate `returnT` 0→1 so the tick eases
  // `returnFrom`→live; duration 0 just clears `viewEnd` for an instant snap.
  // Clearing `viewEnd` also means a later re-enable resumes from live. See #164.
  useAnimatedReaction(
    () => scrollEnabledSV.value,
    /* istanbul ignore next -- Reanimated reaction driven by a prop→derived change; not exercised under the SharedValue mock, verified in-app */
    (enabled, prev) => {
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
          viewEnd.value = null;
        }
      }
    },
  );

  return {
    data,
    value,
    displayValue,
    displayMin,
    displayMax,
    displayWindow,
    navigationWindow,
    navigationEnd,
    timeWindow,
    canvasWidth,
    canvasHeight,
    timestamp,
    viewEnd,
    viewWindow,
    following,
    liveEdge,
    currentTime,
    tipTime,
    fullHistoryWindow,
    series: renderedSeries,
    displaySeriesValues,
    smoothRecordedTail,
    seriesOpacities,
    extremaMinValue,
    extremaMaxValue,
    extremaMinTime,
    extremaMaxTime,
  };
}
