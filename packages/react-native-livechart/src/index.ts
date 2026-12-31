/**
 * Public API — stable exports for `react-native-livechart` consumers.
 *
 * @remarks Conceptually inspired by [liveline](https://github.com/benjitaylor/liveline)
 * (Benji Taylor) — live charts for React. This package is a separate React Native
 * implementation on Skia and Reanimated, not a fork of the web library.
 *
 * LiveChart 5 uses `react-native-skia` 3.9.1+. Fonts, images and custom canvas
 * children must come from that same renderer package. LiveChart 4.x uses the
 * separate `@shopify/react-native-skia` peer.
 */

// ── Components ───────────────────────────────────────────────────────────────

import { LiveChart } from "./components/LiveChart";
import { LiveChartSeries } from "./components/LiveChartSeries";
import { LiveChartTransition } from "./components/LiveChartTransition";

export { LiveChart, LiveChartSeries, LiveChartTransition };
export type { LiveChartTransitionProps } from "./components/LiveChartTransition";

// ── Utilities ────────────────────────────────────────────────────────────────

export { formatTime, formatValue } from "./lib/format";
export { MONO_FONT_FAMILY } from "./lib/monoFontFamily";

// ── Optional hooks (degen / trade markers — see README) ───────────────────────

export { useDegen } from "./hooks/useDegen";
export { useTradeStream } from "./hooks/useTradeStream";

// ── renderOverlay bridge hooks (reactive price→Y / time→X for custom overlays) ──

export { usePriceY, useTimeX } from "./hooks/useChartOverlayContext";

// ── Types ────────────────────────────────────────────────────────────────────

export type {
  AreaDotsConfig,
  AxisAutoHideConfig,
  AxisLabelConfig,
  BadgeConfig,
  BadgeMetrics,
  BadgeStyleConfig,
  BadgeVariant,
  CandleGap,
  CandleGapBandStyle,
  CandleGapBridgeStyle,
  CandleGapKind,
  CandleGapLabelStyle,
  CandleGapStyle,
  CandleGapsConfig,
  CandleMetrics,
  CandlePoint,
  CanvasMode,
  ChartGap,
  ChartGapBandStyle,
  ChartGapBridgeStyle,
  ChartGapKind,
  ChartGapLabelStyle,
  ChartGapsConfig,
  ChartGapStyle,
  ChartInsets,
  ChartOverlayContext,
  ChartPlotRect,
  ChartScale,
  ChartSegment,
  ChartViewportControl,
  DegenOptions,
  DegenShakePayload,
  DotConfig,
  DotGlowConfig,
  DotRingConfig,
  EmptyStateMetrics,
  FontConfig,
  FreeCrosshairConfig,
  FontWeight,
  GradientConfig,
  GridMetrics,
  GridStyleConfig,
  LeftEdgeFadeConfig,
  LegendConfig,
  LegendStyle,
  LineConfig,
  LineStyleConfig,
  LiveChartCoreProps,
  LiveChartFrameStats,
  LiveChartHandle,
  LiveChartMetrics,
  LiveChartMetricsOverride,
  LiveChartPalette,
  LiveChartPoint,
  LiveChartProps,
  LiveChartSeriesProps,
  LoadingConfig,
  Marker,
  MarkerClusterConfig,
  MarkerGroupBadge,
  MarkerKind,
  MarkerPressEvent,
  MarkerRenderContext,
  MarkerSide,
  Momentum,
  MomentumConfig,
  MotionMetrics,
  MultiSeriesDotConfig,
  PerSeriesTooltipConfig,
  PriceScrollConfig,
  PulseConfig,
  RangeAnimationConfig,
  SeriesRangeAnimationConfig,
  ReferenceLine,
  ReferenceLineBadgeConfig,
  ReferenceLineValueBadgeConfig,
  ReferenceLineGroupingConfig,
  ReferenceLineRenderProps,
  ResetButtonConfig,
  ResetButtonRenderProps,
  ReturnToLiveConfig,
  ScrubActionConfig,
  ScrubActionPoint,
  ScrubConfig,
  ScrubMarkerConfig,
  ScrubPoint,
  ScrubPointCore,
  ScrubPointMulti,
  ScrubSeriesValue,
  SelectionDotConfig,
  SelectionDotProps,
  SelectionDotRingConfig,
  SeriesConfig,
  ThemeMode,
  ThresholdConfig,
  ThresholdBadgeRenderProps,
  ThresholdFillConfig,
  ThresholdLineConfig,
  TimeScrollConfig,
  TooltipRenderProps,
  TradeEvent,
  TransitionConfig,
  ValueLineConfig,
  ViewportConfig,
  VisibleRange,
  VolumeConfig,
  XAxisConfig,
  YAxisConfig,
  YAxisScaleGestureConfig,
  ZoomConfig,
} from "./types";
