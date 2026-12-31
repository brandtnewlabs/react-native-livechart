import { StyleSheet, Text, TextInput, View } from "react-native";

import { Circle, Group } from "@shopify/react-native-skia";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import {
  formatTime,
  LiveChart,
  type Marker,
  type ReferenceLine,
  type ScrubConfig,
  type SelectionDotProps,
  type TooltipRenderProps,
} from "react-native-livechart";
import Animated, {
  useAnimatedProps,
  useSharedValue,
} from "react-native-reanimated";

import { DemoScreen } from "../../demo-lib/DemoScreen";
import { ChipRow, ControlRow, ToggleChip } from "../../demo-lib/ChipRow";
import { ACCENT } from "../../demo-lib/shared";
import { APP_THEME } from "../../demo-lib/theme";
import { demoStyles } from "../../demo-lib/styles";
import { useSimulatedChartData } from "../../sim/useSimulatedChartData";

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

// Seed price for the line so the reference lines below land in-range.
const START = 100;

type ScrubMode = "off" | "on" | "noTooltip";

const SCRUB_OPTIONS: { value: ScrubMode; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "on", label: "On + tooltip" },
  { value: "noTooltip", label: "On, no tooltip" },
];

type TooltipPlacement = NonNullable<ScrubConfig["tooltipPlacement"]>;
type CrosshairLineCap = NonNullable<ScrubConfig["crosshairLineCap"]>;
type CrosshairLineCapChoice = "default" | CrosshairLineCap;

// Placement applies to BOTH the built-in pill and a custom `renderTooltip` —
// the chart positions either one on the UI thread per `tooltipPlacement`.
// `"point"` follows the scrub dot (floats above it, flipping below near the top).
const PLACEMENT_OPTIONS: { value: TooltipPlacement; label: string }[] = [
  { value: "side", label: "Side" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
  { value: "point", label: "Point" },
];

// Gap between the tooltip and the plot edge it's pinned to (`tooltipMargin`).
const MARGIN_OPTIONS: { value: number; label: string }[] = [
  { value: 8, label: "8" },
  { value: 24, label: "24" },
  { value: 48, label: "48" },
];

const FADE_DISTANCE_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "0px" },
  { value: 4, label: "4px (default)" },
  { value: 12, label: "12px" },
];

const LINE_CAP_OPTIONS: {
  value: CrosshairLineCapChoice;
  label: string;
}[] = [
  { value: "default", label: "Default" },
  { value: "butt", label: "Butt" },
  { value: "round", label: "Round" },
  { value: "square", label: "Square" },
];

type DisplayMode = "line" | "candle";

const DISPLAY_OPTIONS: { value: DisplayMode; label: string }[] = [
  { value: "line", label: "Line" },
  { value: "candle", label: "Candle (OHLC readout)" },
];

// Opacity of the chart content to the right of the crosshair while scrubbing.
// `1` = no fade, `0` = fully faded. Lower fades the "future" more.
const DIM_OPTIONS: { value: number; label: string }[] = [
  { value: 1, label: "Off" },
  { value: 0.6, label: "Light" },
  { value: 0.3, label: "Default" },
  { value: 0, label: "Full" },
];

type DotMode = "default" | "styled" | "custom" | "off";

const DOT_OPTIONS: { value: DotMode; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "styled", label: "Styled" },
  { value: "custom", label: "Custom" },
  { value: "off", label: "Off" },
];

// Custom selection dot: a hollow amber ring with a center fill, drawn at the
// scrub intersection. A Skia component receiving the scrub position as
// SharedValues, so it animates on the UI thread (no re-renders while scrubbing).
function RingSelectionDot({ x, y, opacity, size }: SelectionDotProps) {
  return (
    <Group opacity={opacity}>
      <Circle
        cx={x}
        cy={y}
        r={size + 3}
        color="#fbbf24"
        style="stroke"
        strokeWidth={2}
      />
      <Circle cx={x} cy={y} r={size - 1} color="#fbbf24" />
    </Group>
  );
}

// A fully custom tooltip (`renderTooltip`): a brand-blue pill with white date
// text. The chart floats it over the canvas and positions it on the UI thread;
// the date is an animated TextInput bound to `timeStr`, so movement AND text
// both update on the UI thread — no JS re-render while scrubbing. Works the same
// under hold-to-scrub (the overlay is `pointerEvents="box-none"`, so the pan
// gesture and its `panGestureDelay` are unaffected). Used here in line mode.
function BlueTooltip({ timeStr }: TooltipRenderProps) {
  const animatedProps = useAnimatedProps(() => {
    const t = timeStr.get();
    return { text: t, defaultValue: t };
  });
  return (
    <View style={styles.blueTip}>
      <AnimatedTextInput
        editable={false}
        underlineColorAndroid="transparent"
        style={styles.blueTipText}
        animatedProps={animatedProps}
      />
    </View>
  );
}

// A custom CANDLE tooltip: it binds `ctx.candle` (the scrubbed OHLC bucket) to
// an animated TextInput, so the O/H/L/C readout updates on the UI thread as you
// scrub — replacing the built-in OHLC stack. A monospace font + fixed width keep
// the four values aligned and clip-free as the digits change.
function OhlcTooltip({ candle }: TooltipRenderProps) {
  const animatedProps = useAnimatedProps(() => {
    const c = candle.get();
    const text = c
      ? `O ${c.open.toFixed(2)}  H ${c.high.toFixed(2)}\nL ${c.low.toFixed(2)}  C ${c.close.toFixed(2)}`
      : "";
    return { text, defaultValue: text };
  });
  return (
    <View style={styles.ohlcTip}>
      <AnimatedTextInput
        editable={false}
        multiline
        numberOfLines={2}
        scrollEnabled={false}
        underlineColorAndroid="transparent"
        style={styles.ohlcTipText}
        animatedProps={animatedProps}
      />
    </View>
  );
}

type TooltipControlsProps = {
  scrubMode: ScrubMode;
  setScrubMode: Dispatch<SetStateAction<ScrubMode>>;
  tooltipPlacement: TooltipPlacement;
  setTooltipPlacement: Dispatch<SetStateAction<TooltipPlacement>>;
  tooltipMargin: number;
  setTooltipMargin: Dispatch<SetStateAction<number>>;
  dateOnly: boolean;
  setDateOnly: Dispatch<SetStateAction<boolean>>;
  timeRow: boolean;
  setTimeRow: Dispatch<SetStateAction<boolean>>;
  roundedTip: boolean;
  setRoundedTip: Dispatch<SetStateAction<boolean>>;
  styledTooltip: boolean;
  setStyledTooltip: Dispatch<SetStateAction<boolean>>;
  customTooltip: boolean;
  setCustomTooltip: Dispatch<SetStateAction<boolean>>;
  dimOpacity: number;
  setDimOpacity: Dispatch<SetStateAction<number>>;
  dotMode: DotMode;
  setDotMode: Dispatch<SetStateAction<DotMode>>;
};

function TooltipControls(props: TooltipControlsProps) {
  return (
    <>
      <ChipRow
        label="Scrub"
        options={SCRUB_OPTIONS}
        value={props.scrubMode}
        onChange={props.setScrubMode}
      />
      <ChipRow
        label="Tooltip placement"
        options={PLACEMENT_OPTIONS}
        value={props.tooltipPlacement}
        onChange={props.setTooltipPlacement}
      />
      <ChipRow
        label="Tooltip margin (edge gap)"
        options={MARGIN_OPTIONS}
        value={props.tooltipMargin}
        onChange={props.setTooltipMargin}
      />
      <ControlRow label="Tooltip">
        <ToggleChip
          label="Date only"
          value={props.dateOnly}
          onChange={props.setDateOnly}
        />
        <ToggleChip
          label="Time row"
          value={props.timeRow}
          onChange={props.setTimeRow}
        />
        <ToggleChip
          label="Rounded"
          value={props.roundedTip}
          onChange={props.setRoundedTip}
        />
        <ToggleChip
          label="Styled"
          value={props.styledTooltip}
          onChange={props.setStyledTooltip}
        />
        <ToggleChip
          label="Custom render"
          value={props.customTooltip}
          onChange={props.setCustomTooltip}
        />
      </ControlRow>
      <ChipRow
        label="Trailing fade (dimOpacity)"
        options={DIM_OPTIONS}
        value={props.dimOpacity}
        onChange={props.setDimOpacity}
      />
      <ChipRow
        label="Selection dot"
        options={DOT_OPTIONS}
        value={props.dotMode}
        onChange={props.setDotMode}
      />
    </>
  );
}

type CrosshairControlsProps = {
  freeCrosshair: boolean;
  setFreeCrosshair: Dispatch<SetStateAction<boolean>>;
  crosshairDash: boolean;
  setCrosshairDash: Dispatch<SetStateAction<boolean>>;
  thickCrosshair: boolean;
  setThickCrosshair: Dispatch<SetStateAction<boolean>>;
  crosshairOvershootEnabled: boolean;
  setCrosshairOvershootEnabled: Dispatch<SetStateAction<boolean>>;
  crosshairFade: boolean;
  setCrosshairFade: Dispatch<SetStateAction<boolean>>;
  crosshairFadeDistance: number;
  setCrosshairFadeDistance: Dispatch<SetStateAction<number>>;
  crosshairLineCap: CrosshairLineCapChoice;
  setCrosshairLineCap: Dispatch<SetStateAction<CrosshairLineCapChoice>>;
  holdToScrub: boolean;
  setHoldToScrub: Dispatch<SetStateAction<boolean>>;
  latch: boolean;
  setLatch: Dispatch<SetStateAction<boolean>>;
  clampToPlot: boolean;
  setClampToPlot: Dispatch<SetStateAction<boolean>>;
  hideOverlays: boolean;
  setHideOverlays: Dispatch<SetStateAction<boolean>>;
};

function CrosshairControls(props: CrosshairControlsProps) {
  return (
    <>
      <ControlRow label="Crosshair">
        <ToggleChip
          label="Free X/Y"
          value={props.freeCrosshair}
          onChange={props.setFreeCrosshair}
        />
        <ToggleChip
          label="Dashed"
          value={props.crosshairDash}
          onChange={props.setCrosshairDash}
        />
        <ToggleChip
          label="3px wide"
          value={props.thickCrosshair}
          onChange={props.setThickCrosshair}
        />
        <ToggleChip
          label="6px overshoot"
          value={props.crosshairOvershootEnabled}
          onChange={props.setCrosshairOvershootEnabled}
        />
        <ToggleChip
          label="Edge fade"
          value={props.crosshairFade}
          onChange={props.setCrosshairFade}
        />
      </ControlRow>
      <ChipRow
        label="Crosshair fade distance"
        options={FADE_DISTANCE_OPTIONS}
        value={props.crosshairFadeDistance}
        onChange={props.setCrosshairFadeDistance}
      />
      <ChipRow
        label="Crosshair line cap"
        options={LINE_CAP_OPTIONS}
        value={props.crosshairLineCap}
        onChange={props.setCrosshairLineCap}
      />
      <ControlRow label="Gesture">
        <ToggleChip
          label="Hold to scrub (250ms)"
          value={props.holdToScrub}
          onChange={props.setHoldToScrub}
        />
        <ToggleChip
          label="Latch (tap to clear)"
          value={props.latch}
          onChange={props.setLatch}
        />
        <ToggleChip
          label="Clamp to plot"
          value={props.clampToPlot}
          onChange={props.setClampToPlot}
        />
      </ControlRow>
      <ControlRow label="Overlays">
        <ToggleChip
          label="Hide on scrub"
          value={props.hideOverlays}
          onChange={props.setHideOverlays}
        />
      </ControlRow>
    </>
  );
}

type ScrubSettings = {
  scrubMode: ScrubMode;
  dimOpacity: number;
  panGestureDelay: number;
  clampToPlot: boolean;
  hideOverlays: boolean;
  tooltipPlacement: TooltipPlacement;
  tooltipMargin: number;
  dateOnly: boolean;
  timeRow: boolean;
  roundedTip: boolean;
  crosshairDash: boolean;
  thickCrosshair: boolean;
  crosshairOvershootEnabled: boolean;
  crosshairFade: boolean;
  crosshairFadeDistance: number;
  crosshairLineCap: CrosshairLineCapChoice;
  styledTooltip: boolean;
  freeCrosshair: boolean;
  latch: boolean;
};

function resolveScrub(settings: ScrubSettings): ScrubConfig | boolean {
  if (settings.scrubMode === "off") return false;
  return {
    tooltip: settings.scrubMode !== "noTooltip",
    freeCrosshair: settings.freeCrosshair,
    dimOpacity: settings.dimOpacity,
    panGestureDelay: settings.panGestureDelay,
    clampToPlot: settings.clampToPlot,
    latch: settings.latch,
    hideOverlaysOnScrub: settings.hideOverlays,
    tooltipPlacement: settings.tooltipPlacement,
    tooltipMargin: settings.tooltipMargin,
    tooltipShowValue: !settings.dateOnly,
    tooltipShowTime: settings.dateOnly || settings.timeRow,
    tooltipBorderRadius: settings.roundedTip ? 16 : 5,
    crosshairDash: settings.crosshairDash ? [3, 4] : false,
    crosshairStrokeWidth: settings.thickCrosshair ? 3 : 1,
    crosshairOvershoot: settings.crosshairOvershootEnabled ? 6 : 0,
    crosshairFade: settings.crosshairFade,
    crosshairFadeDistance: settings.crosshairFadeDistance,
    crosshairLineCap:
      settings.crosshairLineCap === "default"
        ? undefined
        : settings.crosshairLineCap,
    ...(settings.styledTooltip
      ? {
          tooltipBackground: "#1e293b",
          tooltipColor: "#fbbf24",
          tooltipBorderColor: "#fbbf24",
          crosshairLineColor: "#fbbf24",
        }
      : {}),
  };
}

function resolveSelectionDot(mode: DotMode) {
  if (mode === "custom") return { component: RingSelectionDot };
  if (mode === "styled")
    return { size: 6, color: "#fbbf24", ring: { width: 2 } };
  return mode === "off" ? false : true;
}

export default function ScrubbingScreen() {
  const [scrubMode, setScrubMode] = useState<ScrubMode>("on");
  const [displayMode, setDisplayMode] = useState<DisplayMode>("line");
  const [styledTooltip, setStyledTooltip] = useState(false);
  const [customTooltip, setCustomTooltip] = useState(false);
  const [tooltipPlacement, setTooltipPlacement] =
    useState<TooltipPlacement>("side");
  const [tooltipMargin, setTooltipMargin] = useState(8);
  const [dateOnly, setDateOnly] = useState(false);
  // Symmetric to "Date only" (drops the value row) — drops the TIME row so the
  // pill can read value-only / time-only / both.
  const [timeRow, setTimeRow] = useState(true);
  const [roundedTip, setRoundedTip] = useState(false);
  // Free X/Y crosshair: horizontal line + axis pills under the finger
  // (scrub.freeCrosshair).
  const [freeCrosshair, setFreeCrosshair] = useState(false);
  const [crosshairDash, setCrosshairDash] = useState(false);
  const [thickCrosshair, setThickCrosshair] = useState(false);
  const [crosshairOvershootEnabled, setCrosshairOvershootEnabled] =
    useState(false);
  const [crosshairFade, setCrosshairFade] = useState(true);
  const [crosshairFadeDistance, setCrosshairFadeDistance] = useState(4);
  const [crosshairLineCap, setCrosshairLineCap] =
    useState<CrosshairLineCapChoice>("default");
  const [dimOpacity, setDimOpacity] = useState(0.3);
  const [dotMode, setDotMode] = useState<DotMode>("default");
  const [holdToScrub, setHoldToScrub] = useState(false);
  // Hold the crosshair at its time after the finger lifts; a tap clears it
  // (scrub.latch). Pairs with hold-to-scrub so a tap only dismisses.
  const [latch, setLatch] = useState(false);
  const [clampToPlot, setClampToPlot] = useState(true);
  // Fade markers + reference lines out while scrubbing (scrub.hideOverlaysOnScrub).
  const [hideOverlays, setHideOverlays] = useState(true);
  // onGestureStart/onGestureEnd are JS-thread callbacks, so plain React state
  // is fine here (they fire once per gesture, not once per pointer move).
  const [gestureState, setGestureState] = useState<"idle" | "scrubbing…">(
    "idle",
  );
  // Press-and-hold delay: lets a quick horizontal swipe pass through to a
  // navigator's swipe-back gesture instead of scrubbing.
  const panGestureDelay = holdToScrub ? 250 : 0;

  // Readout flows through a SharedValue + animatedProps so each scrub frame
  // updates the text on the UI thread — no React re-render per pointer move.
  // (A plain setState here re-rendered the whole screen ~60x/sec while scrubbing.)
  const readoutText = useSharedValue("—");
  const readoutProps = useAnimatedProps(() => {
    const text = readoutText.get();
    return { text, defaultValue: text };
  });

  const windowSecs = 300;
  const candleWidthSecs = Math.max(5, Math.round(windowSecs / 20));

  const { data, value, candles, liveCandle } = useSimulatedChartData({
    multiSeries: false,
    candleAggregation: displayMode === "candle",
    tradeStream: false,
    startValue: START,
    candleWidth: candleWidthSecs,
    // Dense seed (fine "1m" sampling over the window) so candle buckets get many
    // ticks each — real bodies + wicks instead of flat one-point dojis.
    historySpanSeconds: windowSecs,
    historyRange: "1m",
    volatilityMode: "volatile",
    // Keep the re-aggregated tick buffer longer than the 300s window so the
    // oldest committed candle never loses on-screen ticks (≈600s at the volatile
    // default rate); otherwise it would mutate on every trade.
    maxPoints: 6000,
  });

  // Static reference lines (avg-entry / limit-style) so there's something for
  // `hideOverlaysOnScrub` to fade. In-range because the line starts at START.
  const referenceLines: ReferenceLine[] = [
    { value: START * 1.04, label: "Limit Sell", color: "#f87171" },
    { value: START * 0.96, label: "Avg Buy", color: "#34d399" },
  ];

  // A few buy/sell markers anchored to the line (value omitted), seeded once at
  // recent times so they sit in the window. Live position tracked on the UI
  // thread; here they're just present for the fade to act on.
  const markers = useSharedValue<Marker[]>([]);
  useEffect(() => {
    const now = Date.now() / 1000;
    markers.set(
      [30, 80, 150, 220].map((ago, i) => ({
        id: `m${i}`,
        time: now - ago,
        kind: "trade" as const,
        color: i % 2 === 0 ? "#34d399" : "#f87171",
        icon: i % 2 === 0 ? "+" : "−",
        pill: true,
        side: i % 2 === 0 ? ("below" as const) : ("above" as const),
      })),
    );
  }, [markers]);

  const scrub = resolveScrub({
    scrubMode,
    dimOpacity,
    panGestureDelay,
    clampToPlot,
    hideOverlays,
    tooltipPlacement,
    tooltipMargin,
    dateOnly,
    timeRow,
    roundedTip,
    crosshairDash,
    thickCrosshair,
    crosshairOvershootEnabled,
    crosshairFade,
    crosshairFadeDistance,
    crosshairLineCap,
    styledTooltip,
    freeCrosshair,
    latch,
  });

  // The `boolean | SelectionDotConfig` idiom: `true` = built-in dot, `false` =
  // hidden, a config tweaks size/color/ring, and `{ component }` swaps in a
  // fully custom Skia dot.
  const selectionDot = resolveSelectionDot(dotMode);

  return (
    <DemoScreen
      title="Scrubbing"
      docs="guides/scrubbing"
      description="Scrub modes + tooltips. Custom render works in line AND candle mode (toggle both on to see the OHLC pill)."
      chart={
        <LiveChart
          data={data}
          value={value}
          mode={displayMode}
          candles={displayMode === "candle" ? candles : undefined}
          liveCandle={displayMode === "candle" ? liveCandle : undefined}
          candleWidth={candleWidthSecs}
          accentColor={ACCENT}
          theme={APP_THEME}
          timeWindow={windowSecs}
          referenceLines={referenceLines}
          markers={markers}
          scrub={scrub}
          // A custom tooltip works in both modes: the blue date pill in line
          // mode, a bespoke OHLC pill (reading `ctx.candle`) in candle mode.
          renderTooltip={
            customTooltip
              ? displayMode === "candle"
                ? OhlcTooltip
                : BlueTooltip
              : undefined
          }
          selectionDot={selectionDot}
          onGestureStart={() => setGestureState("scrubbing…")}
          onGestureEnd={() => setGestureState("idle")}
          onScrub={(point) => {
            "worklet";
            if (point === null) {
              readoutText.set("— (live)");
              return;
            }
            let extra = "";
            if (point.candle) {
              const c = point.candle;
              extra = ` | O:${c.open.toFixed(2)} H:${c.high.toFixed(2)} L:${c.low.toFixed(2)} C:${c.close.toFixed(2)}`;
            }
            readoutText.set(
              `${point.value.toFixed(4)} @ ${formatTime(point.time)}${extra}`,
            );
          }}
        />
      }
    >
      <Text style={demoStyles.scrubReadout}>Gesture: {gestureState}</Text>

      <AnimatedTextInput
        editable={false}
        multiline
        numberOfLines={3}
        scrollEnabled={false}
        underlineColorAndroid="transparent"
        style={demoStyles.scrubReadout}
        animatedProps={readoutProps}
      />

      <TooltipControls
        scrubMode={scrubMode}
        setScrubMode={setScrubMode}
        tooltipPlacement={tooltipPlacement}
        setTooltipPlacement={setTooltipPlacement}
        tooltipMargin={tooltipMargin}
        setTooltipMargin={setTooltipMargin}
        dateOnly={dateOnly}
        setDateOnly={setDateOnly}
        timeRow={timeRow}
        setTimeRow={setTimeRow}
        roundedTip={roundedTip}
        setRoundedTip={setRoundedTip}
        styledTooltip={styledTooltip}
        setStyledTooltip={setStyledTooltip}
        customTooltip={customTooltip}
        setCustomTooltip={setCustomTooltip}
        dimOpacity={dimOpacity}
        setDimOpacity={setDimOpacity}
        dotMode={dotMode}
        setDotMode={setDotMode}
      />
      <CrosshairControls
        freeCrosshair={freeCrosshair}
        setFreeCrosshair={setFreeCrosshair}
        crosshairDash={crosshairDash}
        setCrosshairDash={setCrosshairDash}
        thickCrosshair={thickCrosshair}
        setThickCrosshair={setThickCrosshair}
        crosshairOvershootEnabled={crosshairOvershootEnabled}
        setCrosshairOvershootEnabled={setCrosshairOvershootEnabled}
        crosshairFade={crosshairFade}
        setCrosshairFade={setCrosshairFade}
        crosshairFadeDistance={crosshairFadeDistance}
        setCrosshairFadeDistance={setCrosshairFadeDistance}
        crosshairLineCap={crosshairLineCap}
        setCrosshairLineCap={setCrosshairLineCap}
        holdToScrub={holdToScrub}
        setHoldToScrub={setHoldToScrub}
        latch={latch}
        setLatch={setLatch}
        clampToPlot={clampToPlot}
        setClampToPlot={setClampToPlot}
        hideOverlays={hideOverlays}
        setHideOverlays={setHideOverlays}
      />

      <ChipRow
        label="Display"
        options={DISPLAY_OPTIONS}
        value={displayMode}
        onChange={setDisplayMode}
      />
    </DemoScreen>
  );
}

const styles = StyleSheet.create({
  blueTip: {
    borderRadius: 10,
    backgroundColor: ACCENT,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  blueTipText: {
    // Fixed width: the TextInput is measured once at mount; UI-thread text
    // updates don't re-trigger a layout pass, so an auto-width pill would clip.
    width: 72,
    textAlign: "center",
    color: "#fff",
    fontSize: 13,
    padding: 0,
    fontFamily: "JetBrainsMono_400Regular",
  },
  ohlcTip: {
    borderRadius: 8,
    backgroundColor: "#0f172a",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#334155",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  ohlcTipText: {
    // Fixed box (UI-thread text doesn't re-layout) + monospace so the four
    // values stay column-aligned and never outgrow the pill as digits change.
    width: 150,
    height: 32,
    color: "#e2e8f0",
    fontSize: 11,
    lineHeight: 14,
    padding: 0,
    fontFamily: "JetBrainsMono_400Regular",
  },
});
