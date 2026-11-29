import { fireEvent, render } from "@testing-library/react-native";
import type { ReactNode } from "react";
import LineScreen from "../../app/demo/line-and-area";

jest.mock("../../demo-lib/DemoScreen", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    DemoScreen: ({ chart, children }: { chart: ReactNode; children: ReactNode }) =>
      React.createElement(View, null, chart, children),
  };
});

jest.mock("../../sim/useSimulatedChartData", () => ({
  useSimulatedChartData: () => ({ data: { value: [] }, value: { value: 100 } }),
}));

jest.mock("react-native-livechart", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    LiveChart: (props: Record<string, unknown>) =>
      React.createElement(View, { ...props, testID: "chart" }),
  };
});

it("keeps a typed gradient stop in one input and applies valid colors", async () => {
  const screen = await render(<LineScreen />);
  await fireEvent.press(screen.getAllByText("Custom")[0]);
  const field = screen.getByPlaceholderText("+ add color");
  const defaults = ["#ff6b6b", "#6bff6b"];
  await fireEvent.changeText(field, "#");
  expect(screen.getByTestId("chart").props.line.colors).toEqual(defaults);
  for (const prefix of ["#0", "#00", "#00A", "#00AA", "#00AAC", "#00AACC"]) {
    await fireEvent.changeText(field, prefix);
  }
  const stops = [...defaults, "#00AACC"];
  const fields = screen.getAllByPlaceholderText("#ff0000");
  expect(fields.map((input) => input.props.value)).toEqual(stops);
  expect(screen.getByPlaceholderText("+ add color").props.value).toBe("");
  expect(screen.getByTestId("chart").props.line.colors).toEqual([...defaults, "#00aacc"]);
});

it.each([
  [" #00AACC ", "#00aacc"],
  ["RED", "#ff0000"],
  ["rgb(0 170 204)", "#00aacc"],
  ["rgb(100%, 0%, 0%)", "#ff0000"],
  ["hwb(180 0% 0%)", "#00ffff"],
  ["rgba(0, 170, 204, 0.5)", "#00aacc80"],
  ["transparent", "#00000000"],
])("renders a pasted %j gradient stop and preserves its text", async (input, expected) => {
  const screen = await render(<LineScreen />);
  await fireEvent.press(screen.getAllByText("Custom")[0]);
  const field = screen.getByPlaceholderText("+ add color");
  await fireEvent.changeText(field, input);
  expect(field.props.value).toBe(input);
  expect(screen.getByTestId("chart").props.line.colors).toEqual([
    "#ff6b6b", "#6bff6b", expected,
  ]);
});

it("resets a custom fill when Animated is selected and enables scrubbing", async () => {
  const screen = await render(<LineScreen />);
  const customChips = screen.getAllByText("Custom");
  expect(customChips).toHaveLength(2);

  await fireEvent.press(customChips[1]);
  expect(screen.getByTestId("chart").props.gradient).toMatchObject({
    colors: [
      "rgba(107,107,255,0.45)",
      "rgba(255,107,107,0.12)",
      "transparent",
    ],
    positions: [0, 0.6, 1],
  });

  await fireEvent.press(screen.getByText("Animated"));
  expect(screen.getAllByText("Custom")).toHaveLength(1);
  expect(screen.getByTestId("chart").props.scrub).toBe(true);
  expect(screen.getByTestId("chart").props.gradient.colors).toHaveProperty(
    "value",
  );
});
