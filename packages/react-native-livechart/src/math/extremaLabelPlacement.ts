import type { AxisLabelConfig } from "../types";
import { overlapsX, type TagRect } from "./referenceTagStack";

const CLEARANCE = 2;

function obstructed(rect: TagRect, obstacles: readonly TagRect[]): boolean {
  "worklet";
  return obstacles.some((other) =>
    overlapsX(rect, other) && rect.y < other.y + other.h && other.y < rect.y + rect.h,
  );
}

/** Only an obstructed point label moves. Its marker stays on the data point. */
export function placeExtremaLabel(
  side: "top" | "bottom",
  preferred: TagRect,
  pointY: number,
  gap: number,
  plot: TagRect,
  obstacles: readonly TagRect[],
  config: Exclude<AxisLabelConfig["collision"], false>,
) {
  "worklet";
  const { x, y, w, h } = preferred;
  if (w <= 0 || h <= 0) return { x, y, opacity: 1 };
  const clearance = config?.edgeClearance ?? 0;
  const reserved = Number.isFinite(clearance) && clearance > 0 ? clearance : 0;
  const top = plot.y + (side === "top" ? reserved : 0);
  const bottom = plot.y + plot.h - (side === "bottom" ? reserved : 0);
  const inStrip = reserved > 0 && (side === "top" ? y < top : y + h > bottom);
  if (!inStrip && !obstructed(preferred, obstacles)) return { x, y, opacity: 1 };

  const hidden = { x, y, opacity: 0 };
  if (
    config?.mode === "hide" || w > plot.w ||
    pointY < plot.y || pointY > plot.y + plot.h
  ) return hidden;
  if (config?.mode === "shift") {
    if (inStrip || y < top || y + h > bottom) return hidden;
    let nearest = Infinity;
    for (const obstacle of obstacles) {
      // The nearest free interval starts or ends at an obstacle boundary.
      for (const candidate of [obstacle.x - w - CLEARANCE, obstacle.x + obstacle.w + CLEARANCE]) {
        if (candidate < plot.x || candidate + w > plot.x + plot.w) continue;
        if (Math.abs(candidate - x) >= Math.abs(nearest - x)) continue;
        if (!obstructed({ x: candidate, y, w, h }, obstacles)) nearest = candidate;
      }
    }
    return Number.isFinite(nearest) ? { x: nearest, y, opacity: 1 } : hidden;
  }
  const flippedY = side === "top" ? pointY + gap : pointY - gap - h;
  if (flippedY < top || flippedY + h > bottom ||
      obstructed({ x, y: flippedY, w, h }, obstacles)) return hidden;
  return { x, y: flippedY, opacity: 1 };
}
