// Definitions for the Chartink-style screens, shared between
// app/api/screeners/route.js and the UI so the label and the plain-English
// description of each filter live in exactly one place.
//
// `conditions` is the literal filter, written out for the "How this works"
// note — worth keeping verbatim so it can be checked against the original
// Chartink screener without reading the implementation.

export const SCREENS = {
  "ipo-base": {
    label: "IPO base",
    description:
      "Recent listings breaking out of the range set on listing day — this week's close crossing above the listing-day high (or open, or IPO price) after last week's close was below it.",
    conditions: [
      "Listed on the exchange within the last 15 months, daily volume above 5,000 shares",
      "Judged on WEEKLY closes: this week's close so far vs last week's close",
      "Breakout above listing-day high: this week's close is above the high of the first trading session, and last week's close was at or below it",
      "Crossing listing-day open: this week's close is above the listing-day open (debut price), last week's was at or below it, and it is still under the listing-day high",
      "Crossing IPO price: the same weekly test against the issue price (NSE Past Issues; top of the band where no final price is published)",
      "Shown by default: those three. The filter also offers stocks within 5% below the listing-day high or IPO price (Approaching) and ones that crossed in an earlier week (Holding above)",
      "Cautions (⚠, shown but not filtered): this week's volume under 1.4× the base average; the stock already traded above the listing-day high earlier, so the base's real top is higher; 3 weeks or less since listing",
      "Prices are split/bonus-adjusted; a ⚠ also marks rows where the IPO price may not be on the same basis",
    ],
  },
  "pocket-pivot": {
    label: "Pocket pivot",
    description:
      "Morales & Kacher's early-entry signal: an up day whose volume out-prints every down day of the last 10 sessions, near the 10 DMA, inside an uptrend.",
    conditions: [
      "Close above the previous session's close",
      "Today's volume beats the highest volume of any DOWN day (close below the prior close) in the previous 10 sessions — and there must be at least one down day to beat",
      "Not extended: close no more than 5% above the 10-day SMA",
      "Close above both the 50 DMA and the 200 DMA",
      "Liquidity floors: close ≥ ₹20, market cap ≥ ₹100 Cr, 10-week average weekly volume above 100,000, 50-day average volume × close above ₹50 lakh",
      "Type: 50-DMA bounce or 10-DMA continuation when the day's low (or the prior close) came within 1.5% of that MA; otherwise Inside base",
      "Grade A = no warnings. Grade B = at least one of: close in the lower half of the day's range, 50 DMA declining, wedging (3+ low-volume up days into the signal), a run-up of more than 25% in the prior 20 sessions, or a rebound of more than 15% off the 10-session low",
      "Stop = the pivot day's low; Risk = distance from the close to that stop",
    ],
  },
  "monthly-breakout": {
    label: "Monthly breakout",
    description:
      "Stocks closing above a monthly high that has capped them for at least a year — the end of a long base, with the overhead supply gone.",
    conditions: [
      "Base high: the highest monthly high across every completed month (up to 10 years of data)",
      "That high was set at least 12 months before the breakout month — a base that took real time to build",
      "Price pulled back at least 15% from it during the base (a real base) and no more than 70% (not a broken stock)",
      "Breaking out: the latest daily CLOSE is above the base high this month, after last month closed at or below it",
      "Confirmed: last month CLOSED above the base high for the first time, and price is still above it",
      "Not extended: no more than 15% above the base high",
      "Liquidity: close ≥ ₹20 and average daily turnover ≥ ₹2 Cr",
      "Shown with each: base length in months, depth, breakout-month volume vs the 12-month average (projected for a month in progress) and whether it's an all-time high in the data",
      "A monthly close back below the base high voids the breakout",
    ],
  },
  shakeout: {
    label: "Shakeout",
    description:
      "Stocks that just flushed the weak hands — broke a level everyone was watching, then quickly closed back above it — and are still coiled near that level for the next move.",
    conditions: [
      "Uptrend: close above a rising (or flat) 200 DMA",
      "Level: the base low (lowest low of the prior 60 sessions, set at least 5 sessions before the break and untouched since) or the 50 DMA (for stocks that closed above it on 15 of the prior 20 sessions)",
      "Shakeout: within the last 15 sessions the day's low broke that level by 0.5%–10% — deeper than 10% is treated as a breakdown",
      "Reclaim: a close back above the level within 3 sessions (the same session counts)",
      "Holding: no close below the level since the reclaim and no lower low than the shakeout low",
      "Still loaded: close no more than 15% above the level and no more than 5% above the base high (pivot); base no deeper than 35%",
      "Undercut — watch for reclaim: broke the level in the last 3 sessions and hasn't closed back above yet. Not a shakeout until it does",
      "Evidence, scored out of 7 (hover or click a row): panic volume on the break (≥1.5× avg), volume on the reclaim (≥1.2×), reclaim close in the top 40% of the range, reclaim within 1 session, delivery % higher on the reclaim than on the break and above its 30-session average, volume below 0.8× avg since the reclaim, close within 10% of the pivot",
      "Grade A = 5+ of 7, B = 3–4, C = under 3. Stop = the shakeout low",
      "Liquidity: close ≥ ₹20 and average daily turnover ≥ ₹2 Cr",
    ],
  },
  "gap-up": {
    label: "Gap up",
    description: "Gapped up and held the gap all day.",
    conditions: [
      "Open more than 3% above the previous close",
      "Day's low stayed above the previous close (gap never filled)",
      "Closed above the open",
      "Close above ₹100",
      "Close above the 150 DMA",
    ],
  },
  "volume-expansion": {
    label: "Volume expansion",
    description: "Volume returns after three quiet days, in an uptrend.",
    conditions: [
      "Volume fell on each of the last three sessions",
      "Today's volume is higher than yesterday's",
      "Today's volume is above the 30-day average volume",
      "Close above the 21 EMA",
      "Close above the 150 DMA",
    ],
  },
  "stage-2": {
    label: "Stage 2",
    description:
      "Stocks in — or just entering — Stage 2 of the four-stage model, with the entry points Weinstein and Wyckoff each prescribe.",
    conditions: [
      "Weekly close above a RISING 30-week moving average (Weinstein's Stage 2 definition)",
      "A prior basing range of at least 5 weeks, whose high is the breakout level",
      "A daily close above that base resistance — the Stage 2 breakout / Wyckoff Sign of Strength",
      "Reports every entry the two methods give: Wyckoff Spring, the breakout itself, Wyckoff Last Point of Support, and Weinstein's pullback to the rising MA",
      "Prev. stage, Stage changes and Invalid at come from the week-by-week stage since the breakout: the stage before it, every week it slipped into another stage and came back, and the weekly close that would end Stage 2 now",
      "Scanned across a ~500-stock universe — the NIFTY 500 where NSE's constituent endpoint responds, otherwise the top 500 by turnover (the note below says which was used)",
    ],
  },
  "ma-reclaim": {
    label: "30WMA reclaim",
    description: "Price dipped below the 30-week moving average and closed back above it.",
    conditions: [
      "Daily: yesterday CLOSED below the 30-week MA and today CLOSED back above it",
      "Weekly: this week TRADED below the 30-week MA but CLOSED the week above it",
      "The Type column says which condition put each stock on the list — or Both",
      "The 30-week MA is the average of the last 30 completed weekly closes, matching the 30WMA column used elsewhere in the app (not a 150-day SMA approximation)",
      "Scanned across the same ~500-stock universe as Stage 2",
    ],
  },
  wyckoff: {
    label: "Wyckoff",
    description:
      "Stocks currently showing a Wyckoff Aggressive (Spring/Shakeout) or Conservative (Last Point of Support) entry inside a Stage-2 base, with a 6-month backtested win probability for each style.",
    conditions: [
      "Same base/breakout detection as Stage 2, restricted to the two Wyckoff-labelled entries: Spring/Shakeout (Phase C) and Last Point of Support",
      "Only entries dated within the last ~40 trading days are shown — an old spring from a base that resolved long ago isn't a current opportunity",
      "Each entry is dated to the session that CONFIRMED it — for a Spring, the close back above the undercut support, not the day the low was made",
      "The headline is the most recent qualifying entry, and Phase shows where the stock is in Wyckoff's schedule now (C → D → E markup) with the session it got there",
      "The probability banner is a 6-month backtest of both entry styles across the same wide universe: win = price reaches +5% before -4% within 20 trading days of the signal (see the Wyckoff tab for the exact rule)",
      "Scanned across the same ~500-stock universe as Stage 2",
    ],
  },
  weinstein: {
    label: "Weinstein",
    description: "Stocks that recently transitioned into any of Weinstein's four stages — Basing, Advancing, Topping, or Declining.",
    conditions: [
      "Stage judged weekly: close vs. a 30-week MA, and whether that MA is rising, flat, or falling",
      "\"Entering\" means the stage changed within roughly the last 5 weeks — older, settled stages aren't shown",
      "Click a row for the stage journey: the previous stage, any dips of 3 weeks or less out of this stage and back (a re-entry), and the weekly close that would invalidate it",
      "Runs on weekly bars only, so it doesn't need a second daily-history fetch on top of Stage 2's",
      "Scanned across the same ~500-stock universe as Stage 2",
    ],
  },
  "trendline-breakout": {
    label: "Trendline breakout",
    description:
      "Weekly breakouts above a long falling trendline, out of a base, with price back at or above the 30-week MA — the spike, downtrend, shakeout and breakout shape.",
    conditions: [
      "Peak: the highest weekly high of the last ~2 years, at least 20 weeks before the breakout",
      "Trendline: the steepest falling line from that peak that stays on or above every later weekly swing high, touched at least 3 times (peak included, a swing high within 4% under the line counts)",
      "Breakout: the FIRST weekly close more than 2% above the line, within the last 10 weeks. No earlier close may have cleared the line by that much",
      "Volume: the breakout week or the week after traded at least 1.5× the average of the 20 weeks before it",
      "Base: peak-to-base-low decline of 25–75%, with the base low set before the breakout and not broken since",
      "30-week MA: close no more than 3% under it, and the MA rising — or still falling but by no more than 4% over 4 weeks and less steeply than the 4 weeks before (flattening, as it usually is at the breakout and retest)",
      "Stage: Fresh breakout (breakout this week or last), Retest (back within 5% of the trendline or the 30-week MA), Follow-through (moving away). Extended = more than 20% above the trendline level at the breakout — shown, but past the easy part of the move",
      "Score out of 100: trendline touches (20), breakout volume (20), shakeout below support then reclaimed within 4 weeks (15), recent breakout ≤4 weeks (15), prior spike of 40%+ into the peak (10), 30-week MA already rising (10), decline of 30–60% (10)",
      "Stop = the base low; a weekly close under it ends the setup",
      "The current week's candle is provisional until Friday's close",
      "Scanned across the same ~500-stock NSE universe as Stage 2",
    ],
  },
  "base-breakout": {
    label: "Base breakout",
    description:
      "Weekly close out of a long sideways base on heavy volume, with the 30-week MA flat or rising — an older, higher high still overhead.",
    conditions: [
      "Base: the longest stretch of 20–80 weeks before the breakout whose depth (ceiling to lowest low) stays within 40%",
      "Ceiling: the highest weekly CLOSE in the base, so a stray wick doesn't move it. It must have been tested at least twice — a weekly high within 4% under it, at least 3 weeks apart",
      "Breakout: this week's (or last week's) close is above the ceiling and the week before closed below it; no weekly close back under it since",
      "Volume: the breakout week at least 1.5× the average of the 20 weeks before it",
      "30-week MA: close above it, and the MA flat or rising (down no more than 1% over 4 weeks)",
      "Overhead: price still at least 3% under the highest high of the last 3 years — when it isn't, the stock belongs to the ATH breakout tab instead",
      "Not extended: no more than 20% above the ceiling",
      "Stop = the base low. RS is vs the NIFTY 500 over 52 weeks, same as Personal learning (shown, not filtered)",
      "The current week's candle is provisional until Friday's close",
      "Scanned across the same ~500-stock universe as Stage 2",
    ],
  },
  "ath-breakout": {
    label: "ATH breakout",
    description:
      "Weekly close above a multi-year high that has stood for at least six months, on twice the usual volume, with a rising 30-week MA.",
    conditions: [
      "Old high: the highest weekly HIGH of the last 156 weeks (3 years; needs at least 2 years of history). With less than 3 years of data it is the high of the stock's whole history",
      "That high was set at least 26 weeks before the breakout — a level the market sold into for months",
      "Breakout: this week's (or last week's) close is above the old high and the week before closed at or below it; no weekly close back under it since",
      "Volume: the breakout week at least 2× the average of the 20 weeks before it",
      "30-week MA: close above it and the MA rising",
      "Not extended: no more than 20% above the old high",
      "Stop = the higher of the 30-week MA and 8% under the old high",
      "The current week's candle is provisional until Friday's close",
      "Scanned across the same ~500-stock universe as Stage 2",
    ],
  },
  "breakout-retest": {
    label: "Breakout retest",
    description:
      "A base or ATH breakout from 6–40 weeks ago that ran 20%+ and has now pulled back into the old breakout level or the rising 30-week MA on lighter volume.",
    conditions: [
      "Breakout: the most recent week, 6–40 weeks ago, that met the Base breakout or ATH breakout rules on that week (volume and MA included). Its level is the one being retested",
      "Run-up: the high after the breakout is at least 20% above that level",
      "Pullback: at least 15% off that high, with the pullback low made in the last 3 weeks",
      "Zone: the pullback low within 5% above the breakout level or the 30-week MA",
      "Level held: no weekly close more than 5% under the breakout level since the breakout",
      "30-week MA rising, and this week's close no more than 2% under it and no more than 8% above the higher of the level and the MA",
      "Status: Triggered = a green week closing in the top half of its range and above last week's high. Bouncing = green, top half, not yet above last week's high. In zone = sitting on support",
      "PB vol = average pullback volume ÷ average run-up volume — under 1 means sellers are drying up (shown, not filtered)",
      "Stop = the lower of the pullback low and 5% under the level",
      "Scanned across the same ~500-stock universe as Stage 2",
    ],
  },
  "follow-through": {
    label: "Breakout follow-through",
    description:
      "A high-volume weekly close above the recent high, confirmed when one of the next 2 candles closes above the breakout candle's high (Entry 1), with a later dip back to that high that holds (Entry 2).",
    conditions: [
      "Breakout candle: a green week closing above the highest high of the 20 weeks before it, on volume at least 1.5× the 20-week average",
      "Follow-through: one of the next 2 weekly candles CLOSES above the breakout candle's high (its wick high). That close is Entry 1",
      "Retest: a later week's low comes back to within 2% above the breakout candle's high (or under it) and the week still closes above it. That is Entry 2",
      "Status: Retest · Entry 2 = a retest in the last 3 weeks. Follow-through · Entry 1 = confirmed in the last 4 weeks and not retested yet",
      "Held: no weekly close more than 3% under the breakout candle's high since the follow-through; a deeper close voids it",
      "Breakout within the last 12 weeks, and the close no more than 20% above the breakout candle's high",
      "Stop = the breakout candle's low. RS vs the NIFTY 500 over 52 weeks is shown, not filtered",
      "The current week's candle is provisional until Friday's close",
      "Scanned across the same ~500-stock universe as Stage 2",
    ],
  },
  "range-reversal": {
    label: "Range reversal",
    description:
      "A bounce off the floor of a multi-year sideways range, confirmed on both charts: a strong high-volume month off support, and a weekly close back above the 30-week MA.",
    conditions: [
      "MONTHLY — Range: the longest stretch of 24–60 months (before the last 3) that is 25–65% deep, top to bottom. Support = its lowest low, resistance = its highest high",
      "MONTHLY — A real range: support touched at least twice (a monthly low within 8% of it) and resistance at least twice (a monthly high within 8% under it), touches 3+ months apart",
      "MONTHLY — Back at the floor: the lowest low of the last 3 months is within 8% above support, or under it by no more than 12% (a Spring). No monthly close above resistance in that time",
      "MONTHLY — Reversal: this month (or last month, if price is still holding it) is a green candle closing in the top 40% of its range, at least 10% off that low, on volume at least 1.3× the 12-month average (a month in progress is projected to 21 sessions)",
      "MONTHLY — Room left: the close is still in the lower 60% of the range",
      "WEEKLY — The swing low of the last 8 weeks is in the same support zone, and the close is at least 12% off it",
      "WEEKLY — Close above the 30-week MA after at least one weekly close under it in the last 8 weeks (a fresh reclaim; the MA may still be falling)",
      "WEEKLY — One of the last 4 weeks traded at least 2× its 20-week average volume",
      "Status: Spring = the low undercut support before reversing; Support bounce = it held. Stop = 2% under the lower of the monthly and weekly lows",
      "Targets shown: the range midpoint and the range top. RS vs the NIFTY 500 over 52 weeks is shown, not filtered",
      "The current week's and month's candles are provisional until they close",
      "Scanned across the same ~500-stock universe as Stage 2",
    ],
  },
  "personal-learning": {
    label: "Personal learning",
    description: "Weekly RSI above 50, above the 30-week MA, outperforming the NIFTY 500 — with any bullish weekly candlestick pattern flagged.",
    conditions: [
      "Weekly RSI(14) above 50 (Wilder's standard RSI)",
      "Weekly close above the 30-week simple moving average",
      "Relative Strength vs the NIFTY 500 above its 0 line: (stock ÷ its close 52 weeks ago) ÷ (NIFTY 500 ÷ its close 52 weeks ago) − 1 > 0. A stock that crossed 0 from below in the last 8 weeks is tagged as a fresh crossover",
      "Bullish candlestick pattern on this week's or last week's candle — 17 patterns: Hammer, Inverted Hammer, Dragonfly Doji, Bullish Belt Hold, Bullish Marubozu, Bullish Engulfing, Piercing Line, Bullish Harami, Bullish Harami Cross, Tweezer Bottom, Bullish Kicker, Morning Star, Morning Doji Star, Three Inside Up, Three Outside Up, Three White Soldiers, Rising Three Methods",
      "Reversal patterns (Hammer, Engulfing, Morning Star…) only count after a pullback into them — the same shape at the top of a run isn't bullish",
      "The current week's candle is provisional until Friday's close and is marked \"forming\"",
      "Use the Pattern filter to require a pattern or show every stock meeting the other three conditions",
      "Scanned across the same ~500-stock universe as Stage 2",
    ],
  },
  "gap-down-reversal": {
    label: "Gap-down reversal",
    description: "Opened sharply lower, then reversed hard on volume.",
    conditions: [
      "Open more than 3% below the previous close",
      "Closed at least 5% above its own open",
      "Volume above the 30-day average",
    ],
  },
};

// The confluence view isn't a filter of its own — it's the overlap of the
// six screens above, so it's ordered last and handled separately in the
// API. Kept here so the sub-nav can render it alongside the rest.
export const CONFLUENCE_SCREEN = "confluence";

export const CONFLUENCE_DEF = {
  label: "Confluence",
  description: "Stocks that showed up in at least two of the six screens on the same day.",
  conditions: [
    "Runs all six screens over the same trading day",
    "Keeps only the stocks matching two or more of them",
    "Sorted by how many screens each stock hit",
    "Slower than a single screen, since it runs all six",
  ],
};

export const SCREEN_ORDER = [
  "stage-2",
  "wyckoff",
  "weinstein",
  "trendline-breakout",
  "base-breakout",
  "ath-breakout",
  "breakout-retest",
  "follow-through",
  "range-reversal",
  "personal-learning",
  "ipo-base",
  "pocket-pivot",
  "shakeout",
  "monthly-breakout",
  "gap-up",
  "volume-expansion",
  "gap-down-reversal",
  "ma-reclaim",
];

// The Screeners tab's front row. Everything else in SCREEN_ORDER still
// runs (Confluence, the Delivery tab's membership column) but was under
// Screeners → Archive. Kept for the scorecard's "main" flag.
export const MAIN_SCREEN_IDS = ["base-breakout", "ath-breakout", "breakout-retest", "follow-through", "range-reversal", "trendline-breakout", "monthly-breakout", "personal-learning", "ipo-base", "pocket-pivot", "shakeout"];
export const ARCHIVE_SCREEN_IDS = SCREEN_ORDER.filter((id) => !MAIN_SCREEN_IDS.includes(id));

// The Screeners tab is grouped by how often each view needs checking:
// Daily (signals on daily candles), Weekly (judged on weekly closes) and
// Monthly (judged on monthly closes). Ids are either a SCREENS key, the
// confluence view, or one of the standalone tabs (picks, custom, scorecard,
// breakouts, wma, lookback) that ScreenersScreen renders itself.
export const CADENCES = [
  {
    id: "daily",
    label: "Daily",
    views: [
      "pocket-pivot",
      "shakeout",
      "picks",
      "stage-2",
      "wyckoff",
      "gap-up",
      "volume-expansion",
      "gap-down-reversal",
      "ma-reclaim",
      CONFLUENCE_SCREEN,
      "breakouts",
      "lookback",
      "custom",
      "scorecard",
    ],
  },
  {
    id: "weekly",
    label: "Weekly",
    views: [
      "follow-through",
      "base-breakout",
      "ath-breakout",
      "breakout-retest",
      "trendline-breakout",
      "personal-learning",
      "ipo-base",
      "weinstein",
      "wma",
    ],
  },
  {
    id: "monthly",
    label: "Monthly",
    views: ["monthly-breakout", "range-reversal"],
  },
];

// Display names for the standalone views that aren't in SCREENS.
const STANDALONE_LABELS = {
  picks: "Odds-ranked picks",
  custom: "Build your own",
  scorecard: "Scorecard",
  breakouts: "Breakouts",
  wma: "30WMA watch",
  lookback: "Lookback (10d)",
};

export function viewLabel(id) {
  if (SCREENS[id]) return SCREENS[id].label;
  if (id === CONFLUENCE_SCREEN) return CONFLUENCE_DEF.label;
  return STANDALONE_LABELS[id] ?? id;
}

/** The cadence a view lives under, or null for an unknown id. */
export function cadenceOf(id) {
  return CADENCES.find((c) => c.views.includes(id))?.id ?? null;
}

// Everything shown in the Screeners sub-nav that is powered by the
// /api/screeners route.
export const ALL_SCREEN_IDS = [...SCREEN_ORDER, CONFLUENCE_SCREEN];
