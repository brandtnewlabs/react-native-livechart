import {
  Path,
  Shader,
  Skia,
  type SkPath,
  type SkRect,
  type SkRuntimeEffect,
} from "@shopify/react-native-skia";
import { useDerivedValue, type SharedValue } from "react-native-reanimated";

/**
 * Screen-fixed dot lattice as a procedural fragment shader. `xy` is the canvas
 * coordinate, so the lattice is fixed in screen space (the line scrolls over it).
 * Each `spacing`×`spacing` cell holds one dot of radius `radius`, centered, with
 * ~1px antialiasing. Returns premultiplied alpha (Skia's shader convention).
 */
const DOT_SKSL = `
uniform float spacing;
uniform float radius;
uniform vec4 color; // straight-alpha rgba, 0..1

half4 main(vec2 xy) {
  vec2 c = mod(xy, spacing) - 0.5 * spacing;
  float d = length(c);
  float cov = clamp(radius + 0.5 - d, 0.0, 1.0);
  float a = color.a * cov;
  return half4(half3(color.rgb) * a, a);
}`;

/** Number of heights per shader draw. Wide charts tile at lattice boundaries. */
export const FADE_COLUMNS = 64;

/**
 * Build a balanced constant-index lookup of `lineY[floor(column)]`, clamped to
 * the array. SkSL only indexes a uniform array with a constant, so a linear
 * loop would make every covered fragment walk every column; this tree selects
 * the column in `ceil(log2(count))` comparisons (six for 64 columns).
 */
export function buildColumnLookupTree(count: number): string {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("Area dots fade needs at least one column");
  }

  const build = (first: number, end: number, indent: string): string => {
    if (end - first === 1) return `${indent}return lineY[${first}];`;
    const middle = Math.floor((first + end) / 2);
    const childIndent = `${indent}  `;
    return `${indent}if (column < float(${middle})) {
${build(first, middle, childIndent)}
${indent}} else {
${build(middle, end, childIndent)}
${indent}}`;
  };

  return build(0, count, "  ");
}

/**
 * The lattice with each column faded from the line to the baseline, as
 * liveline's area fill does: a dot centred at height `y`, under a line at
 * `lineY` in its column, draws at `1 - (y - lineY) / (bottom - lineY)` of the
 * color's alpha.
 */
export function buildFadeShaderSource(count: number): string {
  return `
uniform float spacing;
uniform float radius;
uniform vec4 color; // straight-alpha rgba, 0..1
uniform float bottom;
uniform float pitch;
uniform float firstColumn;
uniform float lineY[${count}];

float lineAt(float column) {
${buildColumnLookupTree(count)}
}

half4 main(vec2 xy) {
  vec2 c = mod(xy, spacing) - 0.5 * spacing;
  float cov = clamp(radius + 0.5 - length(c), 0.0, 1.0);
  if (cov <= 0.0) {
    return half4(0.0);
  }
  float top = lineAt(floor(xy.x / pitch) - firstColumn);
  float span = bottom - top;
  float centreY = xy.y - c.y;
  float fade = span > 0.0 ? clamp(1.0 - (centreY - top) / span, 0.0, 1.0) : 0.0;
  float a = color.a * cov * fade;
  return half4(half3(color.rgb) * a, a);
}`;
}

// Compiled once. Null only if the SkSL fails to compile (then the overlay no-ops).
const DOT_EFFECT = Skia.RuntimeEffect.Make(DOT_SKSL);
let fadeEffect: SkRuntimeEffect | null | undefined;

function getFadeEffect() {
  if (fadeEffect === undefined) {
    // Native Skia may throw on a shader compile error. Keep ordinary dots as
    // the fallback, and only compile the larger shader when fade is requested.
    try {
      fadeEffect = Skia.RuntimeEffect.Make(buildFadeShaderSource(FADE_COLUMNS));
    } catch {
      fadeEffect = null;
    }
  }
  return fadeEffect;
}

interface AreaDotsFade {
  geometry: Pick<SharedValue<{ dotHeights?: number[] }>, "get">;
  pitch: number;
  width: number;
  height: number;
  bottom: number;
}

interface AreaDotsOverlayProps {
  /** Live area-under-line path (`fillPath`). Filling it with the dot shader keeps
   *  the dots inside the under-line region — no per-frame clip layer. */
  fillPath: SharedValue<SkPath>;
  /** Dot color as `[r, g, b, a]`, channels 0..1 (alpha already folded with the
   *  config `opacity`). */
  color: number[];
  /** Lattice pitch (px) between dots. */
  spacing: number;
  /** Dot diameter (px). */
  size: number;
  /** Fade each column from the line to the baseline (`AreaDotsConfig.fade`). */
  fade?: AreaDotsFade;
}

/** The dot shader paints the existing fill path, preserving its curves and gaps. */
export function AreaDotsOverlay({
  fillPath,
  color,
  spacing,
  size,
  fade,
}: AreaDotsOverlayProps) {
  /* istanbul ignore next -- defensive: DOT_SKSL is static and compiles */
  if (!DOT_EFFECT) return null;
  const effect = fade && getFadeEffect();
  if (fade && effect) {
    const tileWidth = fade.pitch * FADE_COLUMNS;
    const count = Math.ceil(fade.width / tileWidth);
    return Array.from({ length: count }, (_, tile) => (
      <FadedDotTile
        key={tile}
        effect={effect}
        fillPath={fillPath}
        color={color}
        spacing={spacing}
        size={size}
        fade={fade}
        firstColumn={tile * FADE_COLUMNS}
        clip={count > 1
          ? { x: tile * tileWidth, y: 0, width: tileWidth, height: fade.height }
          : undefined}
      />
    ));
  }
  return (
    <Path path={fillPath} style="fill">
      <Shader
        source={DOT_EFFECT}
        uniforms={{ spacing, radius: size / 2, color }}
      />
    </Path>
  );
}

function FadedDotTile({
  fillPath,
  color,
  spacing,
  size,
  fade,
  effect,
  firstColumn,
  clip,
}: AreaDotsOverlayProps & {
  fade: AreaDotsFade;
  effect: SkRuntimeEffect;
  firstColumn: number;
  clip?: SkRect;
}) {
  const { geometry, bottom, pitch } = fade;
  // Recomputed on the UI thread when the line moves; no React render.
  const uniforms = useDerivedValue(() => {
    const heights = geometry.get().dotHeights;
    const lineY = new Array<number>(FADE_COLUMNS);
    for (let i = 0; i < FADE_COLUMNS; i++) {
      lineY[i] = heights?.[firstColumn + i] ?? bottom;
    }
    return {
      spacing,
      radius: size / 2,
      color,
      bottom,
      pitch,
      firstColumn,
      lineY,
    };
  });
  return (
    <Path path={fillPath} style="fill" clip={clip}>
      <Shader source={effect} uniforms={uniforms} />
    </Path>
  );
}
