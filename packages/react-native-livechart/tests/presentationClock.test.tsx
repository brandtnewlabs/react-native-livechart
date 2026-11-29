import { act, fireEvent, render, renderHook } from "@testing-library/react-native";
import { matchFont, Skia } from "@shopify/react-native-skia";
import { View } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { useLiveChartSeriesEngine } from "../src/core/useLiveChartSeriesEngine";
import { useMultiSeriesLinePaths } from "../src/hooks/useMultiSeriesLinePaths";
import { buildLinePoints, lineTipX } from "../src/draw/line";
import { useReferenceLineSeries } from "../src/hooks/useReferenceLineSeries";
import { useVisibleRange } from "../src/hooks/useVisibleRange";
import { usePanScroll } from "../src/hooks/usePanScroll";
import { usePinchZoom } from "../src/hooks/usePinchZoom";
import { MAX_MULTI_SERIES } from "../src/constants";
import { LiveChartSeries } from "../src/components/LiveChartSeries";
import { MarkerOverlay } from "../src/components/MarkerOverlay";
import { resolveMarkerCluster } from "../src/core/resolveConfig";
import { resolveTheme } from "../src/theme";
import type { Marker, SeriesConfig, VisibleRange } from "../src/types";
import { getAllByHostType } from "./rntl14";
let mockRangeMapper: () => void;
const mockReactions = new Set<() => void>();
type Frame = (info: { timeSincePreviousFrame: number }) => void;
const mockFrames = new Set<Frame>();
function mockRunReactions() {
  for (const react of mockReactions) react();
}
function mockFrame(info: Parameters<Frame>[0]) {
  for (const frame of mockFrames) frame(info);
}
jest.mock("react-native-worklets", () => ({
  ...jest.requireActual("react-native-worklets"),
  scheduleOnUI: (fn: () => void) => fn(),
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));
jest.mock("react-native-reanimated", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  return {
    ...jest.requireActual("react-native-reanimated"),
    useSharedValue: <T,>(initial: T) => {
      const ref = React.useRef({
        value: initial,
        get() {
          return this.value;
        },
        set(next: T) {
          this.value = next;
        },
        addListener() {},
        removeListener() {},
      });
      return ref.current;
    },
    useDerivedValue: <T,>(fn: () => T) => {
      const latest = React.useRef(fn);
      latest.current = fn;
      return React.useMemo(
        () => ({
          get value() {
            return latest.current();
          },
          get() {
            return latest.current();
          },
        }),
        [],
      );
    },
    useAnimatedReaction: (
      prepare: () => unknown,
      react: (next: unknown, prev: unknown) => void,
    ) => {
      const previous = React.useRef<unknown>(null);
      React.useEffect(() => {
        const run = () => {
          const next = prepare();
          react(next, previous.current);
          previous.current = next;
        };
        mockReactions.add(run);
        return () => { mockReactions.delete(run); };
      }, [prepare, react]);
    },
    startMapper: (fn: () => void) => { mockRangeMapper = fn; return 1; },
    stopMapper: jest.fn(),
    makeMutable: (initial: boolean) => ({ get: () => initial, set: (value: boolean) => { initial = value; } }),
    cancelAnimation: jest.fn(),
    useFrameCallback: (fn: Frame, autostart = true) => {
      React.useEffect(() => {
        if (autostart) mockFrames.add(fn);
        return () => { mockFrames.delete(fn); };
      }, [fn, autostart]);
      return { setActive() {} };
    },
  };
});
const padding = { top: 0, right: 0, bottom: 0, left: 0 };
it("advances engine, path builder and scrub clock from a SharedValue without a React render", async () => {
  let renders = 0;
  const { result } = await renderHook(() => {
    renders++;
    const series = useSharedValue<SeriesConfig[]>([{ id: "a", curve: "linear", value: 30, data: [
      { time: 1000, value: 20 }, { time: 1050, value: 30 }, { time: 1060, value: 9999 }, { time: 1070, value: 40 },
    ] }]);
    const head = useSharedValue<number | undefined>(1050);
    const engine = useLiveChartSeriesEngine({ series, presentationTime: head, nowOverride: 1055, timeWindow: 100, windowBuffer: 0.1, smoothing: 1, allowFutureViewEnd: true });
    const paths = useMultiSeriesLinePaths(engine, padding, 1);
    return { engine, head, paths, series };
  });
  const { engine, head, paths, series } = result.current;
  engine.canvasWidth.set(320); engine.canvasHeight.set(200);
  mockFrame({ timeSincePreviousFrame: 16.67 });
  expect(engine.timestamp.get()).toBe(1060);
  expect(engine.currentTime.get()).toBe(1050);
  expect(engine.tipTime?.get()).toBe(1050);
  expect(engine.extremaMaxValue.get()).toBe(30);
  expect(paths.get()).toHaveLength(1);
  const builder = (Skia.PathBuilder.Make as jest.Mock).mock.results.slice(-MAX_MULTI_SERIES)[0].value;
  expect(builder.lineTo.mock.calls.at(-1)[0]).toBe(288);
  expect(builder.lineTo.mock.calls.every(([x]: [number]) => x <= 288)).toBe(true);
  for (const edge of [1055, 1060, 1070, 1100]) {
    engine.viewEnd.set(edge);
    mockFrame({ timeSincePreviousFrame: 16.67 });
    paths.get();
    expect(engine.displaySeriesValues.get()[0]).toBe(30);
    expect(engine.displayMin.get()).toBeCloseTo(18.8);
    expect(engine.displayMax.get()).toBeCloseTo(31.2);
    expect(engine.extremaMaxValue.get()).toBe(30);
    expect(builder.lineTo.mock.calls.at(-1)[0]).toBeCloseTo(lineTipX(edge, 100, 1050, 320, padding));
  }
  engine.viewEnd.set(1040);
  mockFrame({ timeSincePreviousFrame: 16.67 });
  expect(engine.displaySeriesValues.get()[0]).toBe(20);
  engine.viewEnd.set(null);
  head.set(1070); series.set([{ ...series.get()[0], value: 40 }]);
  mockFrame({ timeSincePreviousFrame: 16.67 }); paths.get();
  expect(engine.timestamp.get()).toBe(1080);
  expect(engine.currentTime.get()).toBe(1070);
  expect(builder.lineTo.mock.calls.at(-1)[0]).toBe(288);
  expect(renders).toBe(1);
  head.set(undefined); mockFrame({ timeSincePreviousFrame: 16.67 });
  expect(engine.currentTime.get()).toBe(1055);
  expect(engine.timestamp.get()).toBe(1065);
  head.set(1050); engine.viewEnd.set(1040); mockFrame({ timeSincePreviousFrame: 16.67 });
  expect(engine.tipTime?.get()).toBe(1040);
  engine.viewEnd.set(1100); mockFrame({ timeSincePreviousFrame: 16.67 }); paths.get();
  expect(engine.tipTime?.get()).toBe(1050);
  expect(builder.lineTo.mock.calls.at(-1)[0]).toBe(160);
});
it("keeps paths and dot projection at the same head in a future viewport", () => {
  const points = buildLinePoints([{ time: 1000, value: 10 }, { time: 1050, value: 20 }, { time: 1060, value: 99 }], 20, 1100, 100, 0, 100, 320, 200, padding, undefined, false, 1050);
  expect(points.at(-2)).toBe(160);
  expect(points.filter((_, i) => i % 2 === 0).every(x => x <= 160)).toBe(true);
  expect(lineTipX(1100, 100, 1050, 320, padding)).toBe(160);
  expect(lineTipX(1040, 100, 1050, 320, padding)).toBe(320);
});
it("emits no future path when the head predates the first available sample", () => {
  expect(buildLinePoints([{ time: 1051, value: 99 }], 99, 1060, 100, 0, 100, 320, 200, padding, undefined, false, 1050)).toEqual([]);
  expect(buildLinePoints([{ time: 1051, value: 99 }], 99, 1060, 100, 0, 100, 320, 200, padding, undefined, true, 1050)).toEqual([]);
});

it("uses wall time when both presentation head and numeric override are absent", async () => {
  const clock = jest.spyOn(Date, "now").mockReturnValue(2_000_000);
  try {
    const { result } = await renderHook(() => useLiveChartSeriesEngine({ series: useSharedValue<SeriesConfig[]>([]), timeWindow: 100, smoothing: 1, windowBuffer: 0.1, presentationTime: useSharedValue<number | undefined>(undefined) }));
    mockFrame({ timeSincePreviousFrame: 16.67 });
    expect(result.current.currentTime.get()).toBe(2000);
    expect(result.current.liveEdge.get()).toBe(2010);
  } finally { clock.mockRestore(); }
});

it.each([undefined, 976])("reveals a future horizon and restores the viewport with history start %s", async historyStartTime => {
  const { result, rerender } = await renderHook(({ at }: { at?: number }) => {
    const progress = useSharedValue(0);
    const series = useSharedValue<SeriesConfig[]>([{ id: "a", value: 30, data: [
      { time: 980, value: 20 }, { time: 1050, value: 30 }, { time: 1090, value: 999 },
    ] }]);
    const head = useSharedValue<number | undefined>(1050);
    const engine = useLiveChartSeriesEngine({
      series, presentationTime: head, historyStartTime, timeWindow: 100,
      windowBuffer: 0.2, windowBufferSeconds: 6, smoothing: 0.08,
      timeHorizon: at === undefined ? undefined : { at, progress },
    });
    return { engine, progress };
  }, { initialProps: { at: 1204 } });
  const { engine, progress } = result.current;
  engine.canvasWidth.set(320);
  engine.canvasHeight.set(200);
  const frame = () => mockFrame({ timeSincePreviousFrame: 16.67 });
  for (const [phase, edge] of [[0, 1076], [0.25, 1096], [1, 1204], [0.5, 1140], [0, 1076]]) {
    progress.set(phase);
    frame();
    expect(engine.timestamp.get()).toBe(edge);
    expect(engine.liveEdge.get()).toBe(1076);
    expect(engine.timeWindow.get()).toBe(edge - 976);
    expect(engine.displayWindow.get()).toBe(edge - 976);
    expect(engine.tipTime?.get()).toBe(1050);
    expect(engine.extremaMaxValue.get()).toBe(30);
  }
  progress.set(2);
  frame();
  expect(engine.timestamp.get()).toBe(1204);
  await rerender({ at: undefined });
  frame();
  expect(engine.timestamp.get()).toBe(1076);
  expect(engine.displayWindow.get()).toBe(100);
});

it("projects historical references into the horizon while sampling and clipping at the presented head", async () => {
  const points = [{ time: 970, value: 20 }, { time: 1000, value: 30 }, { time: 1100, value: 80 }];
  const { result } = await renderHook(() => {
    const progress = useSharedValue(0);
    const engine = useLiveChartSeriesEngine({
      series: useSharedValue<SeriesConfig[]>([{ id: "a", value: 30, data: points }]),
      presentationTime: useSharedValue<number | undefined>(1000),
      timeWindow: 30, smoothing: 1, allowFutureViewEnd: true, timeHorizon: { at: 1100, progress },
    });
    const reference = useReferenceLineSeries(engine, padding, points, true, true);
    const endedAtHead = useReferenceLineSeries(engine, padding, points.slice(0, 2), false, false);
    const startsInFuture = useReferenceLineSeries(engine, padding, points.slice(2), false, true);
    return { engine, reference, endedAtHead, startsInFuture, progress };
  });
  const { engine, reference, endedAtHead, startsInFuture, progress } = result.current;
  engine.canvasWidth.set(260);
  engine.canvasHeight.set(200);
  for (const phase of [0, 1, 0.5, 0]) {
    progress.set(phase);
    mockFrame({ timeSincePreviousFrame: 16.67 });
    const headX = lineTipX(engine.timestamp.get(), engine.displayWindow.get(), 1000, 260, padding);
    expect(reference.currentValue.get()).toBe(30);
    expect(reference.screenPts.get().at(-2)).toBeCloseTo(headX);
    expect(reference.screenPts.get().at(-1)).toBeCloseTo(reference.currentY.get());
    expect(endedAtHead.currentVisible.get()).toBe(true);
    expect(startsInFuture.screenPts.get()).toEqual([]);
    expect(startsInFuture.currentVisible.get()).toBe(false);
  }
  engine.viewEnd.set(1200);
  mockFrame({ timeSincePreviousFrame: 16.67 });
  expect(reference.screenPts.get()).toEqual([]);
  expect(reference.currentVisible.get()).toBe(false);
});

it("reports live following when eviction strands a parked edge and the horizon returns", async () => {
  jest.useFakeTimers();
  try {
    const report = jest.fn();
    const { result } = await renderHook(() => {
      const series = useSharedValue<SeriesConfig[]>([{ id: "a", value: 10, data: [
        { time: 900, value: 5 }, { time: 980, value: 10 },
      ] }]);
      const engine = useLiveChartSeriesEngine({
        series, timeWindow: 30, nowOverride: 1000, smoothing: 1,
        timeHorizon: { at: 1100, progress: useSharedValue(1) },
      });
      useVisibleRange({ engine, minTime: useSharedValue(900), onVisibleRangeChange: report });
      return { series, engine };
    });
    const { series, engine } = result.current;
    engine.canvasWidth.set(260);
    engine.canvasHeight.set(100);
    engine.viewEnd.set(950);
    mockFrame({ timeSincePreviousFrame: 16.67 });
    mockRangeMapper();
    expect(report).toHaveBeenLastCalledWith({ startSec: 920, endSec: 950, following: false });
    const item = series.get()[0];
    series.set([{ ...item, data: item.data.slice(1) }]);
    mockFrame({ timeSincePreviousFrame: 16.67 });
    mockRangeMapper();
    jest.advanceTimersByTime(1000);
    expect(engine.viewEnd.get()).toBe(950);
    expect(report).toHaveBeenLastCalledWith({ startSec: 970, endSec: 1100, following: true });
  } finally {
    jest.useRealTimers();
  }
});

it("hands pan and pinch the ordinary viewport while the horizon is fully revealed", async () => {
  const { result } = await renderHook(() => {
    const series = useSharedValue<SeriesConfig[]>([{ id: "a", value: 1, data: [{ time: 800, value: 1 }] }]);
    const progress = useSharedValue(1);
    const engine = useLiveChartSeriesEngine({
      series, nowOverride: 1000, timeWindow: 30, smoothing: 1, timeHorizon: { at: 1100, progress },
    });
    const minTime = useSharedValue(800);
    const pan = usePanScroll({ engine, minTime, padding, enabled: true });
    const pinch = usePinchZoom({ engine, minTime, padding, enabled: true, timeWindow: 30 });
    return { engine, pan: pan.handlers, pinch: pinch.handlers };
  });
  const { engine, pan, pinch } = result.current;
  engine.canvasWidth.set(200);
  engine.canvasHeight.set(100);
  const frame = () => mockFrame({ timeSincePreviousFrame: 16.67 });
  frame();
  expect(engine.timestamp.get()).toBe(1100);
  expect(engine.displayWindow.get()).toBe(130);

  const drag = pan.onChange as (e: { changeX: number }) => void;
  (pan.onStart as () => void)();
  for (const end of [998.5, 997, 995.5]) {
    drag({ changeX: 10 });
    frame();
    expect(engine.viewEnd.get()).toBe(end);
    expect(engine.timestamp.get()).toBe(end);
    expect(engine.displayWindow.get()).toBe(30);
  }
  drag({ changeX: -50 });
  frame();
  expect(engine.viewEnd.get()).toBeNull();
  expect(engine.timestamp.get()).toBe(1100);

  (pinch.onStart as () => void)();
  const zoom = pinch.onChange as (e: { scale: number; focalX: number; numberOfPointers: number }) => void;
  zoom({ scale: 2, focalX: 100, numberOfPointers: 2 });
  frame();
  expect(engine.displayWindow.get()).toBe(15);
  expect(engine.timestamp.get()).toBe(992.5);
});

it.each([915, 950])("pages on mount only when the first measured viewport reaches history at %i", async oldest => {
  const report = jest.fn<void, [VisibleRange]>();
  const load = jest.fn(() => report.mock.lastCall?.[0]);
  function Chart() {
    const series = useSharedValue<SeriesConfig[]>([{ id: "a", value: 3, data: [
      { time: oldest, value: 1 }, { time: 970, value: 2 }, { time: 1000, value: 3 },
    ] }]);
    const progress = useSharedValue(1);
    return <LiveChartSeries series={series} nowOverride={1000} timeWindow={30}
      timeHorizon={{ at: 1100, progress }} zoom timeScroll
      onVisibleRangeChange={report} onReachStart={load} />;
  }
  const screen = await render(<Chart />);
  const frame = async () => act(() => {
    mockFrame({ timeSincePreviousFrame: 16.67 });
    mockRunReactions();
  });
  await frame();
  expect(load).not.toHaveBeenCalled();

  const canvas = getAllByHostType(screen, View).find(view => view.props.onLayout)!;
  await fireEvent(canvas, "layout", { nativeEvent: { layout: { width: 320, height: 200 } } });
  await frame();
  mockRangeMapper();
  await frame();
  const drawn = { startSec: 970, endSec: 1100, following: true };
  expect(report).toHaveBeenLastCalledWith(drawn);
  expect(load.mock.results.map(call => call.value)).toEqual(oldest === 950 ? [drawn] : []);
});

it("pages from the committed viewport when a pinch closes the horizon", async () => {
  const report = jest.fn();
  const load = jest.fn(() => report.mock.lastCall?.[0]);
  const { result } = await renderHook(() => {
    const engine = useLiveChartSeriesEngine({
      series: useSharedValue<SeriesConfig[]>([{ id: "a", value: 1, data: [{ time: 915, value: 1 }] }]),
      nowOverride: 1000, timeWindow: 30, smoothing: 0.08,
      timeHorizon: { at: 1100, progress: useSharedValue(1) },
    });
    const minTime = useSharedValue(915);
    const pinch = usePinchZoom({ engine, minTime, padding, enabled: true, timeWindow: 30 });
    useVisibleRange({ engine, minTime, onVisibleRangeChange: report, onReachStart: load });
    return { engine, pinch: pinch.handlers };
  });
  const { engine, pinch } = result.current;
  engine.canvasWidth.set(200);
  engine.canvasHeight.set(100);
  const frame = () => mockFrame({ timeSincePreviousFrame: 16.67 });
  frame();
  mockRunReactions();
  (pinch.onStart as () => void)();
  const zoom = pinch.onChange as (e: { scale: number; focalX: number; numberOfPointers: number }) => void;
  zoom({ scale: 0.5, focalX: 100, numberOfPointers: 2 });
  // Gesture-event mappers can run before the next engine tick.
  mockRunReactions();
  expect(load).not.toHaveBeenCalled();
  expect([engine.timestamp.get(), engine.displayWindow.get()]).toEqual([1100, 130]);
  frame();
  mockRunReactions();
  mockRunReactions();
  expect(load).toHaveBeenCalledTimes(1);
  expect(load).toHaveReturnedWith({ startSec: 940, endSec: 1000, following: true });
});

it.each(["graduation", "clawback"] as const)("updates a mounted %s connector when its anchor changes", async kind => {
  const marker: Marker = { id: "event", kind, seriesId: "a", time: 1050 };
  const { result } = await renderHook(() => ({
    markers: useSharedValue<Marker[]>([marker]),
    engine: useLiveChartSeriesEngine({
      series: useSharedValue<SeriesConfig[]>([{ id: "a", value: 10, data: [{ time: 990, value: 10 }] }]),
      nowOverride: 1000, timeWindow: 30, smoothing: 1,
      timeHorizon: { at: 1100, progress: useSharedValue(1) },
    }),
  }));
  const { markers, engine } = result.current;
  engine.canvasWidth.set(200);
  engine.canvasHeight.set(100);
  mockFrame({ timeSincePreviousFrame: 16.67 });
  const screen = await render(<MarkerOverlay markers={markers} engine={engine} series={engine.series}
    padding={padding} palette={resolveTheme("#36f", "dark")} font={matchFont({})}
    cluster={resolveMarkerCluster("anchored")} />);
  const glyph = getAllByHostType(screen, View).find(view => view.props.path);
  const opacity = glyph!.parent!.props.opacity;
  expect(opacity.get()).toBe(0);
  const other: Marker = { id: "other", kind: "trade", time: 990, value: 10 };
  markers.set([other, { ...marker, value: 10 }]);
  expect(opacity.get()).toBe(1);
  markers.set([other, marker]);
  expect(opacity.get()).toBe(0);
  markers.set([{ ...marker, time: 995 }, other]);
  expect(opacity.get()).toBe(1);
  markers.set([other]);
  expect(opacity.get()).toBe(0);
});
