"use client";

// Journal → Setup. Your own setups, not the screeners': blank the first
// time; whatever you type is kept (once the trade is saved) and offered
// the next time, most-used first. Click the field to see them all, type to
// filter, or type something new and press Enter to add it.

import { useEffect, useId, useMemo, useRef, useState } from "react";

const field = { background: "var(--surface-2)", borderColor: "var(--border)", color: "var(--text)" };

export default function SetupPicker({ value, onChange, setups = [], noun = "setup", countNoun = "trade", firstHint = "Type a setup, e.g. Base breakout" }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef(null);
  const listId = useId();
  const q = String(value ?? "").trim().toLowerCase();

  const options = useMemo(() => {
    const matches = setups.filter((s) => !q || s.name.toLowerCase().includes(q));
    const exact = setups.some((s) => s.name.toLowerCase() === q);
    return { matches, addNew: q && !exact ? String(value).trim() : null };
  }, [setups, q, value]);
  const rows = [...options.matches.map((s) => ({ kind: "pick", ...s })), ...(options.addNew ? [{ kind: "new", name: options.addNew }] : [])];

  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => {
      if (!boxRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const choose = (name) => {
    onChange(name);
    setOpen(false);
  };

  return (
    <div ref={boxRef} className="relative">
      <input
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(rows.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter" && open && rows[active]) {
            e.preventDefault();
            choose(rows[active].name);
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
        className="rounded px-2 py-1.5 text-sm outline-none border w-full"
        style={field}
        placeholder={setups.length ? "Pick or type a new one" : firstHint}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
      />
      {open && (rows.length > 0 || !setups.length) && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 left-0 right-0 mt-1 max-h-56 overflow-auto rounded-[var(--radius-sm)] border shadow-lg py-1"
          style={{ background: "var(--surface)", borderColor: "var(--border-strong)" }}
        >
          {rows.map((r, i) => (
            <li
              key={`${r.kind}-${r.name}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(r.name);
              }}
              onMouseEnter={() => setActive(i)}
              className="px-2.5 py-1.5 text-xs cursor-pointer flex items-center justify-between gap-2"
              style={{ background: i === active ? "var(--hover)" : undefined, color: r.kind === "new" ? "var(--accent)" : "var(--text)" }}
            >
              {r.kind === "new" ? (
                <span>+ Add “{r.name}” as a new {noun}</span>
              ) : (
                <>
                  <span>{r.name}</span>
                  <span className="text-[10px]" style={{ color: "var(--text-faint)" }}>
                    {r.count} {countNoun}{r.count === 1 ? "" : "s"}
                  </span>
                </>
              )}
            </li>
          ))}
          {!rows.length && (
            <li className="px-2.5 py-1.5 text-[11px]" style={{ color: "var(--text-faint)" }}>
              No {noun}s yet — type one. It&apos;ll be here next time.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Your setups from your trades: distinct names (case-insensitive), most used first. */
export function setupsFrom(trades) {
  const m = new Map();
  for (const t of trades ?? []) {
    const name = String(t.setup ?? "").trim();
    if (!name) continue;
    const k = name.toLowerCase();
    const g = m.get(k) ?? { name, count: 0, last: "" };
    g.count++;
    const when = t.entryDate ?? "";
    if (when >= g.last) {
      g.last = when;
      g.name = name; // keep the most recent spelling
    }
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : -1));
}
