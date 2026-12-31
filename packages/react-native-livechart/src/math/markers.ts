import type { LiveChartPoint, Marker, SeriesConfig } from "../types";
import { interpolateAtTime } from "./interpolate";
import { splineValueAtTime } from "./spline";

/** Screen-space position for one marker, index-aligned with the marker array. */
export interface ProjectedMarker {
  x: number;
  y: number;
  /** The anchor is on the plot: across within `EDGE_SLOP` of it, up and down
   *  within `CULL_MARGIN`. Only visible markers are drawn, clustered, or
   *  hit-tested. */
  visible: boolean;
  /** Collapsed cluster member that the representative stands in for — not drawn,
   *  not hit-tested. Set by the cluster pass; `false` outside `markerCluster`. */
  hidden: boolean;
  /** This marker is the representative (count badge) of a collapsed cluster. */
  isGrouped: boolean;
  /** Size of the collapsed cluster this marker represents (`0` when not grouped). */
  groupCount: number;
  /** Index of the cluster's representative marker for collapsed members (and the
   *  representative itself), else `-1`. Used to gather members on tap. */
  groupRep: number;
}

export interface ProjectMarkersOpts {
  canvasWidth: number;
  canvasHeight: number;
  padTop: number;
  padBottom: number;
  padLeft: number;
  padRight: number;
  timestamp: number;
  displayWindow: number;
  displayMin: number;
  displayMax: number;
  /** Last time with a presented series anchor; the viewport may extend beyond it. */
  tipTime?: number;
  displaySeriesValues?: number[];
  smoothRecordedTail?: boolean;
  /** Multi-series data, used to anchor markers by `seriesId`. */
  series?: SeriesConfig[];
  /** Single-series line data; anchors markers that omit `value` (and `seriesId`). */
  lineData?: LiveChartPoint[];
  /** When the single-series line is drawn with `line.curve === "linear"`, anchor
   *  `lineData` markers on the straight chord (linear interpolation) instead of the
   *  monotone spline so the glyph sits exactly on the rendered line. Multi-series
   *  markers read their curve per-series from {@link SeriesConfig.curve}. */
  lineLinear?: boolean;
}

/**
 * How far above / below the plot (px) a marker's anchor may sit before it is
 * culled. Vertical only: across, the anchor must stay on the plot (see
 * {@link EDGE_SLOP}).
 */
const CULL_MARGIN = 24;

/**
 * Slack (px) past the plot's left / right edge before a marker is culled.
 * `LiveChart`'s engine moves its right edge in half-pixel steps
 * (`advanceTimestampByPixel`), so it can trail its target by up to half a
 * pixel: a marker stamped with the current time sits just past the edge until
 * the next step (on a wide window, for seconds), and after a `nowOverride`
 * change the edge can rest just short of the new time indefinitely, so a
 * marker at `nowOverride` would otherwise never show. Also absorbs float
 * rounding of a marker exactly on an edge.
 */
const EDGE_SLOP = 0.5;

/** Absolute-value events can appear ahead of a series tip. */
export function isFutureSeriesMarker(
  time: number,
  value: number | undefined,
  seriesId: string | undefined,
  tipTime: number | undefined,
): boolean {
  "worklet";
  return tipTime !== undefined && time > tipTime && value === undefined && seriesId !== undefined;
}

/**
 * Project one marker (given its primitive anchor fields) into `target`,
 * without allocation. Primitives only, so per-glyph worklet closures don't
 * capture the full `Marker` (which may carry non-serializable `data`/`image`).
 */
function projectInto(
  time: number,
  value: number | undefined,
  seriesId: string | undefined,
  opts: ProjectMarkersOpts,
  target: ProjectedMarker,
): void {
  "worklet";
  // Reset cluster fields so a reused buffer slot defaults to un-clustered; the
  // cluster pass (when it runs) overwrites them. Lets anchored mode skip the pass.
  target.hidden = false;
  target.isGrouped = false;
  target.groupCount = 0;
  target.groupRep = -1;
  const w = opts.canvasWidth;
  const h = opts.canvasHeight;
  const chartLeft = opts.padLeft;
  const chartRight = w - opts.padRight;
  const chartW = chartRight - chartLeft;
  const chartTop = opts.padTop;
  const chartBottom = h - opts.padBottom;
  const chartH = chartBottom - chartTop;
  const valRange = opts.displayMax - opts.displayMin;
  if (
    w === 0 ||
    h === 0 ||
    chartW <= 0 ||
    opts.displayWindow <= 0 ||
    valRange <= 0 ||
    isFutureSeriesMarker(time, value, seriesId, opts.tipTime)
  ) {
    target.visible = false;
    return;
  }
  let v: number | null = null;
  if (value !== undefined) {
    v = value;
  } else if (seriesId !== undefined && opts.series) {
    for (let j = 0; j < opts.series.length; j++) {
      if (opts.series[j].id === seriesId) {
        const series = opts.series[j];
        const tip = opts.tipTime === undefined ? undefined : {
          time: opts.tipTime,
          value: opts.displaySeriesValues?.[j] ?? series.value,
        };
        const latest = series.data[series.data.length - 1];
        v = splineValueAtTime(series.data, time, series.curve === "linear", tip,
          opts.smoothRecordedTail && latest?.value === series.value);
        break;
      }
    }
  } else if (opts.lineData) {
    // Single-series anchor: omit `value` to pin the marker to the line at `time`.
    // Match the rendered curve — straight chord when `line.curve === "linear"`,
    // the monotone spline otherwise.
    v = opts.lineLinear
      ? interpolateAtTime(opts.lineData, time)
      : splineValueAtTime(opts.lineData, time);
  }
  if (v === null) {
    target.visible = false;
    return;
  }
  const winStart = opts.timestamp - opts.displayWindow;
  const x = chartLeft + ((time - winStart) / opts.displayWindow) * chartW;
  const y = chartTop + ((opts.displayMax - v) / valRange) * chartH;
  target.x = x;
  target.y = y;
  // Across, a marker shows only while its anchor is on the plot: it disappears
  // at the plot's left / right edge instead of sliding on over a y-axis gutter
  // (either side) or the left inset. A glyph anchored just inside an edge still
  // overhangs it by up to half its width. Up and down keep CULL_MARGIN: a
  // marker's value can sit just outside the fitted Y range, or lead it while
  // the range eases out.
  target.visible =
    x >= chartLeft - EDGE_SLOP &&
    x <= chartRight + EDGE_SLOP &&
    y >= chartTop - CULL_MARGIN &&
    y <= chartBottom + CULL_MARGIN;
}

/**
 * Project markers to screen positions, mutating `out` in place (reused buffer).
 * y comes from `value` (absolute) or, failing that, from interpolating the
 * `seriesId` series' data at the marker's time. Returns `out`.
 */
export function projectMarkers(
  markers: Marker[],
  out: ProjectedMarker[],
  opts: ProjectMarkersOpts,
): ProjectedMarker[] {
  "worklet";
  out.length = markers.length;
  for (let i = 0; i < markers.length; i++) {
    let cur = out[i];
    if (!cur) {
      cur = {
        x: 0,
        y: 0,
        visible: false,
        hidden: false,
        isGrouped: false,
        groupCount: 0,
        groupRep: -1,
      };
      out[i] = cur;
    }
    const m = markers[i];
    projectInto(m.time, m.value, m.seriesId, opts, cur);
  }
  return out;
}

/**
 * Project a single marker by its anchor fields, returning a fresh
 * `ProjectedMarker`. Used per-glyph at render so each glyph owns its position
 * (no shared index buffer → no flicker when the marker array reorders).
 */
export function projectPoint(
  time: number,
  value: number | undefined,
  seriesId: string | undefined,
  opts: ProjectMarkersOpts,
): ProjectedMarker {
  "worklet";
  const target: ProjectedMarker = {
    x: 0,
    y: 0,
    visible: false,
    hidden: false,
    isGrouped: false,
    groupCount: 0,
    groupRep: -1,
  };
  projectInto(time, value, seriesId, opts, target);
  return target;
}

/** Stable signature over marker id / kind / color / icon / size / image-presence
 *  (snapshot sync, not per-tick). */
export function markersSignature(markers: Marker[]): string {
  "worklet";
  let out = "";
  for (let i = 0; i < markers.length; i++) {
    if (i > 0) out += "\x1e";
    const m = markers[i];
    out += `${m.id}\x1f${m.kind}\x1f${m.color ?? ""}\x1f${m.icon ?? ""}\x1f${m.size ?? ""}\x1f${m.image ? 1 : 0}`;
  }
  return out;
}

/**
 * Index of the nearest visible marker within `radius` px of `(x, y)`, or `-1`.
 * Ties resolve to the later index (drawn on top).
 */
export function nearestMarkerIndex(
  positions: ProjectedMarker[],
  x: number,
  y: number,
  radius: number,
): number {
  "worklet";
  let best = -1;
  let bestD = radius * radius;
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    if (!p.visible || p.hidden) continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
