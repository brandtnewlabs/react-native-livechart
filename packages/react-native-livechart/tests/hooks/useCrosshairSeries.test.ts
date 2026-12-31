import { type SkFont } from "@shopify/react-native-skia";
import { renderHook } from "@testing-library/react-native";
import { Platform } from "react-native";
import { useAnimatedReaction, type SharedValue } from "react-native-reanimated";
import { MAX_MULTI_SERIES } from "../../src/constants";
import type { MultiEngineState } from "../../src/core/useLiveChartEngine";
import { resolveScrub } from "../../src/core/resolveConfig";
import type {
  PerSeriesTooltipConfig,
  SeriesConfig,
} from "../../src/types";
import {
  computePerSeriesTooltipLayout,
  deriveScrubValueSeries,
  estimateSeriesBucketSeconds,
  interpolateSeriesAtTime,
  truncateSeriesTooltipLabel,
} from "../../src/hooks/crosshairSeries";
import { useCrosshairSeries } from "../../src/hooks/useCrosshairSeries";
import { withSharedValueAccessors } from "../support/sharedValueMock";

// Drive native gesture callbacks without freezing their state during serialization.
jest.mock("react-native-reanimated", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  return {
    ...jest.requireActual("react-native-reanimated"),
    useSharedValue: <T,>(initial: T) => React.useRef({
      value: initial,
      get() { return this.value; },
      set(next: T) { this.value = next; },
    }).current,
    useDerivedValue: <T,>(derive: () => T) => ({
      get value() { return derive(); },
      get() { return derive(); },
    }),
    useAnimatedReaction: jest.fn(),
  };
});

jest.mock("react-native-gesture-handler", () => {
  let lastPanCalls: Record<string, unknown[]>;
  const makeGesture = () => {
    const calls: Record<string, unknown[]> = {};
    lastPanCalls = calls;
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
    Gesture: { Pan: makeGesture },
    __getLastPanCalls: () => lastPanCalls,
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

const font = {
  getSize: () => 12,
  measureText: (s: string) => ({ x: 0, y: 0, width: s.length * 7, height: 12 }),
  getMetrics: () => ({ ascent: -9.6, descent: 2.4, leading: 0 }),
} as unknown as SkFont;

const padding = { top: 12, right: 80, bottom: 28, left: 12 };

const formatValue = (v: number) => v.toFixed(2);
const formatTime = (t: number) =>
  new Date(t * 1000).toISOString().slice(11, 19);

function tooltipConfig(
  overrides: true | PerSeriesTooltipConfig = true,
) {
  return resolveScrub({ seriesTooltip: overrides })!.seriesTooltip!;
}

function makeEngine(
  overrides: Partial<Record<keyof MultiEngineState, { value: unknown }>> = {},
): MultiEngineState {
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
    series: { value: [] },
    displaySeriesValues: { value: [] },
    seriesOpacities: { value: [] },
    ...overrides,
  }) as unknown as MultiEngineState;
}

describe("deriveScrubValueSeries", () => {
  it("returns null when inactive or time invalid", () => {
    expect(deriveScrubValueSeries(false, 100, [])).toBeNull();
    expect(deriveScrubValueSeries(true, -1, [])).toBeNull();
  });

  it("interpolates primary from visible series", () => {
    const series = [
      {
        id: "a",
        data: [
          { time: 900, value: 1 },
          { time: 1000, value: 3 },
        ],
        value: 3,
        color: "#00f",
      },
    ];
    expect(deriveScrubValueSeries(true, 950, series)).toBeCloseTo(2);
  });
});

describe("computePerSeriesTooltipLayout", () => {
  const visibleSeries = [
    {
      id: "alpha",
      label: "Alpha outcome with a long label",
      data: [
        { time: 900, value: 10 },
        { time: 960, value: 30 },
      ],
      value: 30,
      color: "#2563eb",
    },
    {
      id: "beta",
      label: "Beta",
      data: [
        { time: 900, value: 11 },
        { time: 960, value: 31 },
      ],
      value: 31,
      color: "#dc2626",
    },
    {
      id: "hidden",
      label: "Hidden",
      visible: false,
      data: [
        { time: 900, value: 80 },
        { time: 960, value: 90 },
      ],
      value: 90,
      color: "#16a34a",
    },
  ] satisfies SeriesConfig[];

  function scrubWithTags(x: number, tags: { x: number; y: number; w: number; h: number }[], height = 300) {
    return computePerSeriesTooltipLayout(
      true, x, 950, visibleSeries, [30, 31, 90], ["blue", "red", "green"],
      0, 100, padding, 400, height, 1000, formatValue, formatTime, font,
      tooltipConfig(), tags,
    ).perSeries!;
  }

  it("moves the timestamp below intersecting pinned badges and reserves its new row", () => {
    const tags = [{ x: 14, y: 10, w: 138, h: 28 }, { x: 30, y: 38, w: 100, h: 15 }];
    const layout = scrubWithTags(15, tags.reverse());
    const time = layout.timePill!;
    expect(time.y).toBe(57);
    expect(time.x).toBeGreaterThanOrEqual(padding.left);
    expect(time.baselineY - time.y).toBeCloseTo(4 + 9.6);
    for (const pill of layout.pills) expect(pill.y).toBeGreaterThanOrEqual(time.y + time.h + 4);
  });

  it("keeps the normal row for a clear guide and never moves outside a short plot", () => {
    const left = { x: 14, y: 12, w: 125, h: 24 };
    expect(scrubWithTags(320, [left]).timePill).toEqual(scrubWithTags(320, []).timePill);
    expect(scrubWithTags(50, [{ ...left, y: 240 }]).timePill?.y).toBe(16);
    const time = scrubWithTags(50, [left], 82).timePill!;
    expect(time.y + time.h).toBeLessThanOrEqual(82 - padding.bottom);
  });

  it("stays hidden until scrub or alwaysShow is active", () => {
    const layout = computePerSeriesTooltipLayout(
      false,
      -1,
      -1,
      visibleSeries,
      [30, 31, 90],
      ["#2563eb", "#dc2626", "#16a34a"],
      0,
      100,
      padding,
      400,
      300,
      1000,
      formatValue,
      formatTime,
      font,
      tooltipConfig(),
    );
    expect(layout.x).toBeLessThan(0);
    expect(layout.perSeries).toBeUndefined();
  });

  it("formats and clamps the time range, truncates labels, filters hidden series, and flips left", () => {
    const formatSeriesValue = jest.fn((value: number, id: string) =>
      `${id}=${value.toFixed(1)}`,
    );
    const formatTimeRange = jest.fn(
      (from: number, to: number) => `${from}-${to}`,
    );
    const layout = computePerSeriesTooltipLayout(
      true,
      315,
      990,
      visibleSeries,
      [30, 31, 90],
      ["#2563eb", "#dc2626", "#16a34a"],
      0,
      100,
      padding,
      400,
      300,
      1000,
      formatValue,
      formatTime,
      font,
      tooltipConfig({
        bucketSeconds: 60,
        maxLabelChars: 5,
        formatSeriesValue,
        formatTimeRange,
      }),
    );

    expect(layout.perSeries?.pills.map((pill) => pill.id)).toEqual([
      "alpha",
      "beta",
    ]);
    expect(layout.perSeries?.pills[0].label).toBe("Alph…");
    expect(layout.perSeries?.pills[0].value).toBe("alpha=30.0");
    expect(layout.perSeries?.pills.every((pill) => pill.x < 315)).toBe(true);
    expect(layout.perSeries?.timePill?.text).toBe("990-1000");
    expect(formatTimeRange).toHaveBeenCalledWith(990, 1000);
    expect(formatSeriesValue).toHaveBeenCalledTimes(2);
  });

  it("stacks near-identical values without overlap and keeps pills inside a short plot", () => {
    const clustered = visibleSeries.slice(0, 2).map((item, index) => ({
      ...item,
      data: [
        { time: 900, value: 50 + index * 0.01 },
        { time: 960, value: 50 + index * 0.01 },
      ],
    }));
    const layout = computePerSeriesTooltipLayout(
      true,
      160,
      930,
      clustered,
      [50, 50.01],
      ["#2563eb", "#dc2626"],
      0,
      100,
      padding,
      240,
      110,
      1000,
      formatValue,
      formatTime,
      font,
      tooltipConfig({ bucketSeconds: 60 }),
    );
    const pills = [...(layout.perSeries?.pills ?? [])].sort(
      (a, b) => a.y - b.y,
    );
    expect(pills).toHaveLength(2);
    expect(pills[1].y).toBeGreaterThanOrEqual(pills[0].y + pills[0].h);
    expect(pills.every((pill) => pill.y >= padding.top)).toBe(true);
    expect(
      pills.every((pill) => pill.y + pill.h <= 110 - padding.bottom),
    ).toBe(true);
  });

  it("pins only value pills to live endpoints while idle", () => {
    const layout = computePerSeriesTooltipLayout(
      false,
      400 - padding.right,
      -1,
      visibleSeries,
      [42, 43, 90],
      ["#2563eb", "#dc2626", "#16a34a"],
      0,
      100,
      padding,
      400,
      300,
      1000,
      formatValue,
      formatTime,
      font,
      tooltipConfig({ alwaysShow: true }),
    );

    expect(layout.perSeries?.pinned).toBe(true);
    expect(layout.perSeries?.timePill).toBeUndefined();
    expect(layout.perSeries?.pills.map((pill) => pill.value)).toEqual([
      "42.00",
      "43.00",
    ]);
    expect(
      layout.perSeries?.pills.every(
        (pill) => pill.anchorX === 400 - padding.right,
      ),
    ).toBe(true);
  });

  it("clips oversized pill geometry into both horizontal plot edges", () => {
    const layout = computePerSeriesTooltipLayout(
      true,
      padding.left,
      930,
      [visibleSeries[0]],
      [30],
      ["#2563eb"],
      0,
      100,
      padding,
      125,
      100,
      1000,
      () => "a very long formatted value",
      formatTime,
      font,
      tooltipConfig({ maxLabelChars: 40 }),
    );
    const pill = layout.perSeries!.pills[0];
    expect(pill.x).toBeGreaterThanOrEqual(padding.left + 4);
    expect(pill.x + pill.w).toBeLessThanOrEqual(125 - padding.right - 4);
  });

  it("only lays out pills for series slots the chart can render", () => {
    const overLimit = Array.from(
      { length: MAX_MULTI_SERIES + 1 },
      (_, index): SeriesConfig => ({
        id: `series-${index}`,
        label: `Series ${index}`,
        visible: index !== 0,
        data: [
          { time: 900, value: index + 1 },
          { time: 960, value: index + 2 },
        ],
        value: index + 2,
        color: `hsl(${index * 20}, 80%, 50%)`,
      }),
    );
    const layout = computePerSeriesTooltipLayout(
      true,
      160,
      930,
      overLimit,
      overLimit.map((item) => item.value),
      overLimit.map((item) => item.color!),
      0,
      100,
      padding,
      400,
      600,
      1000,
      formatValue,
      formatTime,
      font,
      tooltipConfig(),
    );

    expect(layout.perSeries?.pills.map((pill) => pill.id)).toEqual(
      Array.from(
        { length: MAX_MULTI_SERIES - 1 },
        (_, index) => `series-${index + 1}`,
      ),
    );
    expect(layout.perSeries?.pills).not.toContainEqual(
      expect.objectContaining({ id: `series-${MAX_MULTI_SERIES}` }),
    );
  });
});

describe("per-series tooltip helpers", () => {
  it("can resolve a second tooltip after the first config is frozen by a worklet", () => {
    const first = Object.freeze(tooltipConfig());
    const second = tooltipConfig();
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
  });

  it("infers the latest positive bucket interval from visible series", () => {
    expect(
      estimateSeriesBucketSeconds([
        {
          id: "hidden",
          visible: false,
          data: [
            { time: 0, value: 0 },
            { time: 100, value: 1 },
          ],
          value: 1,
        },
        {
          id: "shown",
          data: [
            { time: 0, value: 0 },
            { time: 30, value: 1 },
            { time: 90, value: 2 },
          ],
          value: 2,
        },
      ]),
    ).toBe(60);
    expect(estimateSeriesBucketSeconds([])).toBe(0);
  });

  it("truncates only labels over the configured limit", () => {
    expect(truncateSeriesTooltipLabel("Beta", 5)).toBe("Beta");
    expect(truncateSeriesTooltipLabel("Outcome", 5)).toBe("Outc…");
  });
});

describe("interpolateSeriesAtTime", () => {
  it("skips visible series with empty data (null interpolate)", () => {
    const r = interpolateSeriesAtTime(
      [
        {
          id: "empty",
          data: [],
          value: 5,
          color: "#00f",
        },
        {
          id: "b",
          data: [
            { time: 900, value: 10 },
            { time: 1000, value: 20 },
          ],
          value: 20,
          color: "#f00",
        },
      ],
      950,
    );
    expect(r.seriesValues).toHaveLength(1);
    expect(r.primary).toBeCloseTo(15);
  });

  it("sets primary from first visible series and keeps it when more series match", () => {
    const r = interpolateSeriesAtTime(
      [
        {
          id: "first",
          data: [
            { time: 900, value: 1 },
            { time: 1000, value: 3 },
          ],
          value: 3,
          color: "#00f",
        },
        {
          id: "second",
          data: [
            { time: 900, value: 10 },
            { time: 1000, value: 30 },
          ],
          value: 30,
          color: "#f00",
        },
      ],
      950,
    );
    expect(r.primary).toBeCloseTo(2);
    expect(r.seriesValues).toHaveLength(2);
  });

  it("skips hidden series and interpolates visible data", () => {
    const r = interpolateSeriesAtTime(
      [
        {
          id: "a",
          data: [
            { time: 900, value: 1 },
            { time: 1000, value: 2 },
          ],
          value: 2,
          visible: false,
          color: "#00f",
        },
        {
          id: "b",
          data: [
            { time: 900, value: 10 },
            { time: 1000, value: 20 },
          ],
          value: 20,
          color: "#f00",
        },
      ],
      950,
    );
    expect(r.seriesValues).toHaveLength(1);
    expect(r.seriesValues[0].id).toBe("b");
    expect(r.primary).toBeCloseTo(15);
  });
});

describe("useCrosshairSeries (hook)", () => {
  it.each([false, true])("clamps scrub state, dots and callbacks to the presented head (tooltip=%s)", async (showTooltip) => {
    const plot = { top: 0, left: 0, bottom: 0, right: 0 };
    const engine = makeEngine({
      canvasWidth: { value: 320 }, canvasHeight: { value: 200 },
      timestamp: { value: 1060 }, displayWindow: { value: 100 },
      tipTime: { value: 1050 }, displayMin: { value: 20 }, displayMax: { value: 40 },
      displaySeriesValues: { value: [30] },
      series: { value: [{ id: "a", value: 30, data: [
        { time: 1000, value: 20 }, { time: 1050, value: 30 }, { time: 1060, value: 9999 },
      ] }] },
    });
    const onScrub = jest.fn();
    const { result } = await renderHook(() => useCrosshairSeries(
      engine, plot, true, onScrub, 0, undefined, undefined, undefined,
      showTooltip ? { config: tooltipConfig(), formatValue, formatTime, font, colors: ["blue"], maxTime: engine.tipTime! } : undefined,
    ));
    const handlers = getGestureConfig(result.current.gesture);
    (handlers.onStart[0] as (e: { x: number }) => void)({ x: 320 });
    expect(result.current.scrubX.get()).toBe(288);
    expect(result.current.scrubTime.get()).toBe(1050);
    expect(result.current.scrubValue.get()).toBe(30);
    expect(result.current.scrubDotY.get()).toBe(100);
    const [prepare, react] = (useAnimatedReaction as jest.Mock).mock.calls.at(-1);
    react(prepare(), null);
    expect(onScrub).toHaveBeenLastCalledWith(expect.objectContaining({ time: 1050, x: 288, value: 30, seriesValues: [{ id: "a", value: 30 }] }));
    if (showTooltip) expect(result.current.tooltipLayout.get().perSeries?.pills[0].value).toBe("30.00");
    // Between the final presented sample and the synthetic tip, interpolate
    // toward the displayed endpoint, never toward the queued 9999 sample.
    engine.tipTime!.set(1055);
    engine.displaySeriesValues.set([35]);
    (handlers.onUpdate[0] as (e: { x: number }) => void)({ x: 297.6 });
    expect(result.current.scrubTime.get()).toBeCloseTo(1053);
    expect(result.current.scrubValue.get()).toBeCloseTo(33);
    react(prepare(), null);
    expect(onScrub.mock.calls.at(-1)[0].value).toBeCloseTo(33);
    if (showTooltip) expect(result.current.tooltipLayout.get().perSeries?.pills[0].value).toBe("33.00");
    engine.series.set([{ id: "a", value: 9999, data: [{ time: 1060, value: 9999 }] }]);
    expect(result.current.scrubValue.get()).toBeNull();
    expect(prepare()).toBe("__pending__");
  });

  it("pins the value pill to the projected endpoint on release and follows it as the horizon closes", async () => {
    const plot = { left: 0, right: 0, top: 0, bottom: 0 };
    const engine = makeEngine({
      canvasWidth: { value: 260 }, timestamp: { value: 1100 }, displayWindow: { value: 130 },
      tipTime: { value: 1000 }, displaySeriesValues: { value: [30] },
      series: { value: [{ id: "a", value: 30, data: [{ time: 970, value: 20 }, { time: 1000, value: 30 }] }] },
    });
    const { result } = await renderHook(() => useCrosshairSeries(
      engine, plot, true, undefined, 0, undefined, undefined, undefined,
      { config: tooltipConfig({ alwaysShow: true }), formatValue, formatTime, font, colors: ["blue"], maxTime: engine.tipTime! },
    ));
    const handlers = getGestureConfig(result.current.gesture);
    const layout = () => result.current.tooltipLayout.get().perSeries;
    (handlers.onStart[0] as (e: { x: number }) => void)({ x: 20 });
    expect(layout()?.pills[0].anchorX).toBe(20);
    (handlers.onFinalize[0] as () => void)();
    expect(layout()?.pinned).toBe(true);
    for (const [end, width] of [[1100, 130], [1050, 80], [1000, 30]]) {
      engine.timestamp.set(end);
      engine.displayWindow.set(width);
      expect(layout()?.pills[0].anchorX).toBeCloseTo(260 * 30 / width);
      expect(layout()?.pills[0].value).toBe("30.00");
    }
    engine.timestamp.set(1100);
    expect(layout()).toBeUndefined(); // The whole plot is ahead of the data head.
    engine.displayWindow.set(130);
    engine.series.set([{ id: "future", value: 40, data: [{ time: 1010, value: 40 }] }]);
    expect(layout()).toBeUndefined();
  });

  it("ignores native scrub events while the price axis owns the touch", async () => {
    const blocked = withSharedValueAccessors({ value: { value: true } }).value as unknown as SharedValue<boolean>;
    const { result } = await renderHook(() => useCrosshairSeries(
      makeEngine(), padding, true, undefined, 0, undefined, undefined,
      undefined, undefined, false, undefined, blocked,
    ));
    const handlers = getGestureConfig(result.current.gesture);
    const start = handlers.onStart[0] as (event: { x: number }) => void;
    const update = handlers.onUpdate[0] as (event: { x: number }) => void;
    start({ x: 100 });
    expect(result.current.scrubActive.get()).toBe(false);
    blocked.set(false);
    start({ x: 100 });
    expect(result.current.scrubActive.get()).toBe(true);
    const x = result.current.scrubX.get();
    blocked.set(true);
    update({ x: 140 });
    expect(result.current.scrubX.get()).toBe(x);
  });

  it("initialises with inactive state", async () => {
    const engine = makeEngine({
      series: {
        value: [
          {
            id: "a",
            data: [{ time: 1_700_000_000, value: 5 }],
            value: 5,
            color: "#00f",
          },
        ],
      },
    });
    const { result } = await renderHook(() =>
      useCrosshairSeries(engine, padding, false),
    );
    expect(result.current.scrubActive.value).toBe(false);
    expect(result.current.scrubX.value).toBe(-1);
    expect(result.current.scrubTime.value).toBe(-1);
    expect(result.current.crosshairOpacity.value).toBe(0);
    expect(result.current.scrubValue.value).toBeNull();
    expect(result.current.tooltipLayout.value.x).toBeLessThan(0);
  });

  it("exposes a gesture object", async () => {
    const engine = makeEngine({
      series: {
        value: [
          {
            id: "a",
            data: [{ time: 1_700_000_000, value: 5 }],
            value: 5,
            color: "#00f",
          },
        ],
      },
    });
    const { result } = await renderHook(() =>
      useCrosshairSeries(engine, padding, true),
    );
    expect(result.current.gesture).toBeDefined();
  });

  it("accepts onScrub and still initialises", async () => {
    const onScrub = jest.fn();
    const engine = makeEngine({
      series: {
        value: [
          {
            id: "a",
            data: [{ time: 1_700_000_000, value: 5 }],
            value: 5,
            color: "#00f",
          },
        ],
      },
    });
    const { result } = await renderHook(() =>
      useCrosshairSeries(engine, padding, true, onScrub),
    );
    expect(result.current.gesture).toBeDefined();
    expect(result.current.scrubActive.value).toBe(false);
  });

  it("accepts onGestureStart/onGestureEnd and still returns a gesture", async () => {
    const onGestureStart = jest.fn();
    const onGestureEnd = jest.fn();
    const engine = makeEngine({
      series: {
        value: [
          {
            id: "a",
            data: [{ time: 1_700_000_000, value: 5 }],
            value: 5,
            color: "#00f",
          },
        ],
      },
    });
    const { result } = await renderHook(() =>
      useCrosshairSeries(
        engine,
        padding,
        true,
        undefined, // onScrub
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
      const engine = makeEngine({
        series: {
          value: [
            {
              id: "a",
              data: [{ time: 1_700_000_000, value: 5 }],
              value: 5,
              color: "#00f",
            },
          ],
        },
      });
      const { result } = await renderHook(() =>
        useCrosshairSeries(engine, padding, true),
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

  it("restricts scrub recognition to horizontal plot bounds", async () => {
    const engine = makeEngine();
    await renderHook(() =>
      useCrosshairSeries(
        engine,
        padding,
        true,
        undefined,
        0,
        undefined,
        undefined,
        undefined,
        undefined,
        true,
      ),
    );

    expect(getLastPanCalls().hitSlop?.[0]).toEqual({
      left: -padding.left,
      right: -padding.right,
    });
  });

  it.each([false, true])("reserves the axis strip with plot clamping %s", async (clamp) => {
    await renderHook(() => useCrosshairSeries(
      makeEngine(), padding, true, undefined, 350, undefined, undefined,
      undefined, undefined, clamp, undefined, undefined, 48,
    ));
    expect(getLastPanCalls().hitSlop?.[0]).toEqual({
      ...(clamp ? { left: -padding.left, right: -padding.right } : {}),
      bottom: -48,
    });
  });

  it("keeps unrestricted recognition when no axis strip is reserved", async () => {
    await renderHook(() => useCrosshairSeries(makeEngine(), padding, true));
    expect(getLastPanCalls().hitSlop).toBeUndefined();
  });

  it("only configures a long-press modifier for a positive delay", async () => {
    const engine = makeEngine({
      series: {
        value: [
          {
            id: "a",
            data: [{ time: 1_700_000_000, value: 5 }],
            value: 5,
            color: "#00f",
          },
        ],
      },
    });
    const { result } = await renderHook(() =>
      useCrosshairSeries(engine, padding, true, undefined, 250),
    );
    const config = getGestureConfig(result.current.gesture);
    expect(config.activateAfterLongPress).toEqual([250]);
    expect(config.minDistance).toBeUndefined();
    expect(config.activeOffsetX).toEqual([[-20, 20]]);
    expect(config.failOffsetY).toEqual([[-10, 10]]);
  });
});
