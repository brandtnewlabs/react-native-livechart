import { useMemo } from "react";
import { makeMutable, useDerivedValue } from "react-native-reanimated";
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
) {
  const enabled = [top, bottom].some(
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
  const bounds = useDerivedValue(() => {
    const rects: TagRect[] = [];
    for (const slot of slots) {
      if (slot) rects.push(...slot.value);
    }
    return rects.length ? rects : EMPTY;
  });
  return { slots, bounds };
}
