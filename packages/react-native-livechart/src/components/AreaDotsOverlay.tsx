import {
  Path,
  Shader,
  Skia,
  type SkPath,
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

/**
 * Most lattice columns the fade carries: 3072 px at the default 12 px pitch,
 * 1024 px at a 4 px pitch. Columns past it take the last column's line height.
 */
export const FADE_COLUMNS = 256;

/**
 * Build a balanced constant-index lookup of `lineY[floor(column)]`, clamped to
 * the array. SkSL only indexes a uniform array with a constant, so a linear
 * loop would make every covered fragment walk every column; this tree selects
 * the column in `ceil(log2(count))` comparisons (eight for 256 columns).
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
  float top = lineAt(floor(xy.x / spacing));
  float span = bottom - top;
  float centreY = xy.y - c.y;
  float fade = span > 0.0 ? clamp(1.0 - (centreY - top) / span, 0.0, 1.0) : 0.0;
  float a = color.a * cov * fade;
  return half4(half3(color.rgb) * a, a);
}`;
}

// Compiled once. Null only if the SkSL fails to compile (then the overlay no-ops).
const DOT_EFFECT = Skia.RuntimeEffect.Make(DOT_SKSL);
const FADE_EFFECT = Skia.RuntimeEffect.Make(
  buildFadeShaderSource(FADE_COLUMNS),
);

/** What the fade reads: the drawn line's points and where the fill closes. */
export interface AreaDotsFade {
  /** The drawn points, flat `[x0, y0, x1, y1, …]`, oldest first. */
  linePoints: SharedValue<number[]>;
  canvasHeight: SharedValue<number>;
  /** The fill closes at `canvasHeight - paddingBottom`. */
  paddingBottom: number;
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

/**
 * The line's height at each lattice column's centre, by straight interpolation
 * between the drawn points. Exported for tests.
 */
export function columnLineY(
  pts: readonly number[],
  spacing: number,
  bottom: number,
): number[] {
  "worklet";
  const out = new Array<number>(FADE_COLUMNS);
  const n = pts.length >> 1;
  let at = 0;
  for (let k = 0; k < FADE_COLUMNS; k++) {
    if (n === 0) {
      out[k] = bottom;
      continue;
    }
    const x = (k + 0.5) * spacing;
    while (at < n - 2 && pts[2 * (at + 1)] < x) at++;
    const x0 = pts[2 * at];
    const y0 = pts[2 * at + 1];
    if (n === 1) {
      out[k] = y0;
      continue;
    }
    const dx = pts[2 * at + 2] - x0;
    const t = dx > 0 ? Math.min(1, Math.max(0, (x - x0) / dx)) : 0;
    out[k] = y0 + t * (pts[2 * at + 3] - y0);
  }
  return out;
}

/**
 * Dot-lattice area fill: the live `fillPath` painted with a procedural dot
 * shader. One GPU fill draw — the dots are generated in the fragment shader from
 * the screen-space coordinate, so there is no Points geometry and no per-frame
 * clip/`saveLayer` (which is what made the earlier clipped-`Points` approach
 * drop frames). See `AreaDotsConfig`.
 */
export function AreaDotsOverlay({
  fillPath,
  color,
  spacing,
  size,
  fade,
}: AreaDotsOverlayProps) {
  /* istanbul ignore next -- defensive: DOT_SKSL is static and compiles */
  if (!DOT_EFFECT) return null;
  if (fade && FADE_EFFECT) {
    return (
      <FadedDots
        effect={FADE_EFFECT}
        fillPath={fillPath}
        color={color}
        spacing={spacing}
        size={size}
        fade={fade}
      />
    );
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

function FadedDots({
  fillPath,
  color,
  spacing,
  size,
  fade,
  effect,
}: AreaDotsOverlayProps & { fade: AreaDotsFade; effect: SkRuntimeEffect }) {
  const { linePoints, canvasHeight, paddingBottom } = fade;
  // Recomputed on the UI thread when the line moves; no React render.
  const uniforms = useDerivedValue(() => {
    const bottom = canvasHeight.get() - paddingBottom;
    return {
      spacing,
      radius: size / 2,
      color,
      bottom,
      lineY: columnLineY(linePoints.get(), spacing, bottom),
    };
  });
  return (
    <Path path={fillPath} style="fill">
      <Shader source={effect} uniforms={uniforms} />
    </Path>
  );
}
