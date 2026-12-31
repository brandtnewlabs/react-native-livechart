import { type SkFont } from "@shopify/react-native-skia";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Gesture } from "react-native-gesture-handler";
import {
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { BADGE_METRICS_DEFAULTS, X_AXIS_LABEL_OFFSET_Y } from "../constants";
import type { ResolvedScrubActionConfig } from "../core/resolveConfig";
import type { SingleEngineState } from "../core/useLiveChartEngine";
import { type ChartPadding } from "../draw/line";
import { lineGapContainsData, previousLineValueAtTime } from "../draw/lineGap";
import { interpolateAtTime } from "../math/interpolate";
import {
  pickCandleGapAtTime,
  previousCandleCloseAtTime,
} from "../math/candleGaps";
import { pickCandleAtTime } from "../math/pickCandle";
import type {
  BadgeMetrics,
  CandleGap,
  CandlePoint,
  LiveChartPalette,
  Marker,
  ScrubActionPoint,
  ScrubPoint,
} from "../types";
import {
  clampPlotX,
  computeActionBadgeLayout,
  computeCandleTooltipLayout,
  computeCrosshairOpacity,
  computeLineGapTooltipLayout,
  computeScrubDotY,
  computeScrubTime,
  computeTimeBadgeLayout,
  computeValueAtY,
  deriveCrosshairTooltipSingle,
  HIDDEN_ACTION_BADGE,
  HIDDEN_TIME_BADGE,
  HIDDEN_TOOLTIP,
  pointInRect,
  resolveScrubHitSlop,
  SCRUB_ACTIVATE_X_PX,
  SCRUB_FAIL_Y_PX,
  snapPrice,
  snapScrubXToCandleCenter,
  startPlainScrub,
  type CrosshairState,
  updatePlainScrub,
} from "./crosshairShared";
import {
  delayedPanTouchCancelled,
  delayedPanTouchDown,
  delayedPanTouchMove,
  delayedPanTouchUp,
  resetDelayedPanGuard,
  shouldStartDelayedPan,
} from "./delayedPanGuard";
import { useScrubMarkers, type ScrubMarkerOptions } from "./useScrubMarkers";

import { useLatestCallback } from "./useLatestCallback";

const ACTION_HIT_SLOP = 6;
const RETICLE_HIT = 14;

/**
 * Movement (px) a scrub-action *tap* (place / press / dismiss) may travel before
 * it's treated as a drag — the Tap's `maxDistance`. ~Touch slop, so a finger that
 * jitters a few px still registers as a tap rather than failing.
 */
const SCRUB_ACTION_TAP_SLOP = 10;

/**
 * Default press-hold (ms) before the live scrub / lock-adjust pan activates in
 * scrub-action ("order ticket") mode. A quick tap places or acts on the reticle;
 * the scrub crosshair only appears on a deliberate hold, so a tap never flashes
 * it. Overridden by an explicit `scrub.panGestureDelay`.
 */
const SCRUB_ACTION_PRESS_HOLD_MS = 200;

/** Clamp a Y pixel to the plot's vertical bounds. */
/* istanbul ignore next -- worklet, called only from UI-thread gesture handlers */
function clampPlotY(
  y: number,
  padTop: number,
  canvasHeight: number,
  padBottom: number,
): number {
  "worklet";
  return Math.min(canvasHeight - padBottom, Math.max(padTop, y));
}

export type { CrosshairState, TooltipLayout } from "./crosshairShared";
export type { ScrubPoint };

export {
  computeCandleTooltipLayout,
  computeCrosshairOpacity,
  computeLineGapTooltipLayout,
  computeScrubTime,
  computeTooltipLayout,
  computeTooltipLayoutMulti,
  deriveCrosshairTooltipSingle,
  deriveScrubValueSingle,
  HIDDEN_TOOLTIP,
} from "./crosshairShared";

export interface CrosshairChartOpts {
  /** Track finger Y for the optional free-crosshair guides. */
  freeCrosshair?: boolean;
  mode: "line" | "candle";
  candles?: SharedValue<CandlePoint[]>;
  liveCandle?: SharedValue<CandlePoint | null>;
  candleWidthSecs?: number;
  gaps?: CandleGap[];
  bridgeNoTrades?: boolean;
  bridgeUnavailable?: boolean;
  bridgeUnknown?: boolean;
}

/** Stable empty gap list so the crosshair worklets that capture it aren't
 *  re-registered on every render when the chart has no gaps. */
const EMPTY_GAPS: CandleGap[] = [];

function resolveCrosshairSettings(
  chartOpts: CrosshairChartOpts | undefined,
  scrubAction: ResolvedScrubActionConfig | null | undefined,
  onScrubAction: ((point: ScrubActionPoint) => void) | undefined,
  clampToPlot: boolean,
) {
  const hasScrubAction = scrubAction != null;
  return {
    hasScrubAction,
    clampPlainScrubToPlot: clampToPlot && !hasScrubAction,
    hasOnScrubAction: onScrubAction != null,
    dismissOnTapOutside: scrubAction?.dismissOnTapOutside ?? false,
    dismissOnAction: scrubAction?.dismissOnAction ?? false,
    snapIncrement: scrubAction?.snap,
    actionIcon: scrubAction?.icon ?? "+",
    actionShowText: scrubAction?.text ?? true,
    hasTimeBadge: scrubAction?.timeBadge ?? false,
    isCandleMode: chartOpts?.mode === "candle",
    candlesSV: chartOpts?.candles,
    liveCandleSV: chartOpts?.liveCandle,
    candleWidthSecs: chartOpts?.candleWidthSecs ?? 60,
    chartGaps: chartOpts?.gaps ?? EMPTY_GAPS,
    bridgeNoTrades: chartOpts?.bridgeNoTrades ?? false,
    bridgeUnavailable: chartOpts?.bridgeUnavailable ?? false,
    bridgeUnknown: chartOpts?.bridgeUnknown ?? false,
  };
}

/**
 * Single-series crosshair + scrub. Use `useCrosshairSeries` for `LiveChartSeries`.
 */
export function useCrosshair(
  engine: SingleEngineState,
  paddingInput: ChartPadding,
  _palette: LiveChartPalette,
  formatValue: (v: number) => string,
  formatTime: (t: number) => string,
  font: SkFont,
  enabled: boolean,
  onScrub?: (point: ScrubPoint | null) => void,
  chartOpts?: CrosshairChartOpts,
  /** Press-and-hold delay (ms) before scrubbing activates. 0 = immediate. */
  panGestureDelay = 0,
  onGestureStart?: () => void,
  onGestureEnd?: () => void,
  /** Scrub-action ("order ticket") config; `null`/omitted disables lock mode. */
  scrubAction?: ResolvedScrubActionConfig | null,
  onScrubAction?: (point: ScrubActionPoint) => void,
  /** Badge geometry (gutter margins / pad) for the action pill. */
  badgeMetrics: BadgeMetrics = BADGE_METRICS_DEFAULTS,
  /**
   * Worklet predicate: true when a tap at (x, y) lands on another interactive
   * overlay (a marker, or a pressable reference-line badge). The scrub-action tap
   * defers to it (no reticle placed) so that overlay's tap handler can act.
   * Omitted when nothing coexists.
   */
  deferTapHit?: (x: number, y: number) => boolean,
  /** Where the tooltip pill sits relative to the scrub line. Default `"side"`. */
  tooltipPlacement: "side" | "top" | "bottom" | "point" = "side",
  /** Render the value row in the default tooltip. Default `true`. */
  tooltipShowValue = true,
  /** Render the time row in the default tooltip. Default `true`. */
  tooltipShowTime = true,
  /** Gap (px) between the tooltip and the plot edge it's pinned to. Default `8`. */
  tooltipMargin = 8,
  /**
   * Height (px) of a bottom band to exclude from scrub recognition — the
   * axis-drag "grab the time ruler" strip, so a drag there scrolls instead of
   * scrubbing (and a vertical drag falls through to the parent). `0` = no
   * exclusion (the default; scrub covers the whole plot).
   */
  scrubBottomExclude = 0,
  /**
   * True while the time-scroll pan owns the touch. The hold-to-scrub pan refuses
   * to activate while set, so a drag that already started scrolling can never
   * mature into a scrub (see `delayedPanGuard.shouldStartDelayedPan`).
   */
  scrollActive?: SharedValue<boolean>,
  /**
   * Reject plain-scrub starts beyond either horizontal plot edge and clamp
   * active drags to those bounds. Scrub-action behavior is unchanged.
   * Default `false`.
   */
  clampToPlot = false,
  /**
   * Candle mode: quantize the plain-scrub X to the hovered candle's center
   * before it enters `scrubX` (`scrub.snapToCandles`). No-op in line mode.
   * Default `false`.
   */
  snapToCandles = false,
  /** Candle mode: fires once per candle the crosshair enters, `null` on exit. */
  onScrubCandleChange?: (candle: CandlePoint | null) => void,
  markerOptions?: ScrubMarkerOptions,
  /** Price-axis ownership also guards against stale native long-press events. */
  axisScaleActive?: SharedValue<boolean>,
  /** Buffered line charts must not expose synthetic prices in future space. */
  shouldClampToLatestPoint = false,
  /**
   * Hold the crosshair at its scrubbed time once the finger lifts, until a tap
   * clears it (`scrub.latch`). Plain scrub only; scrub-action owns the tap.
   */
  latch = false,
): CrosshairState & {
  hitTestActionBadge: (x: number, y: number) => boolean;
  /** Only a finger on the chart should block scrolling. */
  scrubGestureActive: SharedValue<boolean>;
  cancelLiveScrub: () => void;
} {
  // Config objects may be recreated without changing the plot geometry. Keep
  // worklet closures and gestures stable until an actual inset changes.
  const { top, right, bottom, left } = paddingInput;
  const padding = useMemo(
    () => ({ top, right, bottom, left }),
    [top, right, bottom, left],
  );
  const scrubPointerX = useSharedValue(-1);
  const scrubPointerY = useSharedValue(-1);
  // `scrub.latch`: the time the crosshair is held at after the finger lifts, or
  // -1 when nothing is held. Time, not pixels — the held reading belongs to its
  // candle, which keeps moving left as the chart scrolls.
  const latchedTime = useSharedValue(-1);
  const hasFreeCrosshair = chartOpts?.freeCrosshair ?? false;
  const scrubGestureActive = useSharedValue(false);
  // Tracks whether the active scrub phase actually began, so a tap that never
  // activates doesn't emit a spurious onGestureEnd.
  const gestureStarted = useSharedValue(false);
  // Guard state for RNGH's delayed-pan post-lift activation on iOS. The shared
  // lifecycle helpers are also used by LiveChartSeries and unit-tested directly.
  const fingerDown = useSharedValue(false);
  const panActivated = useSharedValue(false);
  // Where and when the current touch went down, for overlay arbitration and
  // the stationary-hold / stale-timer guards (see delayedPanGuard).
  const downX = useSharedValue(0);
  const downY = useSharedValue(0);
  const downAtMs = useSharedValue(0);
  // Latched once the finger leaves the hold slop: this touch is a drag, so its
  // long-press timer must not be honored even if it still fires.
  const holdBroken = useSharedValue(false);
  // Inert stand-in so the guard always has a latch to read when the controller
  // wires no time-scroll (hooks must be created unconditionally).
  const noScrollActive = useSharedValue(false);
  const scrollActiveSV = scrollActive ?? noScrollActive;
  // Where the crosshair line should start (canvas Y) so it stops at a top-pinned
  // custom tooltip instead of running through it. -1 = no top tooltip → the line
  // starts at padding.top. Written by CustomTooltipOverlay, read by CrosshairOverlay.
  const tooltipLineTop = useSharedValue(-1);

  // Scrub-action lock state. Created unconditionally (hooks must be), but the
  // lock gestures are only wired by the controller when `scrubAction` is set.
  const lockActive = useSharedValue(false);
  const lockX = useSharedValue(-1);
  // The chosen PRICE is the source of truth (frozen on place/drag); the reticle's
  // screen Y is re-derived from it each frame (see `lockY` below) so the level
  // tracks the price as the axis rescales instead of drifting under a fixed pixel.
  const lockPriceValue = useSharedValue<number | null>(null);
  const {
    hasScrubAction,
    clampPlainScrubToPlot,
    hasOnScrubAction,
    dismissOnTapOutside,
    dismissOnAction,
    snapIncrement,
    actionIcon,
    actionShowText,
    hasTimeBadge,
    isCandleMode,
    candlesSV,
    liveCandleSV,
    candleWidthSecs,
    chartGaps,
    bridgeNoTrades,
    bridgeUnavailable,
    bridgeUnknown,
  } = resolveCrosshairSettings(
    chartOpts,
    scrubAction,
    onScrubAction,
    clampToPlot,
  );

  // Finalization can run before the last pointer update reaches a derived
  // value. Read the same clamped position directly in both worklets.
  const {
    data: dataSV,
    canvasWidth: canvasWidthSV,
    canvasHeight: canvasHeightSV,
    displayMin: displayMinSV,
    displayMax: displayMaxSV,
    timestamp: timestampSV,
    displayWindow: displayWindowSV,
  } = engine;
  const resolvePointerX = useCallback((x: number) => {
    "worklet";
    if (!shouldClampToLatestPoint || isCandleMode || hasScrubAction || x < 0) {
      return x;
    }
    const points = dataSV.get();
    const last = points[points.length - 1];
    const windowSecs = displayWindowSV.get();
    const chartWidth = canvasWidthSV.get() - padding.left - padding.right;
    if (!last || windowSecs <= 0 || chartWidth <= 0) {
      return -1;
    }
    const startTime = timestampSV.get() - windowSecs;
    // There is no recorded price to select in an entirely future window.
    if (last.time < startTime) return -1;
    const latestX = padding.left + ((last.time - startTime) / windowSecs) * chartWidth;
    return Math.min(x, latestX);
  }, [
    shouldClampToLatestPoint,
    isCandleMode,
    hasScrubAction,
    dataSV,
    displayWindowSV,
    timestampSV,
    canvasWidthSV,
    padding,
  ]);

  const scrubX = useDerivedValue(() => {
    if (latch && !scrubGestureActive.get()) {
      const held = latchedTime.get();
      if (held < 0) return -1;
      if (shouldClampToLatestPoint && !isCandleMode) {
        const points = dataSV.get();
        const last = points[points.length - 1];
        if (!last || held > last.time) return -1;
      }
      const windowSecs = displayWindowSV.get();
      const chartWidth =
        canvasWidthSV.get() - padding.left - padding.right;
      if (windowSecs <= 0 || chartWidth <= 0) return -1;
      const startTime = timestampSV.get() - windowSecs;
      const heldX =
        padding.left + ((held - startTime) / windowSecs) * chartWidth;
      // Scrolled out of view: hide the crosshair but keep the latch, so panning
      // or zooming back brings the same reading home.
      return heldX < padding.left || heldX > padding.left + chartWidth
        ? -1
        : heldX;
    }
    return resolvePointerX(scrubPointerX.get());
  });
  // Preserve the gesture while hiding an unavailable selection. It can become
  // visible again without another touch when data or the viewport moves back.
  const scrubActive = useDerivedValue(() => {
    // A latched crosshair is active without a finger, and only while its held
    // time is on screen.
    if (!scrubGestureActive.get()) return latch && scrubX.get() >= 0;
    return (
      !shouldClampToLatestPoint ||
      isCandleMode ||
      hasScrubAction ||
      scrubX.get() >= 0
    );
  });

  // Monospace advance width, measured once per render (not per scrub frame) so
  // the tooltip layout worklet can size text by character count instead of a
  // per-frame Skia measureText.
  const monoCharWidth = font.measureText("0").width;
  const scrubTime = useSharedValue(-1);
  const scrubCandle = useSharedValue<CandlePoint | null>(null);
  const scrubGap = useSharedValue<CandleGap | null>(null);
  const scrubValue = useSharedValue<number | null>(null);
  const crosshairOpacity = useSharedValue(0);
  const scrubDotY = useSharedValue(-1);
  const tooltipLayout = useSharedValue(HIDDEN_TOOLTIP);

  // These six outputs traverse the same scrub + engine inputs. One reaction
  // computes and publishes the snapshot atomically instead of compiling six
  // independent derived-value mappers with chained dependencies.
  useAnimatedReaction(
    () => {
      "worklet";
      const active = scrubActive.get();
      const x = scrubX.get();
      const canvasWidth = engine.canvasWidth.get();
      const canvasHeight = engine.canvasHeight.get();
      // Avoid rounding a held timestamp through pixels across a candle boundary.
      const time = active && latch && !scrubGestureActive.get()
        ? latchedTime.get()
        : computeScrubTime(
            active,
            x,
            padding,
            canvasWidth,
            engine.timestamp.get(),
            engine.displayWindow.get(),
          );
      const candle =
        isCandleMode && candlesSV && active && time >= 0
          ? pickCandleAtTime(
              candlesSV.get(),
              liveCandleSV?.get() ?? null,
              time,
              candleWidthSecs,
            )
          : null;
      const lineData = engine.data.get();
      const candidateGap =
        active && time >= 0 && (!isCandleMode || !candle)
          ? pickCandleGapAtTime(chartGaps, time)
          : null;
      const gap =
        candidateGap &&
        !isCandleMode &&
        lineGapContainsData(lineData, candidateGap)
          ? null
          : candidateGap;
      const gapBridged = gap
        ? gap.kind === "no-trades"
          ? bridgeNoTrades
          : gap.kind === "unavailable"
            ? bridgeUnavailable
            : bridgeUnknown
        : false;
      const gapValue =
        gap && gapBridged
          ? isCandleMode && candlesSV
            ? previousCandleCloseAtTime(
                candlesSV.get(),
                liveCandleSV?.get() ?? null,
                time,
              )
            : previousLineValueAtTime(lineData, gap.from)
          : null;
      const value =
        !active || time < 0
          ? null
          : isCandleMode
            ? (candle?.close ?? gapValue)
            : gap
              ? gapValue
              : interpolateAtTime(lineData, time);
      const dotY = computeScrubDotY(
        value,
        engine.displayMin.get(),
        engine.displayMax.get(),
        canvasHeight,
        padding.top,
        padding.bottom,
      );
      const layout = isCandleMode
        ? computeCandleTooltipLayout(
            active,
            x,
            candle,
            time,
            padding,
            canvasWidth,
            formatValue,
            formatTime,
            font,
            monoCharWidth,
            gap,
            gapValue,
          )
        : gap
          ? computeLineGapTooltipLayout(
              active,
              x,
              gap,
              time,
              padding,
              canvasWidth,
              formatTime,
              font,
              monoCharWidth,
              tooltipPlacement,
              tooltipShowValue,
              tooltipShowTime,
              canvasHeight,
              tooltipMargin,
              dotY,
            )
          : deriveCrosshairTooltipSingle(
              active,
              x,
              time,
              value,
              padding,
              canvasWidth,
              formatValue,
              formatTime,
              font,
              monoCharWidth,
              tooltipPlacement,
              tooltipShowValue,
              tooltipShowTime,
              canvasHeight,
              tooltipMargin,
              dotY,
            );
      return {
        time,
        candle,
        gap,
        value,
        opacity: computeCrosshairOpacity(active, x, canvasWidth, padding.right),
        dotY,
        layout,
      };
    },
    (snapshot) => {
      "worklet";
      scrubTime.set(snapshot.time);
      scrubCandle.set(snapshot.candle);
      scrubGap.set(snapshot.gap);
      scrubValue.set(snapshot.value);
      crosshairOpacity.set(snapshot.opacity);
      scrubDotY.set(snapshot.dotY);
      tooltipLayout.set(snapshot.layout);
    },
  );

  const scrubMarkers = useScrubMarkers(
    markerOptions, scrubActive, scrubTime, engine.timestamp, engine.displayWindow,
    engine.canvasWidth, padding.left + padding.right,
    isCandleMode, scrubCandle, candleWidthSecs, scrubGap,
  );
  // Cache marker details on JS so ordinary scrub frames only bridge the scalar
  // point. A new selection / marker input carries a fresh payload once.
  const jsScrubMarkers = useRef<Marker[]>([]);

  // ── Scrub-action lock derivations ──────────────────────────────────────────
  const lockPrice = useSharedValue<number | null>(null);
  const lockY = useSharedValue(-1);
  const lockTime = useSharedValue(-1);
  const lockCandle = useSharedValue<CandlePoint | null>(null);
  const actionBadge = useSharedValue(HIDDEN_ACTION_BADGE);
  const timeBadge = useSharedValue(HIDDEN_TIME_BADGE);
  const hitTestActionBadge = useCallback((x: number, y: number): boolean => {
    "worklet";
    if (!enabled || !hasScrubAction || !lockActive.get()) return false;
    const rect = actionBadge.get();
    return rect.visible && pointInRect(x, y, rect, ACTION_HIT_SLOP);
  }, [enabled, hasScrubAction, lockActive, actionBadge]);

  // The lock price, projected coordinates, candle and both badges are one
  // coherent reticle snapshot. Publishing them from one reaction replaces six
  // chained derived-value mappers and prevents intermediate mixed-frame state.
  /* istanbul ignore next -- worklet (locked branch only runs on the UI thread) */
  useAnimatedReaction(
    () => {
      "worklet";
      const active = lockActive.get();
      const x = lockX.get();
      const rawPrice = lockPriceValue.get();
      const canvasWidth = engine.canvasWidth.get();
      const canvasHeight = engine.canvasHeight.get();
      const price =
        active && rawPrice !== null ? snapPrice(rawPrice, snapIncrement) : null;
      let y = -1;
      if (
        rawPrice !== null &&
        canvasHeight - padding.top - padding.bottom > 0
      ) {
        y = clampPlotY(
          computeScrubDotY(
            rawPrice,
            engine.displayMin.get(),
            engine.displayMax.get(),
            canvasHeight,
            padding.top,
            padding.bottom,
          ),
          padding.top,
          canvasHeight,
          padding.bottom,
        );
      }
      const time = computeScrubTime(
        active,
        x,
        padding,
        canvasWidth,
        engine.timestamp.get(),
        engine.displayWindow.get(),
      );
      const candle =
        isCandleMode && candlesSV && active && time >= 0
          ? pickCandleAtTime(
              candlesSV.get(),
              liveCandleSV?.get() ?? null,
              time,
              candleWidthSecs,
            )
          : null;
      const badge =
        price === null
          ? HIDDEN_ACTION_BADGE
          : computeActionBadgeLayout(
              active,
              y,
              actionShowText ? formatValue(price) : "",
              actionIcon,
              canvasWidth,
              canvasWidth - padding.right,
              font,
              badgeMetrics.marginEdge,
              badgeMetrics.padX,
              badgeMetrics.padY,
            );
      const timeLayout =
        !hasTimeBadge || !active || time < 0
          ? HIDDEN_TIME_BADGE
          : computeTimeBadgeLayout(
              active,
              x,
              formatTime(time),
              canvasWidth,
              canvasHeight - padding.bottom + X_AXIS_LABEL_OFFSET_Y,
              font,
              badgeMetrics.padX,
              badgeMetrics.padY,
              badgeMetrics.marginEdge,
            );
      return { price, y, time, candle, badge, timeLayout };
    },
    (snapshot) => {
      "worklet";
      lockPrice.set(snapshot.price);
      lockY.set(snapshot.y);
      lockTime.set(snapshot.time);
      lockCandle.set(snapshot.candle);
      actionBadge.set(snapshot.badge);
      timeBadge.set(snapshot.timeLayout);
    },
  );

  /* istanbul ignore next -- invoked only via scheduleOnRN from UI-thread gesture */
  const handleScrubAction = useLatestCallback((
    price: number,
    time: number,
    x: number,
    y: number,
    candleJson: string | null,
  ) => {
    const candle: CandlePoint | undefined = candleJson
      ? (JSON.parse(candleJson) as CandlePoint)
      : undefined;
    onScrubAction?.({ price, time, x, y, candle });
  });

  /* istanbul ignore next -- invoked only via scheduleOnRN from UI-thread gesture */
  const handleScrub = useLatestCallback((
    x: number,
    y: number,
    time: number,
    value: number,
    candleJson: string | null,
    gapJson: string | null,
    markerUpdate: Marker[] | undefined,
  ) => {
    const candle: CandlePoint | undefined = candleJson
      ? (JSON.parse(candleJson) as CandlePoint)
      : undefined;
    const gap: CandleGap | undefined = gapJson
      ? (JSON.parse(gapJson) as CandleGap)
      : undefined;
    if (markerUpdate !== undefined) jsScrubMarkers.current = markerUpdate;
    onScrub?.({
      time, value, x, y, candle, gap,
      ...(markerOptions ? { markers: jsScrubMarkers.current } : {}),
    });
  });

  const handleScrubCandleChange = useLatestCallback((candleJson: string | null) => {
    onScrubCandleChange?.(
      candleJson ? (JSON.parse(candleJson) as CandlePoint) : null,
    );
  });

  /* istanbul ignore next */
  const handleScrubEnd = useLatestCallback(() => {
    onScrub?.(null);
  });

  /* istanbul ignore next */
  const handleGestureStart = useLatestCallback(() => {
    onGestureStart?.();
  });

  /* istanbul ignore next */
  const handleGestureEnd = useLatestCallback(() => {
    onGestureEnd?.();
  });

  const hasOnScrub = onScrub != null;
  const hasOnGestureStart = onGestureStart != null;
  const hasOnGestureEnd = onGestureEnd != null;

  // Scroll, zoom and axis gestures may interrupt a finger scrub. A held
  // reading follows the viewport and must survive those gestures.
  const cancelLiveScrub = useCallback(() => {
    "worklet";
    if (!scrubGestureActive.get()) return;
    scrubGestureActive.set(false);
    scrubPointerY.set(-1);
    if (hasOnScrub) scheduleOnRN(handleScrubEnd);
  }, [scrubGestureActive, scrubPointerY, hasOnScrub, handleScrubEnd]);

  useAnimatedReaction(
    () => {
      "worklet";
      if (!hasOnScrub) return "__idle__";
      if (!scrubGestureActive.get() && !(latch && latchedTime.get() >= 0))
        return "__inactive__";
      if (!scrubActive.get()) return "__unavailable__";
      const time = scrubTime.get();
      const val = scrubValue.get();
      const x = scrubX.get();
      if (val === null || time < 0) return "__pending__";
      const chartW = engine.canvasWidth.get() - padding.left - padding.right;
      if (chartW <= 0) return "__pending__";
      const dotY = computeScrubDotY(
        val,
        engine.displayMin.get(),
        engine.displayMax.get(),
        engine.canvasHeight.get(),
        padding.top,
        padding.bottom,
      );
      let candleJson: string | null = null;
      if (isCandleMode) {
        const c = scrubCandle.get();
        if (c) candleJson = JSON.stringify(c);
      }
      const gap = scrubGap.get();
      const gapJson = gap ? JSON.stringify(gap) : null;
      return {
        point: JSON.stringify([time, val, x, dotY, candleJson, gapJson]),
        markers: markerOptions ? scrubMarkers.get() : undefined,
      };
    },
    (curr, prev) => {
      "worklet";
      if (!hasOnScrub) return;
      if (typeof curr === "string") {
        // Clear unavailable buffered selections and opt-in gap readouts once.
        if (
          (curr === "__unavailable__" || (markerOptions && curr === "__pending__")) &&
          prev && typeof prev === "object"
        ) {
          scheduleOnRN(handleScrubEnd);
        }
        return;
      }
      const previous = typeof prev === "object" ? prev : null;
      const markersChanged = curr.markers !== previous?.markers;
      if (curr.point === previous?.point && !markersChanged) return;
      const row = JSON.parse(curr.point) as [
        number,
        number,
        number,
        number,
        string | null,
        string | null,
      ];
      scheduleOnRN(handleScrub, row[2], row[3], row[0], row[1], row[4], row[5],
        markersChanged ? curr.markers : undefined);
    },
  );

  const hasOnScrubCandleChange = onScrubCandleChange != null;

  // Keyed on the candle's bucket time rather than the candle itself, so the
  // forming candle's ticks don't re-fire it: one bridge crossing per candle.
  useAnimatedReaction(
    () => {
      "worklet";
      if (!hasOnScrubCandleChange || !isCandleMode || !scrubActive.get()) {
        return null;
      }
      return scrubCandle.get()?.time ?? null;
    },
    (curr, prev) => {
      "worklet";
      if (!hasOnScrubCandleChange || curr === prev) return;
      const candle = curr === null ? null : scrubCandle.get();
      scheduleOnRN(
        handleScrubCandleChange,
        candle ? JSON.stringify(candle) : null,
      );
    },
  );

  // In scrub-action mode the live scrub / lock-adjust requires a deliberate
  // press-hold: a quick tap (even a sloppy one that travels a few px) places or
  // acts on the reticle, and must never flash the crosshair. The press-hold is
  // what gates activation — and because movement during the hold *fails* the pan
  // (RNGH), a tap can't trip the scrub by moving. Honor an explicit
  // `scrub.panGestureDelay`, else default to the hold. Outside scrub-action the
  // pan keeps its normal (no-hold) activation unless a delay was set.
  const longPressMs =
    hasScrubAction && panGestureDelay <= 0
      ? SCRUB_ACTION_PRESS_HOLD_MS
      : panGestureDelay;

  const { gesture, tapGesture } = useMemo(() => {
    // `scrub.snapToCandles`: quantize the scrub X to the hovered candle's center
    // before it enters `scrubX`, so the crosshair — and everything derived from
    // it (time, tooltip, dim edge) — jumps candle-to-candle instead of gliding.
    // Line mode and gaps between candles pass the raw X through.
    /* istanbul ignore next -- worklet, called only from UI-thread gesture handlers */
    const snapCandleX = (x: number): number => {
      "worklet";
      if (!snapToCandles || !isCandleMode || !candlesSV) return x;
      return snapScrubXToCandleCenter(
        x,
        candlesSV.get(),
        liveCandleSV?.get() ?? null,
        candleWidthSecs,
        padding,
        canvasWidthSV.get(),
        timestampSV.get(),
        displayWindowSV.get(),
        chartGaps,
      );
    };

    let gesture = Gesture.Pan()
      .maxPointers(1)
      .shouldCancelWhenOutside(false)
      .onTouchesDown(
        /* istanbul ignore next */ (e) => {
          "worklet";
          // Overlay drags decide ownership at touch-down. Preserve that point
          // even without a hold: the finger can enter a grabRange before the
          // scrub reaches its horizontal activation threshold.
          const touch = e.changedTouches[0];
          if (touch) {
            downX.set(touch.x);
            downY.set(touch.y);
          }
          delayedPanTouchDown(
            longPressMs,
            e,
            fingerDown,
            downX,
            downY,
            downAtMs,
            holdBroken,
          );
        },
      )
      // Stationary hold: drift beyond the slop while the long-press is still
      // pending fails the pan, so a drag can never mature into a scrub.
      .onTouchesMove(
        /* istanbul ignore next */ (e, manager) => {
          "worklet";
          delayedPanTouchMove(
            longPressMs,
            e,
            manager,
            panActivated,
            downX,
            downY,
            holdBroken,
          );
        },
      )
      .onTouchesUp(
        /* istanbul ignore next */ (e, manager) => {
          "worklet";
          delayedPanTouchUp(longPressMs, e, manager, fingerDown, panActivated);
        },
      )
      .onTouchesCancelled(
        /* istanbul ignore next */ () => {
          "worklet";
          delayedPanTouchCancelled(longPressMs, fingerDown);
        },
      )
      // Start scrubbing on ACTIVE (onStart), not on touch-down (onBegin):
      // `activateAfterLongPress` only delays activation, so onBegin still fires
      // immediately — using it would scrub instantly and ignore panGestureDelay,
      // and leave scrubActive stuck for taps that never reach the long-press.
      .onStart(
        /* istanbul ignore next */ (e) => {
          "worklet";
          if (axisScaleActive?.get()) return;
          if (
            !shouldStartDelayedPan(
              longPressMs,
              fingerDown,
              panActivated,
              downAtMs,
              holdBroken,
              scrollActiveSV,
            )
          )
            return;
          if (!enabled) return;
          // Scrub-action: once a reticle is placed, drag adjusts it (2D — the Y is
          // the price). The ephemeral live-scrub never engages, so scrubActive
          // stays false and the live crosshair hides itself.
          if (hasScrubAction && lockActive.get()) {
            lockX.set(
              clampPlotX(
                e.x,
                padding.left,
                canvasWidthSV.get(),
                padding.right,
              ),
            );
            // Freeze the chosen price (value at the pointer Y); the line's Y is
            // re-derived from it so the level stays put in PRICE as the axis rescales.
            {
              const p = computeValueAtY(
                e.y,
                displayMinSV.get(),
                displayMaxSV.get(),
                canvasHeightSV.get(),
                padding.top,
                padding.bottom,
              );
              if (p !== null) lockPriceValue.set(p);
            }
            return;
          }
          // Defer to a marker / pressable badge under the finger: don't start a
          // live scrub (or drop a crosshair) where the press is routed to an
          // overlay tap. The gesture latch is only set here, so bailing in `onStart`
          // also keeps a follow-on drag from showing a crosshair — no `onUpdate`
          // guard needed. (Plain-scrub counterpart of the scrub-action tap defer.)
          if (
            deferTapHit !== undefined &&
            deferTapHit(downX.get(), downY.get())
          )
            return;
          if (latch) latchedTime.set(-1);
          if (hasFreeCrosshair) {
            scrubPointerY.set(
              clampPlotY(e.y, padding.top, canvasHeightSV.get(), padding.bottom),
            );
          }
          startPlainScrub(
            snapCandleX(e.x),
            padding,
            canvasWidthSV.get(),
            clampPlainScrubToPlot,
            scrubPointerX,
            scrubGestureActive,
            gestureStarted,
          );
          if (hasOnGestureStart) scheduleOnRN(handleGestureStart);
        },
      )
      .onUpdate(
        /* istanbul ignore next */ (e) => {
          "worklet";
          if (axisScaleActive?.get()) return;
          if (!enabled) return;
          if (hasScrubAction && lockActive.get()) {
            lockX.set(
              clampPlotX(
                e.x,
                padding.left,
                canvasWidthSV.get(),
                padding.right,
              ),
            );
            // Freeze the chosen price (value at the pointer Y); the line's Y is
            // re-derived from it so the level stays put in PRICE as the axis rescales.
            {
              const p = computeValueAtY(
                e.y,
                displayMinSV.get(),
                displayMaxSV.get(),
                canvasHeightSV.get(),
                padding.top,
                padding.bottom,
              );
              if (p !== null) lockPriceValue.set(p);
            }
            return;
          }
          if (hasFreeCrosshair && scrubGestureActive.get()) {
            scrubPointerY.set(
              clampPlotY(e.y, padding.top, canvasHeightSV.get(), padding.bottom),
            );
          }
          updatePlainScrub(
            snapCandleX(e.x),
            padding,
            canvasWidthSV.get(),
            clampPlainScrubToPlot,
            scrubPointerX,
            scrubGestureActive,
          );
        },
      )
      .onFinalize(
        /* istanbul ignore next */ (_event, success) => {
          "worklet";
          resetDelayedPanGuard(fingerDown, panActivated, holdBroken);
          // Failed recognizers also finalize during scroll and tap. Only an
          // active scrub that ended successfully can place a new reading.
          if (scrubGestureActive.get()) {
            const x = latch && success
              ? resolvePointerX(scrubPointerX.get())
              : -1;
            const held = x >= 0
              ? computeScrubTime(
                  true,
                  x,
                  padding,
                  canvasWidthSV.get(),
                  timestampSV.get(),
                  displayWindowSV.get(),
                )
              : -1;
            if (held >= 0) {
              latchedTime.set(held);
              scrubGestureActive.set(false);
            } else {
              cancelLiveScrub();
            }
          }
          if (gestureStarted.get()) {
            gestureStarted.set(false);
            if (hasOnGestureEnd) scheduleOnRN(handleGestureEnd);
          }
        },
      );

    // Passing zero-valued activation modifiers lets RNGH's iOS pan recognizer
    // activate before the axis constraints classify the drag. Only configure a
    // hold when one is requested, and reserve minDistance(0) for scrub-action's
    // deliberate press-hold interaction.
    if (longPressMs > 0) {
      gesture = gesture.activateAfterLongPress(longPressMs);
    }

    if (hasScrubAction) {
      gesture = gesture.minDistance(0);
    } else {
      // Lock mode needs free vertical drag (Y = price), so the failOffsetY clamp —
      // which would kill a vertical adjust — is applied only outside scrub-action.
      gesture = gesture
        .activeOffsetX([-SCRUB_ACTIVATE_X_PX, SCRUB_ACTIVATE_X_PX])
        .failOffsetY([-SCRUB_FAIL_Y_PX, SCRUB_FAIL_Y_PX]);
    }

    // Restrict recognition by touch-down position. This rejects before ACTIVE,
    // leaving outside starts to competing/parent gestures. Once accepted,
    // `shouldCancelWhenOutside(false)` keeps tracking beyond these bounds.
    const scrubHitSlop = resolveScrubHitSlop(
      padding,
      clampPlainScrubToPlot,
      scrubBottomExclude,
    );
    if (scrubHitSlop) gesture = gesture.hitSlop(scrubHitSlop);

    // Tap: place/move the reticle, press the action badge, or dismiss the lock.
    // Composed ahead of the pan by the controller, so a tap is never swallowed.
    /* istanbul ignore next -- gesture worklet runs on the UI thread, not in Jest */
    const handleActionTap = (e: { x: number; y: number }, success: boolean) => {
      "worklet";
      if (!enabled || !hasScrubAction || !success) return;
      if (lockActive.get()) {
        // 1. Action-badge press → fire onScrubAction with the chosen price.
        if (hitTestActionBadge(e.x, e.y)) {
          const price = lockPrice.get();
          if (price !== null) {
            let candleJson: string | null = null;
            if (isCandleMode) {
              const c = lockCandle.get();
              if (c) candleJson = JSON.stringify(c);
            }
            if (hasOnScrubAction)
              scheduleOnRN(
                handleScrubAction,
                price,
                lockTime.get(),
                lockX.get(),
                lockY.get(),
                candleJson,
              );
            // Clear the reticle once the action fires, so no crosshair lingers after
            // the order is placed via the badge.
            if (dismissOnAction) lockActive.set(false);
          }
          return;
        }
        // 2. Dismiss: tap the reticle itself, or any empty tap when configured.
        const onReticle =
          Math.abs(e.x - lockX.get()) <= RETICLE_HIT &&
          Math.abs(e.y - lockY.get()) <= RETICLE_HIT;
        if (onReticle || dismissOnTapOutside) {
          lockActive.set(false);
          return;
        }
      }
      // 2.5. Defer to a marker / reference-line badge under the tap: when one
      //      coexists, the tap fires both this handler and that overlay's tap
      //      (Simultaneous) — yield so it acts instead of dropping a reticle on top.
      if (deferTapHit !== undefined && deferTapHit(e.x, e.y)) return;
      // 3. Place / move the reticle. Clear any in-progress live-scrub so its
      //    crosshair never shows behind the placed reticle.
      scrubGestureActive.set(false);
      lockX.set(
        clampPlotX(e.x, padding.left, canvasWidthSV.get(), padding.right),
      );
      // Freeze the chosen price at the tap Y; the line's Y derives from it (see
      // `lockY`). No-op until the canvas is laid out (price === null).
      const placedPrice = computeValueAtY(
        e.y,
        displayMinSV.get(),
        displayMaxSV.get(),
        canvasHeightSV.get(),
        padding.top,
        padding.bottom,
      );
      if (placedPrice === null) return;
      lockPriceValue.set(placedPrice);
      lockActive.set(true);
    };

    /* istanbul ignore next -- gesture worklet runs on the UI thread */
    const handleLatchTap = (e: { x: number; y: number }, success: boolean) => {
      "worklet";
      if (!enabled || !success || latchedTime.get() < 0) return;
      if (deferTapHit?.(e.x, e.y)) return;
      latchedTime.set(-1);
      scrubPointerX.set(-1);
      scrubPointerY.set(-1);
      if (hasOnScrub) scheduleOnRN(handleScrubEnd);
    };

    let tapGesture = hasScrubAction || latch
      ? Gesture.Tap()
          .maxDuration(250)
          .maxDistance(SCRUB_ACTION_TAP_SLOP)
          .onEnd(hasScrubAction ? handleActionTap : handleLatchTap)
      : undefined;
    // The action badge lives in the gutter. Only the latch is plot-only.
    const tapHitSlop = latch
      ? {
          left: -padding.left,
          right: -padding.right,
          top: -padding.top,
          bottom: -Math.max(padding.bottom, scrubBottomExclude),
        }
      : resolveScrubHitSlop(padding, false, scrubBottomExclude);
    if (tapGesture && tapHitSlop) tapGesture = tapGesture.hitSlop(tapHitSlop);
    return { gesture, tapGesture };
  }, [
    axisScaleActive,
    cancelLiveScrub,
    candleWidthSecs,
    candlesSV,
    canvasHeightSV,
    canvasWidthSV,
    chartGaps,
    clampPlainScrubToPlot,
    deferTapHit,
    dismissOnAction,
    dismissOnTapOutside,
    displayMaxSV,
    displayMinSV,
    displayWindowSV,
    downAtMs,
    downX,
    downY,
    enabled,
    fingerDown,
    gestureStarted,
    handleGestureEnd,
    handleGestureStart,
    handleScrubAction,
    handleScrubEnd,
    hasFreeCrosshair,
    hasOnGestureEnd,
    hasOnGestureStart,
    hasOnScrub,
    hasOnScrubAction,
    hasScrubAction,
    hitTestActionBadge,
    holdBroken,
    isCandleMode,
    latch,
    latchedTime,
    liveCandleSV,
    lockActive,
    lockCandle,
    lockPrice,
    lockPriceValue,
    lockTime,
    lockX,
    lockY,
    longPressMs,
    padding,
    panActivated,
    resolvePointerX,
    scrollActiveSV,
    scrubGestureActive,
    scrubBottomExclude,
    scrubPointerX,
    scrubPointerY,
    snapToCandles,
    timestampSV,
  ]);

  // Only synchronize with the UI thread when the feature is switched off.
  const canLatch = enabled && latch;
  const wasEnabled = useRef(canLatch);
  useEffect(() => {
    const disabled = wasEnabled.current && !canLatch;
    wasEnabled.current = canLatch;
    if (!disabled || latchedTime.get() < 0) return;
    latchedTime.set(-1);
    scrubPointerX.set(-1);
    scrubPointerY.set(-1);
    handleScrubEnd();
  }, [canLatch, latchedTime, scrubPointerX, scrubPointerY, handleScrubEnd]);

  return {
    scrubMarkers,
    scrubX,
    scrubActive,
    scrubGestureActive,
    cancelLiveScrub,
    scrubTime,
    scrubValue,
    scrubCandle,
    scrubGap,
    crosshairOpacity,
    tooltipLayout,
    scrubDotY,
    tooltipLineTop,
    gesture,
    lockActive,
    lockX,
    lockY,
    lockPrice,
    actionBadge,
    hitTestActionBadge,
    timeBadge,
    tapGesture,
    freeY: hasFreeCrosshair ? scrubPointerY : undefined,
  };
}
