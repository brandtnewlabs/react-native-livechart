import type { SkPathBuilder } from "@shopify/react-native-skia";
import { drawSpline, type SplineScratch } from "../math/spline";
import { sampleThresholdYAt } from "../math/threshold";

/** Sample a gap-delimited run immediately after drawSpline solves its tangents.
 * Bézier control points are equally spaced in x, so x gives the curve parameter
 * directly. The first and last partial dot cells use the nearest endpoint.
 */
function sampleDotColumns(
  points: number[],
  start: number,
  end: number,
  tangents: number[] | undefined,
  pitch: number,
  heights: number[],
) {
  "worklet";
  const first = Math.max(0, Math.floor(points[2 * start] / pitch));
  const stop = Math.min(heights.length, Math.ceil(points[2 * (end - 1)] / pitch));
  let i = start;
  for (let column = first; column < stop; column++) {
    const x = (column + 0.5) * pitch;
    while (i + 2 < end && points[2 * (i + 1)] < x) i++;
    const x0 = points[2 * i];
    const y0 = points[2 * i + 1];
    const dx = points[2 * i + 2] - x0;
    const dy = points[2 * i + 3] - y0;
    const t = dx > 0 ? Math.max(0, Math.min(1, (x - x0) / dx)) : 0;
    let y = y0 + t * dy;
    if (tangents) {
      // Cubic Hermite correction to the straight chord.
      const left = dx * tangents[i - start] - dy;
      const right = dy - dx * tangents[i - start + 1];
      y += t * (1 - t) * ((1 - t) * left + t * right);
    }
    heights[column] = y;
  }
}

/** Emit each segment's curve math once into the line, fill and optional band.
 * Builders remain separate so gaps and independent fill closures are preserved.
 * Finalization is left to the caller; no extra intermediate native paths.
 */
export function buildLineFillPaths(
  line: SkPathBuilder,
  fill: SkPathBuilder,
  band: SkPathBuilder | undefined,
  pts: number[],
  ranges: number[],
  scratch: SplineScratch,
  linear: boolean,
  bottom: number,
  thresholdY: number,
  samples: number[] | undefined,
  x0: number,
  x1: number,
  /** A threshold-only update can retain the existing line and fill paths. */
  bandOnly = false,
  dotColumns?: { pitch: number; heights: number[] },
) {
  "worklet";
  for (let range = 0; range < ranges.length; range += 2) {
    const start = ranges[range],
      end = ranges[range + 1];
    const first = start * 2,
      last = (end - 1) * 2;
    const left = pts[first],
      right = pts[last];
    if (!bandOnly) {
      line.moveTo(left, pts[first + 1]);
      fill.moveTo(left, pts[first + 1]);
    }
    band?.moveTo(left, pts[first + 1]);
    if (bandOnly) {
      if (band) drawSpline(band, pts, scratch, linear, start, end);
    } else {
      drawSpline(line, pts, scratch, linear, start, end, fill, band);
      if (dotColumns && end - start >= 2) {
        sampleDotColumns(
          pts,
          start,
          end,
          linear || end - start === 2 ? undefined : scratch.m,
          dotColumns.pitch,
          dotColumns.heights,
        );
      }
      fill.lineTo(right, bottom);
      fill.lineTo(left, bottom);
      fill.close();
    }
    if (band) {
      if (samples && samples.length >= 2) {
        const count = samples.length,
          step = (x1 - x0) / (count - 1);
        band.lineTo(right, sampleThresholdYAt(samples, x0, x1, right));
        for (let i = count - 1; i >= 0; i--) {
          const x = x0 + step * i;
          if (x > left && x < right) band.lineTo(x, samples[i]);
        }
        band.lineTo(left, sampleThresholdYAt(samples, x0, x1, left));
      } else {
        band.lineTo(right, thresholdY);
        band.lineTo(left, thresholdY);
      }
      band.close();
    }
  }
}
