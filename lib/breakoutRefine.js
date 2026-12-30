// The "Refined" view of the Breakouts screen: four rules on top of its price,
// volume and delivery filters. Chosen on April 2023 – December 2024 NSE data
// and checked on January 2025 – September 2026, where they cut the share of
// matches down more than 7% after 20 sessions from 30% to 20%.
//
// Kept free of server imports so the tab can read the numbers too.

import { classify } from "@/lib/deliveryMetrics";

export const REFINED = {
  maxTurnoverRank: 750, // by average traded value over TURNOVER_DAYS
  maxBelowHighPct: 10, // % below the 1-year high
  maxAbove50Pct: 20, // % above the 50-day average
  maxChangePct: 5, // % rise on the day itself
};

const TURNOVER_DAYS = 20;
const HIGH_DAYS = 250;
const HIGH_MIN_DAYS = 200; // fewer sessions than this isn't a 1-year high
const AVG_DAYS = 50;

export const HISTORY_NEEDED = HIGH_DAYS; // sessions before the day being judged

/** Set of the most traded stocks as of session t, ETFs and trusts left out. */
export function mostTraded(panel, t, etfs = new Set(), size = REFINED.maxTurnoverRank) {
  const rows = [];
  panel.symbols.forEach((symbol, i) => {
    // Must have traded that day.
    if (!Number.isFinite(panel.c[i][t]) || etfs.has(symbol) || classify(symbol) !== "stock") return;
    let sum = 0;
    for (let k = Math.max(0, t - TURNOVER_DAYS + 1); k <= t; k++) {
      const x = panel.c[i][k] * panel.v[i][k];
      if (Number.isFinite(x)) sum += x;
    }
    rows.push([sum, symbol]);
  });
  rows.sort((a, b) => b[0] - a[0]);
  return new Set(rows.slice(0, size).map((r) => r[1]));
}

/** Where symbol row i stood at session t: % from its 1-year high and 50-day average. */
export function position(panel, i, t) {
  const close = panel.c[i][t];
  let high = -Infinity;
  let days = 0;
  for (let k = Math.max(0, t - HIGH_DAYS); k < t; k++) {
    const h = panel.h[i][k];
    if (!Number.isFinite(h)) continue;
    days++;
    if (h > high) high = h;
  }
  let sum = 0;
  let n = 0;
  for (let k = t; k >= 0 && n < AVG_DAYS; k--) {
    if (!Number.isFinite(panel.c[i][k])) continue;
    sum += panel.c[i][k];
    n++;
  }
  return {
    fromHigh: days >= HIGH_MIN_DAYS ? (close / high - 1) * 100 : null,
    vs50: n >= AVG_DAYS ? (close / (sum / n) - 1) * 100 : null,
  };
}

/** Does a matched row also pass the four refined rules? */
export function passesRefined({ changePercent, fromHigh, vs50 }, isMostTraded) {
  return (
    isMostTraded &&
    fromHigh != null &&
    vs50 != null &&
    fromHigh >= -REFINED.maxBelowHighPct &&
    vs50 <= REFINED.maxAbove50Pct &&
    changePercent <= REFINED.maxChangePct
  );
}
