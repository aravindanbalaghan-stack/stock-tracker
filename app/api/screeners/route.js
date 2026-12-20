import { serveCached } from "@/lib/precompute";
import { isTradingToday } from "@/lib/marketCalendar";
import { getRecentBhavcopies, getBhavcopyNear } from "@/lib/nseBhavcopy";
import { getMarketCapsCr } from "@/lib/marketCap";
import {
  sma,
  ema,
  toWeeklyBars,
  fetchDailyOHLCVBatch,
  symbolSeries,
} from "@/lib/screenerIndicators";
import { SCREENS } from "@/lib/screens";
import { fetchDebutBatch, withDebut } from "@/lib/debut";
import {
  analyzeStage2,
  mightBeStage2,
  classifyStageTransition,
  stageJourney,
  journeyFlatFields,
  WEINSTEIN_STAGE_INFO,
} from "@/lib/stageAnalysis";
import { analyzeReclaim, mightReclaim } from "@/lib/reclaim";
import {
  fetchLiveSnapshot,
  buildLiveDay,
  sessionProgress,
  marketIsOpen,
  istToday,
} from "@/lib/nseLive";
import { resolveWideUniverse } from "@/lib/nifty500";
import { fetchIndexOHLCV, fetchWeeklyOHLCVBatch, fetchMonthlyOHLCVBatch } from "@/lib/screenerIndicators";
import { analyzeMonthlyBreakout, buildMonthly, MB } from "@/lib/monthlyBreakout";
import { recordScreenSnapshot, getOccurrenceHistory } from "@/lib/screenerMembership";
import { analyzePersonalLearning, dedupeWeekly, PL } from "@/lib/personalLearning";
import { pocketPivotStage1, pocketPivotStage2 } from "@/lib/pocketPivot";
import { analyzeIpoBase, IPO_STATUS } from "@/lib/ipoBase";
import { getIssuePrices } from "@/lib/ipoIssuePrices";
import { shakeoutPrefilter, analyzeShakeout } from "@/lib/shakeout";
import { analyzeTrendlineBreakout, TLB, TLB_STAGE_INFO } from "@/lib/trendlineBreakout";
import { CS, CS_STATUS_INFO, CHART_SETUP_SCREENS, prepareSeries, analyzeChartSetup } from "@/lib/chartSetups";
import { RR, RR_STATUS_INFO, analyzeWeeklyReversal, analyzeRangeReversal } from "@/lib/rangeReversal";

export const dynamic = "force-dynamic";
// Each screen fetches ~31 bhavcopy files (cached per-day for a week) and
// then Yahoo history for its shortlist. The bhavcopy half dominates on a
// cold cache.
export const maxDuration = 60;

// 31 days covers every short-window condition in these screens AND the
// "vs 30-day average volume" column that all of them display.
const BHAV_WINDOW = 31;
// How far back the "as of" date picker may go, in TRADING days — roughly a
// calendar month. The bhavcopy window is fetched this much wider so a
// historical run still gets its full 31-day lookback behind the chosen date.
const MAX_ASOF_TRADING_DAYS = 23;

// The confluence screen isn't a filter of its own — it's the overlap of the
// other six, so it lives outside SCREENS and is handled separately in GET.
export const CONFLUENCE_SCREEN = "confluence";
// Deliberately the ORIGINAL six, not every screen. Confluence was specified
// as "any 2 of these 6", so newer screens (30WMA reclaim) are not folded in
// automatically — that would quietly change what a "2 of 6" match means and
// make past and present results incomparable. Add "ma-reclaim" here if you
// do want it counted.
const CONFLUENCE_MEMBERS = ["stage-2", "ipo-base", "pocket-pivot", "gap-up", "volume-expansion", "gap-down-reversal"];

// Ceiling on how many symbols get Yahoo history fetched after the cheap
// bhavcopy filters run. The filters normally narrow the ~2000-stock
// universe to well under this; the cap only bites on unusual days, and
// when it does the response says so rather than silently truncating.
const SHORTLIST_CAP = 250;
const YAHOO_CONCURRENCY = 8;

// Market cap is only looked up for the Pocket Pivot final shortlist —
// NSE's quote endpoint is rate-limited and can't be run across a wide
// list. See the note in the response payload.

// Stage 2 scans a ~500-stock universe (the NIFTY 500 where NSE's endpoint
// is reachable, otherwise the top 500 by turnover — see lib/nifty500.js).
// It can't be pre-filtered from the 31-day bhavcopy window the other
// screens use, because the stage verdict needs a 30-week MA. Instead it
// narrows in two passes: cheap WEEKLY bars for all ~500, then full daily
// history only for the ones that might qualify.
const STAGE_WEEKLY_CONCURRENCY = 12;
const STAGE_DAILY_CONCURRENCY = 10;
// The daily pass is the expensive half, so it's capped independently of
// SHORTLIST_CAP. In practice the weekly pre-filter lands well under this.
const STAGE_DAILY_CAP = 220;

// Wyckoff tab: how recent an Aggressive/Conservative entry has to be to
// still count as a current opportunity. Calendar days rather than trading
// days (simpler, and the difference — a few days at this horizon — doesn't
// change which stocks qualify).
const WYCKOFF_RECENT_MS = 60 * 24 * 60 * 60 * 1000; // ~60 calendar days

// --- Shared per-symbol figures shown as columns on every screen ----------
function baseRow(symbol, series) {
  const today = series[series.length - 1];
  const priorVolumes = series.slice(0, -1).map((d) => d.volume).filter((v) => v > 0);
  const avgVolume30 = priorVolumes.length > 0 ? priorVolumes.reduce((a, b) => a + b, 0) / priorVolumes.length : null;
  const changePercent =
    today.prevClose && today.close ? ((today.close - today.prevClose) / today.prevClose) * 100 : null;

  // Where the stock stands against its own opening price for the session.
  // Note this is the LAST PUBLISHED session's open vs. that session's
  // close — bhavcopy is an end-of-day file, so during market hours this
  // reflects the previous completed session rather than a live intraday
  // position. The column header says "at close" for that reason.
  const vsOpenPct =
    today.open && today.close ? ((today.close - today.open) / today.open) * 100 : null;

  return {
    symbol,
    open: today.open,
    close: today.close,
    vsOpenPct: vsOpenPct != null ? Math.round(vsOpenPct * 100) / 100 : null,
    changePercent: changePercent != null ? Math.round(changePercent * 100) / 100 : null,
    deliveryPct: today.deliveryPct,
    volume: today.volume,
    // Traded value for the session (close × volume), ₹ Cr.
    turnoverCr: today.close && today.volume ? Math.round(((today.close * today.volume) / 1e7) * 100) / 100 : null,
    avgVolume30: avgVolume30 != null ? Math.round(avgVolume30) : null,
    volumeRatio: avgVolume30 && avgVolume30 > 0 ? Math.round((today.volume / avgVolume30) * 100) / 100 : null,
    wma30: null, // filled in during Yahoo enrichment below
  };
}

// 30-week moving average of weekly closes, from the same Yahoo history
// already fetched for the screen's long-horizon indicators — so the 30WMA
// column costs no extra requests.
function wma30From(weeklyBars) {
  const completed = weeklyBars.slice(0, -1); // drop the in-progress week
  if (completed.length < 30) return null;
  const closes = completed.slice(-30).map((w) => w.c);
  return closes.reduce((a, b) => a + b, 0) / 30;
}

/**
 * Runs one screen against a prepared bhavcopy window.
 *
 * Split out of GET so the confluence screen can call it repeatedly, and so
 * the "as of" date feature works by simply handing in a window that ends
 * on the chosen date rather than today.
 *
 * `days` must be oldest-first and end on the as-of date. `asOfCutoff` is
 * the epoch second at end-of-day for that date; Yahoo history is truncated
 * to it so a historical run can't see bars that hadn't happened yet.
 */
async function runScreen({ screen, days, universe, asOfCutoff, isLive = false, recordMembership = false }) {
    const latest = days[days.length - 1];
    let candidates = [];
    let extraNotes = [];
    let listedAfterDate = null;
    let stageUniverseSource = null;
    let stageWeeklyScanned = null;
    let stagePlausible = null;
    // Pocket Pivot stage-1 figures, carried into the Yahoo pass.
    const ppStage1 = new Map();

    // ---------------- Cheap bhavcopy-only filters ----------------
    if (screen === "ipo-base") {
      // "Listed within the last 15 months" is established in two steps:
      // a single bhavcopy snapshot from ~15 months ago tells us which
      // symbols already existed then (one file instead of ~300), and the
      // Yahoo enrichment below confirms each survivor's actual first
      // trading day.
      const cutoff = new Date(`${latest.date}T00:00:00Z`);
      cutoff.setMonth(cutoff.getMonth() - 15);
      listedAfterDate = cutoff.toISOString().slice(0, 10);

      const oldDay = await getBhavcopyNear(cutoff);
      if (!oldDay) {
        return Response.json(
          {
            error:
              "NSE's archive didn't return a bhavcopy from around 15 months ago, which this screen needs to tell new listings apart from long-listed stocks. Try again shortly.",
          },
          { status: 503 }
        );
      }
      extraNotes.push(`Compared against the bhavcopy from ${oldDay.date}.`);

      candidates = universe.filter(({ symbol, series }) => {
        const today = series[series.length - 1];
        return today.volume > 5000 && !oldDay.bySymbol.has(symbol);
      });
    }

    if (screen === "pocket-pivot") {
      // Rules 1–3 (up day, volume signature, not extended from the 10 DMA)
      // need only the bhavcopy window — see lib/pocketPivot.js.
      candidates = universe.filter(({ symbol, series }) => {
        const sig = pocketPivotStage1(series);
        if (!sig) return false;
        ppStage1.set(symbol, sig);
        return true;
      });
    }

    if (screen === "shakeout") {
      // Cheap pass: a fresh 10-session low in the last 15 sessions that
      // price has since climbed back above (or is still within 10% of).
      // The real base / 50-DMA test needs 200+ sessions — Yahoo, below.
      candidates = universe.filter(({ series }) => shakeoutPrefilter(series));
    }

    if (screen === "gap-up") {
      candidates = universe.filter(({ series }) => {
        const t = series[series.length - 1];
        if (t.open == null || t.low == null || t.prevClose == null || t.close == null) return false;
        return (
          t.open > t.prevClose * 1.03 &&
          t.low > t.prevClose &&
          t.close > t.open &&
          t.close > 100
        );
      });
    }

    if (screen === "volume-expansion") {
      candidates = universe.filter(({ series }) => {
        if (series.length < 6) return false;
        const today = series[series.length - 1];
        const prior = series.slice(0, -1).reverse(); // [0] = 1 day ago
        const [d1, d2, d3, d4] = prior;
        if (!d1 || !d2 || !d3 || !d4) return false;

        // Three consecutive days of shrinking volume, then today expands.
        if (!(d1.volume < d2.volume && d2.volume < d3.volume && d3.volume < d4.volume)) return false;
        if (!(today.volume > d1.volume)) return false;

        // Above the 30-day average volume (bhavcopy window covers this).
        const priorVolumes = series.slice(0, -1).map((d) => d.volume).filter((v) => v > 0);
        const avgVol30 = sma(priorVolumes, Math.min(30, priorVolumes.length));
        if (avgVol30 == null || today.volume <= avgVol30) return false;

        return true;
      });
    }

    if (screen === "stage-2" || screen === "wyckoff") {
      // Pass 1 — resolve the ~500-stock universe, then run a cheap weekly
      // pre-filter over it to find which stocks are plausibly above a
      // rising 30-week MA. Weekly bars are ~1/5 the payload of daily, so
      // this is what makes a 500-stock scan affordable at all.
      const resolved = await resolveWideUniverse(universe);
      stageUniverseSource = resolved.source;
      const bySymbol = new Map(universe.map((u) => [u.symbol, u]));
      const inUniverse = resolved.symbols.map((s) => bySymbol.get(s)).filter(Boolean);

      const weekly = await fetchWeeklyOHLCVBatch(
        inUniverse.map((u) => u.symbol),
        { concurrency: STAGE_WEEKLY_CONCURRENCY }
      );

      const plausible = inUniverse.filter(({ symbol }) => {
        const bars = weekly.get(symbol);
        return mightBeStage2(bars ? bars.filter((b) => b.t <= asOfCutoff) : null);
      });
      stageWeeklyScanned = inUniverse.length;
      stagePlausible = plausible.length;

      // Pass 2 (below, via the shared Yahoo enrichment) gets full daily
      // history for these only.
      candidates = plausible.slice(0, STAGE_DAILY_CAP);

      extraNotes.push(
        `${resolved.sourceLabel} Of those, ${plausible.length} passed a weekly pre-filter and were checked in full against daily data.`
      );
      if (plausible.length > STAGE_DAILY_CAP) {
        extraNotes.push(
          `Capped at ${STAGE_DAILY_CAP} full daily checks; the most liquid were kept.`
        );
      }
    }

    if (screen === "ma-reclaim") {
      // Same two-pass approach as Stage 2: a 30-week MA can't be derived
      // from the 31-day bhavcopy window, so this resolves the wide
      // universe, runs a cheap weekly pre-filter, then fetches daily
      // history only for stocks trading near their MA.
      const resolved = await resolveWideUniverse(universe);
      stageUniverseSource = resolved.source;
      const bySymbol = new Map(universe.map((u) => [u.symbol, u]));
      const inUniverse = resolved.symbols.map((s) => bySymbol.get(s)).filter(Boolean);

      const weekly = await fetchWeeklyOHLCVBatch(
        inUniverse.map((u) => u.symbol),
        { concurrency: STAGE_WEEKLY_CONCURRENCY }
      );

      const plausible = inUniverse.filter(({ symbol }) => {
        const bars = weekly.get(symbol);
        return mightReclaim(bars ? bars.filter((b) => b.t <= asOfCutoff) : null);
      });
      stageWeeklyScanned = inUniverse.length;
      stagePlausible = plausible.length;
      candidates = plausible.slice(0, STAGE_DAILY_CAP);

      extraNotes.push(
        `${resolved.sourceLabel} Of those, ${plausible.length} were trading near their 30-week MA and were checked in full against daily data.`
      );
    }

    if (screen === "gap-down-reversal") {
      candidates = universe.filter(({ series }) => {
        const today = series[series.length - 1];
        if (today.open == null || today.prevClose == null || today.close == null) return false;
        if (!(today.open < today.prevClose * 0.97)) return false;
        if (!(today.close > today.open * 1.05)) return false;

        const priorVolumes = series.slice(0, -1).map((d) => d.volume).filter((v) => v > 0);
        const avgVol30 = sma(priorVolumes, Math.min(30, priorVolumes.length));
        return avgVol30 != null && today.volume > avgVol30;
      });
    }

    // ---------------- Yahoo enrichment ----------------
    const truncated = candidates.length > SHORTLIST_CAP;
    // Sort by turnover before capping so that if the cap does bite, it
    // keeps the most liquid names rather than an arbitrary slice.
    const shortlist = [...candidates]
      .sort((a, b) => {
        const at = a.series[a.series.length - 1];
        const bt = b.series[b.series.length - 1];
        return bt.volume * (bt.close ?? 0) - at.volume * (at.close ?? 0);
      })
      .slice(0, SHORTLIST_CAP);

    const historyRaw = await fetchDailyOHLCVBatch(
      shortlist.map((c) => c.symbol),
      { concurrency: screen === "stage-2" || screen === "wyckoff" ? STAGE_DAILY_CONCURRENCY : YAHOO_CONCURRENCY }
    );

    // Truncate every fetched series to the as-of date. Without this, a
    // historical run would compute its 150/200 DMA, 52-week extremes and
    // Stage 2 verdict from bars that hadn't printed yet on that date —
    // lookahead bias that would make past results look better than they
    // were. Yahoo is always fetched to the present and sliced here rather
    // than fetched per-date, so the cache stays shared across dates.
    const history = new Map();
    for (const [sym, hist] of historyRaw) {
      if (!hist?.bars) {
        history.set(sym, hist);
        continue;
      }
      history.set(sym, { ...hist, bars: hist.bars.filter((b) => b.t <= asOfCutoff) });
    }

    // Weinstein required a Stage 2 stock to be OUTPERFORMING the market,
    // not just rising, so the relative-strength column needs the index.
    let benchmarkBars = null;
    if (screen === "stage-2") {
      const nifty = await fetchIndexOHLCV("^NSEI").catch(() => null);
      benchmarkBars = nifty?.bars ? nifty.bars.filter((b) => b.t <= asOfCutoff) : null;
    }

    // IPO issue prices (NSE Past Issues, cached in KV) — one lookup for the
    // whole shortlist.
    let issuePrices = null;
    if (screen === "ipo-base" && shortlist.length > 0) {
      const got = await getIssuePrices();
      issuePrices = got.prices;
      if (got.status === "unavailable") {
        extraNotes.push(
          "NSE's Past Issues feed couldn't be reached, so IPO prices are missing and Status uses the listing-day high only. Add prices by hand in lib/ipoIssuePrices.js if this persists."
        );
      } else if (got.status === "stale") {
        extraNotes.push("NSE's Past Issues feed didn't respond; IPO prices are from the last successful fetch.");
      }
    }

    let rows = [];
    for (const { symbol, series } of shortlist) {
      const hist = history.get(symbol);
      const row = baseRow(symbol, series);
      const today = series[series.length - 1];

      // Every screen shows a 30WMA column, and most also need long-horizon
      // indicators — both come from this one Yahoo history per symbol.
      let weekly = null;
      let closes = null;
      let volumes = null;
      if (hist?.bars?.length) {
        closes = hist.bars.map((b) => b.c);
        volumes = hist.bars.map((b) => b.v ?? 0);
        weekly = toWeeklyBars(hist.bars);
        const w30 = wma30From(weekly);
        row.wma30 = w30 != null ? Math.round(w30 * 100) / 100 : null;
      }

      // Screens whose remaining conditions need that history. A symbol
      // whose history couldn't be fetched is dropped rather than passed
      // through unchecked — better to under-report than to show a stock
      // that may not actually meet the filter.
      if (screen === "ipo-base") {
        const first = hist?.firstTradeDate;
        if (!first) continue;
        const firstDate = new Date(first * 1000);
        const cutoff = new Date(`${latest.date}T00:00:00Z`);
        cutoff.setMonth(cutoff.getMonth() - 15);
        if (firstDate < cutoff) continue;
        // On a historical run, a stock that listed AFTER the as-of date
        // obviously wasn't listed yet — exclude it.
        if (firstDate.getTime() / 1000 > asOfCutoff) continue;
        row.listedOn = firstDate.toISOString().slice(0, 10);

        const ipo = analyzeIpoBase({
          bars: hist.bars,
          today,
          todayDate: latest.date,
          firstTradeDate: first,
          issue: issuePrices?.get(symbol) ?? null,
        });
        if (!ipo) continue;
        // Stocks below every level (and more than 5% under the listing-day
        // high and IPO price) aren't doing anything this screen looks for.
        if (ipo.ipoStatusRank === IPO_STATUS.BELOW.rank) continue;
        Object.assign(row, ipo);
      }

      if (screen === "pocket-pivot") {
        if (!closes || !weekly) continue;
        // Rule 4 (above the 50 and 200 DMA) plus Type / Grade context.
        const pp = pocketPivotStage2({ series, closes, volumes, stage1: ppStage1.get(symbol) });
        if (!pp) continue;

        // Liquidity floors carried over from the original screen — not part
        // of the pocket pivot definition, but they keep thinly traded names
        // (where a "volume signature" is noise) off the list.
        const weeklyVolSma10 = sma(weekly.map((w) => w.v), 10);
        const avgVol50 = sma(volumes, 50);
        if (weeklyVolSma10 == null || !(weeklyVolSma10 > 100000)) continue;
        if (avgVol50 == null || !(avgVol50 * today.close > 5000000)) continue;

        Object.assign(row, pp);
      }

      if (screen === "shakeout") {
        if (!hist?.bars?.length) continue;
        const sk = analyzeShakeout({ bars: hist.bars, series, todayDate: latest.date });
        if (!sk) continue;
        Object.assign(row, sk);
      }

      if (screen === "stage-2" || screen === "wyckoff") {
        if (!hist?.bars?.length) continue;
        const stage = analyzeStage2(hist.bars, benchmarkBars, { asOfEpoch: asOfCutoff });
        if (!stage) continue; // not in Stage 2, or not enough history to say
        Object.assign(row, stage);
      }

      if (screen === "ma-reclaim") {
        if (!hist?.bars?.length) continue;
        const reclaim = analyzeReclaim(hist.bars);
        if (!reclaim) continue;
        Object.assign(row, reclaim);
      }

      if (screen === "gap-up") {
        if (!closes) continue;
        const sma150 = sma(closes, 150);
        if (sma150 == null || !(today.close > sma150)) continue;
        row.sma150 = Math.round(sma150 * 100) / 100;
      }

      if (screen === "volume-expansion") {
        if (!closes) continue;
        const sma150 = sma(closes, 150);
        const ema21 = ema(closes, 21);
        if (sma150 == null || ema21 == null) continue;
        if (!(today.close > ema21)) continue;
        if (!(today.close > sma150)) continue;
        row.sma150 = Math.round(sma150 * 100) / 100;
        row.ema21 = Math.round(ema21 * 100) / 100;
      }

      rows.push(row);
    }

    // ---------------- Wyckoff: keep only recent Aggressive/Conservative ----
    // Stage 2 keeps every stock still in the trend, however old the base.
    // The Wyckoff tab is narrower on purpose — it's meant to answer "is
    // there a live Spring or LPS entry right now", so a stock whose only
    // Wyckoff entries are from six months ago is dropped, even though it
    // may still show up on Stage 2.
    if (screen === "wyckoff") {
      const nowMs = asOfCutoff * 1000;
      const withEntry = [];
      for (const row of rows) {
        if (!row.entries?.length) continue;
        const qualifying = row.entries.filter(
          (e) =>
            (e.stance === "Aggressive" || e.stance === "Conservative") &&
            nowMs - new Date(`${e.date}T00:00:00Z`).getTime() <= WYCKOFF_RECENT_MS
        );
        if (!qualifying.length) continue;
        // The headline is the MOST RECENT qualifying entry. This used to
        // prefer the Spring whenever one was recent, which meant a stock
        // that had already broken out and printed an LPS kept showing the
        // older Phase C — a phase it had left behind. The full list stays
        // in the expandable entries panel either way.
        const chosen = [...qualifying].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
        const current = row.wyckoffCurrent;
        withEntry.push({
          ...row,
          wyckoffStance: chosen.stance,
          // Where the stock is in Wyckoff's schedule NOW, dated to the
          // session that put it there.
          wyckoffPhase: current?.label ?? (chosen.stance === "Aggressive" ? "Phase C — Spring / Shakeout" : "Phase D — Last Point of Support"),
          wyckoffPhaseSince: current?.since ?? chosen.date,
          wyckoffPhaseSessions: current?.sessionsSince ?? null,
          wyckoffMethod: chosen.method,
          wyckoffRationale: chosen.rationale,
          wyckoffEntryPrice: chosen.price,
          wyckoffEntryDate: chosen.date,
          wyckoffSignalDate: chosen.signalDate ?? null,
          // The structure's live level, not necessarily the headline
          // entry's own stop (a recent spring is superseded once it breaks out).
          wyckoffInvalidation: row.wyckoffActiveInvalidation ?? chosen.invalidation ?? null,
        });
      }
      rows = withEntry;
    }

    // ---------------- Listing debut ----------------
    // Cheap after the first lookup of each symbol — a debut price can
    // never change, so lib/debut.js caches it for 30 days.
    if (rows.length > 0 && screen !== "wyckoff") {
      const debuts = await fetchDebutBatch(rows.map((r) => r.symbol), { concurrency: YAHOO_CONCURRENCY });
      rows = rows.map((r) => withDebut(r, debuts.get(r.symbol)));
    }

    // ---------------- Market cap (Pocket Pivot only) ----------------
    if (screen === "pocket-pivot" && rows.length > 0) {
      const capMap = await getMarketCapsCr(rows.map((r) => r.symbol), { nseLimit: rows.length });
      const caps = rows.map((r) => capMap.get(r.symbol) ?? null);
      rows = rows
        .map((r, i) => ({ ...r, marketCapCr: caps[i] != null ? Math.round(caps[i]) : null }))
        // The filter is "market cap >= ₹100 Cr". A symbol whose market cap
        // couldn't be read is KEPT rather than dropped — NSE's quote
        // endpoint fails often enough from hosted servers that dropping on
        // failure would quietly hide valid results. Those rows show "—"
        // in the column so it's visible which ones weren't verified.
        .filter((r) => r.marketCapCr == null || r.marketCapCr >= 100);
      extraNotes.push(
        "Market cap is read per-symbol from NSE and can fail intermittently; rows showing “—” for it weren't verified against the ₹100 Cr floor."
      );
    }

    if (isLive) {
      const progress = sessionProgress();
      for (const row of rows) {
        row.isLive = true;
        // Delivery % carried forward from the prior session — there is no
        // intraday delivery feed (see lib/nseLive.js).
        row.deliveryIsPreviousSession = true;
        // Volume so far is partial; the projection is for display only and
        // is never used by the filters.
        row.projectedVolume =
          progress > 0.05 && row.volume != null ? Math.round(row.volume / progress) : null;
      }
    }

    if (screen === "pocket-pivot") {
      rows.sort(
        (a, b) => (a.ppGrade < b.ppGrade ? -1 : a.ppGrade > b.ppGrade ? 1 : 0) || (b.volVsDownVol ?? 0) - (a.volVsDownVol ?? 0)
      );
    } else if (screen === "shakeout") {
      rows.sort((a, b) => b.skSort - a.skSort);
    } else if (screen === "ipo-base") {
      rows.sort((a, b) => a.ipoStatusRank - b.ipoStatusRank || (b.vsListingHighPct ?? 0) - (a.vsListingHighPct ?? 0));
    } else {
      rows.sort((a, b) => (b.volumeRatio ?? 0) - (a.volumeRatio ?? 0));
    }

    // Screener-membership bookkeeping — only when this is TODAY's result
    // (recordMembership is false for a historical `date=` lookup), so
    // browsing old dates never overwrites the current snapshot other tabs
    // (Delivery) read from. Awaited rather than fire-and-forget: this route
    // handler may not get a chance to run background work after it returns.
    if (recordMembership) {
      try {
        await recordScreenSnapshot(screen, latest.date, rows.map((r) => r.symbol));
      } catch {
        // Non-fatal — the screen result itself is already built either way.
      }
    }

    // Appearance history (Pocket Pivot only) — how many times, and on
    // which dates, each row has shown up in this screen over the last 30
    // trading days. Placed AFTER recordScreenSnapshot so today's just-
    // written entry is included in the count, not one run behind. See
    // getOccurrenceHistory's own comment for the caveat that this log
    // only covers days since it started being recorded.
    if (screen === "pocket-pivot" && rows.length > 0) {
      const sinceDate = days.length >= 30 ? days[days.length - 30].date : days[0].date;
      try {
        const occurrences = await getOccurrenceHistory("pocket-pivot", rows.map((r) => r.symbol), sinceDate);
        if (occurrences) {
          rows = rows.map((r) => ({
            ...r,
            appearanceCount30d: occurrences[r.symbol]?.count ?? null,
            appearanceDates30d: occurrences[r.symbol]?.dates ?? [],
          }));
        }
      } catch {
        // Non-fatal — rows just don't get the appearance columns.
      }
    }

    return {
      screen,
      label: SCREENS[screen].label,
      description: SCREENS[screen].description,
      asOf: latest.date,
      windowFirstDate: days[0]?.date ?? null,
      universeSize: universe.length,
      matchedBeforeEnrichment: candidates.length,
      resultCount: rows.length,
      truncated,
      shortlistCap: SHORTLIST_CAP,
      listedAfterDate,
      stageUniverseSource,
      stageWeeklyScanned,
      stagePlausible,
      notes: extraNotes,
      rows,
    };
}

/**
 * Prepares the bhavcopy window ending on `asOfDate` (or today when null).
 *
 * Rather than teaching getRecentBhavcopies to walk back from an arbitrary
 * date, this fetches a wider window from today and slices it — the day
 * files are cached per-date for a week, so a historical run mostly reuses
 * data an earlier run already pulled.
 */
async function prepareWindow(asOfDate, { live = false } = {}) {
  const wide = BHAV_WINDOW + MAX_ASOF_TRADING_DAYS;
  const all = await getRecentBhavcopies(wide, wide * 2 + 20);
  if (all.length < 6) return { error: "Not enough trading-day data available from NSE yet" };

  let days = all;
  if (asOfDate) {
    days = all.filter((d) => d.date <= asOfDate);
    if (days.length < 6) {
      return {
        error: `Not enough trading-day data at or before ${asOfDate}. Pick a more recent date.`,
      };
    }
    days = days.slice(-BHAV_WINDOW);
  } else {
    days = all.slice(-BHAV_WINDOW);
  }

  // ---- Live overlay -------------------------------------------------
  // Only ever applied to a "latest session" run. Asking for a past date
  // and a live feed at the same time is contradictory, so live is ignored
  // there rather than silently mixing today's prices into a historical run.
  let liveInfo = null;
  if (live && !asOfDate && !(await isTradingToday())) {
    // Weekend or NSE holiday: there's no session today, so there's nothing
    // live to overlay. Showing Yahoo's quotes as "today" would just copy the
    // previous session's prices onto a holiday date.
    liveInfo = { active: false, reason: "holiday" };
  } else if (live && !asOfDate) {
    const today = istToday();
    const eodHasToday = days[days.length - 1]?.date === today;
    const priorDay = eodHasToday ? days[days.length - 2] : days[days.length - 1];

    // Yahoo fallback is bounded to symbols that traded in the last EOD
    // session, so it can't fan out to one request per listed instrument.
    const fallbackSymbols = priorDay ? [...priorDay.bySymbol.keys()] : [];
    const snapshot = await fetchLiveSnapshot(fallbackSymbols.slice(0, 600));

    if (snapshot) {
      const liveDay = buildLiveDay(snapshot, priorDay, today);
      // Replace today's EOD file if it's already published, otherwise
      // append — either way the live session becomes the latest day.
      days = eodHasToday ? [...days.slice(0, -1), liveDay] : [...days.slice(1), liveDay];
      liveInfo = {
        active: true,
        source: snapshot.source,
        symbolCount: liveDay.bySymbol.size,
        sessionProgressPct: Math.round(sessionProgress() * 100),
        marketOpen: marketIsOpen(),
        feedTimestamp: snapshot.asOfText ?? null,
        replacedPublishedEod: eodHasToday,
      };
    } else {
      liveInfo = { active: false, reason: "unreachable" };
    }
  } else if (live && asOfDate) {
    liveInfo = { active: false, reason: "historical" };
  }

  const latest = days[days.length - 1];

  // End-of-day epoch for the as-of date, used to truncate Yahoo history so
  // a historical run can't see bars that hadn't printed yet. In live mode
  // the cutoff is "now", so today's own bars are included.
  const asOfCutoff = latest.isLive
    ? Math.floor(Date.now() / 1000)
    : Math.floor(new Date(`${latest.date}T23:59:59+05:30`).getTime() / 1000);

  // Per-symbol series for every EQ symbol that traded on the as-of day.
  const universe = [];
  for (const [symbol, row] of latest.bySymbol) {
    if (row.series !== "EQ" || !row.volume || row.close == null) continue;
    universe.push({ symbol, series: symbolSeries(symbol, days) });
  }

  // The most recent published session, so a historical run can show how
  // each match has moved since the chosen date.
  const latestDay = all[all.length - 1];

  return { days, universe, asOfCutoff, actualDate: latest.date, liveInfo, isLive: !!latest.isLive, latestDay };
}

/**
 * Weinstein tab — stocks that recently transitioned into ANY of the four
 * stages, not just Stage 2. This runs on weekly bars alone (see
 * classifyStageTransition), so unlike Stage 2 / Wyckoff it never needs a
 * per-symbol daily-history fetch — a single weekly-bar pass over the wide
 * universe is enough to both classify the stage and date the transition.
 */
async function runWeinsteinScreen({ days, universe, asOfCutoff, isLive, recordMembership = false }) {
  const latest = days[days.length - 1];

  const resolved = await resolveWideUniverse(universe);
  const bySymbol = new Map(universe.map((u) => [u.symbol, u]));
  const inUniverse = resolved.symbols.map((s) => bySymbol.get(s)).filter(Boolean);

  const weekly = await fetchWeeklyOHLCVBatch(
    inUniverse.map((u) => u.symbol),
    { concurrency: STAGE_WEEKLY_CONCURRENCY }
  );

  const rows = [];
  for (const { symbol, series } of inUniverse) {
    const bars = weekly.get(symbol);
    const truncated = bars ? bars.filter((b) => b.t <= asOfCutoff) : null;
    const transition = classifyStageTransition(truncated);
    if (!transition || !transition.isEntering) continue;

    const row = baseRow(symbol, series);
    const info = WEINSTEIN_STAGE_INFO[transition.stage];
    row.weinsteinStage = transition.stage;
    row.weinsteinStageLabel = info.name;
    row.weinsteinTone = info.tone;
    row.weeksInStage = transition.weeksInStage;
    row.entryPrice = transition.transitionPrice;
    // The stage journey — previous stage, any dips out of this stage and
    // back, and the weekly close that would end it.
    const journey = stageJourney(truncated, { asOfEpoch: asOfCutoff });
    row.journey = journey;
    Object.assign(row, journeyFlatFields(journey));
    // Dated to the weekly CLOSE that confirmed the change (the Friday, or
    // the as-of day for a week still in progress), not the Monday the
    // week is keyed on — that Monday is before the stage actually changed.
    row.entryDate = journey?.streak.enteredOn ?? transition.transitionWeekKey;
    row.entryWeekOf = transition.transitionWeekKey;
    row.wma30 = Math.round(transition.ma30 * 100) / 100;
    row.ma30SlopePct = Math.round(transition.slopePct * 100) / 100;
    const trend = transition.rising ? "30-week MA rising" : transition.falling ? "30-week MA falling" : "30-week MA roughly flat";
    row.reason = `Weinstein — ${info.name}. Crossed into this stage on the weekly close of ${row.entryDate}, ${transition.weeksInStage} week${
      transition.weeksInStage === 1 ? "" : "s"
    } ago, ${trend} at ₹${fmt2(transition.ma30)}.`;
    rows.push(row);
  }

  if (isLive) {
    const progress = sessionProgress();
    for (const row of rows) {
      row.isLive = true;
      row.deliveryIsPreviousSession = true;
      row.projectedVolume = progress > 0.05 && row.volume != null ? Math.round(row.volume / progress) : null;
    }
  }

  rows.sort((a, b) => a.weeksInStage - b.weeksInStage || (b.volumeRatio ?? 0) - (a.volumeRatio ?? 0));

  if (recordMembership) {
    try {
      await recordScreenSnapshot("weinstein", latest.date, rows.map((r) => r.symbol));
    } catch {
      // Non-fatal.
    }
  }

  return {
    screen: "weinstein",
    label: SCREENS.weinstein.label,
    description: SCREENS.weinstein.description,
    asOf: latest.date,
    windowFirstDate: days[0]?.date ?? null,
    universeSize: universe.length,
    stageUniverseSource: resolved.source,
    stageWeeklyScanned: inUniverse.length,
    resultCount: rows.length,
    notes: [resolved.sourceLabel],
    rows,
  };
}

/**
 * Trendline breakout tab — weekly breakouts above a long falling trendline
 * out of a base, judged against the 30-week MA (see lib/trendlineBreakout.js).
 * Weekly bars only, from the same cached 2y weekly fetch the Weinstein and
 * Personal learning screens use, so it adds no extra Yahoo traffic when
 * those have run recently.
 */
async function runTrendlineBreakoutScreen({ days, universe, asOfCutoff, isLive, recordMembership = false }) {
  const latest = days[days.length - 1];
  const resolved = await resolveWideUniverse(universe);
  const bySymbol = new Map(universe.map((u) => [u.symbol, u]));
  const inUniverse = resolved.symbols.map((s) => bySymbol.get(s)).filter(Boolean);

  const weekly = await fetchWeeklyOHLCVBatch(
    inUniverse.map((u) => u.symbol),
    { concurrency: STAGE_WEEKLY_CONCURRENCY }
  );

  const rows = [];
  let extendedCount = 0;
  for (const { symbol, series } of inUniverse) {
    const bars = weekly.get(symbol);
    const truncated = bars ? bars.filter((b) => b.t <= asOfCutoff) : null;
    const hit = analyzeTrendlineBreakout(truncated);
    if (!hit) continue;
    if (hit.status === "extended") extendedCount++;

    const row = baseRow(symbol, series);
    const stageKey = hit.status === "extended" ? "extended" : hit.stage;
    const info = TLB_STAGE_INFO[stageKey];
    row.tlbStatus = hit.status;
    row.tlbStage = stageKey;
    row.tlbStageLabel = info.name;
    row.tlbTone = info.tone;
    row.tlbScore = hit.score;
    row.tlb = hit;
    row.wma30 = hit.ma30;
    row.entryPrice = hit.trendlineAtBreakout;
    row.entryDate = hit.breakoutWeekOf;
    row.weeksSinceBreakout = hit.weeksSinceBreakout;
    row.extensionPct = hit.extensionPct;
    const maText = hit.ma30Rising
      ? `30-week MA rising (${hit.ma30SlopePct}% over 4 weeks)`
      : `30-week MA flattening (${hit.ma30SlopePct}% over 4 weeks)`;
    row.reason =
      `Closed above a ${hit.downtrendWeeks}-week falling trendline (${hit.trendlineTouches} touches) in the week of ` +
      `${hit.breakoutWeekOf} on ${hit.breakoutVolRatio}× volume, after a ${hit.drawdownPct}% decline from ₹${fmt2(hit.peakHigh)}` +
      `${hit.shakeout ? `, with a shakeout under ₹${fmt2(hit.supportLevel)} that was reclaimed` : ""}. ${maText}. ` +
      `Stop under the base low ₹${fmt2(hit.baseLow)}.`;
    rows.push(row);
  }

  if (isLive) {
    const progress = sessionProgress();
    for (const row of rows) {
      row.isLive = true;
      row.deliveryIsPreviousSession = true;
      row.projectedVolume = progress > 0.05 && row.volume != null ? Math.round(row.volume / progress) : null;
    }
  }

  // Actionable first (not extended), then by score.
  rows.sort(
    (a, b) =>
      (a.tlbStatus === "extended") - (b.tlbStatus === "extended") ||
      (b.tlbScore ?? 0) - (a.tlbScore ?? 0)
  );

  if (recordMembership) {
    try {
      await recordScreenSnapshot(
        "trendline-breakout",
        latest.date,
        rows.filter((r) => r.tlbStatus !== "extended").map((r) => r.symbol)
      );
    } catch {
      // Non-fatal.
    }
  }

  return {
    screen: "trendline-breakout",
    label: SCREENS["trendline-breakout"].label,
    description: SCREENS["trendline-breakout"].description,
    asOf: latest.date,
    windowFirstDate: days[0]?.date ?? null,
    universeSize: universe.length,
    stageUniverseSource: resolved.source,
    stageWeeklyScanned: inUniverse.length,
    resultCount: rows.length,
    notes: [
      resolved.sourceLabel,
      `${extendedCount} of ${rows.length} are more than ${TLB.maxExtensionPct}% above the breakout level and tagged Extended.`,
    ],
    rows,
  };
}

/**
 * Chart setups — Base breakout, ATH breakout and Breakout retest tabs
 * (lib/chartSetups.js), modelled on the BBOX weekly chart. Weekly bars only.
 * They need a 3-year high, so they fetch 5 years of weekly bars rather than
 * the 2 years the other weekly screens use; the three tabs share that one
 * cached fetch (6 h), and the NIFTY 500 fetch Personal learning already makes.
 */
async function runChartSetupScreen({ screen, days, universe, asOfCutoff, isLive, recordMembership = false }) {
  const latest = days[days.length - 1];
  const resolved = await resolveWideUniverse(universe);
  const bySymbol = new Map(universe.map((u) => [u.symbol, u]));
  const inUniverse = resolved.symbols.map((s) => bySymbol.get(s)).filter(Boolean);

  const [weekly, benchmark] = await Promise.all([
    fetchWeeklyOHLCVBatch(
      inUniverse.map((u) => u.symbol),
      { concurrency: STAGE_WEEKLY_CONCURRENCY, range: CS.fetchRange }
    ),
    fetchIndexOHLCV(PL.benchmark.symbol).catch(() => null),
  ]);
  // RS is shown, not filtered, so a missing benchmark just blanks the column.
  const benchByKey = benchmark?.bars?.length
    ? new Map(toWeeklyBars(benchmark.bars.filter((b) => b.t <= asOfCutoff)).map((w) => [w.key, w.c]))
    : null;

  const rows = [];
  for (const { symbol, series } of inUniverse) {
    const raw = weekly.get(symbol);
    if (!raw?.length) continue;
    const bars = dedupeWeekly(raw.filter((b) => b.t <= asOfCutoff));
    if (bars.length < CS.maWeeks + CS.maSlopeWeeks + 2) continue;
    const hit = analyzeChartSetup(screen, prepareSeries(bars, benchByKey));
    if (!hit) continue;

    const row = baseRow(symbol, series);
    const info = CS_STATUS_INFO[hit.status];
    row.cs = hit;
    row.csStatus = hit.status;
    row.csStatusLabel = info.name;
    row.csTone = info.tone;
    row.csStatusRank = info.rank;
    row.csRs = hit.rs;
    row.wma30 = hit.ma30;
    row.entryPrice = hit.level;
    row.entryDate = hit.breakoutWeekOf;
    row.extensionPct = hit.extensionPct ?? hit.distToLevelPct;
    row.csVolMult = hit.volMult ?? hit.pullbackVolRatio;

    if (screen === "base-breakout") {
      row.reason =
        `Closed above a ${hit.baseWeeks}-week base (ceiling ₹${fmt2(hit.level)}, tested ${hit.touches}×, ${hit.depthPct}% deep) ` +
        `in the week of ${hit.breakoutWeekOf} on ${hit.volMult}× volume. 30-week MA ₹${fmt2(hit.ma30)} (${hit.maSlopePct}% over 4 weeks). ` +
        `Older high ₹${fmt2(hit.overheadHigh)} is ${hit.roomToOverheadPct}% above. Stop under the base low ₹${fmt2(hit.baseLow)}.`;
    } else if (screen === "ath-breakout") {
      row.reason =
        `Closed above the ₹${fmt2(hit.level)} high set in the week of ${hit.levelWeekOf} — ${hit.weeksSinceHigh} weeks old` +
        `${hit.fullHistory ? ", the highest in all the data" : ", the highest in 3 years"} — in the week of ${hit.breakoutWeekOf} ` +
        `on ${hit.volMult}× volume, out of a ${hit.baseDepthPct}% deep base. 30-week MA rising (${hit.maSlopePct}% over 4 weeks).`;
    } else if (screen === "follow-through") {
      row.reason =
        `Broke above the ${CS.followThrough.highLookback}-week high ₹${fmt2(hit.recentHigh)} in the week of ${hit.breakoutWeekOf} on ${hit.volMult}× volume ` +
        `(candle high ₹${fmt2(hit.level)}). ` +
        `${hit.followCandles === 1 ? "The next week" : "Two weeks later"} (${hit.followWeekOf}) closed above that high at ₹${fmt2(hit.followClose)} — follow-through, Entry 1. ` +
        (hit.retestWeekOf
          ? `Retested it in the week of ${hit.retestWeekOf}: low ₹${fmt2(hit.retestLow)}, closed ₹${fmt2(hit.retestClose)} — Entry 2. `
          : "No retest of the breakout high yet. ") +
        `Stop under the breakout candle's low ₹${fmt2(hit.stop)}.`;
    } else {
      row.reason =
        `${hit.breakoutKind === "ath" ? "ATH" : "Base"} breakout through ₹${fmt2(hit.level)} in the week of ${hit.breakoutWeekOf}, ` +
        `ran ${hit.runUpPct}% to ₹${fmt2(hit.peak)}, then pulled back ${hit.pullbackPct}% to ₹${fmt2(hit.pullbackLow)} ` +
        `onto the ${hit.support}${hit.pullbackVolRatio != null ? ` on ${hit.pullbackVolRatio}× the run-up's volume` : ""}. ` +
        `Stop ₹${fmt2(hit.stop)}.`;
    }
    rows.push(row);
  }

  if (isLive) {
    const progress = sessionProgress();
    for (const row of rows) {
      row.isLive = true;
      row.deliveryIsPreviousSession = true;
      row.projectedVolume = progress > 0.05 && row.volume != null ? Math.round(row.volume / progress) : null;
    }
  }

  rows.sort((a, b) => a.csStatusRank - b.csStatusRank || (b.csVolMult ?? 0) - (a.csVolMult ?? 0));
  if (screen === "breakout-retest" || screen === "follow-through") {
    rows.sort((a, b) => a.csStatusRank - b.csStatusRank || Math.abs(a.extensionPct ?? 0) - Math.abs(b.extensionPct ?? 0));
  }

  if (recordMembership) {
    try {
      await recordScreenSnapshot(screen, latest.date, rows.map((r) => r.symbol));
    } catch {
      // Non-fatal.
    }
  }

  const counts = rows.reduce((m, r) => ((m[r.csStatusLabel] = (m[r.csStatusLabel] ?? 0) + 1), m), {});
  return {
    screen,
    label: SCREENS[screen].label,
    description: SCREENS[screen].description,
    asOf: latest.date,
    windowFirstDate: days[0]?.date ?? null,
    universeSize: universe.length,
    stageUniverseSource: resolved.source,
    stageWeeklyScanned: inUniverse.length,
    resultCount: rows.length,
    params: CS,
    notes: [
      resolved.sourceLabel,
      rows.length ? `${Object.entries(counts).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(", ")}.` : "",
      benchByKey ? "" : `Couldn't load ${PL.benchmark.label} from Yahoo, so the RS column is blank.`,
    ].filter(Boolean),
    rows,
  };
}

/**
 * Range reversal tab — a bounce off the floor of a multi-year range,
 * confirmed on the monthly AND weekly chart (lib/rangeReversal.js).
 * Two passes: the weekly checks first on the shared 5-year weekly fetch
 * (same cache as the chart-setup tabs), then 10 years of monthly bars only
 * for the stocks that pass — the month in progress rebuilt from NSE's daily
 * files, as Monthly breakout does.
 */
async function runRangeReversalScreen({ days, universe, asOfCutoff, isLive, recordMembership = false }) {
  const latest = days[days.length - 1];
  const resolved = await resolveWideUniverse(universe);
  const bySymbol = new Map(universe.map((u) => [u.symbol, u]));
  const inUniverse = resolved.symbols.map((s) => bySymbol.get(s)).filter(Boolean);

  const [weekly, benchmark] = await Promise.all([
    fetchWeeklyOHLCVBatch(
      inUniverse.map((u) => u.symbol),
      { concurrency: STAGE_WEEKLY_CONCURRENCY, range: CS.fetchRange }
    ),
    fetchIndexOHLCV(PL.benchmark.symbol).catch(() => null),
  ]);
  const benchByKey = benchmark?.bars?.length
    ? new Map(toWeeklyBars(benchmark.bars.filter((b) => b.t <= asOfCutoff)).map((w) => [w.key, w.c]))
    : null;

  // Pass 1 — weekly only (no support level yet).
  const weeklyPass = [];
  for (const u of inUniverse) {
    const raw = weekly.get(u.symbol);
    if (!raw?.length) continue;
    const bars = dedupeWeekly(raw.filter((b) => b.t <= asOfCutoff));
    if (analyzeWeeklyReversal(bars, null, null)) weeklyPass.push({ ...u, bars });
  }

  // Pass 2 — monthly range + the weekly low checked against its support.
  const monthly = weeklyPass.length
    ? await fetchMonthlyOHLCVBatch(weeklyPass.map((u) => u.symbol), { concurrency: 20 })
    : new Map();
  const rows = [];
  for (const { symbol, series, bars } of weeklyPass) {
    const built = buildMonthly(monthly.get(symbol), series, latest.date);
    if (!built) continue;
    const hit = analyzeRangeReversal({ months: [...built.completed, built.current], weekly: bars, benchByKey });
    if (!hit) continue;

    const row = baseRow(symbol, series);
    const info = RR_STATUS_INFO[hit.status];
    row.cs = hit;
    row.csStatus = hit.status;
    row.csStatusLabel = info.name;
    row.csTone = info.tone;
    row.csStatusRank = info.rank;
    row.csRs = hit.rs;
    row.csVolMult = hit.monthVolRatio;
    row.wma30 = hit.ma30;
    row.entryPrice = hit.support;
    row.entryDate = hit.testMonth;
    row.extensionPct = r2pct(row.close, hit.support);
    row.reason =
      `${hit.rangeMonths}-month range ₹${fmt2(hit.support)}–₹${fmt2(hit.resistance)} (${hit.depthPct}% deep, floor tested ${hit.supportTests}×, ` +
      `top ${hit.resistanceTests}×). ${hit.spring ? `Undercut the floor by ${hit.undercutPct}% to` : "Came back to"} ₹${fmt2(hit.testLow)} in ${hit.testMonth}, ` +
      `then ${hit.reversalInProgress ? "this month is" : `${hit.reversalMonth} was`} up ${hit.monthBounceFromLowPct}% off the low on ${hit.monthVolRatio}× monthly volume. ` +
      `Weekly: back above the 30-week MA ₹${fmt2(hit.ma30)}${hit.weeksSinceReclaim === 0 ? " this week" : ` ${hit.weeksSinceReclaim}w ago`}, ` +
      `${hit.volSpike}× volume spike. Midpoint ₹${fmt2(hit.mid)} (+${hit.upsideToMidPct}%), top +${hit.upsideToTopPct}%. Stop ₹${fmt2(hit.stop)}.`;
    rows.push(row);
  }

  if (isLive) {
    const progress = sessionProgress();
    for (const row of rows) {
      row.isLive = true;
      row.deliveryIsPreviousSession = true;
      row.projectedVolume = progress > 0.05 && row.volume != null ? Math.round(row.volume / progress) : null;
    }
  }
  rows.sort((a, b) => a.csStatusRank - b.csStatusRank || (b.csVolMult ?? 0) - (a.csVolMult ?? 0));

  if (recordMembership) {
    try {
      await recordScreenSnapshot("range-reversal", latest.date, rows.map((r) => r.symbol));
    } catch {
      // Non-fatal.
    }
  }

  return {
    screen: "range-reversal",
    label: SCREENS["range-reversal"].label,
    description: SCREENS["range-reversal"].description,
    asOf: latest.date,
    windowFirstDate: days[0]?.date ?? null,
    universeSize: universe.length,
    stageUniverseSource: resolved.source,
    stageWeeklyScanned: inUniverse.length,
    resultCount: rows.length,
    params: RR,
    notes: [
      resolved.sourceLabel,
      `${weeklyPass.length} passed the weekly checks (12%+ off an 8-week low, fresh 30-week MA reclaim, 2× volume week) and were checked against 10 years of monthly bars; ${rows.length} are bouncing off the floor of a long monthly range.`,
      benchByKey ? "" : `Couldn't load ${PL.benchmark.label} from Yahoo, so the RS column is blank.`,
    ].filter(Boolean),
    rows,
  };
}

function r2pct(a, b) {
  return a && b ? Math.round((a / b - 1) * 10000) / 100 : null;
}

/**
 * Monthly breakout tab — closes above a monthly high that has stood for
 * 12+ months (lib/monthlyBreakout.js). Cheap bhavcopy pre-filter (near the
 * top of its recent range, liquid), then 10 years of monthly bars from
 * Yahoo for the survivors; the month in progress is rebuilt from NSE's
 * daily files so as-of dates and holidays stay exact.
 */
const MONTHLY_SHORTLIST_CAP = 400;
async function runMonthlyBreakoutScreen({ days, universe, isLive, recordMembership = false }) {
  const latest = days[days.length - 1];
  const candidates = universe.filter(({ series }) => {
    const today = series[series.length - 1];
    if (!today?.close || today.close < 20) return false;
    const recent = series.slice(-20);
    const turnover = recent.reduce((a, d) => a + (d.close ?? 0) * (d.volume ?? 0), 0) / Math.max(1, recent.length);
    if (turnover / 1e7 < 2) return false; // ₹2 Cr/day
    const maxHigh = Math.max(...series.map((d) => d.high ?? d.close ?? 0));
    return today.close >= maxHigh * 0.85;
  });
  const shortlist = [...candidates]
    .sort((a, b) => {
      const at = a.series[a.series.length - 1];
      const bt = b.series[b.series.length - 1];
      return bt.volume * bt.close - at.volume * at.close;
    })
    .slice(0, MONTHLY_SHORTLIST_CAP);

  const monthly = await fetchMonthlyOHLCVBatch(shortlist.map((c) => c.symbol), { concurrency: 20 });
  const rows = [];
  for (const { symbol, series } of shortlist) {
    const hit = analyzeMonthlyBreakout(buildMonthly(monthly.get(symbol), series, latest.date));
    if (!hit) continue;
    const row = baseRow(symbol, series);
    Object.assign(row, hit);
    row.entryPrice = hit.mbBaseHigh;
    row.entryDate = hit.mbBreakoutMonth;
    rows.push(row);
  }
  if (isLive) for (const row of rows) row.isLive = true;
  rows.sort((a, b) => a.mbStatusRank - b.mbStatusRank || b.mbBaseMonths - a.mbBaseMonths);

  if (recordMembership) {
    try {
      await recordScreenSnapshot("monthly-breakout", latest.date, rows.map((r) => r.symbol));
    } catch {
      // Non-fatal.
    }
  }
  return {
    screen: "monthly-breakout",
    label: SCREENS["monthly-breakout"].label,
    description: SCREENS["monthly-breakout"].description,
    asOf: latest.date,
    windowFirstDate: days[0]?.date ?? null,
    universeSize: universe.length,
    resultCount: rows.length,
    notes: [
      `${candidates.length} liquid stocks within 15% of their 1-month high were checked against 10 years of monthly bars${candidates.length > MONTHLY_SHORTLIST_CAP ? ` (the ${MONTHLY_SHORTLIST_CAP} most liquid)` : ""}.`,
      `Base must be at least ${MB.minBaseMonths} months old and ${MB.minDepthPct}–${MB.maxDepthPct}% deep; breakouts more than ${MB.maxAbovePct}% above the base high are left out.`,
    ],
    rows,
  };
}

/**
 * Personal learning tab — weekly RSI > 50, above the 30-week MA, and
 * Relative Strength vs NIFTY 500 above 0, with bullish weekly candlestick
 * patterns attached (see lib/personalLearning.js). Weekly bars only, from
 * the same cached fetch the Weinstein and Stage 2 screens use.
 */
async function runPersonalLearningScreen({ days, universe, asOfCutoff, isLive, recordMembership = false }) {
  const latest = days[days.length - 1];
  const resolved = await resolveWideUniverse(universe);
  const bySymbol = new Map(universe.map((u) => [u.symbol, u]));
  const inUniverse = resolved.symbols.map((s) => bySymbol.get(s)).filter(Boolean);

  const [weekly, benchmark] = await Promise.all([
    fetchWeeklyOHLCVBatch(
      inUniverse.map((u) => u.symbol),
      { concurrency: STAGE_WEEKLY_CONCURRENCY }
    ),
    fetchIndexOHLCV(PL.benchmark.symbol).catch(() => null),
  ]);
  // No silent fallback to NIFTY 50: an RS figure against a different
  // index would quietly change which stocks pass. Better to say so.
  if (!benchmark?.bars?.length) {
    throw new Error(`Couldn't load ${PL.benchmark.label} history from Yahoo for Relative Strength — try again shortly`);
  }
  const benchByKey = new Map(
    toWeeklyBars(benchmark.bars.filter((b) => b.t <= asOfCutoff)).map((w) => [w.key, w.c])
  );

  const rows = [];
  let withPattern = 0;
  for (const { symbol, series } of inUniverse) {
    const bars = weekly.get(symbol);
    const truncated = bars ? bars.filter((b) => b.t <= asOfCutoff) : null;
    const a = analyzePersonalLearning(truncated, benchByKey, { asOfEpoch: asOfCutoff });
    if (!a || !a.passes) continue;
    if (a.patternCount) withPattern++;

    const row = baseRow(symbol, series);
    Object.assign(row, {
      rsiWeekly: a.rsiWeekly,
      wma30: a.wma30,
      pctAboveWma: a.pctAboveWma,
      rsWeekly: a.rsWeekly,
      rsCrossedWeeksAgo: a.rsCrossedWeeksAgo,
      freshRsCross: a.rsCrossedWeeksAgo != null,
      patterns: a.patterns,
      patternCount: a.patternCount,
      hasPattern: a.patternCount > 0,
      weekInProgress: a.weekInProgress,
    });
    const rsTxt =
      a.rsCrossedWeeksAgo != null
        ? `RS crossed above 0 ${a.rsCrossedWeeksAgo === 0 ? "this week" : `${a.rsCrossedWeeksAgo} week${a.rsCrossedWeeksAgo === 1 ? "" : "s"} ago`}`
        : `RS ${a.rsWeekly > 0 ? "+" : ""}${a.rsWeekly}`;
    row.reason = `Weekly RSI ${a.rsiWeekly}, ${a.pctAboveWma}% above the 30-week MA (₹${a.wma30}), ${rsTxt}${
      a.patternCount ? `; ${a.patterns.map((p) => `${p.name} (${p.when.toLowerCase()})`).join(", ")}` : "; no bullish pattern this week or last"
    }.`;
    rows.push(row);
  }

  if (isLive) {
    const progress = sessionProgress();
    for (const row of rows) {
      row.isLive = true;
      row.deliveryIsPreviousSession = true;
      row.projectedVolume = progress > 0.05 && row.volume != null ? Math.round(row.volume / progress) : null;
    }
  }

  rows.sort(
    (a, b) =>
      Number(b.hasPattern) - Number(a.hasPattern) ||
      Number(b.freshRsCross) - Number(a.freshRsCross) ||
      (b.rsWeekly ?? 0) - (a.rsWeekly ?? 0)
  );

  if (recordMembership) {
    try {
      await recordScreenSnapshot("personal-learning", latest.date, rows.filter((r) => r.hasPattern).map((r) => r.symbol));
    } catch {
      // Non-fatal.
    }
  }

  return {
    screen: "personal-learning",
    label: SCREENS["personal-learning"].label,
    description: SCREENS["personal-learning"].description,
    asOf: latest.date,
    windowFirstDate: days[0]?.date ?? null,
    universeSize: universe.length,
    stageUniverseSource: resolved.source,
    stageWeeklyScanned: inUniverse.length,
    resultCount: rows.length,
    withPatternCount: withPattern,
    params: PL,
    notes: [resolved.sourceLabel],
    rows,
  };
}

function fmt2(n) {
  return n == null ? "—" : Math.round(n * 100) / 100;
}

async function compute(request) {
  const { searchParams } = new URL(request.url);
  const screen = searchParams.get("screen");
  const dateParam = searchParams.get("date");
  const wantLive = searchParams.get("live") === "1" || searchParams.get("live") === "true";

  const isConfluence = screen === CONFLUENCE_SCREEN;
  if (!screen || (!SCREENS[screen] && !isConfluence)) {
    return Response.json(
      { error: `Unknown screen. Expected one of: ${[...Object.keys(SCREENS), CONFLUENCE_SCREEN].join(", ")}` },
      { status: 400 }
    );
  }

  // Only accept a plain YYYY-MM-DD, and never a future date.
  let asOfDate = null;
  if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    asOfDate = dateParam > today ? today : dateParam;
  }

  try {
    const prepared = await prepareWindow(asOfDate, { live: wantLive });
    if (prepared.error) return Response.json({ error: prepared.error }, { status: 503 });
    const { days, universe, asOfCutoff, actualDate, liveInfo, isLive, latestDay } = prepared;

    // On a past-date run, attach today's close and the move since that
    // date to every row — what happened next is the point of looking back.
    const withSince = (result) => {
      if (!asOfDate || !latestDay || latestDay.date <= actualDate || !result?.rows) return result;
      return {
        ...result,
        sinceLatestDate: latestDay.date,
        rows: result.rows.map((r) => {
          const now = latestDay.bySymbol.get(r.symbol)?.close ?? null;
          return {
            ...r,
            closeNow: now,
            sincePct: now && r.close ? Math.round((now / r.close - 1) * 10000) / 100 : null,
          };
        }),
      };
    };

    // The as-of date the caller asked for may not be a trading day; report
    // the session actually used so the UI can say so.
    const requestedDate = asOfDate;
    const dateAdjusted = !!asOfDate && asOfDate !== actualDate;

    // Only record membership when this reflects TODAY's screen state, not
    // a historical `date=` lookup someone is browsing.
    const recordMembership = !dateParam;

    if (screen === "personal-learning") {
      const result = await runPersonalLearningScreen({ days, universe, asOfCutoff, isLive, recordMembership });
      return Response.json({ ...result, requestedDate, dateAdjusted, live: liveInfo, isLive });
    }

    if (screen === "weinstein") {
      const result = await runWeinsteinScreen({ days, universe, asOfCutoff, isLive, recordMembership });
      return Response.json({ ...result, requestedDate, dateAdjusted, live: liveInfo, isLive });
    }

    if (screen === "monthly-breakout") {
      const result = withSince(await runMonthlyBreakoutScreen({ days, universe, isLive, recordMembership }));
      return Response.json({ ...result, requestedDate, dateAdjusted, live: liveInfo, isLive });
    }

    if (screen === "trendline-breakout") {
      const result = withSince(await runTrendlineBreakoutScreen({ days, universe, asOfCutoff, isLive, recordMembership }));
      return Response.json({ ...result, requestedDate, dateAdjusted, live: liveInfo, isLive });
    }

    if (screen === "range-reversal") {
      const result = withSince(await runRangeReversalScreen({ days, universe, asOfCutoff, isLive, recordMembership }));
      return Response.json({ ...result, requestedDate, dateAdjusted, live: liveInfo, isLive });
    }

    if (CHART_SETUP_SCREENS.includes(screen)) {
      const result = withSince(await runChartSetupScreen({ screen, days, universe, asOfCutoff, isLive, recordMembership }));
      return Response.json({ ...result, requestedDate, dateAdjusted, live: liveInfo, isLive });
    }

    if (!isConfluence) {
      const result = withSince(await runScreen({ screen, days, universe, asOfCutoff, isLive, recordMembership }));
      return Response.json({ ...result, requestedDate, dateAdjusted, live: liveInfo, isLive });
    }

    // ---------------- Confluence ----------------
    // Runs every screen over the same prepared window and keeps the
    // symbols that show up in at least two. Sequential rather than
    // parallel on purpose: the screens share a Yahoo history cache, so
    // running them one after another lets later screens reuse what
    // earlier ones already fetched instead of racing for the same symbols.
    const perScreen = {};
    const hits = new Map(); // symbol -> { row, screens[] }

    for (const id of CONFLUENCE_MEMBERS) {
      let result;
      try {
        result = await runScreen({ screen: id, days, universe, asOfCutoff, isLive, recordMembership });
      } catch {
        perScreen[id] = { label: SCREENS[id].label, count: null, failed: true };
        continue;
      }
      perScreen[id] = { label: SCREENS[id].label, count: result.rows.length, failed: false };

      for (const row of result.rows) {
        const existing = hits.get(row.symbol);
        if (existing) {
          existing.screens.push(id);
          // Keep whichever row carries the most enrichment, so the
          // confluence table isn't missing columns one screen didn't fill.
          existing.row = { ...row, ...existing.row };
        } else {
          hits.set(row.symbol, { row, screens: [id] });
        }
      }
    }

    const rows = [...hits.values()]
      .filter((h) => h.screens.length >= 2)
      .map((h) => ({
        ...h.row,
        matchedScreens: h.screens,
        matchedScreenLabels: h.screens.map((s) => SCREENS[s].label),
        matchCount: h.screens.length,
      }))
      .sort((a, b) => b.matchCount - a.matchCount || (b.volumeRatio ?? 0) - (a.volumeRatio ?? 0));

    const failed = Object.entries(perScreen)
      .filter(([, v]) => v.failed)
      .map(([k]) => SCREENS[k].label);

    return Response.json({
      screen: CONFLUENCE_SCREEN,
      label: "Confluence",
      description: "Stocks appearing in at least two of the six screens on the same day.",
      asOf: actualDate,
      requestedDate,
      dateAdjusted,
      live: liveInfo,
      isLive,
      universeSize: universe.length,
      resultCount: rows.length,
      perScreen,
      notes: failed.length
        ? [`These screens failed to run and are not represented: ${failed.join(", ")}.`]
        : [],
      rows,
    });
  } catch (err) {
    return Response.json(
      { error: "Failed to run this screen", detail: String(err?.message || err) },
      { status: 502 }
    );
  }
}

// Latest-session requests are served from the daily precompute cache
// (lib/precompute.js); past dates and live views compute as before.
export async function GET(request) {
  return serveCached(
    request,
    { name: "screeners", vary: ["screen"], cacheable: (sp) => !!sp.get("screen") && !sp.get("date") && !["1", "true"].includes(sp.get("live")) },
    compute
  );
}
