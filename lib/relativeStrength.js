// Relative strength rank vs the NIFTY 500 — used by the Breakouts screen.
//
// Each stock's 1-month (21-session) and 3-month (63-session) returns are
// placed against the same returns of every NIFTY 500 member: "what % of the
// NIFTY 500 did this stock beat?". The two percentiles are averaged 50/50,
// and that average is itself ranked against the members' averages, giving
// one 0–99 rank. 80+ = top 20%, 90+ = top 10%.
//
// Ranking percentiles rather than raw returns keeps the two horizons on the
// same footing — 3-month moves are naturally larger and would otherwise
// drown out the 1-month one. Stocks outside the NIFTY 500 get the rank they
// WOULD hold among its members.
//
// Closes come from the bhavcopy window the caller already loaded, adjusted
// for splits and bonuses the same way as lib/marketPanel.js, so no extra
// per-stock requests are made.

import { adjust } from "@/lib/marketPanel";

export const RS_SHORT_SESSIONS = 21; // ~1 month
export const RS_LONG_SESSIONS = 63; // ~3 months
// A stock that didn't trade on the exact start day uses its last close from
// up to this many sessions earlier.
const MAX_GAP = 5;

/**
 * Indexes of days whose PREV_CLOSE disagrees with the close before it for most
 * of the market — meaning a session is missing from the window in between, not
 * that everything split. Happens every Diwali: the Muhurat session falls on a
 * weekend, which the bhavcopy loader skips. Without this, any stock that moved
 * more than 3% in that session would have the move "adjusted" away.
 */
export function daysAfterGap(days) {
  const out = new Set();
  for (let t = 1; t < days.length; t++) {
    let seen = 0;
    let off = 0;
    for (const [symbol, row] of days[t].bySymbol) {
      const before = days[t - 1].bySymbol.get(symbol)?.close;
      if (!before || !row.prevClose) continue;
      seen++;
      if (Math.abs(row.prevClose / before - 1) > 0.0005) off++;
    }
    if (seen > 0 && off / seen > 0.5) out.add(t);
  }
  return out;
}

/** Split/bonus-adjusted closes for one symbol, aligned to `days` (NaN = no trade). */
export function adjustedCloses(symbol, days, gaps = new Set()) {
  const T = days.length;
  const c = new Float64Array(T).fill(NaN);
  const p = new Float64Array(T).fill(NaN);
  for (let t = 0; t < T; t++) {
    const row = days[t].bySymbol.get(symbol);
    if (!row?.close) continue;
    c[t] = row.close;
    p[t] = gaps.has(t) ? NaN : row.prevClose ?? NaN;
  }
  const unused = () => new Float64Array(T).fill(NaN);
  adjust(unused(), unused(), c, unused(), p);
  return c;
}

/** % return over the `n` sessions ending at index t, or null without enough history. */
export function returnOver(closes, t, n) {
  const end = closes[t];
  if (!Number.isFinite(end)) return null;
  for (let k = t - n; k >= 0 && k >= t - n - MAX_GAP; k--) {
    if (Number.isFinite(closes[k]) && closes[k] > 0) return (end / closes[k] - 1) * 100;
  }
  return null;
}

/** % of `sorted` (ascending) that `x` beats; ties count half. */
export function percentileIn(sorted, x) {
  if (!sorted.length) return null;
  const bound = (strict) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (strict ? sorted[mid] < x : sorted[mid] <= x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return ((bound(true) + bound(false)) / 2 / sorted.length) * 100;
}

const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);

/**
 * Builds a ranker over a bhavcopy window (oldest first).
 *   members      NIFTY 500 symbols
 *   indexCloses  Map(date → NIFTY 500 close); may be missing dates
 * Returns rank(symbol, t) → { rsRank, ret1m, ret3m, rs1m, rs3m }, each null
 * when the stock hasn't enough history (e.g. listed under 3 months ago).
 * rs1m / rs3m are the returns minus the index's, in percentage points.
 */
export function createRsRanker(days, members, indexCloses = new Map()) {
  const gaps = daysAfterGap(days);
  const closes = new Map();
  const closesOf = (s) => {
    if (!closes.has(s)) closes.set(s, adjustedCloses(s, days, gaps));
    return closes.get(s);
  };
  const returnsOf = (s, t) => ({
    m1: returnOver(closesOf(s), t, RS_SHORT_SESSIONS),
    m3: returnOver(closesOf(s), t, RS_LONG_SESSIONS),
  });
  const indexReturn = (t, n) => {
    const a = indexCloses.get(days[t - n]?.date);
    const b = indexCloses.get(days[t]?.date);
    return a > 0 && b > 0 ? (b / a - 1) * 100 : null;
  };

  const asc = (a, b) => a - b;
  const byDay = new Map();
  const benchmarkAt = (t) => {
    if (byDay.has(t)) return byDay.get(t);
    const rets = members.map((s) => returnsOf(s, t)).filter((r) => r.m1 != null && r.m3 != null);
    const m1 = rets.map((r) => r.m1).sort(asc);
    const m3 = rets.map((r) => r.m3).sort(asc);
    const score = (r) => (percentileIn(m1, r.m1) + percentileIn(m3, r.m3)) / 2;
    const bench = {
      score,
      scores: rets.map(score).sort(asc),
      index1m: indexReturn(t, RS_SHORT_SESSIONS),
      index3m: indexReturn(t, RS_LONG_SESSIONS),
    };
    byDay.set(t, bench);
    return bench;
  };

  return function rank(symbol, t) {
    const r = returnsOf(symbol, t);
    const b = benchmarkAt(t);
    const pct = r.m1 != null && r.m3 != null ? percentileIn(b.scores, b.score(r)) : null;
    return {
      // Floored, so a displayed 80 really is in the top 20%.
      rsRank: pct == null ? null : Math.min(99, Math.floor(pct)),
      ret1m: r2(r.m1),
      ret3m: r2(r.m3),
      rs1m: r.m1 != null && b.index1m != null ? r2(r.m1 - b.index1m) : null,
      rs3m: r.m3 != null && b.index3m != null ? r2(r.m3 - b.index3m) : null,
    };
  };
}
