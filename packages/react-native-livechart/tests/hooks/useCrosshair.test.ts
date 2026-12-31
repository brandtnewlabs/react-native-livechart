import { type SkFont } from "@shopify/react-native-skia";
import { act, renderHook } from "@testing-library/react-native";
import { Platform } from "react-native";
import { useAnimatedReaction } from "react-native-reanimated";
import { interpolateAtTime } from "../../src/math/interpolate";
import { resolveTheme } from "../../src/theme";
import type { SingleEngineState } from "../../src/core/useLiveChartEngine";
import type { CandlePoint, Marker } from "../../src/types";
import type { SharedValue } from "react-native-reanimated";
import { withSharedValueAccessors } from "../support/sharedValueMock";
import { resolveScrubAction } from "../../src/core/resolveConfig";
import {
  clampPlotX,
  computeScrubDotY,
  startPlainScrub,
  updatePlainScrub,
} from "../../src/hooks/crosshairShared";
import {
  computeCandleTooltipLayout,
  computeCrosshairOpacity,
  computeLineGapTooltipLayout,
  computeScrubTime,
  computeTooltipLayout,
  computeTooltipLayoutMulti,
  deriveCrosshairTooltipSingle,
  deriveScrubValueSingle,
  HIDDEN_TOOLTIP,
  useCrosshair,
} from "../../src/hooks/useCrosshair";

// Keep gesture state mutable when driving callbacks directly in Jest. The
// native Worklets shim freezes the normal SharedValue doubles on serialization.
jest.mock("react-native-reanimated", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  return {
    ...jest.requireActual("react-native-reanimated"),
    useSharedValue: <T,>(initial: T) => React.useRef({
      value: initial,
      get() { return this.value; },
      set(next: T) { this.value = next; },
    }).current,
    // Re-run the updater on read so gesture writes to scrubPointerX show through
    // the derived scrubX. Keep a writable `.set` for tests that poke the value.
    useDerivedValue: <T,>(updater: () => T) => {
      const sv = {
        _override: undefined as T | undefined,
        get() {
          return this._override !== undefined ? this._override : updater();
        },
        set(next: T) {
          this._override = next;
        },
        get value() {
          return this.get();
        },
        set value(next: T) {
          this.set(next);
        },
      };
      return sv;
    },
    useAnimatedReaction: jest.fn(),
  };
});

jest.mock("react-native-gesture-handler", () => {
  let lastPanCalls: Record<string, unknown[]>;
  let lastTapCalls: Record<string, unknown[]>;
  const makeGesture = (
    capture?: (calls: Record<string, unknown[]>) => void,
  ) => {
    const calls: Record<string, unknown[]> = {};
    capture?.(calls);
    const g: Record<string, unknown> = { config: calls };
    const proxy: typeof g = new Proxy(g, {
      get: (target, key) => {
        if (key in target) return target[key as string];
        return (...args: unknown[]) => {
          calls[String(key)] = args;
          return proxy;
        };
      },
    });
    return proxy;
  };
  return {
    Gesture: {
      Pan: () => makeGesture((calls) => {
        lastPanCalls = calls;
      }),
      Tap: () => makeGesture((calls) => {
        lastTapCalls = calls;
      }),
    },
    __getLastPanCalls: () => lastPanCalls,
    __getLastTapCalls: () => lastTapCalls,
  };
});

type GestureConfig = Record<string, unknown[]>;

function getGestureConfig(gesture: unknown): GestureConfig {
  return (gesture as { config: GestureConfig }).config;
}

function getLastPanCalls() {
  return (
    jest.requireMock("react-native-gesture-handler") as {
      __getLastPanCalls: () => Record<string, unknown[]>;
    }
  ).__getLastPanCalls();
}

function getLastTapCalls() {
  return (
    jest.requireMock("react-native-gesture-handler") as {
      __getLastTapCalls: () => Record<string, unknown[]>;
    }
  ).__getLastTapCalls();
}

const palette = resolveTheme("#3b82f6", "dark");

const font = {
  getSize: () => 12,
  measureText: (s: string) => ({ x: 0, y: 0, width: s.length * 7, height: 12 }),
  getMetrics: () => ({ ascent: -9.6, descent: 2.4, leading: 0 }),
} as unknown as SkFont;

const padding = { top: 12, right: 80, bottom: 28, left: 12 };

const formatValue = (v: number) => v.toFixed(2);
const formatTime = (t: number) =>
  new Date(t * 1000).toISOString().slice(11, 19);

function makeEngine(
  overrides: Partial<Record<keyof SingleEngineState, { value: unknown }>> = {},
): SingleEngineState {
  return withSharedValueAccessors({
    data: { value: [] },
    value: { value: 1 },
    displayValue: { value: 50 },
    displayMin: { value: 0 },
    displayMax: { value: 100 },
    displayWindow: { value: 30 },
    canvasWidth: { value: 400 },
    canvasHeight: { value: 300 },
    timestamp: { value: 1_700_000_030 },
    ...overrides,
  }) as unknown as SingleEngineState;
}

function setScrubbing(crosshair: ReturnType<typeof useCrosshair>, active: boolean) {
  const handlers = getGestureConfig(crosshair.gesture);
  if (active) {
    (handlers.onStart[0] as (event: { x: number; y: number }) => void)({ x: 160, y: 80 });
  } else {
    (handlers.onFinalize[0] as () => void)();
  }
}

// ─── computeScrubTime ────────────────────────────────────────────────────────

describe("computeScrubTime", () => {
  it("returns -1 when scrub is inactive", () => {
    expect(computeScrubTime(false, 50, padding, 400, 1000, 30)).toBe(-1);
  });

  it("maps scrubX at left chart edge to window start", () => {
    expect(
      computeScrubTime(true, padding.left, padding, 400, 1000, 30),
    ).toBeCloseTo(970);
  });

  it("maps scrubX at right chart edge to now", () => {
    expect(
      computeScrubTime(true, 400 - padding.right, padding, 400, 1000, 30),
    ).toBeCloseTo(1000);
  });

  it("maps scrubX at midpoint to half-window time", () => {
    const midX = padding.left + (400 - padding.left - padding.right) / 2;
    expect(computeScrubTime(true, midX, padding, 400, 1000, 30)).toBeCloseTo(
      985,
    );
  });

  it("returns -1 when chartW is zero (canvas not yet laid out)", () => {
    expect(computeScrubTime(true, 50, padding, 0, 1000, 30)).toBe(-1);
  });

  it("handles scrubX before the left edge (extrapolates)", () => {
    const result = computeScrubTime(true, 0, padding, 400, 1000, 30);
    expect(result).toBeLessThan(970);
  });
});

describe("clampPlotX", () => {
  it("clamps to the left and right plot edges", () => {
    expect(clampPlotX(-20, padding.left, 400, padding.right)).toBe(padding.left);
    expect(clampPlotX(390, padding.left, 400, padding.right)).toBe(
      400 - padding.right,
    );
  });

  it("preserves an X inside the plot", () => {
    expect(clampPlotX(100, padding.left, 400, padding.right)).toBe(100);
  });
});

describe("plain scrub gesture bounds", () => {
  const mutable = <T,>(initial: T) => {
    let value = initial;
    return {
      get: () => value,
      set: (next: T) => {
        value = next;
      },
    };
  };

  it("preserves legacy outside coordinates when clamping is disabled", () => {
    const scrubX = mutable(-1);
    const scrubActive = mutable(false);
    const gestureStarted = mutable(false);

    startPlainScrub(
      0,
      padding,
      400,
      false,
      scrubX,
      scrubActive,
      gestureStarted,
    );
    expect(scrubX.get()).toBe(0);
    expect(scrubActive.get()).toBe(true);
    expect(gestureStarted.get()).toBe(true);
  });

  it("clamps an activation outside after its touch-down was accepted", () => {
    const scrubX = mutable(-1);
    const scrubActive = mutable(false);
    const gestureStarted = mutable(false);

    startPlainScrub(
      390,
      padding,
      400,
      true,
      scrubX,
      scrubActive,
      gestureStarted,
    );
    expect(scrubX.get()).toBe(400 - padding.right);
    expect(scrubActive.get()).toBe(true);
    expect(gestureStarted.get()).toBe(true);
  });

  it("clamps a scrub started inside to both plot edges", () => {
    const scrubX = mutable(-1);
    const scrubActive = mutable(false);
    const gestureStarted = mutable(false);

    startPlainScrub(
      100,
      padding,
      400,
      true,
      scrubX,
      scrubActive,
      gestureStarted,
    );
    updatePlainScrub(-20, padding, 400, true, scrubX, scrubActive);
    expect(scrubX.get()).toBe(padding.left);

    updatePlainScrub(390, padding, 400, true, scrubX, scrubActive);
    expect(scrubX.get()).toBe(400 - padding.right);
  });
});

// ─── computeCrosshairOpacity ─────────────────────────────────────────────────

describe("computeCrosshairOpacity", () => {
  const canvasWidth = 400;
  const paddingRight = 80;
  const dotX = canvasWidth - paddingRight;

  it("returns 0 when scrub is inactive", () => {
    expect(computeCrosshairOpacity(false, 200, canvasWidth, paddingRight)).toBe(
      0,
    );
  });

  it("returns 1 when scrubX is well left of the live dot", () => {
    expect(computeCrosshairOpacity(true, 200, canvasWidth, paddingRight)).toBe(
      1,
    );
  });

  it("returns 0 when scrubX is exactly at the live dot", () => {
    expect(computeCrosshairOpacity(true, dotX, canvasWidth, paddingRight)).toBe(
      0,
    );
  });

  it("returns 0 when scrubX is past the live dot", () => {
    expect(
      computeCrosshairOpacity(true, dotX + 10, canvasWidth, paddingRight),
    ).toBe(0);
  });

  it("fades linearly at the midpoint of the fade zone", () => {
    expect(
      computeCrosshairOpacity(true, dotX - 2, canvasWidth, paddingRight),
    ).toBeCloseTo(0.5);
  });

  it("returns 1 at exactly one fade-zone width from the dot", () => {
    expect(
      computeCrosshairOpacity(true, dotX - 4, canvasWidth, paddingRight),
    ).toBeCloseTo(1);
  });

  it("supports a custom fade distance", () => {
    expect(
      computeCrosshairOpacity(true, dotX - 2, canvasWidth, paddingRight, 8),
    ).toBeCloseTo(0.25);
  });

  it("removes the ramp when the fade distance is zero", () => {
    expect(
      computeCrosshairOpacity(true, dotX - 1, canvasWidth, paddingRight, 0),
    ).toBe(1);
    expect(
      computeCrosshairOpacity(true, dotX, canvasWidth, paddingRight, 0),
    ).toBe(0);
  });
});

// ─── computeScrubDotY ────────────────────────────────────────────────────────

describe("computeScrubDotY", () => {
  // canvasHeight 300, padTop 12, padBottom 28 → chartH 260.
  const canvasHeight = 300;
  const padTop = 12;
  const padBottom = 28;

  it("returns -1 (sentinel) when value is null", () => {
    expect(
      computeScrubDotY(null, 0, 100, canvasHeight, padTop, padBottom),
    ).toBe(-1);
  });

  it("returns -1 when the canvas is not yet laid out (chartH <= 0)", () => {
    expect(computeScrubDotY(50, 0, 100, 0, padTop, padBottom)).toBe(-1);
  });

  it("pins the dot to the vertical center for a degenerate (zero) range", () => {
    // chartH 260 → center at padTop + 130 = 142.
    expect(computeScrubDotY(50, 50, 50, canvasHeight, padTop, padBottom)).toBe(
      142,
    );
  });

  it("maps the top of the range to padTop", () => {
    expect(
      computeScrubDotY(100, 0, 100, canvasHeight, padTop, padBottom),
    ).toBeCloseTo(padTop);
  });

  it("maps the bottom of the range to the plot's bottom edge", () => {
    // padTop + chartH = 12 + 260 = 272 = canvasHeight - padBottom.
    expect(
      computeScrubDotY(0, 0, 100, canvasHeight, padTop, padBottom),
    ).toBeCloseTo(272);
  });

  it("maps a mid value to the mid pixel", () => {
    expect(
      computeScrubDotY(50, 0, 100, canvasHeight, padTop, padBottom),
    ).toBeCloseTo(142);
  });
});

// ─── computeTooltipLayout ────────────────────────────────────────────────────

describe("computeTooltipLayout", () => {
  it("returns HIDDEN_TOOLTIP when inactive", () => {
    const layout = computeTooltipLayout(
      false,
      50,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.x).toBeLessThan(0);
    expect(layout.valueStr).toBe("");
  });

  it("returns HIDDEN_TOOLTIP when scrubValue is null", () => {
    const layout = computeTooltipLayout(
      true,
      50,
      null,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.x).toBeLessThan(0);
  });

  it("includes formatted value and time strings", () => {
    const layout = computeTooltipLayout(
      true,
      50,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.valueStr).toBe("42.00");
    expect(layout.timeStr.length).toBeGreaterThan(0);
  });

  it("sizes text using measured widths", () => {
    const layout = computeTooltipLayout(
      true,
      50,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8, // monospace advance
    );
    // timeStr "HH:MM:SS" (8 chars) is the widest line; the mock font is 7px/char.
    expect(layout.timeStr.length).toBe(8);
    expect(layout.w).toBe(8 * 7 + 16);
  });

  it("places tooltip to the right of crosshair when space is available", () => {
    const layout = computeTooltipLayout(
      true,
      50,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.x).toBeGreaterThan(50);
  });

  it("flips tooltip left when crosshair is near the right edge", () => {
    const layout = computeTooltipLayout(
      true,
      340,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.x).toBeLessThan(340);
  });

  it("pill height spans two text lines with padding", () => {
    const layout = computeTooltipLayout(
      true,
      50,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.h).toBeGreaterThan(0);
    expect(layout.line2Y).toBeGreaterThan(layout.line1Y);
  });

  it("centers value text horizontally within the pill", () => {
    const layout = computeTooltipLayout(
      true,
      50,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.valueTextX).toBeGreaterThanOrEqual(layout.x);
    expect(layout.valueTextX).toBeLessThan(layout.x + layout.w);
  });

  it("placement 'top' centers the pill over the scrub line and pins it to the top", () => {
    const layout = computeTooltipLayout(
      true,
      200,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8, // mono advance → deterministic width
      "top",
    );
    // Centered horizontally over scrubX (200), pinned to padding.top + 8 = 20.
    expect(layout.x + layout.w / 2).toBeCloseTo(200);
    expect(layout.y).toBe(padding.top + 8);
  });

  it("placement 'bottom' pins the pill to the plot's bottom", () => {
    const canvasHeight = 300;
    const layout = computeTooltipLayout(
      true,
      200,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "bottom",
      true,
      true,
      canvasHeight,
    );
    // Bottom edge sits canvasHeight - padding.bottom - 8 from the top.
    expect(layout.y + layout.h).toBe(canvasHeight - padding.bottom - 8);
  });

  it("honors a custom margin for the pinned edge gap", () => {
    const top = computeTooltipLayout(
      true,
      200,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "top",
      true,
      true,
      300,
      24, // margin
    );
    expect(top.y).toBe(padding.top + 24);

    const bottom = computeTooltipLayout(
      true,
      200,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "bottom",
      true,
      true,
      300,
      24,
    );
    expect(bottom.y + bottom.h).toBe(300 - padding.bottom - 24);
  });

  it("placement 'top'/'bottom' clamps the centered pill into the plot at the edges", () => {
    const left = computeTooltipLayout(
      true,
      0,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "top",
    );
    expect(left.x).toBeGreaterThanOrEqual(padding.left + 4);

    const right = computeTooltipLayout(
      true,
      400,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "bottom",
      true,
      true,
      300,
    );
    expect(right.x + right.w).toBeLessThanOrEqual(400 - padding.right - 4);
  });

  it("placement 'point' floats the pill just above the scrub dot", () => {
    const layout = computeTooltipLayout(
      true,
      200,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8, // mono advance → deterministic width
      "point",
      true,
      true,
      300, // canvasHeight
      8, // margin
      150, // scrubDotY
    );
    // Centered horizontally over scrubX (200)…
    expect(layout.x + layout.w / 2).toBeCloseTo(200);
    // …with the pill bottom sitting `margin` above the dot (room above → no flip).
    expect(layout.y + layout.h).toBe(150 - 8);
  });

  it("placement 'point' flips below the dot when there's no room above", () => {
    const layout = computeTooltipLayout(
      true,
      200,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "point",
      true,
      true,
      300,
      8,
      20, // scrubDotY near the top → the pill won't fit above it
    );
    // Top edge sits `margin` below the dot.
    expect(layout.y).toBe(20 + 8);
  });

  it("placement 'point' clamps the pill into the plot near the bottom edge", () => {
    const layout = computeTooltipLayout(
      true,
      200,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "point",
      true,
      true,
      300,
      8,
      295, // scrubDotY near the bottom edge
    );
    // Clamped so the pill bottom never crosses the plot's bottom inset.
    expect(layout.y + layout.h).toBe(300 - padding.bottom - 4);
  });

  it("placement 'point' falls back to a top pin when the dot Y is unknown (-1)", () => {
    const layout = computeTooltipLayout(
      true,
      200,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "point",
      true,
      true,
      300,
      8,
      -1, // no dot (canvas not laid out / degenerate range)
    );
    expect(layout.y).toBe(padding.top + 8);
  });

  it("drops the value row when showValue is false (date-only, single-row height)", () => {
    const layout = computeTooltipLayout(
      true,
      50,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "side",
      false, // showValue
      true, // showTime
    );
    // Single row: height = PAD_Y*2 + lineH = 12 + 12 = 24; sized by the time row.
    expect(layout.h).toBe(24);
    expect(layout.w).toBe(layout.timeStr.length * 7 + 16);
  });

  it("centers a date-only row using its measured text width", () => {
    const dateFont = {
      ...font,
      measureText: (s: string) => ({
        x: 0,
        y: 0,
        // Deliberately make punctuation narrower than the digit advance.
        width: s.length * 7 - (s.match(/:/g)?.length ?? 0) * 2,
        height: 12,
      }),
    } as unknown as SkFont;
    const layout = computeTooltipLayout(
      true,
      200,
      42,
      985,
      padding,
      400,
      formatValue,
      () => "06:39:29",
      dateFont,
      7,
      "bottom",
      false,
      true,
      300,
      8,
    );
    const textW = dateFont.measureText(layout.timeStr).width;

    expect(layout.w).toBe(textW + 16);
    expect(layout.x + layout.w / 2).toBeCloseTo(200);
    expect(layout.timeTextX + textW / 2).toBeCloseTo(200);
  });

  it("drops the time row when showTime is false (single row sized by value)", () => {
    const layout = computeTooltipLayout(
      true,
      50,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "side",
      true,
      false, // showTime
    );
    expect(layout.h).toBe(24);
    expect(layout.w).toBe(layout.valueStr.length * 7 + 16);
  });

  it("centers both value and time rows using their measured widths", () => {
    const mixedFont = {
      ...font,
      measureText: (s: string) => ({
        x: 0,
        y: 0,
        width: s.length * 7 - (s.match(/:/g)?.length ?? 0) * 2,
        height: 12,
      }),
    } as unknown as SkFont;
    const layout = computeTooltipLayout(
      true,
      200,
      42,
      985,
      padding,
      400,
      formatValue,
      () => "06:39:29",
      mixedFont,
      7,
    );
    const valueW = mixedFont.measureText(layout.valueStr).width;
    const timeW = mixedFont.measureText(layout.timeStr).width;
    const pillCenter = layout.x + layout.w / 2;

    expect(layout.w).toBe(Math.max(valueW, timeW) + 16);
    expect(layout.valueTextX + valueW / 2).toBeCloseTo(pillCenter);
    expect(layout.timeTextX + timeW / 2).toBeCloseTo(pillCenter);
  });

  it("falls back to the time row when both content rows are off", () => {
    const layout = computeTooltipLayout(
      true,
      50,
      42,
      985,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      8,
      "side",
      false,
      false,
    );
    expect(layout.h).toBe(24);
    expect(layout.w).toBe(layout.timeStr.length * 7 + 16);
  });
});

describe("computeTooltipLayoutMulti", () => {
  it("returns hidden when inactive", () => {
    const layout = computeTooltipLayoutMulti(
      false,
      50,
      [{ text: "a", dim: true }],
      padding,
      400,
      font,
    );
    expect(layout.x).toBeLessThan(0);
  });

  it("sizes rows using measured text widths", () => {
    const layout = computeTooltipLayoutMulti(
      true,
      50,
      [
        { text: "abc", dim: false },
        { text: "abcde", dim: true }, // widest, 5 chars
      ],
      padding,
      400,
      font,
      8, // monospace advance
    );
    // widest row is 5 chars at 7px each; pill = 5*7 + 2*PAD_X(8)
    expect(layout.w).toBe(5 * 7 + 16);
  });

  it("builds stackedLines for each row", () => {
    const layout = computeTooltipLayoutMulti(
      true,
      50,
      [
        { text: "time", dim: true },
        { text: "A: 1", dim: false },
      ],
      padding,
      400,
      font,
    );
    expect(layout.stackedLines?.length).toBe(2);
    expect(layout.stackedLines?.[0].dim).toBe(true);
  });

  it("returns hidden when active but no lines", () => {
    const layout = computeTooltipLayoutMulti(true, 50, [], padding, 400, font);
    expect(layout.x).toBeLessThan(0);
  });

  it("flips pill left when scrubX is near the right chart edge", () => {
    const layout = computeTooltipLayoutMulti(
      true,
      340,
      [{ text: "wide label text", dim: false }],
      padding,
      400,
      font,
    );
    expect(layout.x).toBeLessThan(340);
  });
});

describe("deriveScrubValueSingle", () => {
  it("returns null when inactive or time invalid", () => {
    expect(deriveScrubValueSingle(false, 100, [])).toBeNull();
    expect(deriveScrubValueSingle(true, -1, [])).toBeNull();
  });

  it("interpolates from single-series data", () => {
    const data = [
      { time: 970, value: 10 },
      { time: 1000, value: 30 },
    ];
    expect(deriveScrubValueSingle(true, 985, data)).toBeCloseTo(20);
  });
});

describe("deriveCrosshairTooltipSingle", () => {
  it("uses computeTooltipLayout for value + time rows", () => {
    const layout = deriveCrosshairTooltipSingle(
      true,
      50,
      985,
      42,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.valueStr).toBe("42.00");
  });
});

// ─── scrubValue integration via interpolateAtTime ────────────────────────────

describe("scrubValue interpolation", () => {
  it("interpolates value at scrub time from data", () => {
    const data = [
      { time: 970, value: 10 },
      { time: 985, value: 20 },
      { time: 1000, value: 30 },
    ];
    const time = computeScrubTime(
      true,
      padding.left + (400 - padding.left - padding.right) / 2,
      padding,
      400,
      1000,
      30,
    );
    expect(time).toBeCloseTo(985);
    expect(interpolateAtTime(data, time)).toBeCloseTo(20);
  });

  it("clamps to first value when time is before data range", () => {
    const data = [
      { time: 990, value: 5 },
      { time: 1000, value: 10 },
    ];
    expect(interpolateAtTime(data, 970)).toBe(5);
  });

  it("clamps to last value when time is after data range", () => {
    const data = [
      { time: 970, value: 5 },
      { time: 990, value: 10 },
    ];
    expect(interpolateAtTime(data, 1000)).toBe(10);
  });
});

// ─── useCrosshair smoke test ─────────────────────────────────────────────────

describe("useCrosshair (hook)", () => {
  it("initialises with inactive state", async () => {
    const engine = makeEngine();
    const { result } = await renderHook(() =>
      useCrosshair(
        engine,
        padding,
        palette,
        formatValue,
        formatTime,
        font,
        false,
      ),
    );
    expect(result.current.scrubActive.value).toBe(false);
    expect(result.current.scrubX.value).toBe(-1);
    expect(result.current.scrubTime.value).toBe(-1);
    expect(result.current.crosshairOpacity.value).toBe(0);
    expect(result.current.scrubValue.value).toBeNull();
    expect(result.current.tooltipLayout.value.x).toBeLessThan(0);
    // The candle SharedValue is exposed (null in line mode) for a custom tooltip.
    expect(result.current.scrubCandle?.value).toBeNull();
  });

  it("exposes a gesture object", async () => {
    const engine = makeEngine();
    const { result } = await renderHook(() =>
      useCrosshair(engine, padding, palette, formatValue, formatTime, font, true),
    );
    expect(result.current.gesture).toBeDefined();
  });

  it("accepts onScrub and still initialises (sync reaction path)", async () => {
    const onScrub = jest.fn();
    const engine = makeEngine();
    const { result } = await renderHook(() =>
      useCrosshair(
        engine,
        padding,
        palette,
        formatValue,
        formatTime,
        font,
        true,
        onScrub,
      ),
    );
    expect(result.current.gesture).toBeDefined();
    expect(result.current.scrubActive.value).toBe(false);
  });

  it("accepts onGestureStart/onGestureEnd and still returns a gesture", async () => {
    const onGestureStart = jest.fn();
    const onGestureEnd = jest.fn();
    const engine = makeEngine();
    const { result } = await renderHook(() =>
      useCrosshair(
        engine,
        padding,
        palette,
        formatValue,
        formatTime,
        font,
        true,
        undefined, // onScrub
        undefined, // candleOpts
        0, // panGestureDelay
        onGestureStart,
        onGestureEnd,
      ),
    );
    expect(result.current.gesture).toBeDefined();
    expect(result.current.scrubActive.value).toBe(false);
    // Callbacks fire only from the UI-thread gesture worklets (istanbul-ignored),
    // so nothing is invoked at render time.
    expect(onGestureStart).not.toHaveBeenCalled();
    expect(onGestureEnd).not.toHaveBeenCalled();
  });

  it.each(["ios", "android"] as const)(
    "waits for horizontal intent and yields vertical drags on %s",
    async (platform) => {
      const prev = Platform.OS;
      Object.defineProperty(Platform, "OS", {
        configurable: true,
        value: platform,
      });
      const engine = makeEngine();
      const { result } = await renderHook(() =>
        useCrosshair(
          engine,
          padding,
          palette,
          formatValue,
          formatTime,
          font,
          true,
        ),
      );
      const config = getGestureConfig(result.current.gesture);
      expect(config.minDistance).toBeUndefined();
      expect(config.activateAfterLongPress).toBeUndefined();
      expect(config.activeOffsetX).toEqual([[-20, 20]]);
      expect(config.failOffsetY).toEqual([[-10, 10]]);
      Object.defineProperty(Platform, "OS", {
        configurable: true,
        value: prev,
      });
    },
  );

  it("combines horizontal plot and bottom-band recognition bounds", async () => {
    const engine = makeEngine();
    await renderHook(() =>
      useCrosshair(
        engine,
        padding,
        palette,
        formatValue,
        formatTime,
        font,
        true,
        undefined,
        undefined,
        0,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        "side",
        true,
        true,
        8,
        24,
        undefined,
        true,
      ),
    );

    expect(getLastPanCalls().hitSlop?.[0]).toEqual({
      left: -padding.left,
      right: -padding.right,
      bottom: -24,
    });
  });

  it("only configures a long-press modifier for a positive delay", async () => {
    const engine = makeEngine();
    const { result } = await renderHook(() =>
      useCrosshair(
        engine,
        padding,
        palette,
        formatValue,
        formatTime,
        font,
        true,
        undefined,
        undefined,
        250,
      ),
    );
    const config = getGestureConfig(result.current.gesture);
    expect(config.activateAfterLongPress).toEqual([250]);
    expect(config.minDistance).toBeUndefined();
    expect(config.activeOffsetX).toEqual([[-20, 20]]);
    expect(config.failOffsetY).toEqual([[-10, 10]]);
  });

  it.each([
    { down: { x: 100, y: 100 }, active: { x: 70, y: 100 }, scrubs: true },
    { down: { x: 40, y: 130 }, active: { x: 70, y: 100 }, scrubs: true },
    { down: { x: 40, y: 100 }, active: { x: 100, y: 100 }, scrubs: false },
  ])("arbitrates overlays at touch-down ($down → $active)", async ({ down, active, scrubs }) => {
    const deferTapHit = jest.fn(
      (x: number, y: number) => x >= 10 && x <= 90 && Math.abs(y - 100) <= 14,
    );
    const { result } = await renderHook(() =>
      useCrosshair(
        makeEngine(),
        padding,
        palette,
        formatValue,
        formatTime,
        font,
        true,
        undefined,
        undefined,
        0,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        deferTapHit,
      ),
    );
    const config = getGestureConfig(result.current.gesture);
    const touchDown = config.onTouchesDown[0] as (e: unknown) => void;
    const start = config.onStart[0] as (e: unknown) => void;
    touchDown({ changedTouches: [down], allTouches: [down], numberOfTouches: 1 });
    start(active);
    expect(result.current.scrubActive.get()).toBe(scrubs);
    expect(deferTapHit).toHaveBeenLastCalledWith(down.x, down.y);
  });

  it("does not build a tap gesture or lock state without scrubAction", async () => {
    const engine = makeEngine();
    const { result } = await renderHook(() =>
      useCrosshair(
        engine,
        padding,
        palette,
        formatValue,
        formatTime,
        font,
        true,
      ),
    );
    // Lock SharedValues are still created (hooks are unconditional)...
    expect(result.current.lockActive?.value).toBe(false);
    expect(result.current.lockX?.value).toBe(-1);
    expect(result.current.lockY?.value).toBe(-1);
    // ...but no tap gesture is constructed in the plain-scrub path.
    expect(result.current.tapGesture).toBeUndefined();
  });

  it("initialises lock state + a tap gesture in scrub-action mode", async () => {
    const onScrubAction = jest.fn();
    const engine = makeEngine();
    const { result } = await renderHook(() =>
      useCrosshair(
        engine,
        padding,
        palette,
        formatValue,
        formatTime,
        font,
        true,
        undefined, // onScrub
        undefined, // candleOpts
        0, // panGestureDelay
        undefined, // onGestureStart
        undefined, // onGestureEnd
        resolveScrubAction(true),
        onScrubAction,
      ),
    );
    expect(result.current.lockActive?.value).toBe(false);
    expect(result.current.lockX?.value).toBe(-1);
    expect(result.current.lockY?.value).toBe(-1);
    expect(result.current.lockPrice?.value).toBeNull();
    expect(result.current.actionBadge?.value.visible).toBe(false);
    expect(result.current.tapGesture).toBeDefined();
    const config = getGestureConfig(result.current.gesture);
    expect(config.activateAfterLongPress).toEqual([200]);
    expect(config.minDistance).toEqual([0]);
    expect(config.activeOffsetX).toBeUndefined();
    expect(config.failOffsetY).toBeUndefined();
    // The callback fires only from the UI-thread tap worklet (istanbul-ignored).
    expect(onScrubAction).not.toHaveBeenCalled();
  });

  it("hit-tests both halves of the action badge only while visible and locked", async () => {
    const engine = makeEngine();
    const { result } = await renderHook(() =>
      useCrosshair(
        engine, padding, palette, formatValue, formatTime, font, true,
        undefined, undefined, 0, undefined, undefined, resolveScrubAction(true),
      ),
    );
    const { actionBadge, lockActive, hitTestActionBadge } = result.current;
    const badge = { ...actionBadge!.get(), visible: true, x: 298, y: 178, w: 100, h: 18 };
    actionBadge!.set(badge);
    expect(hitTestActionBadge(307, 187)).toBe(false);
    lockActive!.set(true);
    expect(hitTestActionBadge(307, 187)).toBe(true);
    expect(hitTestActionBadge(358, 187)).toBe(true);
    expect(hitTestActionBadge(358, 140)).toBe(false);
    actionBadge!.set({ ...badge, visible: false });
    expect(hitTestActionBadge(358, 187)).toBe(false);
  });

  it("keeps action Pan and Tap gutter-accessible while excluding the bottom band", async () => {
    const engine = makeEngine();
    await renderHook(() =>
      useCrosshair(
        engine,
        padding,
        palette,
        formatValue,
        formatTime,
        font,
        true,
        undefined,
        undefined,
        0,
        undefined,
        undefined,
        resolveScrubAction(true),
        undefined,
        undefined,
        undefined,
        "side",
        true,
        true,
        8,
        24,
        undefined,
        true,
      ),
    );

    expect(getLastPanCalls().hitSlop?.[0]).toEqual({ bottom: -24 });
    expect(getLastTapCalls().hitSlop?.[0]).toEqual({ bottom: -24 });
  });
});

describe("memoized crosshair callbacks", () => {
  it("tracks finger height inside the plot and clears it on release for free scrubbing", async () => {
    const { result } = await renderHook(() =>
      useCrosshair(makeEngine(), padding, palette, formatValue, formatTime, font, true,
        undefined, { mode: "line", freeCrosshair: true }),
    );
    const state = result.current;
    setScrubbing(state, true);
    expect(state.freeY?.get()).toBe(80);
    const update = getGestureConfig(state.gesture).onUpdate[0] as
      (event: { x: number; y: number }) => void;
    update({ x: 160, y: -20 });
    expect(state.freeY?.get()).toBe(padding.top);
    update({ x: 160, y: 400 });
    expect(state.freeY?.get()).toBe(300 - padding.bottom);
    setScrubbing(state, false);
    expect(state.freeY?.get()).toBe(-1);
  });

  it("ignores native scrub events while the price axis owns the touch", async () => {
    const blocked = withSharedValueAccessors({ value: { value: true } }).value as unknown as SharedValue<boolean>;
    const { result } = await renderHook(() => useCrosshair(
      makeEngine(), padding, palette, formatValue, formatTime, font, true,
      undefined, undefined, 0, undefined, undefined, undefined, undefined,
      undefined, undefined, "side", true, true, 8, 0, undefined, false, false,
      undefined, undefined, blocked,
    ));
    const handlers = getGestureConfig(result.current.gesture);
    const start = handlers.onStart[0] as (event: { x: number; y: number }) => void;
    const update = handlers.onUpdate[0] as (event: { x: number; y: number }) => void;
    start({ x: 100, y: 80 });
    expect(result.current.scrubActive.get()).toBe(false);
    blocked.set(false);
    start({ x: 100, y: 80 });
    expect(result.current.scrubActive.get()).toBe(true);
    const x = result.current.scrubX.get();
    blocked.set(true);
    update({ x: 140, y: 80 });
    expect(result.current.scrubX.get()).toBe(x);
  });

  it("uses current lifecycle callbacks without replacing the pan", async () => {
    const engine = makeEngine();
    const oldStart = jest.fn();
    const oldEnd = jest.fn();
    const newStart = jest.fn();
    const newEnd = jest.fn();
    const onScrub = jest.fn();
    const { result, rerender } = await renderHook(
      ({ start, end }: { start: () => void; end: () => void }) => useCrosshair(
        engine, padding, palette, formatValue, formatTime, font, true,
        onScrub, undefined, 0, start, end,
      ),
      { initialProps: { start: oldStart, end: oldEnd } },
    );
    const gesture = result.current.gesture;
    const handlers = getGestureConfig(gesture);
    await rerender({ start: newStart, end: newEnd });
    expect(result.current.gesture).toBe(gesture);
    await act(async () => {
      (handlers.onStart[0] as (event: { x: number; y: number }) => void)({ x: 100, y: 80 });
      (handlers.onFinalize[0] as () => void)();
      await Promise.resolve();
    });
    expect(newStart).toHaveBeenCalledTimes(1);
    expect(newEnd).toHaveBeenCalledTimes(1);
    expect(oldStart).not.toHaveBeenCalled();
    expect(oldEnd).not.toHaveBeenCalled();
    expect(onScrub).toHaveBeenLastCalledWith(null);
  });
});

describe("buffered line scrub", () => {
  async function setup(clampToLatest = true, empty = false) {
    jest.mocked(useAnimatedReaction).mockClear();
    const engine = makeEngine({
      data: { value: empty ? [] : [
        { time: 1_700_000_000, value: 10 },
        { time: 1_700_000_015, value: 50 },
      ] },
    });
    const onScrub = jest.fn();
    const onGestureEnd = jest.fn();
    const { result } = await renderHook(() => useCrosshair(
      engine, padding, palette, formatValue, formatTime, font, true,
      onScrub, undefined, 0, undefined, onGestureEnd, undefined, undefined,
      undefined, undefined, "side", true, true, 8, 0, undefined, true, false,
      undefined, undefined, undefined, clampToLatest,
    ));
    const calls = jest.mocked(useAnimatedReaction).mock.calls;
    const [prepareSnapshot, publishSnapshot] = calls[0];
    const [prepareCallback, publishCallback] = calls[calls.length - 2];
    let previous: unknown = null;
    const step = async () => {
      await act(async () => {
        publishSnapshot(prepareSnapshot(), null);
        const next = prepareCallback();
        publishCallback(next, previous);
        previous = next;
      });
    };
    const crosshair = result.current;
    const handlers = getGestureConfig(crosshair.gesture);
    const start = () => (handlers.onStart[0] as (event: { x: number; y: number }) => void)(
      { x: 400 - padding.right, y: 80 },
    );
    return { engine, crosshair, onScrub, onGestureEnd, step, start };
  }

  it("clamps a held pointer to newly recorded points without another gesture update", async () => {
    const view = await setup();
    view.start();
    await view.step();
    expect(view.onScrub).toHaveBeenLastCalledWith(expect.objectContaining({
      time: 1_700_000_015, value: 50,
    }));
    view.engine.data.set([...view.engine.data.get(), { time: 1_700_000_020, value: 60 }]);
    await view.step();
    expect(view.onScrub).toHaveBeenLastCalledWith(expect.objectContaining({
      time: 1_700_000_020, value: 60,
    }));
  });

  it("clears an off-screen selection and resumes the same gesture when it re-enters", async () => {
    const view = await setup();
    view.start();
    await view.step();
    // The last point is one second left of the visible window: its projected X
    // would otherwise lie in the left gutter despite clampToPlot being enabled.
    view.engine.timestamp.set(1_700_000_046);
    await view.step();
    await view.step();
    expect(view.crosshair.scrubX.get()).toBe(-1);
    expect(view.crosshair.scrubActive.get()).toBe(false);
    expect(view.crosshair.scrubTime.get()).toBe(-1);
    expect(view.crosshair.scrubValue.get()).toBeNull();
    expect(view.crosshair.scrubDotY.get()).toBe(-1);
    expect(view.crosshair.crosshairOpacity.get()).toBe(0);
    expect(view.crosshair.tooltipLayout.get()).toBe(HIDDEN_TOOLTIP);
    expect(view.onScrub.mock.calls.map(([point]) => point === null)).toEqual([false, true]);
    expect(view.onGestureEnd).not.toHaveBeenCalled();

    view.engine.timestamp.set(1_700_000_030);
    await view.step();
    expect(view.crosshair.scrubActive.get()).toBe(true);
    expect(view.onScrub).toHaveBeenLastCalledWith(expect.objectContaining({
      time: 1_700_000_015, value: 50,
    }));
    await act(async () => { setScrubbing(view.crosshair, false); });
    expect(view.onGestureEnd).toHaveBeenCalledTimes(1);
  });

  it("keeps a recorded point selectable at the exact left plot edge", async () => {
    const view = await setup();
    view.start();
    view.engine.timestamp.set(1_700_000_045);
    await view.step();
    expect(view.crosshair.scrubX.get()).toBe(padding.left);
    expect(view.crosshair.scrubActive.get()).toBe(true);
    expect(view.onScrub).toHaveBeenLastCalledWith(expect.objectContaining({
      time: 1_700_000_015, value: 50,
    }));
  });

  it("waits for recorded data before exposing a selection", async () => {
    const view = await setup(true, true);
    view.start();
    await view.step();
    expect(view.crosshair.scrubActive.get()).toBe(false);
    expect(view.onScrub).not.toHaveBeenCalled();
    view.engine.data.set([{ time: 1_700_000_015, value: 50 }]);
    await view.step();
    expect(view.crosshair.scrubActive.get()).toBe(true);
    expect(view.onScrub).toHaveBeenLastCalledWith(expect.objectContaining({ value: 50 }));
  });

  it("preserves ordinary line scrubbing at the plot edge", async () => {
    const view = await setup(false);
    view.start();
    await view.step();
    expect(view.crosshair.scrubX.get()).toBe(400 - padding.right);
    expect(view.crosshair.scrubActive.get()).toBe(true);
    expect(view.onScrub).toHaveBeenLastCalledWith(expect.objectContaining({ time: 1_700_000_030 }));
  });
});

describe("latched scrub (scrub.latch)", () => {
  async function setup({
    latch = true,
    buffered = false,
    deferTapHit,
    chart = { mode: "line", freeCrosshair: true },
  }: {
    latch?: boolean;
    buffered?: boolean;
    deferTapHit?: (x: number, y: number) => boolean;
    chart?: Parameters<typeof useCrosshair>[8];
  } = {}) {
    jest.mocked(useAnimatedReaction).mockClear();
    const engine = makeEngine({
      data: { value: [
        { time: 1_700_000_000, value: 10 },
        { time: 1_700_000_030, value: 40 },
      ] },
    });
    const onScrub = jest.fn();
    const onGestureEnd = jest.fn();
    const { result, rerender } = await renderHook(
      ({ enabled, latch }: { enabled: boolean; latch: boolean }) => useCrosshair(
        engine, padding, palette, formatValue, formatTime, font, enabled,
        onScrub, chart, 0, undefined, onGestureEnd, undefined, undefined,
        undefined, deferTapHit, "side", true, true, 8, 0, undefined, false, false,
        undefined, undefined, undefined, buffered, latch,
      ),
      { initialProps: { enabled: true, latch } },
    );
    const calls = jest.mocked(useAnimatedReaction).mock.calls;
    const [prepareSnapshot, publishSnapshot] = calls[0];
    const [prepareCallback, publishCallback] = calls[calls.length - 2];
    let previous: unknown = null;
    const step = async () => {
      await act(async () => {
        publishSnapshot(prepareSnapshot(), null);
        const next = prepareCallback();
        publishCallback(next, previous);
        previous = next;
      });
    };
    const crosshair = result.current;
    const handlers = getGestureConfig(crosshair.gesture);
    const scrubAt = async (x: number) => {
      await act(async () => {
        (handlers.onStart[0] as (event: { x: number; y: number }) => void)({ x, y: 80 });
      });
      await step();
    };
    const lift = async (success = true) => {
      await act(async () => {
        (handlers.onFinalize[0] as (event: object, ok: boolean) => void)({}, success);
      });
      await step();
    };
    const tap = async () => {
      const onEnd = getLastTapCalls().onEnd[0] as (
        event: { x: number; y: number },
        success: boolean,
      ) => void;
      await act(async () => { onEnd({ x: 200, y: 120 }, true); });
      await step();
    };
    return { crosshair, engine, onScrub, onGestureEnd, step, scrubAt, lift, tap, rerender, result };
  }

  it("keeps the crosshair and its selection after the finger lifts", async () => {
    const view = await setup();
    await view.scrubAt(160);
    await view.lift();
    expect(view.crosshair.scrubActive.get()).toBe(true);
    expect(view.crosshair.scrubX.get()).toBeCloseTo(160);
    expect(view.onScrub).not.toHaveBeenCalledWith(null);
    expect(view.onGestureEnd).toHaveBeenCalledTimes(1);
  });

  it("reports no finger on a held crosshair, so it doesn't lock other gestures", async () => {
    const view = await setup();
    await view.scrubAt(160);
    expect(view.crosshair.scrubGestureActive.get()).toBe(true);
    await view.lift();
    expect(view.crosshair.scrubActive.get()).toBe(true);
    expect(view.crosshair.scrubGestureActive.get()).toBe(false);
  });

  it("holds its time, not its pixel, as the chart scrolls on", async () => {
    const view = await setup();
    await view.scrubAt(160);
    await view.lift();
    const heldTime = view.crosshair.scrubTime.get();
    view.engine.timestamp.set(1_700_000_040);
    await view.step();
    expect(view.crosshair.scrubTime.get()).toBeCloseTo(heldTime);
    expect(view.crosshair.scrubX.get()).toBeCloseTo(160 - (10 / 30) * 308);
  });

  it("hides a held time that scrolls out of view and brings it back", async () => {
    const view = await setup();
    await view.scrubAt(160);
    await view.lift();
    view.engine.timestamp.set(1_700_000_070);
    await view.step();
    expect(view.crosshair.scrubX.get()).toBe(-1);
    expect(view.crosshair.scrubActive.get()).toBe(false);
    expect(view.onScrub).toHaveBeenLastCalledWith(null);
    view.engine.timestamp.set(1_700_000_030);
    await view.step();
    expect(view.onScrub).toHaveBeenLastCalledWith(expect.objectContaining({ x: expect.closeTo(160) }));
    expect(view.crosshair.scrubActive.get()).toBe(true);
    expect(view.crosshair.scrubX.get()).toBeCloseTo(160);
  });

  it("clears the held crosshair on a tap", async () => {
    const view = await setup();
    await view.scrubAt(160);
    await view.lift();
    await view.tap();
    expect(view.crosshair.scrubActive.get()).toBe(false);
    expect(view.crosshair.scrubTime.get()).toBe(-1);
    expect(view.onScrub).toHaveBeenLastCalledWith(null);
  });

  it("leaves axis and interactive overlay taps to their own handlers", async () => {
    const view = await setup({ deferTapHit: (x) => x === 200 });
    expect(getLastTapCalls().hitSlop[0]).toEqual({
      left: -12, right: -80, top: -12, bottom: -28,
    });
    await view.scrubAt(160);
    await view.lift();
    await view.tap();
    expect(view.crosshair.scrubActive.get()).toBe(true);
    expect(view.onScrub).not.toHaveBeenCalledWith(null);
  });

  it("preserves both guides when the next pan fails to activate", async () => {
    const view = await setup();
    await view.scrubAt(160);
    await view.lift();
    view.crosshair.cancelLiveScrub();
    await view.lift(false);
    expect(view.crosshair.freeY?.get()).toBe(80);
    expect(view.crosshair.scrubActive.get()).toBe(true);
    expect(view.onGestureEnd).toHaveBeenCalledTimes(1);
  });

  it("does not commit a cancelled scrub or restore a previous selection", async () => {
    const view = await setup();
    await view.scrubAt(160);
    await view.lift();
    await view.scrubAt(220);
    await view.lift(false);
    expect(view.crosshair.scrubActive.get()).toBe(false);
    expect(view.onScrub).toHaveBeenLastCalledWith(null);
    expect(view.onGestureEnd).toHaveBeenCalledTimes(2);
  });

  it.each([
    { enabled: true, latch: false },
    { enabled: false, latch: false },
  ])("clears the external readout when disabled ($enabled, $latch)", async (props) => {
    const view = await setup();
    await view.scrubAt(160);
    await view.lift();
    await view.rerender(props);
    expect(view.onScrub).toHaveBeenLastCalledWith(null);
    await view.rerender({ enabled: true, latch: true });
    expect(view.result.current.scrubActive.get()).toBe(false);
  });

  it("does not turn a missing buffered point into a held time", async () => {
    const view = await setup({ buffered: true });
    view.engine.timestamp.set(1_700_000_070);
    await view.scrubAt(160);
    await view.lift();
    view.engine.timestamp.set(1_700_000_060);
    await view.step();
    expect(view.crosshair.scrubActive.get()).toBe(false);
  });

  it("hides a held point when buffered data retracts past it", async () => {
    const view = await setup({ buffered: true });
    await view.scrubAt(160);
    await view.lift();
    const points = view.engine.data.get();
    view.engine.data.set(points.slice(0, 1));
    await view.step();
    expect(view.crosshair.scrubActive.get()).toBe(false);
    view.engine.data.set(points);
    await view.step();
    expect(view.crosshair.scrubX.get()).toBeCloseTo(160);
  });

  it("keeps reporting updates to the held candle after release", async () => {
    const candle = { time: 1_700_000_010, open: 10, high: 25, low: 5, close: 15 };
    const chart = withSharedValueAccessors({
      candles: { value: [] },
      liveCandle: { value: candle },
    }) as unknown as {
      candles: SharedValue<CandlePoint[]>;
      liveCandle: SharedValue<CandlePoint | null>;
    };
    const view = await setup({ chart: { mode: "candle", candleWidthSecs: 10, ...chart } });
    await view.scrubAt(160);
    await view.lift();
    chart.liveCandle.set({ ...candle, close: 20 });
    view.engine.timestamp.set(1_700_000_035);
    await view.step();
    expect(view.onScrub).toHaveBeenLastCalledWith(expect.objectContaining({
      value: 20, candle: { ...candle, close: 20 },
    }));
  });

  it("ends the scrub on lift and builds no tap gesture when latching is off", async () => {
    const view = await setup({ latch: false });
    await view.scrubAt(160);
    await view.lift();
    expect(view.crosshair.scrubActive.get()).toBe(false);
    expect(view.crosshair.tapGesture).toBeUndefined();
    expect(view.onScrub).toHaveBeenLastCalledWith(null);
  });
});

describe("useCrosshair marker callback payload", () => {
  async function setup(enabled = true) {
    jest.mocked(useAnimatedReaction).mockClear();
    const onScrub = jest.fn();
    const markers = withSharedValueAccessors({ markers: { value: [] } }).markers as unknown as SharedValue<Marker[]>;
    const { result } = await renderHook(() => useCrosshair(
      makeEngine(), padding, palette, formatValue, formatTime, font, true,
      onScrub, undefined, 0, undefined, undefined, undefined, undefined,
      undefined, undefined, "side", true, true, 8, 0, undefined, false, false,
      undefined, enabled ? { markers, radius: 16 } : undefined,
    ));
    const crosshair = result.current;
    setScrubbing(crosshair, true);
    crosshair.scrubTime.set(1_700_000_015);
    crosshair.scrubValue.set(50);
    crosshair.scrubX.set(160);
    const calls = jest.mocked(useAnimatedReaction).mock.calls;
    const [prepare, react] = calls[calls.length - 2];
    let previous: unknown = null;
    const step = async () => {
      const current = prepare();
      await act(async () => { react(current, previous); });
      previous = current;
    };
    return { crosshair, onScrub, step };
  }

  it("reuses marker details between point updates and refreshes them without finger movement", async () => {
    const { crosshair, onScrub, step } = await setup();
    const matches: Marker[] = [{ id: "trade", time: 1_700_000_015, kind: "trade", data: { quantity: 2 } }];
    crosshair.scrubMarkers.set(matches);
    await step();
    expect(onScrub).toHaveBeenLastCalledWith(expect.objectContaining({ markers: matches }));
    const firstMarkers = onScrub.mock.calls[0][0].markers;
    crosshair.scrubX.set(161);
    await step();
    expect(onScrub.mock.calls[1][0].markers).toBe(firstMarkers);
    await step();
    expect(onScrub).toHaveBeenCalledTimes(2);
    crosshair.scrubMarkers.set([{ ...matches[0], data: { quantity: 3 } }]);
    await step();
    expect(onScrub.mock.calls[2][0].markers[0].data).toEqual({ quantity: 3 });
    crosshair.scrubMarkers.set([]);
    await step();
    expect(onScrub).toHaveBeenLastCalledWith(expect.objectContaining({ markers: [] }));
  });

  it("omits the marker property when matching is disabled", async () => {
    const { onScrub, step } = await setup(false);
    await step();
    expect(onScrub.mock.calls[0][0]).not.toHaveProperty("markers");
  });

  it("clears a trade readout once when entering an unpriced gap", async () => {
    const { crosshair, onScrub, step } = await setup();
    await step();
    crosshair.scrubValue.set(null);
    await step();
    await step();
    expect(onScrub.mock.calls.map(([point]) => point === null)).toEqual([false, true]);
    crosshair.scrubValue.set(50);
    await step();
    expect(onScrub.mock.calls[2][0].markers).toEqual([]);
  });
});

// ─── onScrubCandleChange ─────────────────────────────────────────────────────

describe("useCrosshair onScrubCandleChange", () => {
  const first = { time: 1_700_000_000, open: 1, high: 3, low: 0, close: 2 };
  const second = { time: 1_700_000_060, open: 2, high: 4, low: 1, close: 3 };

  // Renders the hook, then drives its candle-change reaction (the last one it
  // registers) by hand: Jest never runs the UI-thread reactions, and the
  // `scheduleOnRN` it calls is a microtask here.
  async function setup(
    mode: "line" | "candle",
    onScrubCandleChange?: (candle: unknown) => void,
  ) {
    jest.mocked(useAnimatedReaction).mockClear();
    const { result, rerender } = await renderHook((props: {
      mode: "line" | "candle";
      onScrubCandleChange?: (candle: unknown) => void;
    }) =>
      useCrosshair(
        makeEngine(),
        padding,
        palette,
        formatValue,
        formatTime,
        font,
        true,
        undefined,
        { mode: props.mode },
        0,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        "side",
        true,
        true,
        8,
        0,
        undefined,
        false,
        false,
        props.onScrubCandleChange,
      ),
      { initialProps: { mode, onScrubCandleChange } },
    );
    let prev: unknown = null;
    const step = async () => {
      const calls = jest.mocked(useAnimatedReaction).mock.calls;
      const [prepare, react] = calls[calls.length - 1];
      const curr = prepare();
      await act(async () => {
        react(curr, prev);
      });
      prev = curr;
      return curr;
    };
    return { crosshair: result.current, step, rerender };
  }

  it("fires once per candle entered and with null when the scrub ends", async () => {
    const onScrubCandleChange = jest.fn();
    const { crosshair, step } = await setup("candle", onScrubCandleChange);
    const scrubCandle = crosshair.scrubCandle!;

    await step();
    expect(onScrubCandleChange).not.toHaveBeenCalled();

    setScrubbing(crosshair, true);
    scrubCandle.set(first);
    await step();
    expect(onScrubCandleChange).toHaveBeenLastCalledWith(first);

    // The forming candle ticking under a still finger is the same candle.
    scrubCandle.set({ ...first, close: 2.5 });
    await step();
    expect(onScrubCandleChange).toHaveBeenCalledTimes(1);

    scrubCandle.set(second);
    await step();
    expect(onScrubCandleChange).toHaveBeenLastCalledWith(second);

    setScrubbing(crosshair, false);
    await step();
    expect(onScrubCandleChange).toHaveBeenLastCalledWith(null);
    expect(onScrubCandleChange).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["in line mode", "line" as const, jest.fn()],
    ["without a callback", "candle" as const, undefined],
  ])("stays idle %s", async (_label, mode, onScrubCandleChange) => {
    const { crosshair, step } = await setup(mode, onScrubCandleChange);
    setScrubbing(crosshair, true);
    crosshair.scrubCandle!.set(first);
    expect(await step()).toBeNull();
    expect(onScrubCandleChange ?? jest.fn()).not.toHaveBeenCalled();
  });

  it("clears the selected candle once when switching to line mode mid-scrub", async () => {
    const callback = jest.fn();
    const { crosshair, step, rerender } = await setup("candle", callback);
    setScrubbing(crosshair, true);
    crosshair.scrubCandle!.set(first);
    await step();

    await rerender({ mode: "line", onScrubCandleChange: callback });
    await step();
    await step();
    expect(callback.mock.calls).toEqual([[first], [null]]);

    await rerender({ mode: "candle", onScrubCandleChange: callback });
    await step();
    expect(callback.mock.calls).toEqual([[first], [null], [first]]);
  });

  it("clears once in a gap and fires again when revisiting the same candle", async () => {
    const callback = jest.fn();
    const { crosshair, step } = await setup("candle", callback);
    setScrubbing(crosshair, true);
    crosshair.scrubCandle!.set(first);
    await step();
    crosshair.scrubCandle!.set(null);
    await step();
    await step();
    crosshair.scrubCandle!.set(first);
    await step();
    setScrubbing(crosshair, false);
    await step();
    expect(callback.mock.calls).toEqual([[first], [null], [first], [null]]);
  });

  it("does not repeat the selected candle when the callback changes", async () => {
    const original = jest.fn();
    const replacement = jest.fn();
    const { crosshair, step, rerender } = await setup("candle", original);
    setScrubbing(crosshair, true);
    crosshair.scrubCandle!.set(first);
    await step();
    await rerender({ mode: "candle", onScrubCandleChange: replacement });
    await step();
    expect(original).toHaveBeenCalledTimes(1);
    expect(replacement).not.toHaveBeenCalled();
    crosshair.scrubCandle!.set(second);
    await step();
    expect(replacement).toHaveBeenCalledWith(second);
  });
});

// ─── computeCandleTooltipLayout ──────────────────────────────────────────────

describe("computeCandleTooltipLayout", () => {
  const candle = { open: 100, high: 120, low: 90, close: 110 };

  it("returns hidden when inactive", () => {
    const layout = computeCandleTooltipLayout(
      false,
      100,
      candle,
      1000,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.x).toBe(-400);
  });

  it("returns hidden when candle is null", () => {
    const layout = computeCandleTooltipLayout(
      true,
      100,
      null,
      1000,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.x).toBe(-400);
  });

  it("builds a semantic gap tooltip without fabricating OHLC", () => {
    const layout = computeCandleTooltipLayout(
      true,
      100,
      null,
      1000,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      0,
      {
        from: 900,
        to: 1100,
        kind: "unavailable",
        label: "Exchange maintenance",
      },
      105,
    );
    expect(layout.stackedLines?.map((line) => line.text)).toEqual([
      "Exchange maintenance",
      `Last ${formatValue(105)}`,
      formatTime(1000),
    ]);
    expect(layout.valueStr).toBe(formatValue(105));
  });

  it("keeps unknown gaps price-free", () => {
    const layout = computeCandleTooltipLayout(
      true,
      100,
      null,
      1000,
      padding,
      400,
      formatValue,
      formatTime,
      font,
      0,
      { from: 900, to: 1100, kind: "unknown" },
      null,
    );
    expect(layout.stackedLines?.map((line) => line.text)).toEqual([
      "Data unavailable",
      formatTime(1000),
    ]);
    expect(layout.valueStr).toBe("");
  });

  it("builds 5 stacked lines: O, H, L, C + time", () => {
    const layout = computeCandleTooltipLayout(
      true,
      100,
      candle,
      1000,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.stackedLines).toBeDefined();
    expect(layout.stackedLines).toHaveLength(5);
  });

  it("shows OHLC values in order", () => {
    const layout = computeCandleTooltipLayout(
      true,
      100,
      candle,
      1000,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    const texts = layout.stackedLines!.map((l) => l.text);
    expect(texts[0]).toContain("O");
    expect(texts[0]).toContain("100.00");
    expect(texts[1]).toContain("H");
    expect(texts[1]).toContain("120.00");
    expect(texts[2]).toContain("L");
    expect(texts[2]).toContain("90.00");
    expect(texts[3]).toContain("C");
    expect(texts[3]).toContain("110.00");
  });

  it("dims only the time row", () => {
    const layout = computeCandleTooltipLayout(
      true,
      100,
      candle,
      1000,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    const dims = layout.stackedLines!.map((l) => l.dim);
    expect(dims).toEqual([false, false, false, false, true]);
  });

  it("uses formatTime for the last row", () => {
    const layout = computeCandleTooltipLayout(
      true,
      100,
      candle,
      1000,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.stackedLines![4].text).toBe(formatTime(1000));
  });

  it("surfaces the close + time as valueStr/timeStr (for a custom tooltip)", () => {
    const layout = computeCandleTooltipLayout(
      true,
      100,
      candle,
      1000,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    // A custom candle `renderTooltip` reads these off the layout (same as line
    // mode); the close is the single "value".
    expect(layout.valueStr).toBe(formatValue(candle.close));
    expect(layout.timeStr).toBe(formatTime(1000));
  });

  it("pill dimensions are positive", () => {
    const layout = computeCandleTooltipLayout(
      true,
      100,
      candle,
      1000,
      padding,
      400,
      formatValue,
      formatTime,
      font,
    );
    expect(layout.w).toBeGreaterThan(0);
    expect(layout.h).toBeGreaterThan(0);
  });
});

describe("computeLineGapTooltipLayout", () => {
  it("uses the configurable semantic label and formatted time", () => {
    const layout = computeLineGapTooltipLayout(
      true,
      100,
      {
        from: 990,
        to: 1_010,
        kind: "unavailable",
        label: "Exchange maintenance",
      },
      1_000,
      padding,
      400,
      formatTime,
      font,
    );
    expect(layout.valueStr).toBe("Exchange maintenance");
    expect(layout.timeStr).toBe(formatTime(1_000));
    expect(layout.w).toBeGreaterThan(0);
  });

  it("is hidden without an active gap", () => {
    expect(
      computeLineGapTooltipLayout(
        true,
        100,
        null,
        1_000,
        padding,
        400,
        formatTime,
        font,
      ),
    ).toBe(HIDDEN_TOOLTIP);
  });
});
