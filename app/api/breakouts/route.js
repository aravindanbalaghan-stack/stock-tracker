import { getRecentBhavcopies } from "@/lib/nseBhavcopy";
import { computeMetrics } from "@/lib/deliveryMetrics";
import { fetchWma30Batch } from "@/lib/wma";
import { fetchDebutBatch, withDebut } from "@/lib/debut";
import { serveCached } from "@/lib/precompute";
import { createRsRanker, RS_SHORT_SESSIONS, RS_LONG_SESSIONS } from "@/lib/relativeStrength";
import { fetchNifty500FromArchive, fetchNifty500Closes, topByTurnover } from "@/lib/nifty500";

// Same bhavcopy data source as the Delivery tab — no market-cap lookup
// involved here, so this route never touches the (flakier) NSE session
// endpoint and stays fast and reliable.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BREAKOUT_DAYS = 10; // show one section per trading day, most recent first
const VOLUME_LOOKBACK = 31; // 1 "as of" day + 30 trailing days for that day's volume average —
// same window size Delivery Leaders uses, just recomputed fresh for each of the 10 days below.
// Total history needed: enough trailing days for the OLDEST of the 10 sections to still get its
// 3-month return (the longest lookback here) behind it.
const TOTAL_DAYS_NEEDED = Math.max(VOLUME_LOOKBACK, RS_LONG_SESSIONS + 1) + BREAKOUT_DAYS - 1;

// Delivery is judged against the stock's OWN recent norm, not a fixed 70%.
// Heavily traded names (F&O stocks especially) carry a lot of intraday volume,
// so their delivery % sits at 30–50% even while they're being accumulated, and
// a fixed bar hid nearly all of them.
const DELIVERY_AVG_DAYS = 10; // the 10 sessions BEFORE the breakout day
const DELIVERY_AVG_MIN_DAYS = 5; // fewer than this isn't a usable average
const CHANGE_PCT_MIN = 1; // % above previous close
const VOLUME_RATIO_MIN = 2; // x of that day's 30-day average volume
const WMA_CONCURRENCY = 8;

/** Average delivery % over the sessions in `prior`, or null if too few. */
function averageDelivery(symbol, prior) {
  const vals = prior.map((d) => d.bySymbol.get(symbol)?.deliveryPct).filter((v) => v != null);
  return vals.length >= DELIVERY_AVG_MIN_DAYS ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

const r2 = (n) => Math.round(n * 100) / 100;

async function compute() {
  try {
    // ~73 trading days, plus margin for a holiday-heavy stretch.
    const days = await getRecentBhavcopies(TOTAL_DAYS_NEEDED, 130);
    if (days.length < 2) {
      return Response.json(
        { error: "Not enough trading-day data available from NSE yet" },
        { status: 503 }
      );
    }

    const daysToShow = Math.min(BREAKOUT_DAYS, days.length);
    const sections = [];

    // Walk backward from the most recent trading day. For each one, run
    // the exact same per-symbol computation Delivery Leaders uses, but
    // with "today" pinned to that day and its own trailing 30-day window
    // for the volume average — i.e. re-deriving what the Breakouts screen
    // would have shown if you'd loaded it on that day.
    for (let offset = 0; offset < daysToShow; offset++) {
      const idx = days.length - 1 - offset;
      const windowStart = Math.max(0, idx - VOLUME_LOOKBACK + 1);
      const window = days.slice(windowStart, idx + 1);
      const dayInfo = days[idx];

      const rows = [];
      for (const symbol of dayInfo.bySymbol.keys()) {
        const metrics = computeMetrics(symbol, window);
        if (!metrics) continue;
        const { deliveryPct, changePercent, volumeRatio } = metrics;
        if (
          deliveryPct != null &&
          changePercent != null &&
          changePercent > CHANGE_PCT_MIN &&
          volumeRatio != null &&
          volumeRatio >= VOLUME_RATIO_MIN
        ) {
          const avg = averageDelivery(symbol, days.slice(Math.max(0, idx - DELIVERY_AVG_DAYS), idx));
          if (avg == null || !(deliveryPct > avg)) continue;
          const { _volumeAboveAvg, ...rest } = metrics;
          rows.push({ ...rest, avgDelivery10: r2(avg), deliveryRatio: r2(deliveryPct / avg) });
        }
      }

      rows.sort((a, b) => (b.volumeRatio ?? 0) - (a.volumeRatio ?? 0));
      sections.push({ date: dayInfo.date, idx, results: rows });
    }

    // Relative strength, as of each section's own day. Every row keeps its
    // rank; BreakoutsTab applies the top 10% / 20% cut (and counts repeats
    // among the rows left), so switching the cut needs no new request.
    const members = await fetchNifty500FromArchive();
    const benchmark =
      members ??
      topByTurnover(
        [...days[days.length - 1].bySymbol.keys()].map((symbol) => ({
          symbol,
          series: days.slice(-20).map((d) => d.bySymbol.get(symbol) ?? {}),
        }))
      );
    const indexCloses = await fetchNifty500Closes(
      sections
        .flatMap(({ idx }) => [idx, idx - RS_SHORT_SESSIONS, idx - RS_LONG_SESSIONS])
        .map((i) => days[i]?.date)
        .filter(Boolean)
    );
    const rank = createRsRanker(days, benchmark, indexCloses);

    // 30WMA lookup, batched once across every unique symbol that appears
    // in any section (a repeat offender only gets fetched once thanks to
    // fetchWma30Batch's internal de-dupe).
    const allSymbols = sections.flatMap((s) => s.results.map((r) => r.symbol));
    // Both lookups de-dupe internally, so a symbol appearing in several
    // day-sections is only fetched once.
    const [wmaMap, debutMap] = await Promise.all([
      fetchWma30Batch(allSymbols, { concurrency: WMA_CONCURRENCY }),
      fetchDebutBatch(allSymbols, { concurrency: WMA_CONCURRENCY }),
    ]);

    for (const section of sections) {
      section.results = section.results.map((row) => {
        const wma30 = wmaMap.get(row.symbol) ?? null;
        return withDebut(
          {
            ...row,
            ...rank(row.symbol, section.idx),
            wma30: wma30 != null ? r2(wma30) : null,
          },
          debutMap.get(row.symbol)
        );
      });
    }

    return Response.json({
      asOf: days[days.length - 1].date,
      sections: sections.map(({ date, results }) => ({ date, results })),
      tradingDaysUsed: days.length,
      rsBenchmark: members ? "NIFTY 500" : "500 most traded stocks (NSE's NIFTY 500 list was unreachable)",
      criteria: {
        deliveryAvgDays: DELIVERY_AVG_DAYS,
        changePctMin: CHANGE_PCT_MIN,
        volumeRatioMin: VOLUME_RATIO_MIN,
      },
    });
  } catch (err) {
    return Response.json(
      { error: "Failed to compute breakout screen", detail: String(err?.message || err) },
      { status: 502 }
    );
  }
}

// Computed once per trading session, then served from the cache like the other
// tabs. `fresh`: never served a session behind — it rebuilds instead.
export async function GET(request) {
  return serveCached(request, { name: "breakouts-rs", vary: [], cacheable: () => true, fresh: true }, compute);
}
