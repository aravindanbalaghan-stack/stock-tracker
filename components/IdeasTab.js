"use client";

// Ideas — a notebook for anything worth coming back to: a new way to read
// the market, a technical pattern, a risk rule, a process change. Jot it in a
// line when it comes; add detail, charts and refinements later. The Review
// view walks a week or a month: how many came in, what they were about, and
// the open ones you haven't looked at since — so you can refine, test, adopt
// or drop them.

import { useEffect, useMemo, useState } from "react";
import TradeScreenshots, { shotUrl } from "@/components/TradeScreenshots";
import SetupPicker from "@/components/SetupPicker";
import { STATUSES, OPEN, statusOf, periodOf, reviewOf, weeklyCounts, categoriesFrom } from "@/lib/ideasReview";

const field = { background: "var(--surface-2)", borderColor: "var(--border)", color: "var(--text)" };
const card = { background: "var(--surface)", borderColor: "var(--border)" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const when = (v) => {
  const d = v ? new Date(Date.parse(v) + 19800 * 1000) : null;
  return d ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}` : "";
};
const ago = (v) => {
  const days = Math.floor((Date.now() - Date.parse(v)) / 86400000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : days < 30 ? `${days} days ago` : days < 365 ? `${Math.floor(days / 30)} mo ago` : `${Math.floor(days / 365)} yr ago`;
};
const rid = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function api(method, body, query = "") {
  const res = await fetch(`/api/ideas${query}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

function StatusChip({ id }) {
  const s = statusOf(id);
  return (
    <span className="text-[10px] px-1.5 py-0.5 rounded border whitespace-nowrap" style={{ color: s.tone, borderColor: "var(--border)" }} title={s.hint}>
      {s.label}
    </span>
  );
}

function Chip({ children, title }) {
  return (
    <span className="text-[10px] px-1.5 py-0.5 rounded whitespace-nowrap" style={{ background: "var(--surface-2)", color: "var(--text-muted)" }} title={title}>
      {children}
    </span>
  );
}

export default function IdeasTab() {
  const [ideas, setIdeas] = useState(null);
  const [error, setError] = useState("");
  const [view, setView] = useState("notebook");
  const [editing, setEditing] = useState(null); // idea object, or {} for new
  const [quick, setQuick] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("GET")
      .then((d) => setIdeas(d.ideas ?? []))
      .catch((e) => {
        setError(e.message);
        setIdeas([]);
      });
  }, []);

  const categories = useMemo(() => categoriesFrom(ideas), [ideas]);

  const save = async (idea) => {
    const { idea: saved } = await api("POST", { idea });
    setIdeas((list) => {
      const rest = (list ?? []).filter((x) => x.id !== saved.id);
      return idea.id ? (list ?? []).map((x) => (x.id === saved.id ? saved : x)) : [saved, ...rest];
    });
    return saved;
  };
  const remove = async (id) => {
    await api("DELETE", null, `?id=${encodeURIComponent(id)}`);
    setIdeas((list) => (list ?? []).filter((x) => x.id !== id));
  };

  const saveQuick = async () => {
    const text = quick.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    try {
      await save({ body: text });
      setQuick("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display text-xl" style={{ color: "var(--text)" }}>Ideas</h2>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Note any idea the moment it comes — analysis, technicals, risk, process. Review them each week or month and refine what&apos;s worth keeping.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded border overflow-hidden" style={{ borderColor: "var(--border)" }} role="tablist">
            {[
              ["notebook", "Notebook"],
              ["review", "Review"],
            ].map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={view === id}
                onClick={() => setView(id)}
                className="text-xs px-3 py-1.5"
                style={view === id ? { background: "var(--accent)", color: "var(--on-accent)" } : { color: "var(--text-muted)" }}
              >
                {label}
              </button>
            ))}
          </div>
          <button onClick={() => setEditing({})} className="text-xs px-3 py-1.5 rounded font-medium" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
            + New idea
          </button>
        </div>
      </div>

      <div className="rounded-lg border p-3 flex flex-col gap-2" style={card}>
        <textarea
          value={quick}
          onChange={(e) => setQuick(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              saveQuick();
            }
          }}
          rows={2}
          placeholder="Jot an idea… e.g. “Stocks holding above 20 EMA while NIFTY drops 1% lead the next leg”"
          className="rounded px-2.5 py-2 text-sm outline-none border w-full resize-y"
          style={field}
          aria-label="Quick idea"
        />
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px]" style={{ color: "var(--text-faint)" }}>
            Enter saves · Shift+Enter for a new line · open it later to add a category, charts and refinements
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => {
                setEditing({ body: quick.trim() });
                setQuick("");
              }}
              className="text-xs px-3 py-1.5 rounded border"
              style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
            >
              Add details…
            </button>
            <button onClick={saveQuick} disabled={!quick.trim() || busy} className="text-xs px-3 py-1.5 rounded font-medium disabled:opacity-50" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
              {busy ? "Saving…" : "Save idea"}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--loss)" }} role="alert">
          {error}
        </p>
      )}

      {ideas === null ? (
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>Loading your ideas…</p>
      ) : view === "notebook" ? (
        <Notebook ideas={ideas} categories={categories} onOpen={setEditing} />
      ) : (
        <Review ideas={ideas} onOpen={setEditing} onSave={save} />
      )}

      {editing && (
        <IdeaEditor
          initial={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSave={async (idea) => {
            await save(idea);
            setEditing(null);
          }}
          onDelete={async (id) => {
            await remove(id);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

/* ───────────────────────────── Notebook ───────────────────────────── */

function Notebook({ ideas, categories, onOpen }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [cat, setCat] = useState("");

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return ideas.filter((i) => {
      if (status === "open" ? !OPEN.has(i.status) : status !== "all" && i.status !== status) return false;
      if (cat && (cat === "—" ? i.category : (i.category ?? "").toLowerCase() !== cat.toLowerCase())) return false;
      if (!needle) return true;
      const hay = [i.title, i.body, i.category, ...(i.symbols ?? []), ...(i.refinements ?? []).map((r) => r.text)].join(" ").toLowerCase();
      return hay.includes(needle);
    });
  }, [ideas, q, status, cat]);

  const counts = useMemo(() => {
    const c = { all: ideas.length, open: ideas.filter((i) => OPEN.has(i.status)).length };
    for (const s of STATUSES) c[s.id] = ideas.filter((i) => i.status === s.id).length;
    return c;
  }, [ideas]);

  if (!ideas.length)
    return (
      <div className="rounded-lg border p-6 text-center" style={card}>
        <p className="text-sm" style={{ color: "var(--text)" }}>No ideas yet.</p>
        <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
          Type one in the box above the next time something clicks — a pattern you noticed, a question about the market, a rule to try. The Review view will count and sort them for you each week and month.
        </p>
      </div>
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ideas, symbols, refinements" className="rounded px-2 py-1.5 text-xs outline-none border w-56" style={field} aria-label="Search ideas" />
        <div className="flex gap-1 flex-wrap">
          {[["all", "All"], ["open", "Open"], ...STATUSES.map((s) => [s.id, s.label])].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setStatus(id)}
              className="text-[11px] px-2 py-1 rounded border"
              style={status === id ? { borderColor: "var(--accent)", color: "var(--accent)" } : { borderColor: "var(--border)", color: "var(--text-muted)" }}
            >
              {label} <span style={{ color: "var(--text-faint)" }}>{counts[id] ?? 0}</span>
            </button>
          ))}
        </div>
        {categories.length > 0 && (
          <select value={cat} onChange={(e) => setCat(e.target.value)} className="rounded px-2 py-1 text-xs border" style={field} aria-label="Category">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name} ({c.count})
              </option>
            ))}
            <option value="—">Uncategorised</option>
          </select>
        )}
      </div>

      {!shown.length ? (
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>Nothing matches these filters.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((i) => (
            <IdeaCard key={i.id} idea={i} onOpen={() => onOpen(i)} />
          ))}
        </div>
      )}
    </div>
  );
}

function IdeaCard({ idea: i, onOpen }) {
  const shot = i.screenshots?.[0];
  const snippet = i.body && i.body.trim() !== i.title ? i.body.replace(i.title, "").trim() : "";
  const lastRef = i.refinements?.[i.refinements.length - 1];
  return (
    <button onClick={onOpen} className="text-left rounded-lg border p-3 flex flex-col gap-2 hover:brightness-110 transition" style={card}>
      {shot && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shotUrl(shot.id)} alt="" className="w-full h-28 object-cover rounded" style={{ background: "var(--surface-2)" }} loading="lazy" />
      )}
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium leading-snug" style={{ color: "var(--text)" }}>{i.title}</span>
        <StatusChip id={i.status} />
      </div>
      {snippet && (
        <p className="text-xs line-clamp-2" style={{ color: "var(--text-muted)" }}>{snippet}</p>
      )}
      {lastRef && (
        <p className="text-[11px] line-clamp-2 pl-2 border-l-2" style={{ color: "var(--text-muted)", borderColor: "var(--accent)" }}>
          {lastRef.text}
        </p>
      )}
      <div className="flex items-center gap-1.5 flex-wrap mt-auto">
        {i.category && <Chip>{i.category}</Chip>}
        {(i.symbols ?? []).slice(0, 4).map((s) => (
          <Chip key={s}>{s}</Chip>
        ))}
        {i.screenshots?.length > 0 && <Chip title="Screenshots">📷 {i.screenshots.length}</Chip>}
        {i.refinements?.length > 0 && <Chip title="Refinements">↻ {i.refinements.length}</Chip>}
        <span className="text-[10px] ml-auto" style={{ color: "var(--text-faint)" }} title={when(i.createdAt)}>
          {ago(i.createdAt)}
        </span>
      </div>
    </button>
  );
}

/* ────────────────────────────── Review ────────────────────────────── */

function Review({ ideas, onOpen, onSave }) {
  const [kind, setKind] = useState("week");
  const [offset, setOffset] = useState(0);
  const period = useMemo(() => periodOf(kind, offset), [kind, offset]);
  const prev = useMemo(() => periodOf(kind, offset - 1), [kind, offset]);
  const r = useMemo(() => reviewOf(ideas, period, prev), [ideas, period, prev]);
  const weeks = useMemo(() => weeklyCounts(ideas, 12), [ideas]);
  const maxWeek = Math.max(1, ...weeks.map((w) => w.count));
  const maxCat = Math.max(1, ...r.byCategory.map((c) => c.count));
  const diff = r.prevCount == null ? null : r.count - r.prevCount;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="inline-flex rounded border overflow-hidden" style={{ borderColor: "var(--border)" }}>
          {[
            ["week", "Week"],
            ["month", "Month"],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => {
                setKind(id);
                setOffset(0);
              }}
              className="text-xs px-3 py-1.5"
              style={kind === id ? { background: "var(--surface-2)", color: "var(--text)" } : { color: "var(--text-muted)" }}
            >
              {label}
            </button>
          ))}
        </div>
        <button onClick={() => setOffset((o) => o - 1)} className="text-sm px-2 py-1 rounded border" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }} aria-label={`Previous ${kind}`}>
          ‹
        </button>
        <span className="text-sm font-medium min-w-[9rem] text-center" style={{ color: "var(--text)" }}>
          {offset === 0 ? (kind === "week" ? "This week" : "This month") : period.label}
          {offset === 0 && (
            <span className="text-[11px] font-normal" style={{ color: "var(--text-faint)" }}>
              {" "}
              · {period.label}
            </span>
          )}
        </span>
        <button onClick={() => setOffset((o) => Math.min(0, o + 1))} disabled={offset === 0} className="text-sm px-2 py-1 rounded border disabled:opacity-40" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }} aria-label={`Next ${kind}`}>
          ›
        </button>
      </div>

      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Tile label="Ideas noted" value={r.count} sub={diff == null ? "" : diff === 0 ? `same as the ${kind} before` : `${diff > 0 ? "+" : "−"}${Math.abs(diff)} vs the ${kind} before`} />
        <Tile label="Refined" value={r.refined.length} sub="ideas you added a refinement to" />
        <Tile label="Adopted" value={r.captured.filter((i) => i.status === "adopted").length} sub={`of this ${kind}'s ideas`} />
        <Tile label="Waiting for review" value={r.toReview.length} sub="open, not reviewed yet" tone={r.toReview.length ? "var(--tier-mid)" : undefined} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Panel title="What they were about">
          {r.byCategory.length ? (
            <div className="flex flex-col gap-1.5">
              {r.byCategory.map((c) => (
                <div key={c.name} className="flex items-center gap-2 text-xs">
                  <span className="w-32 truncate" style={{ color: "var(--text-muted)" }} title={c.name}>{c.name}</span>
                  <div className="flex-1 h-2 rounded" style={{ background: "var(--surface-2)" }}>
                    <div className="h-2 rounded" style={{ width: `${(c.count / maxCat) * 100}%`, background: "var(--accent)" }} />
                  </div>
                  <span className="w-6 text-right font-mono" style={{ color: "var(--text)" }}>{c.count}</span>
                </div>
              ))}
              {r.byStatus.length > 0 && (
                <div className="flex gap-3 flex-wrap mt-2">
                  {r.byStatus.map((s) => (
                    <span key={s.id} className="text-[11px]" style={{ color: s.tone }}>
                      {s.label} {s.count}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>No ideas noted in this {kind}.</p>
          )}
        </Panel>

        <Panel title="Ideas per week · last 12 weeks">
          <div className="flex items-end gap-1 h-24" role="img" aria-label={`Ideas per week: ${weeks.map((w) => `${w.label} ${w.count}`).join(", ")}`}>
            {weeks.map((w) => (
              <div key={w.start} className="flex-1 flex flex-col items-center justify-end h-full gap-0.5" title={`Week of ${w.label}: ${w.count}`}>
                {w.count > 0 && <span className="text-[9px] font-mono" style={{ color: "var(--text-muted)" }}>{w.count}</span>}
                <div className="w-full rounded-t" style={{ height: `${(w.count / maxWeek) * 70}%`, minHeight: w.count ? 3 : 1, background: kind === "week" && w.start === period.start ? "var(--accent)" : "var(--border-strong)" }} />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[9px] mt-1" style={{ color: "var(--text-faint)" }}>
            <span>{weeks[0]?.label}</span>
            <span>{weeks[weeks.length - 1]?.label}</span>
          </div>
        </Panel>
      </div>

      <Panel title={`To review (${r.toReview.length})`} hint="Open ideas you haven't marked reviewed since this period began. Refine each one, move it along, or set it aside.">
        {r.toReview.length ? (
          <div className="flex flex-col">
            {r.toReview.map((i, n) => (
              <ReviewRow key={i.id} idea={i} first={n === 0} onOpen={() => onOpen(i)} onSave={onSave} />
            ))}
          </div>
        ) : (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>All caught up for this {kind}.</p>
        )}
      </Panel>

      {r.captured.length > 0 && (
        <Panel title={`Noted this ${kind} (${r.captured.length})`}>
          <div className="flex flex-col gap-1">
            {r.captured.map((i) => (
              <button key={i.id} onClick={() => onOpen(i)} className="flex items-center gap-2 text-left text-xs py-1 hover:underline">
                <span className="font-mono text-[10px] w-14 shrink-0" style={{ color: "var(--text-faint)" }}>{when(i.createdAt)}</span>
                <span className="flex-1 truncate" style={{ color: "var(--text)" }}>{i.title}</span>
                {i.category && <Chip>{i.category}</Chip>}
                <StatusChip id={i.status} />
              </button>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

function Tile({ label, value, sub, tone }) {
  return (
    <div className="rounded-lg border p-3" style={card}>
      <p className="text-[10px] uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>{label}</p>
      <p className="text-2xl font-mono mt-0.5" style={{ color: tone ?? "var(--text)" }}>{value}</p>
      {sub && <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>{sub}</p>}
    </div>
  );
}

function Panel({ title, hint, children }) {
  return (
    <section className="rounded-lg border p-3" style={card}>
      <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>{title.toUpperCase()}</p>
      {hint && <p className="text-[11px] mb-2" style={{ color: "var(--text-faint)" }}>{hint}</p>}
      <div className={hint ? "" : "mt-2"}>{children}</div>
    </section>
  );
}

function ReviewRow({ idea: i, first, onOpen, onSave }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (patch) => {
    setBusy(true);
    setErr("");
    try {
      await onSave({ ...i, ...patch });
      setNote("");
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const now = () => new Date().toISOString();
  const withNote = () => (note.trim() ? { refinements: [...(i.refinements ?? []), { id: rid(), at: now(), text: note.trim() }] } : {});
  return (
    <div className={`py-2.5 flex flex-col gap-1.5 ${first ? "" : "border-t"}`} style={{ borderColor: "var(--border)" }}>
      <div className="flex items-start gap-2 flex-wrap">
        <button onClick={onOpen} className="text-sm text-left font-medium hover:underline flex-1 min-w-[12rem]" style={{ color: "var(--text)" }}>
          {i.title}
        </button>
        {i.category && <Chip>{i.category}</Chip>}
        <span className="text-[10px]" style={{ color: "var(--text-faint)" }}>
          noted {ago(i.createdAt)}
          {i.refinements?.length ? ` · ${i.refinements.length} refinement${i.refinements.length === 1 ? "" : "s"}` : ""}
        </span>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && note.trim() && run({ ...withNote(), reviewedAt: now() })}
          placeholder="What did you learn or change? (optional)"
          className="rounded px-2 py-1 text-xs outline-none border flex-1 min-w-[14rem]"
          style={field}
          aria-label={`Refinement for ${i.title}`}
        />
        <select
          value={i.status}
          disabled={busy}
          onChange={(e) => run({ ...withNote(), status: e.target.value, reviewedAt: now() })}
          className="rounded px-2 py-1 text-xs border"
          style={field}
          aria-label={`Status of ${i.title}`}
        >
          {STATUSES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <button onClick={() => run({ ...withNote(), reviewedAt: now() })} disabled={busy} className="text-xs px-2.5 py-1 rounded border disabled:opacity-50" style={{ borderColor: "var(--accent)", color: "var(--accent)" }}>
          {busy ? "Saving…" : "Reviewed ✓"}
        </button>
      </div>
      {err && <p className="text-[11px]" style={{ color: "var(--loss)" }}>{err}</p>}
    </div>
  );
}

/* ────────────────────────────── Editor ────────────────────────────── */

function IdeaEditor({ initial, categories, onClose, onSave, onDelete }) {
  const [d, setD] = useState(() => ({
    title: "",
    body: "",
    category: "",
    status: "new",
    symbols: [],
    screenshots: [],
    refinements: [],
    ...initial,
  }));
  const [symText, setSymText] = useState((initial.symbols ?? []).join(", "));
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k) => (v) => setD((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const addRef = () => {
    if (!ref.trim()) return;
    setD((p) => ({ ...p, refinements: [...p.refinements, { id: rid(), at: new Date().toISOString(), text: ref.trim() }] }));
    setRef("");
  };

  const submit = async (markReviewed) => {
    setBusy(true);
    setErr("");
    try {
      const pending = ref.trim() ? [...d.refinements, { id: rid(), at: new Date().toISOString(), text: ref.trim() }] : d.refinements;
      await onSave({ ...d, refinements: pending, symbols: symText, ...(markReviewed ? { reviewedAt: new Date().toISOString() } : {}) });
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto" style={{ background: "var(--scrim)" }} onClick={onClose}>
      <div className="min-h-full flex justify-center px-3 py-6">
        <div role="dialog" aria-modal="true" aria-label="Idea" className="w-full max-w-2xl my-auto rounded-lg border p-4 flex flex-col gap-4" style={{ background: "var(--surface)", borderColor: "var(--border-strong)" }} onClick={(e) => e.stopPropagation()}>
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-display text-lg" style={{ color: "var(--text)" }}>{initial.id ? "Idea" : "New idea"}</h3>
            {initial.id && (
              <span className="text-[11px]" style={{ color: "var(--text-faint)" }}>
                noted {when(initial.createdAt)}
                {initial.reviewedAt ? ` · last reviewed ${when(initial.reviewedAt)}` : " · not reviewed yet"}
              </span>
            )}
          </div>

          <label className="flex flex-col gap-1">
            <L>Idea</L>
            <input value={d.title} onChange={(e) => set("title")(e.target.value)} placeholder="One line — what's the idea?" className="rounded px-2 py-1.5 text-sm outline-none border" style={field} autoFocus={!initial.id} />
          </label>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <L>Category</L>
              <SetupPicker value={d.category} onChange={set("category")} setups={categories} noun="category" countNoun="idea" firstHint="e.g. Technical, Risk, Process" />
            </div>
            <label className="flex flex-col gap-1">
              <L>Status</L>
              <select value={d.status} onChange={(e) => set("status")(e.target.value)} className="rounded px-2 py-1.5 text-sm border" style={field}>
                {STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} — {s.hint}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <L hint="optional">Stocks / indices</L>
              <input value={symText} onChange={(e) => setSymText(e.target.value)} placeholder="NIFTY, TCS" className="rounded px-2 py-1.5 text-sm outline-none border" style={field} />
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <L hint="the why, the conditions, how you'd test it">Details</L>
            <textarea value={d.body} onChange={(e) => set("body")(e.target.value)} rows={5} className="rounded px-2 py-1.5 text-sm outline-none border resize-y" style={field} placeholder="What made you think of it? When would it apply? What would prove it wrong?" />
          </label>

          <section>
            <L>Screenshots</L>
            <div className="mt-1">
              <TradeScreenshots shots={d.screenshots} onChange={set("screenshots")} />
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <L hint="how the idea changes as you test it">Refinements</L>
            {d.refinements.length > 0 && (
              <ol className="flex flex-col gap-1.5">
                {[...d.refinements].reverse().map((r) => (
                  <li key={r.id} className="text-xs flex gap-2 group">
                    <span className="font-mono text-[10px] w-16 shrink-0 pt-0.5" style={{ color: "var(--text-faint)" }}>{when(r.at)}</span>
                    <span className="flex-1 whitespace-pre-wrap pl-2 border-l-2" style={{ color: "var(--text)", borderColor: "var(--accent)" }}>{r.text}</span>
                    <button onClick={() => setD((p) => ({ ...p, refinements: p.refinements.filter((x) => x.id !== r.id) }))} className="text-[10px] opacity-0 group-hover:opacity-100 focus:opacity-100" style={{ color: "var(--text-faint)" }} aria-label="Remove refinement">
                      ✕
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <div className="flex gap-2">
              <input
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addRef();
                  }
                }}
                placeholder="Tested on 10 charts — works only in trending markets…"
                className="rounded px-2 py-1.5 text-xs outline-none border flex-1"
                style={field}
                aria-label="New refinement"
              />
              <button onClick={addRef} disabled={!ref.trim()} className="text-xs px-3 py-1.5 rounded border disabled:opacity-50" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}>
                Add
              </button>
            </div>
          </section>

          {err && (
            <p className="text-xs" style={{ color: "var(--loss)" }} role="alert">
              {err}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              {initial.id &&
                (confirmDel ? (
                  <span className="flex items-center gap-2 text-xs">
                    <span style={{ color: "var(--text-muted)" }}>Delete this idea and its screenshots?</span>
                    <button onClick={() => onDelete(initial.id).catch((e) => setErr(e.message))} className="px-2 py-1 rounded" style={{ background: "var(--loss)", color: "white" }}>
                      Delete
                    </button>
                    <button onClick={() => setConfirmDel(false)} style={{ color: "var(--text-muted)" }}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <button onClick={() => setConfirmDel(true)} className="text-xs" style={{ color: "var(--loss)" }}>
                    Delete
                  </button>
                ))}
            </div>
            <div className="flex gap-2">
              <button onClick={onClose} className="text-xs px-3 py-1.5 rounded border" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}>
                Cancel
              </button>
              {initial.id && (
                <button onClick={() => submit(true)} disabled={busy} className="text-xs px-3 py-1.5 rounded border disabled:opacity-50" style={{ borderColor: "var(--accent)", color: "var(--accent)" }}>
                  Save &amp; mark reviewed
                </button>
              )}
              <button onClick={() => submit(false)} disabled={busy} className="text-xs px-4 py-1.5 rounded font-medium disabled:opacity-50" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
                {busy ? "Saving…" : "Save idea"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function L({ children, hint }) {
  return (
    <span className="text-[10px] uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
      {children}
      {hint && <span className="normal-case tracking-normal"> · {hint}</span>}
    </span>
  );
}
