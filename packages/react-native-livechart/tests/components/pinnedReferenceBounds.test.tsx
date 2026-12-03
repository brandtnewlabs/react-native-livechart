import { render } from "@testing-library/react-native";
import { matchFont } from "@shopify/react-native-skia";
import { ReferenceLineOverlay } from "../../src/components/ReferenceLineOverlay";
import { DEFAULT_PADDING } from "../../src/draw/line";
import type { TagRect } from "../../src/math/referenceTagStack";
import { resolveTheme } from "../../src/theme";
import { makeMutable } from "react-native-reanimated";

jest.mock("react-native-reanimated", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  return {
    ...jest.requireActual("react-native-reanimated"),
    // The test runtime has no UI mapper. Sample the rendered frame after commit.
    useAnimatedReaction: <T,>(read: () => T, react: (value: T) => void) => {
      React.useEffect(() => react(read()));
    },
  };
});

it("reserves the actual offset badge and clears it when the reference returns in range", async () => {
  const output = makeMutable<TagRect[]>([]);
  const engine = {
    canvasWidth: makeMutable(300), canvasHeight: makeMutable(180),
    displayMin: makeMutable(0), displayMax: makeMutable(100),
    timestamp: makeMutable(1000), displayWindow: makeMutable(60), timeWindow: makeMutable(60),
  };
  const props = {
    badgeLayer: true, pinnedBounds: output, engine, padding: DEFAULT_PADDING,
    font: matchFont({ fontSize: 12 }), palette: resolveTheme("#0080ff", "light"),
    formatValue: String,
  };
  const line = { value: 150, label: "Limit", badge: { position: "center" as const, offsetY: 3 } };
  const screen = await render(<ReferenceLineOverlay {...props} line={line} />);
  // A centered name pill has no connector. Its reserved bounds must match
  // its drawn center even when the caller offsets its chrome.
  const [pill] = output.get();
  expect(output.get()).toHaveLength(1);
  expect(pill.y + pill.h / 2).toBeCloseTo(DEFAULT_PADDING.top + 12 + 3);
  expect(pill.x + pill.w / 2).toBeCloseTo((DEFAULT_PADDING.left + 300 - DEFAULT_PADDING.right) / 2);
  // Remount the Skia layout since Jest evaluates derived values on mount.
  await screen.rerender(<ReferenceLineOverlay key="in-range" {...props} line={{ ...line, value: 50 }} />);
  expect(output.get()).toEqual([]);
});
