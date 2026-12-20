"use client";

import BreakoutsTab from "@/components/BreakoutsTab";
import WmaScreenTab from "@/components/WmaScreenTab";
import ScreenerTab from "@/components/ScreenerTab";
import LookbackTab from "@/components/LookbackTab";
import PicksScreenerTab from "@/components/PicksScreenerTab";
import ScorecardTab from "@/components/ScorecardTab";
import CustomScreenerTab from "@/components/CustomScreenerTab";
import { SubNav } from "@/components/ui/Chrome";
import { useEffect } from "react";
import { usePersistentState } from "@/lib/usePersistentState";
import { VIEW_EVENT } from "@/lib/navigation";
import { CADENCES, ARCHIVE_SCREEN_IDS, viewLabel, cadenceOf } from "@/lib/screens";

// Three tabs, grouped by how often each screener needs checking:
// Daily, Weekly and Monthly (see CADENCES in lib/screens.js).
const CADENCE_TABS = CADENCES.map((c) => ({ id: c.id, label: c.label }));
const VIEWS_BY_CADENCE = Object.fromEntries(
  CADENCES.map((c) => [c.id, c.views.map((id) => ({ id, label: viewLabel(id) }))])
);

function View({ view, onAddToWatchlist, watchlistSymbols, onOpenDetail }) {
  if (view === "breakouts") return <BreakoutsTab onAddToWatchlist={onAddToWatchlist} watchlistSymbols={watchlistSymbols} />;
  if (view === "wma") return <WmaScreenTab />;
  if (view === "lookback") return <LookbackTab onAddToWatchlist={onAddToWatchlist} watchlistSymbols={watchlistSymbols} />;
  if (view === "scorecard") return <ScorecardTab />;
  if (view === "custom") return <CustomScreenerTab onAddToWatchlist={onAddToWatchlist} watchlistSymbols={watchlistSymbols} />;
  if (view === "picks") return <PicksScreenerTab onAddToWatchlist={onAddToWatchlist} watchlistSymbols={watchlistSymbols} />;
  return (
    <ScreenerTab
      key={view}
      screen={view}
      // The screens that used to live under Archive keep their original
      // column set (no Turnover column).
      archived={ARCHIVE_SCREEN_IDS.includes(view)}
      onAddToWatchlist={onAddToWatchlist}
      watchlistSymbols={watchlistSymbols}
      onOpenDetail={onOpenDetail}
    />
  );
}

export default function ScreenersScreen({ onAddToWatchlist, watchlistSymbols, onOpenDetail }) {
  const [storedCadence, setCadence] = usePersistentState("screeners.cadence", "daily");
  const [storedViews, setStoredViews] = usePersistentState("screeners.viewByCadence", {});
  // Ids saved before the reshuffle may no longer exist — fall back to the
  // first view of the cadence.
  const cadence = VIEWS_BY_CADENCE[storedCadence] ? storedCadence : "daily";
  const items = VIEWS_BY_CADENCE[cadence];
  const saved = storedViews?.[cadence];
  const view = items.some((v) => v.id === saved) ? saved : items[0].id;
  const setView = (id) => setStoredViews((prev) => ({ ...(prev ?? {}), [cadence]: id }));
  const props = { onAddToWatchlist, watchlistSymbols, onOpenDetail };

  // ⌘K "jump to screener" while this tab is already open.
  useEffect(() => {
    function onView(e) {
      const sv = e.detail;
      if (sv?.tab !== "screeners") return;
      const c = sv.cadence ?? cadenceOf(sv.view);
      if (!c) return;
      setCadence(c);
      setStoredViews((prev) => ({ ...(prev ?? {}), [c]: sv.view }));
    }
    window.addEventListener(VIEW_EVENT, onView);
    return () => window.removeEventListener(VIEW_EVENT, onView);
  }, [setCadence, setStoredViews]);

  return (
    <div>
      <div className="mb-3 overflow-x-auto">
        <SubNav items={CADENCE_TABS} active={cadence} onChange={setCadence} />
      </div>
      <div className="mb-4 overflow-x-auto">
        <SubNav items={items} active={view} onChange={setView} />
      </div>
      <View key={view} view={view} {...props} />
    </div>
  );
}
