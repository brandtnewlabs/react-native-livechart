import {
  matchFont,
  type SkRect,
  type SkRSXform,
} from "@shopify/react-native-skia";
import { act, render } from "@testing-library/react-native";
import { View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { MarkerOverlay } from "../../src/components/MarkerOverlay";
import { resolveMarkerCluster } from "../../src/core/resolveConfig";
import { DEFAULT_PADDING } from "../../src/draw/line";
import { resolveTheme } from "../../src/theme";
import type { Marker } from "../../src/types";
import { getAllByHostType } from "../rntl14";

// Skia reads each derived prop independently. Let each read see the latest UI
// frame, but only update React's marker snapshot when we flush the reaction.
let mockSyncSnapshot: () => void;
jest.mock("react-native-reanimated", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  return {
    useDerivedValue: <T,>(read: () => T) => {
      const latest = React.useRef(read);
      latest.current = read;
      return React.useMemo(() => ({ get: () => latest.current() }), []);
    },
    useAnimatedReaction: (
      prepare: () => string,
      react: (value: string, prev: string | null) => void,
    ) => {
      const prev = React.useRef<string | null>(null);
      mockSyncSnapshot = () => {
        const next = prepare();
        react(next, prev.current);
        prev.current = next;
      };
    },
  };
});
jest.mock("react-native-worklets", () => ({
  ...jest.requireActual("react-native-worklets"),
  scheduleOnRN: (fn: () => void) => fn(),
}));

function shared<T>(value: T) {
  return {
    get: () => value,
    set: (next: T) => {
      value = next;
    },
  } as SharedValue<T>;
}

function trades(count: number, time = 990): Marker[] {
  return Array.from({ length: count }, (_, i) => ({
    id: String(i),
    kind: "trade",
    time,
    value: 50,
  }));
}

async function setup(
  initial: Marker[],
  cluster = resolveMarkerCluster("anchored"),
) {
  const markers = shared(initial);
  const timestamp = shared(1000);
  const engine = {
    timestamp,
    canvasWidth: shared(400),
    canvasHeight: shared(300),
    displayMin: shared(0),
    displayMax: shared(100),
    displayWindow: shared(30),
    timeWindow: shared(30),
  };
  const screen = await render(
    <MarkerOverlay
      markers={markers}
      engine={engine}
      padding={DEFAULT_PADDING}
      palette={resolveTheme("#36f", "dark")}
      font={matchFont({})}
      cluster={cluster}
    />,
  );
  const atlas = () =>
    getAllByHostType(screen, View).find((node) => node.props.sprites)!
      .props as {
      sprites: SharedValue<SkRect[]>;
      transforms: SharedValue<SkRSXform[]>;
    };
  return { atlas, markers, timestamp };
}

it("keeps split Atlas reads aligned as markers enter and leave the viewport", async () => {
  const { atlas, markers, timestamp } = await setup(trades(3));
  const { sprites, transforms } = atlas();
  const length = sprites.get().length;
  timestamp.set(1100);
  expect(transforms.get()).toHaveLength(length);
  expect(transforms.get().every((t) => t.scos === 0)).toBe(true);
  expect(sprites.get().every((r) => r.width === 0)).toBe(true);
  markers.set(trades(7));
  timestamp.set(1000);
  expect(transforms.get()).toHaveLength(length);
  expect(transforms.get().filter((t) => t.scos !== 0)).toHaveLength(7);
  markers.set([]);
  expect(sprites.get()).toHaveLength(length);
  expect(transforms.get().every((t) => t.scos === 0)).toBe(true);
});

it("reuses the same readers for small marker count changes during panning", async () => {
  const { atlas, markers, timestamp } = await setup(trades(40));
  const first = atlas();
  const length = first.sprites.get().length;
  for (const count of [41, 42, 43, 40]) {
    markers.set(trades(count));
    await act(async () => mockSyncSnapshot());
    expect(atlas().sprites).toBe(first.sprites);
    expect(atlas().transforms).toBe(first.transforms);
    timestamp.set(1100);
    expect(atlas().sprites.get()).toHaveLength(length);
    timestamp.set(1000);
    expect(
      atlas()
        .transforms.get()
        .filter((t) => t.scos !== 0),
    ).toHaveLength(count);
  }
});

it("replaces both readers on growth and keeps the old pair safe until React catches up", async () => {
  const { atlas, markers } = await setup(trades(1));
  const old = atlas();
  const length = old.sprites.get().length;
  markers.set(trades(80));
  expect(old.transforms.get()).toHaveLength(length);
  await act(async () => mockSyncSnapshot());
  const next = atlas();
  expect(next.sprites).not.toBe(old.sprites);
  expect(next.transforms).not.toBe(old.transforms);
  expect(next.sprites.get()).toHaveLength(next.transforms.get().length);
  expect(next.transforms.get().filter((t) => t.scos !== 0)).toHaveLength(80);
  expect(old.sprites.get()).toHaveLength(length);
  markers.set(trades(2));
  await act(async () => mockSyncSnapshot());
  expect(atlas().sprites.get()).toHaveLength(length);
  expect(
    atlas()
      .transforms.get()
      .filter((t) => t.scos !== 0),
  ).toHaveLength(2);
});

it.each([
  [0, 1, 3],
  [1, 2, 3],
  [2, 3, 3],
  [5, 12, 4],
])(
  "fits every group badge with maxBeforeGroup=%i",
  async (maxBeforeGroup, count, perBadge) => {
    // Eight separate groups, each with a glyph, background and one or two digits.
    const markers = Array.from({ length: 8 }, (_, i) =>
      trades(count, 972 + i * 3).map((m) => ({ ...m, id: i + "-" + m.id })),
    ).flat();
    const { atlas } = await setup(
      markers,
      resolveMarkerCluster({
        mode: "stacked",
        maxBeforeGroup,
        groupBadge: "marker",
        showGroupCount: true,
      }),
    );
    expect(
      atlas()
        .sprites.get()
        .filter((r) => r.width > 0),
    ).toHaveLength(8 * perBadge);
    expect(
      atlas()
        .transforms.get()
        .filter((t) => t.scos !== 0),
    ).toHaveLength(8 * perBadge);
  },
);
