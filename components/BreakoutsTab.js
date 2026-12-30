"use client";

import { useMemo, useState, useEffect } from "react";
import { useSortableRows, compareForSortMulti } from "@/lib/useSortableRows";
import SortableTh from "@/components/SortableTh";
import WatchlistAddButton from "@/components/WatchlistAddButton";
import InfoNote from "@/components/InfoNote";
import { ScreenHeader, ErrorState, LoadingState } from "@/components/ui/Chrome";
import { DebutHeaderCells, DebutCells } from "@/components/DebutCells";
import SymbolLink from "@/components/SymbolLink";
import { fmt, fmtVolume } from "@/lib/format";
import TableFrame from "@/components/ui/TableFrame";
import { usePersistentState } from "@/lib/usePersistentState";
import { REFINED } from "@/lib/breakoutRefine";

// Relative strength cut: the lowest rsRank (0–99, see lib/relativeStrength.js)
// each choice lets through. "all" also shows stocks too new to be ranked.
const RS_CUTS = [
  { id: "top10", label: "Top 10%", min: 90 },
  { id: "top20", label: "Top 20%", min: 80 },
  { id: "all", label: "All", min: null },
];

// Refined = the four extra rules in lib/breakoutRefine.js, on top of the
// price, volume and delivery filters every row already passed.
const VIEWS = [
  { id: "refined", label: "Refined" },
  { id: "all", label: "All matches" },
];

function Toggle({ label, options, value, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs" style={{ color: "var(--text-muted)" }}>{label}</span>
      <div className="inline-flex rounded-md border overflow-hidden" style={{ borderColor: "var(--border)" }}>
        {options.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={value === c.id}
            onClick={() => onChange(c.id)}
            className="px-3 py-1.5 text-xs font-medium transition-colors"
            style={{
              background: value === c.id ? "var(--accent)" : "transparent",
              color: value === c.id ? "var(--surface)" : "var(--text-muted)",
            }}
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Signed({ value }) {
  if (value == null) return "—";
  return (
    <span style={{ color: value >= 0 ? "var(--gain)" : "var(--loss)" }}>
      {value >= 0 ? "+" : ""}
      {fmt(value, 1)}%
    </span>
  );
}

// Same IST-anchored "now" reasoning as lib/nseBhavcopy.js — the section
// dates come from NSE's IST trading calendar, so "Today"/"Yesterday" must
// be judged against IST, not the browser's local timezone.
function nowIST() {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
}

function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// "Yesterday" only makes sense relative to actual calendar days — over a
// weekend, Friday's session is "3 days ago" by the calendar even though
// it's the very next trading day, so we don't try to force
// "day before yesterday"-style labels past the first two sections. Every
// other section just gets its plain date, which stays unambiguous.
function sectionLabel(dateStr) {
  const today = nowIST();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (dateStr === ymd(today)) return "Today";
  if (dateStr === ymd(yesterday)) return "Yesterday";

  const d = new Date(`${dateStr}T00:00:00+05:30`);
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
}

function SectionTable({ rows, sort, onSort, onAddToWatchlist, watchlistSymbols, totalSections, hidden, refined }) {
  if (rows.length === 0) {
    return (
      <div className="rounded-[var(--radius)] border py-8 text-center text-sm" style={{ borderColor: "var(--border)", background: "var(--surface)", color: "var(--text-muted)" }}>
        {hidden > 0
          ? `${hidden} stock${hidden === 1 ? "" : "s"} matched this day, but none passed ${refined ? "the refined rules" : "this relative strength cut"}.`
          : "No stocks cleared the price, volume and delivery filters this day."}
      </div>
    );
  }
  return (
    <div className="rounded-[var(--radius)] border overflow-hidden" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
     <TableFrame name="breakouts">
      <table className="w-full border-collapse table-sticky">
        <thead>
          <tr className="text-left border-b" style={{ borderColor: "var(--border)" }}>
            <SortableTh label="Symbol" sortKey="symbol" sort={sort} onSort={onSort} align="left" className="pl-4" />
            <SortableTh label="Close" sortKey="close" sort={sort} onSort={onSort} />
            <SortableTh label="Chg %" sortKey="changePercent" sort={sort} onSort={onSort} />
            <SortableTh label="Deliv. %" sortKey="deliveryPct" sort={sort} onSort={onSort} />
            <SortableTh label="vs 10d avg" sortKey="deliveryRatio" sort={sort} onSort={onSort} title="Delivery % that day ÷ the stock's own average delivery % over the 10 sessions before it" />
            <SortableTh label="From 1Y high" sortKey="fromHigh" sort={sort} onSort={onSort} title="Close against the highest price of the 250 sessions before it. Above 0% = a new 1-year high" />
            <SortableTh label="vs 50-day" sortKey="vs50" sort={sort} onSort={onSort} title="Close against the stock's own 50-day average price" />
            <SortableTh label="RS rank" sortKey="rsRank" sort={sort} onSort={onSort} title="Share of NIFTY 500 stocks this one beat on 1-month and 3-month return, weighted equally. 80+ = top 20%, 90+ = top 10%" />
            <SortableTh label="1M vs N500" sortKey="rs1m" sort={sort} onSort={onSort} title="1-month return minus the NIFTY 500's" />
            <SortableTh label="3M vs N500" sortKey="rs3m" sort={sort} onSort={onSort} title="3-month return minus the NIFTY 500's" />
            <SortableTh label="30WMA" sortKey="wma30" sort={sort} onSort={onSort} />
            <SortableTh label="Volume" sortKey="volume" sort={sort} onSort={onSort} />
            <SortableTh label="vs Avg Vol" sortKey="volumeRatio" sort={sort} onSort={onSort} />
            <DebutHeaderCells sort={sort} onSort={onSort} />
            <th className="py-2 pl-2 pr-4"></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const up = (r.changePercent ?? 0) >= 0;
            const repeated = (r.occurrences ?? 1) > 1;
            return (
              <tr
                key={r.symbol}
                className="border-b last:border-b-0"
                style={{
                  borderColor: "var(--border)",
                  background: repeated ? "var(--tier-mid-dim)" : "transparent",
                }}
              >
                <td className="py-2.5 pl-4 pr-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs w-5" style={{ color: "var(--accent)" }}>{i + 1}</span>
                    <SymbolLink symbol={r.symbol} className="text-sm" />
                    {repeated && (
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded border font-mono"
                        style={{ borderColor: "var(--tier-mid)", color: "var(--tier-mid)" }}
                        title={`Cleared the breakout filters on ${r.occurrences} of the last ${totalSections} trading days shown`}
                      >
                        ×{r.occurrences}
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-2.5 px-2 text-right font-mono text-sm" style={{ color: "var(--text)" }}>₹{fmt(r.close)}</td>
                <td className="py-2.5 px-2 text-right font-mono text-sm" style={{ color: up ? "var(--gain)" : "var(--loss)" }}>
                  {r.changePercent == null ? "—" : `${up ? "+" : ""}${fmt(r.changePercent)}%`}
                </td>
                <td className="py-2.5 px-2 text-right font-mono text-sm" style={{ color: "var(--gain)" }}>{fmt(r.deliveryPct)}%</td>
                <td className="py-2.5 px-2 text-right font-mono text-xs" style={{ color: "var(--accent)" }} title={r.avgDelivery10 == null ? undefined : `10-day average: ${fmt(r.avgDelivery10)}%`}>
                  {r.deliveryRatio == null ? "—" : `${r.deliveryRatio.toFixed(2)}×`}
                </td>
                <td className="py-2.5 px-2 text-right font-mono text-xs"><Signed value={r.fromHigh} /></td>
                <td className="py-2.5 px-2 text-right font-mono text-xs"><Signed value={r.vs50} /></td>
                <td className="py-2.5 px-2 text-right font-mono text-sm" style={{ color: (r.rsRank ?? 0) >= 90 ? "var(--tier-high)" : "var(--text)" }} title={r.rsRank == null ? "Not ranked — needs 3 months of trading history" : undefined}>
                  {r.rsRank ?? "—"}
                </td>
                <td className="py-2.5 px-2 text-right font-mono text-xs"><Signed value={r.rs1m} /></td>
                <td className="py-2.5 px-2 text-right font-mono text-xs"><Signed value={r.rs3m} /></td>
                <td className="py-2.5 px-2 text-right font-mono text-xs" style={{ color: "var(--text-muted)" }}>
                  {r.wma30 == null ? "—" : `₹${fmt(r.wma30)}`}
                </td>
                <td className="py-2.5 px-2 text-right font-mono text-xs" style={{ color: "var(--text-muted)" }}>{fmtVolume(r.volume)}</td>
                <td className="py-2.5 px-2 text-right font-mono text-xs" style={{ color: "var(--accent)" }}>
                  {r.volumeRatio ? `${r.volumeRatio.toFixed(1)}×` : "—"}
                </td>
                <DebutCells row={r} />
                <td className="py-2.5 pl-2 pr-4 text-right">
                  <WatchlistAddButton
                    symbol={r.symbol}
                    inWatchlist={watchlistSymbols?.includes(r.symbol)}
                    onAdd={onAddToWatchlist}
                        source={"Breakouts"}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
     </TableFrame>
    </div>
  );
}

export default function BreakoutsTab({ onAddToWatchlist, watchlistSymbols }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [rsCut, setRsCut] = usePersistentState("breakouts.rs", "all");
  const [view, setView] = usePersistentState("breakouts.view", "refined");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/breakouts");
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || "Failed to load breakout screen");
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    }
    load();
    // End-of-day data: no auto-refresh (it changes once a day, after the close).
    return () => {
      cancelled = true;
    };
  }, []);

  // One shared sort state applied to every day's section — all sections
  // share the same columns, so a single "Deliv. % ▼" header click sorting
  // every table the same way is the least surprising behavior.
  const sections = useMemo(() => {
    const min = RS_CUTS.find((c) => c.id === rsCut)?.min ?? null;
    const kept = (data?.sections ?? []).map((s) => {
      const results = s.results.filter((r) => (view !== "refined" || r.refined) && (min == null || (r.rsRank != null && r.rsRank >= min)));
      return { date: s.date, results, hidden: s.results.length - results.length };
    });
    // How many of the sections each stock appears in, after the filters.
    const counts = new Map();
    for (const s of kept) for (const r of s.results) counts.set(r.symbol, (counts.get(r.symbol) ?? 0) + 1);
    return kept.map((s) => ({ ...s, results: s.results.map((r) => ({ ...r, occurrences: counts.get(r.symbol) })) }));
  }, [data, rsCut, view]);
  const allRows = useMemo(() => sections.flatMap((s) => s.results), [sections]);
  const { sort, onSort } = useSortableRows(allRows, "volumeRatio", "desc");

  if (error) {
    return (
      <ErrorState>{error}</ErrorState>
    );
  }

  if (!data) {
    return (
      <LoadingState>
        Pulling NSE data — this can take a moment the first time…
      </LoadingState>
    );
  }

  const refine = data.criteria?.refined ?? REFINED;

  function sortRows(rows) {
    if (!sort.length) return rows;
    return [...rows].sort((a, b) => compareForSortMulti(a, b, sort));
  }

  return (
    <div>
      <ScreenHeader title="Breakouts" meta={`Last ${sections.length} trading days`}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Toggle label="Show" options={VIEWS} value={view} onChange={setView} />
          <Toggle label="Relative strength" options={RS_CUTS} value={rsCut} onChange={setRsCut} />
        </div>
      </ScreenHeader>
      {data.note && <p className="text-xs mb-3" style={{ color: "var(--tier-mid)" }}>{data.note}</p>}
      <p className="text-xs mb-4 flex items-center gap-3" style={{ color: "var(--text-faint)" }}>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: "var(--tier-mid-dim)", border: "1px solid var(--tier-mid)" }} />
          Highlighted rows cleared the breakout filters on more than one of the last {sections.length} trading days shown
        </span>
        <span>· Click a column header to sort · Shift+click to add a tiebreaker column</span>
      </p>

      <div className="space-y-8">
        {sections.map((section) => (
          <div key={section.date}>
            <div className="flex items-baseline gap-2 mb-2">
              <h3 className="text-sm font-medium" style={{ color: "var(--text)" }}>
                {sectionLabel(section.date)}
              </h3>
              <span className="text-xs" style={{ color: "var(--text-faint)" }}>{section.date}</span>
              <span className="text-xs" style={{ color: "var(--text-faint)" }}>· {section.results.length} match{section.results.length === 1 ? "" : "es"}{section.hidden > 0 ? ` · ${section.hidden} more hidden by the filters above` : ""}</span>
            </div>
            <SectionTable
              rows={sortRows(section.results)}
              sort={sort}
              onSort={onSort}
              onAddToWatchlist={onAddToWatchlist}
              watchlistSymbols={watchlistSymbols}
              totalSections={sections.length}
              hidden={section.hidden}
              refined={view === "refined"}
            />
          </div>
        ))}
      </div>

      <div className="mt-6">
        <InfoNote label="How this screen works">
          Each day is evaluated independently: price up more than {data.criteria?.changePctMin ?? 1}% vs the
          previous close, volume at least {data.criteria?.volumeRatioMin ?? 2}× the stock&apos;s trailing 30-day
          average, and delivery % above the stock&apos;s own average over the {data.criteria?.deliveryAvgDays ?? 10}{" "}
          sessions before it. There is no fixed delivery floor, because heavy intraday trading keeps delivery % low
          in F&amp;O names even when they are being bought. RS rank: how much of the{" "}
          {data.rsBenchmark ?? "NIFTY 500"} the stock beat on 1-month (21-session) and 3-month (63-session) return as
          of that day, weighted equally; 80+ is the top 20%, 90+ the top 10%. Stocks with under 3 months of trading
          can&apos;t be ranked and show only when Relative strength is set to All. Refined adds four rules: among the{" "}
          {refine.maxTurnoverRank} most traded stocks (20-day average traded value, ETFs left out), within{" "}
          {refine.maxBelowHighPct}% of the 1-year high, no more than {refine.maxAbove50Pct}% above the 50-day average, and
          up no more than {refine.maxChangePct}% on the day. In a test on January 2025 to September 2026, 48% of Refined
          stocks were higher 20 sessions later against 44% of all matches, and 20% against 30% had fallen more than 7%.
          Stocks with under 200 sessions of history can&apos;t pass Refined. Prices are adjusted for splits and bonuses. This is a same-day surge screen, not a confirmed signal.
        </InfoNote>
      </div>
    </div>
  );
}
