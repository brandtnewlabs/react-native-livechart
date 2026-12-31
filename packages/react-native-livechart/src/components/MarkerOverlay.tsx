import {
  Atlas,
  Group,
  Path,
  Skia,
  type SkFont,
  type SkRect,
  type SkRSXform,
} from "@shopify/react-native-skia";
import { useMemo, useRef, useState } from "react";
import { PixelRatio } from "react-native";
import {
  useDerivedValue,
  useAnimatedReaction,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { MarkerEngineLayout } from "../core/useLiveChartEngine";
import type { ChartPadding } from "../draw/line";
import { usePathBuilder } from "../hooks/usePathBuilder";
import {
  BADGE_TEXT_SCALE,
  buildMarkerAtlas,
  defaultMarkerColor,
  GROUP_BADGE_SIG,
  groupBgSig,
  groupCountText,
  groupCountTextWidth,
  groupGlyphSig,
  isConnectorMarker,
  markerAppearanceSig,
  type AtlasCell,
  type MarkerAtlasPalette,
} from "../draw/markerAtlas";
import {
  markersSignature,
  projectMarkers,
  projectPoint,
  type ProjectedMarker,
} from "../math/markers";
import {
  clusterMarkers,
  type ResolvedMarkerCluster,
} from "../math/markerCluster";
import type {
  LiveChartPalette,
  LiveChartPoint,
  Marker,
  MarkerGroupBadge,
  MarkerRenderContext,
  SeriesConfig,
} from "../types";

/** Size of the `showGroupCount` corner badge relative to a full count badge. */
const GROUP_CORNER_SCALE = 0.62;
/** How far the corner count badge sits toward the glyph's top-right corner
 *  (1 = centered exactly on the corner; < 1 pulls it inward). */
const GROUP_CORNER_INSET = 0.82;

// A collapsed group draws at most a glyph, a background and two digits.
// Groups of 3–9 need only one digit, so their members already cover the
// slots. Only singletons and pairs can use more slots than members.
function atlasSlotsFor(count: number, cluster: ResolvedMarkerCluster) {
  let needed = count;
  if (cluster.mode === "stacked") {
    if (cluster.maxBeforeGroup < 1) needed = count * 3;
    else if (cluster.maxBeforeGroup < 2) needed = count + Math.floor(count / 2);
  }
  // Bucket small count changes together so they don't remount the atlas.
  let slots = 16;
  while (slots < needed) slots *= 2;
  return slots;
}

type AtlasFrame = {
  transforms: SkRSXform[];
  sprites: SkRect[];
  activeCount: number;
};

function makeAtlasPool(slots: number) {
  const hiddenTransform = Skia.RSXform(0, 0, 0, 0);
  const hiddenSprite = Skia.XYWHRect(0, 0, 0, 0);
  const makeFrame = (): AtlasFrame => ({
    transforms: Array<SkRSXform>(slots).fill(hiddenTransform),
    sprites: Array<SkRect>(slots).fill(hiddenSprite),
    activeCount: 0,
  });
  return {
    a: makeFrame(),
    b: makeFrame(),
    tick: false,
    hiddenTransform,
    hiddenSprite,
  };
}

function putSprite(
  frame: AtlasFrame,
  cell: AtlasCell,
  scale: number,
  x: number,
  y: number,
) {
  "worklet";
  // A larger live marker set can arrive before React mounts the larger pool.
  const i = frame.activeCount;
  if (i >= frame.transforms.length) return;
  frame.transforms[i] = Skia.RSXform(scale, 0, x, y);
  frame.sprites[i] = cell.rect;
  frame.activeCount++;
}

/** Append the count background and proportionally spaced digits to the same frame. */
function pushGroupCountBadge(
  frame: AtlasFrame,
  cells: Record<string, AtlasCell>,
  digitWidths: Record<string, number>,
  invScale: number,
  cx: number,
  cy: number,
  repColor: string,
  count: number,
  mul: number,
  letterSpacing: number,
): void {
  "worklet";
  const text = groupCountText(count);
  const bg = cells[groupBgSig(repColor)];
  if (bg) {
    putSprite(
      frame,
      bg,
      invScale * mul,
      cx - (bg.w * mul) / 2,
      cy - (bg.h * mul) / 2,
    );
  }
  // Lay digits out proportionally (each by its own ink width), centered. The
  // configurable spacing is applied between glyph ink bounds, not inferred from
  // the widest digit — proportional fonts otherwise overlap narrow digits.
  const S = BADGE_TEXT_SCALE;
  const totalW = groupCountTextWidth(text, digitWidths, letterSpacing);
  let dx = cx - (totalW * mul) / 2;
  for (let c = 0; c < text.length; c++) {
    const w = (digitWidths[text[c]] ?? 0) * S * mul;
    const gc = cells[groupGlyphSig(text[c])];
    if (gc) {
      const gcx = dx + w / 2;
      putSprite(
        frame,
        gc,
        invScale * S * mul,
        gcx - (gc.w * S * mul) / 2,
        cy - (gc.h * S * mul) / 2,
      );
    }
    dx += w + letterSpacing * mul;
  }
}

/**
 * Self-projecting fallback for the axis-anchored kinds (graduation stem + flag,
 * clawback box) that can't be fixed-size atlas sprites. Rare, so the per-glyph
 * worklet cost here is negligible; each glyph still projects its OWN marker so
 * reordering the array can't make it flash another marker's position.
 */
function ConnectorGlyph({
  marker,
  markers,
  color,
  engine,
  padding,
  seriesSV,
  lineDataSV,
  lineLinear,
  axisY,
}: {
  marker: Marker;
  markers: SharedValue<Marker[]>;
  color: string;
  engine: MarkerEngineLayout;
  padding: ChartPadding;
  seriesSV?: SharedValue<SeriesConfig[]>;
  lineDataSV?: SharedValue<LiveChartPoint[]>;
  lineLinear?: boolean;
  axisY: SharedValue<number>;
}) {
  const { id, kind } = marker;
  // Snapshot identity controls the React tree. Read the current anchor on the
  // UI thread, including same-ID edits and in-place SharedValue.modify updates.
  const index = useDerivedValue(() => markers.get().findIndex(item => item.id === id));
  const layout = useDerivedValue(() => {
    const current = markers.get()[index.get()];
    if (current?.id !== id || current.kind !== kind || !isConnectorMarker(current)) return null;
    return projectPoint(current.time, current.value, current.seriesId, {
      canvasWidth: engine.canvasWidth.get(),
      canvasHeight: engine.canvasHeight.get(),
      padTop: padding.top,
      padBottom: padding.bottom,
      padLeft: padding.left,
      padRight: padding.right,
      timestamp: engine.timestamp.get(),
      tipTime: engine.tipTime?.get(),
      displaySeriesValues: engine.displaySeriesValues?.get(),
      smoothRecordedTail: engine.smoothRecordedTail?.get(),
      displayWindow: engine.displayWindow.get(),
      displayMin: engine.displayMin.get(),
      displayMax: engine.displayMax.get(),
      series: seriesSV?.get(),
      lineData: lineDataSV?.get(),
      lineLinear,
    });
  });

  const opacity = useDerivedValue(() => (layout.get()?.visible ? 1 : 0));

  const glyphBuilder = usePathBuilder();

  const glyphPath = useDerivedValue(() => {
    const b = glyphBuilder.value;
    const l = layout.get();
    if (l?.visible) {
      const x = l.x;
      const y = l.y;
      if (kind === "graduation") {
        b.moveTo(x, axisY.get());
        b.lineTo(x, y);
        b.moveTo(x, y - 7);
        b.lineTo(x + 8, y - 4);
        b.lineTo(x, y - 1);
        b.close();
      } else if (kind === "clawback") {
        const s = 5;
        const ay = axisY.get() - s;
        b.moveTo(x - s, ay);
        b.lineTo(x + s, ay);
        b.lineTo(x + s, ay + s * 2);
        b.lineTo(x - s, ay + s * 2);
        b.close();
      }
    }
    return b.detach();
  });

  const fill = kind === "clawback";
  return (
    <Group opacity={opacity}>
      <Path
        path={glyphPath}
        color={color}
        style={fill ? "fill" : "stroke"}
        strokeWidth={1.5}
        strokeCap="round"
        strokeJoin="round"
      />
    </Group>
  );
}

/**
 * Renders the `markers` SharedValue as canvas glyphs.
 *
 * Every "stamp" glyph (icon, pill, image, and the trade/winner/boost shapes) is
 * pre-rasterized once per distinct appearance into a single packed atlas image,
 * then drawn each frame with ONE `drawAtlas` call driven by a single worklet —
 * so per-frame UI-thread cost is O(1) mappers + one draw, not O(markers × ~9
 * derived values + N Skia subtrees). Axis-anchored kinds (graduation/clawback)
 * fall back to `ConnectorGlyph`.
 *
 * Glyph precedence per marker: `image` → `icon` (text) → built-in `kind` shape.
 */
type MarkerOverlayProps = {
  markers: SharedValue<Marker[]>;
  engine: MarkerEngineLayout;
  padding: ChartPadding;
  palette: LiveChartPalette;
  font: SkFont;
  /** Multi-series data, used to anchor markers by `seriesId`. */
  series?: SharedValue<SeriesConfig[]>;
  /** Single-series line data; anchors markers that omit `value`. */
  lineData?: SharedValue<LiveChartPoint[]>;
  /** Single-series line is drawn linear — anchor `lineData` markers on the chord. */
  lineLinear?: boolean;
  /**
   * When provided, markers it returns an element for are rendered as RN views by
   * `CustomMarkerOverlay` instead — so they're excluded from the atlas here to
   * avoid a (blurry) glyph drawn behind the custom element.
   */
  renderMarker?: (marker: Marker, ctx: MarkerRenderContext) => unknown;
  /** Collision config; `"stacked"` fans/collapses co-located markers. */
  cluster: ResolvedMarkerCluster;
};

function useMarkerSnapshot(markers: SharedValue<Marker[]>) {
  // Seed from the current markers at mount; the reaction below keeps it in sync.
  const [snapshot, setSnapshot] = useState<Marker[]>(() =>
    markers.get().slice(),
  );

  // Read the `markers` prop from closure rather than a SharedValue passed
  // through `scheduleOnRN` (which loses `.get()`); mirrors the data model.
  const pull = () => {
    setSnapshot(markers.get().slice());
  };

  useAnimatedReaction(
    () => markersSignature(markers.get()),
    /* istanbul ignore next -- scheduleOnRN from UI-thread reaction */
    (sig, prev) => {
      if (sig !== prev) scheduleOnRN(pull);
    },
    [markers, pull],
  );

  return snapshot;
}

function MarkerAtlasLayer({
  snapshot,
  slots,
  markers,
  engine,
  padding,
  palette,
  font,
  series,
  lineData,
  lineLinear,
  renderMarker,
  cluster,
}: MarkerOverlayProps & { snapshot: Marker[]; slots: number }) {
  // Ids of markers the consumer renders as custom RN views (CustomMarkerOverlay).
  // Stabilized via a string key so an inline `renderMarker` that returns the same
  // set doesn't churn `customIds`' identity (which the per-frame worklet captures).
  const customKey = useMemo(() => {
    if (!renderMarker) return "";
    let k = "";
    for (let i = 0; i < snapshot.length; i++) {
      const m = snapshot[i];
      // Detection ctx (an element-vs-null result must not depend on cluster
      // state — see CustomMarkerOverlay); the live ctx is applied there.
      const ctx: MarkerRenderContext = {
        index: i,
        isGrouped: false,
        groupCount: 0,
        side: m.side ?? "center",
      };
      if (renderMarker(m, ctx) != null) k += `${m.id}\x1f`;
    }
    return k;
  }, [snapshot, renderMarker]);
  const customIds = useMemo<Record<string, true>>(() => {
    const o: Record<string, true> = {};
    for (const id of customKey.split("\x1f")) if (id) o[id] = true;
    return o;
  }, [customKey]);

  // Rasterize at the screen's device-pixel ratio so sprites stay crisp on
  // retina canvases instead of being upscaled from a logical-sized texture.
  const dpr = PixelRatio.get();
  const clusterStacked = cluster.mode === "stacked";
  const [paletteBgR, paletteBgG, paletteBgB] = palette.bgRgb;
  const paletteLine = palette.line;
  const paletteRefLine = palette.refLine;
  const paletteDotUp = palette.dotUp;
  const paletteRefLabel = palette.refLabel;
  const atlasPalette = useMemo<MarkerAtlasPalette>(
    () => ({
      bgRgb: [paletteBgR, paletteBgG, paletteBgB],
      line: paletteLine,
      refLine: paletteRefLine,
      dotUp: paletteDotUp,
      refLabel: paletteRefLabel,
    }),
    [
      paletteBgR,
      paletteBgG,
      paletteBgB,
      paletteLine,
      paletteRefLine,
      paletteDotUp,
      paletteRefLabel,
    ],
  );
  // A dedicated group badge (object form) bakes one extra atlas cell; its image
  // identity + styling drive the rebuild key alongside the marker appearances.
  const groupBadgeCfg =
    typeof cluster.groupBadge === "object" ? cluster.groupBadge : undefined;
  const hasGroupBadge = groupBadgeCfg !== undefined;
  const groupBadgeImage = groupBadgeCfg?.image;
  const groupBadgeIcon = groupBadgeCfg?.icon;
  const groupBadgeColor = groupBadgeCfg?.color;
  const groupBadgePill = groupBadgeCfg?.pill;
  const groupBadgeSize = groupBadgeCfg?.size;
  const groupBadgeLetterSpacing = groupBadgeCfg?.letterSpacing;
  const atlasGroupBadge = useMemo<MarkerGroupBadge | undefined>(
    () =>
      hasGroupBadge
        ? {
            image: groupBadgeImage,
            icon: groupBadgeIcon,
            color: groupBadgeColor,
            pill: groupBadgePill,
            size: groupBadgeSize,
            letterSpacing: groupBadgeLetterSpacing,
          }
        : undefined,
    [
      hasGroupBadge,
      groupBadgeImage,
      groupBadgeIcon,
      groupBadgeColor,
      groupBadgePill,
      groupBadgeSize,
      groupBadgeLetterSpacing,
    ],
  );
  const atlas = useMemo(
    () =>
      buildMarkerAtlas(
        snapshot.filter((m) => !customIds[m.id]),
        atlasPalette,
        font,
        dpr,
        clusterStacked,
        atlasGroupBadge,
      ),
    [
      snapshot,
      customIds,
      atlasPalette,
      font,
      dpr,
      clusterStacked,
      atlasGroupBadge,
    ],
  );
  const cells: Record<string, AtlasCell> = atlas.cells;
  const atlasImage = atlas.image;
  const digitWidths = atlas.digitWidths;
  // Inverse of the texture's device-pixel scale; shrinks each hi-res cell back
  // to its logical on-canvas size in the per-frame blit.
  const invScale = 1 / atlas.scale;

  // One pooled, ping-ponged projection buffer reused every frame (no per-frame
  // array allocation for the projection itself).
  const projRef = useRef<{
    a: ProjectedMarker[];
    b: ProjectedMarker[];
    tick: boolean;
  } | null>(null);
  if (projRef.current === null) {
    projRef.current = { a: [], b: [], tick: false };
  }
  const atlasFrameRef = useRef<ReturnType<typeof makeAtlasPool> | null>(null);
  if (atlasFrameRef.current === null) {
    // react-doctor-disable-next-line react-doctor/no-ref-current-in-render -- lazy initialization once per keyed atlas, as in DegenParticlesOverlay
    atlasFrameRef.current = makeAtlasPool(slots);
  }

  // Single per-frame worklet: project all markers, then emit a transform +
  // source rect for each visible atlas marker. Three mappers total regardless
  // of marker count (this + the two thin readers below).
  const atlasData = useDerivedValue(() => {
    const ms = markers.get();
    const proj = projRef.current!;
    proj.tick = !proj.tick;
    const buf = proj.tick ? proj.a : proj.b;
    projectMarkers(ms, buf, {
      canvasWidth: engine.canvasWidth.get(),
      canvasHeight: engine.canvasHeight.get(),
      padTop: padding.top,
      padBottom: padding.bottom,
      padLeft: padding.left,
      padRight: padding.right,
      timestamp: engine.timestamp.get(),
      tipTime: engine.tipTime?.get(),
      displaySeriesValues: engine.displaySeriesValues?.get(),
      smoothRecordedTail: engine.smoothRecordedTail?.get(),
      displayWindow: engine.displayWindow.get(),
      displayMin: engine.displayMin.get(),
      displayMax: engine.displayMax.get(),
      series: series?.get(),
      lineData: lineData?.get(),
      lineLinear,
    });
    clusterMarkers(ms, buf, {
      config: cluster,
      minY: 0,
      maxY: engine.canvasHeight.get(),
    });
    const atlasFrames = atlasFrameRef.current!;
    atlasFrames.tick = !atlasFrames.tick;
    const frame = atlasFrames.tick ? atlasFrames.a : atlasFrames.b;
    const previousCount = frame.activeCount;
    frame.activeCount = 0;
    for (let i = 0; i < ms.length; i++) {
      const pt = buf[i];
      // Collapsed-cluster members fold into their representative's badge.
      if (!pt.visible || pt.hidden) continue;
      const m = ms[i];
      if (isConnectorMarker(m)) continue;
      // Custom-rendered markers are floated as RN views, not drawn here.
      if (customIds[m.id]) continue;
      // Collapsed cluster. By default a round count badge; with
      // `groupBadge: "marker"` the representative marker's own glyph, or with a
      // `MarkerGroupBadge` object a dedicated baked badge — either optionally
      // carrying a corner count, all within this one `drawAtlas`.
      if (pt.isGrouped) {
        const repColor = m.color ?? defaultMarkerColor(m.kind, palette);
        const gb = cluster.groupBadge;
        // Pick the non-count glyph cell: a dedicated group badge (object form)
        // or the representative marker's own appearance.
        const glyphCell =
          typeof gb === "object" && gb !== null
            ? cells[GROUP_BADGE_SIG]
            : gb === "marker"
              ? cells[markerAppearanceSig(m)]
              : undefined;
        if (glyphCell) {
          putSprite(
            frame,
            glyphCell,
            invScale,
            pt.x - glyphCell.w / 2,
            pt.y - glyphCell.h / 2,
          );
          if (cluster.showGroupCount) {
            pushGroupCountBadge(
              frame,
              cells,
              digitWidths,
              invScale,
              pt.x + (glyphCell.w / 2) * GROUP_CORNER_INSET,
              pt.y - (glyphCell.h / 2) * GROUP_CORNER_INSET,
              repColor,
              pt.groupCount,
              GROUP_CORNER_SCALE,
              groupBadgeCfg?.letterSpacing ?? 0,
            );
          }
          continue;
        }
        // Default — or fall back here when a non-count badge has no baked cell
        // (e.g. an empty group-badge config): the round count badge.
        pushGroupCountBadge(
          frame,
          cells,
          digitWidths,
          invScale,
          pt.x,
          pt.y,
          repColor,
          pt.groupCount,
          1,
          groupBadgeCfg?.letterSpacing ?? 0,
        );
        continue;
      }
      const cell = cells[markerAppearanceSig(m)];
      if (!cell) continue;
      // Center the cell on the projected point. The cell's source rect is in
      // device pixels, so scale by 1/dpr to land it at its logical size.
      putSprite(frame, cell, invScale, pt.x - cell.w / 2, pt.y - cell.h / 2);
    }
    // Clear just the slots vacated since this buffer was last displayed.
    for (let i = frame.activeCount; i < previousCount; i++) {
      frame.transforms[i] = atlasFrames.hiddenTransform;
      frame.sprites[i] = atlasFrames.hiddenSprite;
    }
    return frame;
  }, [
    cells,
    customIds,
    invScale,
    digitWidths,
    markers,
    engine,
    padding,
    palette,
    series,
    lineData,
    lineLinear,
    cluster,
  ]);
  const transforms = useDerivedValue(
    () => atlasData.get().transforms,
    [atlasData],
  );
  const sprites = useDerivedValue(() => atlasData.get().sprites, [atlasData]);

  return atlasImage ? (
    <Atlas image={atlasImage} sprites={sprites} transforms={transforms} />
  ) : null;
}

export function MarkerOverlay(props: MarkerOverlayProps) {
  const { engine, padding, palette, series, lineData, lineLinear } = props;
  const snapshot = useMarkerSnapshot(props.markers);
  const slots = atlasSlotsFor(snapshot.length, props.cluster);
  const axisY = useDerivedValue(
    () => engine.canvasHeight.get() - padding.bottom,
  );
  const connectors = snapshot.filter(isConnectorMarker);

  // Skia can read sprites and transforms on opposite sides of a UI frame.
  // Keep their lengths fixed for the lifetime of both readers and replace
  // them together with the Atlas whenever its capacity changes (#462).
  return (
    <Group>
      <MarkerAtlasLayer
        key={slots}
        {...props}
        snapshot={snapshot}
        slots={slots}
      />
      {connectors.map((m) => (
        <ConnectorGlyph
          key={m.id}
          marker={m}
          markers={props.markers}
          color={m.color ?? defaultMarkerColor(m.kind, palette)}
          engine={engine}
          padding={padding}
          seriesSV={series}
          lineDataSV={lineData}
          lineLinear={lineLinear}
          axisY={axisY}
        />
      ))}
    </Group>
  );
}
