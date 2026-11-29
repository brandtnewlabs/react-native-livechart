import {
  tickLiveChartSeriesEngineFrame,
  type MultiEngineTickMutable,
} from "../src/core/liveChartSeriesEngineTick";

describe("tickLiveChartSeriesEngineFrame", () => {
  function baseMulti(): MultiEngineTickMutable {
    return {
      displayMin: 0,
      displayMax: 100,
      displayWindow: 30,
      timestamp: 1000,
      liveEdge: 0,
      displayValues: [],
      opacities: [],
      extremaMinValue: NaN,
      extremaMaxValue: NaN,
      extremaMinTime: NaN,
      extremaMaxTime: NaN,
    };
  }

  it("reversibly transforms fitted bounds without accumulating expansion", () => {
    const state = baseMulti();
    let reveal = 1;
    const transform = jest.fn(({ min, max }: { min: number; max: number }) => ({ min: min - reveal * 10, max: max + reveal * 10 }));
    const input = {
      dt: 16.67, canvasWidth: 320, canvasHeight: 200, timeWindow: 30,
      smoothing: 1, exaggerate: false, referenceValue: undefined, nowOverride: 1030,
      series: [{ id: "a", value: 40, data: [{ time: 1000, value: 20 }, { time: 1030, value: 40 }] }],
      rangeAnimation: { transform },
    };
    for (let i = 0; i < 20; i++) {
      tickLiveChartSeriesEngineFrame(state, input);
      expect(state.displayMin).toBeCloseTo(7.6);
      expect(state.displayMax).toBeCloseTo(52.4);
    }
    expect(transform).toHaveBeenLastCalledWith({ min: 17.6, max: 42.4, from: 1000, to: 1030 });
    reveal = 0.5;
    tickLiveChartSeriesEngineFrame(state, input);
    expect(state.displayMin).toBeCloseTo(12.6);
    expect(state.displayMax).toBeCloseTo(47.4);
    tickLiveChartSeriesEngineFrame(state, { ...input, rangeAnimation: undefined });
    expect(state.displayMin).toBeCloseTo(17.6);
    expect(state.displayMax).toBeCloseTo(42.4);
    expect(input.series[0].data.map(point => point.value)).toEqual([20, 40]);
  });

  it("eases a recorded live price over multiple frames without rewriting history", () => {
    const s = baseMulti();
    s.displayValues = [50];
    s.opacities = [1];
    const series = [{ id: "a", value: 75, data: [{ time: 3700, value: 20 }, { time: 3760, value: 75 }] }];
    const input = {
      dt: 16, canvasWidth: 320, canvasHeight: 200, timeWindow: 60,
      smoothing: 0.05, exaggerate: false, referenceValue: undefined,
      nowOverride: 3760, series,
    };
    tickLiveChartSeriesEngineFrame(s, input);
    expect(s.displayValues[0]).toBeGreaterThan(50);
    expect(s.displayValues[0]).toBeLessThan(75);
    let previous = s.displayValues[0];
    for (let i = 0; i < 90; i++) {
      tickLiveChartSeriesEngineFrame(s, input);
      expect(s.displayValues[0]).toBeGreaterThanOrEqual(previous);
      expect(s.displayValues[0]).toBeLessThanOrEqual(75);
      previous = s.displayValues[0];
    }
    expect(s.displayValues[0]).toBeCloseTo(75, 3);
    expect(series[0].data.map(point => point.value)).toEqual([20, 75]);
    expect(series[0].value).toBe(75);
    expect(s.smoothRecordedTail).toBe(true);
  });

  it.each([
    { min: NaN, max: 100 }, { min: 0, max: Infinity },
    { min: 50, max: 20 }, { min: 20, max: 20 }, null,
  ])("ignores invalid transformed bounds %s", result => {
    const state = baseMulti();
    tickLiveChartSeriesEngineFrame(state, {
      dt: 16.67, canvasWidth: 320, canvasHeight: 200, timeWindow: 30,
      smoothing: 1, exaggerate: false, referenceValue: undefined, nowOverride: 1030,
      series: [{ id: "a", value: 40, data: [{ time: 1000, value: 20 }, { time: 1030, value: 40 }] }],
      rangeAnimation: { transform: () => result as { min: number; max: number } },
    });
    expect(state.displayMin).toBeCloseTo(17.6);
    expect(state.displayMax).toBeCloseTo(42.4);
  });

  it("keeps underlying animated fits and explicit snaps equal to the untransformed control", () => {
    const control = baseMulti();
    const transformed = baseMulti();
    const easing = { animateExpansion: true, expansionSmoothing: 0.1, contractionSmoothing: 0.2 };
    for (let i = 0; i < 10; i++) {
      const input = {
        dt: 16.67, canvasWidth: 320, canvasHeight: 200, timeWindow: 30,
        smoothing: 0.05, exaggerate: false, referenceValue: undefined, nowOverride: 1030,
        series: [{ id: "a", value: i < 5 ? 40 : 80, data: [{ time: 1000, value: 20 }, { time: 1030, value: 40 }] }],
        rangeAnimation: easing, snap: i === 8,
      };
      tickLiveChartSeriesEngineFrame(control, input);
      tickLiveChartSeriesEngineFrame(transformed, { ...input, rangeAnimation: {
        ...easing, transform: ({ min, max }) => ({ min: min - 10, max: max + 10 }),
      } });
      expect(transformed.fittedMin).toBe(control.displayMin);
      expect(transformed.fittedMax).toBe(control.displayMax);
      expect(transformed.displayMin).toBe(control.displayMin - 10);
      expect(transformed.displayMax).toBe(control.displayMax + 10);
      expect(transformed.displayValues).toEqual(control.displayValues);
    }
  });

  it("lerps per-series tips and updates combined Y-range", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [
            { time: 980, value: 10 },
            { time: 1000, value: 12 },
          ],
          value: 20,
          color: "#00f",
        },
        {
          id: "b",
          data: [
            { time: 980, value: 50 },
            { time: 1000, value: 55 },
          ],
          value: 60,
          color: "#f00",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayValues.length).toBe(2);
    expect(s.displayValues[0]).toBeGreaterThan(10);
    expect(s.displayMax).toBeGreaterThanOrEqual(55);
  });

  it.each([
    [75, 3760, undefined, 75],
    [50, 3760, undefined, null],
    [75, 3761, undefined, null],
    [75, 3760, 3750, null],
  ])("only bypasses replay smoothing for an already recorded presented target (%s at %s, edge %s)", (recorded, time, viewEnd, expected) => {
    const s = baseMulti();
    s.displayValues = [50];
    s.opacities = [1];
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16, canvasWidth: 320, canvasHeight: 200, timeWindow: 60,
      smoothing: 0.05, exaggerate: false, referenceValue: undefined,
      presentationTime: 3760, viewEnd,
      series: [{ id: "a", value: 75, data: [{ time: 3700, value: 20 }, { time, value: recorded }] }],
    });
    if (expected != null) expect(s.displayValues[0]).toBe(expected);
    else if (viewEnd != null) {
      expect(s.displayValues[0]).toBeLessThan(50);
      expect(s.timestamp).toBe(3750);
    } else expect(s.displayValues[0]).toBeCloseTo(53.3692740209399);
    expect(s.smoothRecordedTail).toBe(false);
  });

  it("keeps smoothing a future recorded target that falls inside the breathing-room buffer", () => {
    const s = baseMulti();
    s.displayValues = [50]; s.opacities = [1];
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16, canvasWidth: 320, canvasHeight: 200, timeWindow: 60,
      smoothing: 0.05, exaggerate: false, referenceValue: undefined,
      nowOverride: 3760, windowBuffer: 0.1,
      series: [{ id: "a", value: 75, data: [{ time: 3700, value: 20 }, { time: 3761, value: 75 }] }],
    });
    expect(s.timestamp).toBe(3766);
    expect(s.displayValues[0]).toBeCloseTo(53.3692740209399);
  });

  it("includes referenceValues array, clamps with nonNegative + maxValue", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      referenceValues: [-50, 500],
      nonNegative: true,
      maxValue: 120,
      series: [
        {
          id: "a",
          data: [{ time: 1000, value: 10 }],
          value: 10,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBe(0);
    expect(s.displayMax).toBeLessThanOrEqual(120);
  });

  it("applies nowOverride and windowBuffer to the timestamp", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 60,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      nowOverride: 2000,
      windowBuffer: 0.05,
      series: [{ id: "a", data: [{ time: 2000, value: 1 }], value: 1 }],
      nowSeconds: 1000,
    });
    // 2000 + 0.05 * 60 = 2003
    expect(s.timestamp).toBe(2003);
  });

  it.each([
    { windowBuffer: undefined, padding: 5 },
    { windowBuffer: 0.1, padding: 8 },
  ])("preserves $padding seconds of live padding as the clock advances", ({ windowBuffer, padding }) => {
    const s = baseMulti();
    for (const nowSeconds of [1000, 1003, 1012]) {
      tickLiveChartSeriesEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.08,
        exaggerate: false,
        referenceValue: undefined,
        windowBuffer,
        windowBufferSeconds: 5,
        series: [
          { id: "a", data: [{ time: nowSeconds, value: 1 }], value: 1 },
          { id: "b", data: [{ time: nowSeconds, value: 2 }], value: 2 },
        ],
        nowSeconds,
      });
      expect(s.timestamp).toBe(nowSeconds + padding);
      expect(s.liveEdge).toBe(nowSeconds + padding);
      expect(s.displayWindow).toBe(30);
    }
  });

  it.each([
    { windowBuffer: undefined, windows: [2856, 2952], edges: [3856, 3952] },
    { windowBuffer: 0.04, windows: [2975, 3075], edges: [3975, 4075] },
  ])("keeps history start on the left with seconds padding and fraction $windowBuffer", ({ windowBuffer, windows, edges }) => {
    const s = baseMulti();
    [3760, 3856].forEach((nowOverride, frame) => {
      tickLiveChartSeriesEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 60,
        smoothing: 0.08,
        exaggerate: false,
        referenceValue: undefined,
        nowOverride,
        historyStartTime: 1000,
        windowBuffer,
        windowBufferSeconds: 96,
        series: [
          { id: "a", data: [{ time: 1000, value: 1 }, { time: nowOverride, value: 2 }], value: 2 },
          { id: "b", data: [{ time: 1400, value: 3 }, { time: nowOverride, value: 4 }], value: 4 },
        ],
        nowSeconds: 1000,
      });
      expect(s.fullHistoryWindow).toBe(windows[frame]);
      expect(s.liveEdge).toBe(edges[frame]);
      expect(s.timestamp).toBe(edges[frame]);
      expect(s.timestamp - s.displayWindow).toBe(1000);
    });
  });

  it("excludes hidden series from Y-range", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 5 }],
          value: 5,
          visible: false,
          color: "#00f",
        },
        {
          id: "b",
          data: [{ time: 980, value: 80 }],
          value: 80,
          color: "#f00",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBeLessThanOrEqual(80);
    expect(s.displayMax).toBeGreaterThanOrEqual(80);
  });

  it("returns early when canvas size is zero", () => {
    const s = baseMulti();
    s.displayValues = [1, 2];
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 0,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        { id: "a", data: [], value: 1, color: "#00f" },
        { id: "b", data: [], value: 2, color: "#f00" },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayValues).toEqual([1, 2]);
  });

  it("truncates displayValues when series count shrinks", () => {
    const s = baseMulti();
    s.displayValues = [1, 2, 3];
    s.opacities = [1, 1, 1];
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.99,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 10 }],
          value: 10,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayValues.length).toBe(1);
    expect(s.opacities.length).toBe(1);
  });

  it("expands Y-range with referenceValue outside data span", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.99,
      exaggerate: false,
      referenceValue: 200,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 10 }],
          value: 10,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThanOrEqual(200);
    expect(s.displayMin).toBeLessThanOrEqual(10);
  });

  it("lerps displayMin down when tMin stays above previous displayMin", () => {
    const s = baseMulti();
    s.displayMin = 0;
    s.displayMax = 500;
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 80 }],
          value: 80,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBeGreaterThan(0);
    expect(s.displayMin).toBeLessThan(80);
  });

  it("lerps displayMax up when tMax stays below previous displayMax", () => {
    const s = baseMulti();
    s.displayMin = 0;
    s.displayMax = 500;
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 20 }],
          value: 20,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeLessThan(500);
    expect(s.displayMax).toBeGreaterThan(20);
  });

  it("snaps displayMin down immediately when tMin drops below range", () => {
    const s = baseMulti();
    s.displayMin = 100;
    s.displayMax = 200;
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 5 }],
          value: 5,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBeLessThanOrEqual(5);
  });

  it("does not advance timestamp when paused", () => {
    const s = baseMulti();
    s.timestamp = 500;
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 480, value: 10 }],
          value: 10,
          color: "#00f",
        },
      ],
      nowSeconds: 999,
      paused: true,
    });
    expect(s.timestamp).toBe(500);
  });

  it("uses zero gap ratio when display range is flat", () => {
    const s = baseMulti();
    s.displayMin = 50;
    s.displayMax = 50;
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 50 }],
          value: 100,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayValues[0]).toBeGreaterThan(50);
  });

  it("pulls reference line below data into tMin", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.99,
      exaggerate: false,
      referenceValue: 3,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 40 }],
          value: 40,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBeLessThanOrEqual(3);
  });

  it("pulls reference line above data into tMax", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.99,
      exaggerate: false,
      referenceValue: 900,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 40 }],
          value: 40,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThanOrEqual(900);
  });

  it("uses exaggerate margin factors when raw range is wide", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.99,
      exaggerate: true,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [
            { time: 980, value: 10 },
            { time: 990, value: 500 },
          ],
          value: 500,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThan(500);
    expect(s.displayMin).toBeLessThan(10);
  });

  it("expands narrow raw range to minRange (symmetric pad)", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.99,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 42.0 }],
          value: 42.0,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax - s.displayMin).toBeGreaterThan(0.01);
  });

  it("skips Y-range margin block when every series is hidden", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.99,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 10 }],
          value: 10,
          visible: false,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBe(0);
    expect(s.displayMax).toBe(100);
  });

  it("uses Date.now when nowSeconds is omitted", () => {
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(3_000_000);
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.99,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 2_999_970, value: 10 }],
          value: 10,
          color: "#00f",
        },
      ],
      paused: false,
    });
    expect(s.timestamp).toBeCloseTo(3000, 0);
    nowSpy.mockRestore();
  });

  it("uses exaggerate minRange fallback when raw data range is zero", () => {
    const s = baseMulti();
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.99,
      exaggerate: true,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 5 }],
          value: 5,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax - s.displayMin).toBeGreaterThan(0);
  });

  it("snaps displayMax up immediately when tMax exceeds range", () => {
    const s = baseMulti();
    s.displayMin = 0;
    s.displayMax = 10;
    tickLiveChartSeriesEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      series: [
        {
          id: "a",
          data: [{ time: 980, value: 500 }],
          value: 500,
          color: "#00f",
        },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThanOrEqual(500);
  });

  describe("extrema tracking", () => {
    it("records the global low/high point + time across visible series", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.5,
        exaggerate: false,
        referenceValue: undefined,
        series: [
          {
            id: "a",
            data: [
              { time: 980, value: 10 }, // global low
              { time: 1000, value: 30 },
            ],
            value: 30,
            color: "#00f",
          },
          {
            id: "b",
            data: [
              { time: 985, value: 90 }, // global high
              { time: 1000, value: 70 },
            ],
            value: 70,
            color: "#f00",
          },
        ],
        nowSeconds: 1000,
      });
      expect(s.extremaMinValue).toBe(10);
      expect(s.extremaMinTime).toBe(980);
      expect(s.extremaMaxValue).toBe(90);
      expect(s.extremaMaxTime).toBe(985);
    });

    it("skips hidden series and reports NaN when no visible series has data", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.5,
        exaggerate: false,
        referenceValue: undefined,
        series: [
          {
            id: "a",
            data: [{ time: 980, value: 5 }],
            value: 5,
            color: "#00f",
            visible: false,
          },
        ],
        nowSeconds: 1000,
      });
      expect(s.extremaMinValue).toBeNaN();
      expect(s.extremaMaxValue).toBeNaN();
      expect(s.extremaMinTime).toBeNaN();
      expect(s.extremaMaxTime).toBeNaN();
    });
  });

  describe("pinch-zoom", () => {
    it("eases displayWindow toward viewWindow when set", () => {
      const s = { ...baseMulti(), displayWindow: 30 };
      tickLiveChartSeriesEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.5,
        exaggerate: false,
        referenceValue: undefined,
        series: [],
        nowSeconds: 1000,
        viewWindow: 10,
      });
      expect(s.displayWindow).toBeLessThan(30);
      expect(s.displayWindow).toBeGreaterThan(10);
    });

    it("follows the configured window when viewWindow is null", () => {
      const s = { ...baseMulti(), displayWindow: 10 };
      tickLiveChartSeriesEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.5,
        exaggerate: false,
        referenceValue: undefined,
        series: [],
        nowSeconds: 1000,
        viewWindow: null,
      });
      expect(s.displayWindow).toBeGreaterThan(10); // toward 30
    });
  });

  describe("time-scroll", () => {
    function input(
      extra: Partial<Parameters<typeof tickLiveChartSeriesEngineFrame>[1]>,
    ) {
      return {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.08,
        exaggerate: false,
        referenceValue: undefined,
        series: [],
        nowSeconds: 1000,
        ...extra,
      };
    }

    it("exposes the live edge and follows it by default", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(s, input({ windowBuffer: 0.1 }));
      expect(s.liveEdge).toBe(1003);
      expect(s.timestamp).toBe(1003);
    });

    it.each([
      { viewEnd: 950 }, { viewEnd: 1100, allowFutureViewEnd: true }, { paused: true },
      { viewWindow: 20 }, { returnFrom: 950, returnT: 0.5 },
      { timeHorizonAt: 1000 }, { timeHorizonAt: Infinity }, { timeHorizonAt: NaN },
      { timeHorizonProgress: -1 }, { timeHorizonProgress: NaN },
    ])("restores ordinary navigation and fitting when the horizon is inactive: %o", overrides => {
      const ordinary = baseMulti();
      const revealed = baseMulti();
      const horizon = { timeHorizonAt: 1100, timeHorizonProgress: 1 };
      tickLiveChartSeriesEngineFrame(ordinary, input({}));
      tickLiveChartSeriesEngineFrame(revealed, input(horizon));
      expect(revealed.horizonExtension).toBe(100);
      tickLiveChartSeriesEngineFrame(ordinary, input(overrides));
      tickLiveChartSeriesEngineFrame(revealed, input({ ...horizon, ...overrides }));
      expect(revealed.horizonExtension).toBe(0);
      expect(revealed.timestamp).toBe(ordinary.timestamp);
      expect(revealed.displayWindow).toBe(ordinary.displayWindow);
    });

    it("keeps the width written by a pinch starting during a horizon reveal", () => {
      const state = baseMulti();
      const horizon = { timeHorizonAt: 1100, timeHorizonProgress: 1 };
      tickLiveChartSeriesEngineFrame(state, input(horizon));
      state.displayWindow = 20; // usePinchZoom writes the displayed and requested width together
      tickLiveChartSeriesEngineFrame(state, input({ ...horizon, viewWindow: 20 }));
      expect(state.displayWindow).toBe(20);
      expect(state.timestamp).toBe(1000);
    });

    it("keeps a boundary sample in the fitted range throughout a fractional reveal", () => {
      const state = baseMulti();
      const transform = jest.fn(({ min, max }: { min: number; max: number }) => ({ min, max }));
      const frame = input({
        nowSeconds: 1050, historyStartTime: 1000, windowBuffer: 0.2, smoothing: 1,
        series: [{ id: "a", value: 20, data: [{ time: 1000, value: 100 }, { time: 1050, value: 20 }] }],
        rangeAnimation: { transform }, timeHorizonAt: 1110,
      });
      for (const progress of [0, 0.9, 1, 0.9, 0]) {
        tickLiveChartSeriesEngineFrame(state, { ...frame, timeHorizonProgress: progress });
        expect(state.extremaMaxTime).toBe(1000);
        expect(state.extremaMaxValue).toBe(100);
        expect(state.displayMax).toBeCloseTo(109.6);
        expect(transform).toHaveBeenLastCalledWith(expect.objectContaining({
          from: 1000, to: state.timestamp + state.horizonExtension!,
        }));
      }
    });

    it("fits buffered live prices but labels extrema only through the data head", () => {
      const state = baseMulti();
      const frame = input({
        nowOverride: 1000, timeHorizonAt: 1100, timeHorizonProgress: 1, snap: true,
        series: [{ id: "a", value: 10, data: [
          { time: 990, value: 10 }, { time: 1000, value: 20 },
          { time: 1010, value: 90 }, { time: 1020, value: 0 },
        ] }],
      });
      tickLiveChartSeriesEngineFrame(state, frame);
      expect(state.displayMax).toBeGreaterThan(90);
      expect(state.displayMin).toBeLessThan(0);
      expect([state.extremaMinTime, state.extremaMaxTime]).toEqual([990, 1000]);
      tickLiveChartSeriesEngineFrame(state, { ...frame, nowOverride: 1020 });
      expect([state.extremaMinTime, state.extremaMaxTime]).toEqual([1020, 1010]);
    });

    it("resumes the reveal when rolling history evicts a parked edge", () => {
      const state = baseMulti();
      const retained = [{ time: 900, value: 1 }, { time: 980, value: 2 }];
      const frame = input({ viewEnd: 950, timeHorizonAt: 1100, timeHorizonProgress: 1 });
      const tickWith = (data: typeof retained) => tickLiveChartSeriesEngineFrame(state, {
        ...frame, series: [{ id: "a", value: 2, data }],
      });
      tickWith(retained);
      expect(state.timestamp).toBe(950);
      expect(state.horizonExtension).toBe(0);
      tickWith(retained.slice(1));
      expect(state.timestamp).toBe(1000);
      expect(state.horizonExtension).toBe(100);
    });

    it("freezes the right edge at viewEnd when scrolled back", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(s, input({ viewEnd: 950 }));
      expect(s.timestamp).toBe(950);
      expect(s.liveEdge).toBe(1000);
    });

    it("follows the live edge once viewEnd catches up", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(s, input({ viewEnd: 1200 }));
      expect(s.timestamp).toBe(1000);
    });

    // timeScroll.overscroll: with allowFutureViewEnd a right edge parked past
    // the live edge (blank future space) is honored instead of following live.
    it("freezes at a future viewEnd when allowFutureViewEnd is set", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(
        s,
        input({ viewEnd: 1200, allowFutureViewEnd: true }),
      );
      expect(s.timestamp).toBe(1200);
      expect(s.liveEdge).toBe(1000);
    });

    it("keeps the strand-guard with allowFutureViewEnd (edge before first point)", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(
        s,
        input({
          viewEnd: 950,
          allowFutureViewEnd: true,
          series: [
            {
              id: "a",
              color: "#00f",
              value: 5,
              data: [{ time: 980, value: 5 }],
            },
          ],
        }),
      );
      expect(s.timestamp).toBe(1000); // 950 < firstTime 980 ⇒ follow live
    });

    it("lets viewEnd override paused", () => {
      const s = { ...baseMulti(), timestamp: 999 };
      tickLiveChartSeriesEngineFrame(s, input({ viewEnd: 950, paused: true }));
      expect(s.timestamp).toBe(950);
    });

    // #164: the "return to live" glide. With viewEnd cleared, the right edge
    // interpolates from returnFrom to the live edge by returnT (0→1).
    it("eases the right edge from returnFrom toward live by returnT", () => {
      const start = baseMulti();
      tickLiveChartSeriesEngineFrame(start, input({ returnFrom: 950, returnT: 0 }));
      expect(start.timestamp).toBe(950);

      const mid = baseMulti();
      tickLiveChartSeriesEngineFrame(mid, input({ returnFrom: 950, returnT: 0.5 }));
      expect(mid.timestamp).toBe(975);

      const done = baseMulti();
      tickLiveChartSeriesEngineFrame(done, input({ returnFrom: 950, returnT: 1 }));
      expect(done.timestamp).toBe(1000);
    });

    // #164: a frozen edge before any visible series' first point follows live.
    it("follows live when the frozen edge precedes the first visible point", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(
        s,
        input({
          viewEnd: 950,
          series: [
            {
              id: "a",
              color: "#00f",
              value: 5,
              data: [{ time: 980, value: 5 }],
            },
          ],
        }),
      );
      expect(s.timestamp).toBe(1000); // 950 < firstTime 980 ⇒ follow live
    });

    it("freezes when the edge sits at or after the first visible point", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(
        s,
        input({
          viewEnd: 950,
          series: [
            {
              id: "a",
              color: "#00f",
              value: 5,
              data: [{ time: 940, value: 5 }],
            },
          ],
        }),
      );
      expect(s.timestamp).toBe(950); // 950 >= firstTime 940 ⇒ frozen
    });

    // Regression: while scrolled back, each series' tip/dot must track its value
    // AT the visible right edge, not the live value — otherwise the dot floats at
    // the current price while the line ends in the past.
    it("tracks each series' value at the right edge while scrolled back", () => {
      const seriesWithData = [
        {
          id: "a",
          color: "#00f",
          value: 99, // live value (latest)
          data: [
            { time: 970, value: 10 },
            { time: 990, value: 50 },
          ],
        },
      ];
      // viewEnd 985 < liveEdge 1000 ⇒ frozen at 985; last point ≤ 985 is value 10.
      const scrolled = baseMulti();
      tickLiveChartSeriesEngineFrame(
        scrolled,
        input({ series: seriesWithData, viewEnd: 985, smoothing: 0.5 }),
      );
      // Display value eases from the live 99 toward the edge value 10, not 99.
      expect(scrolled.displayValues[0]).toBeLessThan(99);

      // Following live (viewEnd null) ⇒ tracks the live value 99 (stays put).
      const live = baseMulti();
      tickLiveChartSeriesEngineFrame(
        live,
        input({ series: seriesWithData, viewEnd: null, smoothing: 0.5 }),
      );
      expect(live.displayValues[0]).toBe(99);
    });

    // Y-range while scrolled back: points after the frozen right edge must not
    // stretch displayMin/Max — the axis adapts to the visible history instead.
    it("excludes points after the frozen edge from the Y range", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(
        s,
        input({
          viewEnd: 950,
          snap: true,
          series: [
            {
              id: "a",
              color: "#00f",
              value: 1000,
              data: [
                { time: 940, value: 10 },
                { time: 945, value: 12 }, // in-window extrema: 10..12
                { time: 990, value: 1000 }, // after the frozen edge — excluded
              ],
            },
          ],
        }),
      );
      expect(s.displayMax).toBeLessThan(100); // ≈12 + margin, not ≈1000
      expect(s.extremaMaxValue).toBe(12);
      expect(s.extremaMinValue).toBe(10);
    });
  });

  describe("snap (one-shot settle)", () => {
    const seriesAB = [
      {
        id: "a",
        data: [
          { time: 980, value: 10 },
          { time: 1000, value: 12 },
        ],
        value: 20,
        color: "#00f",
      },
      {
        id: "b",
        data: [
          { time: 980, value: 50 },
          { time: 1000, value: 55 },
        ],
        value: 60,
        color: "#f00",
      },
    ];

    it("snaps window, range, and per-series tips to target in one frame", () => {
      // Pre-seed the tips away from their targets (the tick otherwise seeds an
      // empty array straight to each series' value, leaving nothing to ease).
      const s = {
        ...baseMulti(),
        displayValues: [0, 0],
        opacities: [1, 1],
        displayMin: 0,
        displayMax: 1000,
        displayWindow: 60,
      };
      tickLiveChartSeriesEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.08,
        exaggerate: false,
        referenceValue: undefined,
        series: seriesAB,
        nowSeconds: 1000,
        snap: true,
      });
      // Tips jump straight to each series' live value (20, 60), not eased from it.
      expect(s.displayValues[0]).toBe(20);
      expect(s.displayValues[1]).toBe(60);
      // Window snaps to the configured 30; range snaps to bracket the tips.
      expect(s.displayWindow).toBe(30);
      expect(s.displayMax).toBeLessThan(200); // shrunk from 1000 in one frame
      expect(s.displayMin).toBeLessThanOrEqual(20);
    });

    it("eases (does not snap) without the flag", () => {
      const s = {
        ...baseMulti(),
        displayValues: [0, 0],
        opacities: [1, 1],
        displayMin: 0,
        displayMax: 1000,
        displayWindow: 60,
      };
      tickLiveChartSeriesEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.08,
        exaggerate: false,
        referenceValue: undefined,
        series: seriesAB,
        nowSeconds: 1000,
      });
      expect(s.displayValues[0]).toBeGreaterThan(0); // still easing up from 0
      expect(s.displayValues[0]).toBeLessThan(20); // ...but not yet at the target
      expect(s.displayWindow).toBeGreaterThan(30);
      expect(s.displayMax).toBeGreaterThan(200);
    });

    describe("yRangeScale", () => {
      const scaleInput = (
        over: Partial<
          Parameters<typeof tickLiveChartSeriesEngineFrame>[1]
        > = {},
      ) => ({
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.3,
        exaggerate: false,
        referenceValue: undefined,
        series: seriesAB,
        nowSeconds: 1000,
        ...over,
      });

      it("stretches the shared fitted range around its midpoint", () => {
        const auto = baseMulti();
        tickLiveChartSeriesEngineFrame(auto, scaleInput({ snap: true }));
        const scaled = baseMulti();
        tickLiveChartSeriesEngineFrame(
          scaled,
          scaleInput({ snap: true, yRangeScale: 2 }),
        );
        expect(scaled.displayMax - scaled.displayMin).toBeCloseTo(
          2 * (auto.displayMax - auto.displayMin),
        );
        expect((scaled.displayMin + scaled.displayMax) / 2).toBeCloseTo(
          (auto.displayMin + auto.displayMax) / 2,
        );
      });

      it("snaps to the scaled range while the scale is moving", () => {
        const auto = baseMulti();
        tickLiveChartSeriesEngineFrame(auto, scaleInput({ snap: true }));
        const shrunk = baseMulti();
        tickLiveChartSeriesEngineFrame(
          shrunk,
          scaleInput({ snap: true, yRangeScale: 0.5 }),
        );
        const s = {
          ...baseMulti(),
          displayValues: [20, 60],
          opacities: [1, 1],
          displayMin: auto.displayMin,
          displayMax: auto.displayMax,
        };
        tickLiveChartSeriesEngineFrame(s, scaleInput({ yRangeScale: 0.5 }));
        expect(s.displayMin).toBeCloseTo(shrunk.displayMin);
        expect(s.displayMax).toBeCloseTo(shrunk.displayMax);
      });

      it("eases the fit while the scale is parked", () => {
        const shrunk = baseMulti();
        tickLiveChartSeriesEngineFrame(
          shrunk,
          scaleInput({ snap: true, yRangeScale: 0.5 }),
        );
        const narrower = scaleInput({
          yRangeScale: 0.5,
          series: [
            {
              id: "a",
              data: [
                { time: 990, value: 45 },
                { time: 995, value: 55 },
              ],
              value: 50,
              color: "#00f",
            },
          ],
        });
        const target = baseMulti();
        tickLiveChartSeriesEngineFrame(target, { ...narrower, snap: true });
        const s = {
          ...baseMulti(),
          displayValues: [50],
          opacities: [1],
          displayMin: shrunk.displayMin,
          displayMax: shrunk.displayMax,
          lastYRangeScale: 0.5,
        };
        tickLiveChartSeriesEngineFrame(s, narrower);
        expect(s.displayMin).toBeGreaterThan(shrunk.displayMin);
        expect(s.displayMin).toBeLessThan(target.displayMin);
      });

      it("eases back to auto-fit on reset to 1", () => {
        const auto = baseMulti();
        tickLiveChartSeriesEngineFrame(auto, scaleInput({ snap: true }));
        const scaled = baseMulti();
        tickLiveChartSeriesEngineFrame(
          scaled,
          scaleInput({ snap: true, yRangeScale: 2 }),
        );
        const s = {
          ...baseMulti(),
          displayValues: [20, 60],
          opacities: [1, 1],
          displayMin: scaled.displayMin,
          displayMax: scaled.displayMax,
          lastYRangeScale: 2,
        };
        tickLiveChartSeriesEngineFrame(s, scaleInput({ yRangeScale: 1 }));
        expect(s.displayMax).toBeLessThan(scaled.displayMax);
        expect(s.displayMax).toBeGreaterThan(auto.displayMax);
      });

      it.each([
        0,
        -1,
        NaN,
        Infinity,
        -Infinity,
        Number.MIN_VALUE,
        Number.MAX_VALUE,
      ])("falls back to auto-fit for an invalid scale (%s)", (yRangeScale) => {
        const auto = baseMulti();
        tickLiveChartSeriesEngineFrame(auto, scaleInput({ snap: true }));
        const invalid = baseMulti();
        tickLiveChartSeriesEngineFrame(
          invalid,
          scaleInput({ snap: true, yRangeScale }),
        );
        expect(invalid.displayMin).toBe(auto.displayMin);
        expect(invalid.displayMax).toBe(auto.displayMax);
        expect(invalid.displayMax).toBeGreaterThan(invalid.displayMin);
        expect(Number.isFinite(invalid.displayMin)).toBe(true);
        expect(Number.isFinite(invalid.displayMax)).toBe(true);
        expect(invalid.lastYRangeScale).toBe(1);
      });

      it("caps zoom-out at the zero floor on nonNegative charts", () => {
        const auto = baseMulti();
        tickLiveChartSeriesEngineFrame(
          auto,
          scaleInput({ snap: true, nonNegative: true }),
        );
        const mid = (auto.displayMin + auto.displayMax) / 2;
        const scaled = baseMulti();
        tickLiveChartSeriesEngineFrame(
          scaled,
          scaleInput({ snap: true, nonNegative: true, yRangeScale: 10 }),
        );
        // Uncapped, the min would clamp to 0 while the max kept growing —
        // pinning the data to the bottom of the plot. The cap stops the
        // expansion where the floor reaches 0, keeping the data centered.
        expect(scaled.displayMin).toBeCloseTo(0);
        expect(scaled.displayMax).toBeCloseTo(2 * mid);
      });

      it("leaves zoom-outs that stay above zero untouched on nonNegative charts", () => {
        const auto = baseMulti();
        tickLiveChartSeriesEngineFrame(
          auto,
          scaleInput({ snap: true, nonNegative: true }),
        );
        const scaled = baseMulti();
        tickLiveChartSeriesEngineFrame(
          scaled,
          scaleInput({ snap: true, nonNegative: true, yRangeScale: 1.1 }),
        );
        expect(scaled.displayMax - scaled.displayMin).toBeCloseTo(
          1.1 * (auto.displayMax - auto.displayMin),
        );
      });
    });
  });

  describe("minRange", () => {
    const flatSeries = (value: number) => [
      {
        id: "a",
        data: [
          { time: 980, value },
          { time: 1000, value },
        ],
        value,
        color: "#00f",
      },
    ];
    const rangeInput = (
      over: Partial<Parameters<typeof tickLiveChartSeriesEngineFrame>[1]> = {},
    ) => ({
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.3,
      exaggerate: false,
      referenceValue: undefined,
      snap: true,
      series: flatSeries(50),
      nowSeconds: 1000,
      ...over,
    });

    it("widens a flat shared fit to the floor, centred on the data", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(s, rangeInput({ minRange: 4 }));
      expect(s.displayMin).toBeCloseTo(48);
      expect(s.displayMax).toBeCloseTo(52);
    });

    it.each([0.1, Infinity])("leaves the fit alone for a minRange of %p", (minRange) => {
      const auto = baseMulti();
      tickLiveChartSeriesEngineFrame(auto, rangeInput());
      const floored = baseMulti();
      tickLiveChartSeriesEngineFrame(floored, rangeInput({ minRange }));
      expect(floored.displayMin).toBe(auto.displayMin);
      expect(floored.displayMax).toBe(auto.displayMax);
    });

    it.each([
      { value: 0, nonNegative: true, maxValue: undefined, min: 0, max: 0.3 },
      { value: 1, nonNegative: false, maxValue: 1, min: 0.7, max: 1 },
    ])("keeps the floor when a bound clips an otherwise wider fit: %p", (bounds) => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(s, rangeInput({
        minRange: 0.3, series: flatSeries(bounds.value),
        nonNegative: bounds.nonNegative, maxValue: bounds.maxValue,
      }));
      expect(s.displayMin).toBeCloseTo(bounds.min);
      expect(s.displayMax).toBeCloseTo(bounds.max);
    });

    it("lets hard bounds win over an impossible floor, then applies manual zoom", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(s, rangeInput({
        minRange: 2, nonNegative: true, maxValue: 1, yRangeScale: 0.5,
        series: flatSeries(0.5),
      }));
      expect(s.displayMin).toBeCloseTo(0.25);
      expect(s.displayMax).toBeCloseTo(0.75);
    });

    it("keeps a finite midpoint for large finite prices", () => {
      const s = baseMulti();
      tickLiveChartSeriesEngineFrame(s, rangeInput({
        minRange: 4e307,
        series: [{ id: "a", color: "#00f", value: 1e308,
          data: [{ time: 990, value: 9e307 }, { time: 1000, value: 1e308 }] }],
      }));
      expect(Number.isFinite(s.displayMin)).toBe(true);
      expect(Number.isFinite(s.displayMax)).toBe(true);
      expect((s.displayMax - s.displayMin) / 4e307).toBeCloseTo(1);
    });

    it("ignores a finite floor whose widened bounds would overflow", () => {
      const series = [{ id: "a", color: "#00f", value: 1e308,
        data: [{ time: 990, value: 9e307 }, { time: 1000, value: 1e308 }] }];
      const auto = baseMulti();
      const floored = baseMulti();
      tickLiveChartSeriesEngineFrame(auto, rangeInput({ series }));
      tickLiveChartSeriesEngineFrame(floored, rangeInput({ series, minRange: Number.MAX_VALUE }));
      expect(floored.displayMin).toBe(auto.displayMin);
      expect(floored.displayMax).toBe(auto.displayMax);
    });

    it("slides the span off the zero floor and under maxValue", () => {
      const low = baseMulti();
      tickLiveChartSeriesEngineFrame(
        low,
        rangeInput({ minRange: 10, nonNegative: true, series: flatSeries(1) }),
      );
      expect(low.displayMin).toBe(0);
      expect(low.displayMax).toBeCloseTo(10);

      const high = baseMulti();
      tickLiveChartSeriesEngineFrame(
        high,
        rangeInput({ minRange: 10, nonNegative: true, maxValue: 100, series: flatSeries(99) }),
      );
      expect(high.displayMax).toBe(100);
      expect(high.displayMin).toBeCloseTo(90);
    });
  });
});
