// Chart setups — three weekly screens modelled on the Black Box (BBOX)
// weekly chart, Jan 2024 → Dec 2026:
//
//   base-breakout    A long sideways base (5–18 months), then a weekly close
//                    above its ceiling on heavy volume, with the 30-week MA
//                    flat or rising — while an older, higher high is still
//                    overhead. (BBOX, Apr 2026: through ~₹569 with ₹709 above.)
//
//   ath-breakout     A weekly close above the highest high of the last
//                    3 years, where that high is at least 26 weeks old —
//                    the market has been selling into it for months — on
//                    2×+ volume with a rising 30-week MA.
//                    (BBOX, May 2026: through the Dec-2024 high of ~₹709.)
//
//   breakout-retest  One of the two breakouts above happened 6–40 weeks ago,
//                    the stock ran 20%+, then pulled back 15%+ into the old
//                    breakout level or the rising 30-week MA on lighter
//                    volume, without a weekly close far below the level.
//                    (BBOX, Sep 2026: back to ₹709 + 30-week MA.)
//
// Pure functions, no I/O. Input is the weekly bar shape from
// fetchWeeklyOHLCV ({ t, o, h, l, c, v }, oldest first), run through
// dedupeWeekly. The last bar may be the week still in progress.

export const CS = {
  maWeeks: 30, // same 30-week MA as Stage 2 / Weinstein / Trendline
  maSlopeWeeks: 4,
  volAvgWeeks: 20, // volume baseline: the 20 weeks BEFORE the bar
  rsWeeks: 52, // RS vs NIFTY 500, same definition as Personal learning
  fetchRange: "5y", // 156-week high lookback + MA warm-up
  base: {
    minWeeks: 20,
    maxWeeks: 80,
    maxDepthPct: 40, // (ceiling − base low) ÷ ceiling
    touchTolPct: 4, // a weekly high within 4% under the ceiling is a test
    minTouches: 2, // tests at least 3 weeks apart
    minVolMult: 1.5,
    maxExtensionPct: 20,
    maxMaSlopeDownPct: 1, // 30W MA may slip at most 1% over 4 weeks
    overheadClearancePct: 3, // must still be 3%+ below the 3-year high, else it's an ATH breakout
    freshWeeks: 2, // breakout this week or last
  },
  ath: {
    lookbackWeeks: 156,
    minHistoryWeeks: 104,
    minWeeksSinceHigh: 26,
    freshWeeks: 2,
    minVolMult: 2,
    maxExtensionPct: 20,
  },
  retest: {
    minWeeksSinceBreakout: 6,
    maxWeeksSinceBreakout: 40,
    minRunUpPct: 20,
    minPullbackPct: 15,
    zoneTolPct: 5, // pullback low within 5% above the level or the 30W MA
    touchWeeks: 3, // that low was made within the last 3 weeks
    maxCloseBelowPct: 5, // no weekly close more than 5% under the level
    maxAboveZonePct: 8, // close no more than 8% above max(level, 30W MA)
  },
  // Breakout follow-through (SG Mart, 2026): a high-volume close above the
  // recent high, a close above that candle's HIGH within the next 2 candles
  // (Entry 1), then a dip back to that high that holds (Entry 2).
  followThrough: {
    highLookback: 20, // "recent high" = highest high of the 20 candles before
    minVolMult: 1.5, // breakout candle volume vs its 20-candle average
    confirmWithin: 2, // follow-through close within the next 2 candles
    retestTolPct: 2, // retest low within 2% above the breakout candle's high
    maxWeeksSinceBreakout: 12, // older breakouts aren't current setups
    freshFollowWeeks: 4, // Entry 1 still shown up to 4 weeks after confirming
    freshRetestWeeks: 3, // Entry 2 shown when the retest was in the last 3 weeks
    maxCloseBelowPct: 3, // a close more than 3% under the breakout high voids it
    maxExtensionPct: 20, // close no more than 20% above the breakout high
  },
};

export const CS_STATUS_INFO = {
  // base-breakout / ath-breakout
  "this-week": { name: "This week", tone: "bullish", rank: 1 },
  "last-week": { name: "Last week", tone: "neutral", rank: 2 },
  // breakout-retest
  triggered: { name: "Triggered", tone: "bullish", rank: 1 },
  bouncing: { name: "Bouncing", tone: "bullish", rank: 2 },
  "in-zone": { name: "In zone", tone: "neutral", rank: 3 },
  // follow-through
  retest: { name: "Retest · Entry 2", tone: "bullish", rank: 1 },
  "follow-through": { name: "Follow-through · Entry 1", tone: "bullish", rank: 2 },
};

const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const pct = (a, b) => (b ? (a / b - 1) * 100 : 0);
const weekOf = (bar) => new Date(bar.t * 1000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function maxIn(arr, from, to) {
  let value = -Infinity;
  let index = -1;
  for (let k = Math.max(0, from); k <= to; k++) if (arr[k] > value) { value = arr[k]; index = k; }
  return { value, index };
}
function minIn(arr, from, to) {
  let m = Infinity;
  for (let k = Math.max(0, from); k <= to; k++) if (arr[k] < m) m = arr[k];
  return m;
}
function avgIn(arr, from, to) {
  if (to < from) return 0;
  let s = 0;
  for (let k = from; k <= to; k++) s += arr[k];
  return s / (to - from + 1);
}

/** Columns + rolling figures, computed once per stock and shared by all three checks. */
export function prepareSeries(bars, benchByKey) {
  const o = bars.map((b) => b.o ?? b.c);
  const h = bars.map((b) => b.h);
  const l = bars.map((b) => b.l);
  const c = bars.map((b) => b.c);
  const v = bars.map((b) => b.v ?? 0);
  const n = bars.length;
  const ma = new Array(n).fill(null);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += c[i];
    if (i >= CS.maWeeks) sum -= c[i - CS.maWeeks];
    if (i >= CS.maWeeks - 1) ma[i] = sum / CS.maWeeks;
  }
  const volAvg = new Array(n).fill(null);
  for (let i = CS.volAvgWeeks; i < n; i++) volAvg[i] = avgIn(v, i - CS.volAvgWeeks, i - 1);
  const rsAt = (i) => {
    if (!benchByKey || i - CS.rsWeeks < 0) return null;
    const nNow = benchByKey.get(bars[i].key);
    const nThen = benchByKey.get(bars[i - CS.rsWeeks].key);
    if (!nNow || !nThen || !(c[i - CS.rsWeeks] > 0)) return null;
    return c[i] / c[i - CS.rsWeeks] / (nNow / nThen) - 1;
  };
  return { bars, o, h, l, c, v, ma, volAvg, rsAt };
}

function maSlopePct(s, i) {
  const a = s.ma[i];
  const b = s.ma[i - CS.maSlopeWeeks];
  return a == null || b == null ? null : pct(a, b);
}

// ---------------------------------------------------------------- Type 1

/** Base breakout exactly at bar j (no recency / overhead rules). */
function baseBreakoutAt(s, j) {
  const bp = CS.base;
  if (j < bp.minWeeks + 1 || s.ma[j] == null) return null;

  // Longest base [j−L, j−1] that stays within the depth limit. Ceiling is
  // on CLOSES so a stray wick doesn't move it.
  let baseWeeks = 0;
  let level = 0;
  let baseLow = 0;
  for (let L = bp.minWeeks; L <= bp.maxWeeks && j - L >= 0; L++) {
    const ceil = maxIn(s.c, j - L, j - 1).value;
    const low = minIn(s.l, j - L, j - 1);
    if (((ceil - low) / ceil) * 100 > bp.maxDepthPct) break;
    baseWeeks = L;
    level = ceil;
    baseLow = low;
  }
  if (baseWeeks < bp.minWeeks) return null;
  if (!(s.c[j] > level && s.c[j - 1] < level)) return null;

  let touches = 0;
  let last = -99;
  for (let k = j - baseWeeks; k <= j - 1; k++) {
    if (s.h[k] >= level * (1 - bp.touchTolPct / 100) && k - last >= 3) { touches++; last = k; }
  }
  if (touches < bp.minTouches) return null;

  const slope = maSlopePct(s, j);
  if (s.c[j] <= s.ma[j] || slope == null || slope < -bp.maxMaSlopeDownPct) return null;
  const va = s.volAvg[j];
  const volMult = va ? s.v[j] / va : null;
  if (volMult == null || volMult < bp.minVolMult) return null;

  return { j, level, baseWeeks, baseLow, depthPct: ((level - baseLow) / level) * 100, touches, volMult, slope };
}

export function analyzeBaseBreakout(s) {
  const n = s.bars.length;
  const i = n - 1;
  for (let k = 0; k < CS.base.freshWeeks; k++) {
    const b = baseBreakoutAt(s, i - k);
    if (!b) continue;
    for (let m = b.j; m <= i; m++) if (s.c[m] <= b.level) return null; // gave it back
    const extensionPct = pct(s.c[i], b.level);
    if (extensionPct > CS.base.maxExtensionPct) return null;
    const overhead = maxIn(s.h, i - CS.ath.lookbackWeeks, b.j - 1).value;
    if (s.c[i] >= overhead * (1 - CS.base.overheadClearancePct / 100)) return null; // → ATH screen
    const status = k === 0 ? "this-week" : "last-week";
    return {
      status,
      level: r2(b.level),
      breakoutWeekOf: weekOf(s.bars[b.j]),
      baseWeeks: b.baseWeeks,
      baseLow: r2(b.baseLow),
      depthPct: r2(b.depthPct),
      touches: b.touches,
      volMult: r2(b.volMult),
      extensionPct: r2(extensionPct),
      overheadHigh: r2(overhead),
      roomToOverheadPct: r2(pct(overhead, s.c[i])),
      ma30: r2(s.ma[i]),
      maSlopePct: r2(maSlopePct(s, i)),
      rs: r2(s.rsAt(i)),
      stop: r2(b.baseLow),
    };
  }
  return null;
}

// ---------------------------------------------------------------- Type 2

function athBreakoutAt(s, j) {
  const ap = CS.ath;
  if (j < ap.minHistoryWeeks || s.ma[j] == null) return null;
  const { value: level, index: levelIdx } = maxIn(s.h, j - ap.lookbackWeeks, j - 1);
  if (levelIdx < 0 || j - levelIdx < ap.minWeeksSinceHigh) return null;
  if (!(s.c[j] > level && s.c[j - 1] <= level)) return null;
  const va = s.volAvg[j];
  const volMult = va ? s.v[j] / va : null;
  if (volMult == null || volMult < ap.minVolMult) return null;
  const slope = maSlopePct(s, j);
  if (s.c[j] <= s.ma[j] || slope == null || slope <= 0) return null;
  return { j, level, levelIdx, weeksSinceHigh: j - levelIdx, volMult };
}

export function analyzeAthBreakout(s) {
  const i = s.bars.length - 1;
  for (let k = 0; k < CS.ath.freshWeeks; k++) {
    const b = athBreakoutAt(s, i - k);
    if (!b) continue;
    for (let m = b.j; m <= i; m++) if (s.c[m] <= b.level) return null;
    const extensionPct = pct(s.c[i], b.level);
    if (extensionPct > CS.ath.maxExtensionPct) return null;
    // Lowest low between the old high and the breakout — the base under it.
    const baseLow = minIn(s.l, b.levelIdx, b.j - 1);
    return {
      status: k === 0 ? "this-week" : "last-week",
      level: r2(b.level),
      levelWeekOf: weekOf(s.bars[b.levelIdx]),
      weeksSinceHigh: b.weeksSinceHigh,
      breakoutWeekOf: weekOf(s.bars[b.j]),
      volMult: r2(b.volMult),
      extensionPct: r2(extensionPct),
      baseLow: r2(baseLow),
      baseDepthPct: r2(((b.level - baseLow) / b.level) * 100),
      fullHistory: s.bars.length - 1 - CS.ath.lookbackWeeks < 0, // fewer weeks than the lookback → it's a high of all the data
      ma30: r2(s.ma[i]),
      maSlopePct: r2(maSlopePct(s, i)),
      rs: r2(s.rsAt(i)),
      stop: r2(Math.max(s.ma[i] ?? 0, b.level * 0.92)), // back under the MA / 8% under the old high
    };
  }
  return null;
}

// ---------------------------------------------------------------- Type 3

export function analyzeBreakoutRetest(s) {
  const rp = CS.retest;
  const i = s.bars.length - 1;
  const slopeNow = maSlopePct(s, i);
  if (s.ma[i] == null || slopeNow == null || slopeNow <= 0) return null;

  // Most recent qualifying breakout in the window.
  let br = null;
  for (let j = i - rp.minWeeksSinceBreakout; j >= i - rp.maxWeeksSinceBreakout && j > 0; j--) {
    const a = athBreakoutAt(s, j);
    if (a) { br = { j, level: a.level, kind: "ath" }; break; }
    const b = baseBreakoutAt(s, j);
    if (b) { br = { j, level: b.level, kind: "base" }; break; }
  }
  if (!br) return null;
  const L = br.level;

  const { value: peak, index: peakIdx } = maxIn(s.h, br.j, i - 1);
  const runUpPct = pct(peak, L);
  if (runUpPct < rp.minRunUpPct) return null;
  if (minIn(s.c, br.j + 1, i) < L * (1 - rp.maxCloseBelowPct / 100)) return null; // level failed

  // The pullback low: recent, deep enough, and in the zone.
  let lowIdx = -1;
  for (let k = peakIdx + 1; k <= i; k++) if (lowIdx < 0 || s.l[k] < s.l[lowIdx]) lowIdx = k;
  if (lowIdx < 0 || i - lowIdx >= rp.touchWeeks) return null;
  const pbLow = s.l[lowIdx];
  const pullbackPct = -pct(pbLow, peak);
  if (pullbackPct < rp.minPullbackPct) return null;
  const maAtLow = s.ma[lowIdx];
  const nearLevel = pbLow <= L * (1 + rp.zoneTolPct / 100);
  const nearMa = maAtLow != null && pbLow <= maAtLow * (1 + rp.zoneTolPct / 100);
  if (!nearLevel && !nearMa) return null;

  const close = s.c[i];
  if (close < s.ma[i] * 0.98) return null;
  if (close < L * (1 - rp.maxCloseBelowPct / 100)) return null;
  if (close > Math.max(L, s.ma[i]) * (1 + rp.maxAboveZonePct / 100)) return null;

  const runVol = avgIn(s.v, br.j, peakIdx);
  const pbVol = avgIn(s.v, peakIdx + 1, Math.max(peakIdx + 1, i - 1));
  const pullbackVolRatio = runVol > 0 && pbVol > 0 ? pbVol / runVol : null;

  const range = s.h[i] - s.l[i];
  const closeLoc = range > 0 ? (close - s.l[i]) / range : 0.5;
  const bullish = close > s.o[i] && closeLoc >= 0.5;
  const status = bullish && close > s.h[i - 1] ? "triggered" : bullish ? "bouncing" : "in-zone";

  return {
    status,
    level: r2(L),
    breakoutKind: br.kind,
    breakoutWeekOf: weekOf(s.bars[br.j]),
    weeksSinceBreakout: i - br.j,
    peak: r2(peak),
    peakWeekOf: weekOf(s.bars[peakIdx]),
    runUpPct: r2(runUpPct),
    pullbackLow: r2(pbLow),
    pullbackLowWeekOf: weekOf(s.bars[lowIdx]),
    pullbackPct: r2(pullbackPct),
    support: nearLevel && nearMa ? "level + 30W MA" : nearLevel ? "breakout level" : "30-week MA",
    distToLevelPct: r2(pct(close, L)),
    distToMaPct: r2(pct(close, s.ma[i])),
    pullbackVolRatio: r2(pullbackVolRatio),
    ma30: r2(s.ma[i]),
    maSlopePct: r2(slopeNow),
    rs: r2(s.rsAt(i)),
    stop: r2(Math.min(pbLow, L * (1 - rp.maxCloseBelowPct / 100))),
  };
}

// ---------------------------------------------------------------- Type 4

/** High-volume close above the recent high at bar j (the breakout candle). */
function followBreakoutAt(s, j) {
  const fp = CS.followThrough;
  if (j < fp.highLookback) return null;
  if (!(s.c[j] > s.o[j])) return null; // green candle
  const recentHigh = maxIn(s.h, j - fp.highLookback, j - 1).value;
  if (!(s.c[j] > recentHigh)) return null;
  // The FIRST close out: if the candle before had already closed above its
  // own recent high, this one is the follow-through, not the breakout.
  if (j - 1 >= fp.highLookback && s.c[j - 1] > maxIn(s.h, j - 1 - fp.highLookback, j - 2).value) return null;
  const va = s.volAvg[j];
  const volMult = va ? s.v[j] / va : null;
  if (volMult == null || volMult < fp.minVolMult) return null;
  return { j, recentHigh, volMult };
}

export function analyzeFollowThrough(s) {
  const fp = CS.followThrough;
  const i = s.bars.length - 1;

  // Most recent breakout candle whose high was closed above within 2 candles.
  for (let j = i - 1; j >= i - fp.maxWeeksSinceBreakout && j > 0; j--) {
    const b = followBreakoutAt(s, j);
    if (!b) continue;
    const H = s.h[j];
    let f = -1;
    for (let k = j + 1; k <= Math.min(i, j + fp.confirmWithin); k++) if (s.c[k] > H) { f = k; break; }
    if (f < 0) continue; // no follow-through — try an older breakout

    // Held since: no close more than 3% back under the breakout high.
    if (minIn(s.c, f, i) < H * (1 - fp.maxCloseBelowPct / 100)) return null;
    const extensionPct = pct(s.c[i], H);
    if (extensionPct > fp.maxExtensionPct) return null;

    // Retest: a later candle dips to within 2% of the breakout high (or
    // under it) and still closes above it. Most recent one wins.
    let r = -1;
    for (let m = i; m > f; m--) {
      if (s.l[m] <= H * (1 + fp.retestTolPct / 100) && s.c[m] > H) { r = m; break; }
    }

    let status;
    if (r >= 0 && i - r < fp.freshRetestWeeks) status = "retest";
    else if (r < 0 && i - f < fp.freshFollowWeeks) status = "follow-through";
    else return null; // the entries are behind it

    const va = s.volAvg[j];
    return {
      status,
      level: r2(H),
      recentHigh: r2(b.recentHigh),
      breakoutWeekOf: weekOf(s.bars[j]),
      breakoutClose: r2(s.c[j]),
      breakoutLow: r2(s.l[j]),
      weeksSinceBreakout: i - j,
      volMult: r2(b.volMult),
      followWeekOf: weekOf(s.bars[f]),
      followClose: r2(s.c[f]),
      followCandles: f - j,
      followVolMult: r2(va ? s.v[f] / va : null),
      retestWeekOf: r >= 0 ? weekOf(s.bars[r]) : null,
      retestLow: r >= 0 ? r2(s.l[r]) : null,
      retestClose: r >= 0 ? r2(s.c[r]) : null,
      extensionPct: r2(extensionPct),
      ma30: r2(s.ma[i]),
      maSlopePct: r2(maSlopePct(s, i)),
      rs: r2(s.rsAt(i)),
      stop: r2(s.l[j]), // under the breakout candle's low
    };
  }
  return null;
}

export const CHART_SETUP_SCREENS = ["base-breakout", "ath-breakout", "breakout-retest", "follow-through"];
// Screens that share the setup columns in ScreenerTab (Range reversal has
// its own runner — lib/rangeReversal.js — but the same row shape).
export const SETUP_TAB_SCREENS = [...CHART_SETUP_SCREENS, "range-reversal"];

export function analyzeChartSetup(screen, s) {
  if (screen === "base-breakout") return analyzeBaseBreakout(s);
  if (screen === "ath-breakout") return analyzeAthBreakout(s);
  if (screen === "breakout-retest") return analyzeBreakoutRetest(s);
  if (screen === "follow-through") return analyzeFollowThrough(s);
  return null;
}
