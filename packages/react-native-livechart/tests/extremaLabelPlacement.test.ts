import { placeExtremaLabel } from "../src/math/extremaLabelPlacement";
import type { TagRect } from "../src/math/referenceTagStack";
import type { AxisLabelConfig } from "../src/types";

const plot = { x: 0, y: 10, w: 200, h: 150 };
const badge = { x: 64, y: 16, w: 36, h: 14 };
const connector = { x: 104, y: 22, w: 96, h: 1 };

function high(
  x: number,
  obstacles: TagRect[],
  config?: Exclude<AxisLabelConfig["collision"], false>,
) {
  return placeExtremaLabel("top", { x, y: 17, w: 20, h: 12 }, 33, 4, plot, obstacles, config);
}

it("flips away from either the pill or its connector, only while intersecting", () => {
  expect(high(68, [badge])).toEqual({ x: 68, y: 37, opacity: 1 });
  expect(high(151, [connector])).toEqual({ x: 151, y: 37, opacity: 1 });
  expect(high(151, [badge])).toEqual({ x: 151, y: 17, opacity: 1 });
  expect(high(68, [])).toEqual({ x: 68, y: 17, opacity: 1 });
});

it("reserves the bottom strip for a custom overlay and ignores negative clearance", () => {
  const preferred = { x: 55, y: 140, w: 20, h: 12 };
  expect(placeExtremaLabel("bottom", preferred, 136, 4, plot, [], { edgeClearance: 20 }))
    .toEqual({ x: 55, y: 120, opacity: 1 });
  expect(placeExtremaLabel("bottom", preferred, 136, 4, plot, [], { edgeClearance: -20 }).y).toBe(140);
});

it("shifts to the nearest free space that fits all rectangles", () => {
  expect(high(80, [badge], { mode: "shift" })).toEqual({ x: 102, y: 17, opacity: 1 });
  expect(high(80, [badge, connector], { mode: "shift" })).toEqual({ x: 42, y: 17, opacity: 1 });
  expect(high(80, [], { mode: "shift", edgeClearance: 20 }).opacity).toBe(0);
});

it("hides an obstructed label on request or if the alternate side is also blocked", () => {
  expect(high(68, [badge], { mode: "hide" }).opacity).toBe(0);
  expect(high(68, [badge, { ...badge, y: 40 }]).opacity).toBe(0);
  expect(high(68, [], { mode: "hide" }).opacity).toBe(1);
});
