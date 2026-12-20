// Single source of truth for where you can go in Panel. The tab bar, the
// ⌘K command bar and the "g + key" shortcuts all read from here, so a new
// tab only has to be added once.

import { CADENCES, viewLabel } from "@/lib/screens";

// `key` is the second key of the "g then key" shortcut (g h → Home).
export const TABS = [
  { id: "home", label: "Home", key: "h" },
  { id: "watchlist", label: "Watchlist", key: "w" },
  { id: "holdings", label: "Holdings", key: "p", keywords: "portfolio positions" },
  { id: "journal", label: "Journal", key: "j", keywords: "trades log" },
  { id: "ideas", label: "Ideas", key: "i", keywords: "notes notebook thoughts learning review refine" },
  { id: "analysis", label: "Analysis", key: "a", keywords: "daily view studies plan" },
  { id: "market", label: "Market", key: "m", keywords: "indices movers" },
  { id: "fii", label: "FII / DII", key: "f", keywords: "institutions foreign fpi flows dii mutual funds bulk block deals" },
  { id: "delivery", label: "Delivery", key: "d", keywords: "accumulation" },
  { id: "trading", label: "Trading Suggestions", key: "t", keywords: "connors setups fno" },
  { id: "screeners", label: "Screeners", key: "s", keywords: "scans" },
  { id: "sectors", label: "Sectors", key: "e", keywords: "themes industry" },
  { id: "data", label: "Stock Data", key: "x", keywords: "import export master" },
];

export function tabHref(id) {
  return id === "home" ? "/" : `/?tab=${encodeURIComponent(id)}`;
}

// Screens inside a tab that the command bar can jump straight to.
// `store` is the usePersistentState key the screen keeps its sub-view in.
export const SUB_VIEWS = [
  { tab: "holdings", view: "closed", label: "Closed holdings (sales & why)", group: "Holdings", keywords: "sold exits realised sell reasons trade log" },
  { tab: "holdings", view: "analytics", label: "Portfolio analytics", group: "Holdings", keywords: "risk allocation beta drawdown performance stops" },
  { tab: "holdings", view: "sizing", label: "Position sizing calculator", group: "Holdings", keywords: "how many shares risk stop money management" },
  { tab: "market", view: "breadth", label: "Market breadth", group: "Market", keywords: "advance decline 200 dma participation" },
  { tab: "market", view: "rotation", label: "Sector rotation (RRG)", group: "Market", keywords: "relative rotation graph themes leading lagging" },
  // Every screener, grouped under the Daily / Weekly / Monthly tab it lives in.
  ...CADENCES.flatMap((c) =>
    c.views.map((id) => ({
      tab: "screeners",
      view: id,
      cadence: c.id,
      label: viewLabel(id),
      group: `Screeners · ${c.label}`,
      ...(id === "scorecard" ? { keywords: "track record win rate" } : id === "custom" ? { keywords: "custom builder conditions" } : {}),
    }))
  ),
  { tab: "fii", view: "flows", label: "FII / DII flows", group: "FII / DII", keywords: "cash net buying derivatives positioning long short" },
  { tab: "fii", view: "sectors", label: "Sectors FPIs bought & sold", group: "FII / DII", keywords: "nsdl fortnightly sector flows" },
  { tab: "fii", view: "stocks", label: "Stocks FIIs bought & sold", group: "FII / DII", keywords: "bulk block deals institutions" },
  { tab: "delivery", view: "sectors", label: "Delivery · Sectors", group: "Delivery" },
  { tab: "delivery", view: "themes", label: "Delivery · Themes", group: "Delivery" },
  { tab: "delivery", view: "top-weekly", label: "Delivery · Top 20 Weekly", group: "Delivery" },
  { tab: "delivery", view: "top-monthly", label: "Delivery · Top 20 Monthly", group: "Delivery" },
];

// Fired on window when the command bar asks an already-open screen to
// switch its sub-view (a mounted screen won't re-read sessionStorage).
export const VIEW_EVENT = "panel:navigate-view";
export const PALETTE_EVENT = "panel:open-palette";

const FILTER_PREFIX = "panel:filters:"; // matches lib/usePersistentState.js

/** Pre-select a sub-view so it's showing when the tab mounts. */
export function presetSubView(sv) {
  try {
    const set = (k, v) => window.sessionStorage.setItem(FILTER_PREFIX + k, JSON.stringify(v));
    if (sv.tab === "screeners") {
      if (sv.cadence) {
        set("screeners.cadence", sv.cadence);
        let views = {};
        try {
          views = JSON.parse(window.sessionStorage.getItem(FILTER_PREFIX + "screeners.viewByCadence")) ?? {};
        } catch {
          /* ignore a bad stored value */
        }
        set("screeners.viewByCadence", { ...views, [sv.cadence]: sv.view });
      }
    } else if (sv.tab === "holdings") {
      set("holdings.section", sv.view);
    } else if (sv.tab === "market") {
      set("market.view", sv.view);
    } else if (sv.tab === "fii") {
      set("fii.view", sv.view);
    } else if (sv.tab === "delivery") {
      set("delivery.view", sv.view);
    }
  } catch {
    /* storage blocked — the tab still opens, on its default view */
  }
  window.dispatchEvent(new CustomEvent(VIEW_EVENT, { detail: sv }));
}
