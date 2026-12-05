// Ideas → the weekly / monthly review. Pure functions (browser and server):
// which ideas came in during a week or month, how they split by category and
// status, which open ones haven't been looked at since the period began, and
// a count per week for the chart. Weeks run Monday–Sunday, in IST.

// The life of an idea: jotted → looked into → tried on real charts/trades →
// kept as part of how you work, or set aside (parked can come back; dropped
// means it didn't hold up).
export const STATUSES = [
  { id: "new", label: "New", hint: "Just noted", tone: "var(--accent)" },
  { id: "exploring", label: "Exploring", hint: "Looking into it", tone: "var(--tier-mid)" },
  { id: "testing", label: "Testing", hint: "Trying it on charts or trades", tone: "var(--tier-mid)" },
  { id: "adopted", label: "Adopted", hint: "Part of how you work now", tone: "var(--gain)" },
  { id: "parked", label: "Parked", hint: "Not now — maybe later", tone: "var(--text-muted)" },
  { id: "dropped", label: "Dropped", hint: "Didn't hold up", tone: "var(--loss)" },
];
export const statusOf = (id) => STATUSES.find((s) => s.id === id) ?? STATUSES[0];
export const OPEN = new Set(["new", "exploring", "testing"]);

const IST = 19800 * 1000;
const DAY = 86400 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Midnight IST of the day containing `ms`, as a UTC timestamp. */
const istMidnight = (ms) => Math.floor((ms + IST) / DAY) * DAY - IST;
const istParts = (ms) => {
  const d = new Date(ms + IST);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), day: d.getUTCDate(), dow: d.getUTCDay() };
};
const short = (ms) => {
  const p = istParts(ms);
  return `${p.day} ${MONTHS[p.m]}`;
};

/**
 * The week or month `offset` periods from the one containing `now`
 * (0 = this one, -1 = the one before). Returns {start, end, label} with
 * start inclusive and end exclusive, both UTC ms.
 */
export function periodOf(kind, offset = 0, now = Date.now()) {
  if (kind === "month") {
    const p = istParts(now);
    const m = p.m + offset;
    const y = p.y + Math.floor(m / 12);
    const mm = ((m % 12) + 12) % 12;
    const start = Date.UTC(y, mm, 1) - IST;
    const end = Date.UTC(y, mm + 1, 1) - IST;
    return { kind, start, end, label: `${MONTHS[mm]} ${y}` };
  }
  const today = istMidnight(now);
  const back = (istParts(now).dow + 6) % 7; // days since Monday
  const start = today - back * DAY + offset * 7 * DAY;
  const end = start + 7 * DAY;
  return { kind, start, end, label: `${short(start)} – ${short(end - DAY)}` };
}

const t = (v) => {
  const n = v ? Date.parse(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const within = (v, p) => {
  const n = t(v);
  return n != null && n >= p.start && n < p.end;
};

/** Everything the review screen shows for one period. */
export function reviewOf(ideas, period, prevPeriod) {
  const list = ideas ?? [];
  const captured = list.filter((i) => within(i.createdAt, period));
  const prevCount = prevPeriod ? list.filter((i) => within(i.createdAt, prevPeriod)).length : null;

  const tally = (rows, keyOf) => {
    const m = new Map();
    for (const r of rows) {
      const k = keyOf(r);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  };

  const refined = list.filter((i) => (i.refinements ?? []).some((r) => within(r.at, period)));
  // Open ideas from this period or earlier that you haven't marked reviewed
  // since the period began — the ones to go through now.
  const toReview = list
    .filter((i) => OPEN.has(i.status) && (t(i.createdAt) ?? 0) < period.end && !((t(i.reviewedAt) ?? 0) >= period.start))
    .sort((a, b) => (t(a.createdAt) ?? 0) - (t(b.createdAt) ?? 0));

  return {
    captured,
    count: captured.length,
    prevCount,
    byCategory: tally(captured, (i) => i.category || "Uncategorised"),
    byStatus: STATUSES.map((s) => ({ ...s, count: captured.filter((i) => i.status === s.id).length })).filter((s) => s.count),
    refined,
    toReview,
  };
}

/** Ideas captured per week for the last `n` weeks, oldest first. */
export function weeklyCounts(ideas, n = 12, now = Date.now()) {
  const out = [];
  for (let k = n - 1; k >= 0; k--) {
    const p = periodOf("week", -k, now);
    out.push({ label: short(p.start), start: p.start, count: (ideas ?? []).filter((i) => within(i.createdAt, p)).length });
  }
  return out;
}

/** Your categories from your ideas, most used first ({name, count, last}). */
export function categoriesFrom(ideas) {
  const m = new Map();
  for (const i of ideas ?? []) {
    const name = String(i.category ?? "").trim();
    if (!name) continue;
    const k = name.toLowerCase();
    const g = m.get(k) ?? { name, count: 0, last: "" };
    g.count++;
    if ((i.createdAt ?? "") >= g.last) {
      g.last = i.createdAt ?? "";
      g.name = name;
    }
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : -1));
}
