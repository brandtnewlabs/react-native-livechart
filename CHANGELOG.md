# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [4.34.1] — 2026-12-31

### Fixed

- Prevent a vertical stroke at the right edge of `LiveChart` during rapid
  historical panning ([#469](https://github.com/brandtnewlabs/react-native-livechart/issues/469)).
- Keep the `LiveChartSeries` scrub timestamp clear of pinned reference badges,
  including custom off-axis tags ([#468](https://github.com/brandtnewlabs/react-native-livechart/issues/468)).

## [4.34.0] — 2026-12-31

### Added

- Set `collision.backgroundRadius` and `collision.backgroundPaddingX` on
  point-anchored extrema labels in `LiveChart` and `LiveChartSeries` to round
  and pad the background shown when a label flips or shifts. Both default to
  `0` ([#461](https://github.com/brandtnewlabs/react-native-livechart/issues/461)).
- Set `scrub.latch` on `LiveChart` to keep the crosshair at the selected time
  after release. Tap the plot to clear it. The crosshair follows the chart
  as it scrolls and hides while the time is off screen. `onScrub` reports
  changes while visible and sends `null` when hidden, dismissed or disabled.
  Defaults to `false` and is ignored with `scrubAction`.

### Fixed

- Fixed an iOS crash in `LiveChart` and `LiveChartSeries` when the number of
  visible markers changed during a redraw, such as while panning through
  history with live marker updates ([#462](https://github.com/brandtnewlabs/react-native-livechart/issues/462)).

## [4.33.0] — 2026-12-03

### Added

- `areaDots.fade` fades the dot-lattice area fill per column, from full opacity
  just under the line to none at the baseline, as liveline's area fill does.
  The fade tracks the line on the UI thread with no React render per frame.
  Default `false`, so existing charts are unchanged.

### Fixed

- When the price axis is panned or scaled, `LiveChart` clips threshold and
  reference lines at the top and bottom of the plot. Point-anchored extrema
  labels and their dots also stay within those bounds.
- Point-anchored extrema labels on `LiveChart` and `LiveChartSeries` avoid pinned
  reference badges and connectors. Use `topLabel.collision` or
  `bottomLabel.collision` to change placement or reserve room for a custom overlay.

## [4.32.0] — 2026-11-29

### Added

- `LiveChartSeries.timeHorizon` can extend the time axis to a future Unix
  timestamp while the user holds the plot. A shared progress value controls
  the reveal and release. The left edge and live data head keep their ordinary
  positions in time. The Multi-series demo lets you enable time and value
  range expansion independently on hold.

- On `LiveChart`, set `scrub.freeCrosshair` to `true` to follow the finger on
  both axes in line and candle charts. The selection dot marks the intersection.
  Axis pills show the time and price under the finger, even when the price
  axis rescales during a scrub. The time pill uses the chart's `formatTime`
  by default and accepts a custom worklet via `freeCrosshair: { formatTime }`.
  The guides and pills share the edge fade and support candle focus dimming.
  `onScrub` continues to report the selected series value.

### Fixed

- A locked `scrubAction` badge receives taps on its icon and price when it
  overlaps the Y-axis scaling gutter. In `axisDrag` mode, the gutter still
  accepts vertical drags where the time ruler excludes badge taps.
- `onVisibleRangeChange` on both charts now coalesces rapid viewport changes
  to one notification per second and delivers the final settled range. When a change
  triggers `onReachStart`, the chart reports that range before the paging callback.
- `LiveChartSeries` evaluates `onReachStart` once a measured frame has retained
  samples. It pages immediately if that first viewport is within one ordinary
  window of the oldest sample.
- During a multi-series time horizon reveal, historical reference lines and their
  values follow the presented data head. Pinned tooltip pills track the series
  endpoints throughout release. Historical paging uses the ordinary window width.
  Series-anchored markers become visible and selectable when the data head reaches
  their timestamp and use the displayed tip for interpolation. Markers with an
  explicit value can appear in the future viewport. Extrema labels use recorded
  samples through the data head. Both charts report `following: true` when
  history eviction returns the viewport to live.

### Example app

- The Line & area demo keeps the color field focused while adding a gradient
  stop and applies each color once the input is valid.
- The back button in the Kraken showcase responds across its full hit area.
- Contributors can run `npm run ios:qa -- --device "$SIMULATOR_UDID"` to
  exercise gestures in a standalone iOS build with Metro offline.

## [4.31.1] — 2026-11-19

### Fixed

- On `LiveChart` and `LiveChartSeries`, custom `renderOverlay` content now hides
  while the chart is loading or empty. It stays mounted and fades in with the
  markers when data returns, preserving overlay state across the transition.

### Documentation

- The README and docs now highlight Fomo and Morfi as production users and
  credit brandtnewlabs for maintaining the library and incorporating
  improvements from both apps.

## [4.31.0] — 2026-11-17

### Added

- `ReferenceLine.offAxis` (`"pin"` | `"hide"`, default `"pin"`) controls what
  a badged Form-A line does once its value leaves the visible range. `"hide"`
  hides the line, its name and price pills, and any `renderReferenceLine` / `renderOffAxisReferenceLine`
  tag until the value is back in range, and leaves it out of grouping counts
  and tap/drag targets. Use it for context lines (liquidation, entry) and keep
  `"pin"` for lines the user must always reach.

- `windowBufferSeconds` on both charts adds a fixed right-edge buffer in seconds
  on top of the fractional `windowBuffer`. Unlike the fraction, it does not
  shrink when the visible window is pinched. With `historyStartTime`, the
  growing unzoomed span includes that absolute duration so the start stays on
  the left edge. Line-mode `LiveChart` also treats a positive seconds buffer
  like a fractional one for tip omission / scrub clamping.
- The historical-data demo compares fractional and fixed-duration padding on
  both charts, including pinch/reset and an anchored growing history window.

- The reference-lines demo now compares pin/hide above, within, and below the
  visible range with built-in and custom tags on both chart components.

### Changed

- `referenceLineGrouping={{ mode: "stack" }}` packs tags within the full canvas
  instead of the plot, so a tag on a line at the plot's top or bottom edge stays
  centered on its line instead of being pushed inwards off it. Tags near an edge
  can now extend into the top or bottom inset by up to half their height, and
  further when stacked.

### Fixed

- Toggling `static` or `autoSleep` on a mounted `LiveChart` keeps React effect
  dependencies stable on native Reanimated 4.7. Disabled demand loops
  unsubscribe from inputs and invalidate pending frames before restarting.

## [4.30.2] — 2026-11-04

### Fixed

- Multi-series live-dot pulses now advance on display frames even when chart
  presentation time is fixed or updates less often. All dots share one UI-thread
  clock. Parked charts still hide their pulses.
- Single-series live-dot pulses now advance on each visible display frame
  instead of half-pixel radius steps. The clock still parks during the fully
  transparent interval.

## [4.30.1] — 2026-11-01

### Fixed

- `snapKey` framing now settles on the UI thread via an animated reaction after
  the framing SharedValues are current, instead of a layout effect that could
  let path mappers draw one frame of new data against the previous scale.
- Same-render `snapKey` changes include exaggeration, threshold range inputs,
  and the remaining framing settings before consuming the snap.
- Buffered/viewport-controlled `badge.followViewEdge` badges use the same
  recorded-tip or edge price as their dot and value line.
- A buffered line scrub hides and clears `onScrub` when its recorded tip moves
  left of the window, then resumes the held gesture when recorded data re-enters.

### Changed

- With `badge.followViewEdge` on a buffered or viewport-controlled line, the
  badge, value line, and live dot stay on the latest recorded point while it is
  inside the visible time window, and only pin to the visible right-edge price
  after that point leaves.
- Plain scrub on those same buffered/viewport line charts clamps to the latest
  recorded point, so a held crosshair cannot read a synthetic price in empty
  future space as data or the viewport moves.

## [4.30.0] — 2026-10-29

### Added

- Experimental `priceScroll` on `LiveChart` pans the price window with a vertical
  drag on the plot, which together with `timeScroll` gives free X/Y panning. By
  default (`activation: "afterScale"`) it engages only once the range was
  manually changed by a price-axis drag, a pinch or an earlier price pan, so an
  untouched chart still lets a parent `ScrollView` scroll; `"always"` claims every
  vertical drag. The pan writes `viewport.range` (the app's shared value when
  supplied, otherwise private state), and the engine keeps a gesture-written
  range active while following live, clamped to `nonNegative`, `maxValue` and
  `minRange`. Travel stops `maxOvershoot` visible spans past the fitted range.
  Price-axis drags scale a panned window in place, a double tap on the axis
  clears it, and so does a `snapKey` or `mode` change.

- Experimental `resetButton` on `LiveChart` floats a reset-view control inside
  the plot (`"bottom-center"` or `"bottom-right"`) while the view differs from
  the fitted live view: scrolled back, pinched, scaled or price-panned, with
  `showFor` choosing which states count. The built-in button draws a glyph in
  palette colors; `renderResetButton` supplies a custom visual while the chart
  keeps placement, visibility, fade and the tap. `onResetView` fires after a
  reset.

- `LiveChartHandle.resetView()` on both charts returns to the fitted live view:
  `resetZoom()` plus `yRangeScale` back to 1 and, on `LiveChart`, a
  gesture-written price range cleared, using the `returnToLive` glide.

- The Time scroll demo adds **Price scroll** (Off / After scale / Always) and
  **Reset view** settings; a dedicated **Reset view** demo links directly to its
  matching guide, and the Fomo perps showcase shows the reset button.

### Fixed

- Price panning relinquishes ownership on app-written price bounds or a
  replacement `viewport.range`, preserving those bounds during resets and
  framing changes.
- `onResetView` now fires after reset overrides are applied on the UI thread
  for imperative resets and accessibility activation, matching button taps.
- The built-in reset button handles Android TalkBack activation. Custom-button
  documentation includes the Android accessibility action alongside the iOS tap.

## [4.29.0] — 2026-10-26

### Added

- The Time scroll demo includes a fixed-price-range setting, feed freeze, and
  repeatable history/future-space previews for comparing `viewport.range` off/on.

- Experimental `viewport.range` supplies exact `{ min, max }` price bounds while
  `viewport.end` is non-null. It keeps annotation coordinates stable in empty past
  or future space. Invalid/null bounds restore auto-fit; returning to live ignores
  the override. Range-only writes also wake `autoSleep` charts.

- `LoadingConfig.freezeAfterMs` freezes the loading squiggle once it has
  animated that long (ms) each time the loading or empty shell appears; its
  frame callback stops until the shell next appears. Time is counted in frames
  drawn (at most 34 ms each), so time in the background doesn't use it up; the
  reveal morph always animates, and `0` or less freezes from the start. Omitted
  by default: no limit, as before.

### Changed

- Line-mode `LiveChart` with an external `viewport` or positive `windowBuffer`
  stops the line/dot at the last recorded point, leaving future space empty.
  Badge and value-line prices stay aligned with that point. Existing
  `badge.followViewEdge`, `dot.trackWhileParked`, and candle-price behavior are
  preserved.

- `badge.textAlign: "yAxisColumn"` no longer centers the value in a tailed
  right-gutter pill too narrow for both paddings. Next to the tail, whose
  taper already keeps the value off the outline, the pill gives up the left
  padding first, then the right one, so the value moves continuously as the
  pill narrows. With room for its right padding it ends `padX` from the pill's
  end (the column's right edge when `marginEdge + padX` equals
  `labelRightMargin`); before, it was centered, half the missing padding to the
  right (2 px with `padX: 4` and no left padding). Only a value wider than the
  pill's body is still centered. Pills with room for both paddings and pills
  without a tail are unchanged.

### Fixed

- Preserve the final recorded sample when reducing dense line data, so controlled
  or buffered charts end at the same price as their live dot and badge.

### Maintenance

- Align the example app with Expo 57.0.31, deduplicate native modules, and refresh
  the Metro Bundle Mode patches for 0.84.5. Pin the test renderer to the version
  compatible with React 19.2, and check Expo dependency versions, TypeScript, and
  lint in CI.
- Update React Doctor to 0.9.18 and make `npm run doctor` use the installed version.

## [4.28.2] — 2026-10-11

### Performance

- Backport the `LiveChartSeries` mount improvements to the 4.x renderer. Fit the
  first measured, visible data immediately, including with animated expansion
  or an initially empty feed; subsequent updates retain configured easing.
  Initialize compact layout/legend metadata on the first render, avoid seventeen
  derived-value mappers for fixed engine props, and mount particles only while
  `degen` is enabled. The demo initializes its feed before the first commit and
  defers its controls. No public props or exports are added.

## [4.28.1] — 2026-10-10

### Fixed

- Restore smooth `LiveChartSeries` price updates after the 4.28.0 regression:
  ordinary live updates now ease the dot and newest drawn sample together,
  including feeds that append a matching recorded point. Source history stays
  unchanged and the line no longer bends back from a snapped point to a lagging
  dot. Explicit replay heads, static rendering, `smoothing={1}` and `snapKey`
  retain their existing behavior.

## [4.28.0] — 2026-10-09

### Added

- `ReferenceLine.bounds` also accepts a `SharedValue<[number, number]>`, for a
  drag limit that follows a live value (e.g. a stop that can't cross the
  current price). The drag clamp and `onDragIn` / `onDragOut` read it on the UI
  thread, so moving the bound no longer needs a new `referenceLines` array or a
  re-render.
  ([#402](https://github.com/brandtnewlabs/react-native-livechart/issues/402))

- Y-axis ticks pass an optional source-unit `tickStep` to `formatValue`, allowing
  compact formatters to keep nearby labels distinct. One-argument formatters and
  badge/tooltip formatting keep their existing behavior.
  ([#397](https://github.com/brandtnewlabs/react-native-livechart/issues/397))

- `LiveChartSeries.rangeAnimation.transform` and exported
  `SeriesRangeAnimationConfig` apply reversible worklet presentation bounds after
  fitting/easing. SharedValue-driven overlays can expand and release the range
  without changing recorded prices or feeding expansion back into later fits.
  Invalid returned ranges are ignored.
  ([#395](https://github.com/brandtnewlabs/react-native-livechart/issues/395))

- `LiveChartSeries.historyStartTime` keeps an authoritative history start at the
  left edge as the live viewport grows, including breathing room. Pan/zoom
  overrides remain usable and resetting zoom restores following.

- `LiveChartSeries.presentationTime` accepts a UI-thread SharedValue clock with
  `nowOverride`/wall-time fallback, shared by the engine and scrub limit. Paths,
  live dots and attached value overlays stop at the presented head, leaving
  breathing room free of future samples. Parked viewports, scrub callbacks and
  tooltip interpolation honor the head; degen bursts originate at the presented
  dot and ignore future samples or offscreen tips.
  ([#394](https://github.com/brandtnewlabs/react-native-livechart/issues/394))

### Fixed

- Reserve the time-axis strip for `LiveChartSeries` axis dragging so a stationary
  scrub hold cannot steal the scroll gesture. Plot scrubbing keeps its bounds.
  ([#398](https://github.com/brandtnewlabs/react-native-livechart/issues/398))

- Multi-series live tips use the authoritative value immediately when it is
  already recorded at the displayed time, keeping dots aligned with history.
  Unrecorded live updates and historical viewport edges retain smoothing.
  ([#393](https://github.com/brandtnewlabs/react-native-livechart/issues/393))

- Pinch zoom snapshots the displayed window and can restore an anchored full
  history even with late-starting retained samples. Explicit zoom bounds take
  precedence; series scrub time limits use the actual clock before buffer.
  ([#392](https://github.com/brandtnewlabs/react-native-livechart/issues/392))

- Both charts forward `yAxis.labelRightMargin` into layout and size its gutter
  from the actual painted tick column plus edge margin and dot-effect clearance.
  Width changes alone update React layout, reducing oversized centered-label
  reservations while retaining explicit inset and badge priority.
  ([#396](https://github.com/brandtnewlabs/react-native-livechart/issues/396))

## [4.27.0] — 2026-10-09

### Added

- `referenceLineGrouping.mode: "stack"` keeps individual reference tags readable
  using measured bounds and independent horizontal columns. Supports name/value
  pills, custom tags, off-axis pins, and moved press/drag targets without changing
  price strokes. Stack mode avoids the visible live value badge by default via
  `avoidValueBadge`; custom renderers receive `tagOffsetY`. Existing collapse
  behavior remains the default. The Working orders demo compares all three modes.
  ([#377](https://github.com/brandtnewlabs/react-native-livechart/issues/377))

- Opt-in `yAxis.scaleGesture` for line, candle, and multi-series charts, with
  exported `YAxisScaleGestureConfig`: drag the actual price gutter down to
  widen the range or up to zoom in, and double-tap to reset. Supports bounded
  scaling, configurable sensitivity, and either a supplied `yRangeScale` or
  internal state. Uses live layout/label measurements and leaves interactive
  overlays and plot gestures intact. The Y-range scale demo now uses it.
  ([#376](https://github.com/brandtnewlabs/react-native-livechart/issues/376))

- `ReferenceLine.valueBadge` and exported `ReferenceLineValueBadgeConfig`: a
  separate UI-thread price pill for horizontal reference lines, positioned in
  the plot or aligned with the right price column. Name/value pills share drag
  values, connector geometry, off-axis pinning, custom-renderer replacement,
  and grouping. The Working orders demo includes placement and axis controls.
  ([#375](https://github.com/brandtnewlabs/react-native-livechart/issues/375))

- Opt-in `scrub.markers` on `LiveChart` and `LiveChartSeries`, with exported
  `ScrubMarkerConfig`: return timestamp-matched markers and their `data` through
  `onScrub`, plus a UI-thread `markers` shared value in `LiveChart.renderTooltip`.
  Line charts use a configurable horizontal radius (default 16 px); candle
  charts select the hovered bucket. Matches include stacked/collapsed members
  in input order. The Markers & trades demo includes line/candle inspection.
  ([#366](https://github.com/brandtnewlabs/react-native-livechart/issues/366))
- `xAxis.gridLines` on `LiveChart` and `LiveChartSeries`: vertical grid lines at
  the time labels, drawn behind the series in the horizontal grid's layer and
  fading with their labels at the plot edges. `true` uses the `gridStyle` look;
  a `GridStyleConfig` overrides only the fields it sets. They run through a
  candle chart's volume band to the axis line, stay within the plot width, and
  follow `LiveChart`'s `axisAutoHide`. Off by
  default. The Axes & grid demo has a toggle for them.
- Experimental `LiveChart.viewport` (`false | ViewportConfig`) and exported
  `ChartViewportControl` / `ViewportConfig`: adopt
  app-owned shared values for scroll/zoom, with gestures writing the same pair.
  External overrides survive base-window and gesture-setting changes, honor
  future right edges, and wake `autoSleep`. Followers can set
  `windowSmoothing: false` to copy the leader's drawn width without easing twice.
  Omitted/false uses private state; behavior defaults resolve at render time in
  the shared config resolver, preserving the supplied shared values by reference.
- A Synced charts demo and guide: one instrument in 1m/15m candle panes,
  leader selection, reset, base-window changes, and idle engine counters.
- `minRange` on `LiveChart` and `LiveChartSeries`: the smallest Y span the
  auto-fit shows, in data units. Near-flat data widens to it around its
  midpoint instead of zooming in until every grid label reads the same, e.g.
  `minRange={priceIncrement * 4}`. On a `nonNegative` chart or under
  `maxValue` the span slides off the bound rather than shrinking, even when the
  ordinary fit's margin is clipped. If both hard bounds leave less room than
  the floor, they win; manual zoom applies afterward. Invalid or overflowing
  floors are ignored. Omitted, the fit is unchanged.
- A Minimum Y range demo and matching guide with rounded-label comparisons,
  zero/ceiling bounds, line/candle/series modes, static updates, manual zoom,
  and a simulator walkthrough.
- `onScrubCandleChange` on `LiveChart` (candle mode): called when the scrub
  crosshair enters or revisits a candle, with an OHLC snapshot on the JS thread.
  Sends `null` when the scrub ends, enters a gap, or leaves candle mode.
  Unlike `onScrub`, which fires every frame on a live chart, it fires once per
  candle, e.g. for a haptic tick per candle.
- A discoverable Candle feedback demo with entry/exit counts, a gap, a ticking
  forming candle, haptics, and an optional per-frame callback comparison, with a
  matching guide and simulator recording.
- A discoverable Badge alignment demo with centered/column comparison,
  repeatable `$99.95` / `$100.00` transitions, and controls for axis layouts,
  gutter width, badge font, tail, and offset, with a matching guide and recording.
- `BadgeConfig.textAlign` (`"center" | "yAxisColumn"`, default `"center"`):
  `"yAxisColumn"` lines the right-gutter live badge's value up with a
  right-anchored Y-axis label column (`yAxis.labelRightMargin`). The value
  starts at the labels' left X, a value wider than every axis label ends at the
  column's right edge, and it stays within the pill's padding. Centered, the
  value sits half the pill's spare room off the column even with matching badge
  metrics, and the automatic right inset leaves a digit spare (it sizes for the
  value ×10). The value moves with the column's width; the axes guide shows a
  matching `metrics.badge` and `insets.right` setup.

### Changed

- `LiveChart` reuses its gesture configurations and composition across reference
  level updates and replacement JS callbacks. Cached config/layout results avoid
  rebuilding unrelated interaction inputs. Reference drags read current line
  props on the UI thread; JS callbacks use the latest committed props. Gesture
  recognition and numeric layout changes still invalidate the relevant configuration;
  equivalent padding from recreated inline configs keeps scrub gestures cached.
  Completes the gesture follow-up to #383 ([#373](https://github.com/brandtnewlabs/react-native-livechart/issues/373)).
- `LiveChart` is memoized, so a parent render with unchanged props no longer
  re-runs the chart. Pass stable references (memoized arrays and callbacks) to
  benefit; live data still flows through SharedValues as before.
- Reference lines, gap bands and the `renderReferenceLine` /
  `renderOffAxisReferenceLine` probes are only re-resolved when
  `referenceLines`, `candleGaps` / `lineGaps` or those renderers change, not on
  every render. A chart without gaps also keeps a stable crosshair gap list.

### Fixed

- Static single-series charts now re-settle when `yRangeScale` or `nonNegative`
  changes without replacing data, so a manual zoom also updates a floored fit.
- The right gutter for y-axis labels and the value badge now re-measures once
  the first real value arrives, instead of staying sized for a `0` placeholder
  and clipping labels like `$87,000`. `LiveChart` and `LiveChartSeries` skip
  `0` and non-finite values when sampling, and re-measure only when the value
  moves a full order of magnitude. Multi-series charts sample the largest finite
  magnitude, so negative values alongside zero placeholders are measured too.
- With `yRangeScale` below `1`, the line, area fill, candles and gap bridges
  are now clipped to the plot's vertical extent instead of drawing past its top
  and bottom and over the time axis. In candle mode the clip stops at the price
  plot, above the volume band. Applies to `LiveChart` and `LiveChartSeries`.
- `xAxis.minGap` now sets the minimum spacing between time labels on
  `LiveChart` and `LiveChartSeries`. It was resolved but never applied, so the
  labels always kept the default 60 px spacing. Changing the gap also replaces
  the label set immediately on paused or parked charts, so old labels cannot
  remain at the previous spacing while their fade waits for engine frames.
- Static single-series charts now re-settle when `nowOverride` changes, and a
  chart that becomes `static` in the same render as new data (e.g. a recycled
  list cell) lands fully on the new window instead of stopping part way or
  keeping the previous right edge.
- A dragged reference line stays under the finger when the price range changes
  or the plot is resized while the finger rests (live data, a `rangeAnimation`
  easing): it is re-mapped from the finger's position with the same `snap` and
  `bounds`, and its tag, grouping, press target and `onDragIn` / `onDragOut`
  follow it in the same frame. `onCommit` gets the value under the finger.
  `onChange` still reports finger moves (plus one catch-up on release if the
  line ended elsewhere), and the range still fits the value the finger last set,
  so a line held near the plot's edge doesn't push the range out every frame;
  dropped there, it widens the range once.
- With `snap`, a line dragged to the plot's top or bottom edge is drawn and
  dropped on the nearest increment inside the visible range instead of just
  past it. Dragged past the edge, the value the finger sets rounds outward, so
  even a coarse `snap` can widen the range.
- If lines added or removed mid-drag move a dragged line with an `id` to
  another index, the drag lets go: it stops following the finger and commits
  nothing, instead of moving and committing the line that took that index. That
  line immediately gets its own `value` back in place of the dragged value it
  inherited by index, even while the finger rests. Bringing the original line
  back before release does not resume the cancelled drag.
- Removing the line being grabbed or dragged no longer throws on the UI thread
  (reading `value` as the drag starts or on release, or `snap` on the next
  move); the drag lets go.
- Markers are no longer drawn up to 24 px past the plot's left and right edges.
  A marker now disappears as soon as its anchor leaves the plot, so panning
  back no longer slides it over the y-axis labels in a right- or left-side
  gutter, and `onMarkerPress` no longer fires for it there. A glyph anchored
  just inside an edge still overhangs it by up to half its width. On the left
  this is a visible change: with the default 12 px inset, a marker scrolling
  out used to slide off the canvas; it now disappears at the plot's left edge.
  A marker dated after the chart's current time appears once that time is
  reached, at the right edge. The 24 px allowance above and below the plot is
  unchanged. Live markers stay visible while the time window expands, including
  during pinch zoom, by keeping timestamp rounding below half a visible pixel.
- `DotConfig`, `DotRingConfig`, `LineStyleConfig`, `ThresholdFillConfig`, and
  `TimeScrollConfig` are now exported from the package root, which the Types
  reference says holds every type. Importing them from `react-native-livechart`
  no longer fails to typecheck.
- The extrema labels guide's `LineStyleConfig` link points at the Config objects
  section of the Types reference instead of a missing anchor.

## [4.26.0] — 2026-10-03

### Added

- Working orders demo presets for orders and alerts above/below the chart, plus
  a plain alert toggle to check off-axis grouping counts.
- Working orders demo controls for tag-only grabbing versus whole-line grabbing,
  time scrolling, candles, pausing the feed, and resetting orders, with an
  interaction log for manual QA.
- `ReferenceLine.grabRange` (`[from, to]`, canvas px): where along a draggable
  line a press may grab it, typically the span of a custom tag. A pan, scrub or
  page scroll that merely starts near the line no longer moves it; inside the
  range a press grabs it as before. Omitted, a line is grabbed anywhere along
  it, as today.
- Shared `rangeAnimation` config on `LiveChart` and `LiveChartSeries`, with
  opt-in animated expansion and independent expansion/contraction smoothing.
  Range easing no longer requires changing live-value or time-window smoothing
  to implement a faster return after releasing a held reference line (#351).

### Fixed

- With `referenceLineGrouping`, badged lines far above the visible range now
  group at the top edge like lines below it do, instead of drawing their pinned
  badges on top of each other.
- Hidden off-axis lines without a badge no longer inflate reference-line group
  counts at either edge.
- Scrubbing a draggable reference line with `grabRange` uses the touch-down
  point to decide ownership. Starting outside the range and moving into it
  before scrub activation now starts a scrub instead of losing the gesture.
- Draggable reference lines above the visible range remain grabbable at the
  top edge, including when their projected Y is negative.
- Independent Y-range easing keeps bounds ordered on initial fits and disjoint
  data changes, including slow or frozen expansion.

## [4.25.0] — 2026-10-02

### Added

- A discoverable Automatic sleep demo with a live simulated price feed, Pause/Resume,
  an automatic-sleep switch, and a measured engine activity readout.
- Experimental `LiveChart.autoSleep` (off by default): settled paused, parked, or
  fixed-time charts stop engine frame requests and wake on input or gesture changes.
  Includes demand-driven candle width and event-driven marker projection. Live
  scrolling, pulses, and configured continuous effects remain awake.
- A volatile range stress demo with rolling data, live candles, forced spikes and
  crashes, pause/resume, zoom, and in-place history corrections. A repeatable
  outlier sequence and fitted Y-range readout show expansion and recovery.

### Changed

- Single-series line and candle charts reuse committed-history range scans while
  the data revision and visible index bounds remain unchanged. Live candles,
  reference values, and animation continue updating each frame. Same-length
  replacements and notified in-place edits invalidate the cache automatically.
- Volume bars reuse rectangle inputs, and their historical maximum is reused
  while data and visible bucket bounds stay unchanged. Live volume still rescales
  the band immediately; notified same-length edits invalidate the maximum.
- Line, area fill and threshold bands share each segment's curve calculations.
  Threshold-only updates retain existing line/fill outputs. Gap boundaries,
  independent fill closures and immutable path outputs are preserved.

- Sharp candle bodies reuse a plain rectangle input within each path rebuild,
  avoiding per-candle Skia rectangle factory calls. The four batched paths,
  rounded bodies, wicks, and volume rendering keep their existing behavior.

### Removed

- The Candle work benchmark and Volume and line work demo screens, their
  menu entries, measurement-only components, and guide links.

### Fixed

- Settled X-axis labels no longer repeatedly invalidate their own cache when
  invisible labels are added and removed within the same calculation.
- Static single-series charts refresh their range after an interior history edit,
  even when array length and endpoint values stay unchanged.
- Y-axis labels no longer mutate a SharedValue's published cache. Toggling the
  axis off and on while values change could throw `cannot add a new property`
  in development builds when a new tick was added. Both `LiveChart` and
  `LiveChartSeries` now copy the cache before updating label fades (#343).
- `LiveChartSeries` publishes replacement series with the matching engine
  range and tips. Switching datasets with different units (such as Price to
  Market Cap) no longer exposes new histories against the previous frame's
  Y scale. Series entries are copied each measured frame; history arrays
  remain shared (#346).
- Degen particles and shake use a continuous display-frame clock, including
  particle fading and shrinking in the Atlas. The viewport clock advances in
  half-pixel steps, which made effects stutter despite healthy UI/JS FPS, and
  can be pinned by `nowOverride` or panning. Both chart types now animate effects
  independently while retaining the fixed-length Atlas arrays that prevent
  native crashes.
- The empty-state label's gap gradient follows its rectangle's canvas
  coordinates, removing the misplaced white/black band to the left of the text
  on transparent and opaque canvases.
- A styled loading shell keeps its look while it fades out and the reveal morph
  melts it into the line. Both run after `loading` has turned off, when the
  config is gone, so the squiggle snapped to the default color, stroke, wave
  height and speed as the data arrived, and `axisLabels: false` flashed the
  skeleton Y-axis placeholders. `LiveChart` and `LiveChartSeries` now keep the
  last `loading` config for the shell's look, the empty shell shown later
  included. The loading guide no longer claims `color` reaches the reveal morph
  (only `amplitude` and `speed` do).
- The loading line keeps moving under a `nowOverride`. The squiggle took its
  phase from the engine clock, which a `nowOverride` pins between data updates,
  so the loading line stood still, as the live dot's pulse once did. The
  squiggle and the reveal's morph now share a wall clock. The loading shell
  ticks it only while it shows, and never on a `static` chart, while
  `isFrameLoopActive` is off, or at `loading.speed` 0.
- A tall chart's Y axis labels every grid line it draws. Labels came from a
  fixed pool of 15, and a tall plot (or a small `minGap`) can carry more
  labelled lines: a step is kept while its spacing stays within 0.5-4x
  `minGap`, so a full-height phone chart can show 20 or more. The extra lines
  were drawn without labels, and which ones depended on key order. The pool now
  starts at 15 and grows to what the grid produces, up to what the plot can
  hold (labelled lines at least half a `minGap` apart). The fixed-`count` mode
  is unchanged (at most 15).
- Idle charts with an x-axis no longer repaint at the display refresh rate. The
  axis deleted its off-plot tick labels (one interval past each edge, at alpha
  0) and re-created them on the next run, so every run rewrote the label cache
  its own mapper reads. A remaining case of
  [#304](https://github.com/brandtnewlabs/react-native-livechart/issues/304).

## [4.24.1] - 2026-09-28

### Fixed

- Particle bursts keep Skia Atlas color, sprite, and transform arrays at the
  same length across frames, preventing a native crash when the active particle
  count or configured slot count changes.

## [4.24.0] - 2026-09-24

### Added

- `gradient.colors` accepts a `SharedValue<string[]>`, so the area fill can
  change color on the UI thread without a re-render. Keep at least 2 stops in
  it; its `positions` apply as given.
- `line.color` accepts a `SharedValue<string>`, so the stroke and the built-in
  scrub selection dot can change color on the UI thread without a re-render.
  Parts that read the line color at render time (a custom selection dot's
  `color`, segment base color, area-dot tint, threshold rest color) use the
  palette line color when `line.color` is animated.

### Fixed

- Static single-series charts now re-settle when `maxValue`, `referenceValue`, or
  reference range values change, including bounds arriving after a data update.

## [4.23.0] - 2026-09-22

### Added

- `LiveChart.isFrameLoopActive` accepts a `SharedValue<boolean>` that suspends
  continuous frame work without disabling pan, zoom, scrub, or draggable
  reference lines.
- `LiveChart.debugFrameStats` exposes optional development counters for active
  engine frames and tracked engine-state updates.
- `yAxis.side: "left" | "right"` for single- and multi-series charts. Left labels
  use the caller-reserved `insets.left` gutter and remain visible above edge fades.

### Fixed

- Idle charts settle sub-pixel engine motion, park invisible pulse frames,
  finish candle-width interpolation, and reuse text measurements instead of
  continuously invalidating Skia at the display refresh rate. Resolves
  [#304](https://github.com/brandtnewlabs/react-native-livechart/issues/304).
- Dragging a reference line no longer opens the scrub crosshair part-way
  through the drag. The scrub pan can activate while a line is being dragged
  and asked its guard with its touch-down point, which a longer drag had
  carried the line away from; a grabbed line now owns the touch outright.

## [4.22.2] - 2026-09-21

### Fixed

- Static line charts no longer draw replacement data for one frame against the
  previous dataset's Y range after an unrelated React re-render. Resolves
  [#329](https://github.com/brandtnewlabs/react-native-livechart/issues/329).

## [4.22.1] - 2026-09-18

### Fixed

- Custom-manager chart fonts are reused across renders with unchanged font
  settings, and loaded typefaces no longer trigger unused fallback font matches.

## [4.22.0] - 2026-09-18

### Added

- Time-varying thresholds and Form-B reference lines now support
  `extendToStart: false`, which leaves the chart unchanged before the series'
  first point instead of carrying that first value backward to the visible
  window start. Threshold stroke coloring, fill, marker, badge, and range fitting
  all honor the cutoff. Resolves
  [#326](https://github.com/brandtnewlabs/react-native-livechart/issues/326).

## [4.21.1] - 2026-09-12

### Changed

- Chart controllers, overlays, and frame state now avoid unnecessary render-time
  allocations and reconcile reactive values more reliably, without changing the
  public API.

### Fixed

- Charts now treat one line point, one multi-series point, or one committed
  candle as valid data instead of showing the empty-state label. Resolves
  [#302](https://github.com/brandtnewlabs/react-native-livechart/issues/302).
- Extrema labels and their connector lines now hide while the loading shell is
  active. Flat series whose high and low resolve to the same point render one
  extrema label instead of drawing the same label twice. Resolves
  [#303](https://github.com/brandtnewlabs/react-native-livechart/issues/303).

## [4.21.0] - 2026-08-26

### Added

- **Time-varying reference lines.** `ReferenceLine.series` draws a historical
  `LiveChartPoint[]` benchmark over line or candle charts, with the existing
  color, dash, width, label, and range-fitting behavior. The final value extends
  flat to the live edge by default; `extendToNow: false` stops at the last point.
- **Custom threshold badges.** `LiveChart.renderThresholdBadge` replaces the
  built-in Skia threshold pill with any React Native element while the chart
  continues to position it from the live threshold value on the UI thread. Its
  `ThresholdBadgeRenderProps` expose the live value, formatted value, Y position,
  visibility, and resolved line config; returning `null` preserves the built-in
  badge, and the dashed marker line remains native.
- **Configurable threshold series badge anchor.**
  `threshold.line.labelAnchor` independently chooses whether a time-varying
  threshold badge takes its Y position and optional value from the visible
  series' `"first"` (left-edge) or `"last"` (live/right-edge) endpoint, while
  `labelPosition` continues to control the badge's horizontal side. The default
  remains `"last"` for backward compatibility. Resolves
  [#292](https://github.com/brandtnewlabs/react-native-livechart/issues/292).
- **Semantic candle gaps.** `LiveChart.candleGaps` distinguishes known no-trade,
  trading-unavailable, and unknown-data intervals without inserting synthetic
  OHLC records. No-trade and downtime gaps can draw neutral previous-close marks;
  unavailable/unknown ranges use labeled time bands, generated marks contribute
  no volume/momentum/extrema, and candle scrubbing exposes the active `CandleGap`.
  Nested per-kind `bridge`, `band`, and `label` styles independently configure
  colors, opacity, stroke geometry, dash patterns, and label placement; each
  section can also be explicitly enabled or disabled. Reference-line bands now
  expose separate `fillColor` and `strokeOpacity` paint controls used by the gap
  renderer and available to standalone reference bands.
  The Chart gaps demo compares raw gaps, forward fill alone, semantic defaults,
  and a configurable styled treatment against a simulated live trade feed.
- **Semantic line gaps.** `LiveChart.lineGaps` applies the same semantic model and
  nested styles to line charts. Declared empty intervals split the main stroke,
  area/dot fills, and threshold bands so they never interpolate through downtime;
  bridge-enabled kinds draw a separately styled previous-value segment. Real
  samples override conflicting metadata, line scrubbing surfaces the active gap,
  and renderer-neutral `ChartGap*` aliases make one metadata/config shape reusable
  across line and candlestick modes. The live Chart gaps demo now switches between
  both renderers.

### Fixed

- Trade-stream labels now enter from the chart's lower edge when candle volume
  bars are enabled instead of starting above the reserved volume band.

## [4.20.0] - 2026-08-19

### Added

- **External pinch-zoom reset.** `LiveChart` and `LiveChartSeries` now expose a
  shared `LiveChartHandle` through `ref`; call `resetZoom()` from a button or any
  outside event to restore the configured `timeWindow`, clear the focal-point
  offset, and resume following the live edge. The reset runs on the UI thread,
  is safe when already reset, and is demonstrated by the Time scroll example's
  visible-window readout and Reset zoom control.

- **Display-unit Y-axis intervals.** `YAxisConfig.intervalScale` chooses and aligns
  dynamic nice intervals after applying a constant display multiplier, while all
  plotted data remains in its original units. Pair it with `formatValue` using the
  same multiplier for round labels across unit conversions. Invalid multipliers
  and unrepresentable scaled ranges safely use source-unit intervals; fixed-count
  axes keep their exact-range behavior.

## [4.19.0] - 2026-08-16

### Added

- **Focused candle scrubbing.** `ScrubConfig.dimTarget: "otherCandles"` keeps
  the candle under the finger at full color while dimming every other candle
  body and wick to `dimOpacity` (`0.5` for the brokerage-style treatment).
  The vertical scrub guide and selection dot hide in this mode, leaving the
  focused candle as the sole position indicator. Other candles ease into and
  out of the dim with configurable `dimFadeMs` (default `60`; `0` is instant).
  Switching the same chart to line mode falls back to the standard guide, dot,
  and trailing fade. The default `"future"` target preserves the existing
  behavior. The Candle scrub demo enables it.

- **Shape-preserving line denoising.** `LineConfig.simplify` opts into
  screen-space path simplification with a pixel tolerance, removing small visual
  wiggles while retaining endpoints and larger peaks/valleys. It affects only
  rendered line/fill geometry; axis fitting, values, markers, and scrubbing keep
  using the original data. `LiveChartSeries` applies the shared line setting to
  every path, with a per-series `SeriesConfig.simplify` override. Default `0`
  keeps existing paths unchanged. A dedicated guide and raw-vs-simplified demo
  make the tolerance and preserved structure directly comparable.

- **Opt-in configurable static live-dot glow.** `DotConfig.glow`, shared by
  `LiveChart` and `LiveChartSeries`, accepts `true` for restrained defaults or a
  `DotGlowConfig` with adjustable `color`, `radius`, `blur`, and `opacity`.
  The glow defaults to off, adds no animation clock, composes independently
  with the existing crisp `ring` and animated `pulse`, and participates in
  automatic chart padding so its blurred falloff is not clipped.

### Fixed

- **Static charts resume and suspend every frame loop when toggled at runtime.**
  Changing `static` now synchronizes the core engine, candle-width, marker, and
  trade-stream callbacks instead of leaving them stuck in their mount-time
  activation state. Returning live catches up normally; returning static stops
  the loops again.

- **Candle widths update after mounting in line mode.** Switching a live chart's
  timeframe while it is a line chart and then changing to candle mode now sizes
  candle bodies from the current `candleWidth`, instead of retaining the
  mount-time width and collapsing wider buckets into 1 px slivers.

- **Dimmed replacement data no longer shows through live dots.** When
  `seriesOpacity` falls below `1`, single- and multi-series live dots and pulse
  rings now fade completely out instead of compositing translucently over their
  own strokes. They fade back in once the plotted data returns to full opacity.

- **Dense live lines retain stable history while scrolling.** Pixel-width
  min/max decimation buckets and optional denoising ranges are now anchored to
  absolute time, so advancing the live window translates retained interior
  segments instead of repeatedly regrouping and reshaping them. Boundary ranges
  still update normally, spikes remain represented, and the decimated output
  stays bounded near two points per pixel.

- **Static dot glow is visibly rendered.** Dot glows use a Skia blur mask,
  preserving the halo outside the source circle instead of diluting it through
  an image filter before the crisp backing ring and dot are painted above it.

## [4.18.0] - 2026-08-12

### Added

- **Live dot can track the true live point while scrolled back.**
  `DotConfig.trackWhileParked` on `LiveChart` (default `false`) keeps the dot
  on the honest live position while time-scrolled or overscrolled: it tracks
  the live point's x instead of staying pinned to the plot's right edge, keeps
  its heartbeat pulse, and hides once the point leaves the visible window.
  Ignored with `badge.followViewEdge` (an edge-pinned dot stays aligned with
  its badge). The Time scroll demo and guide include an interactive example.

- **Candle-snapping crosshair.** `ScrubConfig.snapToCandles` quantizes the
  scrub X to the hovered candle's center, so the crosshair — and the time,
  tooltip, and trailing dim derived from it — jumps candle-to-candle instead
  of gliding (the tick-to-tick feel of pro charting tools). Gaps between
  candles and line mode keep the raw X; defaults to `false`. The Candlestick
  demo includes a **Snap to candles** switch.

### Fixed

- **Vertical marker stacks stay on the plot.** A `"vertical"` marker column
  whose anchor sits near the top or bottom of the canvas no longer climbs off
  the chart: the column is now also capped where the next glyph would cross the
  canvas edge, hiding the overflow the same way `maxVisible` does. The base
  glyph always draws.

- **Tail-less badge sits flush at the gutter edge.** With `badge={{ tail: false }}`
  the layout no longer reserves the round-cap inset, which left a dead gap
  between the plot edge and the pill. The pill body now starts right after the
  dot gap, and the auto right padding shrinks to match.

## [4.17.0] - 2026-08-10

### Added

- **Vertical marker-column caps.** `MarkerClusterConfig.maxVisible` keeps only
  the oldest glyphs in a vertical stack and hides newer overflow, preventing a
  busy timestamp from growing beyond the plot. It defaults to unbounded; the
  Markers demo and guide include an interactive example.

- **Optional time-scroll release momentum.** `TimeScrollConfig.fling` on
  `LiveChart` and `LiveChartSeries` defaults to `true`, preserving decaying
  release momentum. Set it to `false` for a deliberate hard stop at the
  finger's release point; a release in the live-edge snap zone still resumes
  auto-following. The Time scroll demo now exposes a **Fling inertia** switch.

- **Experimental axis auto-hide.** `LiveChart.axisAutoHide` fades the X and Y
  axes (grid, ticks, and labels) while idle, then restores them for scrubbing,
  panning, fling momentum, and pinch zoom. Use `true` for the defaults or
  `AxisAutoHideConfig` to tune the fade timings, idle opacity, and delay. The
  example app and guide include an interactive configuration demo.

### Fixed

- **Zero-floor Y-range zoom-out.** On a `nonNegative` chart, `yRangeScale` now
  stops expanding at the zero floor rather than continuing to grow only the
  upper bound and pinning values to the bottom. The Y-range scaling demo and
  guide include an interactive example.

- **Live-data collapse no longer morphs over the loading shell.** When data is
  cleared or `loading` becomes true, `LiveChart` and `LiveChartSeries` now snap
  directly to the loading/empty state instead of visibly flattening stale paths.
  The loading/empty → live grow-in remains configurable with
  `transitions.reveal`.
## [4.16.0] - 2026-08-10

### Added

- **Shared plotted-series opacity.** `seriesOpacity` on `LiveChart` and
  `LiveChartSeries` accepts a UI-thread `SharedValue<number>` so an app can dim
  current chart data during a replacement load without fading axes, legends,
  reference lines, or scrub UI. It covers line and area fills, candles and
  volume bars, live dots, value lines, badges, and inline value labels.

## [4.15.1] - 2026-08-09

### Fixed

- **Pinch zoom no longer jumps sideways when a finger lifts.** A final
  one-pointer gesture update could move the focal point from the two-finger
  midpoint to the remaining finger and shift the visible window — sometimes
  snapping it back to the live edge. Pinch zoom now ignores those post-lift
  updates, keeping the chart anchored beneath the gesture.

## [4.15.0] - 2026-08-03

### Added

- **Manual Y-range scaling.** `yRangeScale` on `LiveChart` and
  `LiveChartSeries` accepts a live `SharedValue<number>` multiplier around the
  fitted range midpoint (`1` = auto-fit), enabling app-owned price-gutter drag
  and animated reset gestures in line, candle, and multi-series modes. The
  engines track scale changes without frame-lag, return to normal range
  smoothing when parked, and safely treat non-positive,
  non-finite, or numerically overflowing values as auto-fit. A dedicated guide
  and demo cover gesture composition, presets, and double-tap reset.

## [4.14.0] - 2026-07-31

### Added

- **Configurable candle-body gaps.** `metrics.candle.minGapPx` (default `2`)
  controls the minimum horizontal gap between adjacent candle bodies and their
  aligned volume bars. Set it to `0` to let `bodyWidthRatio` keep bodies
  proportional on dense charts. The default preserves existing rendering.

- **TradingView-style time-scroll overscroll.** `TimeScrollConfig.overscroll`
  lets `LiveChart` and `LiveChartSeries` pan, fling, and pinch past the oldest
  data and live edge into blank space by a configurable fraction of the visible
  window. It defaults to `0` (the existing hard stops), clamps to `[0, 0.99]`,
  and re-attaches to live when a released gesture settles near the live edge.
  Runtime setting changes immediately clamp an already parked window to the new
  bounds. The Time scroll demo now includes `Off`, `50%`, and `90%` controls.

## [4.13.1] - 2026-07-30

### Fixed

- **Scrubbing a chart with `segments` no longer crashes the app.** The scrub-focus
  line gradient handed Skia `colors` and `positions` as two separate derived
  values, so a frame could pair a fresh `colors` with a stale `positions`. The
  emitted stop count changes with the visible span count, so a scrub crossing a
  segment boundary could make the two disagree in length — which Skia's Reanimated
  recorder raises as a C++ throw on the UI thread inside `recorder.play()`: an
  unhandled exception that kills the process, not a catchable JS error. Both arrays
  are now padded to a stop count fixed by the segment list alone, so a torn frame
  stays equal-length. If the segment list changes that count at runtime, the
  gradient remounts both stop arrays together. The padding is inert (base color,
  at position 1).

## [4.13.0] - 2026-07-29

### Added

- **Right-anchored Y-axis label columns.** `yAxis.labelRightMargin` pins a
  shared left-aligned column to a fixed canvas-edge margin; `yAxis.gridEndGap`
  leaves a deterministic gap between grid/plain reference lines and the widest
  label. Omitting `labelRightMargin` preserves the centered-gutter layout;
  `fullWidth` reference lines and bands keep their existing extents.

- **Configurable scrub crosshair geometry and edge fade.** `ScrubConfig` now
  accepts `crosshairStrokeWidth` (default `1`), `crosshairOvershoot` (default
  `0`; negative values clamp to `0`), `crosshairFade` (default `true`),
  `crosshairFadeDistance` (default `4`; negative values clamp to `0`), and
  `crosshairLineCap` (`"butt" | "round" | "square"`) on `LiveChart` and
  `LiveChartSeries`. The distance applies to the visible line, selection dot,
  and tooltip without changing the trailing-content dim fade; omitting the cap
  preserves existing rendering.

- **Optional plot-bound scrub gestures.** `ScrubConfig.clampToPlot` (default
  `false`) makes plain scrub ignore gestures that start in the Y-axis gutter or
  beyond either horizontal plot edge, then clamps an active crosshair to the
  left and right plot edges. Supported by `LiveChart` and `LiveChartSeries`.

### Fixed

- **Per-series scrub tooltips now stay above custom reference-line tags.**
  `LiveChartSeries` renders the UI-thread tooltip in a transparent top layer so
  translucent `renderReferenceLine` and `renderOffAxisReferenceLine` views no
  longer expose a mixed stacking order between the time pill, connector, and
  badge.

## [4.12.0] - 2026-07-28

### Added

- **`LiveChartSeries` can render Morfi-style per-series scrub tooltips.**
  Enable `scrub.seriesTooltip` for a dashed guide, clamped time-range pill,
  per-series colour/value pills and intersection dots. Pills flip at the right
  edge, stack to avoid collisions, omit hidden series, and can stay pinned to
  live endpoints with `alwaysShow`. Formatting and pill styling remain on the
  UI thread, and the existing guide-only multi-series default is unchanged.
  Includes controls in the multi-series demo. ([#228](https://github.com/brandtnewlabs/react-native-livechart/issues/228))

### Fixed

- **The live-dot pulse no longer freezes when `nowOverride` is pinned.** The pulse
  animation clocked off the engine timestamp, which `nowOverride` holds still between data
  updates — so the pulse stalled mid-ring instead of breathing. The pulse now runs off a
  wall-clock frame callback that is only active while a pulse is configured.

- **A drag can no longer scroll the chart and engage the scrub crosshair at once.**
  The time-scroll pan and the hold-to-scrub pan are composed with `Gesture.Race`, which adds
  no relation between its children — both could recognize on the same touch, so a scroll
  drag whose hold timer fired mid-drag also placed a crosshair, and an engaged scrub let the
  window keep sliding underneath the reticle. The two pans now arbitrate through shared
  latches: an active scroll blocks scrub activation, an engaged scrub makes scrolling inert,
  and a pending hold is cancelled outright once the finger drifts more than 12 px
  (`HOLD_MAX_DRIFT_PX`) or the long-press timer fires implausibly early for the current
  touch (a stale timer from a previous tap).

- **Custom off-axis reference tags no longer suppress the normal in-range tag.**
  `renderOffAxisReferenceLine` on `LiveChart` and `LiveChartSeries` swaps only the
  edge-pinned tag, keeps the built-in tag in range, and retains a left- or
  right-pinned native connector from the measured custom badge edge.
  ([#227](https://github.com/brandtnewlabs/react-native-livechart/issues/227))

- **`LiveChartSeries` now exposes the layout-aware `renderOverlay` bridge.**
  Custom off-axis reference-line tags and connectors can read the live resolved
  plot bounds, preserving the chart's actual axis inset instead of guessing at a
  full-width overlay. ([#227](https://github.com/brandtnewlabs/react-native-livechart/issues/227))

- **Custom reference-line badges retain their dashed connector.** `LiveChart`
  and `LiveChartSeries` now measure a custom `renderReferenceLine` tag and start
  the left- or right-pinned connector at its outer edge. ([#227](https://github.com/brandtnewlabs/react-native-livechart/issues/227))

- **Reference lines accept stable `id`s.** Reordering `referenceLines` now keeps
  each rendered line's identity; existing lines fall back to a deterministic
  visual-config key.

- **Candles no longer vanish with `transitions={false}`.** `transitions={false}` resolves to a
  candle-width lerp speed of `1`, and the frame-rate-independent lerp evaluated
  `0 ** (dt / frame)` — `Infinity` for a negative frame delta. When the current and target
  widths matched, the resulting `0 * -Infinity` turned the shared candle width into a
  permanent `NaN`, so every body and wick drew at `NaN` width. `lerp` now snaps straight to
  the target at `speed >= 1`.

- **Live indicators no longer mark an off-screen price while scrolled back.**
  With `timeScroll`, panning back through history froze the window behind the live edge, but
  the live dot stayed pinned to the plot's right edge at the live value's Y — a price not in
  the visible window — the dashed value line drew at that same Y, and the badge stayed pinned
  to the off-screen live value. The badge, dot, and value line are now hidden together while
  scrolled back and reappear on return to the live edge. `badge.followViewEdge` keeps its
  behavior (there the group tracks the visible edge price, which is in view). Opt out with
  the new `timeScroll.hideLiveOnScrollBack: false`. In line mode, the plotted series now
  always ends at the historical window's visible-edge value instead of extending to the
  off-screen live price; badge and indicator options no longer alter line geometry. A
  follow-edge badge's momentum color is also derived at that historical edge, so incoming
  live ticks no longer recolor a stationary historical badge. Dragging toward the future
  while already at the live edge also stays in follow mode throughout the gesture, avoiding
  a transient floating-axis gutter collapse that drew chart content beneath the Y-axis.

### Documentation

- Added an end-to-end guide and runnable example for loading older REST history while time-scrolling,
  including cursor draining, chronological deduplication, request and retention guards, realtime
  line updates, candlestick rollovers, and infinite-query integration.

## [4.11.0] - 2026-07-20

### Added

- **Experimental opaque Skia canvas rendering.** `LiveChart` and `LiveChartSeries` accept
  `canvasMode="opaque"`, which selects SurfaceView on Android, explicitly paints the palette
  background, and uses opaque-safe alternatives for the left-edge fade, scrub dim, and loading
  gap. The existing transparent TextureView path remains the default and fallback for charts
  that reveal content behind them. Includes a visual demo and controlled release profiling
  harness. ([#215](https://github.com/brandtnewlabs/react-native-livechart/issues/215))

- **`LiveChartSeries` now supports custom React Native reference-line tags.**
  `renderReferenceLine` provides the same per-line built-in fallback, live Y / off-axis
  positioning, and left / center / right anchoring as `LiveChart`, while preserving
  the reference-line stroke. ([#219](https://github.com/brandtnewlabs/react-native-livechart/issues/219))

### Fixed

- **Scrub-enabled charts no longer block vertical parent scrolling on iOS.**
  Plain `LiveChart` and `LiveChartSeries` scrubs now wait for clear horizontal
  intent and fail quickly on vertical movement, without attaching zero-valued
  pan activation modifiers that could preempt a parent `ScrollView` or list.
  Scrub-action hold gestures keep their existing behavior. ([#220](https://github.com/brandtnewlabs/react-native-livechart/issues/220))

### Changed

- **Time-varying threshold shaders select samples in logarithmic time.** The
  stroke and profit/loss fill shader now reaches one of its 63 sample segments
  through at most six constant-index comparisons instead of walking every
  segment for every covered fragment. The sampled boundary and public API are
  unchanged. ([#213](https://github.com/brandtnewlabs/react-native-livechart/issues/213))
- **Multi-series drawing worklets now scale with the active series count.**
  Stroke, dot, live-value label, and optional value-line slots no longer mount
  the fixed 12-series capacity. A three-series chart registers 36 default
  per-series derived-value mappers instead of 144. Candle tooltips likewise
  reserve their five actual rows instead of 13. ([#214](https://github.com/brandtnewlabs/react-native-livechart/issues/214))
- **The example and iOS profiling harness can compare Worklets legacy eval and
  Bundle Mode builds.** Set `WORKLETS_BUNDLE_MODE=1` to apply matching Babel and
  Metro configuration; the renderer-matrix runner accepts repeatable
  `--worklets-mode legacy|bundle` selectors for controlled memory captures.
  Public installation docs now include the opt-in consumer setup, and CI verifies
  that a packed npm artifact completes a clean Bundle Mode production export.
  ([#212](https://github.com/brandtnewlabs/react-native-livechart/issues/212))

- **Loading, reveal, engine, multi-series path, marker Atlas, and degen Atlas
  frame loops now reuse JavaScript scratch containers.** Published arrays
  ping-pong to preserve Reanimated/Skia invalidation, while immutable paths and
  dynamic transform/color host values retain their safe ownership model.
  ([#211](https://github.com/brandtnewlabs/react-native-livechart/issues/211))

## [4.10.0] - 2026-07-16

### Added

- **Configurable spacing for collapsed marker-cluster counts.**
  `markerCluster.groupBadge.letterSpacing` adds extra spacing between digits in
  the built-in count badge and in the optional corner count on a custom group
  badge. The default remains `0`. ([#205](https://github.com/brandtnewlabs/react-native-livechart/issues/205))

### Fixed

- **Multi-digit marker-cluster counts remain legible with proportional fonts.**
  Count badges no longer apply a hard-coded negative kern derived from the
  widest digit and now position each digit from its measured glyph width.
  ([#205](https://github.com/brandtnewlabs/react-native-livechart/issues/205))
- **Y-axis labels no longer render underneath the live value badge.** Labels
  whose line box intersects a right-side badge pill are hidden while their grid
  lines remain visible, including floating-axis layouts and configured vertical
  badge offsets. ([#200](https://github.com/brandtnewlabs/react-native-livechart/issues/200))
- **Built-in scrub tooltips now size and align every row variant correctly.**
  Tooltip pills measure actual glyph widths for value, date-only, and
  multi-series layouts, keeping punctuation-heavy timestamps centered. If both
  built-in rows are disabled, the time row remains visible instead of leaving
  an empty pill. ([#202](https://github.com/brandtnewlabs/react-native-livechart/pull/202))
- **Short taps no longer strand a delayed scrub crosshair on iOS.** When a
  stationary press ended before `scrub.panGestureDelay` /
  `timeScroll.scrubHoldMs`, React Native Gesture Handler could fire its pending
  long-press timer after the finger was already up, leaving the crosshair active
  without a matching gesture end. Both `LiveChart` and `LiveChartSeries` now
  fail that pending pan on the final pointer-up and ignore any raced activation;
  zero-delay scrubbing is unchanged. Thanks [@ianlapham](https://github.com/ianlapham).
  ([#206](https://github.com/brandtnewlabs/react-native-livechart/pull/206))

## [4.9.2] - 2026-07-15

### Changed

- **Disabled `LiveChart` subsystems no longer register their UI-thread worklets.**
  Axis, badge, trade-tape, custom-overlay, degen, and line-vs-candle rendering
  hooks now live in conditionally mounted child components. Minimal line charts
  avoid compiling and retaining worklets for features they do not use.
- **Crosshair geometry now publishes two coherent snapshots instead of twelve
  chained derived values.** Scrub and locked-reticle state still expose the same
  individual SharedValues, but compile fewer Hermes worklets and no longer pass
  through intermediate mixed-frame geometry while dependent mappers settle.

## [4.9.1] - 2026-07-06

### Changed

- **`LiveChartSeries` hides the scrub selection dot by default** (`selectionDot`
  now defaults to `false` on the multi-series chart; `LiveChart` is unchanged).
  With multiple lines the dot could only track the leading series, which read as
  a stray dot following one line while scrubbing — the crosshair + per-series
  tooltip stack already mark the scrub point. Pass `selectionDot` (or a
  `SelectionDotConfig`) explicitly to opt back in.

### Fixed

- **Y-axis now adapts to the visible window while time-scrolled.** While panned
  back through history (`timeScroll`), the engine's Y-range folded in data
  *newer* than the frozen window edge, the in-progress live candle, and the live
  price — so the axis stayed pinned to the live range instead of re-fitting the
  history on screen. All three are now excluded from the range while scrolled
  back (line + candle, single- and multi-series); live-following behavior is
  unchanged.
- **Skia system-font matching is now cached module-wide** (`matchFont` per
  `{family, size, weight}` instead of per chart per render). Screens that mount
  many charts at once no longer pay ~4 native font lookups per chart per render —
  measured ~40% faster time-to-rendered on the example app's Sparklines screen
  (25 static charts).

## [4.9.0] - 2026-07-06

### Added

- **Time-varying `threshold`** — `ThresholdConfig.value` now also accepts a
  `LiveChartPoint[]` series, not just a `SharedValue<number>`. The stroke split,
  profit/loss fill band and marker line follow the threshold **point-for-point**
  instead of a single horizontal level — a stepped break-even / average cost as
  you DCA, a historical VWAP, a moving peg. The series clamps to its first/last
  value outside its own time range, so a threshold whose last point sits behind
  the live edge extends as a flat line to "now". Single-series `LiveChart`, line
  mode (unchanged). The constant `SharedValue<number>` form is untouched; the two
  are distinguished at render by `Array.isArray` (no `SharedValue` read), and the
  series renders via a per-fragment split shader so the polyline boundary stays
  one GPU draw with no per-frame clip. Also ships: **`threshold.series`** — a
  live `SharedValue<LiveChartPoint[]>` form that updates with `.set()` and no
  re-render (a per-tick VWAP, mirroring the `data` prop); **`fill: { opacity }`**
  to tune the P/L band (default `0.16`, parity with reference-line bands);
  **`includeInRange`** to fold the threshold into the Y-range fit like reference
  lines (an off-range break-even stays on-plot); **`extendToNow: false`** to stop
  a series at its last point instead of projecting flat to "now"; and
  **`line.labelColor`** for the marker badge text. Thanks
  [@fsher](https://github.com/fsher).
  ([#174](https://github.com/brandtnewlabs/react-native-livechart/issues/174))

## [4.8.0] - 2026-07-02

### Added

- **`LoadingConfig.axisLabels`** (`boolean`, default `true`). Set `false` to hide the
  loading shell's skeleton Y-axis label placeholders and show only the breathing
  squiggle. Resolves through `resolveLoading`, so it works on both `LiveChart` and
  `LiveChartSeries` (`loading={{ axisLabels: false }}`). Thanks @dszym00.

### Fixed

- **Crash `[Worklets] Cannot copy value of type PanGesture` on
  `react-native-worklets` ≥ 0.10** (Reanimated ≥ 4.5, Expo SDK 57, RN 0.86).
  Several `"worklet"` closures in `LiveChart` / `LiveChartSeries` referenced
  `crosshair.scrubActive`, which made the worklets Babel plugin capture the whole
  `crosshair` object — including the non-serializable `gesture` (`Gesture.Pan()`)
  it also returns. Worklets 0.10 removed the silent fallback for unknown class
  instances and now throws on serialization, so scrub + time-scroll/pinch charts
  crashed on mount. The affected closures now capture only the hoisted
  `SharedValue`; behavior is unchanged. Latent (non-crashing) on worklets 0.9.x.

## [4.7.0] - 2026-07-01

### Added

- **`transitions.candleLerpSpeed`** (`number`, default `0.08`) on `LiveChart`.
  Controls the per-frame speed at which candle bodies resize when `candleWidth`
  changes (a timeframe / bucket switch). Same units as `smoothing` (`0`–`1`); set
  it to `1` to resize candles in a single frame instead of the default
  "fat → thin" slide. `transitions={false}` now also snaps the candle width
  (every transition instant). Replaces the previously hard-coded candle-width
  lerp speed, which nothing could tune or disable. Thanks
  [@dszym00](https://github.com/dszym00).
  ([#176](https://github.com/brandtnewlabs/react-native-livechart/issues/176))

### Changed

- **`static` charts are now scrubbable.** `scrub` and `scrubAction` stay live on a
  `static` `LiveChart` — they're on-demand touch gestures with no per-frame loop,
  so a still chart stays at zero idle cost yet reveals its crosshair / value
  read-out on touch. Previously `static` forced both off, so the only way to stop
  the render loop (e.g. for many sparklines in a list) also removed scrubbing. The
  continuous animations (`pulse`, `degen`, the entry reveal) remain disabled under
  `static`. Thanks [@dszym00](https://github.com/dszym00).
  ([#177](https://github.com/brandtnewlabs/react-native-livechart/issues/177))

## [4.6.0] - 2026-06-29

### Added

- **`snapKey`** (`string | number`) on `LiveChart` and `LiveChartSeries`. Snaps
  the framing — time window, Y-range, and value (per-series tips on
  `LiveChartSeries`) — to its target in a single frame whenever the key changes,
  then resumes normal `smoothing` for live ticks. Lets a timeframe switch (a
  `timeWindow` change) or a dataset swap settle instantly instead of sliding,
  without the all-or-nothing trade-offs of `smoothing={1}` (jumpy live ticks) or
  `static` (no live updates). Pass the current timeframe id, or a counter you bump
  when replacing the `data` / `candles` array. Geometry only and one frame only —
  the time-scroll position and the live loop are untouched. Thanks
  [@dszym00](https://github.com/dszym00).
  ([#173](https://github.com/brandtnewlabs/react-native-livechart/issues/173))

### Docs

- Clarified that `transitions.reveal` animates **opacity** only (the grow-in
  fade), not the time window / Y-range easing on a timeframe change — that easing
  is `smoothing`, and `snapKey` collapses it to one frame.

## [4.5.0] - 2026-06-26

### Added

- **`scrub.hideOverlaysOnScrub`** (`boolean`, default `false`) on `LiveChart` and
  `LiveChartSeries`. Fades the annotation overlays — buy/sell **markers** and
  **reference lines** (both the built-in Skia tags/lines and any custom
  `renderMarker` / `renderReferenceLine` RN views) — out while scrubbing so they
  don't clutter the crosshair read-out, easing back in on release. Driven by the
  scrub-active state (not the crosshair's edge-proximity fade, which would
  resurface the overlays near the live dot) and eased on the UI thread. Animates
  only a group opacity — the marker atlas and reference-line geometry are left
  intact (still one batched draw each), so there's no per-scrub data rebuild.
  Thanks [@dszym00](https://github.com/dszym00).
  ([#169](https://github.com/brandtnewlabs/react-native-livechart/pull/169))
- **`transitions` prop** (`boolean | TransitionConfig`) on `LiveChart` and
  `LiveChartSeries` to tune or disable the built-in transition animations.
  `false` makes them instant; an object sets per-transition durations in ms —
  `reveal` (the grow-in when data appears / on a timeframe change / when a line
  chart's data appears; default `600`) and `mode` (the candle↔line crossfade,
  single-series only; default `300`), with `0` snapping that transition.
  `reveal: 0` removes the grow-in on timeframe change and the line "animating in"
  when switching candle→line. Independent of `smoothing` (live value easing) and
  `static` (one-shot render). Exports the new `TransitionConfig` type.
  Thanks [@dszym00](https://github.com/dszym00).
  ([#171](https://github.com/brandtnewlabs/react-native-livechart/pull/171))
- **Configurable loading shell** — `loading` now accepts a `LoadingConfig` object
  (`boolean | LoadingConfig`) on `LiveChart` and `LiveChartSeries`, so the
  breathing-line placeholder can be restyled: `color` (squiggle + skeleton
  Y-axis placeholders; default theme `gridLine`), `strokeWidth` (default the
  chart line width), `amplitude` (base breathing-wave height, default `14`), and
  `speed` (wave cadence multiplier, default `1`; `0` freezes).
  `color` / `amplitude` / `speed` also flow into the reveal morph so the squiggle
  keeps its look as it melts into the line. `true` keeps the defaults, `false` /
  omitted is "not loading". Exports the new `LoadingConfig` type. (The
  loading→live reveal duration is tuned separately via the `transitions.reveal`
  prop above.) Thanks [@dszym00](https://github.com/dszym00).
  ([#170](https://github.com/brandtnewlabs/react-native-livechart/pull/170))

## [4.4.0] - 2026-06-26

### Added

- **Custom look for collapsed marker groups** — `MarkerClusterConfig.groupBadge`
  and `showGroupCount`. By default a collapsed cluster draws a round count badge;
  give it a custom Skia look two ways:
  - `groupBadge: "marker"` draws the **representative marker's own glyph** (its
    `image` / `icon` / `pill` / `kind`), so a run of buy pills collapses to a single
    buy pill rather than a generic count.
  - `groupBadge: { image }` (or `{ icon, pill, color }`, the new `MarkerGroupBadge`
    type) draws a **dedicated badge you supply**, independent of the member markers
    — for when the collapse should look different from the individual markers (e.g.
    tiny dots → a distinct "Buy 5" image).

  Add `showGroupCount` to stamp the member count in the glyph's top-right corner
  (the "Buy 5" look). Everything is batched in the same `drawAtlas` as every other
  marker (not a `renderMarker` RN overlay). Default behavior is unchanged
  (`groupBadge: "count"`). Exports the `MarkerGroupBadge` type.
  ([#165](https://github.com/brandtnewlabs/react-native-livechart/issues/165))

## [4.3.0] - 2026-06-25

### Added

- **Animated "return to live"** when `timeScroll` is switched off while scrolled
  back. Instead of snapping, the window now **eases onto the live edge** (a brief
  ~450 ms decelerate, all on the UI thread). It interpolates toward the *current*
  live edge each frame, so it lands exactly on live with no end-snap.
- **`returnToLive` prop** (`boolean | ReturnToLiveConfig`) on `LiveChart` and
  `LiveChartSeries` to control that glide: `true` (default) glides over `450` ms,
  `false` snaps instantly (the previous behavior), and `{ duration }` sets a custom
  length. It's a sibling of `timeScroll` (not nested in `TimeScrollConfig`) so it
  stays in effect through `timeScroll={false}` — the toggle that triggers it.
  Exports the new `ReturnToLiveConfig` type.
  ([#164](https://github.com/brandtnewlabs/react-native-livechart/issues/164))

### Fixed

- **Disabling `timeScroll` (or a mode switch that turns it off) no longer freezes
  the chart at the scrolled-back position.** Previously, panning back through
  history and then setting `timeScroll={false}` — or switching `mode` so the
  consumer stopped passing `timeScroll` — left the window frozen at the scrolled-to
  position with no way to return to live: the frozen edge survived because nothing
  reset it once the gesture was disabled. The chart now returns to the live edge
  (gliding by default — see Added), resets the internal scroll state so re-enabling
  `timeScroll` resumes from live rather than snapping back, and, as an added guard,
  follows live instead of stranding the window on an empty plot when a frozen edge
  falls before the active series' first data point (e.g. line and candle series
  with different history spans).
  ([#164](https://github.com/brandtnewlabs/react-native-livechart/issues/164))

## [4.2.1] - 2026-06-25

### Fixed

- **Draggable reference lines now win the gesture race against scrubbing.**
  Previously, grabbing a `draggable` reference line while `scrub` was enabled
  would drop a scrub crosshair instead of moving the line — the drag fell through
  to scrub the moment the touch drifted even slightly sideways (which a real
  finger drag almost always does at the start). A grabbed line now **owns** the
  touch: once you press within reach of the line, any drag past the activation
  threshold drags it, in any direction. Scrubbing still works everywhere outside
  a draggable line's grab band, so the two features can finally be used together.
  ([#163](https://github.com/brandtnewlabs/react-native-livechart/issues/163))

## [4.2.0] - 2026-06-23

### Added

- **Vertical marker stacking** — `MarkerClusterConfig.direction`. The
  `markerCluster` object form gains `direction?: "horizontal" | "vertical"`.
  `"horizontal"` (default, unchanged) fans co-located markers into an overlapping
  row; `"vertical"` piles them into a **column** that grows away from the line in
  each glyph's `side` direction (`"above"` climbs up, `"below"` descends,
  `"center"` climbs up from the line) — the transactions-stacked-on-the-candle
  look. Collapse-to-count, grouping, and hit-testing all carry over; raise
  `maxBeforeGroup` for taller columns before they collapse to a count badge.

## [4.1.0] - 2026-06-23

### Added

- **Fixed Y-axis price count** (`yAxis={{ count }}`). Render an exact number of
  evenly-spaced price labels instead of the dynamic nice-interval grid — top label
  = current high, bottom = current low — so the count stays constant as data
  streams in while the values track the live range each frame (not rounded to nice
  numbers). `minGap` still acts as a floor (the count drops to what fits on a short
  plot) and is clamped to `15`. Works on both `LiveChart` and `LiveChartSeries`.
  Thanks [@Cancuuu](https://github.com/Cancuuu).
  ([#160](https://github.com/brandtnewlabs/react-native-livechart/issues/160))
- **`dismissOnAction`** on `ScrubActionConfig` (`LiveChart`). When the locked
  scrub reticle's action badge is pressed (firing `onScrubAction`), dismiss the
  reticle so no crosshair lingers after the action — e.g. clear the order reticle
  once the order is placed. Default `false` (the reticle stays until tapped away).
  See the new `app/showcase/fomo-perps.tsx` example.
  ([#161](https://github.com/brandtnewlabs/react-native-livechart/issues/161))

## [4.0.0] - 2026-06-19

A large feature release — two-finger pinch-to-zoom, one-finger time-scroll, a price↔pixel
overlay bridge, draggable/groupable reference lines, marker stacking & grouping,
volume bars, and badge styling — plus one breaking rename. See **Breaking** for
the one-line migration.

### Breaking

- **`onMarkerHover` → `onMarkerPress`** (event type **`MarkerHoverEvent` →
  `MarkerPressEvent`**). The marker tap callback and its event type were renamed
  to match what they always were — a tap, not a hover (there is no hover on
  touch). Rename the prop and the type at your call sites; the payload is
  otherwise unchanged, and now *also* carries `index`, `isGrouped`, and the tapped
  cluster's `members`.
  ([#155](https://github.com/brandtnewlabs/react-native-livechart/issues/155))

### Added

- **Time-scroll (`timeScroll`)** on `LiveChart`. A new `timeScroll` prop
  (`boolean | TimeScrollConfig`) enables a **one-finger** horizontal pan (with
  fling/decay inertia) to scroll back through retained history; the chart stops
  auto-following while panned and snaps back to live at the right edge. Two
  activation modes via `gesture`: `"holdToScrub"` (default — a quick drag
  scrolls, so scrub moves to a press-and-hold) and `"axisDrag"` (only a drag
  starting on the bottom x-axis strip scrolls, leaving the plot free to scrub).
  Works in both line and candle mode. **@experimental.**
- **`renderOverlay` price↔pixel bridge** (`LiveChart`). `renderOverlay(ctx)`
  mounts a `box-none` RN sibling of the canvas and hands you a
  `ChartOverlayContext`: a per-frame `scale` SharedValue plus pure
  `priceToY` / `yToPrice` / `timeToX` / `xToTime` worklets, so you can float your
  own views (order tickets, price tags) glued to the rescaling axis. Two new hooks
  `usePriceY` / `useTimeX` return a `SharedValue<number>` that tracks a given
  price/time — the library owns the scale subscription so reactivity can't be
  forgotten. Exports `ChartOverlayContext`, `ChartScale`, `ChartPlotRect`,
  `usePriceY`, `useTimeX`.
- **Full-width reference lines** — `ReferenceLine.fullWidth?: boolean` (default
  off) runs a Form-A line or value band edge-to-edge **through the Y-axis
  gutter**, connecting it visually to its value on the axis. Labels and badges
  stay anchored inside the plot.
- **Marker stacking, grouping & side anchoring** (`LiveChart`). A new
  `markerCluster?: "anchored" | "stacked" | MarkerClusterConfig` prop handles
  collisions: `"anchored"` (default) is the unchanged, zero-per-frame-cost
  behavior; `"stacked"` fans co-located markers horizontally and collapses a dense
  run into a single count badge once it exceeds `maxBeforeGroup` (default 5),
  recomputed per frame so a cluster fans back out as you zoom in. A per-marker
  `side?: "above" | "below" | "center"` lifts the glyph off the line (e.g. buys
  below, sells above), and `renderMarker(marker, ctx)` now receives
  `{ index, isGrouped, groupCount, side }`. Exports `MarkerClusterConfig`,
  `MarkerSide`, `MarkerRenderContext`.
- **Badge style & shape config** (`LiveChart`). `BadgeConfig` gains Skia-native
  style knobs that cost nothing extra per frame: `radius` (corner radius; `0` =
  sharp), `borderColor` / `borderWidth`, `textColor`, `fontSize` / `fontFamily` /
  `fontWeight` (per-badge font), and `offsetX` / `offsetY`. Exports the shared
  `BadgeStyleConfig`.
  ([#139](https://github.com/brandtnewlabs/react-native-livechart/issues/139))
- **Volume bars (`volume`)** on `LiveChart` candle mode. An opt-in
  `volume?: boolean | VolumeConfig` (`{ upColor, downColor, maxHeight, radius,
  opacity }`) renders volume bars in a reserved band below the candles; the price
  plot shrinks so candles are never clipped and the x-axis stays pinned to the
  bottom. `CandlePoint` gains an optional `volume`. Exports `VolumeConfig`.
- **Candle styling** — `metrics.candle.bodyRadius` rounds candle-body corners
  (clamped so thin candles and dojis stay clean; `0` = sharp, the default) and
  `metrics.candle.wickWidth` sets the high–low wick stroke width (default `1`).
  When time-scrolled, candle bodies poking past the plot edge now slide **behind**
  the Y-axis labels instead of drawing over them.
- **Scrub "point" tooltip placement** — `scrub.tooltipPlacement` accepts a fourth
  value `"point"`, deriving the tooltip's Y from the scrub dot so the pill floats
  just above the dot (flipping below when there's no room and clamping into the
  plot) instead of pinning to a plot edge. Single-series line mode.
- **Interactive reference lines** (`LiveChart`). Form-A `ReferenceLine`s gain a full
  interaction model for working orders, alerts, and targets:
  - **Draggable** — `draggable` lets you grab a line and drag it along the Y-axis,
    with `snap` (round to a tick), `bounds` (hard clamp), and per-line callbacks
    `onChange` (during), `onCommit` (on release), and `onDragIn` / `onDragOut`
    (value crossing the visible range or a bound, from a drag or the axis
    rescaling). Uncontrolled by default; pair `onCommit` with `value` for a
    controlled line. Dragging a line toward the edge expands the Y-axis so it
    follows the finger in one motion (no release-and-re-grab).
  - **Custom tags** — `renderReferenceLine` floats any React Native view at a line's
    value (the `renderMarker` / `renderTooltip` model), tracking the axis and any
    drag on the UI thread via the `ReferenceLineRenderProps` SharedValues. Replaces
    the built-in pill / gutter label (return `null` to keep the built-in; works with
    `badge: false`).
  - **Center badge** — `ReferenceLineBadgeConfig.position` accepts `"center"`,
    floating the pill at the value with no connector.
  - **Grouping** — `referenceLineGrouping` collapses lines whose handles sit near
    the same value into a single count handle. Custom-rendered lines are excluded
    (the count reflects only collapsed built-in tags).
- **Badge style/shape parity** for reference-line and group badges. Both
  `ReferenceLineBadgeConfig` and the grouping count pill
  (`ReferenceLineGroupingConfig.badge`) now take the same style/shape config as the
  value `badge` (added in #152): `borderWidth`, `textColor`, `fontSize` /
  `fontFamily` / `fontWeight`, and `offsetX` / `offsetY` (on top of the existing
  `position` / `background` / `borderColor` / `radius`). The grouping config also
  gains a `format` fn for the count label (e.g. `n => \`×${n}\``).
- **Pinch-to-zoom (`zoom`)** on `LiveChart` and `LiveChartSeries`. A new `zoom`
  prop (`boolean | ZoomConfig`) enables two-finger pinch-to-zoom of the visible
  time window, anchored at the focal point between your fingers (the time under
  your fingers stays put). It composes with `timeScroll` — zoom level and scroll
  position are independent — and is two-finger, so it never competes with the
  one-finger pan/scrub. `ZoomConfig` tunes `minTimeWindow` (max zoom-in, default
  `timeWindow / 8`) and `maxTimeWindow` (max zoom-out, default the full data
  span). The Y-range auto-fits the visible window and candle bars re-flow as you
  zoom. **@experimental.**
- **`timeScroll` + `zoom` on `LiveChartSeries`.** Pan-back-through-history and
  pinch-zoom now work in multi-series too (previously single-series only). While
  scrolled back, each series' dot and value label track its value at the visible
  window's right edge — the dot rides the end of each line instead of the live
  price.
- **Paging callbacks** `onVisibleRangeChange` and `onReachStart` (both charts).
  `onVisibleRangeChange(range)` reports the visible window (`{ startSec, endSec,
  following }`, throttled to ~1 Hz); `onReachStart()` fires once when the left
  edge nears the earliest retained data — the cue to lazily page in older
  history. `VisibleRange` is exported. **@experimental.**

### Fixed

- **Marker / reference-line taps on iOS.** `onMarkerPress` and
  `onReferenceLinePress` never fired in the plain-scrub path on iOS — the
  `minDistance(0)` scrub pan won the gesture race and cancelled the tap. The root
  gesture is now always `Gesture.Simultaneous`, and scrub defers to a marker or
  badge sitting under the finger.
  ([#155](https://github.com/brandtnewlabs/react-native-livechart/issues/155))
- **Y-axis grid guard.** The Y-axis grid loop is guarded against a non-terminating
  step, so a zero or non-finite tick step can no longer hang the grid build.
  ([#151](https://github.com/brandtnewlabs/react-native-livechart/issues/151))

## [3.12.0] - 2026-06-17

### Added

- **`curve` for multi-series lines** (`LiveChartSeries`). `SeriesConfig` gains
  `curve?: "monotone" | "linear"` (per series, default `"monotone"`), mirroring
  `LineConfig.curve` on the single-series `LiveChart` — set `"linear"` to draw a
  series as straight segments between samples instead of the monotone cubic. Each
  series chooses independently.
  ([#141](https://github.com/brandtnewlabs/react-native-livechart/issues/141))

### Fixed

- **Markers anchored to a `"linear"` line now sit on the line.** A value-less
  marker (single-series, pinned to the line by `time`) or a `seriesId`-anchored
  marker was always projected onto the monotone spline, so in `curve: "linear"`
  mode the glyph floated off the straight segment — most visibly on sparse ranges
  (e.g. 1Y). Such markers now follow the rendered interpolation: the straight
  chord when the line/series is `"linear"`, the spline otherwise.
  ([#141](https://github.com/brandtnewlabs/react-native-livechart/issues/141))

## [3.11.0] - 2026-06-16

### Added

- **`areaDots` — dot-lattice area fill** (`LiveChart`). A new `areaDots` prop
  (`boolean | AreaDotsConfig`) fills the area **beneath the line** with a
  screen-fixed dot lattice clipped to the under-line region (the line scrolls
  over the dots; nothing is drawn above it). It composes with `gradient` or
  replaces it (`gradient={false}`), and `AreaDotsConfig` tunes `spacing`, `size`,
  `color` (defaults to a faint tint of the line color), and `opacity`. Inert in
  candle mode, like the gradient fill. See the new `app/showcase/kraken.tsx`
  example.

## [3.10.0] - 2026-06-16

### Added

- **`topLabel` / `bottomLabel` can mark the extrema points** (`LiveChart` and
  `LiveChartSeries`). Pass `position: "extrema"` to float the high / low readout
  at the actual data point where it occurs — a dot + value tracked on the UI
  thread as the chart scrolls and the Y-axis rescales — instead of pinning it to
  a fixed edge. Works in line and candle mode (extrema track the highest high /
  lowest low); a custom `render` is centered over the point. The label hides when
  the window holds no data or the extremum scrolls off-plot. `"left"` / `"right"`
  remain the default edge behavior, so existing labels are unchanged.
  `position: "extrema-edge"` is a variant that keeps the value on the top / bottom
  rail (x-aligned with the extremum) and joins it to a dot on the point with a
  configurable `connector` line (a `LineStyleConfig`, dashed by default). The
  built-in label is styleable without dropping to `render`: `AxisLabelConfig`
  gains `fontSize` / `fontWeight` / `fontFamily` (edge + extrema text),
  `dotColor` / `dotSize` / `dot` (the extrema marker), and `connector`.
  ([#131](https://github.com/brandtnewlabs/react-native-livechart/issues/131))
- **Custom `renderTooltip` now works in candlestick mode** (`LiveChart`). The
  custom tooltip replaces the built-in OHLC stack, and `TooltipRenderProps` gains
  a `candle: SharedValue<CandlePoint | null>` with the scrubbed bucket so you can
  render your own OHLC readout (or a minimal pill when the active candle is shown
  elsewhere in your UI). `value` / `valueStr` resolve to the candle's close and
  `time` / `timeStr` to the bucket time, so a close-only tooltip needs no
  candle-specific code. See the new **Candle scrub** demo
  (`app/demo/candle-scrub.tsx`) for a brokerage-style composition — OHLC in a
  header above the chart, the time pinned to the top edge.
  ([#132](https://github.com/brandtnewlabs/react-native-livechart/issues/132))

### Changed

- **Top/bottom-placed custom tooltips now pin to the canvas edge.** A custom
  `renderTooltip` with `scrub.tooltipPlacement: "top"` now sits at the **canvas
  top edge** (previously `insets.top + margin`) and the crosshair line **stops at
  the label** instead of running up through it; `"top"` / `"bottom"` tooltips also
  clamp to the canvas edges (so they can extend into the axis gutters) rather than
  the inner plot bounds. This affects **existing line-mode** top-pinned tooltips,
  not just candle mode — reserve `insets.top` for the label band so the data
  clears it (mirrors the extrema-label treatment). The default (`"side"`)
  placement is unchanged.
  ([#132](https://github.com/brandtnewlabs/react-native-livechart/issues/132))

## [3.9.0] - 2026-06-15

### Added

- **`scrub.crosshairDash` dashes the vertical scrub crosshair line** (`LiveChart`
  and `LiveChartSeries`). `true` applies a default `[4, 4]` dash; an array sets
  explicit Skia dash intervals `[on, off, …]` in px. Omit (or `false`) keeps the
  solid line, so existing charts are unchanged.

## [3.8.2] - 2026-06-15

### Fixed

- **An explicit `insets` value now overrides the live-dot pulse padding floor**
  (`LiveChart` / `LiveChartSeries`). The pulse ring reserves top/right/bottom
  room so it isn't clipped at the canvas edge, but that floor was applied with a
  `Math.max` that silently ignored an explicit inset — so e.g. `insets={{ bottom: 0 }}`
  (with `xAxis={false}`) still left a gap. Explicit insets now win per side, giving
  full control of the chart padding; the caller accepts that the pulse ring may
  clip at that edge. Sides you don't set still get the pulse floor as before.
  ([#128](https://github.com/brandtnewlabs/react-native-livechart/issues/128))

## [3.8.1] - 2026-06-15

### Fixed

- **X-axis tick cadence no longer depends on the time window you came from**
  (`LiveChart` and `LiveChartSeries`). Changing `timeWindow` between values —
  e.g. `24h` → `1h` — could settle the axis on a coarser tick interval (one fewer
  tick) than selecting that window directly, and switching from a much larger
  window down to a small one could leave only a single tick. Tick selection read
  the *animating* window, which eases asymptotically toward the target and settles
  just above or below it, landing in the neighbouring interval bucket depending on
  the direction of approach. Tick selection now reads the target `timeWindow`, so
  the cadence is stable and independent of the prior window; labels still animate
  smoothly via the easing window.
  ([#126](https://github.com/brandtnewlabs/react-native-livechart/issues/126))

## [3.8.0] - 2026-06-15

### Added

- **Line shape controls** (single-series `LiveChart`) — new `LineConfig` fields for
  angular, hard-edged lines:
  - `curve?: "monotone" | "linear"` — `"monotone"` (default) keeps the smooth
    cubic; `"linear"` draws straight segments between points. Applies to the area
    fill too, so the gradient follows the same straight path.
  - `join?: "round" | "miter" | "bevel"` — corner join between segments.
    `"round"` (default) softens peaks; `"miter"` gives sharp, angular peaks;
    `"bevel"` flattens them.
  - `cap?: "round" | "butt" | "square"` — stroke cap at the line's start/end.
  - Pair `curve: "linear"` + `join: "miter"` + `cap: "butt"` for a fully
    hard-edged line (see the new `app/showcase/robinhood.tsx` tokenized-stock
    showcase).

## [3.7.0] - 2026-06-14

### Added

- **Customizable scrub tooltips** (single-series `LiveChart`) — two complementary
  ways to reshape the tooltip pill, both UI-thread smooth.
  ([#119](https://github.com/brandtnewlabs/react-native-livechart/issues/119))
  - Adjustable `ScrubConfig` props: `tooltipPlacement` (`"side"` | `"top"` |
    `"bottom"` — top/bottom center the pill over the scrub line), `tooltipMargin`
    (gap to the pinned plot edge, default `8`), `tooltipShowValue` /
    `tooltipShowTime` (drop a row — e.g. a date-only tooltip), and
    `tooltipBorderRadius` (default `5`).
  - `renderTooltip?: (ctx: TooltipRenderProps) => ReactElement | null` — render a
    fully custom **React Native** tooltip, the same idea as `renderMarker`. The
    chart floats it over the canvas and positions it on the UI thread (honoring
    `tooltipPlacement` / `tooltipMargin`). It receives the live scrub state as
    `SharedValue`s (`TooltipRenderProps`), so the value/date can be bound to
    animated text and update on the UI thread — no JS-thread `onScrub` lag. Line
    mode only (candle keeps its OHLC stack). `TooltipRenderProps` is exported.

## [3.6.0] - 2026-06-14

### Added

- **Custom marker rendering** — `renderMarker?: (marker: Marker) => ReactElement | null`
  on `LiveChart` and `LiveChartSeries`. Return a **React Native** element to float
  your own view at a marker's live `(time, value)` position (auto-centered, tracked
  on the UI thread); return `null`/`undefined` to keep the built-in Skia glyph.
  This lets you use non-Skia elements the canvas can't draw — e.g. an `expo-blur`
  `BlurView` glass badge — rendered crisp at native resolution. Custom-rendered
  markers skip the marker atlas (no glyph drawn behind them) and taps still fire
  `onMarkerHover`. Use sparingly: each is its own animated view, whereas built-in
  glyphs batch into one draw call. ([#118](https://github.com/brandtnewlabs/react-native-livechart/issues/118))

## [3.5.1] - 2026-06-14

### Fixed

- **Sharp markers on retina screens** — marker glyphs (trade/winner/boost
  shapes, icon/pill badges, and image stamps) are pre-rasterized into a Skia
  atlas; that texture was built at logical-pixel resolution and then upscaled
  ~3× when blitted onto a retina canvas, so markers looked blurry while text and
  lines stayed crisp. The atlas is now rasterized at the device-pixel ratio and
  scaled back down per frame, so markers render at full resolution. No API
  changes. ([#118](https://github.com/brandtnewlabs/react-native-livechart/issues/118))

## [3.5.0] - 2026-06-12

### Added

- **Threshold split** — `threshold?: ThresholdConfig` on `LiveChart` colors the
  line **above vs. below a live value** (green above, red below by default). The
  `value` is always a `SharedValue`, so the split tracks a moving benchmark on the
  UI thread without re-rendering — break-even / average cost, VWAP, the previous
  close, or a stablecoin peg. New exported types: `ThresholdConfig`,
  `ThresholdLineConfig`. Single-series, line mode only.
  - `aboveColor` / `belowColor` — stroke colors for the two halves (default the
    palette's semantic up-green / down-red). The split is a vertical hard-stop
    gradient on the line stroke; while set it supersedes `line.color` /
    `line.colors` and segment recoloring for the main stroke.
  - `fill` — tints the profit/loss band _between the line and the threshold_
    toward the above/below colors. Independent of the baseline `gradient` fill, so
    `gradient={false}` shows the band alone.
  - `line` — a dashed marker line at the threshold. `true` draws the line only
    (no text); a `ThresholdLineConfig` adds an opaque label **badge**, anchored
    flush to the plot's left edge by default (`labelPosition`, or the right
    gutter) and drawn on top of the line, with optional `showValue`.

### Changed

- The **left-edge fade** now softens only the background fills (grid, area
  gradient, threshold band); the chart line and its overlays render above the fade
  and stay crisp at the left edge instead of washing out.

## [3.4.0] - 2026-06-12

### Added

- **Order ticket (`scrubAction`)** — `scrubAction?: boolean | ScrubActionConfig`
  on `LiveChart`, paired with `onScrubAction?: (point: ScrubActionPoint) => void`,
  turns a scrub into a price-entry interaction: tap the plot to drop a persistent
  price reticle (a horizontal level line + right-gutter price badge), drag to
  fine-tune, then press the badge's `+` to fire `onScrubAction` with the chosen
  level. The `ScrubActionPoint` carries `price` (optionally `snap`-rounded),
  `time`, the reticle's canvas `x`/`y`, and — in candle mode — the `candle` OHLC
  under the reticle. It coexists with `scrub`: a press-hold drag still scrubs
  (crosshair + readout); a tap drops the reticle. New exported types:
  `ScrubActionConfig`, `ScrubActionPoint`.
  - `snap` — round the reported price to an increment (e.g. `0.01`, `0.5`).
  - `icon` (default `"+"`), `background`, `iconColor`, `lineColor` — badge/line styling.
  - `text` (default `true`) — set `false` for an icon-only badge.
  - `timeBadge` (default `false`) — also show a time pill where the reticle meets
    the x-axis, formatted by the chart's `formatTime`.
  - `dismissOnTapOutside` (default `false`) — a tap on empty plot clears the lock
    instead of re-placing it.
- **`onReferenceLinePress`** — `onReferenceLinePress?: (line: ReferenceLine, index:
  number) => void` on `LiveChart` makes reference-line badges tappable. `index`
  maps back to the `referenceLines` entry, so a working-order line can be managed
  (e.g. tapped to cancel) straight from its badge.
- **Reference-line badge config** — a reference line's `badge` is now the
  documented, exported `ReferenceLineBadgeConfig`: `icon` (leading glyph,
  font-rendered), `position` (`"left"` / `"right"` gutter), `text` (set `false`
  for an icon-only pill), `background`, `borderColor`, and `radius`.

### Fixed

- Reference lines that share the same `value` no longer collapse into one — lines
  and their badges are keyed by index, so duplicate-value entries each render.

## [3.3.0] - 2026-06-09

### Added

- **Segments** — `segments?: ChartSegment[]` on `LiveChart` labels time ranges
  (pre-market / regular / after-hours sessions, overnight windows) using a
  Robinhood-style **scrub-focus** interaction. At rest the line is one uniform
  color; while scrubbing — or when a segment is `active` — the focused segment
  (under the scrub line, or the `active` one) keeps the base color and every other
  segment is de-emphasized by recoloring the **line stroke itself** (an
  alpha-reduced color fades the line; no overlay panel). New exported type:
  `ChartSegment`. Single-series only.
  - `mutedColor` / `mutedColors` — the de-emphasis color (solid, or a ≥2-stop
    gradient) used when a segment is not the focused one.
  - `active` — force-focus a segment without scrubbing.
  - `recolorLine` (default `true`) — set `false` to opt a segment out of the
    dimming entirely (it still draws its divider/label).
  - `divider` + `label` (with `labelPosition` / `dividerColor`) — a dashed edge
    marker and caption; the label shows only with the divider.
  - All colors default to the chart palette, so a bare `{ from, to }` segment
    works without setting any color.

## [3.2.0] - 2026-06-09

### Added

- **Gradient line strokes** — `LineConfig.colors?: string[]` applies two or more
  CSS colors as a horizontal gradient along the chart line stroke (left → right),
  e.g. `line={{ colors: ["#ff0000", "#0000ff"] }}`. The existing `color?: string`
  is unchanged and still sets a solid stroke; `colors` takes precedence when both
  are set. Single-series only. The fill-gradient analogue is `GradientConfig.colors`
  (added in 3.0.0).

## [3.1.0] - 2026-06-09

### Added

- **Scrub gesture callbacks** — `onGestureStart` / `onGestureEnd` on both
  `LiveChart` and `LiveChartSeries`, fired when a scrub interaction begins and
  ends (e.g. pause a parent carousel or disable list scrolling while scrubbing).
- **`selectionDot`** on both charts — customize the dot drawn at the scrub
  position: `boolean | SelectionDotConfig` with `size`, `color`, `ring`
  (`boolean | SelectionDotRingConfig`), or a fully custom `component`
  (`ComponentType<SelectionDotProps>`). New exported types: `SelectionDotConfig`,
  `SelectionDotRingConfig`, `SelectionDotProps`.
- **Multi-color area-fill gradients** — `GradientConfig.colors?: string[]` (with
  optional `positions?: number[]`) renders a custom multi-stop fill, mirroring
  react-native-graph's `gradientFillColors`. Omit for the existing two-stop
  top/bottom fallback. Single-series only.
- **Axis labels** — `topLabel` / `bottomLabel` (`boolean | AxisLabelConfig`) on
  both charts draw labels at the high/low of the visible range (Robinhood-style),
  with `format`, `color`, `position`, or a custom `render` render-prop. New type:
  `AxisLabelConfig`.
- **`static` mode** — `static={true}` on `LiveChart` renders a non-animated,
  gesture-free sparkline, cheap enough for long lists.

### Performance

- The degen particle burst now renders through a single `drawAtlas` call instead
  of a per-particle `<Circle>` fan-out (one shared pre-rasterized sprite plus
  per-instance transforms/colors), cutting per-frame CPU on dense bursts.

## [3.0.0] - 2026-06-07

### Changed

- **BREAKING:** `@shopify/react-native-skia` **`>=2.6.0`** is now required (the
  peer dependency range moves up from `>=2.0.0`). Path construction now uses the
  `Skia.PathBuilder` API (`PathBuilder.detach()`), which Skia introduced in
  **2.6.0** — on older Skia the chart throws at runtime (`Skia.PathBuilder` is
  `undefined`). Upgrade Skia to `2.6.0`+ before upgrading this package. No
  public API of this library changed.
- All per-frame path building — line, fill, candles, badge, Y/X axes & grid,
  value lines, reference lines/bands, markers, and the loading squiggle —
  migrated from the pooled mutable-`SkPath` + ping-pong pattern to a reused
  `Skia.PathBuilder` finalized with `detach()`. This drops the two-buffer
  ping-pong and is forward-compatible with Skia's move to an immutable `SkPath`.

### Performance

- The PathBuilder migration is performance-neutral: on-device profiling
  (iPhone 17 Pro / iOS 26.4, 3-series scene) measured equivalent frame rate
  (60fps), CPU, and flat memory versus the previous pooled-path approach.

## [2.0.1] - 2026-06-07

### Documentation

- README and docs now point to the hosted docs MCP server
  (`react-native-livechart.brandtnewlabs.com/mcp`), so an AI assistant can be
  connected directly to the library's documentation. No code changes.

## [2.0.0] - 2026-06-07

### Added

- **`metrics` prop** on both `LiveChart` and `LiveChartSeries` — sizing & motion
  tokens, the geometry/feel analogue of `palette`. Namespaced (`badge`, `candle`,
  `grid`, `motion`, `emptyState`) with per-key shallow-merge overrides. Exposes
  previously-hardcoded constants: badge pill geometry, candle body bounds,
  grid/axis fade speeds, badge color + adaptive catch-up lerp speeds, and
  empty-state layout. New types: `LiveChartMetrics`, `LiveChartMetricsOverride`,
  `BadgeMetrics`, `CandleMetrics`, `GridMetrics`, `MotionMetrics`,
  `EmptyStateMetrics`.
- `dot` now accepts a boolean on both charts — `dot={false}` hides the live dot,
  `dot` / `dot={true}` uses shown defaults. Brings `dot` in line with the uniform
  `boolean | Config` feature-flag convention shared by every other overlay.

### Changed

- **BREAKING:** `LiveChartSeries` enables crosshair scrubbing by default (`scrub`
  previously defaulted to `false`, now `true`, matching `LiveChart`). Legend chips
  sit outside the scrub gesture, so taps are unaffected. Pass `scrub={false}` to
  restore the previous behavior.
- Feature-flag resolution is unified behind a single `resolveToggle` helper, so
  every overlay toggle follows the identical `boolean | Config` shape.

### Deprecated

- **BREAKING (soft):** `DotConfig.show` is deprecated in favor of `dot={false}`.
  `dot={{ show: false }}` still works and is equivalent.

### Fixed

- Crosshair overlays no longer emit React's "the final argument passed to
  useMemo/useEffect changed size between renders" error while scrubbing. With
  React Compiler enabled, Reanimated's auto-detected worklet dependencies could
  change array size when the live-dot extent changed; the affected
  `useDerivedValue`s now use explicit dependency arrays.

### Performance

- The line is now decimated to ~2 points per horizontal pixel (min/max per pixel
  column, preserving the envelope and volatility spikes). Previously every visible
  sample was rebuilt and stroked each frame, so a dense or wide time window that
  saturated over time made the per-frame cost scale with sample count rather than
  canvas width — dropping frames, most visibly while scrubbing. Sparse windows are
  unchanged. Bounds the per-frame line cost to the canvas width regardless of data
  density.

## [1.1.0] - 2026-06-05

### Added

- `LiveChart` `dot` prop — style the single-series live dot: `radius`, `ring`
  (the haloed outer ring), `show`, and `color`.
- `LiveChartSeries` `dot` gains `ring`, `show`, and `color`.
- Shared `DotConfig` type for both charts (`MultiSeriesDotConfig` extends it),
  plus `DotRingConfig`.
- `scrub.panGestureDelay` — a press-and-hold delay (ms) before scrubbing
  activates, so a quick horizontal swipe falls through to a parent gesture
  (e.g. a navigator's swipe-back-to-previous-route). Defaults to `0` (immediate).

### Changed

- Multi-series dots now render a contrasting outer ring (halo) by default,
  matching the single-series live dot. Pass `dot={{ ring: false }}` for flat
  circles.
- The single-series live dot's default outer radius is now 6.0px (was 6.5px),
  from the shared 2.5px ring width. Pass `dot={{ ring: { width: 3 } }}` to
  restore the previous size.

### Fixed

- The scrub dim now fully covers the live dot and its pulse ring while
  scrubbing (previously only the left half was dimmed), on both charts. The
  live-price badge and per-series value labels are drawn above the dim so they
  are no longer clipped, and the dim stops short of the Y-axis labels.

### Performance

- The scrub tooltip no longer calls Skia `measureText` on every frame; it sizes
  the monospace text by character count instead. Fixes a UI-thread frame-rate
  drop while scrubbing.

## [1.0.0] - 2026-06-04

Initial public release.

### Added

- `LiveChart` — single-series line/candlestick chart with scrubbing, badges, trade
  markers, momentum detection, and degen effects.
- `LiveChartSeries` — multi-series line chart with a toggleable legend, per-series live
  dots, value lines, and a crosshair.
- `LiveChartTransition` — helper for animating between chart states.
- Hooks: `useDegen`, `useTradeStream`.
- Utilities: `formatTime`, `formatValue`, `MONO_FONT_FAMILY`.
- Light/dark theming with accent-driven palettes; loading (breathing-line) and paused
  states.

### Packaging

- The package ships **TypeScript source** (`src/`); your app's Metro + Babel pipeline
  compiles it with your own Reanimated/Worklets version. `dist/` contains only `.d.ts`
  declarations — there is no precompiled runtime `dist/*.js`.

[4.34.1]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.34.1
[4.34.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.34.0
[4.33.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.33.0
[4.32.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.32.0
[4.31.1]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.31.1
[4.31.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.31.0
[4.30.2]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.30.2
[4.30.1]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.30.1
[4.30.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.30.0
[4.29.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.29.0
[4.28.2]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.28.2
[4.28.1]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.28.1
[4.28.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.28.0
[4.27.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.27.0
[4.26.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.26.0
[4.25.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.25.0
[4.24.1]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.24.1
[4.24.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.24.0
[4.23.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.23.0
[4.21.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.21.0
[4.20.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.20.0
[4.19.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.19.0
[4.18.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.18.0
[4.17.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.17.0
[4.16.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.16.0
[4.15.1]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.15.1
[4.15.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.15.0
[4.13.1]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.13.1
[4.13.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.13.0
[4.12.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.12.0
[4.11.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v4.11.0
[3.10.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.10.0
[3.9.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.9.0
[3.8.2]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.8.2
[3.8.1]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.8.1
[3.8.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.8.0
[3.7.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.7.0
[3.6.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.6.0
[3.5.1]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.5.1
[3.5.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.5.0
[3.4.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.4.0
[3.3.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.3.0
[3.2.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.2.0
[3.1.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.1.0
[3.0.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v3.0.0
[2.0.1]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v2.0.1
[2.0.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v2.0.0
[1.1.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v1.1.0
[1.0.0]: https://github.com/brandtnewlabs/react-native-livechart/releases/tag/v1.0.0
