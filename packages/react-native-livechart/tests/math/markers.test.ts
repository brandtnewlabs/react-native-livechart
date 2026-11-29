import {
  advanceTimestampByPixel,
  tickLiveChartEngineFrame,
  type EngineTickMutable,
} from "../../src/core/liveChartEngineTick";
import {
  markersSignature,
  nearestMarkerIndex,
  projectMarkers,
  projectPoint,
  type ProjectedMarker,
} from "../../src/math/markers";
import type { Marker, SeriesConfig } from "../../src/types";

const BASE = {
  canvasWidth: 400,
  canvasHeight: 300,
  padTop: 12,
  padBottom: 28,
  padLeft: 12,
  padRight: 80,
  timestamp: 1000,
  displayWindow: 30,
  displayMin: 0,
  displayMax: 100,
};

function pm(
  x: number,
  y: number,
  visible: boolean,
  hidden = false,
): ProjectedMarker {
  return { x, y, visible, hidden, isGrouped: false, groupCount: 0, groupRep: -1 };
}

describe("projectMarkers", () => {
  it("projects an absolute-value marker into the chart area", () => {
    const markers: Marker[] = [
      { id: "a", time: 990, kind: "trade", value: 50 },
    ];
    const out: ProjectedMarker[] = [];
    projectMarkers(markers, out, BASE);
    // x = 12 + ((990 - 970)/30)*(308) ; chartW = 400-80-12 = 308
    expect(out[0].visible).toBe(true);
    expect(out[0].x).toBeCloseTo(12 + (20 / 30) * 308);
    // y = 12 + ((100-50)/100)*(300-12-28) = 12 + 0.5*260 = 142
    expect(out[0].y).toBeCloseTo(142);
  });

  it("anchors to a series line by seriesId via interpolation", () => {
    const series: SeriesConfig[] = [
      {
        id: "s1",
        value: 0,
        data: [
          { time: 980, value: 20 },
          { time: 1000, value: 40 },
        ],
      },
    ];
    const markers: Marker[] = [
      { id: "a", time: 990, kind: "winner", seriesId: "s1" },
    ];
    const out: ProjectedMarker[] = [];
    projectMarkers(markers, out, { ...BASE, series });
    // interpolated value at t=990 is 30 → y = 12 + ((100-30)/100)*260 = 194
    expect(out[0].visible).toBe(true);
    expect(out[0].y).toBeCloseTo(194);
  });

  it("reveals a series marker at its presentation time and allows a future event with an explicit value", () => {
    const opts = {
      ...BASE, timestamp: 1100, displayWindow: 130, tipTime: 1000,
      series: [{ id: "s", value: 40, data: [{ time: 1000, value: 40 }, { time: 1050, value: 60 }] }],
    };
    const markers: Marker[] = [
      { id: "sample", time: 1050, kind: "trade", seriesId: "s" },
      { id: "event", time: 1050, kind: "boost", seriesId: "s", value: 20 },
    ];
    const out: ProjectedMarker[] = [];
    // Advance and then rewind the presentation clock while reusing the hit-test buffer.
    for (const tipTime of [1000, 1050, 1000]) {
      const viewport = { ...opts, tipTime, displaySeriesValues: [tipTime === 1050 ? 60 : 40] };
      projectMarkers(markers, out, viewport);
      const glyph = projectPoint(1050, undefined, "s", viewport);
      expect(out[0].visible).toBe(tipTime === 1050);
      expect(glyph.visible).toBe(out[0].visible);
      expect(out[1].visible).toBe(true);
      const x = out[1].x;
      const sampleY = BASE.padTop + 0.4 * (BASE.canvasHeight - BASE.padTop - BASE.padBottom);
      expect(nearestMarkerIndex(out, x, sampleY, 5)).toBe(tipTime === 1050 ? 0 : -1);
      expect(nearestMarkerIndex(out, x, out[1].y, 5)).toBe(1);
    }
  });

  it.each(["linear", "monotone"] as const)("uses the presented %s segment for drawing and hit testing", curve => {
    const series = [{ id: "s", curve, value: 90, data: [
      { time: 990, value: 10 }, { time: 1010, value: 90 },
    ] }];
    const opts = { ...BASE, series, tipTime: 1000, timestamp: 1100, displayWindow: 130, displaySeriesValues: [30] };
    const out: ProjectedMarker[] = [];
    for (const [time, expectedValue] of [[995, 20], [1000, 30]]) {
      projectMarkers([{ id: "m", time, kind: "trade", seriesId: "s" }], out, opts);
      const glyph = projectPoint(time, undefined, "s", opts);
      const expectedY = BASE.padTop + (1 - expectedValue / 100) * 260;
      expect(glyph.y).toBeCloseTo(expectedY);
      expect(nearestMarkerIndex(out, glyph.x, expectedY, 1)).toBe(0);
    }
    // A live append also eases the last recorded vertex when it matches the feed value.
    const live = { ...opts, tipTime: 1020, smoothRecordedTail: true };
    expect(projectPoint(1010, undefined, "s", live).y).toBeCloseTo(BASE.padTop + 0.7 * 260);
  });

  it("uses the presented tip for the last spline tangent during replay", () => {
    const opts = {
      ...BASE, tipTime: 1000, displaySeriesValues: [0],
      series: [{ id: "s", value: 0, data: [
        { time: 980, value: 0 }, { time: 990, value: 60 }, { time: 1010, value: 180 },
      ] }],
    };
    // The rendered peak (0, 60, 0) has a horizontal tangent at 990.
    // Halfway through either segment, the monotone curve has value 37.5.
    for (const time of [985, 995]) {
      expect(projectPoint(time, undefined, "s", opts).y).toBeCloseTo(174.5);
    }
  });

  it("anchors a value-less marker to the single-series line via lineData", () => {
    const lineData = [
      { time: 980, value: 20 },
      { time: 1000, value: 40 },
    ];
    const markers: Marker[] = [{ id: "a", time: 990, kind: "trade" }];
    const out: ProjectedMarker[] = [];
    projectMarkers(markers, out, { ...BASE, lineData });
    // interpolated value at t=990 is 30 → y = 12 + ((100-30)/100)*260 = 194
    expect(out[0].visible).toBe(true);
    expect(out[0].y).toBeCloseTo(194);
  });

  // Triangle peak so the monotone spline bows off the straight chord: at the
  // midpoint of the rising segment (t=985) the linear chord is v=30 (y≈194) but
  // the monotone cubic is v=37.5 (y≈174.5). These let us tell which interpolant
  // each anchoring path used.
  const PEAK = [
    { time: 980, value: 0 },
    { time: 990, value: 60 },
    { time: 1000, value: 0 },
  ];

  it("anchors lineData markers on the monotone spline by default", () => {
    const markers: Marker[] = [{ id: "a", time: 985, kind: "trade" }];
    const out: ProjectedMarker[] = [];
    projectMarkers(markers, out, { ...BASE, lineData: PEAK });
    expect(out[0].y).toBeCloseTo(174.5); // spline v=37.5
  });

  it("anchors lineData markers on the straight chord when lineLinear", () => {
    const markers: Marker[] = [{ id: "a", time: 985, kind: "trade" }];
    const out: ProjectedMarker[] = [];
    projectMarkers(markers, out, { ...BASE, lineData: PEAK, lineLinear: true });
    expect(out[0].y).toBeCloseTo(194); // linear v=30
  });

  it("anchors seriesId markers on the straight chord when the series is linear", () => {
    const spline: SeriesConfig[] = [{ id: "s1", value: 0, data: PEAK }];
    const linear: SeriesConfig[] = [
      { id: "s1", value: 0, data: PEAK, curve: "linear" },
    ];
    const markers: Marker[] = [{ id: "a", time: 985, kind: "winner", seriesId: "s1" }];
    const splineOut: ProjectedMarker[] = [];
    const linearOut: ProjectedMarker[] = [];
    projectMarkers(markers, splineOut, { ...BASE, series: spline });
    projectMarkers(markers, linearOut, { ...BASE, series: linear });
    expect(splineOut[0].y).toBeCloseTo(174.5); // monotone default
    expect(linearOut[0].y).toBeCloseTo(194); // curve: "linear"
  });

  it("marks invisible when neither value nor a matching series resolves", () => {
    const out: ProjectedMarker[] = [];
    projectMarkers(
      [{ id: "a", time: 990, kind: "trade", seriesId: "missing" }],
      out,
      { ...BASE, series: [] },
    );
    expect(out[0].visible).toBe(false);
  });

  it("culls markers far outside the window", () => {
    const out: ProjectedMarker[] = [];
    projectMarkers([{ id: "a", time: 500, kind: "trade", value: 50 }], out, BASE);
    expect(out[0].visible).toBe(false);
  });

  describe("plot edges", () => {
    // BASE plot: x 12…320 (chartW 308) over the window 970…1000, y 12…272. The
    // right gutter (padRight 80) is where the y-axis labels and live badge sit.
    const PX = 30 / 308; // seconds per px across the plot

    function visibleAt(time: number, value = 50, opts = BASE): boolean {
      const out: ProjectedMarker[] = [];
      projectMarkers([{ id: "a", time, kind: "trade", value }], out, opts);
      return out[0].visible;
    }

    it("hides a marker once its anchor passes the plot's right edge", () => {
      expect(visibleAt(1000 + PX)).toBe(false); // x = 321: 1 px into the gutter
      expect(visibleAt(1000 + 20 * PX)).toBe(false); // over the y-axis labels
    });

    it("hides a marker once its anchor passes the plot's left edge", () => {
      expect(visibleAt(970 - PX)).toBe(false); // x = 11: 1 px into the inset
      expect(visibleAt(970 - 20 * PX)).toBe(false);
    });

    it("keeps a marker anchored exactly on either edge", () => {
      expect(visibleAt(970)).toBe(true); // x = 12
      expect(visibleAt(1000)).toBe(true); // x = 320
    });

    it("keeps a marker stamped now while the live edge trails it", () => {
      // The live edge advances in half-pixel steps: on a 1 h window (9 s per
      // canvas px here) it can trail the clock by ~4.5 s.
      const now = 1004.49;
      const timestamp = advanceTimestampByPixel(1000, now, 3600 / 400);
      expect(timestamp).toBe(1000); // not stepped yet: `now` is past the edge
      const opts = { ...BASE, displayWindow: 3600, timestamp };
      expect(visibleAt(now, 50, opts)).toBe(true);
    });

    it.each(["timeframe", "pinch zoom"])(
      "keeps a marker stamped now visible during %s expansion",
      (source) => {
        const now = 1004.49;
        const state: EngineTickMutable = {
          displayValue: 50,
          displayMin: BASE.displayMin,
          displayMax: BASE.displayMax,
          displayWindow: BASE.displayWindow,
          timestamp: BASE.timestamp,
          liveEdge: BASE.timestamp,
          edgeValue: 50,
          extremaMinValue: NaN,
          extremaMaxValue: NaN,
          extremaMinTime: NaN,
          extremaMaxTime: NaN,
          lastCanvasWidth: BASE.canvasWidth,
          lastCanvasHeight: BASE.canvasHeight,
        };
        tickLiveChartEngineFrame(state, {
          dt: 16.67,
          canvasWidth: BASE.canvasWidth,
          canvasHeight: BASE.canvasHeight,
          timeWindow: source === "timeframe" ? 3600 : BASE.displayWindow,
          viewWindow: source === "pinch zoom" ? 3600 : undefined,
          smoothing: 0.08,
          exaggerate: false,
          referenceValue: undefined,
          targetValue: 50,
          points: [{ time: 900, value: 50 }, { time: now, value: 50 }],
          nowOverride: now,
        });
        expect(state.displayWindow).toBeLessThan(3600);
        expect(visibleAt(now, 50, { ...BASE, ...state })).toBe(true);
      },
    );

    it("keeps the 24 px margin above and below the plot", () => {
      // 1 value unit = 2.6 px (chartH 260 over 0…100).
      expect(visibleAt(990, 100 + 20 / 2.6)).toBe(true); // 20 px above
      expect(visibleAt(990, 0 - 20 / 2.6)).toBe(true); // 20 px below
      expect(visibleAt(990, 100 + 30 / 2.6)).toBe(false); // 30 px above
      expect(visibleAt(990, 0 - 30 / 2.6)).toBe(false); // 30 px below
    });

    it("does not hit-test a marker past the edge", () => {
      const out: ProjectedMarker[] = [];
      projectMarkers(
        [{ id: "a", time: 1000 + 10 * PX, kind: "trade", value: 50 }],
        out,
        BASE,
      );
      // A tap right on its (would-be) glyph in the gutter misses.
      expect(nearestMarkerIndex(out, out[0].x, out[0].y, 16)).toBe(-1);
    });

    it("culls a single projected point the same way", () => {
      expect(projectPoint(1000 + PX, 50, undefined, BASE).visible).toBe(false);
      expect(projectPoint(970 - PX, 50, undefined, BASE).visible).toBe(false);
      expect(projectPoint(1000, 50, undefined, BASE).visible).toBe(true);
    });
  });

  it("marks invisible on a degenerate canvas / range", () => {
    const out: ProjectedMarker[] = [];
    projectMarkers([{ id: "a", time: 990, kind: "trade", value: 50 }], out, {
      ...BASE,
      canvasWidth: 0,
    });
    expect(out[0].visible).toBe(false);
  });

  it("reuses the out buffer and trims it to the marker count", () => {
    const out: ProjectedMarker[] = [pm(1, 1, true), pm(2, 2, true)];
    projectMarkers([{ id: "a", time: 990, kind: "trade", value: 50 }], out, BASE);
    expect(out.length).toBe(1);
  });
});

describe("projectPoint", () => {
  it("projects a single absolute-value marker like the batch path", () => {
    const p = projectPoint(990, 50, undefined, BASE);
    expect(p.visible).toBe(true);
    expect(p.y).toBeCloseTo(142);
  });

  it("anchors to a series by id", () => {
    const series: SeriesConfig[] = [
      {
        id: "s1",
        value: 0,
        data: [
          { time: 980, value: 20 },
          { time: 1000, value: 40 },
        ],
      },
    ];
    const p = projectPoint(990, undefined, "s1", { ...BASE, series });
    expect(p.visible).toBe(true);
    expect(p.y).toBeCloseTo(194);
  });

  it("is invisible when neither value nor series resolves", () => {
    expect(projectPoint(990, undefined, "missing", { ...BASE, series: [] }).visible).toBe(
      false,
    );
  });
});

describe("markersSignature", () => {
  it("encodes id / kind / color / icon / size / image-presence", () => {
    expect(
      markersSignature([
        { id: "a", time: 1, kind: "trade", color: "#fff" },
        { id: "b", time: 2, kind: "winner" },
      ]),
    ).toBe("a\x1ftrade\x1f#fff\x1f\x1f\x1f0\x1eb\x1fwinner\x1f\x1f\x1f\x1f0");
  });

  it("changes when icon / size / image change", () => {
    const base: Marker = { id: "a", time: 1, kind: "trade" };
    expect(markersSignature([{ ...base, icon: "★" }])).not.toBe(
      markersSignature([base]),
    );
    expect(markersSignature([{ ...base, size: 20 }])).not.toBe(
      markersSignature([base]),
    );
    expect(markersSignature([{ ...base, image: {} as never }])).not.toBe(
      markersSignature([base]),
    );
  });
});

describe("nearestMarkerIndex", () => {
  const positions: ProjectedMarker[] = [
    pm(10, 10, true),
    pm(100, 100, true),
    pm(12, 12, false),
  ];

  it("returns the nearest visible marker within radius", () => {
    expect(nearestMarkerIndex(positions, 11, 11, 8)).toBe(0);
  });

  it("ignores invisible markers even when closer", () => {
    // (12,12) is invisible; (10,10) is the nearest visible to (12.5,12.5)
    expect(nearestMarkerIndex(positions, 12.5, 12.5, 8)).toBe(0);
  });

  it("returns -1 when nothing is within radius", () => {
    expect(nearestMarkerIndex(positions, 300, 300, 8)).toBe(-1);
  });

  it("breaks ties toward the later index", () => {
    const tied: ProjectedMarker[] = [pm(50, 50, true), pm(50, 50, true)];
    expect(nearestMarkerIndex(tied, 50, 50, 8)).toBe(1);
  });

  it("skips hidden (collapsed-cluster member) markers", () => {
    const withHidden: ProjectedMarker[] = [
      pm(50, 50, true, true), // hidden member, right under the tap
      pm(60, 60, true), // the visible representative nearby
    ];
    expect(nearestMarkerIndex(withHidden, 50, 50, 16)).toBe(1);
  });
});
