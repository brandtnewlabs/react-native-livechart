import { useMemo } from "react";
import {
  DashPathEffect,
  Group,
  Path,
  RoundedRect,
  Text as SkiaText,
  type SkFont,
} from "@shopify/react-native-skia";
import { useAnimatedReaction, useDerivedValue, type SharedValue } from "react-native-reanimated";

import type { ChartEngineLayout } from "../core/useLiveChartEngine";
import type { YAxisEntry } from "../draw/grid";
import type { ChartPadding } from "../draw/line";
import { useChartSkiaFont } from "../hooks/useChartSkiaFont";
import { usePathBuilder } from "../hooks/usePathBuilder";
import {
  useReferenceLine,
  type ReferenceLineLayout,
} from "../hooks/useReferenceLine";
import { referenceBadgeFont } from "../hooks/referenceBadgeFont";
import type { ReferenceTagStack, TagRect } from "../math/referenceTagStack";
import type { AxisBadgeConfig } from "../math/axisBadgeLayout";
import { ReferenceValueBadge } from "./ReferenceValueBadge";
import { MONO_FONT_FAMILY } from "../lib/monoFontFamily";
import {
  referenceLineForm,
  resolveReferenceBadge,
} from "../math/referenceLines";
import type { FontConfig, LiveChartPalette, ReferenceLine } from "../types";
import { ReferenceLineSeriesOverlay } from "./ReferenceLineSeriesOverlay";

/** Translucent fill alpha for value / time bands. */
const BAND_FILL_OPACITY = 0.16;

/** Vertical padding inside the badge pill, in px (kept in sync with the layout). */
const BADGE_PILL_PAD_Y = 3;
const BADGE_PILL_RADIUS = 5;
/** Gap between a badge's outer edge and its dashed connector, in px. */
const CONNECTOR_GAP = 4;
/** Badge inset from its plot edge, in px (matches useReferenceLine). */
const BADGE_EDGE_INSET = 2;

/**
 * Renders one reference line or band into the chart canvas. Handles all four
 * `ReferenceLine` forms (horizontal line, time-varying line, horizontal value
 * band, vertical time band) plus the Form-A pill badge (in-range tag +
 * off-screen chevron pin).
 * Self-contained so callers can `.map()` over a variable-length array.
 */
type ReferenceLineOverlayProps = {
  engine: ChartEngineLayout;
  padding: ChartPadding;
  line: ReferenceLine;
  palette: LiveChartPalette;
  formatValue: (v: number) => string;
  font: SkFont;
  /**
   * The chart's raw font config — used to build a per-badge font when the line's
   * {@link ReferenceLineBadgeConfig} sets `fontSize` / `fontFamily` / `fontWeight`.
   * When no badge font knob is set, the resolved `font` is used as-is.
   */
  fontProp?: FontConfig;
  valueAxis?: AxisBadgeConfig;
  /**
   * Render only the badge + label (`true`) or only the lines / bands (`false`,
   * default). The caller draws the base pass behind the chart content and the
   * badge pass **above** the left-edge fade, so badges/labels stay crisp instead
   * of being erased by the fade's `dstOut` blend.
   */
  badgeLayer?: boolean;
  pinnedBounds?: SharedValue<TagRect[]>;
  overlayOpacity?: Pick<SharedValue<number>, "get">;
  /**
   * Suppress the built-in tag (badge pill + chevron + icon + gutter label) for
   * this line — used when a custom `renderReferenceLine` element owns the tag.
   * The line / band stroke and a badged line's dashed connector still draw. No
   * effect on the base pass.
   */
  suppressTag?: boolean;
  /**
   * Suppress the built-in tag only while the line is off-axis. Used by
   * `renderOffAxisReferenceLine`, so the normal in-range tag remains intact.
   */
  suppressTagWhenOffAxis?: boolean;
  /**
   * Measured widths of custom reference-line tags, index-aligned with their
   * `referenceLines`. When present for a suppressed badged tag, the built-in
   * connector begins after the custom element instead of the hidden Skia pill.
   */
  customTagWidths?: SharedValue<number[]>;
  /**
   * Per-frame grouping flags (index-aligned): when this line's slot is `true` it's
   * collapsed into a group count handle, so its tag is suppressed (the line / band
   * stroke still draws).
   */
  groupHidden?: SharedValue<boolean[]>;
  tagStack?: SharedValue<ReferenceTagStack>;
  /** Per-line live value overrides (dragged values), index-aligned with `referenceLines`. */
  dragValues?: SharedValue<number[]>;
  /** This line's index into {@link dragValues}. */
  index?: number;
  /** Y-axis entries used to match a right-anchored grid endpoint. */
  yAxisEntries?: SharedValue<YAxisEntry[]> | null;
  /** Enables clipping to the right-anchored Y-axis label column. */
  labelRightMargin?: number;
  /** Gap between the drawn line endpoint and the label column. */
  gridEndGap?: number;
};

/**
 * Dispatch to the series or scalar/band renderer without mixing their hook
 * lifecycles. A stable `id` may therefore switch forms safely across renders.
 */
export function ReferenceLineOverlay(props: ReferenceLineOverlayProps) {
  if (referenceLineForm(props.line) === "series") {
    return (
      <ReferenceLineSeriesOverlay
        engine={props.engine}
        padding={props.padding}
        line={props.line}
        palette={props.palette}
        formatValue={props.formatValue}
        font={props.font}
        badgeLayer={props.badgeLayer ?? false}
      />
    );
  }
  return <ReferenceLineStaticOverlay {...props} />;
}

function resolveStaticReferenceLineAppearance(
  line: ReferenceLine,
  palette: LiveChartPalette,
  fontProp: FontConfig | undefined,
) {
  const form = referenceLineForm(line);
  const isBand = form === "value-band" || form === "time-band";
  const color = line.color ?? palette.refLine;
  const badge = resolveReferenceBadge(line);
  const badgeHasFontOverride =
    badge != null &&
    (badge.fontSize != null ||
      badge.fontFamily != null ||
      badge.fontWeight != null);

  return {
    form,
    isBand,
    color,
    fillColor: line.fillColor ?? color,
    strokeOpacity: Math.max(0, Math.min(1, line.strokeOpacity ?? 1)),
    badge,
    badgeHasFontOverride,
    badgeFontConfig: badgeHasFontOverride
      ? {
          ...fontProp,
          fontFamily: badge?.fontFamily ?? fontProp?.fontFamily,
          fontSize: badge?.fontSize ?? fontProp?.fontSize,
          fontWeight: badge?.fontWeight ?? fontProp?.fontWeight,
        }
      : fontProp,
    labelColor:
      badge?.textColor ?? line.labelColor ?? line.color ?? palette.refLabel,
    strokeWidth: line.strokeWidth ?? 1,
    intervals: line.intervals ?? [4, 4],
    bandFillOpacity: line.fillOpacity ?? BAND_FILL_OPACITY,
    hasBandBorder: isBand && line.strokeWidth !== undefined,
    badgeBackground: badge?.background ?? palette.tooltipBg,
    badgeBorderColor: badge?.borderColor ?? color,
    badgeBorderWidth: badge?.borderWidth ?? 1,
    badgeRadius: badge?.radius ?? BADGE_PILL_RADIUS,
    badgeOffsetX: badge?.offsetX ?? 0,
    badgeOffsetY: badge?.offsetY ?? 0,
  };
}

function ReferenceLineStaticOverlay({
  engine,
  padding,
  line,
  palette,
  formatValue,
  font,
  fontProp,
  badgeLayer = false,
  pinnedBounds,
  overlayOpacity,
  suppressTag = false,
  suppressTagWhenOffAxis = false,
  customTagWidths,
  groupHidden,
  tagStack,
  dragValues,
  index = 0,
  yAxisEntries,
  labelRightMargin,
  gridEndGap,
  valueAxis,
}: ReferenceLineOverlayProps) {
  const {
    form,
    isBand,
    color,
    fillColor,
    strokeOpacity,
    badge,
    badgeHasFontOverride,
    badgeFontConfig,
    labelColor,
    strokeWidth,
    intervals,
    bandFillOpacity,
    hasBandBorder,
    badgeBackground,
    badgeBorderColor,
    badgeBorderWidth,
    badgeRadius,
    badgeOffsetX,
    badgeOffsetY,
  } = resolveStaticReferenceLineAppearance(line, palette, fontProp);

  const badgeFontOverride = useChartSkiaFont(
    badgeFontConfig,
    MONO_FONT_FAMILY,
    palette.labelFontSize,
  );
  const badgeFont = badgeHasFontOverride ? badgeFontOverride : font;

  const valueStyle = typeof line.valueBadge === "object" ? line.valueBadge : undefined;
  const valueFont = useMemo(() => referenceBadgeFont(font, fontProp, valueStyle), [font, fontProp, valueStyle]);
  const layout = useReferenceLine(
    engine,
    padding,
    line,
    formatValue,
    badgeFont,
    dragValues,
    index,
    yAxisEntries ?? undefined,
    labelRightMargin,
    gridEndGap,
    font,
    valueFont,
    valueAxis,
  );
  const valueHidden = useDerivedValue(() => suppressTag ||
    (suppressTagWhenOffAxis && layout.get().offAxis) ||
    (groupHidden?.get()[index] ?? false));

  if (!badgeLayer) {
    return (
      <ReferenceLineBasePass
        layout={layout}
        color={color}
        fillColor={fillColor}
        strokeOpacity={strokeOpacity}
        strokeWidth={strokeWidth}
        intervals={intervals}
        isBand={isBand}
        isTimeBand={form === "time-band"}
        bandFillOpacity={bandFillOpacity}
        hasBandBorder={hasBandBorder}
      />
    );
  }

  return (
    <>
      <ReferenceLineBadgePass
        layout={layout}
        pinnedBounds={pinnedBounds}
        overlayOpacity={overlayOpacity}
        valueHidden={valueHidden}
        color={color}
        strokeWidth={strokeWidth}
        intervals={intervals}
        badgeFont={badgeFont}
        badgePosition={badge?.position}
        labelColor={labelColor}
        badgeBackground={badgeBackground}
        badgeBorderColor={badgeBorderColor}
        badgeBorderWidth={badgeBorderWidth}
        badgeRadius={badgeRadius}
        badgeOffsetX={badgeOffsetX}
        badgeOffsetY={badgeOffsetY}
        suppressTag={suppressTag}
        suppressTagWhenOffAxis={suppressTagWhenOffAxis}
        customTagWidths={customTagWidths}
        groupHidden={groupHidden}
        tagStack={tagStack}
        index={index}
      />
      {line.valueBadge && <ReferenceValueBadge layout={layout} line={line} font={valueFont} palette={palette} hidden={valueHidden} tagStack={tagStack} index={index} />}
    </>
  );
}

/** Base stroke / band pass, kept behind the chart content. */
function ReferenceLineBasePass({
  layout,
  color,
  fillColor,
  strokeOpacity,
  strokeWidth,
  intervals,
  isBand,
  isTimeBand,
  bandFillOpacity,
  hasBandBorder,
}: {
  layout: SharedValue<ReferenceLineLayout>;
  color: string;
  fillColor: string;
  strokeOpacity: number;
  strokeWidth: number;
  intervals: [number, number];
  isBand: boolean;
  isTimeBand: boolean;
  bandFillOpacity: number;
  hasBandBorder: boolean;
}) {
  const lineBuilder = usePathBuilder();
  const bandBuilder = usePathBuilder();
  const borderBuilder = usePathBuilder();

  const linePath = useDerivedValue(() => {
    const b = lineBuilder.value;
    const l = layout.get();
    if (l.visible && l.drawLine && !isBand) {
      b.moveTo(l.lineX1, l.y);
      b.lineTo(l.lineX2, l.y);
    }
    return b.detach();
  });
  const bandPath = useDerivedValue(() => {
    const b = bandBuilder.value;
    const l = layout.get();
    if (l.visible && isBand) {
      b.moveTo(l.lineX1, l.y);
      b.lineTo(l.lineX2, l.y);
      b.lineTo(l.lineX2, l.yBottom);
      b.lineTo(l.lineX1, l.yBottom);
      b.close();
    }
    return b.detach();
  });
  const bandBorderPath = useDerivedValue(() => {
    const b = borderBuilder.value;
    const l = layout.get();
    if (l.visible && hasBandBorder) {
      if (isTimeBand) {
        b.moveTo(l.lineX1, l.y);
        b.lineTo(l.lineX1, l.yBottom);
        b.moveTo(l.lineX2, l.y);
        b.lineTo(l.lineX2, l.yBottom);
      } else {
        b.moveTo(l.lineX1, l.y);
        b.lineTo(l.lineX2, l.y);
        b.moveTo(l.lineX1, l.yBottom);
        b.lineTo(l.lineX2, l.yBottom);
      }
    }
    return b.detach();
  });
  const lineOpacity = useDerivedValue(() => {
    const l = layout.get();
    return l.visible && l.drawLine && !isBand ? strokeOpacity : 0;
  });
  const bandOpacity = useDerivedValue(() =>
    layout.get().visible && isBand ? bandFillOpacity : 0,
  );
  const bandBorderOpacity = useDerivedValue(() =>
    layout.get().visible && hasBandBorder ? strokeOpacity : 0,
  );

  return (
    <Group>
      {isBand && (
        <Group opacity={bandOpacity}>
          <Path path={bandPath} style="fill" color={fillColor} />
        </Group>
      )}
      {hasBandBorder && (
        <Group opacity={bandBorderOpacity}>
          <Path
            path={bandBorderPath}
            style="stroke"
            strokeWidth={strokeWidth}
            color={color}
          >
            <DashPathEffect intervals={intervals} />
          </Path>
        </Group>
      )}
      {!isBand && (
        <Group opacity={lineOpacity}>
          <Path
            path={linePath}
            style="stroke"
            strokeWidth={strokeWidth}
            color={color}
          >
            <DashPathEffect intervals={intervals} />
          </Path>
        </Group>
      )}
    </Group>
  );
}

/** Badge, connector, and label pass, painted above the chart's left-edge fade. */
function ReferenceLineBadgePass({
  layout,
  pinnedBounds,
  overlayOpacity,
  valueHidden,
  color,
  strokeWidth,
  intervals,
  badgeFont,
  badgePosition,
  labelColor,
  badgeBackground,
  badgeBorderColor,
  badgeBorderWidth,
  badgeRadius,
  badgeOffsetX,
  badgeOffsetY,
  suppressTag,
  suppressTagWhenOffAxis,
  customTagWidths,
  groupHidden,
  tagStack,
  index,
}: {
  layout: SharedValue<ReferenceLineLayout>;
  pinnedBounds?: SharedValue<TagRect[]>;
  overlayOpacity?: Pick<SharedValue<number>, "get">;
  valueHidden: SharedValue<boolean>;
  color: string;
  strokeWidth: number;
  intervals: [number, number];
  badgeFont: SkFont;
  badgePosition: "left" | "center" | "right" | undefined;
  labelColor: string;
  badgeBackground: string;
  badgeBorderColor: string;
  badgeBorderWidth: number;
  badgeRadius: number;
  badgeOffsetX: number;
  badgeOffsetY: number;
  suppressTag: boolean;
  suppressTagWhenOffAxis: boolean;
  customTagWidths?: SharedValue<number[]>;
  groupHidden?: SharedValue<boolean[]>;
  tagStack?: SharedValue<ReferenceTagStack>;
  index: number;
}) {
  const connBuilder = usePathBuilder();
  const chevBuilder = usePathBuilder();
  const badgeTransform =
    badgeOffsetX !== 0 || badgeOffsetY !== 0
      ? [{ translateX: badgeOffsetX }, { translateY: badgeOffsetY }]
      : undefined;
  const tagTransform = useDerivedValue(() => [
    { translateX: badgeOffsetX },
    { translateY: badgeOffsetY + (tagStack?.get().offsets[index] ?? 0) },
  ]);
  const connPath = useDerivedValue(() => {
    const b = connBuilder.value;
    const l = layout.get();
    if (l.visible && (l.badge || l.valueBadge) && l.connStart >= 0) {
      let start = l.connStart;
      let end = l.connEnd;
      if ((suppressTag || (suppressTagWhenOffAxis && l.offAxis)) && l.valueBadge) {
        end = l.x2;
      }
      const customTagActive =
        suppressTag || (suppressTagWhenOffAxis && l.offAxis);
      const customWidth = customTagActive
        ? (customTagWidths?.get()[index] ?? 0)
        : 0;
      if (customWidth > 0) {
        if (badgePosition === "left") {
          start = l.x1 + BADGE_EDGE_INSET + customWidth + CONNECTOR_GAP;
          end = l.x2;
        } else if (badgePosition === "right") {
          start = l.x1;
          end = l.x2 - BADGE_EDGE_INSET - customWidth - CONNECTOR_GAP;
        }
      }
      if (end > start) {
        const nameOffset = tagStack?.get().offsets[index] ?? 0;
        const valueOffset = tagStack?.get().valueOffsets[index] ?? 0;
        const leftOffset = badgePosition === "left" ? nameOffset : 0;
        const rightOffset = l.valueBadge && !customTagActive ? valueOffset : badgePosition === "right" ? nameOffset : 0;
        const elbow = Math.min(8, (end - start) / 3);
        b.moveTo(start, l.y + leftOffset);
        if (leftOffset !== 0) b.lineTo(start + elbow, l.y);
        if (rightOffset !== 0) b.lineTo(end - elbow, l.y);
        b.lineTo(end, l.y + rightOffset);
      }
    }
    return b.detach();
  });
  const chevronPath = useDerivedValue(() => {
    const b = chevBuilder.value;
    const l = layout.get();
    if (l.visible && l.offAxis && l.chevronCx >= 0) {
      const cx = l.chevronCx;
      const cy = l.y;
      const s = 4;
      if (l.chevronUp) {
        b.moveTo(cx - s, cy + s);
        b.lineTo(cx, cy - s);
        b.lineTo(cx + s, cy + s);
      } else {
        b.moveTo(cx - s, cy - s);
        b.lineTo(cx, cy + s);
        b.lineTo(cx + s, cy - s);
      }
    }
    return b.detach();
  });
  const badgeOpacity = useDerivedValue(() => {
    const l = layout.get();
    const grouped = groupHidden ? groupHidden.get()[index] === true : false;
    const customTagActive =
      suppressTag || (suppressTagWhenOffAxis && l.offAxis);
    return !customTagActive && !grouped && l.visible && l.badge ? 1 : 0;
  });
  const connectorOpacity = useDerivedValue(() => {
    const l = layout.get();
    const grouped = groupHidden ? groupHidden.get()[index] === true : false;
    return !grouped && l.visible && (l.badge || l.valueBadge) && l.connStart >= 0 ? 1 : 0;
  });
  const labelOpacity = useDerivedValue(() => {
    const l = layout.get();
    const grouped = groupHidden ? groupHidden.get()[index] === true : false;
    const customTagActive =
      suppressTag || (suppressTagWhenOffAxis && l.offAxis);
    return !customTagActive && !grouped && l.visible && l.label.length > 0
      ? 1
      : 0;
  });
  const iconOpacity = useDerivedValue(() => {
    const l = layout.get();
    return l.visible && l.icon.length > 0 ? 1 : 0;
  });
  const labelX = useDerivedValue(() => layout.get().labelX);
  const labelY = useDerivedValue(() => layout.get().labelY);
  const labelText = useDerivedValue(() => layout.get().label);
  const iconX = useDerivedValue(() => layout.get().iconX);
  const iconText = useDerivedValue(() => layout.get().icon);
  const { ascent: fontAscent, height: pillH } = (() => {
    const fm = badgeFont.getMetrics();
    return {
      ascent: fm.ascent,
      height: fm.descent - fm.ascent + BADGE_PILL_PAD_Y * 2,
    };
  })();
  const pillX = useDerivedValue(() => layout.get().pillX);
  const pillW = useDerivedValue(() => layout.get().pillW);
  const pillY = useDerivedValue(
    () => layout.get().labelY + fontAscent - BADGE_PILL_PAD_Y,
  );

  // Read the same rectangles, stack offsets and connector path that this pass
  // draws. Custom tag widths and dragged values are already reflected in it.
  const readPinnedBounds = () => {
    "worklet";
    const rects: TagRect[] = [];
    const l = layout.get();
    if (!l.visible || !l.offAxis || overlayOpacity?.get() === 0) return rects;
    const stack = tagStack?.get();
    if (badgeOpacity.get() > 0) {
      rects.push({
        x: l.pillX + badgeOffsetX, y: pillY.get() + badgeOffsetY + (stack?.offsets[index] ?? 0),
        w: l.pillW, h: pillH,
      });
    }
    const value = l.valueBadge;
    if (value && !valueHidden.get()) {
      rects.push({ x: value.x, y: value.y + (stack?.valueOffsets[index] ?? 0), w: value.w, h: value.h });
    }
    if (connectorOpacity.get() > 0 && strokeWidth > 0) {
      const bounds = connPath.get().getBounds();
      if (bounds.width > 0) {
        const half = strokeWidth / 2;
        rects.push({
          x: bounds.x + badgeOffsetX - half, y: bounds.y + badgeOffsetY - half,
          w: bounds.width + strokeWidth, h: bounds.height + strokeWidth,
        });
      }
    }
    return rects;
  };

  return (
    <Group>
      {pinnedBounds && <PinnedReferenceBounds read={readPinnedBounds} output={pinnedBounds} />}
      <Group opacity={connectorOpacity} transform={badgeTransform}>
        <Path
          path={connPath}
          style="stroke"
          strokeWidth={strokeWidth}
          color={color}
        >
          <DashPathEffect intervals={intervals} />
        </Path>
      </Group>
      <Group opacity={badgeOpacity} transform={tagStack ? tagTransform : badgeTransform}>
        <RoundedRect
          x={pillX}
          y={pillY}
          width={pillW}
          height={pillH}
          r={badgeRadius}
          color={badgeBackground}
        />
        <RoundedRect
          x={pillX}
          y={pillY}
          width={pillW}
          height={pillH}
          r={badgeRadius}
          color={badgeBorderColor}
          style="stroke"
          strokeWidth={badgeBorderWidth}
        />
        <Path
          path={chevronPath}
          style="stroke"
          strokeWidth={1.5}
          color={color}
          strokeCap="round"
          strokeJoin="round"
        />
        <Group opacity={iconOpacity}>
          <SkiaText
            x={iconX}
            y={labelY}
            text={iconText}
            font={badgeFont}
            color={labelColor}
          />
        </Group>
      </Group>
      <Group opacity={labelOpacity} transform={tagStack ? tagTransform : badgeTransform}>
        <SkiaText
          x={labelX}
          y={labelY}
          text={labelText}
          font={badgeFont}
          color={labelColor}
        />
      </Group>
    </Group>
  );
}

/** Mount the UI-thread reaction only for charts that need collision bounds. */
function PinnedReferenceBounds({ read, output }: {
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
