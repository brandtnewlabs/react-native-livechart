import {
  advanceTimestampByPixel,
  lerpAndSettle,
  tickLiveChartEngineFrame,
  type EngineTickMutable,
} from "../src/core/liveChartEngineTick";

describe("pixel-aware engine publication", () => {
  it("holds a timestamp until the chart advances half a pixel", () => {
    expect(advanceTimestampByPixel(1000, 1000.04, 0.1)).toBe(1000);
    expect(advanceTimestampByPixel(1000, 1000.11, 0.1)).toBeCloseTo(1000.1);
  });

  it("falls back to the target when pixel quantization is unavailable", () => {
    expect(advanceTimestampByPixel(1000, 1001, 0)).toBe(1001);
    expect(advanceTimestampByPixel(1000, 1001, Infinity)).toBe(1001);
    expect(advanceTimestampByPixel(1000, 999, 0.1)).toBe(999);
  });

  it("lands a lerp exactly on target inside the pixel threshold", () => {
    expect(lerpAndSettle(99.9, 100, 0.5, 16.67, 1)).toBe(100);
    expect(lerpAndSettle(0, 100, 0.5, 16.67, 1)).not.toBe(100);
    expect(lerpAndSettle(99.9, 100, 0.5, 16.67, 0)).not.toBe(100);
  });

  it("does not publish engine state for a sub-pixel idle frame", () => {
    const state = {
      ...baseState(),
      displayValue: 10,
      displayMin: 9.8,
      displayMax: 10.2,
      liveEdge: 1000,
      following: true,
      edgeValue: 10,
      extremaMinValue: 10,
      extremaMaxValue: 10,
      extremaMinTime: 1000,
      extremaMaxTime: 1000,
      lastYRangeScale: 1,
      lastCanvasWidth: 200,
      lastCanvasHeight: 100,
      fitMin: 9.8,
      fitMax: 10.2,
      adjustedViewRangeMin: NaN,
      adjustedViewRangeMax: NaN,
    };
    const before = { ...state };

    tickLiveChartEngineFrame(state, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 10,
      points: [{ time: 1000, value: 10 }],
      nowSeconds: 1000.01,
    });

    expect(state).toEqual(before);
  });
});

function baseState(): EngineTickMutable {
  return {
    displayValue: 0,
    displayMin: 0,
    displayMax: 1,
    displayWindow: 30,
    timestamp: 1000,
    liveEdge: 0,
    edgeValue: 0,
    extremaMinValue: NaN,
    extremaMaxValue: NaN,
    extremaMinTime: NaN,
    extremaMaxTime: NaN,
  };
}

describe("tickLiveChartEngineFrame", () => {
  it("updates timestamp and returns early when canvas has zero size", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 0,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 1,
      points: [],
      nowSeconds: 123,
    });
    expect(s.timestamp).toBe(123);
    expect(s.displayValue).toBe(0);
  });

  it("lerps display value toward target", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 100,
      points: [{ time: 1000, value: 50 }],
      nowSeconds: 1000,
    });
    expect(s.displayValue).toBeGreaterThan(0);
  });

  it("uses gap ratio zero when display range is zero", () => {
    const s = { ...baseState(), displayMin: 5, displayMax: 5 };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 10,
      points: [{ time: 1000, value: 5 }],
      nowSeconds: 1000,
    });
    expect(s.displayValue).toBeDefined();
  });

  it("uses adaptive speed when range is positive", () => {
    const s = { ...baseState(), displayMin: 0, displayMax: 10 };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 5,
      points: [{ time: 1000, value: 5 }],
      nowSeconds: 1000,
    });
    expect(s.displayWindow).toBeDefined();
  });

  it("still applies margin from display value when points array is empty", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 1,
      points: [],
      nowSeconds: 1000,
    });
    expect(s.displayMin).not.toBeNaN();
    expect(s.displayMax).not.toBeNaN();
  });

  it("includes reference line in range", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: false,
      referenceValue: 500,
      targetValue: 10,
      points: [{ time: 1000, value: 10 }],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThanOrEqual(10);
  });

  it("applies exaggerate min range branch", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: true,
      referenceValue: undefined,
      targetValue: 5,
      points: [
        { time: 1000, value: 10 },
        { time: 1001, value: 10.001 },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).not.toBeNaN();
  });

  it("applies margin when raw range exceeds minRange", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 50,
      points: [
        { time: 1000, value: 0 },
        { time: 1001, value: 100 },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThan(s.displayMin);
  });

  it("lerps displayMin inward when tMin is greater", () => {
    const s = { ...baseState(), displayMin: 100, displayMax: 200 };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.3,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 50,
      points: [
        { time: 1000, value: 10 },
        { time: 1001, value: 20 },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBeLessThan(100);
  });

  it("lerps displayMax inward when tMax is smaller", () => {
    const s = { ...baseState(), displayMin: 0, displayMax: 5 };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.3,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 50,
      points: [
        { time: 1000, value: 40 },
        { time: 1001, value: 50 },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThan(5);
  });

  it("snaps displayMin down when tMin is below", () => {
    const s = {
      ...baseState(),
      displayValue: 50,
      displayMin: 40,
      displayMax: 60,
    };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 50,
      points: [
        { time: 990, value: 5 },
        { time: 995, value: 5 },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBeLessThan(40);
  });

  it("snaps displayMax up when tMax is above", () => {
    const s = {
      ...baseState(),
      displayValue: 50,
      displayMin: 40,
      displayMax: 55,
    };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 50,
      points: [
        { time: 990, value: 90 },
        { time: 995, value: 95 },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThan(55);
  });

  it("binary searches with many points in window", () => {
    const s = baseState();
    const points = Array.from({ length: 50 }, (_, i) => ({
      time: 900 + i * 0.2,
      value: i * 0.1,
    }));
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 2,
      points,
      nowSeconds: 910,
    });
    expect(s.displayMin).not.toBeNaN();
  });

  it("uses minRange fallback when rawRange is zero (exaggerate on)", () => {
    const s = { ...baseState(), displayValue: 7 };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: true,
      referenceValue: undefined,
      targetValue: 7,
      points: [
        { time: 1000, value: 7 },
        { time: 1001, value: 7 },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThan(s.displayMin);
  });

  it("uses minRange fallback when rawRange is zero (exaggerate off)", () => {
    const s = { ...baseState(), displayValue: 7 };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 7,
      points: [
        { time: 1000, value: 7 },
        { time: 1001, value: 7 },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThan(s.displayMin);
  });

  it("skips y-range block when extrema stay invalid (NaN display value)", () => {
    const s = { ...baseState(), displayValue: NaN };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 10,
      points: [],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBe(0);
    expect(s.displayMax).toBe(1);
  });

  it("uses default clock when nowSeconds is omitted", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 1,
      points: [{ time: 1_700_000_000, value: 1 }],
    });
    expect(s.timestamp).toBeGreaterThan(1e8);
  });

  it("does not move bounds when reference is inside data span", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: false,
      referenceValue: 25,
      targetValue: 20,
      points: [
        { time: 1000, value: 10 },
        { time: 1001, value: 40 },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBeLessThanOrEqual(10);
    expect(s.displayMax).toBeGreaterThanOrEqual(40);
  });

  it("handles reference line below computed range", () => {
    const s = {
      ...baseState(),
      displayValue: 10,
      displayMin: 0,
      displayMax: 20,
    };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: false,
      referenceValue: -100,
      targetValue: 10,
      points: [{ time: 990, value: 5 }],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBeLessThanOrEqual(-100);
  });

  it("includes referenceValues array in range", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: false,
      referenceValue: undefined,
      referenceValues: [500, -100],
      targetValue: 10,
      points: [{ time: 1000, value: 10 }],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThan(100);
    expect(s.displayMin).toBeLessThan(0);
  });

  it("folds a threshold series' window min/max into the range (includeInRange)", () => {
    const s = baseState();
    // Data sits at ~10; the threshold staircase spans 200..300 inside the
    // window [970, 1000] — the range must expand to keep it on-plot.
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.2,
      exaggerate: false,
      referenceValue: undefined,
      thresholdRangePoints: [
        { time: 980, value: 200 },
        { time: 990, value: 300 },
      ],
      targetValue: 10,
      points: [{ time: 1000, value: 10 }],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeGreaterThanOrEqual(300 * 0.2 /* one lerp step */);
    // Re-tick to convergence: the target max must cover the threshold.
    for (let i = 0; i < 200; i++) {
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        thresholdRangePoints: [
          { time: 980, value: 200 },
          { time: 990, value: 300 },
        ],
        targetValue: 10,
        points: [{ time: 1000, value: 10 }],
        nowSeconds: 1000,
      });
    }
    expect(s.displayMax).toBeGreaterThanOrEqual(300);
  });

  it("skips an off-window threshold series when extendToNow is false", () => {
    const run = (extend: boolean) => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        // Series ended before the window start (970) …
        thresholdRangePoints: [
          { time: 900, value: 500 },
          { time: 940, value: 500 },
        ],
        thresholdRangeExtendToNow: extend,
        targetValue: 10,
        points: [{ time: 1000, value: 10 }],
        nowSeconds: 1000,
      });
      return s.displayMax;
    };
    // … so with extension it still holds 500 into the window and expands the
    // range; without it, the range fits the data alone.
    expect(run(true)).toBeGreaterThanOrEqual(500);
    expect(run(false)).toBeLessThan(100);
  });

  it("skips a not-yet-started threshold series when extendToStart is false", () => {
    const run = (extend: boolean) => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        thresholdRangePoints: [{ time: 1100, value: 500 }],
        thresholdRangeExtendToStart: extend,
        targetValue: 10,
        points: [{ time: 1000, value: 10 }],
        nowSeconds: 1000,
      });
      return s.displayMax;
    };
    expect(run(true)).toBeGreaterThanOrEqual(500);
    expect(run(false)).toBeLessThan(100);
  });

  it("clamps the lower bound to 0 when nonNegative", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      nonNegative: true,
      targetValue: 0,
      points: [
        { time: 1000, value: 0 },
        { time: 1001, value: 0 },
      ],
      nowSeconds: 1000,
    });
    expect(s.displayMin).toBe(0);
  });

  it("caps the upper bound at maxValue", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      maxValue: 100,
      targetValue: 50,
      points: [{ time: 1000, value: 200 }],
      nowSeconds: 1000,
    });
    expect(s.displayMax).toBeLessThanOrEqual(100);
  });

  it("applies nowOverride and windowBuffer to the timestamp", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      nowOverride: 5000,
      windowBuffer: 0.1,
      targetValue: 1,
      points: [{ time: 5000, value: 1 }],
      nowSeconds: 1000,
    });
    // timestamp = nowOverride(5000) + windowBuffer(0.1) * timeWindow(30) = 5003
    expect(s.timestamp).toBe(5003);
  });

  it("adds windowBufferSeconds on top of the fractional buffer", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      nowOverride: 5000,
      windowBuffer: 0.1,
      windowBufferSeconds: 5,
      targetValue: 1,
      points: [{ time: 5000, value: 1 }],
      nowSeconds: 1000,
    });
    // 5000 + 0.1 * 30 + 5 = 5008
    expect(s.timestamp).toBe(5008);
    expect(s.liveEdge).toBe(5008);
  });

  it("ignores a negative windowBufferSeconds", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      nowOverride: 5000,
      windowBufferSeconds: -12,
      targetValue: 1,
      points: [{ time: 5000, value: 1 }],
      nowSeconds: 1000,
    });
    expect(s.timestamp).toBe(5000);
  });

  it.each([
    { windowBuffer: undefined, padding: 5 },
    { windowBuffer: 0.1, padding: 8 },
  ])("preserves $padding seconds of live padding as the clock advances", ({ windowBuffer, padding }) => {
    const s = baseState();
    for (const nowSeconds of [1000, 1003, 1012]) {
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.08,
        exaggerate: false,
        referenceValue: undefined,
        windowBuffer,
        windowBufferSeconds: 5,
        targetValue: 1,
        points: [{ time: nowSeconds, value: 1 }],
        nowSeconds,
      });
      expect(s.timestamp).toBeCloseTo(nowSeconds + padding, 10);
      expect(s.liveEdge).toBeCloseTo(nowSeconds + padding, 10);
      expect(s.displayWindow).toBe(30);
    }
  });

  it("freezes timestamp when paused=true", () => {
    const s = { ...baseState(), timestamp: 999 };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 1,
      points: [],
      nowSeconds: 5000,
      paused: true,
    });
    expect(s.timestamp).toBe(999);
  });

  it("still lerps displayWindow when paused=true", () => {
    const s = { ...baseState(), displayWindow: 30 };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 60,
      smoothing: 0.5,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 1,
      points: [],
      nowSeconds: 1001,
      paused: true,
    });
    expect(s.displayWindow).toBeGreaterThan(30);
    expect(s.displayWindow).toBeLessThan(60);
  });

  // ── Pinch-zoom (viewWindow) ──────────────────────────────────────────────
  describe("pinch-zoom", () => {
    function zinput(
      extra: Partial<Parameters<typeof tickLiveChartEngineFrame>[1]>,
    ) {
      return {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.5,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 1,
        points: [],
        nowSeconds: 1000,
        ...extra,
      };
    }

    it("eases displayWindow toward viewWindow when set (zoom in)", () => {
      const s = { ...baseState(), displayWindow: 30 };
      tickLiveChartEngineFrame(s, zinput({ viewWindow: 10 }));
      // lerps from 30 toward 10 ⇒ between the two, below the configured 30.
      expect(s.displayWindow).toBeLessThan(30);
      expect(s.displayWindow).toBeGreaterThan(10);
    });

    it("eases displayWindow toward viewWindow when set (zoom out)", () => {
      const s = { ...baseState(), displayWindow: 30 };
      tickLiveChartEngineFrame(s, zinput({ viewWindow: 90 }));
      expect(s.displayWindow).toBeGreaterThan(30);
      expect(s.displayWindow).toBeLessThan(90);
    });

    it("follows the configured timeWindow when viewWindow is null/undefined", () => {
      const sNull = { ...baseState(), displayWindow: 10 };
      tickLiveChartEngineFrame(sNull, zinput({ viewWindow: null }));
      expect(sNull.displayWindow).toBeGreaterThan(10); // toward 30

      const sUndef = { ...baseState(), displayWindow: 10 };
      tickLiveChartEngineFrame(sUndef, zinput({}));
      expect(sUndef.displayWindow).toBe(sNull.displayWindow);
    });

    it("zoom and pan compose: freezes the right edge AND narrows the window", () => {
      const s = { ...baseState(), displayWindow: 30 };
      tickLiveChartEngineFrame(s, zinput({ viewEnd: 950, viewWindow: 10 }));
      expect(s.timestamp).toBe(950); // right edge frozen by the pan
      expect(s.displayWindow).toBeLessThan(30); // window narrowed by the zoom
    });
  });

  // ── Time-scroll (viewEnd / liveEdge) ─────────────────────────────────────
  describe("time-scroll", () => {
    function input(extra: Partial<Parameters<typeof tickLiveChartEngineFrame>[1]>) {
      return {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.08,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 1,
        points: [],
        nowSeconds: 1000,
        ...extra,
      };
    }

    it("exposes the live edge (now + windowBuffer*timeWindow) each frame", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, input({ windowBuffer: 0.1 }));
      // liveEdge = 1000 + 0.1 * 30 = 1003; following ⇒ timestamp tracks it.
      expect(s.liveEdge).toBe(1003);
      expect(s.timestamp).toBe(1003);
    });

    it("freezes the right edge at viewEnd when scrolled back in time", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, input({ viewEnd: 950 }));
      expect(s.timestamp).toBe(950); // frozen at the requested absolute time
      expect(s.liveEdge).toBe(1000); // live edge keeps tracking "now"
    });

    it("follows the live edge once viewEnd catches up to it", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, input({ viewEnd: 1000 })); // == liveEdge
      expect(s.timestamp).toBe(1000);
      const s2 = baseState();
      tickLiveChartEngineFrame(s2, input({ viewEnd: 1100 })); // past liveEdge
      expect(s2.timestamp).toBe(1000);
    });

    it("treats viewEnd null as following", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, input({ viewEnd: null }));
      expect(s.timestamp).toBe(1000);
    });

    // timeScroll.overscroll: with allowFutureViewEnd the gestures may park the
    // right edge past the live edge (blank future space) and the engine must
    // honor it — without the flag a future edge falls through to following.
    it("freezes at a future viewEnd when allowFutureViewEnd is set", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({ viewEnd: 1100, allowFutureViewEnd: true }),
      );
      expect(s.timestamp).toBe(1100); // parked past live
      expect(s.liveEdge).toBe(1000); // live edge keeps tracking "now"
    });

    it("ignores a future viewEnd when allowFutureViewEnd is off", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({ viewEnd: 1100, allowFutureViewEnd: false }),
      );
      expect(s.timestamp).toBe(1000); // classic clamp: follow live
    });

    it("keeps the strand-guard with allowFutureViewEnd (edge before first point)", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({
          viewEnd: 950,
          allowFutureViewEnd: true,
          points: [{ time: 980, value: 1 }],
        }),
      );
      expect(s.timestamp).toBe(1000); // 950 < firstTime 980 ⇒ follow live
    });

    it("lets viewEnd override paused (pan wins over freeze)", () => {
      const s = { ...baseState(), timestamp: 999 };
      tickLiveChartEngineFrame(s, input({ viewEnd: 950, paused: true }));
      expect(s.following).toBe(false);
      expect(s.timestamp).toBe(950);
    });

    // #164: the "return to live" glide. With viewEnd cleared, the right edge
    // interpolates from returnFrom to the live edge by returnT (0→1).
    it("starts the return glide at the frozen edge (returnT=0)", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, input({ returnFrom: 950, returnT: 0 }));
      expect(s.timestamp).toBe(950); // lerp(950, 1000, 0)
    });

    it("eases the right edge toward live mid-glide (returnT=0.5)", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, input({ returnFrom: 950, returnT: 0.5 }));
      expect(s.following).toBe(false);
      expect(s.timestamp).toBe(975); // lerp(950, 1000, 0.5)
    });

    it("lands exactly on the live edge when the glide completes (returnT=1)", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, input({ returnFrom: 950, returnT: 1 }));
      expect(s.following).toBe(true);
      expect(s.timestamp).toBe(1000); // pinned to live, no end-snap
    });

    it("a frozen viewEnd still wins over an in-flight glide", () => {
      // While actually scrolled back, viewEnd takes precedence over returnT.
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({ viewEnd: 950, returnFrom: 900, returnT: 0.5 }),
      );
      expect(s.timestamp).toBe(950);
    });

    // #164: a frozen edge stranded before the first data point follows live
    // instead of rendering an empty plot (the differing-span repro).
    it("follows live when the frozen edge precedes the first line point", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({ viewEnd: 950, points: [{ time: 980, value: 1 }] }),
      );
      expect(s.timestamp).toBe(1000); // 950 < firstTime 980 ⇒ follow live
    });

    it("freezes when the edge sits at or after the first line point", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({ viewEnd: 950, points: [{ time: 940, value: 1 }] }),
      );
      expect(s.timestamp).toBe(950); // 950 >= firstTime 940 ⇒ frozen
    });

    it("follows live when the frozen edge precedes the first candle", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({
          viewEnd: 950,
          mode: "candle",
          candles: [{ time: 980, open: 1, high: 2, low: 0.5, close: 1.5 }],
          liveCandle: null,
        }),
      );
      expect(s.timestamp).toBe(1000); // 950 < firstCandle 980 ⇒ follow live
    });

    // edgeValue — the price at the window's right edge (for a followViewEdge badge).
    it("edgeValue tracks the live value while following", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({
          targetValue: 50,
          points: [{ time: 1000, value: 50 }],
          smoothing: 0.5,
        }),
      );
      expect(s.edgeValue).toBe(s.displayValue);
    });

    it("edgeValue tracks the last visible point when scrolled back (line)", () => {
      const s = { ...baseState(), edgeValue: 0, displayValue: 999 };
      tickLiveChartEngineFrame(
        s,
        input({
          viewEnd: 950,
          smoothing: 1,
          points: [
            { time: 940, value: 42 }, // last visible (<= viewEnd 950)
            { time: 1010, value: 777 }, // future — excluded from the edge
          ],
        }),
      );
      expect(s.edgeValue).toBeGreaterThan(0);
      expect(s.edgeValue).toBeLessThanOrEqual(42); // toward 42, not 999 / 777
    });

    it("edgeValue tracks the last visible candle close when scrolled back", () => {
      const s = { ...baseState(), edgeValue: 0, displayValue: 999 };
      tickLiveChartEngineFrame(
        s,
        input({
          viewEnd: 950,
          smoothing: 1,
          mode: "candle",
          candles: [
            { time: 940, open: 40, high: 45, low: 38, close: 42 },
            { time: 1010, open: 700, high: 800, low: 600, close: 777 },
          ],
          liveCandle: null,
        }),
      );
      expect(s.edgeValue).toBeGreaterThan(0);
      expect(s.edgeValue).toBeLessThanOrEqual(42);
    });

    // Y-range while scrolled back: only the data inside the frozen window may
    // shape displayMin/Max — newer points, the live candle, and the live value
    // all sit past the frozen right edge and must not stretch the axis.
    it("excludes points after the frozen edge from the Y range (line)", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({
          viewEnd: 950,
          snap: true,
          points: [
            { time: 940, value: 10 },
            { time: 945, value: 12 }, // in-window extrema: 10..12
            { time: 990, value: 1000 }, // after the frozen edge — excluded
          ],
        }),
      );
      expect(s.displayMax).toBeLessThan(100); // ≈12 + margin, not ≈1000
      expect(s.extremaMaxValue).toBe(12);
      expect(s.extremaMinValue).toBe(10);
    });

    it("excludes the live value from the Y range while scrolled back", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({
          viewEnd: 950,
          snap: true,
          targetValue: 500, // live price far above the visible history
          points: [
            { time: 940, value: 10 },
            { time: 945, value: 12 },
          ],
        }),
      );
      expect(s.displayValue).toBe(500); // still tracks live…
      expect(s.displayMax).toBeLessThan(100); // …but doesn't stretch the range
    });

    it("excludes a live candle past the frozen edge from the Y range", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({
          viewEnd: 950,
          snap: true,
          targetValue: 12,
          mode: "candle",
          candles: [{ time: 940, open: 10, high: 12, low: 9, close: 11 }],
          liveCandle: { time: 990, open: 900, high: 1000, low: 800, close: 950 },
        }),
      );
      expect(s.displayMax).toBeLessThan(100); // ≈12 + margin, not ≈1000
    });

    it("still includes the live candle in the Y range while following", () => {
      const s = baseState();
      tickLiveChartEngineFrame(
        s,
        input({
          snap: true,
          targetValue: 950,
          mode: "candle",
          candles: [{ time: 940, open: 10, high: 12, low: 9, close: 11 }],
          liveCandle: { time: 990, open: 900, high: 1000, low: 800, close: 950 },
        }),
      );
      expect(s.displayMax).toBeGreaterThanOrEqual(1000);
    });
  });

  // ── Extrema tracking (for "extrema"-positioned axis labels) ──────────────
  describe("extrema tracking", () => {
    it("records the value + time of the lowest and highest point (line mode)", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.2,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 30,
        points: [
          { time: 980, value: 30 },
          { time: 985, value: 10 }, // the low
          { time: 990, value: 55 }, // the high
          { time: 995, value: 40 },
        ],
        nowSeconds: 1000,
      });
      expect(s.extremaMinValue).toBe(10);
      expect(s.extremaMinTime).toBe(985);
      expect(s.extremaMaxValue).toBe(55);
      expect(s.extremaMaxTime).toBe(990);
    });

    it("ignores the live value / reference when picking extrema", () => {
      const s = { ...baseState(), displayValue: 999 };
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.2,
        exaggerate: false,
        referenceValue: -999,
        targetValue: 50,
        points: [{ time: 990, value: 42 }],
        nowSeconds: 1000,
      });
      // The display value (999) and reference (-999) widen the Y range but are
      // NOT data points, so the extrema stay on the single real point.
      expect(s.extremaMinValue).toBe(42);
      expect(s.extremaMaxValue).toBe(42);
      expect(s.extremaMinTime).toBe(990);
      expect(s.extremaMaxTime).toBe(990);
    });

    it("reports NaN extrema when the window holds no points (line mode)", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 0.2,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 1,
        points: [],
        nowSeconds: 1000,
      });
      expect(s.extremaMinValue).toBeNaN();
      expect(s.extremaMaxValue).toBeNaN();
      expect(s.extremaMinTime).toBeNaN();
      expect(s.extremaMaxTime).toBeNaN();
    });

    it("tracks extrema from candle low/high + the live candle (candle mode)", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 105,
        points: [],
        nowSeconds: 1000,
        mode: "candle",
        candles: [{ time: 980, open: 100, high: 120, low: 80, close: 110 }],
        liveCandle: { time: 995, open: 110, high: 130, low: 70, close: 125 },
      });
      // Lowest low (70) is on the live candle; highest high (130) too.
      expect(s.extremaMinValue).toBe(70);
      expect(s.extremaMinTime).toBe(995);
      expect(s.extremaMaxValue).toBe(130);
      expect(s.extremaMaxTime).toBe(995);
    });
  });

  // ── Candle mode ────────────────────────────────────────────────────────
  describe("candle mode Y range", () => {
    it("computes displayMin/Max from candle low/high", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 105,
        points: [],
        nowSeconds: 1000,
        mode: "candle",
        candles: [{ time: 980, open: 100, high: 120, low: 80, close: 110 }],
        liveCandle: null,
      });
      expect(s.displayMin).toBeLessThan(80);
      expect(s.displayMax).toBeGreaterThan(120);
    });

    it("frames a bridged historical gap without reporting synthetic extrema", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 500,
        points: [],
        nowSeconds: 1100,
        viewEnd: 990,
        mode: "candle",
        candles: [{ time: 900, open: 98, high: 102, low: 97, close: 100 }],
        liveCandle: null,
        candleGaps: [{ from: 960, to: 1020, kind: "unavailable" }],
        candleGapBridgeUnavailable: true,
      });
      expect(s.displayMin).toBeLessThan(100);
      expect(s.displayMax).toBeGreaterThan(100);
      expect(s.displayMax).toBeLessThan(200);
      expect(s.extremaMinValue).toBeNaN();
      expect(s.extremaMaxValue).toBeNaN();
    });

    it("includes liveCandle in Y range", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 105,
        points: [],
        nowSeconds: 1000,
        mode: "candle",
        candles: [{ time: 980, open: 100, high: 110, low: 90, close: 105 }],
        liveCandle: { time: 1000, open: 105, high: 130, low: 85, close: 120 },
      });
      expect(s.displayMin).toBeLessThan(85);
      expect(s.displayMax).toBeGreaterThan(130);
    });

    it("targets liveCandle.close for displayValue", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 50,
        points: [],
        nowSeconds: 1000,
        mode: "candle",
        candles: [],
        liveCandle: { time: 990, open: 100, high: 120, low: 80, close: 115 },
      });
      expect(s.displayValue).toBeGreaterThan(0);
    });

    it("uses line mode Y range when mode is 'line'", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 50,
        points: [{ time: 1000, value: 50 }],
        nowSeconds: 1000,
        mode: "line",
        candles: [{ time: 980, open: 100, high: 200, low: 10, close: 105 }],
      });
      expect(s.displayMax).toBeLessThan(200);
    });

    it("excludes candles before the visible window", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 105,
        points: [],
        nowSeconds: 1000,
        mode: "candle",
        candles: [
          { time: 900, open: 1, high: 500, low: 0, close: 2 },
          { time: 990, open: 100, high: 110, low: 90, close: 105 },
        ],
        liveCandle: null,
      });
      expect(s.displayMax).toBeLessThan(500);
    });

    it("excludes future candles beyond timestamp", () => {
      const s = baseState();
      tickLiveChartEngineFrame(s, {
        dt: 16.67,
        canvasWidth: 200,
        canvasHeight: 100,
        timeWindow: 30,
        smoothing: 1,
        exaggerate: false,
        referenceValue: undefined,
        targetValue: 105,
        points: [],
        nowSeconds: 1000,
        mode: "candle",
        candles: [
          { time: 990, open: 100, high: 110, low: 90, close: 105 },
          { time: 1010, open: 105, high: 999, low: 1, close: 500 },
        ],
        liveCandle: null,
      });
      expect(s.displayMax).toBeLessThan(999);
    });
  });
});

describe("tickLiveChartEngineFrame adaptiveSpeedBoost", () => {
  function run(adaptiveSpeedBoost?: number) {
    const s = {
      displayValue: 0,
      displayMin: 0,
      displayMax: 10,
      displayWindow: 30,
      timestamp: 1000,
      liveEdge: 0,
      edgeValue: 0,
      extremaMinValue: NaN,
      extremaMaxValue: NaN,
      extremaMinTime: NaN,
      extremaMaxTime: NaN,
    };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      adaptiveSpeedBoost,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 5,
      points: [{ time: 1000, value: 5 }],
      nowSeconds: 1000,
    });
    return s.displayValue;
  }

  it("converges faster with a larger boost", () => {
    const none = run(0);
    const big = run(1);
    expect(big).toBeGreaterThan(none);
  });

  it("defaults to the motion-metrics boost when omitted", () => {
    // Omitted (0.12 default) sits between no boost (0) and a large boost (1).
    const omitted = run(undefined);
    expect(omitted).toBeGreaterThan(run(0));
    expect(omitted).toBeLessThan(run(1));
  });
});

describe("tickLiveChartEngineFrame — snap (one-shot settle)", () => {
  it("snaps window, range, and value straight to target in one frame", () => {
    // Window far from the target (60→30) and range far from the data (0..1
    // around a 100-value point): with snap the frame lands exactly, no easing.
    const s = {
      ...baseState(),
      displayValue: 0,
      displayMin: 0,
      displayMax: 1,
      displayWindow: 60,
    };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 100,
      points: [{ time: 1000, value: 100 }],
      nowSeconds: 1000,
      snap: true,
    });
    expect(s.displayValue).toBe(100);
    expect(s.displayWindow).toBe(30);
    // Range jumps to bracket the data point (≈95..105) instead of easing from 0..1.
    expect(s.displayMin).toBeGreaterThan(1);
    expect(s.displayMin).toBeLessThanOrEqual(100);
    expect(s.displayMax).toBeGreaterThanOrEqual(100);
  });

  it("snaps a shrinking range/window that would otherwise lerp (the zoom-in case)", () => {
    // Without snap, displayMax shrinking from 1000 and displayWindow from 60
    // only ease a fraction per frame; with snap they reach target immediately.
    const input = {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 100,
      points: [{ time: 1000, value: 100 }],
      nowSeconds: 1000,
    };
    const eased = {
      ...baseState(),
      displayValue: 100,
      displayMin: 0,
      displayMax: 1000,
      displayWindow: 60,
    };
    tickLiveChartEngineFrame(eased, input);
    expect(eased.displayWindow).toBeGreaterThan(30); // still easing toward 30
    expect(eased.displayMax).toBeGreaterThan(200); // still far from ≈105

    const snapped = {
      ...baseState(),
      displayValue: 100,
      displayMin: 0,
      displayMax: 1000,
      displayWindow: 60,
    };
    tickLiveChartEngineFrame(snapped, { ...input, snap: true });
    expect(snapped.displayWindow).toBe(30);
    expect(snapped.displayMax).toBeLessThan(200); // snapped down to bracket the data
  });

  it("snaps edgeValue to the right-edge value when scrolled back", () => {
    // Scrolled back (viewEnd in the past): edgeValue tracks the last visible
    // point's value. With snap it jumps there instead of easing from 0.
    const s = { ...baseState(), edgeValue: 0, displayValue: 50 };
    tickLiveChartEngineFrame(s, {
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.08,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 50,
      points: [
        { time: 960, value: 20 },
        { time: 980, value: 40 },
      ],
      nowSeconds: 1000,
      viewEnd: 985, // < liveEdge(1000) and ≥ firstDataTime(960) → scrolled back
      snap: true,
    });
    expect(s.timestamp).toBe(985);
    expect(s.edgeValue).toBe(40);
  });

  describe("yRangeScale", () => {
    const scaleInput = (over: Record<string, unknown> = {}) => ({
      dt: 16.67,
      canvasWidth: 200,
      canvasHeight: 100,
      timeWindow: 30,
      smoothing: 0.3,
      exaggerate: false,
      referenceValue: undefined,
      targetValue: 50,
      points: [
        { time: 990, value: 40 },
        { time: 995, value: 60 },
      ],
      nowSeconds: 1000,
      ...over,
    });

    it("stretches the fitted range around its midpoint", () => {
      const auto = baseState();
      tickLiveChartEngineFrame(auto, scaleInput({ snap: true }));
      const scaled = baseState();
      tickLiveChartEngineFrame(scaled, scaleInput({ snap: true, yRangeScale: 2 }));
      expect(scaled.displayMax - scaled.displayMin).toBeCloseTo(
        2 * (auto.displayMax - auto.displayMin),
      );
      expect((scaled.displayMin + scaled.displayMax) / 2).toBeCloseTo(
        (auto.displayMin + auto.displayMax) / 2,
      );
    });

    it("snaps to the scaled range while the scale is moving", () => {
      const auto = baseState();
      tickLiveChartEngineFrame(auto, scaleInput({ snap: true }));
      const shrunk = baseState();
      tickLiveChartEngineFrame(shrunk, scaleInput({ snap: true, yRangeScale: 0.5 }));
      // Contracting from the auto fit would normally lerp; a moving scale
      // (lastYRangeScale unset) must track the finger exactly.
      const s = {
        ...baseState(),
        displayValue: 50,
        displayMin: auto.displayMin,
        displayMax: auto.displayMax,
      };
      tickLiveChartEngineFrame(s, scaleInput({ yRangeScale: 0.5 }));
      expect(s.displayMin).toBeCloseTo(shrunk.displayMin);
      expect(s.displayMax).toBeCloseTo(shrunk.displayMax);
    });

    it("eases the fit while the scale is parked", () => {
      const shrunk = baseState();
      tickLiveChartEngineFrame(shrunk, scaleInput({ snap: true, yRangeScale: 0.5 }));
      const narrower = scaleInput({
        yRangeScale: 0.5,
        points: [
          { time: 990, value: 45 },
          { time: 995, value: 55 },
        ],
        targetValue: 50,
      });
      const target = baseState();
      tickLiveChartEngineFrame(target, { ...narrower, snap: true });
      const s = {
        ...baseState(),
        displayValue: 50,
        displayMin: shrunk.displayMin,
        displayMax: shrunk.displayMax,
        lastYRangeScale: 0.5,
      };
      tickLiveChartEngineFrame(s, narrower);
      expect(s.displayMin).toBeGreaterThan(shrunk.displayMin);
      expect(s.displayMin).toBeLessThan(target.displayMin);
    });

    it("eases back to the auto fit on reset to 1", () => {
      const auto = baseState();
      tickLiveChartEngineFrame(auto, scaleInput({ snap: true }));
      const scaled = baseState();
      tickLiveChartEngineFrame(scaled, scaleInput({ snap: true, yRangeScale: 2 }));
      const s = {
        ...baseState(),
        displayValue: 50,
        displayMin: scaled.displayMin,
        displayMax: scaled.displayMax,
        lastYRangeScale: 2,
      };
      tickLiveChartEngineFrame(s, scaleInput({ yRangeScale: 1 }));
      expect(s.displayMax).toBeLessThan(scaled.displayMax);
      expect(s.displayMax).toBeGreaterThan(auto.displayMax);
    });

    it.each([0, -1, NaN, Infinity, -Infinity, Number.MIN_VALUE, Number.MAX_VALUE])(
      "falls back to auto-fit for an invalid scale (%s)",
      (yRangeScale) => {
        const auto = baseState();
        tickLiveChartEngineFrame(auto, scaleInput({ snap: true }));
        const invalid = baseState();
        tickLiveChartEngineFrame(
          invalid,
          scaleInput({ snap: true, yRangeScale }),
        );
        expect(invalid.displayMin).toBe(auto.displayMin);
        expect(invalid.displayMax).toBe(auto.displayMax);
        expect(invalid.displayMax).toBeGreaterThan(invalid.displayMin);
        expect(Number.isFinite(invalid.displayMin)).toBe(true);
        expect(Number.isFinite(invalid.displayMax)).toBe(true);
        expect(invalid.lastYRangeScale).toBe(1);
      },
    );

    it("caps zoom-out at the zero floor on nonNegative charts", () => {
      const auto = baseState();
      tickLiveChartEngineFrame(
        auto,
        scaleInput({ snap: true, nonNegative: true }),
      );
      const mid = (auto.displayMin + auto.displayMax) / 2;
      const scaled = baseState();
      tickLiveChartEngineFrame(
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
      const auto = baseState();
      tickLiveChartEngineFrame(
        auto,
        scaleInput({ snap: true, nonNegative: true }),
      );
      const scaled = baseState();
      tickLiveChartEngineFrame(
        scaled,
        scaleInput({ snap: true, nonNegative: true, yRangeScale: 1.5 }),
      );
      expect(scaled.displayMax - scaled.displayMin).toBeCloseTo(
        1.5 * (auto.displayMax - auto.displayMin),
      );
    });
  });
});

describe("tickLiveChartEngineFrame — minRange", () => {
  const rangeInput = (over: Record<string, unknown> = {}) => ({
    dt: 16.67,
    canvasWidth: 200,
    canvasHeight: 100,
    timeWindow: 30,
    smoothing: 0.3,
    exaggerate: false,
    referenceValue: undefined,
    snap: true,
    targetValue: 87000.3,
    points: [
      { time: 990, value: 87000 },
      { time: 995, value: 87000.2 },
    ],
    nowSeconds: 1000,
    ...over,
  });

  it("widens a near-flat fit to the floor, centred on the data", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, rangeInput({ minRange: 4 }));
    expect(s.displayMax - s.displayMin).toBeCloseTo(4);
    expect((s.displayMin + s.displayMax) / 2).toBeCloseTo(87000.15);
  });

  it("leaves a fit already wider than the floor untouched", () => {
    const auto = baseState();
    tickLiveChartEngineFrame(auto, rangeInput());
    const floored = baseState();
    tickLiveChartEngineFrame(floored, rangeInput({ minRange: 0.1 }));
    expect(floored.displayMin).toBe(auto.displayMin);
    expect(floored.displayMax).toBe(auto.displayMax);
  });

  it.each([0, -4, NaN, Infinity])("ignores a minRange of %p", (minRange) => {
    const auto = baseState();
    tickLiveChartEngineFrame(auto, rangeInput());
    const floored = baseState();
    tickLiveChartEngineFrame(floored, rangeInput({ minRange }));
    expect(floored.displayMin).toBe(auto.displayMin);
    expect(floored.displayMax).toBe(auto.displayMax);
  });

  it("slides the span up off the zero floor on nonNegative charts", () => {
    const s = baseState();
    tickLiveChartEngineFrame(
      s,
      rangeInput({
        minRange: 10,
        nonNegative: true,
        targetValue: 1,
        points: [{ time: 990, value: 1 }],
      }),
    );
    expect(s.displayMin).toBe(0);
    expect(s.displayMax).toBeCloseTo(10);
  });

  it("slides the span down under maxValue", () => {
    const s = baseState();
    tickLiveChartEngineFrame(
      s,
      rangeInput({
        minRange: 0.5,
        maxValue: 1,
        targetValue: 0.99,
        points: [{ time: 990, value: 1 }],
      }),
    );
    expect(s.displayMax).toBe(1);
    expect(s.displayMin).toBeCloseTo(0.5);
  });

  it.each([
    { value: 0, nonNegative: true, maxValue: undefined, min: 0, max: 0.3 },
    { value: 1, nonNegative: false, maxValue: 1, min: 0.7, max: 1 },
  ])("keeps the floor when a bound clips an otherwise wider fit: %p", (bounds) => {
    const s = baseState();
    tickLiveChartEngineFrame(s, rangeInput({
      minRange: 0.3,
      targetValue: bounds.value,
      points: [{ time: 990, value: bounds.value }],
      nonNegative: bounds.nonNegative,
      maxValue: bounds.maxValue,
    }));
    expect(s.displayMin).toBeCloseTo(bounds.min);
    expect(s.displayMax).toBeCloseTo(bounds.max);
  });

  it("lets hard bounds win over an impossible floor, then applies manual zoom", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, rangeInput({
      minRange: 2, nonNegative: true, maxValue: 1, yRangeScale: 0.5,
      targetValue: 0.5, points: [{ time: 990, value: 0.5 }],
    }));
    expect(s.displayMin).toBeCloseTo(0.25);
    expect(s.displayMax).toBeCloseTo(0.75);
  });

  it("keeps a finite midpoint for large finite prices", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, rangeInput({
      minRange: 4e307, targetValue: 1e308,
      points: [{ time: 990, value: 9e307 }],
    }));
    expect(Number.isFinite(s.displayMin)).toBe(true);
    expect(Number.isFinite(s.displayMax)).toBe(true);
    expect((s.displayMax - s.displayMin) / 4e307).toBeCloseTo(1);
  });

  it("ignores a finite floor whose widened bounds would overflow", () => {
    const props = { targetValue: 1e308, points: [{ time: 990, value: 9e307 }] };
    const auto = baseState();
    const floored = baseState();
    tickLiveChartEngineFrame(auto, rangeInput(props));
    tickLiveChartEngineFrame(floored, rangeInput({ ...props, minRange: Number.MAX_VALUE }));
    expect(floored.displayMin).toBe(auto.displayMin);
    expect(floored.displayMax).toBe(auto.displayMax);
  });

  it("lets yRangeScale zoom in past the floor", () => {
    const s = baseState();
    tickLiveChartEngineFrame(s, rangeInput({ minRange: 4, yRangeScale: 0.5 }));
    expect(s.displayMax - s.displayMin).toBeCloseTo(2);
  });
});
