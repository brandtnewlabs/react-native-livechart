import {
  BADGE_DOT_GAP,
  BADGE_MARGIN_RIGHT,
  BADGE_PILL_PAD_X,
  BADGE_TAIL_LEN,
  DEFAULT_PADDING,
  badgeTailAndCap,
  buildLinePoints,
  dotGlowRadialOutset,
  gutterCenteredTextLeftX,
  gutterRightAlignedTextLeftX,
  minPaddingLeftForBadge,
  minPaddingRightForBadgeYAxisAlign,
  minPaddingRightForYAxisWithPulse,
  pulseRadialOutset,
  resolveAutoLeft,
  resolveAutoRight,
  resolvePadding,
  seriesPlotClip,
} from "../../src/draw/line";
import { BADGE_METRICS_DEFAULTS } from "../../src/constants";
import {
  makeLineSimplifyScratch,
  simplifyLinePoints,
} from "../../src/math/simplify";

describe("gutterCenteredTextLeftX", () => {
  it("matches grid label placement", () => {
    expect(gutterCenteredTextLeftX(400, 130, 35)).toBe(317.5);
  });
});

describe("gutterRightAlignedTextLeftX", () => {
  it("places text flush to the right with margin", () => {
    expect(gutterRightAlignedTextLeftX(400, 100, 8)).toBe(292);
    expect(gutterRightAlignedTextLeftX(400, 100)).toBe(296);
  });
});

describe("minPaddingLeftForBadge", () => {
  it("includes margin, pill padding, text width, and dot gap", () => {
    expect(minPaddingLeftForBadge(40)).toBe(
      Math.ceil(BADGE_MARGIN_RIGHT + 2 * BADGE_PILL_PAD_X + 40 + BADGE_DOT_GAP),
    );
  });
});

describe("resolveAutoLeft", () => {
  it("widens left inset for left badge", () => {
    expect(resolveAutoLeft(true)).toBe(minPaddingLeftForBadge(49));
    expect(resolveAutoLeft(false)).toBe(DEFAULT_PADDING.left);
  });
});

describe("badgeTailAndCap", () => {
  it("includes BADGE_TAIL_LEN when showTail is true (default)", () => {
    expect(badgeTailAndCap(12)).toBe(badgeTailAndCap(12, true));
    expect(badgeTailAndCap(12, true)).toBe(BADGE_TAIL_LEN + 9); // 5 + (12+6)/2
  });

  it("returns 0 when showTail is false — no tail or cap inset reserved", () => {
    expect(badgeTailAndCap(12, false)).toBe(0);
    expect(badgeTailAndCap(12, true) - badgeTailAndCap(12, false)).toBe(
      BADGE_TAIL_LEN + 9, // 5 + (12+6)/2
    );
  });
});

describe("minPaddingRightForBadgeYAxisAlign", () => {
  it("returns DOT_GAP + tl + 2×PAD_X + textWidth + MARGIN_RIGHT (tl=14 for 12px font)", () => {
    // 12 + 14 + 20 + 35 + 4 = 85
    expect(minPaddingRightForBadgeYAxisAlign(12, 35)).toBe(85);
  });

  it("returns smaller padding when showTail is false (tl=0, pill flush)", () => {
    // 12 + 0 + 20 + 35 + 4 = 71
    expect(minPaddingRightForBadgeYAxisAlign(12, 35, false)).toBe(71);
    expect(
      minPaddingRightForBadgeYAxisAlign(12, 35, true) -
        minPaddingRightForBadgeYAxisAlign(12, 35, false),
    ).toBe(BADGE_TAIL_LEN + 9); // 5 + (12+6)/2
  });
});

describe("pulseRadialOutset", () => {
  it("ceil(maxRadius + strokeWidth/2) for default pulse-like values", () => {
    expect(pulseRadialOutset(21, 1.5)).toBe(22);
  });

  it("handles integer sum without fractional waste", () => {
    expect(pulseRadialOutset(20, 2)).toBe(21);
  });

  it("uses maxRadius alone when strokeWidth is zero", () => {
    expect(pulseRadialOutset(15, 0)).toBe(15);
  });

  it("rounds up fractional totals", () => {
    expect(pulseRadialOutset(10, 1)).toBe(11);
    expect(pulseRadialOutset(9, 1)).toBe(10);
  });
});

describe("dotGlowRadialOutset", () => {
  it("reserves the source radius plus two blur radii", () => {
    expect(dotGlowRadialOutset(7, 5)).toBe(17);
  });

  it("clamps negative inputs and rounds fractional footprints up", () => {
    expect(dotGlowRadialOutset(-2, -3)).toBe(0);
    expect(dotGlowRadialOutset(4.1, 2.2)).toBe(9);
  });
});

describe("minPaddingRightForYAxisWithPulse", () => {
  it("is 2×outlet + label width + gap (default gap 8)", () => {
    // outlet 22, tw 42 → 44 + 42 + 8 = 94
    expect(minPaddingRightForYAxisWithPulse(22, 42)).toBe(94);
  });
});

describe("resolveAutoRight", () => {
  it("prefers badge width (fallback ~7 chars × 7px label)", () => {
    // minPaddingRightForBadgeYAxisAlign(12, 49) = 12 + 14 + 20 + 49 + 4 = 99
    expect(resolveAutoRight(true, true)).toBe(99);
  });

  it("uses smaller badge width when showTail is false", () => {
    // minPaddingRightForBadgeYAxisAlign(12, 49, false) = 12 + 0 + 20 + 49 + 4 = 85
    expect(resolveAutoRight(true, true, false)).toBe(85);
  });

  it("uses grid width when no badge", () => {
    expect(resolveAutoRight(true, false)).toBe(44);
  });

  it("falls back to default right", () => {
    expect(resolveAutoRight(false, false)).toBe(DEFAULT_PADDING.right);
  });
});

describe("resolvePadding", () => {
  it("returns defaults with auto right when undefined", () => {
    expect(resolvePadding(undefined, false, false)).toEqual({
      ...DEFAULT_PADDING,
      right: DEFAULT_PADDING.right,
    });
    expect(resolvePadding(undefined, true, false).right).toBe(44);
    expect(resolvePadding(undefined, true, true).right).toBe(99);
  });

  it("merges partial overrides", () => {
    expect(resolvePadding({ top: 1 }, false, false)).toEqual({
      top: 1,
      right: DEFAULT_PADDING.right,
      bottom: DEFAULT_PADDING.bottom,
      left: DEFAULT_PADDING.left,
    });
    expect(resolvePadding({ top: 1 }, true, false).right).toBe(44);
    expect(resolvePadding({ top: 1 }, true, true).right).toBe(99);
    expect(resolvePadding({ right: 99 }, true, true).right).toBe(99);
  });

  it("uses auto right when override omits right", () => {
    expect(resolvePadding({ left: 40 }, true, false).right).toBe(44);
    expect(resolvePadding({ left: 40 }, false, false).right).toBe(
      DEFAULT_PADDING.right,
    );
  });

  it("uses default grid and badge flags when those args are omitted", () => {
    const r = resolvePadding({ left: 40 });
    expect(r.left).toBe(40);
    expect(r.right).toBe(DEFAULT_PADDING.right);
  });

  it("widens left padding when badgeOnLeft is true", () => {
    const r = resolvePadding(undefined, false, false, true);
    expect(r.left).toBe(resolveAutoLeft(true));
  });
});

describe("seriesPlotClip", () => {
  const padding = { top: 10, right: 40, bottom: 30, left: 5 };

  it("spans the plot vertically and past the canvas horizontally", () => {
    expect(seriesPlotClip(padding, 400, 300)).toEqual({
      x: -400,
      y: 10,
      width: 1200,
      height: 260,
    });
  });

  it("collapses to zero height when the padding exceeds the canvas", () => {
    expect(seriesPlotClip(padding, 400, 20).height).toBe(0);
  });
});

describe("buildLinePoints", () => {
  const pad = DEFAULT_PADDING;

  it("returns empty when valRange is zero", () => {
    const pts = buildLinePoints(
      [{ time: 0, value: 5 }],
      5,
      100,
      30,
      5,
      5,
      200,
      100,
      pad,
    );
    expect(pts).toEqual([]);
  });

  it("returns empty when chart dimensions invalid", () => {
    const pts = buildLinePoints(
      [{ time: 0, value: 1 }],
      1,
      100,
      30,
      0,
      10,
      0,
      100,
      pad,
    );
    expect(pts).toEqual([]);
  });

  it("returns empty when data empty", () => {
    const pts = buildLinePoints([], 1, 100, 30, 0, 10, 200, 100, pad);
    expect(pts).toEqual([]);
  });

  it("builds points and live tip", () => {
    const now = 100;
    const data = [
      { time: now - 20, value: 0 },
      { time: now - 10, value: 10 },
    ];
    const out = buildLinePoints(data, 5, now, 30, 0, 20, 200, 120, pad);
    expect(out.length % 2).toBe(0);
    expect(out.length).toBeGreaterThanOrEqual(4);
  });

  it("connects one historical point to the live tip", () => {
    const now = 100;
    const out = buildLinePoints(
      [{ time: now - 15, value: 100 }],
      105,
      now,
      30,
      90,
      110,
      200,
      120,
      pad,
    );

    expect(out).toHaveLength(4);
    expect(out[0]).toBeGreaterThan(pad.left);
    expect(out[0]).toBeLessThan(200 - pad.right);
    expect(out[2]).toBe(200 - pad.right);
  });

  it("eases the newest recorded sample and dot together without a backwards tail", () => {
    const data = [{ time: 80, value: 20 }, { time: 99, value: 75 }];
    const out = buildLinePoints(data, 55, 100, 30, 0, 100, 200, 120, pad, undefined, false, 100, 55);
    // Last recorded point and synthetic tip share the presented Y coordinate.
    expect(out[out.length - 3]).toBe(out[out.length - 1]);
    expect(out[1]).toBe(pad.top + (100 - 20) / 100 * (120 - pad.top - pad.bottom));
    expect(data).toEqual([{ time: 80, value: 20 }, { time: 99, value: 75 }]);
  });

  it("does not ease a historical endpoint when newer samples are beyond the head", () => {
    const data = [{ time: 80, value: 20 }, { time: 99, value: 75 }, { time: 101, value: 90 }];
    const out = buildLinePoints(data, 55, 100, 30, 0, 100, 200, 120, pad, undefined, false, 100, 55);
    expect(out[out.length - 3]).toBe(pad.top + 0.25 * (120 - pad.top - pad.bottom));
  });

  it("uses the presented tail value when decimating a dense final bucket", () => {
    const data = Array.from({ length: 1000 }, (_, i) => ({ time: 70 + i * 0.029, value: 50 }));
    data[999].value = 100;
    const out = buildLinePoints(data, 55, 100, 30, 0, 100, 200, 120, pad, undefined, false, 100, 55);
    const ys = out.filter((_, i) => i % 2 === 1);
    expect(Math.min(...ys)).toBeCloseTo(pad.top + 0.45 * (120 - pad.top - pad.bottom));
    expect(data[999].value).toBe(100);
  });

  it("uses startIdx lo-1 when lo > 0", () => {
    const now = 1000;
    const data = [
      { time: now - 100, value: 0 },
      { time: now - 50, value: 5 },
      { time: now - 1, value: 8 },
    ];
    const out = buildLinePoints(data, 8, now, 30, 0, 10, 200, 120, pad);
    expect(out.length).toBeGreaterThan(0);
  });

  it("stops at points after now", () => {
    const now = 100;
    const data = [
      { time: now - 5, value: 1 },
      { time: now + 10, value: 99 },
    ];
    const out = buildLinePoints(data, 1, now, 30, 0, 10, 200, 120, pad);
    const n = out.length >> 1;
    expect(n).toBeGreaterThan(0);
  });

  it("omitTipBeyondData cuts the line at the last point when the window ends after the data", () => {
    const now = 100;
    const data = [
      { time: now - 25, value: 2 },
      { time: now - 20, value: 4 },
    ];
    const withTip = buildLinePoints(data, 4, now, 30, 0, 10, 200, 120, pad);
    const cut = buildLinePoints(
      data,
      4,
      now,
      30,
      0,
      10,
      200,
      120,
      pad,
      undefined,
      true,
    );
    // The tip (pinned to the right plot edge) is dropped; nothing else changes.
    expect(cut).toEqual(withTip.slice(0, -2));
  });

  it("does not append an eased tip over the last recorded point at the same time", () => {
    const data = [{ time: 90, value: 2 }, { time: 100, value: 9 }];
    const cut = buildLinePoints(data, 5, 100, 30, 0, 10, 200, 120, pad, undefined, true);
    expect(cut).toHaveLength(4);
    expect(cut.at(-2)).toBe(200 - pad.right);
    expect(cut.at(-1)).toBeCloseTo(pad.top + 0.1 * (120 - pad.top - pad.bottom));
    expect(data[1].value).toBe(9);
  });

  it.each([100, 103, 99])("uses recorded geometry at historical time %s despite a stale badge", (end) => {
    const data = [
      { time: 80, value: 3 },
      { time: 90, value: 5 },
      { time: 100, value: 7 },
      { time: 110, value: 9 },
    ];
    const out = buildLinePoints(data, 1, end, 30, 0, 10, 200, 120, pad, undefined, true);
    const last = end < 100 ? 5 : 7;
    expect(out.at(-1)).toBeCloseTo(pad.top + (1 - last / 10) * (120 - pad.top - pad.bottom));
    expect(out.at(-2)).toBeCloseTo(200 - pad.right);
    // An exact hit has no second point at the same X. Between samples the
    // short extension holds the last visible price, never a future sample.
    if (end === 100) expect(out).toHaveLength(6);
    else expect(out.at(-1)).toBe(out.at(-3));
  });

  it("omitTipBeyondData keeps the tip when data continues past the window end", () => {
    const now = 100;
    const data = [
      { time: now - 5, value: 1 },
      { time: now + 10, value: 99 },
    ];
    const out = buildLinePoints(
      data,
      1,
      now,
      30,
      0,
      10,
      200,
      120,
      pad,
      undefined,
      true,
    );
    const plain = buildLinePoints(data, 1, now, 30, 0, 10, 200, 120, pad);
    expect(out).toEqual(plain);
  });
});

describe("badge geometry metrics overrides", () => {
  it("badgeTailAndCap honors custom tailLength and padY", () => {
    const m = { ...BADGE_METRICS_DEFAULTS, tailLength: 12, padY: 5 };
    // tailLength + (fontSize + padY*2)/2 = 12 + (12 + 10)/2 = 12 + 11 = 23
    expect(badgeTailAndCap(12, true, m)).toBe(23);
    // showTail=false reserves nothing regardless of metrics
    expect(badgeTailAndCap(12, false, m)).toBe(0);
  });

  it("minPaddingRightForBadgeYAxisAlign honors custom dotGap/padX/marginEdge", () => {
    const base = minPaddingRightForBadgeYAxisAlign(12, 35);
    const wider = minPaddingRightForBadgeYAxisAlign(12, 35, true, {
      ...BADGE_METRICS_DEFAULTS,
      dotGap: BADGE_DOT_GAP + 10,
    });
    expect(wider - base).toBe(10);
  });

  it("minPaddingLeftForBadge honors custom geometry", () => {
    const m = { ...BADGE_METRICS_DEFAULTS, padX: BADGE_PILL_PAD_X + 5 };
    const base = minPaddingLeftForBadge(40);
    // padX appears twice in the formula -> +10
    expect(minPaddingLeftForBadge(40, m) - base).toBe(10);
  });

  it("resolvePadding threads badge metrics into the auto right gutter", () => {
    const wide = resolvePadding(undefined, true, true, false, true, true, {
      ...BADGE_METRICS_DEFAULTS,
      marginEdge: BADGE_MARGIN_RIGHT + 8,
    });
    const base = resolvePadding(undefined, true, true, false, true, true);
    expect(wide.right - base.right).toBe(8);
  });
});

describe("buildLinePoints decimation", () => {
  const pad = DEFAULT_PADDING;
  const canvasW = 400;
  const canvasH = 200;
  const chartW = canvasW - pad.left - pad.right; // 376

  it("retains a non-extreme final sample exactly once when panning through dense history", () => {
    const data = Array.from({ length: 1900 }, (_, i) => ({ time: i, value: [0, 10, 5][i % 3] }));
    const out = buildLinePoints(data, 2, 1799, 1800, 0, 10, 300, 200,
      { left: 0, right: 0, top: 0, bottom: 0 }, [], true);
    expect(out.at(-4)).toBeLessThan(300);
    expect(out.slice(-2)).toEqual([300, 100]);
  });

  it.each([1799, 1809])("preserves the recorded endpoint without a synthetic tip at viewport end %s", (now) => {
    const data = Array.from({ length: 1800 }, (_, i) => ({
      time: i,
      value: [0, 10, 5][i % 3],
    }));
    const padding = { left: 0, right: 0, top: 0, bottom: 0 };
    const out = buildLinePoints(data, 3, now, 1800, 0, 10, 300, 200, padding, undefined, true);
    const last = data[data.length - 1];
    // The final sample is neither extreme in its pixel bucket. The line must
    // still reach its recorded price, which is also used by the live dot/badge.
    expect(out.at(-2)).toBeCloseTo(((last.time - (now - 1800)) / 1800) * 300);
    expect(out.at(-1)).toBe(100);
    expect(out.length / 2).toBeLessThan(data.length);
    expect(last.value).toBe(5);
  });

  it("keeps the exact per-sample path below ~2 points per pixel", () => {
    const data = Array.from({ length: 50 }, (_, i) => ({ time: i, value: i }));
    const out = buildLinePoints(data, 49, 49, 50, 0, 50, canvasW, canvasH, pad);
    // 50 visible samples + the live tip, no decimation.
    expect(out.length / 2).toBe(51);
  });

  it("decimates a dense window to ~pixel resolution", () => {
    const N = 2000;
    const data = Array.from({ length: N }, (_, i) => ({ time: i, value: 1 }));
    const out = buildLinePoints(
      data,
      1,
      N - 1,
      N,
      0,
      100,
      canvasW,
      canvasH,
      pad,
    );
    const count = out.length / 2;
    expect(count).toBeLessThan(N); // far fewer than the sample count
    expect(count).toBeLessThanOrEqual(chartW * 2 + 4); // bounded by ~2/pixel + tip
  });

  it("preserves volatility spikes through decimation (min/max per column)", () => {
    const N = 2000;
    const data = Array.from({ length: N }, (_, i) => ({ time: i, value: 1 }));
    data[1000].value = 100; // single tall spike mid-window
    const out = buildLinePoints(
      data,
      1,
      N - 1,
      N,
      0,
      100,
      canvasW,
      canvasH,
      pad,
    );
    // The spike (value 100 => y at padding.top) must survive as the column max.
    let minY = Infinity;
    for (let i = 1; i < out.length; i += 2) minY = Math.min(minY, out[i]);
    expect(minY).toBeCloseTo(pad.top, 0);
  });

  it("keeps dense interior representatives stable as the live window advances", () => {
    const samplesPerSecond = 100;
    const baseTime = 1_800_000_000;
    const data = Array.from({ length: 2201 }, (_, i) => ({
      time: baseTime + i / samplesPerSecond,
      value: i,
    }));
    const windowSecs = 10;
    const firstNow = baseTime + 20;
    const secondNow = baseTime + 20.03;
    const xScale = chartW / windowSecs;

    const retainedTimes = (now: number): number[] => {
      const points = buildLinePoints(
        data,
        2000,
        now,
        windowSecs,
        0,
        data.length,
        canvasW,
        canvasH,
        pad,
      );
      const winStart = now - windowSecs;
      const times: number[] = [];

      // Drop the synthetic live tip, reconstruct each retained source time
      // from its screen X, and compare only shared interior buckets. The bins
      // at either viewport edge are expected to gain or lose samples.
      for (let i = 0; i < points.length - 2; i += 2) {
        const time = winStart + (points[i] - pad.left) / xScale;
        const relativeTime = time - baseTime;
        if (relativeTime > 10.5 && relativeTime < 19.5) {
          times.push(Number(relativeTime.toFixed(6)));
        }
      }
      return times;
    };

    expect(retainedTimes(firstNow)).toEqual(retainedTimes(secondNow));
  });

  it("keeps simplified dense history stable as the live window advances", () => {
    const samplesPerSecond = 100;
    const baseTime = 1_800_000_000;
    const data = Array.from({ length: 2201 }, (_, i) => ({
      time: baseTime + i / samplesPerSecond,
      value:
        Math.sin(i * 0.31) * 4 + Math.cos(i * 0.07) * 2 +
        (i % 170 === 0 ? 8 : 0),
    }));
    const windowSecs = 10;
    const firstNow = baseTime + 20;
    const secondNow = baseTime + 20.03;
    const xScale = chartW / windowSecs;

    const retainedTimes = (now: number): number[] => {
      const raw = buildLinePoints(
        data,
        data[2000].value,
        now,
        windowSecs,
        -15,
        15,
        canvasW,
        canvasH,
        pad,
      );
      const winStart = now - windowSecs;
      const points = simplifyLinePoints(
        raw,
        1,
        [],
        makeLineSimplifyScratch(),
        winStart * xScale,
      );
      const times: number[] = [];

      for (let i = 0; i < points.length - 2; i += 2) {
        const time = winStart + (points[i] - pad.left) / xScale;
        const relativeTime = time - baseTime;
        if (relativeTime > 10.5 && relativeTime < 19.5) {
          times.push(Number(relativeTime.toFixed(6)));
        }
      }
      return times;
    };

    expect(retainedTimes(firstNow)).toEqual(retainedTimes(secondNow));
  });
});
