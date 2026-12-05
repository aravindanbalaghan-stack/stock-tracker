// Ideas notebook — any idea worth coming back to: a new way to read the
// market, a technical pattern, a risk rule, a process change. One list per
// signed-in user in Redis (ideas:v1:<user>). Screenshots reuse the journal's
// image store; an idea keeps only their ids.

import { kv } from "@/lib/kv";
import { normaliseShots, deleteShots } from "@/lib/screenshotStore";
import { STATUSES } from "@/lib/ideasReview";

const key = (user) => `ideas:v1:${user}`;
export const MAX_IDEAS = 2000;

const STATUS_IDS = new Set(STATUSES.map((s) => s.id));

const str = (v, max) => (v === null || v === undefined ? "" : String(v).trim().slice(0, max));
const iso = (v, fallback) => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : fallback;
};
const newId = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

function symbolsOf(v) {
  const list = Array.isArray(v) ? v : String(v ?? "").split(/[\s,;]+/);
  const out = [];
  for (const s of list) {
    const sym = String(s).trim().toUpperCase().replace(/[^A-Z0-9&\-_.]/g, "").slice(0, 24);
    if (sym && !out.includes(sym)) out.push(sym);
    if (out.length >= 15) break;
  }
  return out;
}

/** Cleans one idea from the browser; throws when there's nothing to keep. */
export function normaliseIdea(raw, prev) {
  const now = new Date().toISOString();
  const title = str(raw?.title, 200);
  const body = str(raw?.body, 10000);
  if (!title && !body) throw new Error("Write the idea first");
  const refinements = (Array.isArray(raw?.refinements) ? raw.refinements : [])
    .map((r) => ({ id: str(r?.id, 40) || newId("r"), at: iso(r?.at, now), text: str(r?.text, 4000) }))
    .filter((r) => r.text)
    .slice(-200);
  return {
    id: prev?.id ?? (str(raw?.id, 40) || newId("i")),
    title: title || body.split("\n")[0].slice(0, 120),
    body,
    category: str(raw?.category, 60),
    status: STATUS_IDS.has(raw?.status) ? raw.status : "new",
    symbols: symbolsOf(raw?.symbols),
    screenshots: normaliseShots(raw?.screenshots),
    refinements,
    createdAt: prev?.createdAt ?? iso(raw?.createdAt, now),
    updatedAt: now,
    reviewedAt: raw?.reviewedAt ? iso(raw.reviewedAt, null) : null,
  };
}

export async function getIdeas(user) {
  const list = await kv.get(key(user));
  return Array.isArray(list) ? list : [];
}

export async function upsertIdea(user, raw) {
  const list = await getIdeas(user);
  const i = raw?.id ? list.findIndex((x) => x.id === raw.id) : -1;
  const prev = i >= 0 ? list[i] : null;
  if (!prev && list.length >= MAX_IDEAS) throw new Error(`You have ${MAX_IDEAS} ideas — delete a few old ones first`);
  const idea = normaliseIdea(raw, prev);
  if (prev) {
    const keep = new Set(idea.screenshots.map((s) => s.id));
    await deleteShots(user, (prev.screenshots ?? []).map((s) => s.id).filter((id) => !keep.has(id)));
    list[i] = idea;
  } else list.unshift(idea);
  await kv.set(key(user), list);
  return idea;
}

export async function deleteIdea(user, id) {
  const list = await getIdeas(user);
  const gone = list.find((x) => x.id === id);
  if (!gone) return false;
  await kv.set(key(user), list.filter((x) => x.id !== id));
  await deleteShots(user, (gone.screenshots ?? []).map((s) => s.id));
  return true;
}
