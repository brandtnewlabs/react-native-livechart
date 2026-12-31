import {
  buildColumnLookupTree,
  buildFadeShaderSource,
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
    // Two spaces per level, starting at two: six levels for 64 columns.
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
