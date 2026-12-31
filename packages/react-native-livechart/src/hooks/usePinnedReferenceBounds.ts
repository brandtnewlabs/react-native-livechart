import { useMemo } from "react";
import { makeMutable, useAnimatedReaction, useDerivedValue, type SharedValue } from "react-native-reanimated";
import type { ResolvedAxisLabelConfig } from "../core/resolveConfig";
import { referenceLineForm } from "../math/referenceLines";
import type { TagRect } from "../math/referenceTagStack";
import type { ReferenceLine } from "../types";

const EMPTY: TagRect[] = [];

/** One UI-thread slot per eligible reference. The badge pass supplies its own
 * geometry, so range changes, drags and tag stacking use the drawn positions. */
export function usePinnedReferenceBounds(
  lines: ReferenceLine[],
  top: ResolvedAxisLabelConfig | null,
  bottom: ResolvedAxisLabelConfig | null,
  tooltipCustomTags?: boolean[],
) {
  const enabled = !!tooltipCustomTags || [top, bottom].some(
    (label) => label?.position === "extrema" && label.collision !== false,
  );
  // Keep the slots stable across renders even when callers recreate the line objects.
  const mask = enabled ? lines.map((line) => {
    const canPin = referenceLineForm(line) === "line" && line.offAxis !== "hide" &&
      (line.badge || line.offAxisBadge || line.valueBadge);
    return canPin ? "1" : "0";
  }).join("") : "";
  const slots = useMemo(
    () => Array.from(mask, (bit) => bit === "1" ? makeMutable<TagRect[]>([]) : undefined),
    [mask],
  );
  // Native tags and Skia connectors can both be visible for the same line.
  // Keep their writers independent so neither can erase the other's bounds.
  const customMask = tooltipCustomTags?.map((flag) => flag ? "1" : "0").join("") ?? "";
  const customSlots = useMemo(
    () => Array.from(customMask, (bit) => bit === "1" ? makeMutable<TagRect[]>([]) : undefined),
    [customMask],
  );
  const bounds = useDerivedValue(() => {
    const rects: TagRect[] = [];
    for (const slot of slots) {
      if (slot) rects.push(...slot.value);
    }
    for (const slot of customSlots) {
      if (slot) rects.push(...slot.value);
    }
    return rects.length ? rects : EMPTY;
  });
  return { slots, customSlots, bounds };
}

/** Mount the UI-thread reaction only for charts that need collision bounds. */
export function PinnedReferenceBounds({ read, output }: {
  read: () => TagRect[];
  output: SharedValue<TagRect[]>;
}) {
  useAnimatedReaction(read, (next) => {
    const previous = output.get();
    if (next.length === previous.length && next.every((r, i) => {
      const p = previous[i];
      return r.x === p.x && r.y === p.y && r.w === p.w && r.h === p.h;
    })) return;
    output.set(next);
  });
  return null;
}
