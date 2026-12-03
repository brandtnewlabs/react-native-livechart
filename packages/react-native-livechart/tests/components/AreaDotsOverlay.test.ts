import {
  buildColumnLookupTree,
  buildFadeShaderSource,
  columnLineY,
  FADE_COLUMNS,
} from "../../src/components/AreaDotsOverlay";

describe("AreaDotsOverlay fade lookup", () => {
  it("builds one constant-index leaf per column", () => {
    const tree = buildColumnLookupTree(5);

    expect(tree.match(/return lineY\[/g)).toHaveLength(5);
    for (let column = 0; column < 5; column++) {
      expect(tree).toContain(`return lineY[${column}];`);
    }
    expect(tree).toContain("if (column < float(2))");
  });

  it("picks a column in logarithmic comparisons", () => {
    const tree = buildColumnLookupTree(FADE_COLUMNS);
    const deepest = Math.max(
      ...tree.split("\n").map((line) => line.length - line.trimStart().length),
    );
    // Two spaces per level, starting at two: eight levels for 256 columns.
    expect((deepest - 2) / 2).toBe(Math.ceil(Math.log2(FADE_COLUMNS)));
  });

  it("rejects an empty column count", () => {
    expect(() => buildColumnLookupTree(0)).toThrow();
    expect(() => buildColumnLookupTree(1.5)).toThrow();
  });

  it("indexes the uniform array only with constants", () => {
    const source = buildFadeShaderSource(FADE_COLUMNS);

    expect(source).toContain(`uniform float lineY[${FADE_COLUMNS}];`);
    expect(source).not.toMatch(/lineY\[[^0-9\]]/);
    expect(source).not.toContain("for (");
  });
});

describe("columnLineY", () => {
  const bottom = 100;

  it("returns one height per column", () => {
    expect(columnLineY([0, 10, 100, 20], 4, bottom)).toHaveLength(FADE_COLUMNS);
  });

  it("puts every column on the baseline with no points", () => {
    const ys = columnLineY([], 4, bottom);
    expect(ys.every((y) => y === bottom)).toBe(true);
  });

  it("holds a single point's height across the chart", () => {
    const ys = columnLineY([20, 30], 4, bottom);
    expect(ys.every((y) => y === 30)).toBe(true);
  });

  it("interpolates the line at each column's centre", () => {
    // A line from (0, 0) to (40, 40): the column centres sit at 2, 6, 10, ….
    const ys = columnLineY([0, 0, 40, 40], 4, bottom);
    expect(ys[0]).toBe(2);
    expect(ys[1]).toBe(6);
    expect(ys[9]).toBe(38);
  });

  it("follows each segment of a multi-point line", () => {
    const ys = columnLineY([0, 50, 10, 10, 20, 30], 10, bottom);
    expect(ys[0]).toBe(30); // x = 5, halfway from 50 to 10
    expect(ys[1]).toBe(20); // x = 15, halfway from 10 to 30
  });

  it("clamps columns outside the drawn points to the ends", () => {
    const ys = columnLineY([20, 10, 40, 30], 4, bottom);
    expect(ys[0]).toBe(10); // x = 2, left of the first point
    expect(ys[FADE_COLUMNS - 1]).toBe(30); // far right of the last point
  });

  it("does not divide by zero on a vertical segment", () => {
    const ys = columnLineY([10, 10, 10, 60], 4, bottom);
    expect(ys.every(Number.isFinite)).toBe(true);
  });
});
