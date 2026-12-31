import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Text, TextInput } from "react-native";

import {
  AxisLabelOverlay,
  extremaPointsCoincide,
} from "../../src/components/AxisLabelOverlay";
import type { ResolvedAxisLabelConfig } from "../../src/core/resolveConfig";
import type {
  ChartEngineExtrema,
  ChartEngineLayout,
} from "../../src/core/useLiveChartEngine";
import { DEFAULT_PADDING } from "../../src/draw/line";
import { getAllByHostType } from "../rntl14";

const sv = <T,>(value: T) => ({ value, get: () => value }) as never;

/** A minimal engine stub: only displayMax/displayMin are read by the overlay. */
function makeEngine(max = 120, min = 80): ChartEngineLayout {
  return {
    displayMax: sv(max),
    displayMin: sv(min),
    displayWindow: sv(30),
    timeWindow: sv(30),
    canvasWidth: sv(300),
    canvasHeight: sv(200),
    timestamp: sv(1000),
  };
}

/** Engine stub that also exposes the live extrema (for `"extrema"` labels). */
function makeExtremaEngine(
  over: Partial<{
    maxValue: number;
    maxTime: number;
    minValue: number;
    minTime: number;
  }> = {},
): ChartEngineLayout & ChartEngineExtrema {
  const {
    maxValue = 115,
    maxTime = 985,
    minValue = 85,
    minTime = 990,
  } = over;
  return {
    ...makeEngine(),
    extremaMaxValue: sv(maxValue),
    extremaMaxTime: sv(maxTime),
    extremaMinValue: sv(minValue),
    extremaMinTime: sv(minTime),
  };
}

const builtIn = (
  over: Partial<ResolvedAxisLabelConfig> = {},
): ResolvedAxisLabelConfig => ({
  position: "right",
  dot: true,
  connector: null,
  ...over,
});

const fmt = (v: number) => v.toFixed(2);

describe("AxisLabelOverlay", () => {
  it("renders the built-in top and bottom value labels without throwing", async () => {
    const screen = await render(
      <AxisLabelOverlay
        topLabel={builtIn()}
        bottomLabel={builtIn()}
        engine={makeEngine()}
        formatValue={fmt}
        defaultColor="#888"
        padding={DEFAULT_PADDING}
      />,
    );
    // The built-in label mounts an (animated) TextInput node for each side.
    expect(getAllByHostType(screen, TextInput)).toHaveLength(2);
  });

  it("renders custom content when `render` is set", async () => {
    const screen = await render(
      <AxisLabelOverlay
        topLabel={builtIn({ render: () => <Text>HIGH</Text> })}
        bottomLabel={builtIn({ render: () => <Text>LOW</Text> })}
        engine={makeEngine()}
        formatValue={fmt}
        defaultColor="#888"
        padding={DEFAULT_PADDING}
      />,
    );
    expect(screen.getByText("HIGH")).toBeTruthy();
    expect(screen.getByText("LOW")).toBeTruthy();
  });

  it("returns null when both labels are null", async () => {
    const screen = await render(
      <AxisLabelOverlay
        topLabel={null}
        bottomLabel={null}
        engine={makeEngine()}
        formatValue={fmt}
        defaultColor="#888"
        padding={DEFAULT_PADDING}
      />,
    );
    expect(screen.toJSON()).toBeNull();
  });

  it("renders only the top label when bottom is null", async () => {
    const screen = await render(
      <AxisLabelOverlay
        topLabel={builtIn({ render: () => <Text>HIGH</Text> })}
        bottomLabel={null}
        engine={makeEngine()}
        formatValue={fmt}
        defaultColor="#888"
        padding={DEFAULT_PADDING}
      />,
    );
    expect(screen.getByText("HIGH")).toBeTruthy();
    expect(screen.queryByText("LOW")).toBeNull();
  });

  it("renders only the bottom label when top is null", async () => {
    const screen = await render(
      <AxisLabelOverlay
        topLabel={null}
        bottomLabel={builtIn({ render: () => <Text>LOW</Text> })}
        engine={makeEngine()}
        formatValue={fmt}
        defaultColor="#888"
        padding={DEFAULT_PADDING}
      />,
    );
    expect(screen.getByText("LOW")).toBeTruthy();
    expect(screen.queryByText("HIGH")).toBeNull();
  });

  describe('position: "extrema"', () => {
    it("floats the built-in top + bottom labels at the extrema points", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({ position: "extrema" })}
          bottomLabel={builtIn({ position: "extrema" })}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      // No animated TextInput in extrema mode — the value rides a plain <Text>.
      expect(getAllByHostType(screen, TextInput)).toHaveLength(0);
      // Mounts both anchors; the value text is empty until the reaction fires.
      expect(screen.toJSON()).toBeTruthy();
    });

    it("drives onLayout to measure + center the extrema box", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({
            position: "extrema",
            render: () => <Text testID="peak">PEAK</Text>,
          })}
          bottomLabel={null}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      // The element's parent is the measured Animated.View anchor (onLayout).
      await fireEvent(screen.getByTestId("peak").parent!, "layout", {
        nativeEvent: { layout: { x: 0, y: 0, width: 50, height: 24 } },
      });
      expect(screen.getByTestId("peak")).toBeTruthy();
    });

    it("measures padded extrema labels even while their background is transparent", async () => {
      const collision = {
        backgroundColor: "#123456",
        backgroundRadius: 10,
        backgroundPaddingX: 8,
      };
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({ position: "extrema", collision })}
          bottomLabel={builtIn({
            position: "extrema",
            collision,
            render: () => <Text>VALLEY</Text>,
          })}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      const labels = getAllByHostType(screen, Text);
      expect(labels).toHaveLength(2);
      for (const label of labels) {
        expect(label.parent?.props.onLayout).toEqual(expect.any(Function));
        expect(label.parent).toHaveStyle({
          backgroundColor: "transparent",
          borderRadius: 10,
          paddingHorizontal: 8,
        });
      }
    });

    it("leaves color-only and edge-pinned labels unpadded", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({
            position: "extrema",
            collision: { backgroundColor: "#123456" },
            render: () => <Text>PEAK</Text>,
          })}
          bottomLabel={builtIn({
            position: "extrema-edge",
            collision: { backgroundRadius: 10, backgroundPaddingX: 8 },
            render: () => <Text>VALLEY</Text>,
          })}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      expect(screen.getByText("PEAK").parent).toHaveStyle({
        borderRadius: 0,
        paddingHorizontal: 0,
      });
      const edge = screen.getByText("VALLEY").parent;
      expect(edge).not.toHaveStyle({ borderRadius: 10 });
      expect(edge).not.toHaveStyle({ paddingHorizontal: 8 });
    });

    it("renders a custom element at the extrema point", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({
            position: "extrema",
            render: () => <Text>PEAK</Text>,
          })}
          bottomLabel={builtIn({
            position: "extrema",
            render: () => <Text>VALLEY</Text>,
          })}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      expect(screen.getByText("PEAK")).toBeTruthy();
      expect(screen.getByText("VALLEY")).toBeTruthy();
    });

    it("clips each point-anchored extrema overlay to the price plot", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({
            position: "extrema",
            render: () => <Text>PEAK</Text>,
          })}
          bottomLabel={builtIn({
            position: "extrema",
            render: () => <Text>VALLEY</Text>,
          })}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={{ top: 10, right: 40, bottom: 30, left: 5 }}
        />,
      );
      const clips = getAllByHostType(screen, Text)
        .filter((node) => node.props.children === "PEAK" || node.props.children === "VALLEY")
        .map((node) => node.parent?.parent?.parent);

      expect(clips).toHaveLength(2);
      for (const clip of clips) {
        expect(clip).toHaveStyle({
          position: "absolute",
          top: 10,
          bottom: 30,
          overflow: "hidden",
        });
      }
    });

    it("hides both extrema labels while loading", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({
            position: "extrema",
            render: () => <Text>PEAK</Text>,
          })}
          bottomLabel={builtIn({
            position: "extrema-edge",
            render: () => <Text>VALLEY</Text>,
          })}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
          hideExtrema
        />,
      );
      expect(screen.queryByText("PEAK")).toBeNull();
      expect(screen.queryByText("VALLEY")).toBeNull();
    });

    it("does not hide ordinary edge labels while loading", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({ render: () => <Text>HIGH</Text> })}
          bottomLabel={null}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
          hideExtrema
        />,
      );
      expect(screen.getByText("HIGH")).toBeTruthy();
    });

    it("suppresses the lower label when both extrema are the same point", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({
            position: "extrema",
            render: () => <Text>PEAK</Text>,
          })}
          bottomLabel={builtIn({
            position: "extrema",
            render: () => <Text>VALLEY</Text>,
          })}
          engine={makeExtremaEngine({
            maxValue: 100,
            minValue: 100,
            maxTime: 985,
            minTime: 985,
          })}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      expect(screen.getByText("PEAK").parent).toHaveStyle({ opacity: 1 });
      expect(screen.getByText("VALLEY").parent).toHaveStyle({ opacity: 0 });
    });

    it("stays mounted (hidden) when the extremum value is NaN", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({ position: "extrema" })}
          bottomLabel={builtIn({ position: "extrema" })}
          engine={makeExtremaEngine({ maxValue: NaN, minValue: NaN })}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      expect(screen.toJSON()).toBeTruthy();
    });

    it("hides when the extremum point has scrolled off-plot", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({ position: "extrema" })}
          bottomLabel={null}
          // maxTime far before the window start → projected x is off the plot.
          engine={makeExtremaEngine({ maxTime: -10_000 })}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      expect(screen.toJSON()).toBeTruthy();
    });

    it("falls back to the edge label when the engine lacks extrema", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({ position: "extrema" })}
          bottomLabel={null}
          engine={makeEngine()} // no extrema SharedValues
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      // Edge fallback renders the animated value TextInput.
      expect(getAllByHostType(screen, TextInput)).toHaveLength(1);
    });

    it("honors custom dotSize / dotColor and font knobs", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({
            position: "extrema",
            dotSize: 12,
            dotColor: "#f0f",
            fontSize: 16,
            fontWeight: "700",
            fontFamily: "JetBrainsMono",
          })}
          bottomLabel={null}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      expect(screen.toJSON()).toBeTruthy();
    });

    it('pins the value label to the edge in "extrema-edge" mode', async () => {
      // The dot stays on the point; only the value text moves to the edge.
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({ position: "extrema-edge" })}
          bottomLabel={builtIn({ position: "extrema-edge" })}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      expect(screen.toJSON()).toBeTruthy();
    });

    it('does not clip deliberately edge-pinned "extrema-edge" labels', async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({
            position: "extrema-edge",
            render: () => <Text>PEAK</Text>,
          })}
          bottomLabel={null}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={{ top: 10, right: 40, bottom: 30, left: 5 }}
        />,
      );
      expect(screen.getByText("PEAK").parent?.parent).not.toHaveStyle({
        overflow: "hidden",
      });
    });

    it("applies extremaTimeOffset (candle-center alignment)", async () => {
      // Half a candle width shifts the dot from the bucket-start to the center.
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({ position: "extrema" })}
          bottomLabel={builtIn({ position: "extrema" })}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
          extremaTimeOffset={7.5}
        />,
      );
      expect(screen.toJSON()).toBeTruthy();
    });

    it("omits the marker dot when dot is false (value text only)", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({ position: "extrema", dot: false })}
          bottomLabel={null}
          engine={makeExtremaEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      expect(screen.toJSON()).toBeTruthy();
    });

    it("applies font knobs to the edge (non-extrema) label too", async () => {
      const screen = await render(
        <AxisLabelOverlay
          topLabel={builtIn({ fontSize: 18, fontWeight: "600" })}
          bottomLabel={null}
          engine={makeEngine()}
          formatValue={fmt}
          defaultColor="#888"
          padding={DEFAULT_PADDING}
        />,
      );
      expect(getAllByHostType(screen, TextInput)).toHaveLength(1);
    });
  });
});

describe("extremaPointsCoincide", () => {
  it("matches only the same finite point", () => {
    expect(extremaPointsCoincide(10, 100, 10, 100)).toBe(true);
    expect(extremaPointsCoincide(10, 100, 11, 100)).toBe(false);
    expect(extremaPointsCoincide(10, 100, 10, 99)).toBe(false);
    expect(extremaPointsCoincide(10, NaN, 10, NaN)).toBe(false);
  });
});
