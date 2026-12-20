// Range reversal — a bounce off the floor of a long sideways range,
// confirmed on BOTH the monthly and the weekly chart. Modelled on Archean
// Chemical (ACI), Dec 2026: a ~4-year range of roughly ₹415–835, price back
// at the floor, then a +28% month on twice the usual volume and a weekly
// close back above the 30-week MA.
//
// MONTHLY — the range and the reversal
//   Range      the longest stretch of 24–60 months (before the last 3) whose
//              depth, top to bottom, is 25–65%. Support = its lowest low,
//              resistance = its highest high.
//   Tested     support touched at least twice (a monthly low within 8% of
//              it, 3+ months apart) and resistance at least twice (a monthly
//              high within 8% under it) — a real range, not a one-off spike.
//   Back at    the lowest low of the last 3 months is within 8% above
//   the floor  support, or undercut it by no more than 12% (a spring).
//   Reversal   this month (or last month, still holding) is a green candle
//              closing in the top 40% of its range, at least 10% off the
//              recent low, on volume at least 1.3× the 12-month average
//              (a month in progress is projected to 21 sessions).
//   Room left  close still in the lower 60% of the range.
//
// WEEKLY — the confirmation
//   The swing low of the last 8 weeks is in the same support zone; the
//   close is 12%+ off it and above the 30-week MA, after at least one
//   weekly close below the MA in those 8 weeks (a fresh reclaim); and one
//   of the last 4 weeks traded 2×+ its 20-week average volume.
//
// Pure functions, no I/O. Monthly input: [...completed, current] from
// buildMonthly in lib/monthlyBreakout.js ({ key, o, h, l, c, v, sessions? }).
// Weekly input: dedupeWeekly'd bars ({ t, key, o, h, l, c, v }).

export const RR = {
  monthly: {
    minRangeMonths: 24,
    maxRangeMonths: 60,
    recentMonths: 3, // the test + reversal, kept out of the range itself
    minDepthPct: 25,
    maxDepthPct: 65,
    zonePct: 8, // "at support" = within 8% above it
    maxUndercutPct: 12, // deeper than this is a breakdown, not a spring
    minSupportTests: 2,
    minResistanceTests: 2,
    minBounceFromLowPct: 10,
    minCloseLocation: 0.6, // close in the top 40% of the month's range
    minVolRatio: 1.3, // vs the 12 completed months before it
    maxRangePosition: 0.6, // close in the lower 60% of the range
  },
  weekly: {
    maWeeks: 30,
    volAvgWeeks: 20,
    swingLowWeeks: 8,
    minBounceFromLowPct: 12,
    reclaimWeeks: 8, // a weekly close under the 30W MA within this window
    volSpikeWeeks: 4,
    minVolSpike: 2,
  },
  rsWeeks: 52,
};

export const RR_STATUS_INFO = {
  spring: { name: "Spring", tone: "bullish", rank: 1 },
  bounce: { name: "Support bounce", tone: "bullish", rank: 2 },
};

const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const pct = (a, b) => (b ? (a / b - 1) * 100 : 0);

function countTests(values, from, to, hit) {
  let n = 0;
  let last = -99;
  for (let k = from; k <= to; k++) if (hit(values[k]) && k - last >= 3) { n++; last = k; }
  return n;
}

/** Monthly half: the range, the test of its floor, and the reversal candle. */
export function analyzeMonthlyRange(months) {
  const p = RR.monthly;
  if (!months || months.length < p.minRangeMonths + p.recentMonths + 1) return null;
  const n = months.length - 1;
  const end = n - p.recentMonths; // last month of the range

  // Longest range ending at `end` that stays within the depth limit.
  let best = null;
  let hi = -Infinity;
  let lo = Infinity;
  for (let k = end; k >= 0 && end - k + 1 <= p.maxRangeMonths; k--) {
    hi = Math.max(hi, months[k].h);
    lo = Math.min(lo, months[k].l);
    const depth = ((hi - lo) / hi) * 100;
    if (depth > p.maxDepthPct) break;
    if (end - k + 1 >= p.minRangeMonths && depth >= p.minDepthPct) best = { start: k, hi, lo, depth };
  }
  if (!best) return null;
  const { start, hi: resistance, lo: support } = best;

  const supportTests = countTests(months.map((m) => m.l), start, end, (l) => l <= support * (1 + p.zonePct / 100));
  const resistanceTests = countTests(months.map((m) => m.h), start, end, (h) => h >= resistance * (1 - p.zonePct / 100));
  if (supportTests < p.minSupportTests || resistanceTests < p.minResistanceTests) return null;

  // Back at the floor in the last few months.
  let testIdx = end + 1;
  for (let k = end + 1; k <= n; k++) if (months[k].l < months[testIdx].l) testIdx = k;
  const testLow = months[testIdx].l;
  if (testLow > support * (1 + p.zonePct / 100)) return null;
  if (testLow < support * (1 - p.maxUndercutPct / 100)) return null;
  // Nothing in the recent months may have broken the top of the range.
  for (let k = end + 1; k <= n; k++) if (months[k].c > resistance) return null;

  const cur = months[n];
  const volRatioAt = (idx) => {
    const prior = months.slice(Math.max(0, idx - 12), idx).map((m) => m.v).filter((v) => v > 0);
    if (!prior.length) return null;
    const avg = prior.reduce((a, b) => a + b, 0) / prior.length;
    const vol = idx === n && cur.sessions ? (cur.v / Math.max(1, cur.sessions)) * 21 : months[idx].v;
    return avg ? vol / avg : null;
  };

  // Reversal month: this month, or last month if price is still holding it.
  for (const idx of [n, n - 1]) {
    if (idx < testIdx) continue;
    const m = months[idx];
    const range = m.h - m.l;
    const loc = range > 0 ? (m.c - m.l) / range : 0;
    if (!(m.c > m.o) || loc < p.minCloseLocation) continue;
    if (pct(m.c, testLow) < p.minBounceFromLowPct) continue;
    const volRatio = volRatioAt(idx);
    if (volRatio == null || volRatio < p.minVolRatio) continue;
    if (idx === n - 1 && cur.c < m.c * 0.95) continue; // gave last month back
    const position = (cur.c - support) / (resistance - support);
    if (position > p.maxRangePosition) return null;
    return {
      support: r2(support),
      resistance: r2(resistance),
      mid: r2((support + resistance) / 2),
      rangeMonths: end - start + 1,
      rangeStart: months[start].key,
      depthPct: r2(best.depth),
      supportTests,
      resistanceTests,
      testLow: r2(testLow),
      testMonth: months[testIdx].key,
      spring: testLow < support,
      undercutPct: r2(testLow < support ? -pct(testLow, support) : 0),
      reversalMonth: m.key,
      reversalInProgress: idx === n,
      monthBounceFromLowPct: r2(pct(cur.c, testLow)),
      monthVolRatio: r2(volRatio),
      rangePositionPct: r2(position * 100),
      upsideToMidPct: r2(pct((support + resistance) / 2, cur.c)),
      upsideToTopPct: r2(pct(resistance, cur.c)),
    };
  }
  return null;
}

/** Weekly half: the same low, a fresh 30-week MA reclaim, and a volume spike. */
export function analyzeWeeklyReversal(bars, support, benchByKey) {
  const p = RR.weekly;
  if (!bars || bars.length < p.maWeeks + p.reclaimWeeks + 1) return null;
  const n = bars.length - 1;
  const c = bars.map((b) => b.c);
  const ma = (i) => {
    if (i < p.maWeeks - 1) return null;
    let s = 0;
    for (let k = i - p.maWeeks + 1; k <= i; k++) s += c[k];
    return s / p.maWeeks;
  };

  let lowIdx = n - p.swingLowWeeks + 1;
  for (let k = lowIdx; k <= n; k++) if (bars[k].l < bars[lowIdx].l) lowIdx = k;
  const swingLow = bars[lowIdx].l;
  // support = null runs the weekly checks alone (the route's cheap first pass).
  const zone = RR.monthly.zonePct;
  if (support != null && (swingLow > support * (1 + zone / 100) || swingLow < support * (1 - RR.monthly.maxUndercutPct / 100))) return null;

  const bounce = pct(c[n], swingLow);
  if (bounce < p.minBounceFromLowPct) return null;

  const maNow = ma(n);
  if (maNow == null || c[n] <= maNow) return null;
  let reclaimedFrom = null;
  for (let k = n - 1; k >= n - p.reclaimWeeks; k--) {
    const m = ma(k);
    if (m != null && c[k] < m) { reclaimedFrom = k; break; }
  }
  if (reclaimedFrom == null) return null; // already above it for 8+ weeks — not a fresh reclaim

  let spike = 0;
  let spikeIdx = -1;
  for (let k = n - p.volSpikeWeeks + 1; k <= n; k++) {
    const prior = bars.slice(Math.max(0, k - p.volAvgWeeks), k).map((b) => b.v ?? 0);
    const avg = prior.reduce((a, b) => a + b, 0) / Math.max(1, prior.length);
    const r = avg ? (bars[k].v ?? 0) / avg : 0;
    if (r > spike) { spike = r; spikeIdx = k; }
  }
  if (spike < p.minVolSpike) return null;

  const maPrev = ma(n - 4);
  let rs = null;
  if (benchByKey && n - RR.rsWeeks >= 0) {
    const a = benchByKey.get(bars[n].key);
    const b = benchByKey.get(bars[n - RR.rsWeeks].key);
    if (a && b && c[n - RR.rsWeeks] > 0) rs = c[n] / c[n - RR.rsWeeks] / (a / b) - 1;
  }
  const weekOf = (bar) => new Date(bar.t * 1000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  return {
    swingLow: r2(swingLow),
    swingLowWeekOf: weekOf(bars[lowIdx]),
    weekBounceFromLowPct: r2(bounce),
    ma30: r2(maNow),
    ma30SlopePct: r2(maPrev ? pct(maNow, maPrev) : null),
    aboveMaPct: r2(pct(c[n], maNow)),
    weeksSinceReclaim: n - reclaimedFrom - 1, // 0 = reclaimed this week
    volSpike: r2(spike),
    volSpikeWeekOf: weekOf(bars[spikeIdx]),
    rs: r2(rs),
  };
}

export function analyzeRangeReversal({ months, weekly, benchByKey }) {
  const m = analyzeMonthlyRange(months);
  if (!m) return null;
  const w = analyzeWeeklyReversal(weekly, m.support, benchByKey);
  if (!w) return null;
  const status = m.spring ? "spring" : "bounce";
  return {
    ...m,
    ...w,
    status,
    stop: r2(Math.min(m.testLow, w.swingLow) * 0.98),
  };
}
