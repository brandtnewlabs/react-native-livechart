import {
  resolveAreaDots,
  resolveAxisLabel,
  resolveBadge,
  resolveCandleGaps,
  resolveDegen,
  resolveDot,
  resolveDotGlow,
  resolveDotRing,
  resolveFontConfig,
  resolveGradient,
  resolveGridStyle,
  resolveLeftEdgeFade,
  resolveMarkerCluster,
  resolveMetrics,
  resolveMultiSeriesDot,
  resolvePriceScroll,
  resolvePulse,
  resolveReferenceLineConfig,
  resolveResetButton,
  resolveLoading,
  resolveFling,
  resolveOverscroll,
  resolveReturnToLiveMs,
  resolveTransitions,
  resolveScrub,
  resolveScrubAction,
  resolveSelectionDot,
  resolveSelectionDotRing,
  resolveThreshold,
  resolveThresholdLine,
  resolveTradeStream,
  resolveValueLine,
  resolveVolume,
  resolveViewport,
  resolveXAxis,
  resolveXAxisGridStyle,
  resolveYAxis,
  resolveZoom,
} from "../src/core/resolveConfig";

import {
  BADGE_METRICS_DEFAULTS,
  CANDLE_METRICS_DEFAULTS,
  EMPTY_STATE_METRICS_DEFAULTS,
  FADE_EDGE_WIDTH,
  GRID_METRICS_DEFAULTS,
  MOTION_METRICS_DEFAULTS,
  RETURN_TO_LIVE_MS,
} from "../src/constants";
import { leftEdgeFadeColorsFromBgRgb } from "../src/theme";
import type { SharedValue } from "react-native-reanimated";

describe("resolveViewport", () => {
  it("uses private state for omitted or explicitly disabled viewports", () => {
    expect(resolveViewport(undefined)).toBeNull();
    expect(resolveViewport(false)).toBeNull();
  });

  it("defaults behavior without reading, cloning, or mutating the shared values", () => {
    const end = {
      get value(): number | null { throw new Error("render-time read"); },
    } as SharedValue<number | null>;
    const window = {
      get value(): number | null { throw new Error("render-time read"); },
    } as SharedValue<number | null>;
    const config = { end, window };
    const resolved = resolveViewport(config);
    expect(resolved?.end).toBe(end);
    expect(resolved?.window).toBe(window);
    expect(resolved?.windowSmoothing).toBe(true);
    expect(config).not.toHaveProperty("windowSmoothing");
  });

  it.each([true, false])("honors an explicit windowSmoothing=%s", (windowSmoothing) => {
    const end = { value: null } as SharedValue<number | null>;
    const window = { value: null } as SharedValue<number | null>;
    expect(resolveViewport({ end, window, windowSmoothing })?.windowSmoothing).toBe(windowSmoothing);
  });

  it("preserves the optional range shared value without reading it during render", () => {
    const range = {
      get value(): { min: number; max: number } | null { throw new Error("render-time read"); },
    } as SharedValue<{ min: number; max: number } | null>;
    const end = { value: 100 } as SharedValue<number | null>;
    const window = { value: 30 } as SharedValue<number | null>;
    expect(resolveViewport({ end, window, range })?.range).toBe(range);
  });
});

// ─── resolveValueLine ─────────────────────────────────────────────────────────

describe("resolveValueLine", () => {
  it("returns null for undefined", () => {
    expect(resolveValueLine(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolveValueLine(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveValueLine(true)).toEqual({
      strokeWidth: 1,
      intervals: [4, 4],
      color: undefined,
    });
  });

  it("merges partial config with defaults", () => {
    expect(resolveValueLine({ strokeWidth: 2 })).toEqual({
      strokeWidth: 2,
      intervals: [4, 4],
      color: undefined,
    });
  });

  it("accepts all fields", () => {
    expect(
      resolveValueLine({ strokeWidth: 2, intervals: [6, 3], color: "#f00" }),
    ).toEqual({ strokeWidth: 2, intervals: [6, 3], color: "#f00" });
  });
});

describe("resolveCandleGaps", () => {
  it("disables absent or wholly invalid gap data", () => {
    expect(resolveCandleGaps(undefined)).toBeNull();
    expect(
      resolveCandleGaps([
        { from: 10, to: 10, kind: "no-trades" },
        { from: Number.NaN, to: 20, kind: "unknown" },
      ]),
    ).toBeNull();
  });

  it("sorts ranges and applies semantic defaults", () => {
    const result = resolveCandleGaps([
      { from: 20, to: 30, kind: "unknown" },
      { from: 0, to: 10, kind: "no-trades" },
    ]);
    expect(result?.gaps.map((gap) => gap.from)).toEqual([0, 20]);
    expect(result?.styles["no-trades"].bridge).toMatchObject({
      opacity: 0.7,
      strokeWidth: 2,
      strokeCap: "round",
    });
    expect(result?.styles["no-trades"].band).toBeNull();
    expect(result?.styles["no-trades"].label).toBeNull();
    expect(result?.styles.unavailable.band?.fillOpacity).toBe(0.12);
    expect(result?.styles.unavailable.label?.position).toBe("left");
    expect(result?.styles.unknown.bridge).toBeNull();
  });

  it("merges and clamps per-kind presentation overrides", () => {
    const result = resolveCandleGaps({
      gaps: [{ from: 0, to: 10, kind: "unknown" }],
      styles: {
        unknown: {
          bridge: {
            color: "#123456",
            opacity: 3,
            strokeWidth: -2,
            strokeCap: "square",
          },
          band: {
            fillColor: "#abcdef",
            fillOpacity: -1,
            borderColor: "#654321",
            borderOpacity: 3,
            borderWidth: -4,
            intervals: [8, 2],
          },
          label: { color: "#fedcba", position: "right" },
        },
      },
    });
    expect(result?.styles.unknown).toEqual({
      bridge: {
        color: "#123456",
        opacity: 1,
        strokeWidth: 0,
        strokeCap: "square",
      },
      band: {
        fillColor: "#abcdef",
        fillOpacity: 0,
        borderColor: "#654321",
        borderOpacity: 1,
        borderWidth: 0,
        intervals: [8, 2],
      },
      label: { color: "#fedcba", position: "right" },
    });
  });

  it("enables default-disabled sections with objects and disables defaults with false", () => {
    const result = resolveCandleGaps({
      gaps: [{ from: 0, to: 10, kind: "no-trades" }],
      styles: {
        "no-trades": { band: {}, label: {} },
        unavailable: { bridge: false, band: false, label: false },
      },
    });

    expect(result?.styles["no-trades"].band).toMatchObject({
      fillOpacity: 0.12,
      borderWidth: 2,
    });
    expect(result?.styles["no-trades"].label).toEqual({
      color: undefined,
      position: "left",
    });
    expect(result?.styles.unavailable).toEqual({
      bridge: null,
      band: null,
      label: null,
    });
  });
});

// ─── resolveBadge ─────────────────────────────────────────────────────────────

describe("resolveBadge", () => {
  it("returns null for undefined", () => {
    expect(resolveBadge(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolveBadge(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveBadge(true)).toEqual({
      variant: "default",
      tail: true,
      position: "right",
      textAlign: "center",
      background: undefined,
      radius: undefined,
      borderColor: undefined,
      borderWidth: 1,
      textColor: undefined,
      fontSize: undefined,
      fontFamily: undefined,
      fontWeight: undefined,
      offsetX: 0,
      offsetY: 0,
      followViewEdge: false,
    });
  });

  it("merges partial config with defaults", () => {
    expect(resolveBadge({ variant: "minimal" })).toEqual({
      variant: "minimal",
      tail: true,
      position: "right",
      textAlign: "center",
      background: undefined,
      radius: undefined,
      borderColor: undefined,
      borderWidth: 1,
      textColor: undefined,
      fontSize: undefined,
      fontFamily: undefined,
      fontWeight: undefined,
      offsetX: 0,
      offsetY: 0,
      followViewEdge: false,
    });
  });

  it("accepts all fields", () => {
    expect(
      resolveBadge({
        variant: "minimal",
        tail: false,
        position: "left",
        textAlign: "yAxisColumn",
        background: "#f00",
        followViewEdge: true,
      }),
    ).toEqual({
      variant: "minimal",
      tail: false,
      position: "left",
      textAlign: "yAxisColumn",
      background: "#f00",
      radius: undefined,
      borderColor: undefined,
      borderWidth: 1,
      textColor: undefined,
      fontSize: undefined,
      fontFamily: undefined,
      fontWeight: undefined,
      offsetX: 0,
      offsetY: 0,
      followViewEdge: true,
    });
  });

  it("merges the shape/style knobs (radius, border, textColor, font, offset)", () => {
    expect(
      resolveBadge({
        radius: 8,
        borderColor: "#fff",
        borderWidth: 2,
        textColor: "#0f0",
        fontSize: 14,
        fontFamily: "Inter",
        fontWeight: "700",
        offsetX: -4,
        offsetY: 6,
      }),
    ).toEqual({
      variant: "default",
      tail: true,
      position: "right",
      textAlign: "center",
      background: undefined,
      radius: 8,
      borderColor: "#fff",
      borderWidth: 2,
      textColor: "#0f0",
      fontSize: 14,
      fontFamily: "Inter",
      fontWeight: "700",
      offsetX: -4,
      offsetY: 6,
      followViewEdge: false,
    });
  });
});

// ─── resolveYAxis ──────────────────────────────────────────────────────────────

describe("resolveYAxis", () => {
  it("accepts left label placement", () => {
    expect(resolveYAxis({ side: "left" })?.side).toBe("left");
  });

  it("returns null for undefined", () => {
    expect(resolveYAxis(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolveYAxis(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveYAxis(true)).toEqual({
      side: "right",
      scaleGesture: null,
      minGap: 36,
      intervalScale: 1,
      count: 0,
      float: false,
      labelRightMargin: undefined,
      gridEndGap: undefined,
    });
  });

  it("merges partial config with defaults", () => {
    expect(resolveYAxis({ minGap: 48 })).toEqual({
      side: "right",
      scaleGesture: null,
      minGap: 48,
      intervalScale: 1,
      count: 0,
      float: false,
      labelRightMargin: undefined,
      gridEndGap: undefined,
    });
  });

  it("carries through the float flag", () => {
    expect(resolveYAxis({ float: true })).toEqual({
      side: "right",
      scaleGesture: null,
      minGap: 36,
      intervalScale: 1,
      count: 0,
      float: true,
      labelRightMargin: undefined,
      gridEndGap: undefined,
    });
  });

  it("carries through a fixed count", () => {
    expect(resolveYAxis({ count: 5 })).toEqual({
      side: "right",
      scaleGesture: null,
      minGap: 36,
      intervalScale: 1,
      count: 5,
      float: false,
      labelRightMargin: undefined,
      gridEndGap: undefined,
    });
  });

  it("carries through right-anchored label spacing", () => {
    expect(resolveYAxis({ labelRightMargin: 8, gridEndGap: 6 })).toEqual({
      side: "right",
      scaleGesture: null,
      minGap: 36,
      intervalScale: 1,
      count: 0,
      float: false,
      labelRightMargin: 8,
      gridEndGap: 6,
    });
  });

  it("normalizes count to a non-negative integer", () => {
    expect(resolveYAxis({ count: 4.8 })?.count).toBe(4);
    expect(resolveYAxis({ count: -3 })?.count).toBe(0);
  });

  it("normalizes intervalScale to a positive finite multiplier", () => {
    expect(resolveYAxis({ intervalScale: 1_000_000 })?.intervalScale).toBe(
      1_000_000,
    );
    expect(resolveYAxis({ intervalScale: 0 })?.intervalScale).toBe(1);
    expect(resolveYAxis({ intervalScale: -2 })?.intervalScale).toBe(1);
    expect(resolveYAxis({ intervalScale: Infinity })?.intervalScale).toBe(1);
  });
});

// ─── resolveVolume ─────────────────────────────────────────────────────────────

describe("resolveVolume", () => {
  const defaults = {
    upColor: undefined,
    downColor: undefined,
    maxHeight: 48,
    radius: 2,
    opacity: 0.6,
  };

  it("returns null for undefined", () => {
    expect(resolveVolume(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolveVolume(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveVolume(true)).toEqual(defaults);
  });

  it("merges a partial config with defaults", () => {
    expect(resolveVolume({ maxHeight: 64, radius: 4 })).toEqual({
      ...defaults,
      maxHeight: 64,
      radius: 4,
    });
  });

  it("carries through color overrides", () => {
    expect(
      resolveVolume({ upColor: "#0f0", downColor: "#f00", opacity: 0.4 }),
    ).toEqual({
      ...defaults,
      upColor: "#0f0",
      downColor: "#f00",
      opacity: 0.4,
    });
  });
});

// ─── resolveZoom ─────────────────────────────────────────────────────────────

describe("resolveZoom", () => {
  const defaults = { minTimeWindow: undefined, maxTimeWindow: undefined };

  it("returns null for undefined and false", () => {
    expect(resolveZoom(undefined)).toBeNull();
    expect(resolveZoom(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveZoom(true)).toEqual(defaults);
  });

  it("merges a partial config with defaults", () => {
    expect(resolveZoom({ minTimeWindow: 5 })).toEqual({
      ...defaults,
      minTimeWindow: 5,
    });
    expect(resolveZoom({ minTimeWindow: 5, maxTimeWindow: 600 })).toEqual({
      minTimeWindow: 5,
      maxTimeWindow: 600,
    });
  });
});

// ─── resolveOverscroll ───────────────────────────────────────────────────────

describe("resolveOverscroll", () => {
  it("is 0 for undefined and the boolean forms of timeScroll", () => {
    expect(resolveOverscroll(undefined)).toBe(0);
    expect(resolveOverscroll(true)).toBe(0);
    expect(resolveOverscroll(false)).toBe(0);
  });

  it("is 0 when omitted from the config object", () => {
    expect(resolveOverscroll({})).toBe(0);
    expect(resolveOverscroll({ gesture: "axisDrag" })).toBe(0);
  });

  it("passes a valid fraction through", () => {
    expect(resolveOverscroll({ overscroll: 0.5 })).toBe(0.5);
    expect(resolveOverscroll({ overscroll: 0.9 })).toBe(0.9);
  });

  it("clamps non-positive and NaN values to 0", () => {
    expect(resolveOverscroll({ overscroll: 0 })).toBe(0);
    expect(resolveOverscroll({ overscroll: -0.5 })).toBe(0);
    expect(resolveOverscroll({ overscroll: NaN })).toBe(0);
  });

  it("clamps values at or above 1 to just under 1", () => {
    expect(resolveOverscroll({ overscroll: 1 })).toBe(0.99);
    expect(resolveOverscroll({ overscroll: 5 })).toBe(0.99);
  });
});

// ─── resolveFling ────────────────────────────────────────────────────────────

describe("resolveFling", () => {
  it("defaults to on for undefined and the boolean forms of timeScroll", () => {
    expect(resolveFling(undefined)).toBe(true);
    expect(resolveFling(true)).toBe(true);
    expect(resolveFling(false)).toBe(true);
  });

  it("defaults to on when omitted from the config object", () => {
    expect(resolveFling({})).toBe(true);
    expect(resolveFling({ gesture: "axisDrag" })).toBe(true);
  });

  it("passes an explicit value through", () => {
    expect(resolveFling({ fling: false })).toBe(false);
    expect(resolveFling({ fling: true })).toBe(true);
  });
});

// ─── resolveReturnToLiveMs ───────────────────────────────────────────────────

describe("resolveReturnToLiveMs", () => {
  it("defaults to the glide duration for undefined and true", () => {
    expect(resolveReturnToLiveMs(undefined)).toBe(RETURN_TO_LIVE_MS);
    expect(resolveReturnToLiveMs(true)).toBe(RETURN_TO_LIVE_MS);
  });

  it("returns 0 (instant) for false", () => {
    expect(resolveReturnToLiveMs(false)).toBe(0);
  });

  it("uses a custom duration from the config object", () => {
    expect(resolveReturnToLiveMs({ duration: 700 })).toBe(700);
  });

  it("falls back to the default when duration is omitted", () => {
    expect(resolveReturnToLiveMs({})).toBe(RETURN_TO_LIVE_MS);
  });

  it("collapses a non-positive duration to an instant snap", () => {
    expect(resolveReturnToLiveMs({ duration: 0 })).toBe(0);
    expect(resolveReturnToLiveMs({ duration: -100 })).toBe(0);
  });
});

// ─── resolveTransitions ────────────────────────────────────────────────────────

describe("resolveTransitions", () => {
  it("returns undefined durations (use built-in defaults) for undefined and true", () => {
    expect(resolveTransitions(undefined)).toEqual({
      reveal: undefined,
      mode: undefined,
      candleLerpSpeed: undefined,
    });
    expect(resolveTransitions(true)).toEqual({
      reveal: undefined,
      mode: undefined,
      candleLerpSpeed: undefined,
    });
  });

  it("returns instant for all when false (durations 0, candle width snaps at speed 1)", () => {
    expect(resolveTransitions(false)).toEqual({
      reveal: 0,
      mode: 0,
      candleLerpSpeed: 1,
    });
  });

  it("carries per-transition overrides", () => {
    expect(resolveTransitions({ reveal: 0, mode: 120 })).toEqual({
      reveal: 0,
      mode: 120,
      candleLerpSpeed: undefined,
    });
  });

  it("leaves an omitted field undefined (keeps that default)", () => {
    expect(resolveTransitions({ reveal: 0 })).toEqual({
      reveal: 0,
      mode: undefined,
      candleLerpSpeed: undefined,
    });
  });

  it("clamps negative durations to an instant snap", () => {
    expect(resolveTransitions({ reveal: -50, mode: -1 })).toEqual({
      reveal: 0,
      mode: 0,
      candleLerpSpeed: undefined,
    });
  });

  it("carries candleLerpSpeed (1 = instant candle-width resize)", () => {
    expect(resolveTransitions({ candleLerpSpeed: 1 })).toEqual({
      reveal: undefined,
      mode: undefined,
      candleLerpSpeed: 1,
    });
  });

  it("clamps candleLerpSpeed to [0, 1]", () => {
    expect(resolveTransitions({ candleLerpSpeed: 5 }).candleLerpSpeed).toBe(1);
    expect(resolveTransitions({ candleLerpSpeed: -2 }).candleLerpSpeed).toBe(0);
    expect(resolveTransitions({ candleLerpSpeed: 0.5 }).candleLerpSpeed).toBe(
      0.5,
    );
  });
});

// ─── resolveAxisLabel ──────────────────────────────────────────────────────────

describe("resolveAxisLabel", () => {
  it("returns null for undefined (opt-in, default off)", () => {
    expect(resolveAxisLabel(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolveAxisLabel(false)).toBeNull();
  });

  it("returns the built-in defaults for true (dot on, no connector)", () => {
    expect(resolveAxisLabel(true)).toEqual({
      format: undefined,
      color: undefined,
      position: "right",
      dot: true,
      connector: null,
      render: undefined,
    });
  });

  it("merges partial config (color / position) with defaults", () => {
    expect(resolveAxisLabel({ color: "#abc", position: "left" })).toEqual({
      format: undefined,
      color: "#abc",
      position: "left",
      dot: true,
      connector: null,
      render: undefined,
    });
  });

  it("carries through a custom format and render escape hatch", () => {
    const format = (v: number) => `$${v}`;
    const render = () => null;
    expect(resolveAxisLabel({ format, render })).toEqual({
      format,
      color: undefined,
      position: "right",
      dot: true,
      connector: null,
      render,
    });
  });

  it('carries through the "extrema" position mode (no connector)', () => {
    expect(resolveAxisLabel({ position: "extrema" })).toEqual({
      format: undefined,
      color: undefined,
      position: "extrema",
      dot: true,
      connector: null,
      render: undefined,
    });
  });

  it("carries through the font + dot styling knobs", () => {
    expect(
      resolveAxisLabel({
        position: "extrema",
        fontSize: 16,
        fontWeight: "700",
        fontFamily: "JetBrainsMono",
        dotColor: "#f0f",
        dotSize: 12,
        dot: false,
      }),
    ).toEqual({
      format: undefined,
      color: undefined,
      position: "extrema",
      fontSize: 16,
      fontWeight: "700",
      fontFamily: "JetBrainsMono",
      dotColor: "#f0f",
      dotSize: 12,
      dot: false,
      connector: null,
      render: undefined,
    });
  });

  it('defaults the connector to dashed in "extrema-edge" mode', () => {
    const resolved = resolveAxisLabel({ position: "extrema-edge" });
    expect(resolved?.position).toBe("extrema-edge");
    expect(resolved?.connector).toEqual({
      color: undefined,
      strokeWidth: 1,
      intervals: [2, 3],
    });
  });

  it('"extrema-edge" with connector: false disables the connector', () => {
    expect(
      resolveAxisLabel({ position: "extrema-edge", connector: false })
        ?.connector,
    ).toBeNull();
  });

  it("resolves a custom connector line style", () => {
    expect(
      resolveAxisLabel({
        position: "extrema-edge",
        connector: { color: "#abc", strokeWidth: 2, intervals: [5, 5] },
      })?.connector,
    ).toEqual({ color: "#abc", strokeWidth: 2, intervals: [5, 5] });
  });

  it("a solid connector omits intervals", () => {
    expect(
      resolveAxisLabel({
        position: "extrema-edge",
        connector: { color: "#abc" },
      })?.connector,
    ).toEqual({ color: "#abc", strokeWidth: 1, intervals: undefined });
  });
});

// ─── resolveScrub ─────────────────────────────────────────────────────────────

describe("resolveScrub", () => {
  const DEFAULTS = {
    markers: null,
    tooltip: true,
    seriesTooltip: null,
    dimTarget: "future",
    dimOpacity: 0.3,
    dimFadeMs: 60,
    crosshairLineColor: undefined,
    crosshairStrokeWidth: 1,
    crosshairOvershoot: 0,
    crosshairFade: true,
    crosshairFadeDistance: 4,
    crosshairLineCap: undefined,
    crosshairDash: undefined,
    crosshairDimColor: undefined,
    tooltipBackground: undefined,
    tooltipColor: undefined,
    tooltipBorderColor: undefined,
    tooltipBorderRadius: 5,
    tooltipPlacement: "side",
    tooltipMargin: 8,
    tooltipShowValue: true,
    tooltipShowTime: true,
    panGestureDelay: 0,
    hideOverlaysOnScrub: false,
    clampToPlot: false,
    snapToCandles: false,
    latch: false,
    freeCrosshair: null,
  };

  it("returns null for undefined", () => {
    expect(resolveScrub(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolveScrub(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveScrub(true)).toEqual(DEFAULTS);
  });

  it("opts into marker matching and normalizes the line tolerance", () => {
    expect(resolveScrub({ markers: false })?.markers).toBeNull();
    expect(resolveScrub({ markers: undefined })?.markers).toBeNull();
    for (const markers of [true, {}, { radius: undefined }, { radius: NaN }, { radius: Infinity }]) {
      expect(resolveScrub({ markers })?.markers).toEqual({ radius: 16 });
    }
    expect(resolveScrub({ markers: { radius: 24 } })?.markers).toEqual({ radius: 24 });
    expect(resolveScrub({ markers: { radius: -5 } })?.markers).toEqual({ radius: 0 });
    expect(resolveScrub({ markers: { radius: 0 } })?.markers).toEqual({ radius: 0 });
  });

  it("merges partial config with defaults", () => {
    expect(resolveScrub({ tooltip: false })).toEqual({
      ...DEFAULTS,
      tooltip: false,
    });
  });

  it("accepts a custom dimOpacity", () => {
    expect(resolveScrub({ dimOpacity: 0.5 })).toEqual({
      ...DEFAULTS,
      dimOpacity: 0.5,
    });
  });

  it("supports candle-focus dimming and clamps its opacity", () => {
    expect(
      resolveScrub({ dimTarget: "otherCandles", dimOpacity: 1.5 }),
    ).toMatchObject({ dimTarget: "otherCandles", dimOpacity: 1 });
    expect(resolveScrub({ dimOpacity: -0.25 })?.dimOpacity).toBe(0);
  });

  it("supports a configurable candle-focus fade and clamps negatives", () => {
    expect(resolveScrub({ dimFadeMs: 240 })?.dimFadeMs).toBe(240);
    expect(resolveScrub({ dimFadeMs: -1 })?.dimFadeMs).toBe(0);
  });

  it("restores dim defaults when optional fields are explicitly undefined", () => {
    expect(
      resolveScrub({
        dimTarget: undefined,
        dimOpacity: undefined,
        dimFadeMs: undefined,
      }),
    ).toMatchObject({
      dimTarget: "future",
      dimOpacity: 0.3,
      dimFadeMs: 60,
    });
  });

  it("normalizes the crosshairDash shorthand", () => {
    // `true` → a default dash, an array passes through, `false` → solid.
    expect(resolveScrub(true)?.crosshairDash).toBeUndefined();
    expect(resolveScrub({ crosshairDash: true })?.crosshairDash).toEqual([
      4, 4,
    ]);
    expect(resolveScrub({ crosshairDash: [2, 6] })?.crosshairDash).toEqual([
      2, 6,
    ]);
    expect(
      resolveScrub({ crosshairDash: false })?.crosshairDash,
    ).toBeUndefined();
  });

  it("carries a custom panGestureDelay (press-and-hold to scrub)", () => {
    expect(resolveScrub({ panGestureDelay: 300 })).toEqual({
      ...DEFAULTS,
      panGestureDelay: 300,
    });
  });

  it("defaults hideOverlaysOnScrub to false and carries it when set", () => {
    expect(resolveScrub(true)?.hideOverlaysOnScrub).toBe(false);
    expect(
      resolveScrub({ hideOverlaysOnScrub: true })?.hideOverlaysOnScrub,
    ).toBe(true);
  });

  it("carries crosshair geometry and fade overrides", () => {
    expect(
      resolveScrub({
        crosshairStrokeWidth: 3,
        crosshairOvershoot: 6,
        crosshairFade: false,
        crosshairFadeDistance: 12,
        crosshairLineCap: "round",
      }),
    ).toMatchObject({
      crosshairStrokeWidth: 3,
      crosshairOvershoot: 6,
      crosshairFade: false,
      crosshairFadeDistance: 12,
      crosshairLineCap: "round",
    });
  });

  it("clamps negative crosshair distances to zero", () => {
    expect(resolveScrub({ crosshairOvershoot: -6 })?.crosshairOvershoot).toBe(
      0,
    );
    expect(
      resolveScrub({ crosshairFadeDistance: -8 })?.crosshairFadeDistance,
    ).toBe(0);
  });

  it("defaults clampToPlot to false and carries it when set", () => {
    expect(resolveScrub(true)?.clampToPlot).toBe(false);
    expect(resolveScrub({ clampToPlot: true })?.clampToPlot).toBe(true);
  });

  it("defaults snapToCandles to false and carries it when set", () => {
    expect(resolveScrub(true)?.snapToCandles).toBe(false);
    expect(resolveScrub({})?.snapToCandles).toBe(false);
    expect(resolveScrub({ snapToCandles: true })?.snapToCandles).toBe(true);
  });

  it("defaults latch to false and carries it when set", () => {
    expect(resolveScrub(true)?.latch).toBe(false);
    expect(resolveScrub({})?.latch).toBe(false);
    expect(resolveScrub({ latch: true })?.latch).toBe(true);
  });

  it("defaults freeCrosshair to null and off states stay null", () => {
    expect(resolveScrub(true)?.freeCrosshair).toBeNull();
    expect(resolveScrub({})?.freeCrosshair).toBeNull();
    expect(resolveScrub({ freeCrosshair: false })?.freeCrosshair).toBeNull();
  });

  it("resolves freeCrosshair: true to an empty config (chart formatTime)", () => {
    expect(resolveScrub({ freeCrosshair: true })?.freeCrosshair).toEqual({
      formatTime: undefined,
    });
  });

  it("carries a freeCrosshair formatTime worklet", () => {
    const formatTime = (t: number) => String(t);
    expect(
      resolveScrub({ freeCrosshair: { formatTime } })?.freeCrosshair,
    ).toEqual({ formatTime });
  });

  it("resolves a freeCrosshair object without formatTime", () => {
    expect(resolveScrub({ freeCrosshair: {} })?.freeCrosshair).toEqual({
      formatTime: undefined,
    });
  });

  it("carries a custom tooltipBorderRadius", () => {
    expect(resolveScrub({ tooltipBorderRadius: 12 })).toMatchObject({
      tooltipBorderRadius: 12,
      tooltipPlacement: "side",
    });
  });

  it("carries a tooltipPlacement override", () => {
    expect(resolveScrub({ tooltipPlacement: "bottom" })).toMatchObject({
      tooltipPlacement: "bottom",
      tooltipBorderRadius: 5,
    });
  });

  it("carries a custom tooltipMargin (edge gap)", () => {
    expect(resolveScrub({ tooltipMargin: 24 })).toMatchObject({
      tooltipMargin: 24,
      tooltipPlacement: "side",
    });
  });

  it("can drop the value row (date-only tooltip)", () => {
    expect(resolveScrub({ tooltipShowValue: false })).toMatchObject({
      tooltipShowValue: false,
      tooltipShowTime: true,
    });
  });

  it("resolves the opt-in per-series tooltip and normalizes its inputs", () => {
    const resolved = resolveScrub({
      seriesTooltip: {
        alwaysShow: true,
        bucketSeconds: -10,
        maxLabelChars: 4.9,
        guideDashPattern: false,
        seriesPillRadius: 12,
      },
    })?.seriesTooltip;

    expect(resolved).toMatchObject({
      alwaysShow: true,
      bucketSeconds: undefined,
      maxLabelChars: 4,
      guideDashPattern: undefined,
      guideWidth: 1,
      timePillRadius: 6,
      seriesPillRadius: 12,
      intersectionDotSize: 8,
    });
  });

  it("enables per-series tooltip defaults and normalizes dash shorthand", () => {
    expect(resolveScrub({ seriesTooltip: true })?.seriesTooltip).toMatchObject({
      alwaysShow: false,
      maxLabelChars: 14,
      guideDashPattern: [3, 3],
    });
    expect(
      resolveScrub({
        seriesTooltip: { guideDashPattern: true, bucketSeconds: 60 },
      })?.seriesTooltip,
    ).toMatchObject({
      guideDashPattern: [3, 3],
      bucketSeconds: 60,
    });
  });
});

// ─── resolveLoading ───────────────────────────────────────────────────────────

describe("resolveLoading", () => {
  const DEFAULTS = {
    color: undefined,
    strokeWidth: undefined,
    amplitude: 14,
    speed: 1,
    axisLabels: true,
    freezeAfterMs: undefined,
  };

  it("returns null for undefined / false (not loading)", () => {
    expect(resolveLoading(undefined)).toBeNull();
    expect(resolveLoading(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveLoading(true)).toEqual(DEFAULTS);
  });

  it("merges a partial config over the defaults", () => {
    expect(resolveLoading({ color: "#64748b", strokeWidth: 3 })).toEqual({
      ...DEFAULTS,
      color: "#64748b",
      strokeWidth: 3,
    });
  });

  it("carries the wave overrides", () => {
    expect(resolveLoading({ amplitude: 22, speed: 1.5 })).toEqual({
      ...DEFAULTS,
      amplitude: 22,
      speed: 1.5,
    });
  });

  it("toggles the skeleton axis-label placeholders off", () => {
    expect(resolveLoading({ axisLabels: false })).toEqual({
      ...DEFAULTS,
      axisLabels: false,
    });
  });

  it("carries freezeAfterMs, unset (no limit) by default", () => {
    // A resolved key, even when unset: useLoadingLook compares the look key by key.
    expect(resolveLoading(true)).toHaveProperty("freezeAfterMs", undefined);
    expect(resolveLoading({ freezeAfterMs: 10_000 })).toEqual({
      ...DEFAULTS,
      freezeAfterMs: 10_000,
    });
  });

  it("resolves a NaN or Infinity freezeAfterMs to no limit", () => {
    for (const freezeAfterMs of [NaN, Infinity]) {
      const resolved = resolveLoading({ freezeAfterMs, color: "#64748b" });
      expect(resolved).toHaveProperty("freezeAfterMs", undefined);
      expect(resolved).toEqual({ ...DEFAULTS, color: "#64748b" });
    }
    // 0 and below stay: they freeze from the start.
    expect(resolveLoading({ freezeAfterMs: -1 })?.freezeAfterMs).toBe(-1);
  });
});

// ─── resolveScrubAction ───────────────────────────────────────────────────────

describe("resolveScrubAction", () => {
  const DEFAULTS = {
    icon: "+",
    background: undefined,
    iconColor: undefined,
    lineColor: undefined,
    text: true,
    timeBadge: false,
    snap: undefined,
    dismissOnTapOutside: false,
    dismissOnAction: false,
  };

  it("returns null for undefined (opt-in, off by default)", () => {
    expect(resolveScrubAction(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolveScrubAction(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveScrubAction(true)).toEqual(DEFAULTS);
  });

  it("merges a partial config with defaults", () => {
    expect(
      resolveScrubAction({
        icon: "★",
        snap: 0.5,
        text: false,
        timeBadge: true,
      }),
    ).toEqual({
      ...DEFAULTS,
      icon: "★",
      snap: 0.5,
      text: false,
      timeBadge: true,
    });
  });

  it("carries color + dismiss overrides", () => {
    expect(
      resolveScrubAction({
        background: "#16a34a",
        iconColor: "#fff",
        lineColor: "#999",
        dismissOnTapOutside: true,
        dismissOnAction: true,
      }),
    ).toEqual({
      ...DEFAULTS,
      background: "#16a34a",
      iconColor: "#fff",
      lineColor: "#999",
      dismissOnTapOutside: true,
      dismissOnAction: true,
    });
  });
});

// ─── resolveFontConfig ────────────────────────────────────────────────────────

describe("resolveFontConfig", () => {
  const defaultFamily = "monospace";
  const defaultSize = 11;

  it("returns platform defaults when config is undefined", () => {
    expect(resolveFontConfig(undefined, defaultFamily, defaultSize)).toEqual({
      fontFamily: "monospace",
      fontSize: 11,
      fontWeight: "500",
    });
  });

  it("applies custom fontFamily", () => {
    expect(
      resolveFontConfig({ fontFamily: "Courier" }, defaultFamily, defaultSize),
    ).toEqual({ fontFamily: "Courier", fontSize: 11, fontWeight: "500" });
  });

  it("applies custom fontSize", () => {
    expect(
      resolveFontConfig({ fontSize: 14 }, defaultFamily, defaultSize),
    ).toEqual({ fontFamily: "monospace", fontSize: 14, fontWeight: "500" });
  });

  it("applies custom fontWeight", () => {
    expect(
      resolveFontConfig({ fontWeight: "700" }, defaultFamily, defaultSize),
    ).toEqual({ fontFamily: "monospace", fontSize: 11, fontWeight: "700" });
  });

  it("accepts all fields", () => {
    expect(
      resolveFontConfig(
        { fontFamily: "Courier", fontSize: 13, fontWeight: "bold" },
        defaultFamily,
        defaultSize,
      ),
    ).toEqual({ fontFamily: "Courier", fontSize: 13, fontWeight: "bold" });
  });
});

// ─── resolveReferenceLineConfig ───────────────────────────────────────────────

describe("resolveReferenceLineConfig", () => {
  it("returns null for undefined", () => {
    expect(resolveReferenceLineConfig(undefined)).toBeNull();
  });

  it("returns defaults when only value is provided", () => {
    expect(resolveReferenceLineConfig({ value: 50 })).toEqual({
      strokeWidth: 1,
      intervals: [4, 4],
      color: undefined,
    });
  });

  it("applies custom strokeWidth", () => {
    expect(resolveReferenceLineConfig({ value: 50, strokeWidth: 2 })).toEqual({
      strokeWidth: 2,
      intervals: [4, 4],
      color: undefined,
    });
  });

  it("applies custom intervals", () => {
    expect(
      resolveReferenceLineConfig({ value: 50, intervals: [8, 4] }),
    ).toEqual({ strokeWidth: 1, intervals: [8, 4], color: undefined });
  });

  it("applies custom color", () => {
    expect(resolveReferenceLineConfig({ value: 50, color: "#ff0000" })).toEqual(
      { strokeWidth: 1, intervals: [4, 4], color: "#ff0000" },
    );
  });
});

// ─── resolveGradient ──────────────────────────────────────────────────────────

describe("resolveGradient", () => {
  it("returns null for undefined", () => {
    expect(resolveGradient(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolveGradient(false)).toBeNull();
  });

  it("returns defaults for true (both opacities undefined = use palette)", () => {
    expect(resolveGradient(true)).toEqual({
      topOpacity: undefined,
      bottomOpacity: undefined,
      colors: undefined,
      positions: undefined,
    });
  });

  it("merges custom topOpacity", () => {
    expect(resolveGradient({ topOpacity: 0.25 })).toEqual({
      topOpacity: 0.25,
      bottomOpacity: undefined,
      colors: undefined,
      positions: undefined,
    });
  });

  it("accepts both opacities", () => {
    expect(resolveGradient({ topOpacity: 0.3, bottomOpacity: 0.05 })).toEqual({
      topOpacity: 0.3,
      bottomOpacity: 0.05,
      colors: undefined,
      positions: undefined,
    });
  });

  it("preserves explicit color stops", () => {
    const colors = ["rgba(0,0,0,0.4)", "rgba(0,0,0,0.1)", "rgba(0,0,0,0)"];
    expect(resolveGradient({ colors })).toEqual({
      topOpacity: undefined,
      bottomOpacity: undefined,
      colors,
      positions: undefined,
    });
  });

  it("preserves color stops with positions", () => {
    const colors = ["#fff", "#000"];
    const positions = [0, 1];
    expect(resolveGradient({ colors, positions })).toEqual({
      topOpacity: undefined,
      bottomOpacity: undefined,
      colors,
      positions,
    });
  });

  it("leaves colors/positions undefined for an opacity-only object", () => {
    expect(resolveGradient({ topOpacity: 0.5 })).toEqual({
      topOpacity: 0.5,
      bottomOpacity: undefined,
      colors: undefined,
      positions: undefined,
    });
  });
});

// ─── resolveAreaDots ──────────────────────────────────────────────────────────

describe("resolveAreaDots", () => {
  const DEFAULTS = {
    spacing: 12,
    size: 1.6,
    color: undefined,
    opacity: 1,
    fade: false,
  };

  it("returns null for undefined (default off)", () => {
    expect(resolveAreaDots(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolveAreaDots(false)).toBeNull();
  });

  it("returns defaults for true (color undefined = palette-derived tint)", () => {
    expect(resolveAreaDots(true)).toEqual(DEFAULTS);
  });

  it("merges a partial override over the defaults", () => {
    expect(resolveAreaDots({ spacing: 16 })).toEqual({
      ...DEFAULTS,
      spacing: 16,
    });
  });

  it("preserves an explicit color and opacity", () => {
    expect(
      resolveAreaDots({ color: "rgba(247,147,26,0.3)", size: 2, opacity: 0.8 }),
    ).toEqual({
      spacing: 12,
      size: 2,
      color: "rgba(247,147,26,0.3)",
      opacity: 0.8,
      fade: false,
    });
  });

  it("leaves the fade off by default and keeps it when asked", () => {
    expect(resolveAreaDots(true)?.fade).toBe(false);
    expect(resolveAreaDots({ fade: true })).toEqual({ ...DEFAULTS, fade: true });
  });
});

// ─── resolveLeftEdgeFade ───────────────────────────────────────────────────────

describe("resolveLeftEdgeFade", () => {
  it("returns null for undefined", () => {
    expect(resolveLeftEdgeFade(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolveLeftEdgeFade(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveLeftEdgeFade(true)).toEqual({
      width: FADE_EDGE_WIDTH,
      startColor: "rgba(0, 0, 0, 1)",
      endColor: "rgba(0, 0, 0, 0)",
    });
  });

  it("merges custom width and colors", () => {
    expect(
      resolveLeftEdgeFade({
        width: 24,
        startColor: "rgba(255, 0, 0, 0.8)",
        endColor: "#00000000",
      }),
    ).toEqual({
      width: 24,
      startColor: "rgba(255, 0, 0, 0.8)",
      endColor: "#00000000",
    });
  });

  it("merges single color override", () => {
    expect(resolveLeftEdgeFade({ startColor: "rgba(0,0,0,0.5)" })).toEqual({
      width: FADE_EDGE_WIDTH,
      startColor: "rgba(0,0,0,0.5)",
      endColor: "rgba(0, 0, 0, 0)",
    });
  });

  it("uses theme background colors when provided", () => {
    const bg = leftEdgeFadeColorsFromBgRgb([255, 128, 64]);
    expect(resolveLeftEdgeFade(true, bg)).toEqual({
      width: FADE_EDGE_WIDTH,
      startColor: "rgba(255, 128, 64, 1)",
      endColor: "rgba(255, 128, 64, 0)",
    });
    expect(resolveLeftEdgeFade({ width: 12 }, bg)).toEqual({
      width: 12,
      startColor: "rgba(255, 128, 64, 1)",
      endColor: "rgba(255, 128, 64, 0)",
    });
  });
});

// ─── resolvePulse ─────────────────────────────────────────────────────────────

describe("resolvePulse", () => {
  it("returns null for undefined", () => {
    expect(resolvePulse(undefined)).toBeNull();
  });

  it("returns null for false", () => {
    expect(resolvePulse(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolvePulse(true)).toEqual({
      interval: 1500,
      duration: 900,
      maxRadius: 21,
      opacity: 0.35,
      strokeWidth: 1.5,
    });
  });

  it("merges partial config with defaults", () => {
    expect(resolvePulse({ interval: 2000 })).toEqual({
      interval: 2000,
      duration: 900,
      maxRadius: 21,
      opacity: 0.35,
      strokeWidth: 1.5,
    });
  });

  it("accepts all fields", () => {
    expect(
      resolvePulse({
        interval: 1000,
        duration: 600,
        maxRadius: 30,
        opacity: 0.5,
        strokeWidth: 2,
      }),
    ).toEqual({
      interval: 1000,
      duration: 600,
      maxRadius: 30,
      opacity: 0.5,
      strokeWidth: 2,
    });
  });
});

// ─── resolveXAxis ──────────────────────────────────────────────────────────

describe("resolveXAxis", () => {
  it("returns defaults for undefined (time axis is on by default)", () => {
    expect(resolveXAxis(undefined)).toEqual({ minGap: 60, gridLines: null });
  });

  it("returns null for false", () => {
    expect(resolveXAxis(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveXAxis(true)).toEqual({ minGap: 60, gridLines: null });
  });

  it("merges custom minGap", () => {
    expect(resolveXAxis({ minGap: 80 })).toEqual({
      minGap: 80,
      gridLines: null,
    });
  });

  it("leaves the vertical grid off unless gridLines is set", () => {
    expect(resolveXAxis({ gridLines: false })?.gridLines).toBeNull();
    expect(resolveXAxis({ gridLines: undefined })?.gridLines).toBeNull();
  });

  it("keeps gridLines overrides, and gridLines: true overrides nothing", () => {
    expect(resolveXAxis({ gridLines: true })?.gridLines).toEqual({});
    expect(
      resolveXAxis({ gridLines: { intervals: [2, 4] } })?.gridLines,
    ).toEqual({ intervals: [2, 4] });
  });
});

describe("resolveXAxisGridStyle", () => {
  const base = resolveGridStyle({
    color: "#123",
    strokeWidth: 2,
    intervals: [1, 3],
    opacity: 0.5,
  });

  it("returns null when the vertical grid is off", () => {
    expect(resolveXAxisGridStyle(null, base)).toBeNull();
  });

  it("reuses the gridStyle config for gridLines: true", () => {
    const gridLines = resolveXAxis({ gridLines: true })!.gridLines;
    expect(resolveXAxisGridStyle(gridLines, base)).toBe(base);
  });

  it("overrides only the fields gridLines sets", () => {
    expect(
      resolveXAxisGridStyle({ color: "#fff", intervals: [] }, base),
    ).toEqual({ color: "#fff", strokeWidth: 2, intervals: [], opacity: 0.5 });
    expect(resolveXAxisGridStyle({ strokeWidth: 3, opacity: 1 }, base)).toEqual(
      { color: "#123", strokeWidth: 3, intervals: [1, 3], opacity: 1 },
    );
  });
});

// ─── resolveDegen ───────────────────────────────────────────────────────────

describe("resolveDegen", () => {
  const DEGEN_PARTICLE_DEFAULTS = {
    drag: 0.95,
    particleSizeMin: 1,
    particleSizeMax: 2.2,
    particleOpacity: 0.55,
    spreadAngle: Math.PI * 1.2,
    positionJitterX: 24,
    positionJitterY: 8,
    speedMin: 60,
    speedMax: 160,
    colors: null,
  };

  it("returns null for undefined and false", () => {
    expect(resolveDegen(undefined)).toBeNull();
    expect(resolveDegen(false)).toBeNull();
  });

  it("returns defaults for true", () => {
    expect(resolveDegen(true)).toEqual({
      scale: 1,
      downMomentum: false,
      shake: true,
      shakeIntensity: 1,
      shakeDurationSec: 0.45,
      particleSlotCount: 60,
      particleBurstDurationSec: 1.0,
      burstParticleCount: 20,
      ...DEGEN_PARTICLE_DEFAULTS,
    });
  });

  it("merges partial DegenOptions", () => {
    expect(resolveDegen({ scale: 2 })).toEqual(
      expect.objectContaining({ scale: 2, ...DEGEN_PARTICLE_DEFAULTS }),
    );
    expect(resolveDegen({ downMomentum: true })).toEqual(
      expect.objectContaining({
        downMomentum: true,
        ...DEGEN_PARTICLE_DEFAULTS,
      }),
    );
    expect(
      resolveDegen({ shake: false, shakeIntensity: 2, shakeDurationSec: 0.2 }),
    ).toEqual(
      expect.objectContaining({
        shake: false,
        shakeIntensity: 2,
        shakeDurationSec: 0.2,
      }),
    );
  });

  it("resolves custom colors", () => {
    expect(resolveDegen({ colors: "#ff0000" })).toEqual(
      expect.objectContaining({ colors: ["#ff0000"] }),
    );
    expect(resolveDegen({ colors: ["#ff0000", "#00ff00"] })).toEqual(
      expect.objectContaining({ colors: ["#ff0000", "#00ff00"] }),
    );
    expect(resolveDegen({ colors: [] })).toEqual(
      expect.objectContaining({ colors: null }),
    );
    expect(resolveDegen(true)?.colors).toBeNull();
  });

  it("resolves custom particle physics", () => {
    const cfg = resolveDegen({
      drag: 0.8,
      particleSizeMin: 0.5,
      particleSizeMax: 4,
      particleOpacity: 0.3,
      spreadAngle: Math.PI,
      positionJitterX: 50,
      positionJitterY: 20,
      speedMin: 30,
      speedMax: 200,
    });
    expect(cfg).toEqual(
      expect.objectContaining({
        drag: 0.8,
        particleSizeMin: 0.5,
        particleSizeMax: 4,
        particleOpacity: 0.3,
        spreadAngle: Math.PI,
        positionJitterX: 50,
        positionJitterY: 20,
        speedMin: 30,
        speedMax: 200,
      }),
    );
  });

  it("clamps particle slots, burst duration, and burst count to slot capacity", () => {
    expect(
      resolveDegen({
        particleSlotCount: 100,
        particleBurstDurationSec: 10,
        burstParticleCount: 99,
      }),
    ).toEqual(
      expect.objectContaining({
        particleSlotCount: 80,
        particleBurstDurationSec: 5,
        burstParticleCount: 80,
      }),
    );
    expect(
      resolveDegen({
        particleSlotCount: 3,
        burstParticleCount: 0,
      }),
    ).toEqual(
      expect.objectContaining({
        particleSlotCount: 4,
        burstParticleCount: 1,
      }),
    );
  });

  it("clamps drag and opacity to [0,1]", () => {
    expect(resolveDegen({ drag: 1.5 })).toEqual(
      expect.objectContaining({ drag: 1 }),
    );
    expect(resolveDegen({ drag: -0.5 })).toEqual(
      expect.objectContaining({ drag: 0 }),
    );
    expect(resolveDegen({ particleOpacity: 2 })).toEqual(
      expect.objectContaining({ particleOpacity: 1 }),
    );
  });
});

// ─── resolveTradeStream ───────────────────────────────────────────────────────

describe("resolveTradeStream", () => {
  const mockStream = {
    value: [],
  } as unknown as import("react-native-reanimated").SharedValue<
    import("../src/types").TradeEvent[]
  >;

  it("returns null when stream is undefined", () => {
    expect(resolveTradeStream(undefined)).toBeNull();
  });

  it("returns defaults when stream is set", () => {
    expect(resolveTradeStream(mockStream)).toEqual({
      maxCount: 50,
      labelOffsetX: 8,
    });
  });

  it("returns null when input is false", () => {
    expect(resolveTradeStream(mockStream, false)).toBeNull();
  });

  it("merges maxCount from input object", () => {
    expect(resolveTradeStream(mockStream, { maxCount: 12 })).toEqual({
      maxCount: 12,
      labelOffsetX: 8,
    });
  });

  it("merges labelOffsetX from input object", () => {
    expect(resolveTradeStream(mockStream, { labelOffsetX: 16 })).toEqual({
      maxCount: 50,
      labelOffsetX: 16,
    });
  });
});

describe("resolveGridStyle", () => {
  it("returns the solid 1px default when omitted", () => {
    expect(resolveGridStyle(undefined)).toEqual({
      color: undefined,
      strokeWidth: 1,
      intervals: [],
      opacity: 1,
    });
  });

  it("merges provided fields over the defaults", () => {
    expect(
      resolveGridStyle({ color: "#fff", intervals: [1, 3], opacity: 0.5 }),
    ).toEqual({
      color: "#fff",
      strokeWidth: 1,
      intervals: [1, 3],
      opacity: 0.5,
    });
  });

  it("keeps default strokeWidth/opacity when only some fields are set", () => {
    expect(resolveGridStyle({ strokeWidth: 2 })).toEqual({
      color: undefined,
      strokeWidth: 2,
      intervals: [],
      opacity: 1,
    });
  });
});

// ─── resolveDotGlow ───────────────────────────────────────────────────────────

describe("resolveDotGlow", () => {
  it("is opt-in", () => {
    expect(resolveDotGlow(undefined)).toBeNull();
    expect(resolveDotGlow(false)).toBeNull();
  });

  it("resolves restrained defaults only when enabled", () => {
    expect(resolveDotGlow(true)).toEqual({
      color: undefined,
      radius: 7,
      blur: 5,
      opacity: 0.18,
    });
  });

  it("merges customization and clamps invalid visual values", () => {
    expect(
      resolveDotGlow({ color: "#f00", radius: -2, blur: -3, opacity: 4 }),
    ).toEqual({ color: "#f00", radius: 0, blur: 0, opacity: 1 });
  });
});

// ─── resolveDotRing ───────────────────────────────────────────────────────────

describe("resolveDotRing", () => {
  it("returns null when disabled", () => {
    expect(resolveDotRing(false)).toBeNull();
  });

  it("returns haloed defaults for true/undefined", () => {
    expect(resolveDotRing(true)).toEqual({ color: undefined, width: 2.5 });
    expect(resolveDotRing(undefined)).toEqual({ color: undefined, width: 2.5 });
  });

  it("merges a partial ring config over the defaults", () => {
    expect(resolveDotRing({ color: "#000", width: 4 })).toEqual({
      color: "#000",
      width: 4,
    });
    expect(resolveDotRing({ color: "#fff" })).toEqual({
      color: "#fff",
      width: 2.5,
    });
  });
});

// ─── resolveDot ───────────────────────────────────────────────────────────────

describe("resolveDot", () => {
  it("defaults to a haloed, shown dot (line color)", () => {
    expect(resolveDot(undefined)).toEqual({
      radius: 3.5,
      ring: { color: undefined, width: 2.5 },
      glow: null,
      show: true,
      color: undefined,
      trackWhileParked: false,
    });
  });

  it("applies overrides (flat ring, hidden, color, radius)", () => {
    expect(
      resolveDot({ radius: 6, ring: false, show: false, color: "#abcdef" }),
    ).toEqual({
      radius: 6,
      ring: null,
      glow: null,
      show: false,
      color: "#abcdef",
      trackWhileParked: false,
    });
  });

  it("treats `true` as shown defaults", () => {
    expect(resolveDot(true)).toEqual(resolveDot(undefined));
    expect(resolveDot(true).show).toBe(true);
  });

  it("resolves an explicitly configured static glow", () => {
    expect(resolveDot({ glow: { opacity: 0.12, blur: 3 } }).glow).toEqual({
      color: undefined,
      radius: 7,
      blur: 3,
      opacity: 0.12,
    });
  });

  it("treats `false` as shown:false over the defaults (dot={false})", () => {
    expect(resolveDot(false)).toEqual({
      radius: 3.5,
      ring: { color: undefined, width: 2.5 },
      glow: null,
      show: false,
      color: undefined,
      trackWhileParked: false,
    });
  });

  it("defaults trackWhileParked to off when omitted from the config object", () => {
    expect(resolveDot({ radius: 6 }).trackWhileParked).toBe(false);
  });

  it("passes an explicit trackWhileParked through", () => {
    expect(resolveDot({ trackWhileParked: true }).trackWhileParked).toBe(true);
    expect(resolveDot({ trackWhileParked: false }).trackWhileParked).toBe(
      false,
    );
  });
});

// ─── resolveMultiSeriesDot ──────────────────────────────────────────────────────

describe("resolveMultiSeriesDot", () => {
  it("defaults to a haloed, shown dot with pulse", () => {
    expect(resolveMultiSeriesDot(undefined)).toEqual({
      radius: 3.5,
      ring: { color: undefined, width: 2.5 },
      glow: null,
      show: true,
      color: undefined,
      trackWhileParked: false,
      pulse: expect.objectContaining({ maxRadius: expect.any(Number) }),
      valueLine: null,
      valueLabel: true,
    });
  });

  it("applies overrides (flat ring, hidden, color, label off)", () => {
    expect(
      resolveMultiSeriesDot({
        radius: 5,
        ring: false,
        show: false,
        color: "#abcdef",
        valueLabel: false,
      }),
    ).toEqual({
      radius: 5,
      ring: null,
      glow: null,
      show: false,
      color: "#abcdef",
      trackWhileParked: false,
      pulse: expect.objectContaining({ maxRadius: expect.any(Number) }),
      valueLine: null,
      valueLabel: false,
    });
  });

  it("treats `true` as shown defaults with pulse", () => {
    expect(resolveMultiSeriesDot(true)).toEqual(
      resolveMultiSeriesDot(undefined),
    );
  });

  it("treats `false` as a hidden dot (dot={false})", () => {
    const r = resolveMultiSeriesDot(false);
    expect(r.show).toBe(false);
    expect(r.radius).toBe(3.5);
    expect(r.valueLabel).toBe(true);
  });
});

// ─── resolveSelectionDotRing ─────────────────────────────────────────────────

describe("resolveSelectionDotRing", () => {
  it("returns null when disabled", () => {
    expect(resolveSelectionDotRing(false)).toBeNull();
  });

  it("returns defaults for true/undefined (ring on)", () => {
    expect(resolveSelectionDotRing(true)).toEqual({
      color: undefined,
      width: 2,
    });
    expect(resolveSelectionDotRing(undefined)).toEqual({
      color: undefined,
      width: 2,
    });
  });

  it("merges a partial ring config over the defaults", () => {
    expect(resolveSelectionDotRing({ width: 3 })).toEqual({
      color: undefined,
      width: 3,
    });
    expect(resolveSelectionDotRing({ color: "#fbbf24" })).toEqual({
      color: "#fbbf24",
      width: 2,
    });
  });
});

// ─── resolveSelectionDot ─────────────────────────────────────────────────────

describe("resolveSelectionDot", () => {
  it("defaults to the built-in dot for undefined/true (default ON)", () => {
    const expected = {
      size: 4,
      color: undefined,
      ring: { color: undefined, width: 2 },
    };
    expect(resolveSelectionDot(undefined)).toEqual(expected);
    expect(resolveSelectionDot(true)).toEqual(expected);
  });

  it("returns null when disabled (selectionDot={false})", () => {
    expect(resolveSelectionDot(false)).toBeNull();
  });

  it("applies size/color/ring knobs from a config object", () => {
    expect(
      resolveSelectionDot({ size: 6, color: "#abcdef", ring: { width: 3 } }),
    ).toEqual({
      size: 6,
      color: "#abcdef",
      ring: { color: undefined, width: 3 },
      component: undefined,
    });
  });

  it("turns the ring off via ring:false", () => {
    const r = resolveSelectionDot({ ring: false })!;
    expect(r.ring).toBeNull();
    expect(r.size).toBe(4);
  });

  it("carries a custom component through", () => {
    const Custom = () => null;
    const r = resolveSelectionDot({ component: Custom })!;
    expect(r.component).toBe(Custom);
    // size/color/ring still resolved (ignored by the slot when component set)
    expect(r.size).toBe(4);
    expect(r.ring).toEqual({ color: undefined, width: 2 });
  });
});

// ─── resolveMetrics ─────────────────────────────────────────────────────────

describe("resolveMetrics", () => {
  it("returns full defaults for undefined", () => {
    expect(resolveMetrics(undefined)).toEqual({
      badge: BADGE_METRICS_DEFAULTS,
      candle: CANDLE_METRICS_DEFAULTS,
      grid: GRID_METRICS_DEFAULTS,
      motion: MOTION_METRICS_DEFAULTS,
      emptyState: EMPTY_STATE_METRICS_DEFAULTS,
    });
  });

  it("ships the documented default values", () => {
    const m = resolveMetrics(undefined);
    expect(m.badge).toEqual({
      padX: 10,
      padY: 3,
      tailLength: 5,
      marginEdge: 4,
      dotGap: 12,
      tailSpread: 2.5,
    });
    expect(m.candle).toEqual({
      minBodyPx: 1,
      maxBodyPx: 40,
      bodyWidthRatio: 0.8,
      minGapPx: 2,
      bodyRadius: 0,
      wickWidth: 1,
    });
    expect(m.grid).toEqual({ fadeInSpeed: 0.18, fadeOutSpeed: 0.12 });
    expect(m.motion).toEqual({
      badgeColorSpeed: 0.08,
      adaptiveSpeedBoost: 0.12,
    });
    expect(m.emptyState).toEqual({
      labelOpacity: 0.35,
      gapPad: 20,
      gapFadeWidth: 30,
    });
  });

  it("replaces only the keys set within a namespace", () => {
    const m = resolveMetrics({ badge: { padX: 20, tailLength: 9 } });
    expect(m.badge).toEqual({
      padX: 20,
      padY: 3,
      tailLength: 9,
      marginEdge: 4,
      dotGap: 12,
      tailSpread: 2.5,
    });
    // Untouched namespaces keep their defaults.
    expect(m.candle).toEqual(CANDLE_METRICS_DEFAULTS);
    expect(m.motion).toEqual(MOTION_METRICS_DEFAULTS);
  });

  it("merges multiple namespaces independently", () => {
    const m = resolveMetrics({
      candle: { maxBodyPx: 12 },
      grid: { fadeInSpeed: 0.5 },
      motion: { adaptiveSpeedBoost: 0 },
      emptyState: { labelOpacity: 1 },
    });
    expect(m.candle).toEqual({
      minBodyPx: 1,
      maxBodyPx: 12,
      bodyWidthRatio: 0.8,
      minGapPx: 2,
      bodyRadius: 0,
      wickWidth: 1,
    });
    expect(m.grid).toEqual({ fadeInSpeed: 0.5, fadeOutSpeed: 0.12 });
    expect(m.motion).toEqual({ badgeColorSpeed: 0.08, adaptiveSpeedBoost: 0 });
    expect(m.emptyState).toEqual({
      labelOpacity: 1,
      gapPad: 20,
      gapFadeWidth: 30,
    });
    expect(m.badge).toEqual(BADGE_METRICS_DEFAULTS);
  });
});

// ─── resolveThreshold ─────────────────────────────────────────────────────────

describe("resolveThresholdLine", () => {
  it("returns null for undefined / false", () => {
    expect(resolveThresholdLine(undefined)).toBeNull();
    expect(resolveThresholdLine(false)).toBeNull();
  });

  it("returns dashed defaults for true (label on the left)", () => {
    expect(resolveThresholdLine(true)).toEqual({
      label: undefined,
      labelPosition: "left",
      labelAnchor: "last",
      color: undefined,
      labelColor: undefined,
      intervals: [4, 4],
      strokeWidth: 1,
      showValue: false,
    });
  });

  it("merges an object over the defaults (incl. labelPosition)", () => {
    expect(
      resolveThresholdLine({
        label: "Break-even",
        labelPosition: "right",
        labelAnchor: "first",
        color: "#0f0",
        intervals: [6, 3],
        strokeWidth: 2,
        showValue: true,
      }),
    ).toEqual({
      label: "Break-even",
      labelPosition: "right",
      labelAnchor: "first",
      color: "#0f0",
      labelColor: undefined,
      intervals: [6, 3],
      strokeWidth: 2,
      showValue: true,
    });
  });

  it("passes labelColor through", () => {
    expect(resolveThresholdLine({ labelColor: "#123456" })?.labelColor).toBe(
      "#123456",
    );
  });
});

describe("resolveThreshold", () => {
  // resolveThreshold passes `value` through untouched — a sentinel is enough.
  const value = {
    sentinel: true,
  } as unknown as import("react-native-reanimated").SharedValue<number>;

  it("returns null when no threshold is set", () => {
    expect(resolveThreshold(undefined)).toBeNull();
  });

  it("fills defaults (no colors, no fill, no line) for a bare value", () => {
    const r = resolveThreshold({ value });
    expect(r).toEqual({
      value,
      series: null,
      aboveColor: undefined,
      belowColor: undefined,
      fill: false,
      fillOpacity: 0.16,
      includeInRange: false,
      extendToStart: true,
      extendToNow: true,
      line: null,
    });
    // Identity of the SharedValue must be preserved (read on the UI thread).
    expect(r?.value).toBe(value);
  });

  it("passes through above/below colors and fill", () => {
    expect(
      resolveThreshold({
        value,
        aboveColor: "#0f0",
        belowColor: "#f00",
        fill: true,
      }),
    ).toEqual({
      value,
      series: null,
      aboveColor: "#0f0",
      belowColor: "#f00",
      fill: true,
      fillOpacity: 0.16,
      includeInRange: false,
      extendToStart: true,
      extendToNow: true,
      line: null,
    });
  });

  it("returns null when neither value nor series is given", () => {
    expect(resolveThreshold({} as never)).toBeNull();
  });

  it("resolves the fill object form to enabled + custom opacity", () => {
    const r = resolveThreshold({ value, fill: { opacity: 0.3 } });
    expect(r?.fill).toBe(true);
    expect(r?.fillOpacity).toBe(0.3);
  });

  it("passes through series / includeInRange / endpoint extension", () => {
    const series = {
      sentinel: "sv-series",
    } as unknown as import("react-native-reanimated").SharedValue<
      import("../src/types").LiveChartPoint[]
    >;
    const r = resolveThreshold({
      series,
      includeInRange: true,
      extendToStart: false,
      extendToNow: false,
    });
    expect(r?.series).toBe(series);
    expect(r?.value).toBeUndefined();
    expect(r?.includeInRange).toBe(true);
    expect(r?.extendToStart).toBe(false);
    expect(r?.extendToNow).toBe(false);
  });

  it("resolves the line sub-config (true → dashed defaults)", () => {
    const r = resolveThreshold({ value, line: true });
    expect(r?.line).toEqual({
      label: undefined,
      labelPosition: "left",
      labelAnchor: "last",
      color: undefined,
      labelColor: undefined,
      intervals: [4, 4],
      strokeWidth: 1,
      showValue: false,
    });
  });

  it("resolves a configured line + keeps line null when disabled", () => {
    expect(resolveThreshold({ value, line: { label: "VWAP" } })?.line).toEqual({
      label: "VWAP",
      labelPosition: "left",
      labelAnchor: "last",
      color: undefined,
      intervals: [4, 4],
      strokeWidth: 1,
      showValue: false,
    });
    expect(resolveThreshold({ value, line: false })?.line).toBeNull();
  });
});

describe("resolveMarkerCluster", () => {
  it("defaults to anchored with stacking defaults", () => {
    expect(resolveMarkerCluster(undefined)).toEqual({
      mode: "anchored",
      direction: "horizontal",
      overlap: 0.75,
      gap: 2,
      maxBeforeGroup: 5,
      maxVisible: Number.MAX_SAFE_INTEGER,
      groupBadge: "count",
      showGroupCount: false,
    });
    expect(resolveMarkerCluster("anchored").mode).toBe("anchored");
    expect(resolveMarkerCluster("stacked").direction).toBe("horizontal");
  });

  it("enables stacking when requested", () => {
    expect(resolveMarkerCluster("stacked").mode).toBe("stacked");
  });

  it("passes maxVisible through and defaults it to unbounded", () => {
    expect(resolveMarkerCluster({ maxVisible: 10 }).maxVisible).toBe(10);
    expect(resolveMarkerCluster({}).maxVisible).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("accepts the object form, implying stacked, with tunable overlap/threshold", () => {
    expect(resolveMarkerCluster({ overlap: 0.8, maxBeforeGroup: 3 })).toEqual({
      mode: "stacked",
      direction: "horizontal",
      overlap: 0.8,
      gap: 2,
      maxBeforeGroup: 3,
      maxVisible: Number.MAX_SAFE_INTEGER,
      groupBadge: "count",
      showGroupCount: false,
    });
    // Explicit mode honored; overlap clamped to [0, 0.95].
    expect(resolveMarkerCluster({ mode: "anchored" }).mode).toBe("anchored");
    // Vertical stacking is opt-in via the object form.
    expect(resolveMarkerCluster({ direction: "vertical" }).direction).toBe(
      "vertical",
    );
    expect(resolveMarkerCluster({ overlap: 5 }).overlap).toBe(0.95);
    expect(resolveMarkerCluster({ overlap: -1 }).overlap).toBe(0);
  });

  it("defaults the collapsed-group badge to a count, with marker / showGroupCount opt-in", () => {
    // #165: default collapsed look is the count badge.
    expect(resolveMarkerCluster("stacked").groupBadge).toBe("count");
    expect(resolveMarkerCluster("stacked").showGroupCount).toBe(false);
    // Opt into the representative marker's own glyph + a corner count.
    const cfg = resolveMarkerCluster({
      groupBadge: "marker",
      showGroupCount: true,
    });
    expect(cfg.groupBadge).toBe("marker");
    expect(cfg.showGroupCount).toBe(true);
    // A dedicated group badge (object form) passes through untouched.
    const badge = { icon: "★", pill: true, color: "#a855f7" };
    expect(resolveMarkerCluster({ groupBadge: badge }).groupBadge).toEqual(
      badge,
    );
  });
});

describe("resolvePriceScroll", () => {
  it("is opt-in with after-scale arming and one span of overshoot", () => {
    expect(resolvePriceScroll(undefined)).toBeNull();
    expect(resolvePriceScroll(false)).toBeNull();
    expect(resolvePriceScroll(true)).toEqual({
      activation: "afterScale",
      maxOvershoot: 1,
    });
    expect(resolvePriceScroll({ activation: "always", maxOvershoot: 0 })).toEqual({
      activation: "always",
      maxOvershoot: 0,
    });
  });

  it("falls back to the default overshoot for malformed values", () => {
    for (const maxOvershoot of [-1, NaN, Infinity]) {
      expect(resolvePriceScroll({ maxOvershoot })?.maxOvershoot).toBe(1);
    }
  });
});

describe("resolveResetButton", () => {
  const defaults = {
    placement: "bottom-center",
    showFor: { yScale: true, priceScroll: true, timeScroll: true, zoom: true },
    margin: 12,
    fadeMs: 160,
    icon: "↺",
    size: 36,
    color: undefined,
    iconColor: undefined,
    accessibilityLabel: undefined,
  };

  it("is opt-in and merges showFor per key", () => {
    expect(resolveResetButton(undefined)).toBeNull();
    expect(resolveResetButton(false)).toBeNull();
    expect(resolveResetButton(true)).toEqual(defaults);
    expect(
      resolveResetButton({
        placement: "bottom-right",
        showFor: { zoom: false },
        color: "#000",
        accessibilityLabel: "Reset",
      }),
    ).toEqual({
      ...defaults,
      placement: "bottom-right",
      showFor: { ...defaults.showFor, zoom: false },
      color: "#000",
      accessibilityLabel: "Reset",
    });
  });
});
