import { loadPanel, liquidityRank } from "@/lib/marketPanel";
import { panelMeta } from "@/lib/panelResponse";
import { fetchWma30Batch } from "@/lib/wma";
import { fetchDebutBatch, withDebut } from "@/lib/debut";
import { serveCached } from "@/lib/precompute";
import { createRsRanker, RS_SHORT_SESSIONS, RS_LONG_SESSIONS } from "@/lib/relativeStrength";
import { fetchNifty500FromArchive, fetchNifty500Closes, fetchEtfSymbols } from "@/lib/nifty500";
import { REFINED, HISTORY_NEEDED, mostTraded, position, passesRefined } from "@/lib/breakoutRefine";

// Runs on the shared market panel (lib/marketPanel.js): the price history the
// breadth and rotation views already keep in Redis. Reading that is lighter
// than re-parsing months of NSE files, and it reaches back far enough for a
// 1-year high.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BREAKOUT_DAYS = 10; // show one section per trading day, most recent first
// Enough trailing days for the OLDEST of the 10 sections to have a 1-year high.
const SESSIONS = HISTORY_NEEDED + BREAKOUT_DAYS;
const VOLUME_AVG_DAYS = 30; // the sessions BEFORE the breakout day

// Delivery is judged against the stock's OWN recent norm, not a fixed 70%.
// Heavily traded names (F&O stocks especially) carry a lot of intraday volume,
// so their delivery % sits at 30–50% even while they're being accumulated, and
// a fixed bar hid nearly all of them.
const DELIVERY_AVG_DAYS = 10; // the 10 sessions BEFORE the breakout day
const DELIVERY_AVG_MIN_DAYS = 5; // fewer than this isn't a usable average
const CHANGE_PCT_MIN = 1; // % above previous close
const VOLUME_RATIO_MIN = 2; // x of that day's 30-day average volume
const WMA_CONCURRENCY = 8;

const r2 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);

/** Mean of the traded sessions in the `n` before t, or null if under `min`. */
function averageBefore(arr, t, n, min = 1) {
  let sum = 0;
  let k = 0;
  for (let u = Math.max(0, t - n); u < t; u++) {
    if (!(arr[u] > 0)) continue;
    sum += arr[u];
    k++;
  }
  return k >= min ? sum / k : null;
}

/** Every stock that cleared the price, volume and delivery filters at session t. */
function matchesAt(panel, t) {
  const rows = [];
  panel.symbols.forEach((symbol, i) => {
    const close = panel.c[i][t];
    const prev = panel.p[i][t];
    const volume = panel.v[i][t];
    // NSE gives no delivery figure for trade-to-trade (BE) stocks, so they drop out here.
    const deliveryPct = panel.d[i][t];
    if (!(close > 0 && prev > 0 && volume > 0 && deliveryPct > 0)) return;
    const changePercent = r2((close / prev - 1) * 100);
    if (!(changePercent > CHANGE_PCT_MIN)) return;
    const avgVolume = averageBefore(panel.v[i], t, VOLUME_AVG_DAYS);
    const volumeRatio = avgVolume ? r2(volume / avgVolume) : null;
    if (volumeRatio == null || volumeRatio < VOLUME_RATIO_MIN) return;
    const avg = averageBefore(panel.d[i], t, DELIVERY_AVG_DAYS, DELIVERY_AVG_MIN_DAYS);
    if (avg == null || !(deliveryPct > avg)) return;
    rows.push({
      symbol,
      i,
      close: r2(close),
      changePercent,
      deliveryPct,
      volume: Math.round(volume),
      volumeRatio,
      avgDelivery10: r2(avg),
      deliveryRatio: r2(deliveryPct / avg),
    });
  });
  return rows.sort((a, b) => b.volumeRatio - a.volumeRatio);
}

async function compute() {
  try {
    const panel = await loadPanel({ sessions: SESSIONS });
    const { dates } = panel;
    if (dates.length < DELIVERY_AVG_MIN_DAYS + 1) {
      return Response.json(
        { error: "Not enough trading-day data available from NSE yet" },
        { status: 503 }
      );
    }

    // Walk backward from the most recent trading day, judging each one only
    // on what was known at its own close.
    const sections = [];
    for (let t = dates.length - 1; t > 0 && sections.length < BREAKOUT_DAYS; t--) {
      sections.push({ date: dates[t], t, results: matchesAt(panel, t) });
    }

    const [members, etfs, indexCloses] = await Promise.all([
      fetchNifty500FromArchive(),
      fetchEtfSymbols(),
      fetchNifty500Closes(
        sections
          .flatMap(({ t }) => [t, t - RS_SHORT_SESSIONS, t - RS_LONG_SESSIONS])
          .map((t) => dates[t])
          .filter(Boolean)
      ),
    ]);
    // Every row keeps its rank and its refined flag; BreakoutsTab applies
    // whichever cut is selected, so switching needs no new request.
    const rank = createRsRanker(
      panel,
      members ?? liquidityRank(panel).slice(0, 500).map((r) => r.symbol),
      indexCloses
    );

    // Both lookups de-dupe internally, so a symbol appearing in several
    // day-sections is only fetched once.
    const allSymbols = sections.flatMap((s) => s.results.map((r) => r.symbol));
    const [wmaMap, debutMap] = await Promise.all([
      fetchWma30Batch(allSymbols, { concurrency: WMA_CONCURRENCY }),
      fetchDebutBatch(allSymbols, { concurrency: WMA_CONCURRENCY }),
    ]);

    for (const section of sections) {
      const { t } = section;
      const traded = mostTraded(panel, t, etfs);
      section.results = section.results.map(({ i, ...row }) => {
        const pos = position(panel, i, t);
        return withDebut(
          {
            ...row,
            ...rank(row.symbol, t),
            fromHigh: r2(pos.fromHigh),
            vs50: r2(pos.vs50),
            refined: passesRefined({ changePercent: row.changePercent, ...pos }, traded.has(row.symbol)),
            wma30: r2(wmaMap.get(row.symbol)),
          },
          debutMap.get(row.symbol)
        );
      });
    }

    return Response.json({
      ...panelMeta(panel), // asOf, and a note while the price history is still filling
      sections: sections.map(({ date, results }) => ({ date, results })),
      rsBenchmark: members ? "NIFTY 500" : "500 most traded stocks (NSE's NIFTY 500 list was unreachable)",
      criteria: {
        deliveryAvgDays: DELIVERY_AVG_DAYS,
        changePctMin: CHANGE_PCT_MIN,
        volumeRatioMin: VOLUME_RATIO_MIN,
        refined: REFINED,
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
  return serveCached(request, { name: "breakouts-refined", vary: [], cacheable: () => true, fresh: true }, compute);
}
