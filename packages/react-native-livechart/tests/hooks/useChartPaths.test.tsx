import { DEFAULT_PADDING } from "../../src/draw/line";
import type {
  ChartEngineReturnToLive,
  ChartEngineScroll,
  SingleEngineState,
} from "../../src/core/useLiveChartEngine";
import { renderHook } from "@testing-library/react-native";
import * as line from "../../src/draw/line";
import { useChartPaths } from "../../src/hooks/useChartPaths";
import { useSharedValue } from "react-native-reanimated";
import { withSharedValueAccessors } from "../support/sharedValueMock";

type ChartPathsEngine = SingleEngineState & ChartEngineScroll & Pick<ChartEngineReturnToLive, "returnT">;

function makeEngine(
  overrides: Partial<ChartPathsEngine> = {},
): ChartPathsEngine {
  const base = {
    data: { value: [{ time: 1000, value: 1 }] },
    value: { value: 1 },
    displayValue: { value: 1 },
    returnT: { value: 1 },
    viewEnd: { value: null },
    displayMin: { value: 0 },
    displayMax: { value: 2 },
    displayWindow: { value: 30 },
    canvasWidth: { value: 200 },
    canvasHeight: { value: 120 },
    timestamp: { value: 1000 },
  };
  return withSharedValueAccessors({
    ...base,
    ...overrides,
  }) as unknown as ChartPathsEngine;
}

describe("useChartPaths", () => {
  it("returns paths for chart data", async () => {
    const { result } = await renderHook(() =>
      useChartPaths(makeEngine(), DEFAULT_PADDING),
    );
    expect(result.current.linePath.value).toBeDefined();
    expect(result.current.fillPath.value).toBeDefined();
  });

  it("handles too few points for spline", async () => {
    const { result } = await renderHook(() =>
      useChartPaths(
        makeEngine({
          data: { value: [{ time: 1000, value: 1 }] },
          displayMin: { value: 0 },
          displayMax: { value: 0 },
        } as unknown as Partial<ChartPathsEngine>),
        DEFAULT_PADDING,
      ),
    );
    expect(result.current.linePath.value).toBeDefined();
  });

  it("builds straight-polyline paths when linear, incl. the threshold band", async () => {
    const { result } = await renderHook(() => {
      const thresholdY = useSharedValue(60);
      return useChartPaths(
        makeEngine({
          data: {
            value: [
              { time: 980, value: 1 },
              { time: 990, value: 1.5 },
              { time: 1000, value: 2 },
            ],
          },
        } as unknown as Partial<ChartPathsEngine>),
        DEFAULT_PADDING,
        undefined,
        thresholdY,
        true, // linear
      );
    });
    expect(result.current.linePath.value).toBeDefined();
    expect(result.current.fillPath.value).toBeDefined();
    expect(result.current.thresholdFillPath.value).toBeDefined();
  });

  it("builds the threshold band from the shader samples (series threshold)", async () => {
    const { result } = await renderHook(() => {
      // The split shader's evenly-spaced pixel-Y samples — used as the band's
      // bottom edge so it matches the shader (no bleed at step risers).
      const thresholdSamples = useSharedValue([50, 48, 44, 46, 45]);
      return useChartPaths(
        makeEngine({
          data: {
            value: [
              { time: 980, value: 1 },
              { time: 990, value: 1.5 },
              { time: 1000, value: 2 },
            ],
          },
        } as unknown as Partial<ChartPathsEngine>),
        DEFAULT_PADDING,
        undefined, // morphT
        undefined, // thresholdY (constant) — superseded by the samples below
        false, // linear
        undefined, // squiggleAmplitude
        undefined, // squiggleSpeed
        thresholdSamples, // time-varying band bottom
      );
    });
    expect(result.current.thresholdFillPath.value).toBeDefined();
  });

  it("splits line, area, and threshold geometry around explicit line gaps", async () => {
    const { result } = await renderHook(() => {
      const thresholdSamples = useSharedValue([50, 48, 44, 46, 45]);
      return useChartPaths(
        makeEngine({
          data: {
            value: [
              { time: 980, value: 1 },
              { time: 990, value: 1.5 },
              { time: 1_000, value: 2 },
            ],
          },
        } as unknown as Partial<ChartPathsEngine>),
        DEFAULT_PADDING,
        undefined,
        undefined,
        false,
        undefined,
        undefined,
        thresholdSamples,
        0,
        [{ from: 981, to: 989, kind: "unavailable" }],
      );
    });
    expect(result.current.linePath.value).toBeDefined();
    expect(result.current.fillPath.value).toBeDefined();
    expect(result.current.thresholdFillPath.value).toBeDefined();
  });

  it("blends toward squiggly when morphT < 1", async () => {
    const { result } = await renderHook(() => {
      const morphT = useSharedValue(0.5);
      return useChartPaths(
        makeEngine({
          data: {
            value: [
              { time: 980, value: 1 },
              { time: 990, value: 1.5 },
              { time: 1000, value: 2 },
            ],
          },
        } as unknown as Partial<ChartPathsEngine>),
        DEFAULT_PADDING,
        morphT,
      );
    });
    expect(result.current.linePath.value).toBeDefined();
    expect(result.current.fillPath.value).toBeDefined();
  });

  it("simplifies the rendered path with a screen-space tolerance", async () => {
    const { result } = await renderHook(() =>
      useChartPaths(
        makeEngine({
          data: {
            value: [
              { time: 970, value: 1 },
              { time: 980, value: 1.001 },
              { time: 990, value: 0.999 },
              { time: 1000, value: 1 },
            ],
          },
        } as unknown as Partial<ChartPathsEngine>),
        DEFAULT_PADDING,
        undefined,
        undefined,
        false,
        undefined,
        undefined,
        undefined,
        1,
      ),
    );
    expect(result.current.linePath.value).toBeDefined();
    expect(result.current.fillPath.value).toBeDefined();
  });

  it.each([
    { viewEnd: 1000, returnT: 1, expected: 2 },
    { viewEnd: null, returnT: 0.6, expected: 2 },
    { viewEnd: null, returnT: 1, expected: 1 },
  ])("plots the correct tip at viewEnd=$viewEnd and returnT=$returnT", async ({ viewEnd, returnT, expected }) => {
    const build = jest.spyOn(line, "buildLinePoints");
    try {
      const engine = makeEngine({
        data: { value: [
          { time: 990, value: 1 },
          { time: 1000, value: 2 },
          { time: 1010, value: 0 },
        ] },
        viewEnd: { value: viewEnd },
        returnT: { value: returnT },
      } as unknown as Partial<ChartPathsEngine>);
      const { result } = await renderHook(() => useChartPaths(engine, DEFAULT_PADDING));
      result.current.linePath.get();
      const points = build.mock.results.at(-1)!.value;
      const height = 120 - DEFAULT_PADDING.top - DEFAULT_PADDING.bottom;
      expect(points.at(-1)).toBeCloseTo(DEFAULT_PADDING.top + (1 - expected / 2) * height);
    } finally {
      build.mockRestore();
    }
  });
});
